import {
  AppSettings,
  MainWindowAppearanceSettings,
  OverlayAppearanceSettings,
} from '../types/lyrics';

export interface AccentPreset {
  name: string;
  color: string;
}

export const ACCENT_PRESETS: AccentPreset[] = [
  { name: 'Slate Blue', color: '#7c9cff' },
  { name: 'Warm Ivory', color: '#f3efe6' },
  { name: 'Sage Mist', color: '#6ec8a7' },
  { name: 'Dusty Rose', color: '#df8ba5' },
  { name: 'Soft Amber', color: '#e5b974' },
  { name: 'Muted Violet', color: '#a996fa' },
];

export const FONT_FAMILY_OPTIONS = [
  { label: 'Plus Jakarta Sans', value: "'Plus Jakarta Sans', sans-serif" },
  { label: 'System UI', value: "-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif" },
  { label: 'Editorial Serif', value: "'Georgia', 'Times New Roman', serif" },
  { label: 'JetBrains Mono', value: "'JetBrains Mono', monospace" },
];

export const DEFAULT_OVERLAY_APPEARANCE: OverlayAppearanceSettings = {
  opacity: 0.84,
  fontSize: 22,
  fontWeight: '600',
  fontFamily: "'Plus Jakarta Sans', sans-serif",
  alignment: 'center',
  layoutMode: 'standard',
  showTranslation: false,
  showRomanization: false,
  blurBackground: true,
  highlightColor: '#7c9cff',
  textColor: '#eef1f6',
  inactiveOpacity: 0.38,
  glowEffect: true,
  roundedCorners: 16,
  autoHideControls: false,
  clickThrough: false,
  stayOnTop: true,
  backgroundMode: 'frosted',
  solidColor: '#101218',
  artworkOpacity: 0.52,
  backgroundBlur: 22,
  backgroundDim: 0.46,
  colorSource: 'auto',
  artworkTintStrength: 0.44,
  glassBorderOpacity: 0.18,
  glassShadowIntensity: 0.46,
  progressiveIllumination: true,
  illuminationGlow: 0.78,
  illuminationSpeed: 1.0,
  completedWordBrightness: 1.08,
  upcomingWordDimming: 0.36,
  dualVocalMode: true,
  vocalAColor: '#7c9cff',
  vocalBColor: '#f08cae',
  vocalALabel: 'Vocal A',
  vocalBLabel: 'Vocal B',
  animationPreference: 'full',
};

export const DEFAULT_WINDOW_APPEARANCE: MainWindowAppearanceSettings = {
  theme: 'dark',
  surfaceStyle: 'translucent',
  colorSource: 'auto',
  customAccent: '#7c9cff',
  backgroundColor: '#0b0d11',
  useGradientBackground: true,
  artworkTintStrength: 0.28,
  panelTransparency: 0.86,
  backgroundBlur: 18,
  borderIntensity: 0.18,
  shadowIntensity: 0.45,
  cornerRadius: 12,
  fontFamily: "'Plus Jakarta Sans', sans-serif",
  fontWeight: '500',
  layoutDensity: 'comfortable',
  sidebarWidth: 220,
  sidebarVisible: true,
  animationPreference: 'full',
};

export const DEFAULT_SETTINGS: AppSettings = {
  appearance: { ...DEFAULT_OVERLAY_APPEARANCE },
  windowAppearance: { ...DEFAULT_WINDOW_APPEARANCE },
  shortcuts: {
    toggleOverlay: 'Alt + Space',
    lockWindow: 'Alt + L',
    playPause: 'Space',
    nextTrack: 'Alt + Right',
    prevTrack: 'Alt + Left',
    offsetForward: 'Ctrl + ]',
    offsetBackward: 'Ctrl + [',
  },
  general: {
    autoDetectMedia: true,
    launchAtStartup: false,
    minimizeToTray: true,
    closeToTray: true,
    snapToEdges: true,
    themeMode: 'charcoal',
  },
};
