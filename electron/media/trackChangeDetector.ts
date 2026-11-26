import { NormalizedMediaTrack, PlaybackStatus } from './types';

export interface TrackChangeResult {
  changed: boolean;
  trackChangeSeq: number;
  effectiveTrack: NormalizedMediaTrack | null;
}

/**
 * Tracks stable song transitions across GSMTC snapshots while preventing
 * brief `changing` states (with transient empty metadata) from flickering the UI.
 */
export class TrackChangeDetector {
  private lastSessionId: string | null = null;
  private lastTrackKey = '';
  private lastStableTrack: NormalizedMediaTrack | null = null;
  private trackChangeSeq = 0;

  public evaluate(
    sessionId: string | null,
    playbackStatus: PlaybackStatus,
    track: NormalizedMediaTrack | null
  ): TrackChangeResult {
    if (!sessionId || !track) {
      const hadTrack = this.lastTrackKey !== '' || this.lastSessionId !== null;
      this.lastSessionId = null;
      this.lastTrackKey = '';
      this.lastStableTrack = null;
      if (hadTrack) {
        this.trackChangeSeq += 1;
      }
      return {
        changed: hadTrack,
        trackChangeSeq: this.trackChangeSeq,
        effectiveTrack: null,
      };
    }

    // Preserve previous track briefly if same session is mid-skip (`changing`) with blank properties
    if (
      sessionId === this.lastSessionId &&
      playbackStatus === 'changing' &&
      !track.hasMetadata &&
      this.lastStableTrack
    ) {
      return {
        changed: false,
        trackChangeSeq: this.trackChangeSeq,
        effectiveTrack: this.lastStableTrack,
      };
    }

    const sessionChanged = sessionId !== this.lastSessionId;
    const keyChanged = track.trackKey !== this.lastTrackKey;
    const changed = sessionChanged || keyChanged;

    if (changed) {
      this.trackChangeSeq += 1;
      this.lastSessionId = sessionId;
      this.lastTrackKey = track.trackKey;
    }

    if (track.hasMetadata || sessionChanged) {
      this.lastStableTrack = track;
    }

    return {
      changed,
      trackChangeSeq: this.trackChangeSeq,
      effectiveTrack: track,
    };
  }

  public reset(): void {
    this.lastSessionId = null;
    this.lastTrackKey = '';
    this.lastStableTrack = null;
  }

  public getSequence(): number {
    return this.trackChangeSeq;
  }
}
