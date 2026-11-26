import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Palette,
  FileMusic,
  Sliders,
  Keyboard,
  Layers,
  Play,
  Pause,
  SkipBack,
  SkipForward,
  ExternalLink,
  AppWindow,
} from 'lucide-react';
import {
  AppSettings,
  ArtworkPalette,
  MainWindowAppearanceSettings,
  OverlayAppearanceSettings,
  SongWithLyrics,
  VocalistRole,
} from './types/lyrics';
import { MediaDetectionState } from './types/media';
import {
  LyricsCandidate,
  LyricsResolutionState,
  LyricsResolutionStatus,
  ManualSearchResponse,
} from './types/lyricsEngine';
import {
  DEFAULT_OVERLAY_APPEARANCE,
  DEFAULT_SETTINGS,
  DEFAULT_WINDOW_APPEARANCE,
} from './constants/defaultSettings';
import { SAMPLE_SONGS } from './data/sampleSongs';
import {
  applyLineVocalist,
  clearAllLineVocalists,
  formatTime,
  parseLrc,
  parsePlainLyrics,
  serializeLrc,
} from './utils/lrcParser';
import {
  DEFAULT_ARTWORK_PALETTE,
  extractPaletteFromDataUrl,
  getLightSurfaceSafeAccent,
} from './utils/artworkPalette';
import { TitleBar } from './components/TitleBar';
import { MediaStatusBar } from './components/MediaStatusBar';
import { ManualLyricsSearch } from './components/ManualLyricsSearch';
import { PreviewStage } from './components/PreviewStage';
import { AppearancePanel } from './components/AppearancePanel';
import { WindowAppearancePanel } from './components/WindowAppearancePanel';
import { LiveTrackImportCandidate, LyricsEditor } from './components/LyricsEditor';
import { BehaviorPanel } from './components/BehaviorPanel';
import { ShortcutsPanel } from './components/ShortcutsPanel';
import { FloatingLyricsDisplay, findActiveLyricIndex } from './components/FloatingLyricsDisplay';
import './App.css';

type NavTab = 'appearance' | 'lyrics' | 'behavior' | 'shortcuts';
type AppearanceSubTab = 'overlay' | 'window';

interface SyncedPayload {
  settings: AppSettings;
  song: SongWithLyrics;
  palette?: ArtworkPalette | null;
  plainLyricsLines?: string[];
  lyricsStatus?: LyricsResolutionStatus;
  anchorPosMs: number;
  anchorAtMs: number;
  isPlaying: boolean;
  timingOffsetMs: number;
  liveSourceName?: string | null;
  canSeek?: boolean;
  emptyLyricsMessage?: string;
}

const STORAGE_SETTINGS_KEY = 'fl_settings_v1';
const STORAGE_SONGS_KEY = 'fl_songs_v1';
const STORAGE_CURRENT_SONG_KEY = 'fl_current_song_v1';

const MemoTitleBar = React.memo(TitleBar);
const MemoMediaStatusBar = React.memo(MediaStatusBar);
const MemoAppearancePanel = React.memo(AppearancePanel);
const MemoWindowAppearancePanel = React.memo(WindowAppearancePanel);
const MemoBehaviorPanel = React.memo(BehaviorPanel);
const MemoShortcutsPanel = React.memo(ShortcutsPanel);
const MemoLyricsEditor = React.memo(LyricsEditor);

function normalizeMatchText(value: string): string {
  return value
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function findMatchingSong(
  songs: SongWithLyrics[],
  detectedTitle: string,
  detectedArtist: string
): SongWithLyrics | null {
  const normTitle = normalizeMatchText(detectedTitle);
  if (!normTitle) return null;

  const normArtist = normalizeMatchText(detectedArtist);

  if (normArtist) {
    const exactBoth = songs.find((s) => {
      const sTitle = normalizeMatchText(s.meta.title);
      const sArtist = normalizeMatchText(s.meta.artist);
      return (
        sTitle === normTitle &&
        (sArtist.includes(normArtist) || normArtist.includes(sArtist))
      );
    });
    if (exactBoth) return exactBoth;
  }

  return songs.find((s) => normalizeMatchText(s.meta.title) === normTitle) || null;
}

function matchesShortcut(e: KeyboardEvent, binding: string): boolean {
  if (!binding) return false;
  const parts = binding.split('+').map((p) => p.trim().toLowerCase());
  const mainKey = parts[parts.length - 1];
  const needCtrl = parts.includes('ctrl') || parts.includes('commandorcontrol');
  const needAlt = parts.includes('alt');
  const needShift = parts.includes('shift');

  if (e.ctrlKey !== needCtrl || e.altKey !== needAlt || e.shiftKey !== needShift) {
    return false;
  }

  let pressed = e.key.toLowerCase();
  if (pressed === ' ') pressed = 'space';
  else if (pressed === 'arrowright') pressed = 'right';
  else if (pressed === 'arrowleft') pressed = 'left';
  else if (pressed === 'arrowup') pressed = 'up';
  else if (pressed === 'arrowdown') pressed = 'down';

  return pressed === mainKey;
}

function loadSavedSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(STORAGE_SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw);
    return {
      appearance: { ...DEFAULT_SETTINGS.appearance, ...parsed.appearance },
      windowAppearance: { ...DEFAULT_SETTINGS.windowAppearance, ...parsed.windowAppearance },
      shortcuts: { ...DEFAULT_SETTINGS.shortcuts, ...parsed.shortcuts },
      general: { ...DEFAULT_SETTINGS.general, ...parsed.general },
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function loadSavedSongs(): SongWithLyrics[] {
  try {
    const raw = localStorage.getItem(STORAGE_SONGS_KEY);
    if (!raw) return SAMPLE_SONGS;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed.map((song: SongWithLyrics) => {
        const sample = SAMPLE_SONGS.find((s) => s.meta.id === song?.meta?.id);
        const restoredLyrics =
          Array.isArray(song.lyrics) && song.lyrics.length > 0
            ? song.lyrics
            : song.rawLrc
              ? parseLrc(song.rawLrc)
              : [];
        if (sample && !song.meta.artworkDataUrl && sample.meta.artworkDataUrl) {
          return {
            ...song,
            lyrics: restoredLyrics,
            meta: {
              ...song.meta,
              artworkId: sample.meta.artworkId,
              artworkDataUrl: sample.meta.artworkDataUrl,
            },
          };
        }
        return { ...song, lyrics: restoredLyrics };
      });
    }
    return SAMPLE_SONGS;
  } catch {
    return SAMPLE_SONGS;
  }
}

function loadInitialSongId(songs: SongWithLyrics[]): string {
  try {
    const savedId = localStorage.getItem(STORAGE_CURRENT_SONG_KEY);
    if (savedId && songs.some((s) => s.meta.id === savedId)) {
      return savedId;
    }
  } catch {
    // Ignore storage errors
  }
  return songs[0]?.meta.id || SAMPLE_SONGS[0].meta.id;
}

const StandaloneOverlayView: React.FC = () => {
  const [state, setState] = useState<SyncedPayload>(() => {
    const savedSongs = loadSavedSongs();
    const initialId = loadInitialSongId(savedSongs);
    const initialSong = savedSongs.find((s) => s.meta.id === initialId) || savedSongs[0];
    const startMs = initialSong.lyrics[1]?.timeMs ?? 15600;
    return {
      settings: loadSavedSettings(),
      song: initialSong,
      palette: DEFAULT_ARTWORK_PALETTE,
      plainLyricsLines: [],
      lyricsStatus: 'synced',
      anchorPosMs: startMs,
      anchorAtMs: Date.now(),
      isPlaying: true,
      timingOffsetMs: 0,
      liveSourceName: null,
      canSeek: true,
    };
  });
  const [activeIndex, setActiveIndex] = useState<number>(() =>
    findActiveLyricIndex(state.song.lyrics, state.anchorPosMs)
  );
  const currentTimeRef = useRef<number>(state.anchorPosMs);

  useEffect(() => {
    document.documentElement.classList.add('view-overlay');
    return () => {
      document.documentElement.classList.remove('view-overlay');
    };
  }, []);

  useEffect(() => {
    if (!window.electronAPI) return;
    const unsub = window.electronAPI.onStateUpdate((payload) => {
      if (payload && typeof payload === 'object') {
        const next = payload as SyncedPayload;
        setState(next);
        currentTimeRef.current = next.anchorPosMs;
        setActiveIndex(
          findActiveLyricIndex(next.song.lyrics, Math.max(0, next.anchorPosMs + next.timingOffsetMs))
        );
      }
    });
    return unsub;
  }, []);

  const hasSyncedLyrics = state.song.lyrics.length > 0;

  useEffect(() => {
    const computeAndSync = () => {
      const elapsed = state.isPlaying ? Math.max(0, Date.now() - state.anchorAtMs) : 0;
      let next = state.anchorPosMs + elapsed;
      const limit = state.song.meta.durationMs;
      if (limit > 0 && next >= limit) {
        next = window.electronAPI ? limit : next % limit;
      }
      currentTimeRef.current = next;
      const nextIdx = findActiveLyricIndex(
        state.song.lyrics,
        Math.max(0, next + state.timingOffsetMs)
      );
      setActiveIndex((prev) => (prev === nextIdx ? prev : nextIdx));
    };

    computeAndSync();
    if (!state.isPlaying || !hasSyncedLyrics) return;

    const timer = window.setInterval(computeAndSync, 200);
    return () => window.clearInterval(timer);
  }, [
    state.isPlaying,
    hasSyncedLyrics,
    state.anchorPosMs,
    state.anchorAtMs,
    state.timingOffsetMs,
    state.song.lyrics,
    state.song.meta.durationMs,
  ]);

  const effectiveOverlayTimeMs = currentTimeRef.current + state.timingOffsetMs;

  return (
    <div className="standalone-overlay-root">
      <FloatingLyricsDisplay
        lyrics={state.song.lyrics}
        plainLyricsLines={state.plainLyricsLines}
        lyricsStatus={state.lyricsStatus}
        currentTimeMs={effectiveOverlayTimeMs}
        anchorPosMs={state.anchorPosMs}
        anchorAtMs={state.anchorAtMs}
        timingOffsetMs={state.timingOffsetMs}
        activeIndexOverride={activeIndex}
        songTitle={state.song.meta.title}
        artist={state.song.meta.artist}
        artworkDataUrl={state.song.meta.artworkDataUrl}
        palette={state.palette}
        sourceLabel={state.liveSourceName}
        emptyMessage={state.emptyLyricsMessage}
        appearance={state.settings.appearance}
        isPlaying={state.isPlaying}
        durationMs={state.song.meta.durationMs}
        onSeek={
          state.canSeek === false
            ? undefined
            : (timeMs) => {
                if (window.electronAPI) {
                  window.electronAPI.sendOverlayAction({ type: 'seek', value: timeMs });
                } else {
                  currentTimeRef.current = timeMs;
                  setState((prev) => ({
                    ...prev,
                    anchorPosMs: timeMs,
                    anchorAtMs: Date.now(),
                  }));
                }
              }
        }
        onTogglePlay={() => {
          if (window.electronAPI) {
            window.electronAPI.sendOverlayAction({ type: 'toggle-play' });
          } else {
            setState((prev) => ({
              ...prev,
              anchorPosMs: currentTimeRef.current,
              anchorAtMs: Date.now(),
              isPlaying: !prev.isPlaying,
            }));
          }
        }}
        onToggleLock={() => {
          if (window.electronAPI) {
            window.electronAPI.sendOverlayAction({ type: 'toggle-lock' });
          }
        }}
        onHide={() => {
          if (window.electronAPI) {
            window.electronAPI.hideOverlay();
          }
        }}
      />
    </div>
  );
};

export function App() {
  const isOverlayView = useMemo(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('view') === 'overlay';
  }, []);

  if (isOverlayView) {
    return <StandaloneOverlayView />;
  }

  return <MainControlWindow />;
}

const MainControlWindow: React.FC = () => {
  const [activeTab, setActiveTab] = useState<NavTab>('appearance');
  const [appearanceSubTab, setAppearanceSubTab] = useState<AppearanceSubTab>('overlay');
  const [settings, setSettings] = useState<AppSettings>(loadSavedSettings);
  const [songs, setSongs] = useState<SongWithLyrics[]>(loadSavedSongs);
  const [currentSongId, setCurrentSongId] = useState<string>(() =>
    loadInitialSongId(loadSavedSongs())
  );
  const [sampleAnchor, setSampleAnchor] = useState<{ posMs: number; atMs: number }>({
    posMs: 15600,
    atMs: Date.now(),
  });
  const [currentTimeMs, setCurrentTimeMs] = useState<number>(15600);
  const [isPlaying, setIsPlaying] = useState<boolean>(true);
  const [timingOffsetMs, setTimingOffsetMs] = useState<number>(0);
  const [overlayVisible, setOverlayVisible] = useState<boolean>(false);
  const [browserNotice, setBrowserNotice] = useState<boolean>(false);
  const [mediaState, setMediaState] = useState<MediaDetectionState | null>(null);
  const [lyricsState, setLyricsState] = useState<LyricsResolutionState | null>(null);
  const [showManualSearch, setShowManualSearch] = useState<boolean>(false);
  const [liveInterpolatedTimeMs, setLiveInterpolatedTimeMs] = useState<number>(0);
  const [isWindowVisible, setIsWindowVisible] = useState<boolean>(() => !document.hidden);
  const [activePalette, setActivePalette] = useState<ArtworkPalette>(DEFAULT_ARTWORK_PALETTE);
  const [systemPrefersDark, setSystemPrefersDark] = useState<boolean>(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-color-scheme: dark)').matches
      : true
  );

  const sampleAnchorRef = useRef<{ posMs: number; atMs: number }>(sampleAnchor);
  const liveAnchorRef = useRef<{ basePosMs: number; anchoredAtMs: number; durationMs: number }>({
    basePosMs: 0,
    anchoredAtMs: Date.now(),
    durationMs: 0,
  });

  const isElectron = Boolean(window.electronAPI);

  const sampleSong = useMemo(
    () => songs.find((s) => s.meta.id === currentSongId) || songs[0],
    [songs, currentSongId]
  );

  // Track document visibility so we pause renderer UI clock ticks while hidden in tray/minimized
  useEffect(() => {
    const onVisibilityChange = () => {
      const visible = !document.hidden;
      setIsWindowVisible(visible);
      if (visible) {
        const { basePosMs, anchoredAtMs, durationMs } = liveAnchorRef.current;
        const elapsed = Math.max(0, Date.now() - anchoredAtMs);
        const liveNext = basePosMs + elapsed;
        setLiveInterpolatedTimeMs(durationMs > 0 ? Math.min(durationMs, liveNext) : liveNext);
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => document.removeEventListener('visibilitychange', onVisibilityChange);
  }, []);

  // Listen to OS dark/light theme when Window theme is set to 'system'
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => setSystemPrefersDark(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  // Persist settings
  useEffect(() => {
    document.documentElement.dataset.theme = settings.general.themeMode;
    try {
      localStorage.setItem(STORAGE_SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      // Ignore storage quota errors
    }
  }, [settings]);

  // Persist songs & active library selection
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_SONGS_KEY, JSON.stringify(songs));
    } catch {
      // Ignore storage quota errors
    }
  }, [songs]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_CURRENT_SONG_KEY, currentSongId);
    } catch {
      // Ignore storage quota errors
    }
  }, [currentSongId]);

  // Connect automatic Windows GSMTC media detection + LRCLIB lyrics resolution in Electron
  useEffect(() => {
    const api = window.electronAPI;
    if (!api) return;

    const unsubMedia = api.onMediaStateChange((nextState) => {
      setMediaState(nextState);
    });
    const unsubLyrics = api.onLyricsStateChange((nextLyrics) => {
      setLyricsState(nextLyrics);
    });

    api
      .mediaSetEnabled(settings.general.autoDetectMedia)
      .then((initial) => {
        if (initial) setMediaState(initial);
      })
      .catch(() => {});

    api
      .lyricsGetState()
      .then((initialLyrics) => {
        if (initialLyrics) setLyricsState(initialLyrics);
      })
      .catch(() => {});

    return () => {
      unsubMedia();
      unsubLyrics();
    };
  }, [settings.general.autoDetectMedia]);

  // Reset per-song timing offset when live track changes
  const activeTrackSeq = mediaState?.trackChangeSeq ?? 0;
  useEffect(() => {
    if (activeTrackSeq > 0) {
      setTimingOffsetMs(0);
    }
  }, [activeTrackSeq]);

  const isLiveMediaActive = Boolean(
    isElectron &&
      settings.general.autoDetectMedia &&
      mediaState &&
      mediaState.status === 'active' &&
      mediaState.track
  );

  // Sync local anchor whenever MediaService emits a position/status update
  useEffect(() => {
    if (!isLiveMediaActive || !mediaState) return;
    liveAnchorRef.current = {
      basePosMs: mediaState.positionMs,
      anchoredAtMs: Date.now(),
      durationMs: mediaState.durationMs,
    };
    setLiveInterpolatedTimeMs(mediaState.positionMs);
  }, [
    isLiveMediaActive,
    mediaState?.positionMs,
    mediaState?.durationMs,
    mediaState?.playbackStatus,
    mediaState?.activeSessionId,
    mediaState?.trackChangeSeq,
  ]);

  const localMatchedSong = useMemo(() => {
    if (!isLiveMediaActive || !mediaState?.track) return null;
    return findMatchingSong(songs, mediaState.track.title, mediaState.track.artist);
  }, [isLiveMediaActive, mediaState?.track, songs]);

  const parsedRemoteSynced = useMemo(() => {
    if (!lyricsState?.syncedLyrics) return [];
    return parseLrc(lyricsState.syncedLyrics);
  }, [lyricsState?.syncedLyrics]);

  const parsedRemotePlain = useMemo(() => {
    if (!lyricsState?.plainLyrics) return [];
    return parsePlainLyrics(lyricsState.plainLyrics);
  }, [lyricsState?.plainLyrics]);

  const hasLiveSyncedLyrics = Boolean(
    localMatchedSong ||
      (lyricsState &&
        mediaState?.track &&
        lyricsState.trackKey === mediaState.track.trackKey &&
        lyricsState.status === 'synced' &&
        parsedRemoteSynced.length > 0)
  );

  // Smooth 250ms synced scrubber tick / 1000ms plain (leaf FloatingLyricsDisplay handles 30fps sweep)
  useEffect(() => {
    if (!isWindowVisible || !isLiveMediaActive || mediaState?.playbackStatus !== 'playing') return;

    const intervalMs = hasLiveSyncedLyrics ? 250 : 1000;
    const timer = window.setInterval(() => {
      const { basePosMs, anchoredAtMs, durationMs } = liveAnchorRef.current;
      const elapsed = Math.max(0, Date.now() - anchoredAtMs);
      const next = basePosMs + elapsed;
      setLiveInterpolatedTimeMs(durationMs > 0 ? Math.min(durationMs, next) : next);
    }, intervalMs);

    return () => window.clearInterval(timer);
  }, [
    isWindowVisible,
    isLiveMediaActive,
    mediaState?.playbackStatus,
    hasLiveSyncedLyrics,
  ]);

  const activePresentation = useMemo(() => {
    if (!isLiveMediaActive || !mediaState?.track) {
      return {
        song: sampleSong,
        plainLyricsLines: [] as string[],
        lyricsStatus: 'synced' as LyricsResolutionStatus,
        timeMs: currentTimeMs,
        anchorPosMs: sampleAnchor.posMs,
        anchorAtMs: sampleAnchor.atMs,
        playing: isPlaying,
        liveSourceName: null as string | null,
        emptyLyricsMessage: undefined as string | undefined,
        hasLocalMatch: false,
      };
    }

    const detected = mediaState.track;
    const sourceName = mediaState.sourceAppName || detected.sourceAppName;
    const livePlaying = mediaState.playbackStatus === 'playing';
    const resolvedArtUrl = detected.artworkDataUrl || localMatchedSong?.meta.artworkDataUrl;
    const resolvedArtId = detected.artworkId || localMatchedSong?.meta.artworkId;
    const baseSongMeta = {
      id: mediaState.activeSessionId || 'live-track',
      title: detected.title || 'Untitled Track',
      artist: detected.artist || sourceName || 'Unknown Artist',
      album: detected.album || undefined,
      durationMs: mediaState.durationMs,
      artworkId: resolvedArtId || undefined,
      artworkDataUrl: resolvedArtUrl || undefined,
    };

    const lyricsBelongsToCurrentTrack =
      lyricsState !== null && lyricsState.trackKey === detected.trackKey;

    const anchorPosMs = liveAnchorRef.current.basePosMs;
    const anchorAtMs = liveAnchorRef.current.anchoredAtMs;

    if (lyricsBelongsToCurrentTrack && lyricsState.isManualOverride) {
      if (lyricsState.status === 'synced' && parsedRemoteSynced.length > 0) {
        return {
          song: { meta: baseSongMeta, lyrics: parsedRemoteSynced },
          plainLyricsLines: [] as string[],
          lyricsStatus: 'synced' as LyricsResolutionStatus,
          timeMs: liveInterpolatedTimeMs,
          anchorPosMs,
          anchorAtMs,
          playing: livePlaying,
          liveSourceName: sourceName,
          emptyLyricsMessage: undefined,
          hasLocalMatch: false,
        };
      }
      if (lyricsState.status === 'plain' && parsedRemotePlain.length > 0) {
        return {
          song: { meta: baseSongMeta, lyrics: [] },
          plainLyricsLines: parsedRemotePlain,
          lyricsStatus: 'plain' as LyricsResolutionStatus,
          timeMs: liveInterpolatedTimeMs,
          anchorPosMs,
          anchorAtMs,
          playing: livePlaying,
          liveSourceName: sourceName,
          emptyLyricsMessage: undefined,
          hasLocalMatch: false,
        };
      }
    }

    if (localMatchedSong) {
      return {
        song: {
          ...localMatchedSong,
          meta: {
            ...localMatchedSong.meta,
            artworkId: resolvedArtId || localMatchedSong.meta.artworkId,
            artworkDataUrl: resolvedArtUrl || localMatchedSong.meta.artworkDataUrl,
          },
        },
        plainLyricsLines: [] as string[],
        lyricsStatus: 'synced' as LyricsResolutionStatus,
        timeMs: liveInterpolatedTimeMs,
        anchorPosMs,
        anchorAtMs,
        playing: livePlaying,
        liveSourceName: sourceName,
        emptyLyricsMessage: undefined,
        hasLocalMatch: true,
      };
    }

    if (!lyricsBelongsToCurrentTrack || lyricsState.status === 'loading') {
      return {
        song: { meta: baseSongMeta, lyrics: [] },
        plainLyricsLines: [] as string[],
        lyricsStatus: 'loading' as LyricsResolutionStatus,
        timeMs: liveInterpolatedTimeMs,
        anchorPosMs,
        anchorAtMs,
        playing: livePlaying,
        liveSourceName: sourceName,
        emptyLyricsMessage: undefined,
        hasLocalMatch: false,
      };
    }

    if (lyricsState.status === 'synced' && parsedRemoteSynced.length > 0) {
      return {
        song: { meta: baseSongMeta, lyrics: parsedRemoteSynced },
        plainLyricsLines: [] as string[],
        lyricsStatus: 'synced' as LyricsResolutionStatus,
        timeMs: liveInterpolatedTimeMs,
        anchorPosMs,
        anchorAtMs,
        playing: livePlaying,
        liveSourceName: sourceName,
        emptyLyricsMessage: undefined,
        hasLocalMatch: false,
      };
    }

    if (lyricsState.status === 'plain' && parsedRemotePlain.length > 0) {
      return {
        song: { meta: baseSongMeta, lyrics: [] },
        plainLyricsLines: parsedRemotePlain,
        lyricsStatus: 'plain' as LyricsResolutionStatus,
        timeMs: liveInterpolatedTimeMs,
        anchorPosMs,
        anchorAtMs,
        playing: livePlaying,
        liveSourceName: sourceName,
        emptyLyricsMessage: undefined,
        hasLocalMatch: false,
      };
    }

    if (lyricsState.status === 'instrumental') {
      return {
        song: { meta: baseSongMeta, lyrics: [] },
        plainLyricsLines: [] as string[],
        lyricsStatus: 'instrumental' as LyricsResolutionStatus,
        timeMs: liveInterpolatedTimeMs,
        anchorPosMs,
        anchorAtMs,
        playing: livePlaying,
        liveSourceName: sourceName,
        emptyLyricsMessage: 'Marked as instrumental on LRCLIB',
        hasLocalMatch: false,
      };
    }

    if (lyricsState.status === 'error') {
      return {
        song: { meta: baseSongMeta, lyrics: [] },
        plainLyricsLines: [] as string[],
        lyricsStatus: 'error' as LyricsResolutionStatus,
        timeMs: liveInterpolatedTimeMs,
        anchorPosMs,
        anchorAtMs,
        playing: livePlaying,
        liveSourceName: sourceName,
        emptyLyricsMessage: lyricsState.errorMessage || 'Could not retrieve lyrics from LRCLIB',
        hasLocalMatch: false,
      };
    }

    return {
      song: { meta: baseSongMeta, lyrics: [] },
      plainLyricsLines: [] as string[],
      lyricsStatus: 'not_found' as LyricsResolutionStatus,
      timeMs: liveInterpolatedTimeMs,
      anchorPosMs,
      anchorAtMs,
      playing: livePlaying,
      liveSourceName: sourceName,
      emptyLyricsMessage: 'No lyrics found on LRCLIB — try manual search',
      hasLocalMatch: false,
    };
  }, [
    isLiveMediaActive,
    mediaState,
    sampleSong,
    currentTimeMs,
    sampleAnchor.posMs,
    sampleAnchor.atMs,
    liveInterpolatedTimeMs,
    isPlaying,
    localMatchedSong,
    lyricsState,
    parsedRemoteSynced,
    parsedRemotePlain,
  ]);

  // Extract palette once per track artwork (cached by artworkId)
  const currentArtworkId =
    activePresentation.song.meta.artworkId || activePresentation.song.meta.id;
  const currentArtworkDataUrl = activePresentation.song.meta.artworkDataUrl;

  useEffect(() => {
    let cancelled = false;
    if (!currentArtworkDataUrl) {
      setActivePalette(DEFAULT_ARTWORK_PALETTE);
      return;
    }
    extractPaletteFromDataUrl(currentArtworkId, currentArtworkDataUrl).then((pal) => {
      if (!cancelled) {
        setActivePalette(pal);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [currentArtworkId, currentArtworkDataUrl]);

  // Apply Main Window theme, glass/surface style, typography & density CSS variables
  const winApp = settings.windowAppearance;
  const effectiveWindowDark =
    winApp.theme === 'dark' || (winApp.theme === 'system' && systemPrefersDark);

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.windowTheme = effectiveWindowDark ? 'dark' : 'light';
    root.dataset.density = winApp.layoutDensity;
    root.dataset.motion = winApp.animationPreference;

    const rawAccent =
      winApp.colorSource === 'auto' ? activePalette.primaryAccent : winApp.customAccent;
    const effectiveAccent = effectiveWindowDark
      ? rawAccent
      : getLightSurfaceSafeAccent(rawAccent);

    root.style.setProperty('--accent-primary', effectiveAccent);
    root.style.setProperty('--accent-primary-hover', effectiveAccent);
    root.style.setProperty('--sidebar-width', `${winApp.sidebarWidth}px`);
    root.style.setProperty('--window-font-family', winApp.fontFamily);
    root.style.setProperty('--window-font-weight', winApp.fontWeight);
    root.style.setProperty('--window-radius', `${winApp.cornerRadius}px`);
    root.style.setProperty('--window-surface-blur', `${winApp.backgroundBlur}px`);
    root.style.setProperty('--window-panel-alpha', String(winApp.panelTransparency));

    const borderAlpha = Math.max(0, Math.min(0.45, winApp.borderIntensity * 0.25)).toFixed(3);
    root.style.setProperty(
      '--glass-border',
      effectiveWindowDark ? `rgba(255, 255, 255, ${borderAlpha})` : `rgba(20, 28, 46, ${borderAlpha})`
    );
    if (winApp.surfaceStyle !== 'solid') {
      root.style.setProperty(
        '--bg-surface-lowest',
        effectiveWindowDark
          ? `rgba(18, 21, 28, ${winApp.panelTransparency.toFixed(2)})`
          : `rgba(255, 255, 255, ${winApp.panelTransparency.toFixed(2)})`
      );
    } else {
      root.style.removeProperty('--bg-surface-lowest');
    }

    window.electronAPI?.setMainWindowSurface({
      theme: winApp.theme,
      surfaceStyle: winApp.surfaceStyle,
      backgroundColor: winApp.backgroundColor,
    });
  }, [winApp, effectiveWindowDark, activePalette.primaryAccent]);

  // Sample playback scrubber clock (250ms, paused when hidden or in live mode; leaf handles 30fps word sweep)
  useEffect(() => {
    if (!isWindowVisible || !isPlaying || isLiveMediaActive) return;
    const timer = window.setInterval(() => {
      const elapsed = Math.max(0, Date.now() - sampleAnchor.atMs);
      const limit = sampleSong.meta.durationMs || 240000;
      const next = sampleAnchor.posMs + elapsed;
      if (next >= limit) {
        setSampleAnchor({ posMs: 0, atMs: Date.now() });
        setCurrentTimeMs(0);
      } else {
        setCurrentTimeMs(next);
      }
    }, 250);
    return () => window.clearInterval(timer);
  }, [isWindowVisible, isPlaying, isLiveMediaActive, sampleSong.meta.durationMs, sampleAnchor]);

  const updateSampleAnchor = useCallback((posMs: number, atMs: number) => {
    sampleAnchorRef.current = { posMs, atMs };
    setSampleAnchor({ posMs, atMs });
  }, []);

  const handleTogglePlay = useCallback(() => {
    if (isLiveMediaActive && window.electronAPI) {
      window.electronAPI.mediaControl({ action: 'play-pause' }).catch(() => {});
      return;
    }
    const anchor = sampleAnchorRef.current;
    const elapsed = isPlaying ? Math.max(0, Date.now() - anchor.atMs) : 0;
    const limit = sampleSong.meta.durationMs || 240000;
    const exactPos = Math.min(limit, anchor.posMs + elapsed);
    updateSampleAnchor(exactPos, Date.now());
    setCurrentTimeMs(exactPos);
    setIsPlaying((p) => !p);
  }, [isLiveMediaActive, isPlaying, sampleSong.meta.durationMs, updateSampleAnchor]);

  const handleSeek = useCallback(
    (timeMs: number) => {
      if (isLiveMediaActive && window.electronAPI) {
        liveAnchorRef.current = {
          basePosMs: timeMs,
          anchoredAtMs: Date.now(),
          durationMs: mediaState?.durationMs ?? 0,
        };
        setLiveInterpolatedTimeMs(timeMs);
        window.electronAPI
          .mediaControl({ action: 'seek', positionMs: timeMs })
          .catch(() => {});
        return;
      }
      updateSampleAnchor(timeMs, Date.now());
      setCurrentTimeMs(timeMs);
    },
    [isLiveMediaActive, mediaState?.durationMs, updateSampleAnchor]
  );

  const handleSelectSong = useCallback((song: SongWithLyrics) => {
    const startMs = song.lyrics[1]?.timeMs ?? 0;
    setCurrentSongId(song.meta.id);
    updateSampleAnchor(startMs, Date.now());
    setCurrentTimeMs(startMs);
    setTimingOffsetMs(0);
  }, [updateSampleAnchor]);

  const handlePrevTrack = useCallback(() => {
    if (isLiveMediaActive && window.electronAPI) {
      window.electronAPI.mediaControl({ action: 'previous' }).catch(() => {});
      return;
    }
    const idx = songs.findIndex((s) => s.meta.id === sampleSong.meta.id);
    const prevIdx = (idx - 1 + songs.length) % songs.length;
    handleSelectSong(songs[prevIdx]);
  }, [isLiveMediaActive, songs, sampleSong.meta.id, handleSelectSong]);

  const handleNextTrack = useCallback(() => {
    if (isLiveMediaActive && window.electronAPI) {
      window.electronAPI.mediaControl({ action: 'next' }).catch(() => {});
      return;
    }
    const idx = songs.findIndex((s) => s.meta.id === sampleSong.meta.id);
    const nextIdx = (idx + 1) % songs.length;
    handleSelectSong(songs[nextIdx]);
  }, [isLiveMediaActive, songs, sampleSong.meta.id, handleSelectSong]);

  // Wire window keyboard shortcuts (Space, Alt+Left, Alt+Right, Ctrl+[, Ctrl+])
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (matchesShortcut(e, settings.shortcuts.playPause)) {
        e.preventDefault();
        handleTogglePlay();
      } else if (matchesShortcut(e, settings.shortcuts.prevTrack)) {
        e.preventDefault();
        handlePrevTrack();
      } else if (matchesShortcut(e, settings.shortcuts.nextTrack)) {
        e.preventDefault();
        handleNextTrack();
      } else if (matchesShortcut(e, settings.shortcuts.offsetBackward)) {
        e.preventDefault();
        setTimingOffsetMs((o) => o - 500);
      } else if (matchesShortcut(e, settings.shortcuts.offsetForward)) {
        e.preventDefault();
        setTimingOffsetMs((o) => o + 500);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [settings.shortcuts, handleTogglePlay, handlePrevTrack, handleNextTrack]);

  const liveCanSeek = !isLiveMediaActive || (mediaState?.capabilities?.canSeek ?? false);

  // Sync overlay state ONLY on real changes (track, settings, lyrics, anchor, offset, play/pause)
  // — never 10 times/sec during steady playback!
  useEffect(() => {
    if (!window.electronAPI) return;
    window.electronAPI.syncState({
      settings,
      song: activePresentation.song,
      palette: activePalette,
      plainLyricsLines: activePresentation.plainLyricsLines,
      lyricsStatus: activePresentation.lyricsStatus,
      anchorPosMs: activePresentation.anchorPosMs,
      anchorAtMs: activePresentation.anchorAtMs,
      isPlaying: activePresentation.playing,
      timingOffsetMs,
      liveSourceName: activePresentation.liveSourceName,
      canSeek: liveCanSeek,
      emptyLyricsMessage: activePresentation.emptyLyricsMessage,
    });
  }, [
    settings,
    activePresentation.song,
    activePalette,
    activePresentation.plainLyricsLines,
    activePresentation.lyricsStatus,
    activePresentation.anchorPosMs,
    activePresentation.anchorAtMs,
    activePresentation.playing,
    activePresentation.liveSourceName,
    activePresentation.emptyLyricsMessage,
    timingOffsetMs,
    liveCanSeek,
  ]);

  // Sync Electron desktop properties
  useEffect(() => {
    if (!window.electronAPI) return;
    window.electronAPI.setAlwaysOnTop(settings.appearance.stayOnTop);
    window.electronAPI.setIgnoreMouseEvents(settings.appearance.clickThrough, true);
    window.electronAPI.setCloseToTray(settings.general.closeToTray);
    window.electronAPI.setMinimizeToTray(settings.general.minimizeToTray);
    window.electronAPI.setSnapToEdges(settings.general.snapToEdges);
    window.electronAPI.registerShortcuts({
      toggleOverlay: settings.shortcuts.toggleOverlay,
      lockWindow: settings.shortcuts.lockWindow,
    });
  }, [
    settings.appearance.stayOnTop,
    settings.appearance.clickThrough,
    settings.general.closeToTray,
    settings.general.minimizeToTray,
    settings.general.snapToEdges,
    settings.shortcuts.toggleOverlay,
    settings.shortcuts.lockWindow,
  ]);

  // Listen to Electron overlay events & actions
  useEffect(() => {
    if (!window.electronAPI) return;

    window.electronAPI.getOverlayVisibility().then(setOverlayVisible).catch(() => {});

    const unsubVis = window.electronAPI.onOverlayVisibilityChange((vis) => {
      setOverlayVisible(vis);
    });

    const unsubAction = window.electronAPI.onOverlayAction((action) => {
      if (action.type === 'toggle-play') {
        handleTogglePlay();
      } else if (action.type === 'seek' && typeof action.value === 'number') {
        handleSeek(action.value);
      } else if (action.type === 'toggle-lock') {
        setSettings((prev) => ({
          ...prev,
          appearance: {
            ...prev.appearance,
            clickThrough: !prev.appearance.clickThrough,
          },
        }));
      }
    });

    return () => {
      unsubVis();
      unsubAction();
    };
  }, [handleTogglePlay, handleSeek]);

  const updateAppearance = useCallback((patch: Partial<OverlayAppearanceSettings>) => {
    setSettings((prev) => ({
      ...prev,
      appearance: { ...prev.appearance, ...patch },
    }));
  }, []);

  const updateWindowAppearance = useCallback((patch: Partial<MainWindowAppearanceSettings>) => {
    setSettings((prev) => ({
      ...prev,
      windowAppearance: { ...prev.windowAppearance, ...patch },
    }));
  }, []);

  const handleRestoreOverlayDefaults = useCallback(() => {
    setSettings((prev) => ({
      ...prev,
      appearance: { ...DEFAULT_OVERLAY_APPEARANCE },
    }));
  }, []);

  const handleRestoreWindowDefaults = useCallback(() => {
    setSettings((prev) => ({
      ...prev,
      windowAppearance: { ...DEFAULT_WINDOW_APPEARANCE },
    }));
  }, []);

  const updateGeneral = useCallback((patch: Partial<AppSettings['general']>) => {
    setSettings((prev) => ({
      ...prev,
      general: { ...prev.general, ...patch },
    }));
  }, []);

  const updateShortcuts = useCallback((patch: Partial<AppSettings['shortcuts']>) => {
    setSettings((prev) => ({
      ...prev,
      shortcuts: { ...prev.shortcuts, ...patch },
    }));
  }, []);

  const handleRefreshMedia = useCallback(() => {
    window.electronAPI?.mediaRefresh().catch(() => {});
    if (lyricsState?.status === 'error') {
      window.electronAPI?.lyricsRetry().catch(() => {});
    }
  }, [lyricsState?.status]);

  const handleRetryLyrics = useCallback(() => {
    window.electronAPI?.lyricsRetry().catch(() => {});
  }, []);

  const handleManualSearch = useCallback(
    async (title: string, artist: string): Promise<ManualSearchResponse> => {
      if (!window.electronAPI) {
        return {
          query: { title, artist },
          results: [],
          errorMessage: 'Available in Electron desktop mode only.',
          errorCode: 'unknown',
        };
      }
      return window.electronAPI.lyricsSearch({ title, artist });
    },
    []
  );

  const handleSelectCandidate = useCallback((candidate: LyricsCandidate) => {
    window.electronAPI?.lyricsSelect(candidate).catch(() => {});
  }, []);

  const handleClearOverride = useCallback(() => {
    window.electronAPI?.lyricsClearOverride().catch(() => {});
  }, []);

  const handleUpdateLyrics = useCallback((songId: string, updatedLrc: string) => {
    const parsed = parseLrc(updatedLrc);
    setSongs((prev) =>
      prev.map((s) => (s.meta.id === songId ? { ...s, lyrics: parsed, rawLrc: updatedLrc } : s))
    );
  }, []);

  const handleSetLineVocalist = useCallback(
    (songId: string, lineIndex: number, role: VocalistRole | undefined) => {
      setSongs((prev) =>
        prev.map((s) => {
          if (s.meta.id !== songId) return s;
          const nextLyrics = applyLineVocalist(s.lyrics, lineIndex, role);
          return {
            ...s,
            lyrics: nextLyrics,
            rawLrc: serializeLrc(nextLyrics),
          };
        })
      );
    },
    []
  );

  const handleClearSongVocals = useCallback((songId: string) => {
    setSongs((prev) =>
      prev.map((s) => {
        if (s.meta.id !== songId) return s;
        const nextLyrics = clearAllLineVocalists(s.lyrics);
        return {
          ...s,
          lyrics: nextLyrics,
          rawLrc: serializeLrc(nextLyrics),
        };
      })
    );
  }, []);

  const liveImportCandidate = useMemo<LiveTrackImportCandidate | null>(() => {
    if (!isLiveMediaActive || !mediaState?.track) return null;
    if (activePresentation.lyricsStatus !== 'synced' || activePresentation.song.lyrics.length === 0) {
      return null;
    }
    return {
      title: activePresentation.song.meta.title,
      artist: activePresentation.song.meta.artist,
      album: activePresentation.song.meta.album,
      durationMs: activePresentation.song.meta.durationMs,
      artworkId: activePresentation.song.meta.artworkId,
      artworkDataUrl: activePresentation.song.meta.artworkDataUrl,
      lyrics: activePresentation.song.lyrics,
      hasLocalMatch: activePresentation.hasLocalMatch,
    };
  }, [isLiveMediaActive, mediaState?.track, activePresentation]);

  const handleImportLiveTrack = useCallback(() => {
    if (!liveImportCandidate || liveImportCandidate.lyrics.length === 0) return;
    const imported: SongWithLyrics = {
      meta: {
        id: `live-${Date.now()}`,
        title: liveImportCandidate.title,
        artist: liveImportCandidate.artist,
        album: liveImportCandidate.album,
        durationMs: Math.max(60000, liveImportCandidate.durationMs || 180000),
        artworkId: liveImportCandidate.artworkId,
        artworkDataUrl: liveImportCandidate.artworkDataUrl,
      },
      lyrics: liveImportCandidate.lyrics,
      rawLrc: serializeLrc(liveImportCandidate.lyrics),
    };
    setSongs((prev) => [...prev, imported]);
    setCurrentSongId(imported.meta.id);
    window.electronAPI?.lyricsClearOverride().catch(() => {});
  }, [liveImportCandidate]);

  const handleAddSong = useCallback((newSong: SongWithLyrics) => {
    setSongs((prev) => [...prev, newSong]);
  }, []);

  const handleRestoreSamples = useCallback(() => {
    setSongs(SAMPLE_SONGS);
    setCurrentSongId(SAMPLE_SONGS[0].meta.id);
    setSampleAnchor({ posMs: 15600, atMs: Date.now() });
    setCurrentTimeMs(15600);
  }, []);

  const handleResetAll = useCallback(() => {
    setSettings(DEFAULT_SETTINGS);
    setTimingOffsetMs(0);
  }, []);

  const handleToggleAutoDetect = useCallback(
    (enabled: boolean) => updateGeneral({ autoDetectMedia: enabled }),
    [updateGeneral]
  );

  const handleToggleSearch = useCallback(() => setShowManualSearch((v) => !v), []);

  const handleLaunchOverlay = () => {
    if (window.electronAPI) {
      window.electronAPI.toggleOverlay();
    } else {
      setOverlayVisible((v) => !v);
      setBrowserNotice(true);
    }
  };

  const navItems: Array<{ id: NavTab; label: string; icon: typeof Palette }> = [
    { id: 'appearance', label: 'Appearance', icon: Palette },
    { id: 'lyrics', label: 'Lyrics', icon: FileMusic },
    { id: 'behavior', label: 'Desktop & Tray', icon: Sliders },
    { id: 'shortcuts', label: 'Shortcuts', icon: Keyboard },
  ];

  const tabMeta: Record<NavTab, { title: string; subtitle: string }> = {
    appearance: {
      title: 'Appearance',
      subtitle: 'Tune typography, glass opacity, and motion for the floating overlay.',
    },
    lyrics: {
      title: 'Lyrics Library',
      subtitle: 'Search LRCLIB manually, edit local LRC files, and manage saved tracks.',
    },
    behavior: {
      title: 'Desktop & Tray',
      subtitle: 'Configure automatic media detection, always-on-top, and tray preferences.',
    },
    shortcuts: {
      title: 'Keyboard Shortcuts',
      subtitle: 'Customize global hotkeys and playback controls.',
    },
  };

  const shellAccent =
    winApp.colorSource === 'auto' ? activePalette.primaryAccent : winApp.customAccent;
  const shellStyle: React.CSSProperties | undefined =
    winApp.useGradientBackground && effectiveWindowDark
      ? {
          background: `radial-gradient(circle at 85% 15%, ${shellAccent}22, transparent 48%), ${
            winApp.surfaceStyle === 'solid' ? winApp.backgroundColor : 'var(--bg-app)'
          }`,
        }
      : undefined;

  return (
    <div className="app-shell" data-surface={winApp.surfaceStyle} style={shellStyle}>
      <MemoTitleBar
        subtitle={overlayVisible ? 'Overlay Active' : 'Ready'}
        sidebarVisible={winApp.sidebarVisible}
        onToggleSidebar={() => updateWindowAppearance({ sidebarVisible: !winApp.sidebarVisible })}
      />

      <div className="app-body">
        {/* Left Navigation Sidebar */}
        {winApp.sidebarVisible && (
          <aside className="app-sidebar">
            <nav className="sidebar-nav" aria-label="Settings sections">
              {navItems.map(({ id, label, icon: Icon }) => {
                const isActive = activeTab === id;
                return (
                  <button
                    key={id}
                    type="button"
                    className={`nav-item clickable ${isActive ? 'is-active' : ''}`}
                    onClick={() => setActiveTab(id)}
                  >
                    <Icon size={16} />
                    <span>{label}</span>
                  </button>
                );
              })}
            </nav>

            <div className="sidebar-footer">
              <div className="now-playing-pill">
                {activePresentation.song.meta.artworkDataUrl && (
                  <img
                    src={activePresentation.song.meta.artworkDataUrl}
                    alt=""
                    className="now-playing-cover"
                  />
                )}
                <div className="now-playing-text">
                  <div className="now-playing-dot-row">
                    <span className={`status-dot ${activePresentation.playing ? 'is-live' : ''}`} />
                    <span className="status-label">
                      {activePresentation.liveSourceName
                        ? `${activePresentation.liveSourceName} · ${activePresentation.playing ? 'Live' : 'Paused'}`
                        : activePresentation.playing
                          ? 'Sample Preview'
                          : 'Paused'}
                    </span>
                  </div>
                  <div className="now-playing-title">
                    {activePresentation.song.meta.title || 'Untitled Track'}
                  </div>
                  <div className="now-playing-artist">
                    {activePresentation.song.meta.artist || 'Unknown Artist'}
                  </div>
                </div>
              </div>

              <button
                type="button"
                className={`launch-overlay-btn clickable ${overlayVisible ? 'is-active' : ''}`}
                onClick={handleLaunchOverlay}
              >
                <Layers size={15} />
                <span>{overlayVisible ? 'Hide Overlay' : 'Launch Overlay'}</span>
              </button>
            </div>
          </aside>
        )}

        {/* Main Content Workspace */}
        <main className="app-main">
          <div className="main-header">
            <div>
              <h1 className="page-title">{tabMeta[activeTab].title}</h1>
              <p className="page-subtitle">{tabMeta[activeTab].subtitle}</p>
            </div>

            {activeTab !== 'appearance' && (
              <div className="mini-transport">
                <button
                  type="button"
                  className="mini-btn clickable"
                  onClick={handlePrevTrack}
                  disabled={isLiveMediaActive && !(mediaState?.capabilities?.canPrevious ?? true)}
                  title="Previous track"
                  aria-label="Previous track"
                >
                  <SkipBack size={13} />
                </button>
                <button
                  type="button"
                  className="mini-btn play clickable"
                  onClick={handleTogglePlay}
                  disabled={isLiveMediaActive && !(mediaState?.capabilities?.canPlayPause ?? true)}
                  title={activePresentation.playing ? 'Pause' : 'Play'}
                  aria-label={activePresentation.playing ? 'Pause' : 'Play'}
                >
                  {activePresentation.playing ? <Pause size={13} /> : <Play size={13} />}
                </button>
                <button
                  type="button"
                  className="mini-btn clickable"
                  onClick={handleNextTrack}
                  disabled={isLiveMediaActive && !(mediaState?.capabilities?.canNext ?? true)}
                  title="Next track"
                  aria-label="Next track"
                >
                  <SkipForward size={13} />
                </button>
                <span className="mini-time font-mono">
                  {formatTime(activePresentation.timeMs)} /{' '}
                  {activePresentation.song.meta.durationMs > 0
                    ? formatTime(activePresentation.song.meta.durationMs)
                    : '--:--'}
                </span>
              </div>
            )}
          </div>

          {browserNotice && !window.electronAPI && (
            <div className="browser-mode-banner">
              <span>
                Running in browser preview mode. To launch the native always-on-top Windows overlay, run{' '}
                <code className="font-mono">npm run electron:dev</code>. You can also inspect the standalone
                overlay view directly.
              </span>
              <a
                className="banner-link"
                href="?view=overlay"
                target="_blank"
                rel="noreferrer"
              >
                <span>Open Overlay View</span>
                <ExternalLink size={12} />
              </a>
            </div>
          )}

          <div className="main-scroll-area">
            {activeTab === 'appearance' && (
              <div className="appearance-tab-layout">
                <MemoMediaStatusBar
                  enabled={settings.general.autoDetectMedia}
                  isElectron={isElectron}
                  mediaState={mediaState}
                  lyricsState={lyricsState}
                  hasLocalMatch={activePresentation.hasLocalMatch}
                  showSearchOpen={showManualSearch}
                  onToggleEnabled={handleToggleAutoDetect}
                  onRefresh={handleRefreshMedia}
                  onRetryLyrics={handleRetryLyrics}
                  onToggleManualSearch={handleToggleSearch}
                />
                {showManualSearch && (
                  <ManualLyricsSearch
                    defaultTitle={mediaState?.track?.title || activePresentation.song.meta.title}
                    defaultArtist={mediaState?.track?.artist || activePresentation.song.meta.artist}
                    lyricsState={lyricsState}
                    isElectron={isElectron}
                    onSearch={handleManualSearch}
                    onSelectCandidate={handleSelectCandidate}
                    onClearOverride={handleClearOverride}
                    onClose={() => setShowManualSearch(false)}
                  />
                )}
                <PreviewStage
                  song={activePresentation.song}
                  plainLyricsLines={activePresentation.plainLyricsLines}
                  lyricsStatus={activePresentation.lyricsStatus}
                  palette={activePalette}
                  currentTimeMs={activePresentation.timeMs}
                  anchorPosMs={activePresentation.anchorPosMs}
                  anchorAtMs={activePresentation.anchorAtMs}
                  isPlaying={activePresentation.playing}
                  appearance={settings.appearance}
                  timingOffsetMs={timingOffsetMs}
                  liveSourceName={activePresentation.liveSourceName}
                  capabilities={mediaState?.capabilities}
                  emptyLyricsMessage={activePresentation.emptyLyricsMessage}
                  onTogglePlay={handleTogglePlay}
                  onSeek={handleSeek}
                  onPrevTrack={handlePrevTrack}
                  onNextTrack={handleNextTrack}
                  onNudgeOffset={(delta) => setTimingOffsetMs((o) => o + delta)}
                  onResetOffset={() => setTimingOffsetMs(0)}
                />

                <div className="appearance-subtabs-bar">
                  <div className="appearance-subtabs" role="tablist" aria-label="Appearance target">
                    <button
                      type="button"
                      role="tab"
                      aria-selected={appearanceSubTab === 'overlay'}
                      className={`subtab-btn clickable ${appearanceSubTab === 'overlay' ? 'is-active' : ''}`}
                      onClick={() => setAppearanceSubTab('overlay')}
                    >
                      <Layers size={13} />
                      <span>Floating Overlay</span>
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={appearanceSubTab === 'window'}
                      className={`subtab-btn clickable ${appearanceSubTab === 'window' ? 'is-active' : ''}`}
                      onClick={() => setAppearanceSubTab('window')}
                    >
                      <AppWindow size={13} />
                      <span>Main Window</span>
                    </button>
                  </div>

                  <div className="palette-preview-strip" title="Extracted palette from current album artwork">
                    <span>Artwork Palette</span>
                    <span
                      className="palette-dot"
                      style={{ backgroundColor: activePalette.primaryAccent }}
                    />
                    <span
                      className="palette-dot"
                      style={{ backgroundColor: activePalette.secondaryAccent }}
                    />
                  </div>
                </div>

                {appearanceSubTab === 'overlay' ? (
                  <MemoAppearancePanel
                    appearance={settings.appearance}
                    hasArtwork={Boolean(activePresentation.song.meta.artworkDataUrl)}
                    onChange={updateAppearance}
                    onRestoreDefaults={handleRestoreOverlayDefaults}
                  />
                ) : (
                  <MemoWindowAppearancePanel
                    windowAppearance={settings.windowAppearance}
                    onChange={updateWindowAppearance}
                    onRestoreDefaults={handleRestoreWindowDefaults}
                  />
                )}
              </div>
            )}

            {activeTab === 'lyrics' && (
              <div className="lyrics-tab-layout">
                {isLiveMediaActive && (
                  <ManualLyricsSearch
                    defaultTitle={mediaState?.track?.title || ''}
                    defaultArtist={mediaState?.track?.artist || ''}
                    lyricsState={lyricsState}
                    isElectron={isElectron}
                    onSearch={handleManualSearch}
                    onSelectCandidate={handleSelectCandidate}
                    onClearOverride={handleClearOverride}
                  />
                )}
                <MemoLyricsEditor
                  songs={songs}
                  currentSong={localMatchedSong || sampleSong}
                  currentTimeMs={activePresentation.timeMs}
                  vocalALabel={settings.appearance.vocalALabel}
                  vocalBLabel={settings.appearance.vocalBLabel}
                  vocalAColor={settings.appearance.vocalAColor}
                  vocalBColor={settings.appearance.vocalBColor}
                  liveTrack={liveImportCandidate}
                  onSelectSong={handleSelectSong}
                  onAddSong={handleAddSong}
                  onUpdateLyrics={handleUpdateLyrics}
                  onSetLineVocalist={handleSetLineVocalist}
                  onClearSongVocals={handleClearSongVocals}
                  onImportLiveTrack={handleImportLiveTrack}
                  onSeek={handleSeek}
                  onRestoreSamples={handleRestoreSamples}
                />
              </div>
            )}

            {activeTab === 'behavior' && (
              <MemoBehaviorPanel
                appearance={settings.appearance}
                general={settings.general}
                isElectron={isElectron}
                mediaState={mediaState}
                onRefreshMedia={handleRefreshMedia}
                onAppearanceChange={updateAppearance}
                onGeneralChange={updateGeneral}
                onResetAll={handleResetAll}
              />
            )}

            {activeTab === 'shortcuts' && (
              <MemoShortcutsPanel
                shortcuts={settings.shortcuts}
                onChange={updateShortcuts}
              />
            )}
          </div>
        </main>
      </div>
    </div>
  );
}

export default App;
