export type PlaybackStatus =
  | 'playing'
  | 'paused'
  | 'stopped'
  | 'changing'
  | 'opened'
  | 'closed'
  | 'unknown';

export interface NormalizedMediaTrack {
  title: string;
  artist: string;
  album: string;
  sourceAppId: string;
  sourceAppName: string;
  trackKey: string;
  hasMetadata: boolean;
  artworkId?: string | null;
  artworkDataUrl?: string | null;
}

export interface MediaSessionSummary {
  sessionId: string;
  sourceAppId: string;
  sourceAppName: string;
  playbackStatus: PlaybackStatus;
  title: string;
  artist: string;
  isSelected: boolean;
}

export type MediaDetectionStatus = 'disabled' | 'starting' | 'idle' | 'active' | 'error';

export type MediaControlAction =
  | 'play-pause'
  | 'play'
  | 'pause'
  | 'next'
  | 'previous'
  | 'seek';

export interface MediaControlCommand {
  action: MediaControlAction;
  positionMs?: number;
  sessionId?: string;
}

export interface MediaControlCapabilities {
  canPlayPause: boolean;
  canNext: boolean;
  canPrevious: boolean;
  canSeek: boolean;
}

export interface MediaDetectionState {
  enabled: boolean;
  status: MediaDetectionStatus;
  activeSessionId: string | null;
  sourceAppId: string | null;
  sourceAppName: string | null;
  playbackStatus: PlaybackStatus;
  capabilities: MediaControlCapabilities;
  positionMs: number;
  durationMs: number;
  track: NormalizedMediaTrack | null;
  sessions: MediaSessionSummary[];
  sessionCount: number;
  trackChangeSeq: number;
  lastUpdatedAtMs: number;
  errorMessage: string | null;
}
