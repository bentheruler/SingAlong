import { EventEmitter } from 'events';
import { normalizeSessionMetadata, resolveFriendlySourceName } from './metadataNormalizer';
import { computeEffectivePositionMs } from './playbackMonitor';
import { selectActiveSession } from './sessionSelector';
import { TrackChangeDetector } from './trackChangeDetector';
import {
  BridgeSnapshot,
  IMediaBridge,
  MediaControlCapabilities,
  MediaControlCommand,
  MediaDetectionState,
  MediaSessionSummary,
  NormalizedMediaTrack,
  RawMediaSession,
} from './types';

export interface MediaServiceOptions {
  bridge: IMediaBridge;
  tickIntervalMs?: number;
  idleGraceMs?: number;
  now?: () => number;
}

const DEFAULT_CAPABILITIES: MediaControlCapabilities = {
  canPlayPause: false,
  canNext: false,
  canPrevious: false,
  canSeek: false,
};

function createInitialState(enabled: boolean, nowMs: number): MediaDetectionState {
  return {
    enabled,
    status: enabled ? 'starting' : 'disabled',
    activeSessionId: null,
    sourceAppId: null,
    sourceAppName: null,
    playbackStatus: 'unknown',
    capabilities: { ...DEFAULT_CAPABILITIES },
    positionMs: 0,
    durationMs: 0,
    track: null,
    sessions: [],
    sessionCount: 0,
    trackChangeSeq: 0,
    lastUpdatedAtMs: nowMs,
    errorMessage: null,
  };
}

export class MediaService extends EventEmitter {
  private readonly bridge: IMediaBridge;
  private readonly tickIntervalMs: number;
  private readonly idleGraceMs: number;
  private readonly now: () => number;
  private readonly trackDetector = new TrackChangeDetector();
  private readonly artworkCache = new Map<string, string>();
  private static readonly MAX_ARTWORK_CACHE = 50;

  private state: MediaDetectionState;
  private latestSnapshot: BridgeSnapshot | null = null;
  private latestSnapshotArrivedAtMs = 0;
  private selectedRawSession: RawMediaSession | null = null;
  private tickTimer: NodeJS.Timeout | null = null;
  private idleGraceTimer: NodeJS.Timeout | null = null;
  private disposed = false;

  constructor(options: MediaServiceOptions) {
    super();
    this.bridge = options.bridge;
    this.tickIntervalMs = options.tickIntervalMs ?? 500;
    this.idleGraceMs = options.idleGraceMs ?? 350;
    this.now = options.now ?? (() => Date.now());
    this.state = createInitialState(false, this.now());

    this.bridge.on('ready', this.handleBridgeReady);
    this.bridge.on('snapshot', this.handleBridgeSnapshot);
    this.bridge.on('error', this.handleBridgeError);
  }

  public getState(): MediaDetectionState {
    return this.state;
  }

  public setEnabled(enabled: boolean): MediaDetectionState {
    if (this.disposed) return this.state;
    if (enabled === this.state.enabled) {
      return this.state;
    }

    if (!enabled) {
      this.stopTick();
      this.clearIdleGrace();
      this.bridge.stop();
      this.latestSnapshot = null;
      this.selectedRawSession = null;
      this.trackDetector.reset();
      this.commitState({
        ...createInitialState(false, this.now()),
        trackChangeSeq: this.trackDetector.getSequence(),
      });
      return this.state;
    }

    this.commitState({
      ...createInitialState(true, this.now()),
      trackChangeSeq: this.trackDetector.getSequence(),
    });
    this.bridge.start();
    return this.state;
  }

  public refresh(): void {
    if (this.disposed || !this.state.enabled) return;

    if (this.state.status === 'error') {
      this.commitState({
        ...this.state,
        status: 'starting',
        errorMessage: null,
        lastUpdatedAtMs: this.now(),
      });
    }

    this.bridge.refresh();
  }

  public sendControl(command: MediaControlCommand): boolean {
    if (this.disposed || !this.state.enabled || this.state.status !== 'active') {
      return false;
    }

    const sessionId = command.sessionId ?? this.state.activeSessionId ?? undefined;
    const sent = this.bridge.sendControl({ ...command, sessionId });

    if (sent && command.action === 'seek' && typeof command.positionMs === 'number') {
      const nowMs = this.now();
      const clamped = Math.max(
        0,
        this.state.durationMs > 0 ? Math.min(this.state.durationMs, command.positionMs) : command.positionMs
      );
      if (this.selectedRawSession) {
        this.selectedRawSession = {
          ...this.selectedRawSession,
          positionMs: clamped,
          lastUpdatedTimeMs: nowMs,
        };
        this.latestSnapshotArrivedAtMs = nowMs;
      }
      this.commitState({
        ...this.state,
        positionMs: clamped,
        lastUpdatedAtMs: nowMs,
      });
    }

    return sent;
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.stopTick();
    this.clearIdleGrace();
    this.bridge.removeListener('ready', this.handleBridgeReady);
    this.bridge.removeListener('snapshot', this.handleBridgeSnapshot);
    this.bridge.removeListener('error', this.handleBridgeError);
    this.bridge.stop();
  }

  private handleBridgeReady = (): void => {
    if (this.disposed || !this.state.enabled) return;
    if (this.state.status === 'error') {
      this.commitState({
        ...this.state,
        status: this.latestSnapshot && this.selectedRawSession ? 'active' : 'idle',
        errorMessage: null,
        lastUpdatedAtMs: this.now(),
      });
    }
  };

  private handleBridgeError = (err: Error): void => {
    if (this.disposed || !this.state.enabled) return;
    this.stopTick();
    this.commitState({
      ...this.state,
      status: 'error',
      errorMessage: err.message || 'Windows media detection encountered an error.',
      lastUpdatedAtMs: this.now(),
    });
  };

  private handleBridgeSnapshot = (snapshot: BridgeSnapshot): void => {
    if (this.disposed || !this.state.enabled) return;

    const nowMs = this.now();
    this.latestSnapshot = snapshot;
    this.latestSnapshotArrivedAtMs = nowMs;

    const usableSessions = snapshot.sessions.filter((s) => s.playbackStatus !== 'closed');
    const selected = selectActiveSession(usableSessions, this.state.activeSessionId);
    this.selectedRawSession = selected;

    const normalizedById = new Map<string, NormalizedMediaTrack>();
    for (const s of usableSessions) {
      const normalized = normalizeSessionMetadata(s);
      if (normalized.artworkId) {
        if (normalized.artworkDataUrl) {
          this.rememberArtwork(normalized.artworkId, normalized.artworkDataUrl);
        } else {
          const cachedArt = this.touchArtwork(normalized.artworkId);
          if (cachedArt) {
            normalized.artworkDataUrl = cachedArt;
          }
        }
      }
      normalizedById.set(s.sessionId, normalized);
    }

    const sessionSummaries: MediaSessionSummary[] = usableSessions.map((s) => {
      const norm = normalizedById.get(s.sessionId)!;
      return {
        sessionId: s.sessionId,
        sourceAppId: s.sourceAppId,
        sourceAppName: norm.sourceAppName,
        playbackStatus: s.playbackStatus,
        title: norm.title,
        artist: norm.artist,
        isSelected: selected ? s.sessionId === selected.sessionId : false,
      };
    });

    if (!selected) {
      this.stopTick();
      const transitionToIdle = () => {
        if (this.disposed || !this.state.enabled) return;
        const trackResult = this.trackDetector.evaluate(null, 'unknown', null);
        this.commitState({
          enabled: true,
          status: 'idle',
          activeSessionId: null,
          sourceAppId: null,
          sourceAppName: null,
          playbackStatus: 'unknown',
          capabilities: { ...DEFAULT_CAPABILITIES },
          positionMs: 0,
          durationMs: 0,
          track: null,
          sessions: sessionSummaries,
          sessionCount: sessionSummaries.length,
          trackChangeSeq: trackResult.trackChangeSeq,
          lastUpdatedAtMs: this.now(),
          errorMessage: null,
        });
      };

      // Hold brief empty-session gaps (e.g. Chrome/Spotify Web recreating SMTC on track skip)
      if (this.state.status === 'active' && this.idleGraceMs > 0) {
        this.clearIdleGrace();
        this.idleGraceTimer = setTimeout(() => {
          this.idleGraceTimer = null;
          transitionToIdle();
        }, this.idleGraceMs);
        this.idleGraceTimer.unref();
        return;
      }

      transitionToIdle();
      return;
    }

    this.clearIdleGrace();

    const normalizedTrack = normalizedById.get(selected.sessionId)!;
    const trackResult = this.trackDetector.evaluate(
      selected.sessionId,
      selected.playbackStatus,
      normalizedTrack
    );

    const positionMs = computeEffectivePositionMs(selected, nowMs, nowMs);
    const durationMs = Math.max(0, selected.durationMs || 0);

    this.commitState({
      enabled: true,
      status: 'active',
      activeSessionId: selected.sessionId,
      sourceAppId: selected.sourceAppId,
      sourceAppName: resolveFriendlySourceName(selected.sourceAppId),
      playbackStatus: selected.playbackStatus,
      capabilities: selected.capabilities ?? {
        canPlayPause: true,
        canNext: true,
        canPrevious: true,
        canSeek: durationMs > 0,
      },
      positionMs,
      durationMs,
      track: trackResult.effectiveTrack,
      sessions: sessionSummaries,
      sessionCount: sessionSummaries.length,
      trackChangeSeq: trackResult.trackChangeSeq,
      lastUpdatedAtMs: nowMs,
      errorMessage: null,
    });

    if (selected.playbackStatus === 'playing') {
      this.ensureTick();
    } else {
      this.stopTick();
    }
  };

  private ensureTick(): void {
    if (this.tickTimer || this.disposed) return;
    this.tickTimer = setInterval(() => {
      this.onTick();
    }, this.tickIntervalMs);
    this.tickTimer.unref();
  }

  private stopTick(): void {
    if (this.tickTimer) {
      clearInterval(this.tickTimer);
      this.tickTimer = null;
    }
  }

  private clearIdleGrace(): void {
    if (this.idleGraceTimer) {
      clearTimeout(this.idleGraceTimer);
      this.idleGraceTimer = null;
    }
  }

  private onTick(): void {
    if (
      this.disposed ||
      !this.state.enabled ||
      !this.selectedRawSession ||
      this.selectedRawSession.playbackStatus !== 'playing'
    ) {
      this.stopTick();
      return;
    }

    const nowMs = this.now();
    const nextPos = computeEffectivePositionMs(
      this.selectedRawSession,
      this.latestSnapshotArrivedAtMs,
      nowMs
    );

    if (Math.abs(nextPos - this.state.positionMs) < 100) {
      return;
    }

    this.commitState({
      ...this.state,
      positionMs: nextPos,
      lastUpdatedAtMs: nowMs,
    });
  }

  private rememberArtwork(artworkId: string, dataUrl: string): void {
    if (this.artworkCache.has(artworkId)) {
      this.artworkCache.delete(artworkId);
    }
    this.artworkCache.set(artworkId, dataUrl);
    if (this.artworkCache.size > MediaService.MAX_ARTWORK_CACHE) {
      const oldestKey = this.artworkCache.keys().next().value;
      if (oldestKey !== undefined) {
        this.artworkCache.delete(oldestKey);
      }
    }
  }

  private touchArtwork(artworkId: string): string | null {
    const existing = this.artworkCache.get(artworkId);
    if (!existing) return null;
    this.artworkCache.delete(artworkId);
    this.artworkCache.set(artworkId, existing);
    return existing;
  }

  private commitState(next: MediaDetectionState): void {
    this.state = next;
    this.emit('state-changed', next);
  }
}
