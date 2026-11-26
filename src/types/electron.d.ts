import {
  LyricsCandidate,
  LyricsResolutionState,
  LyricsSearchQuery,
  ManualSearchResponse,
} from './lyricsEngine';
import { MediaControlCommand, MediaDetectionState } from './media';

export interface OverlayAction {
  type: string;
  value?: unknown;
}

export interface ElectronAPI {
  isElectron: boolean;
  toggleOverlay: () => void;
  hideOverlay: () => void;
  getOverlayVisibility: () => Promise<boolean>;
  syncState: (payload: unknown) => void;
  sendOverlayAction: (action: OverlayAction) => void;
  setIgnoreMouseEvents: (ignore: boolean, forward: boolean) => void;
  setAlwaysOnTop: (onTop: boolean) => void;
  setCloseToTray: (enabled: boolean) => void;
  setMinimizeToTray: (enabled: boolean) => void;
  setSnapToEdges: (enabled: boolean) => void;
  setMainWindowSurface: (options: {
    theme?: 'dark' | 'light' | 'system';
    surfaceStyle?: 'solid' | 'translucent' | 'glass';
    backgroundColor?: string;
  }) => void;
  registerShortcuts: (shortcuts: { toggleOverlay?: string; lockWindow?: string }) => void;
  mediaGetState: () => Promise<MediaDetectionState | null>;
  mediaSetEnabled: (enabled: boolean) => Promise<MediaDetectionState | null>;
  mediaRefresh: () => Promise<MediaDetectionState | null>;
  mediaControl: (command: MediaControlCommand) => Promise<boolean>;
  lyricsGetState: () => Promise<LyricsResolutionState | null>;
  lyricsRetry: () => Promise<LyricsResolutionState | null>;
  lyricsSearch: (query: LyricsSearchQuery) => Promise<ManualSearchResponse>;
  lyricsSelect: (candidate: LyricsCandidate) => Promise<LyricsResolutionState | null>;
  lyricsClearOverride: () => Promise<LyricsResolutionState | null>;
  onStateUpdate: (callback: (payload: unknown) => void) => () => void;
  onOverlayAction: (callback: (action: OverlayAction) => void) => () => void;
  onOverlayVisibilityChange: (callback: (visible: boolean) => void) => () => void;
  onMediaStateChange: (callback: (state: MediaDetectionState) => void) => () => void;
  onLyricsStateChange: (callback: (state: LyricsResolutionState) => void) => () => void;
}

declare global {
  interface Window {
    electronAPI?: ElectronAPI;
  }
}
