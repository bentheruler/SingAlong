import { EventEmitter } from 'events';

export type PlaybackStatus =
  | 'playing'
  | 'paused'
  | 'stopped'
  | 'changing'
  | 'opened'
  | 'closed'
  | 'unknown';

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

export interface RawMediaSession {
  sessionId: string;
  sourceAppId: string;
  isSystemCurrent: boolean;
  playbackStatus: PlaybackStatus;
  playbackType: string;
  capabilities?: MediaControlCapabilities;
  title: string;
  artist: string;
  albumTitle: string;
  albumArtist: string;
  subtitle: string;
  trackNumber: number;
  positionMs: number;
  durationMs: number;
  lastUpdatedTimeMs: number | null;
  artworkId?: string | null;
  artworkDataUrl?: string | null;
}

export interface BridgeSnapshot {
  type: 'snapshot';
  timestampMs: number;
  currentSessionId: string | null;
  sessions: RawMediaSession[];
}

export interface BridgeReadyMessage {
  type: 'ready';
  version: number;
}

export interface BridgeErrorMessage {
  type: 'error';
  code: string;
  message: string;
}

export type BridgeMessage = BridgeSnapshot | BridgeReadyMessage | BridgeErrorMessage;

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

export interface IMediaBridge extends EventEmitter {
  start(): void;
  stop(): void;
  refresh(): void;
  sendControl(command: MediaControlCommand): boolean;
}
