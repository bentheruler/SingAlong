import { EventEmitter } from 'events';
import { LyricsCache } from './lyricsCache';
import {
  buildFallbackSearchQueries,
  pickBestLyricsCandidate,
  rankLyricsCandidates,
} from './lyricsMatcher';
import {
  CachedLyricsEntry,
  ILyricsProvider,
  LyricsCandidate,
  LyricsProviderError,
  LyricsProviderErrorCode,
  LyricsQuery,
  LyricsResolutionState,
  LyricsSearchQuery,
  ManualSearchResponse,
} from './types';

export interface LyricsServiceOptions {
  providers: ILyricsProvider[];
  cache: LyricsCache;
  debounceMs?: number;
  now?: () => number;
}

function createEmptyState(nowMs: number, requestId = 0): LyricsResolutionState {
  return {
    status: 'idle',
    trackKey: null,
    query: null,
    provider: null,
    isSynced: false,
    instrumental: false,
    fromCache: false,
    isManualOverride: false,
    syncedLyrics: null,
    plainLyrics: null,
    matchedTrack: null,
    errorMessage: null,
    errorCode: null,
    requestId,
    updatedAtMs: nowMs,
  };
}

function stateFromCandidate(
  query: LyricsQuery,
  candidate: LyricsCandidate,
  requestId: number,
  nowMs: number,
  fromCache: boolean,
  isManualOverride: boolean
): LyricsResolutionState {
  const status: LyricsResolutionState['status'] = candidate.instrumental
    ? 'instrumental'
    : candidate.isSynced
      ? 'synced'
      : 'plain';

  return {
    status,
    trackKey: query.trackKey,
    query,
    provider: candidate.provider,
    isSynced: candidate.isSynced,
    instrumental: candidate.instrumental,
    fromCache,
    isManualOverride,
    syncedLyrics: candidate.syncedLyrics,
    plainLyrics: candidate.plainLyrics,
    matchedTrack: {
      id: candidate.id,
      trackName: candidate.trackName,
      artistName: candidate.artistName,
      albumName: candidate.albumName,
      durationSec: candidate.durationSec,
    },
    errorMessage: null,
    errorCode: null,
    requestId,
    updatedAtMs: nowMs,
  };
}

function stateFromCachedEntry(
  query: LyricsQuery,
  entry: CachedLyricsEntry,
  requestId: number,
  nowMs: number,
  isManualOverride: boolean
): LyricsResolutionState {
  if (entry.status === 'not_found' || !entry.candidate) {
    return {
      status: 'not_found',
      trackKey: query.trackKey,
      query,
      provider: entry.provider,
      isSynced: false,
      instrumental: false,
      fromCache: true,
      isManualOverride: false,
      syncedLyrics: null,
      plainLyrics: null,
      matchedTrack: null,
      errorMessage: null,
      errorCode: null,
      requestId,
      updatedAtMs: nowMs,
    };
  }

  return stateFromCandidate(query, entry.candidate, requestId, nowMs, true, isManualOverride);
}

export class LyricsService extends EventEmitter {
  private readonly providers: ILyricsProvider[];
  private readonly cache: LyricsCache;
  private readonly debounceMs: number;
  private readonly now: () => number;

  private state: LyricsResolutionState;
  private activeRequestId = 0;
  private activeAbortController: AbortController | null = null;
  private debounceTimer: NodeJS.Timeout | null = null;
  private inFlightLookups = new Map<string, Promise<LyricsCandidate | null>>();
  private manualSearchAbort: AbortController | null = null;
  private disposed = false;

  constructor(options: LyricsServiceOptions) {
    super();
    this.providers = options.providers;
    this.cache = options.cache;
    this.debounceMs = options.debounceMs ?? 180;
    this.now = options.now ?? (() => Date.now());
    this.state = createEmptyState(this.now());
  }

  public getState(): LyricsResolutionState {
    return this.state;
  }

  public handleTrackDetected(query: LyricsQuery | null): void {
    if (this.disposed) return;

    if (!query || !query.trackKey || (!query.title.trim() && !query.artist.trim())) {
      if (this.state.status !== 'idle' || this.state.trackKey !== null) {
        this.cancelActiveLookup();
        this.activeRequestId += 1;
        this.commitState(createEmptyState(this.now(), this.activeRequestId));
      }
      return;
    }

    // Deduplicate identical active track requests (ignore 1-2s player duration jitter once resolved)
    if (this.state.trackKey === query.trackKey) {
      if (this.state.isManualOverride || this.state.status === 'synced' || this.state.status === 'loading') {
        return;
      }
      const prevDur = this.state.query?.durationSec;
      const nextDur = query.durationSec;
      const gainedMissingDuration = prevDur === undefined && nextDur !== undefined;
      if (!gainedMissingDuration) {
        return;
      }
    }

    this.startLookup(query, false);
  }

  public retryCurrent(): void {
    if (this.disposed || !this.state.query) return;
    this.startLookup(this.state.query, true);
  }

  public applyManualSelection(candidate: LyricsCandidate): LyricsResolutionState {
    if (this.disposed || !this.state.query) return this.state;

    this.cancelActiveLookup();
    this.activeRequestId += 1;
    this.cache.setOverride(this.state.query.trackKey, candidate);
    const next = stateFromCandidate(
      this.state.query,
      candidate,
      this.activeRequestId,
      this.now(),
      false,
      true
    );
    this.commitState(next);
    return next;
  }

  public clearManualOverride(): void {
    if (this.disposed || !this.state.query) return;
    this.cache.clearOverride(this.state.query.trackKey);
    this.startLookup(this.state.query, true);
  }

  public async manualSearch(input: LyricsSearchQuery): Promise<ManualSearchResponse> {
    if (this.disposed) {
      return { query: input, results: [], errorMessage: 'Service disposed', errorCode: 'aborted' };
    }

    if (this.manualSearchAbort) {
      this.manualSearchAbort.abort();
    }
    const controller = new AbortController();
    this.manualSearchAbort = controller;

    const title = input.title?.trim() ?? '';
    const artist = input.artist?.trim() ?? '';
    const q = input.q?.trim() ?? '';

    if (!title && !q) {
      return { query: input, results: [], errorMessage: null, errorCode: null };
    }

    try {
      const aggregated: LyricsCandidate[] = [];
      for (const provider of this.providers) {
        const list = await provider.search(
          { title, artist, album: input.album, q: q || undefined },
          controller.signal
        );
        aggregated.push(...list);

        if (list.length === 0 && title && artist) {
          const fallbackList = await provider.search(
            { title, q: `${title} ${artist}` },
            controller.signal
          );
          aggregated.push(...fallbackList);
        }
      }

      const referenceQuery: LyricsQuery = {
        trackKey: this.state.query?.trackKey ?? `manual::${title.toLowerCase()}`,
        title: title || q,
        artist,
        album: this.state.query?.album,
        durationSec: this.state.query?.durationSec,
      };

      const ranked = rankLyricsCandidates(aggregated, referenceQuery);
      return {
        query: input,
        results: ranked,
        errorMessage: null,
        errorCode: null,
      };
    } catch (err) {
      if (err instanceof LyricsProviderError) {
        return {
          query: input,
          results: [],
          errorMessage: err.message,
          errorCode: err.code,
        };
      }
      return {
        query: input,
        results: [],
        errorMessage: err instanceof Error ? err.message : 'Manual lyrics search failed.',
        errorCode: 'unknown',
      };
    } finally {
      if (this.manualSearchAbort === controller) {
        this.manualSearchAbort = null;
      }
    }
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.cancelActiveLookup();
    if (this.manualSearchAbort) {
      this.manualSearchAbort.abort();
      this.manualSearchAbort = null;
    }
    this.inFlightLookups.clear();
  }

  private startLookup(query: LyricsQuery, forceRefresh: boolean): void {
    this.cancelActiveLookup();
    this.activeRequestId += 1;
    const requestId = this.activeRequestId;

    // 1. Check manual override first unless explicitly retrying auto-match
    if (!forceRefresh) {
      const override = this.cache.getOverride(query.trackKey);
      if (override && override.candidate) {
        this.commitState(
          stateFromCachedEntry(query, override, requestId, this.now(), true)
        );
        return;
      }

      // 2. Check local cache
      const cached = this.cache.get(query);
      if (cached) {
        this.commitState(
          stateFromCachedEntry(query, cached, requestId, this.now(), false)
        );
        return;
      }
    }

    // Immediately clear previous track's lyrics and show subtle loading state
    this.commitState({
      status: 'loading',
      trackKey: query.trackKey,
      query,
      provider: null,
      isSynced: false,
      instrumental: false,
      fromCache: false,
      isManualOverride: false,
      syncedLyrics: null,
      plainLyrics: null,
      matchedTrack: null,
      errorMessage: null,
      errorCode: null,
      requestId,
      updatedAtMs: this.now(),
    });

    const controller = new AbortController();
    this.activeAbortController = controller;

    const execute = () => {
      if (this.disposed || requestId !== this.activeRequestId || controller.signal.aborted) {
        return;
      }
      void this.resolveFromProviders(query, requestId, controller.signal);
    };

    if (forceRefresh || this.debounceMs <= 0) {
      execute();
    } else {
      this.debounceTimer = setTimeout(() => {
        this.debounceTimer = null;
        execute();
      }, this.debounceMs);
      this.debounceTimer.unref();
    }
  }

  private async resolveFromProviders(
    query: LyricsQuery,
    requestId: number,
    signal: AbortSignal
  ): Promise<void> {
    try {
      const dedupeKey = `${query.trackKey}::${query.durationSec ?? 'any'}`;
      let promise = this.inFlightLookups.get(dedupeKey);

      if (!promise) {
        promise = this.queryProviders(query, signal).finally(() => {
          this.inFlightLookups.delete(dedupeKey);
        });
        this.inFlightLookups.set(dedupeKey, promise);
      }

      const candidate = await promise;
      if (this.disposed || requestId !== this.activeRequestId || signal.aborted) {
        return;
      }

      if (!candidate) {
        this.cache.setNotFound(query, this.providers[0]?.name ?? 'lrclib');
        this.commitState({
          status: 'not_found',
          trackKey: query.trackKey,
          query,
          provider: this.providers[0]?.name ?? 'lrclib',
          isSynced: false,
          instrumental: false,
          fromCache: false,
          isManualOverride: false,
          syncedLyrics: null,
          plainLyrics: null,
          matchedTrack: null,
          errorMessage: null,
          errorCode: null,
          requestId,
          updatedAtMs: this.now(),
        });
        return;
      }

      this.cache.setPositive(query, candidate);
      this.commitState(
        stateFromCandidate(query, candidate, requestId, this.now(), false, false)
      );
    } catch (err) {
      if (this.disposed || requestId !== this.activeRequestId || signal.aborted) {
        return;
      }

      let code: LyricsProviderErrorCode = 'unknown';
      let message = 'Failed to retrieve lyrics.';
      if (err instanceof LyricsProviderError) {
        if (err.code === 'aborted') return;
        code = err.code;
        message = err.message;
      } else if (err instanceof Error) {
        message = err.message;
      }

      this.commitState({
        status: 'error',
        trackKey: query.trackKey,
        query,
        provider: this.providers[0]?.name ?? 'lrclib',
        isSynced: false,
        instrumental: false,
        fromCache: false,
        isManualOverride: false,
        syncedLyrics: null,
        plainLyrics: null,
        matchedTrack: null,
        errorMessage: message,
        errorCode: code,
        requestId,
        updatedAtMs: this.now(),
      });
    }
  }

  private async queryProviders(
    query: LyricsQuery,
    signal: AbortSignal
  ): Promise<LyricsCandidate | null> {
    let lastError: unknown = null;

    for (const provider of this.providers) {
      try {
        const candidates: LyricsCandidate[] = [];

        if (query.title && query.artist) {
          const exact = await provider.getExact(query, signal);
          if (exact) {
            if (exact.isSynced || exact.instrumental) {
              return exact;
            }
            candidates.push(exact);
          }
        }

        const searchQueries = buildFallbackSearchQueries(query);
        for (let i = 0; i < searchQueries.length; i++) {
          if (signal.aborted) {
            throw new LyricsProviderError('aborted', 'Lyrics request was cancelled.');
          }
          const found = await provider.search(searchQueries[i], signal);
          if (found.length > 0) {
            candidates.push(...found);
            const bestSoFar = pickBestLyricsCandidate(candidates, query);
            if (bestSoFar && (bestSoFar.isSynced || bestSoFar.instrumental)) {
              return bestSoFar;
            }
          }
          // Stop early only if we already found a strong synced or instrumental match
          if (i === 0 && candidates.length > 0) {
            const best = pickBestLyricsCandidate(candidates, query);
            if (best && (best.isSynced || best.instrumental) && best.score >= 85) {
              return best;
            }
          }
        }

        const winner = pickBestLyricsCandidate(candidates, query);
        if (winner) {
          return winner;
        }
      } catch (err) {
        if (err instanceof LyricsProviderError && err.code === 'aborted') {
          throw err;
        }
        lastError = err;
      }
    }

    if (lastError) {
      throw lastError;
    }
    return null;
  }

  private cancelActiveLookup(): void {
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    if (this.activeAbortController) {
      this.activeAbortController.abort();
      this.activeAbortController = null;
    }
  }

  private commitState(next: LyricsResolutionState): void {
    this.state = next;
    this.emit('state-changed', next);
  }
}
