import {
  ILyricsProvider,
  LyricsCandidate,
  LyricsProviderError,
  LyricsQuery,
  LyricsSearchQuery,
} from './types';

interface LrclibRawRecord {
  id?: number | string;
  trackName?: string;
  name?: string;
  artistName?: string;
  albumName?: string;
  duration?: number;
  instrumental?: boolean;
  plainLyrics?: string | null;
  syncedLyrics?: string | null;
}

export interface LrclibProviderOptions {
  baseUrl?: string;
  userAgent?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

const DEFAULT_BASE_URL = 'https://lrclib.net';
const DEFAULT_USER_AGENT = 'FloatingLyrics/0.1.0 (https://github.com/floating-lyrics/floating-lyrics)';

function hasRealTimestamps(lrc: string | null | undefined): boolean {
  if (!lrc) return false;
  return /\[\d{1,3}:\d{2}(?:\.\d{1,3})?\]/.test(lrc);
}

function mapRawRecord(raw: unknown): LyricsCandidate | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as LrclibRawRecord;
  if (r.id === undefined || r.id === null) return null;

  const trackName = typeof r.trackName === 'string'
    ? r.trackName
    : typeof r.name === 'string'
      ? r.name
      : '';
  const artistName = typeof r.artistName === 'string' ? r.artistName : '';
  const albumName = typeof r.albumName === 'string' ? r.albumName : '';
  const durationSec =
    typeof r.duration === 'number' && Number.isFinite(r.duration) && r.duration > 0
      ? Math.round(r.duration)
      : null;
  const instrumental = Boolean(r.instrumental);

  const syncedLyrics =
    typeof r.syncedLyrics === 'string' && r.syncedLyrics.trim().length > 0
      ? r.syncedLyrics
      : null;
  const plainLyrics =
    typeof r.plainLyrics === 'string' && r.plainLyrics.trim().length > 0
      ? r.plainLyrics
      : null;
  const isSynced = hasRealTimestamps(syncedLyrics);

  return {
    id: String(r.id),
    provider: 'lrclib',
    trackName: trackName.trim(),
    artistName: artistName.trim(),
    albumName: albumName.trim(),
    durationSec,
    instrumental,
    syncedLyrics: isSynced ? syncedLyrics : null,
    plainLyrics,
    isSynced,
  };
}

export class LrclibProvider implements ILyricsProvider {
  public readonly name = 'lrclib';
  private readonly baseUrl: string;
  private readonly userAgent: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;

  constructor(options: LrclibProviderOptions = {}) {
    this.baseUrl = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, '');
    this.userAgent = options.userAgent ?? DEFAULT_USER_AGENT;
    this.timeoutMs = options.timeoutMs ?? 8000;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  public async getExact(
    query: LyricsQuery,
    signal?: AbortSignal
  ): Promise<LyricsCandidate | null> {
    if (!query.title.trim() || !query.artist.trim()) {
      return null;
    }

    const params = new URLSearchParams();
    params.set('track_name', query.title.trim());
    params.set('artist_name', query.artist.trim());
    if (query.album && query.album.trim()) {
      params.set('album_name', query.album.trim());
    }
    if (
      query.durationSec !== undefined &&
      Number.isFinite(query.durationSec) &&
      query.durationSec >= 1 &&
      query.durationSec <= 3600
    ) {
      params.set('duration', String(Math.round(query.durationSec)));
    }

    const data = await this.requestJson(`/api/get?${params.toString()}`, true, signal);
    if (data === null) return null;

    const mapped = mapRawRecord(data);
    if (!mapped) {
      throw new LyricsProviderError(
        'malformed_response',
        'LRCLIB returned an unexpected /api/get payload.'
      );
    }
    return mapped;
  }

  public async search(
    query: LyricsSearchQuery,
    signal?: AbortSignal
  ): Promise<LyricsCandidate[]> {
    const params = new URLSearchParams();
    if (query.q && query.q.trim()) {
      params.set('q', query.q.trim());
    } else if (query.title.trim()) {
      params.set('track_name', query.title.trim());
      if (query.artist && query.artist.trim()) {
        params.set('artist_name', query.artist.trim());
      }
      if (query.album && query.album.trim()) {
        params.set('album_name', query.album.trim());
      }
    } else {
      return [];
    }

    const data = await this.requestJson(`/api/search?${params.toString()}`, false, signal);
    if (!Array.isArray(data)) {
      throw new LyricsProviderError(
        'malformed_response',
        'LRCLIB returned a non-array response from /api/search.'
      );
    }

    const results: LyricsCandidate[] = [];
    for (const item of data) {
      const mapped = mapRawRecord(item);
      if (mapped && (mapped.isSynced || mapped.plainLyrics || mapped.instrumental)) {
        results.push(mapped);
      }
    }
    return results;
  }

  private async requestJson(
    pathWithQuery: string,
    allow404: boolean,
    outerSignal?: AbortSignal
  ): Promise<unknown> {
    if (outerSignal?.aborted) {
      throw new LyricsProviderError('aborted', 'Lyrics request was cancelled.');
    }

    const controller = new AbortController();
    let timedOut = false;

    const timeoutHandle = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, this.timeoutMs);

    const onOuterAbort = () => controller.abort();
    outerSignal?.addEventListener('abort', onOuterAbort, { once: true });

    try {
      const response = await this.fetchImpl(`${this.baseUrl}${pathWithQuery}`, {
        method: 'GET',
        headers: {
          'User-Agent': this.userAgent,
          'Lrclib-Client': this.userAgent,
          Accept: 'application/json',
        },
        signal: controller.signal,
      });

      if (allow404 && response.status === 404) {
        return null;
      }

      if (response.status === 429) {
        throw new LyricsProviderError(
          'rate_limited',
          'LRCLIB rate limit reached. Please wait a moment and retry.',
          429
        );
      }

      if (response.status >= 500) {
        throw new LyricsProviderError(
          'provider_unavailable',
          `LRCLIB service returned HTTP ${response.status}.`,
          response.status
        );
      }

      if (!response.ok) {
        throw new LyricsProviderError(
          'unknown',
          `LRCLIB request failed with HTTP ${response.status}.`,
          response.status
        );
      }

      try {
        return await response.json();
      } catch {
        throw new LyricsProviderError(
          'malformed_response',
          'LRCLIB returned invalid JSON.'
        );
      }
    } catch (err) {
      if (err instanceof LyricsProviderError) {
        throw err;
      }
      if (timedOut) {
        throw new LyricsProviderError(
          'timeout',
          `LRCLIB request timed out after ${this.timeoutMs}ms.`
        );
      }
      if (outerSignal?.aborted || (err instanceof Error && err.name === 'AbortError')) {
        throw new LyricsProviderError('aborted', 'Lyrics request was cancelled.');
      }
      throw new LyricsProviderError(
        'network',
        err instanceof Error ? err.message : 'Network error contacting LRCLIB.'
      );
    } finally {
      clearTimeout(timeoutHandle);
      outerSignal?.removeEventListener('abort', onOuterAbort);
    }
  }
}
