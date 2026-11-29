import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import {
  app,
  BrowserWindow,
  ipcMain,
  screen,
  Tray,
  Menu,
  nativeImage,
  nativeTheme,
  globalShortcut,
} from 'electron';
import { MediaService } from './media/mediaService';
import { NativeMediaBridge } from './media/nativeBridge';
import { MediaControlCommand, MediaDetectionState } from './media/types';
import { LrclibProvider } from './lyrics/lrclibProvider';
import { LyricsCache } from './lyrics/lyricsCache';
import { LyricsService } from './lyrics/lyricsService';
import { LyricsCandidate, LyricsResolutionState, LyricsSearchQuery } from './lyrics/types';
import {
  WindowStateStore,
  snapBoundsToWorkArea,
  validateOverlayBounds,
} from './windowState';

const isDev = !app.isPackaged && process.env.FLOATING_LYRICS_DEV === '1';
const devServerUrl = `http://127.0.0.1:${process.env.SINGALONG_DEV_PORT || '5273'}`;
let mainWindow: BrowserWindow | null = null;
let overlayWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let isQuitting = false;
let closeToTrayEnabled = true;
let minimizeToTrayEnabled = true;
let snapToEdgesEnabled = true;
let overlayStayOnTop = true;
let overlayClickThrough = false;
let currentStatePayload: unknown = null;
let registeredShortcutStrings: string[] = [];
let mediaService: MediaService | null = null;
let lyricsService: LyricsService | null = null;
let windowStateStore: WindowStateStore | null = null;
let saveBoundsTimer: NodeJS.Timeout | null = null;

/**
 * Generates a crisp 16x16 PNG tray icon in memory (dark rounded badge with accent waveform bars)
 * so Windows Shell_NotifyIconW displays a clean tray icon with no external asset dependencies.
 */
function createTrayIcon(): Electron.NativeImage {
  const size = 16;
  const raw = Buffer.alloc(size * (1 + size * 4), 0);

  const setPixel = (x: number, y: number, r: number, g: number, b: number, a: number) => {
    if (x < 0 || x >= size || y < 0 || y >= size) return;
    const idx = y * (1 + size * 4) + 1 + x * 4;
    raw[idx] = r;
    raw[idx + 1] = g;
    raw[idx + 2] = b;
    raw[idx + 3] = a;
  };

  for (let y = 1; y < 15; y++) {
    for (let x = 1; x < 15; x++) {
      const isCorner = (x === 1 || x === 14) && (y === 1 || y === 14);
      if (!isCorner) {
        setPixel(x, y, 22, 26, 35, 255);
      }
    }
  }

  const bars: Array<[number, number, number]> = [
    [4, 6, 10],
    [7, 4, 12],
    [8, 4, 12],
    [11, 5, 11],
  ];
  for (const [bx, yStart, yEnd] of bars) {
    for (let y = yStart; y <= yEnd; y++) {
      setPixel(bx, y, 124, 156, 255, 255);
    }
  }

  const crc32 = (buf: Buffer): number => {
    let crc = 0xffffffff;
    for (let i = 0; i < buf.length; i++) {
      crc ^= buf[i];
      for (let j = 0; j < 8; j++) {
        crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
      }
    }
    return (crc ^ 0xffffffff) >>> 0;
  };

  const makeChunk = (type: string, data: Buffer): Buffer => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const typeBuf = Buffer.from(type, 'ascii');
    const crcBuf = Buffer.alloc(4);
    crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
    return Buffer.concat([len, typeBuf, data, crcBuf]);
  };

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const idat = zlib.deflateSync(raw);

  const png = Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', idat),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);

  return nativeImage.createFromBuffer(png);
}

function getAppWindowIcon(): Electron.NativeImage {
  const iconPath = path.join(__dirname, '../build/icon.png');
  if (fs.existsSync(iconPath)) {
    const img = nativeImage.createFromPath(iconPath);
    if (!img.isEmpty()) {
      return img;
    }
  }
  return createTrayIcon();
}

function broadcastOverlayVisibility() {
  const visible = Boolean(overlayWindow && !overlayWindow.isDestroyed() && overlayWindow.isVisible());
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('overlay-visibility-changed', visible);
  }
}

function broadcastMediaState(state: MediaDetectionState) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('media:state-changed', state);
  }
  if (overlayWindow && !overlayWindow.isDestroyed() && overlayWindow.isVisible()) {
    overlayWindow.webContents.send('media:state-changed', state);
  }
}

function broadcastLyricsState(state: LyricsResolutionState) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('lyrics:state-changed', state);
  }
  if (overlayWindow && !overlayWindow.isDestroyed() && overlayWindow.isVisible()) {
    overlayWindow.webContents.send('lyrics:state-changed', state);
  }
}

function applyOverlayWindowFlags(win: BrowserWindow) {
  if (win.isDestroyed()) return;
  win.setAlwaysOnTop(overlayStayOnTop, overlayStayOnTop ? 'screen-saver' : 'normal');
  win.setIgnoreMouseEvents(overlayClickThrough, { forward: true });
  try {
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  } catch {
    // Platform-optional
  }
}

function scheduleSaveOverlayBounds(win: BrowserWindow) {
  if (!windowStateStore || win.isDestroyed()) return;
  if (saveBoundsTimer) clearTimeout(saveBoundsTimer);
  saveBoundsTimer = setTimeout(() => {
    saveBoundsTimer = null;
    if (!win.isDestroyed()) {
      windowStateStore?.setOverlayBounds(win.getBounds());
    }
  }, 250);
  saveBoundsTimer.unref();
}

function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1080,
    height: 740,
    minWidth: 920,
    minHeight: 640,
    title: 'SingAlong',
    icon: getAppWindowIcon(),
    backgroundColor: '#0b0d10',
    frame: true,
    titleBarStyle: 'hidden',
    titleBarOverlay: {
      color: '#0e1116',
      symbolColor: '#8d97ab',
      height: 40,
    },
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
    },
  });

  if (isDev) {
    mainWindow.loadURL(`${devServerUrl}?view=main`);
  } else {
    mainWindow.loadFile(path.join(__dirname, '../dist/index.html'), {
      query: { view: 'main' },
    });
  }

  mainWindow.webContents.on('did-finish-load', () => {
    if (mediaService && mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('media:state-changed', mediaService.getState());
    }
    if (lyricsService && mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('lyrics:state-changed', lyricsService.getState());
    }
  });

  mainWindow.on('minimize', () => {
    if (minimizeToTrayEnabled && tray) {
      mainWindow?.hide();
    }
  });

  mainWindow.on('close', (e) => {
    if (!isQuitting && closeToTrayEnabled && tray) {
      e.preventDefault();
      mainWindow?.hide();
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function createOverlayWindow() {
  if (overlayWindow && !overlayWindow.isDestroyed()) {
    return;
  }

  const primaryWorkArea = screen.getPrimaryDisplay().workArea;
  const allWorkAreas = screen.getAllDisplays().map((d) => d.workArea);
  const initialBounds = validateOverlayBounds(
    windowStateStore?.getOverlayBounds(),
    allWorkAreas,
    primaryWorkArea
  );

  overlayWindow = new BrowserWindow({
    width: initialBounds.width,
    height: initialBounds.height,
    minWidth: 360,
    minHeight: 130,
    x: initialBounds.x,
    y: initialBounds.y,
    frame: false,
    transparent: true,
    alwaysOnTop: overlayStayOnTop,
    skipTaskbar: true,
    hasShadow: false,
    resizable: true,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
    },
  });

  applyOverlayWindowFlags(overlayWindow);

  if (isDev) {
    overlayWindow.loadURL(`${devServerUrl}?view=overlay`);
  } else {
    overlayWindow.loadFile(path.join(__dirname, '../dist/index.html'), {
      query: { view: 'overlay' },
    });
  }

  overlayWindow.webContents.on('did-finish-load', () => {
    if (currentStatePayload && overlayWindow && !overlayWindow.isDestroyed()) {
      overlayWindow.webContents.send('state-updated', currentStatePayload);
    }
    if (mediaService && overlayWindow && !overlayWindow.isDestroyed()) {
      overlayWindow.webContents.send('media:state-changed', mediaService.getState());
    }
    if (lyricsService && overlayWindow && !overlayWindow.isDestroyed()) {
      overlayWindow.webContents.send('lyrics:state-changed', lyricsService.getState());
    }
    broadcastOverlayVisibility();
  });

  overlayWindow.on('moved', () => {
    if (!overlayWindow || overlayWindow.isDestroyed()) return;
    if (snapToEdgesEnabled) {
      const current = overlayWindow.getBounds();
      const nearest = screen.getDisplayMatching(current).workArea;
      const snapped = snapBoundsToWorkArea(current, nearest, 16);
      if (snapped.x !== current.x || snapped.y !== current.y) {
        overlayWindow.setPosition(snapped.x, snapped.y);
      }
    }
    scheduleSaveOverlayBounds(overlayWindow);
  });

  overlayWindow.on('resized', () => {
    if (!overlayWindow || overlayWindow.isDestroyed()) return;
    scheduleSaveOverlayBounds(overlayWindow);
  });

  overlayWindow.on('show', () => {
    if (overlayWindow && !overlayWindow.isDestroyed()) {
      applyOverlayWindowFlags(overlayWindow);
      if (currentStatePayload) {
        overlayWindow.webContents.send('state-updated', currentStatePayload);
      }
    }
    broadcastOverlayVisibility();
  });

  overlayWindow.on('hide', broadcastOverlayVisibility);

  overlayWindow.on('closed', () => {
    if (saveBoundsTimer) {
      clearTimeout(saveBoundsTimer);
      saveBoundsTimer = null;
    }
    overlayWindow = null;
    broadcastOverlayVisibility();
  });
}

function toggleOverlayWindow() {
  if (!overlayWindow || overlayWindow.isDestroyed()) {
    createOverlayWindow();
  } else if (overlayWindow.isVisible()) {
    overlayWindow.hide();
  } else {
    overlayWindow.show();
    applyOverlayWindowFlags(overlayWindow);
    if (currentStatePayload) {
      overlayWindow.webContents.send('state-updated', currentStatePayload);
    }
  }
  broadcastOverlayVisibility();
}

function toElectronAccelerator(shortcut: string): string {
  return shortcut
    .replace(/\s+/g, '')
    .replace(/Ctrl/gi, 'CommandOrControl');
}

function registerAppShortcuts(shortcuts?: { toggleOverlay?: string; lockWindow?: string }) {
  for (const acc of registeredShortcutStrings) {
    try {
      globalShortcut.unregister(acc);
    } catch {
      // Ignore unregister errors
    }
  }
  registeredShortcutStrings = [];

  if (!shortcuts) return;

  if (shortcuts.toggleOverlay) {
    const acc = toElectronAccelerator(shortcuts.toggleOverlay);
    try {
      if (globalShortcut.register(acc, () => toggleOverlayWindow())) {
        registeredShortcutStrings.push(acc);
      }
    } catch {
      // Invalid or reserved shortcut
    }
  }

  if (shortcuts.lockWindow) {
    const acc = toElectronAccelerator(shortcuts.lockWindow);
    try {
      if (
        globalShortcut.register(acc, () => {
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('overlay-action', { type: 'toggle-lock' });
          }
        })
      ) {
        registeredShortcutStrings.push(acc);
      }
    } catch {
      // Invalid or reserved shortcut
    }
  }
}

function createTray() {
  const icon = createTrayIcon();
  tray = new Tray(icon);
  const contextMenu = Menu.buildFromTemplate([
    {
      label: 'Open SingAlong',
      click: () => {
        if (!mainWindow || mainWindow.isDestroyed()) {
          createMainWindow();
        } else {
          mainWindow.show();
          mainWindow.focus();
        }
      },
    },
    {
      label: 'Toggle Lyrics Overlay',
      click: () => toggleOverlayWindow(),
    },
    {
      label: 'Toggle Click-Through Lock',
      click: () => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('overlay-action', { type: 'toggle-lock' });
        } else {
          overlayClickThrough = !overlayClickThrough;
          if (overlayWindow && !overlayWindow.isDestroyed()) {
            applyOverlayWindowFlags(overlayWindow);
          }
        }
      },
    },
    { type: 'separator' },
    {
      label: 'Quit SingAlong',
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]);

  tray.setToolTip('SingAlong');
  tray.setContextMenu(contextMenu);
  tray.on('double-click', () => {
    if (!mainWindow || mainWindow.isDestroyed()) {
      createMainWindow();
    } else {
      mainWindow.show();
      mainWindow.focus();
    }
  });
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();

if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow || mainWindow.isDestroyed()) {
      createMainWindow();
      return;
    }
    if (mainWindow.isMinimized()) {
      mainWindow.restore();
    }
    mainWindow.show();
    mainWindow.focus();
  });
}

app.whenReady().then(() => {
  if (!gotSingleInstanceLock) return;
  const userDataDir = app.getPath('userData');
  windowStateStore = new WindowStateStore(path.join(userDataDir, 'window-state.json'));

  lyricsService = new LyricsService({
    providers: [new LrclibProvider()],
    cache: new LyricsCache(path.join(userDataDir, 'lyrics-cache.json')),
    debounceMs: 180,
  });
  lyricsService.on('state-changed', broadcastLyricsState);

  mediaService = new MediaService({
    bridge: new NativeMediaBridge(),
    tickIntervalMs: 5000,
  });
  mediaService.on('state-changed', (state) => {
    broadcastMediaState(state);

    if (!lyricsService) return;
    if (state.enabled && state.status === 'active' && state.track && state.track.hasMetadata) {
      lyricsService.handleTrackDetected({
        trackKey: state.track.trackKey,
        title: state.track.title,
        artist: state.track.artist,
        album: state.track.album || undefined,
        durationSec: state.durationMs > 0 ? Math.round(state.durationMs / 1000) : undefined,
      });
    } else if (!state.enabled || state.status === 'idle' || state.status === 'disabled') {
      lyricsService.handleTrackDetected(null);
    }
  });

  createMainWindow();
  createTray();

  ipcMain.handle('get-overlay-visibility', () => {
    return Boolean(overlayWindow && !overlayWindow.isDestroyed() && overlayWindow.isVisible());
  });

  ipcMain.handle('media:get-state', () => {
    return mediaService ? mediaService.getState() : null;
  });

  ipcMain.handle('media:set-enabled', (_event, enabled: boolean) => {
    if (!mediaService) return null;
    return mediaService.setEnabled(Boolean(enabled));
  });

  ipcMain.handle('media:refresh', () => {
    if (!mediaService) return null;
    mediaService.refresh();
    return mediaService.getState();
  });

  ipcMain.handle('media:control', (_event, command: MediaControlCommand) => {
    if (!mediaService) return false;
    return mediaService.sendControl(command);
  });

  ipcMain.handle('lyrics:get-state', () => {
    return lyricsService ? lyricsService.getState() : null;
  });

  ipcMain.handle('lyrics:retry', () => {
    if (!lyricsService) return null;
    lyricsService.retryCurrent();
    return lyricsService.getState();
  });

  ipcMain.handle('lyrics:search', async (_event, query: LyricsSearchQuery) => {
    if (!lyricsService) {
      return { query, results: [], errorMessage: 'Lyrics service not initialized', errorCode: 'unknown' };
    }
    return lyricsService.manualSearch(query);
  });

  ipcMain.handle('lyrics:select', (_event, candidate: LyricsCandidate) => {
    if (!lyricsService) return null;
    return lyricsService.applyManualSelection(candidate);
  });

  ipcMain.handle('lyrics:clear-override', () => {
    if (!lyricsService) return null;
    lyricsService.clearManualOverride();
    return lyricsService.getState();
  });

  ipcMain.on('toggle-overlay', () => {
    toggleOverlayWindow();
  });

  ipcMain.on('hide-overlay', () => {
    if (overlayWindow && !overlayWindow.isDestroyed()) {
      overlayWindow.hide();
      broadcastOverlayVisibility();
    }
  });

  ipcMain.on('sync-state', (_event, payload: unknown) => {
    currentStatePayload = payload;
    if (overlayWindow && !overlayWindow.isDestroyed() && overlayWindow.isVisible()) {
      overlayWindow.webContents.send('state-updated', payload);
    }
  });

  ipcMain.on('overlay-action', (_event, action: { type: string; value?: unknown }) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('overlay-action', action);
    }
  });

  ipcMain.on('set-ignore-mouse-events', (_event, ignore: boolean, forward: boolean) => {
    overlayClickThrough = Boolean(ignore);
    if (overlayWindow && !overlayWindow.isDestroyed()) {
      overlayWindow.setIgnoreMouseEvents(overlayClickThrough, { forward });
    }
  });

  ipcMain.on('set-always-on-top', (_event, onTop: boolean) => {
    overlayStayOnTop = Boolean(onTop);
    if (overlayWindow && !overlayWindow.isDestroyed()) {
      overlayWindow.setAlwaysOnTop(overlayStayOnTop, overlayStayOnTop ? 'screen-saver' : 'normal');
    }
  });

  ipcMain.on('set-close-to-tray', (_event, enabled: boolean) => {
    closeToTrayEnabled = Boolean(enabled);
  });

  ipcMain.on('set-minimize-to-tray', (_event, enabled: boolean) => {
    minimizeToTrayEnabled = Boolean(enabled);
  });

  ipcMain.on('set-snap-to-edges', (_event, enabled: boolean) => {
    snapToEdgesEnabled = Boolean(enabled);
  });

  ipcMain.on(
    'set-main-window-surface',
    (
      _event,
      options: { theme?: 'dark' | 'light' | 'system'; surfaceStyle?: 'solid' | 'translucent' | 'glass'; backgroundColor?: string }
    ) => {
      const theme = options?.theme ?? 'dark';
      nativeTheme.themeSource = theme;
      const isDark = theme === 'dark' || (theme === 'system' && nativeTheme.shouldUseDarkColors);

      if (!mainWindow || mainWindow.isDestroyed()) return;

      const bgColor = isDark ? (options?.backgroundColor || '#0b0d10') : '#f3f5fa';
      try {
        mainWindow.setBackgroundColor(bgColor);
      } catch {
        // Optional
      }

      try {
        mainWindow.setTitleBarOverlay({
          color: isDark ? '#0e1116' : '#eceff6',
          symbolColor: isDark ? '#8d97ab' : '#3a4252',
          height: 40,
        });
      } catch {
        // Platform-optional
      }

      // Apply Windows 11 Mica / acrylic material when translucent or glass surface is active
      try {
        const winAny = mainWindow as unknown as {
          setBackgroundMaterial?: (material: 'auto' | 'none' | 'mica' | 'acrylic' | 'tabbed') => void;
        };
        if (typeof winAny.setBackgroundMaterial === 'function') {
          if (options?.surfaceStyle === 'glass' || options?.surfaceStyle === 'translucent') {
            winAny.setBackgroundMaterial('mica');
          } else {
            winAny.setBackgroundMaterial('none');
          }
        }
      } catch {
        // Graceful fallback on Windows 10 or non-supported builds
      }
    }
  );

  ipcMain.on(
    'register-shortcuts',
    (_event, shortcuts: { toggleOverlay?: string; lockWindow?: string }) => {
      registerAppShortcuts(shortcuts);
    }
  );

  app.on('activate', () => {
    if (!mainWindow || mainWindow.isDestroyed()) {
      createMainWindow();
    } else {
      mainWindow.show();
    }
  });
});

app.on('before-quit', () => {
  isQuitting = true;
  mediaService?.dispose();
  lyricsService?.dispose();
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  mediaService?.dispose();
  lyricsService?.dispose();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin' && (!closeToTrayEnabled || isQuitting)) {
    app.quit();
  }
});
