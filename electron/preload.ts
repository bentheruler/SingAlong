import { contextBridge, ipcRenderer } from 'electron';
import {
  LyricsCandidate,
  LyricsResolutionState,
  LyricsSearchQuery,
  ManualSearchResponse,
} from './lyrics/types';
import { MediaControlCommand, MediaDetectionState } from './media/types';

export interface OverlayAction {
  type: string;
  value?: unknown;
}

contextBridge.exposeInMainWorld('electronAPI', {
  isElectron: true,
  toggleOverlay: () => ipcRenderer.send('toggle-overlay'),
  hideOverlay: () => ipcRenderer.send('hide-overlay'),
  getOverlayVisibility: (): Promise<boolean> => ipcRenderer.invoke('get-overlay-visibility'),
  syncState: (payload: unknown) => ipcRenderer.send('sync-state', payload),
  sendOverlayAction: (action: OverlayAction) => ipcRenderer.send('overlay-action', action),
  setIgnoreMouseEvents: (ignore: boolean, forward: boolean) =>
    ipcRenderer.send('set-ignore-mouse-events', ignore, forward),
  setAlwaysOnTop: (onTop: boolean) => ipcRenderer.send('set-always-on-top', onTop),
  setCloseToTray: (enabled: boolean) => ipcRenderer.send('set-close-to-tray', enabled),
  setMinimizeToTray: (enabled: boolean) => ipcRenderer.send('set-minimize-to-tray', enabled),
  setSnapToEdges: (enabled: boolean) => ipcRenderer.send('set-snap-to-edges', enabled),
  setMainWindowSurface: (options: {
    theme?: 'dark' | 'light' | 'system';
    surfaceStyle?: 'solid' | 'translucent' | 'glass';
    backgroundColor?: string;
  }) => ipcRenderer.send('set-main-window-surface', options),
  registerShortcuts: (shortcuts: { toggleOverlay?: string; lockWindow?: string }) =>
    ipcRenderer.send('register-shortcuts', shortcuts),
  mediaGetState: (): Promise<MediaDetectionState | null> => ipcRenderer.invoke('media:get-state'),
  mediaSetEnabled: (enabled: boolean): Promise<MediaDetectionState | null> =>
    ipcRenderer.invoke('media:set-enabled', enabled),
  mediaRefresh: (): Promise<MediaDetectionState | null> => ipcRenderer.invoke('media:refresh'),
  mediaControl: (command: MediaControlCommand): Promise<boolean> =>
    ipcRenderer.invoke('media:control', command),
  lyricsGetState: (): Promise<LyricsResolutionState | null> => ipcRenderer.invoke('lyrics:get-state'),
  lyricsRetry: (): Promise<LyricsResolutionState | null> => ipcRenderer.invoke('lyrics:retry'),
  lyricsSearch: (query: LyricsSearchQuery): Promise<ManualSearchResponse> =>
    ipcRenderer.invoke('lyrics:search', query),
  lyricsSelect: (candidate: LyricsCandidate): Promise<LyricsResolutionState | null> =>
    ipcRenderer.invoke('lyrics:select', candidate),
  lyricsClearOverride: (): Promise<LyricsResolutionState | null> =>
    ipcRenderer.invoke('lyrics:clear-override'),
  onStateUpdate: (callback: (payload: unknown) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, payload: unknown) => callback(payload);
    ipcRenderer.on('state-updated', listener);
    return () => ipcRenderer.removeListener('state-updated', listener);
  },
  onOverlayAction: (callback: (action: OverlayAction) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, action: OverlayAction) => callback(action);
    ipcRenderer.on('overlay-action', listener);
    return () => ipcRenderer.removeListener('overlay-action', listener);
  },
  onOverlayVisibilityChange: (callback: (visible: boolean) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, visible: boolean) => callback(visible);
    ipcRenderer.on('overlay-visibility-changed', listener);
    return () => ipcRenderer.removeListener('overlay-visibility-changed', listener);
  },
  onMediaStateChange: (callback: (state: MediaDetectionState) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, state: MediaDetectionState) => callback(state);
    ipcRenderer.on('media:state-changed', listener);
    return () => ipcRenderer.removeListener('media:state-changed', listener);
  },
  onLyricsStateChange: (callback: (state: LyricsResolutionState) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, state: LyricsResolutionState) => callback(state);
    ipcRenderer.on('lyrics:state-changed', listener);
    return () => ipcRenderer.removeListener('lyrics:state-changed', listener);
  },
});
