export type VocalistRole = 'A' | 'B' | 'both';

export interface LyricWord {
  text: string;
  startMs: number;
  endMs: number;
  isEstimated: boolean;
}

export interface LyricLine {
  id: string;
  timeMs: number;
  text: string;
  translation?: string;
  romanization?: string;
  vocalist?: VocalistRole;
  words?: LyricWord[];
  hasRealWordTiming?: boolean;
}

export interface SongMetadata {
  id: string;
  title: string;
  artist: string;
  album?: string;
  durationMs: number;
  artworkId?: string;
  artworkDataUrl?: string;
}

export interface SongWithLyrics {
  meta: SongMetadata;
  lyrics: LyricLine[];
  rawLrc?: string;
}

export interface ArtworkPalette {
  artworkId: string;
  primaryAccent: string;
  secondaryAccent: string;
  glowColor: string;
  ambientGradient: string;
  glassTint: string;
  isDarkArtwork: boolean;
}

export type LyricsLayoutMode = 'standard' | 'compact' | 'focused' | 'karaoke';
export type LyricsAlignment = 'left' | 'center' | 'right';
export type ThemeMode = 'charcoal' | 'graphite' | 'obsidian';

export type OverlayBackgroundMode = 'artwork' | 'transparent' | 'frosted' | 'gradient' | 'solid';
export type ColorSourceMode = 'auto' | 'custom';
export type AnimationPreference = 'full' | 'subtle' | 'reduced';
export type WindowThemeMode = 'dark' | 'light' | 'system';
export type WindowSurfaceStyle = 'solid' | 'translucent' | 'glass';
export type LayoutDensity = 'compact' | 'comfortable' | 'spacious';

export interface OverlayAppearanceSettings {
  opacity: number;
  fontSize: number;
  fontWeight: '400' | '500' | '600' | '700';
  fontFamily: string;
  alignment: LyricsAlignment;
  layoutMode: LyricsLayoutMode;
  showTranslation: boolean;
  showRomanization: boolean;
  blurBackground: boolean;
  highlightColor: string;
  textColor: string;
  inactiveOpacity: number;
  glowEffect: boolean;
  roundedCorners: number;
  autoHideControls: boolean;
  clickThrough: boolean;
  stayOnTop: boolean;
  // Phase 5 visual transformation settings
  backgroundMode: OverlayBackgroundMode;
  solidColor: string;
  artworkOpacity: number;
  backgroundBlur: number;
  backgroundDim: number;
  colorSource: ColorSourceMode;
  artworkTintStrength: number;
  glassBorderOpacity: number;
  glassShadowIntensity: number;
  progressiveIllumination: boolean;
  illuminationGlow: number;
  illuminationSpeed: number;
  completedWordBrightness: number;
  upcomingWordDimming: number;
  dualVocalMode: boolean;
  vocalAColor: string;
  vocalBColor: string;
  vocalALabel: string;
  vocalBLabel: string;
  animationPreference: AnimationPreference;
}

export interface MainWindowAppearanceSettings {
  theme: WindowThemeMode;
  surfaceStyle: WindowSurfaceStyle;
  colorSource: ColorSourceMode;
  customAccent: string;
  backgroundColor: string;
  useGradientBackground: boolean;
  artworkTintStrength: number;
  panelTransparency: number;
  backgroundBlur: number;
  borderIntensity: number;
  shadowIntensity: number;
  cornerRadius: number;
  fontFamily: string;
  fontWeight: '400' | '500' | '600';
  layoutDensity: LayoutDensity;
  sidebarWidth: number;
  sidebarVisible: boolean;
  animationPreference: AnimationPreference;
}

export interface ShortcutBindings {
  toggleOverlay: string;
  lockWindow: string;
  playPause: string;
  nextTrack: string;
  prevTrack: string;
  offsetForward: string;
  offsetBackward: string;
}

export interface GeneralSettings {
  autoDetectMedia: boolean;
  launchAtStartup: boolean;
  minimizeToTray: boolean;
  closeToTray: boolean;
  snapToEdges: boolean;
  themeMode: ThemeMode;
}

export interface AppSettings {
  appearance: OverlayAppearanceSettings;
  windowAppearance: MainWindowAppearanceSettings;
  shortcuts: ShortcutBindings;
  general: GeneralSettings;
}
