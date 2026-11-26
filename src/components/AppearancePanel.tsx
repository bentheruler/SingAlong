import React from 'react';
import { AlignLeft, AlignCenter, AlignRight, RotateCcw } from 'lucide-react';
import {
  AnimationPreference,
  ColorSourceMode,
  LyricsAlignment,
  LyricsLayoutMode,
  OverlayAppearanceSettings,
  OverlayBackgroundMode,
} from '../types/lyrics';
import {
  ACCENT_PRESETS,
  FONT_FAMILY_OPTIONS,
} from '../constants/defaultSettings';
import './AppearancePanel.css';

interface AppearancePanelProps {
  appearance: OverlayAppearanceSettings;
  hasArtwork?: boolean;
  onChange: (patch: Partial<OverlayAppearanceSettings>) => void;
  onRestoreDefaults?: () => void;
}

const BACKGROUND_MODES: Array<{ value: OverlayBackgroundMode; label: string }> = [
  { value: 'artwork', label: 'Artwork' },
  { value: 'frosted', label: 'Frosted' },
  { value: 'gradient', label: 'Gradient' },
  { value: 'transparent', label: 'Clear' },
  { value: 'solid', label: 'Solid' },
];

const LAYOUT_MODES: Array<{ value: LyricsLayoutMode; label: string }> = [
  { value: 'standard', label: 'Standard' },
  { value: 'compact', label: 'Compact' },
  { value: 'focused', label: 'Focused' },
  { value: 'karaoke', label: 'Karaoke' },
];

const ANIMATION_MODES: Array<{ value: AnimationPreference; label: string }> = [
  { value: 'full', label: 'Full' },
  { value: 'subtle', label: 'Subtle' },
  { value: 'reduced', label: 'Reduced' },
];

const COLOR_SOURCES: Array<{ value: ColorSourceMode; label: string }> = [
  { value: 'auto', label: 'Auto Artwork' },
  { value: 'custom', label: 'Custom' },
];

const FONT_WEIGHTS: Array<OverlayAppearanceSettings['fontWeight']> = ['400', '500', '600', '700'];

export const AppearancePanel: React.FC<AppearancePanelProps> = ({
  appearance,
  hasArtwork = false,
  onChange,
  onRestoreDefaults,
}) => {
  const sliderPct = (value: number, min: number, max: number) =>
    `${Math.max(0, Math.min(100, ((value - min) / (max - min)) * 100))}%`;

  return (
    <div className="appearance-panel">
      {/* Column 1: Background, Artwork & Dynamic Color / Illumination */}
      <div className="appearance-column">
        <div className="section-heading">Background & Artwork</div>

        <div className="control-row">
          <div className="control-label-group">
            <span className="control-label">Backdrop Mode</span>
            <span className="control-hint">
              {appearance.backgroundMode === 'artwork' && !hasArtwork
                ? 'Waiting for album art (using gradient fallback)'
                : 'Background appearance behind sharp lyrics'}
            </span>
          </div>
          <div className="segmented-control compact-wrap">
            {BACKGROUND_MODES.map((mode) => (
              <button
                key={mode.value}
                type="button"
                className={`segment-btn clickable ${appearance.backgroundMode === mode.value ? 'is-active' : ''}`}
                onClick={() => onChange({ backgroundMode: mode.value })}
              >
                {mode.label}
              </button>
            ))}
          </div>
        </div>

        {appearance.backgroundMode === 'artwork' && (
          <div className="control-row">
            <div className="control-label-group">
              <span className="control-label">Artwork Opacity</span>
              <span className="control-hint">Background image only; text stays 100%</span>
            </div>
            <div className="slider-control">
              <input
                type="range"
                className="fl-slider"
                min={0.1}
                max={1}
                step={0.02}
                value={appearance.artworkOpacity}
                style={{ '--progress': sliderPct(appearance.artworkOpacity, 0.1, 1) } as React.CSSProperties}
                onChange={(e) => onChange({ artworkOpacity: Number(e.target.value) })}
                aria-label="Artwork opacity"
              />
              <span className="slider-value font-mono">{Math.round(appearance.artworkOpacity * 100)}%</span>
            </div>
          </div>
        )}

        {appearance.backgroundMode === 'solid' && (
          <div className="control-row">
            <div className="control-label-group">
              <span className="control-label">Solid Backdrop Color</span>
            </div>
            <label className="color-picker-chip clickable" title="Choose solid background color">
              <input
                type="color"
                value={appearance.solidColor}
                onChange={(e) => onChange({ solidColor: e.target.value })}
                aria-label="Solid background color"
              />
              <span className="color-picker-dot" style={{ backgroundColor: appearance.solidColor }} />
            </label>
          </div>
        )}

        {appearance.backgroundMode === 'frosted' && (
          <div className="control-row">
            <div className="control-label-group">
              <span className="control-label">Artwork Tint</span>
              <span className="control-hint">Blend album hues into frosted glass</span>
            </div>
            <div className="slider-control">
              <input
                type="range"
                className="fl-slider"
                min={0}
                max={1}
                step={0.05}
                value={appearance.artworkTintStrength}
                style={{ '--progress': sliderPct(appearance.artworkTintStrength, 0, 1) } as React.CSSProperties}
                onChange={(e) => onChange({ artworkTintStrength: Number(e.target.value) })}
                aria-label="Artwork tint strength"
              />
              <span className="slider-value font-mono">{Math.round(appearance.artworkTintStrength * 100)}%</span>
            </div>
          </div>
        )}

        <div className="control-row">
          <div className="control-label-group">
            <span className="control-label">Background Blur</span>
            <span className="control-hint">Frosted & artwork softness</span>
          </div>
          <div className="slider-control">
            <input
              type="range"
              className="fl-slider"
              min={0}
              max={42}
              step={1}
              value={appearance.backgroundBlur}
              style={{ '--progress': sliderPct(appearance.backgroundBlur, 0, 42) } as React.CSSProperties}
              onChange={(e) =>
                onChange({
                  backgroundBlur: Number(e.target.value),
                  blurBackground: Number(e.target.value) > 0,
                })
              }
              aria-label="Background blur"
            />
            <span className="slider-value font-mono">{appearance.backgroundBlur}px</span>
          </div>
        </div>

        <div className="control-row">
          <div className="control-label-group">
            <span className="control-label">Background Dimming</span>
            <span className="control-hint">Dark scrim for text legibility</span>
          </div>
          <div className="slider-control">
            <input
              type="range"
              className="fl-slider"
              min={0}
              max={0.9}
              step={0.02}
              value={appearance.backgroundDim}
              style={{ '--progress': sliderPct(appearance.backgroundDim, 0, 0.9) } as React.CSSProperties}
              onChange={(e) => onChange({ backgroundDim: Number(e.target.value) })}
              aria-label="Background dimming"
            />
            <span className="slider-value font-mono">{Math.round(appearance.backgroundDim * 100)}%</span>
          </div>
        </div>

        <div className="control-row">
          <div className="control-label-group">
            <span className="control-label">Surface Opacity</span>
          </div>
          <div className="slider-control">
            <input
              type="range"
              className="fl-slider"
              min={0.15}
              max={0.95}
              step={0.01}
              value={appearance.opacity}
              style={{ '--progress': sliderPct(appearance.opacity, 0.15, 0.95) } as React.CSSProperties}
              onChange={(e) => onChange({ opacity: Number(e.target.value) })}
              aria-label="Surface opacity"
            />
            <span className="slider-value font-mono">{Math.round(appearance.opacity * 100)}%</span>
          </div>
        </div>

        <div className="section-heading spaced">Palette & Word Illumination</div>

        <div className="control-row">
          <div className="control-label-group">
            <span className="control-label">Accent Source</span>
          </div>
          <div className="segmented-control">
            {COLOR_SOURCES.map((src) => (
              <button
                key={src.value}
                type="button"
                className={`segment-btn clickable ${appearance.colorSource === src.value ? 'is-active' : ''}`}
                onClick={() => onChange({ colorSource: src.value })}
              >
                {src.label}
              </button>
            ))}
          </div>
        </div>

        {appearance.colorSource === 'custom' && (
          <div className="control-row">
            <div className="control-label-group">
              <span className="control-label">Active Lyric Color</span>
            </div>
            <div className="palette-swatches">
              {ACCENT_PRESETS.map((preset) => {
                const isSelected =
                  appearance.highlightColor.toLowerCase() === preset.color.toLowerCase();
                return (
                  <button
                    key={preset.color}
                    type="button"
                    className={`color-swatch clickable ${isSelected ? 'is-selected' : ''}`}
                    style={{ backgroundColor: preset.color }}
                    onClick={() => onChange({ highlightColor: preset.color })}
                    title={preset.name}
                    aria-label={`Select ${preset.name}`}
                  />
                );
              })}
              <label className="color-picker-chip clickable" title="Custom color">
                <input
                  type="color"
                  value={appearance.highlightColor}
                  onChange={(e) => onChange({ highlightColor: e.target.value })}
                  aria-label="Custom highlight color"
                />
                <span
                  className="color-picker-dot"
                  style={{ backgroundColor: appearance.highlightColor }}
                />
              </label>
            </div>
          </div>
        )}

        <div className="toggle-row">
          <div className="control-label-group">
            <span className="control-label">Progressive Word Illumination</span>
            <span className="control-hint">Smooth word-by-word fill along playback</span>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={appearance.progressiveIllumination}
            className="fl-switch"
            onClick={() =>
              onChange({ progressiveIllumination: !appearance.progressiveIllumination })
            }
          >
            <span className="fl-switch-thumb" />
          </button>
        </div>

        {(appearance.progressiveIllumination || appearance.glowEffect) && (
          <div className="control-row">
            <div className="control-label-group">
              <span className="control-label">Glow Intensity</span>
            </div>
            <div className="slider-control">
              <input
                type="range"
                className="fl-slider"
                min={0}
                max={1}
                step={0.05}
                value={appearance.illuminationGlow}
                style={{ '--progress': sliderPct(appearance.illuminationGlow, 0, 1) } as React.CSSProperties}
                onChange={(e) => onChange({ illuminationGlow: Number(e.target.value) })}
                aria-label="Illumination glow intensity"
              />
              <span className="slider-value font-mono">{Math.round(appearance.illuminationGlow * 100)}%</span>
            </div>
          </div>
        )}

        {appearance.progressiveIllumination && (
          <>
            <div className="control-row">
              <div className="control-label-group">
                <span className="control-label">Sweep Speed</span>
              </div>
              <div className="slider-control">
                <input
                  type="range"
                  className="fl-slider"
                  min={0.6}
                  max={1.6}
                  step={0.05}
                  value={appearance.illuminationSpeed}
                  style={{ '--progress': sliderPct(appearance.illuminationSpeed, 0.6, 1.6) } as React.CSSProperties}
                  onChange={(e) => onChange({ illuminationSpeed: Number(e.target.value) })}
                  aria-label="Illumination sweep speed"
                />
                <span className="slider-value font-mono">{appearance.illuminationSpeed.toFixed(2)}x</span>
              </div>
            </div>

            <div className="control-row">
              <div className="control-label-group">
                <span className="control-label">Upcoming Word Opacity</span>
              </div>
              <div className="slider-control">
                <input
                  type="range"
                  className="fl-slider"
                  min={0.16}
                  max={0.78}
                  step={0.02}
                  value={appearance.upcomingWordDimming}
                  style={{ '--progress': sliderPct(appearance.upcomingWordDimming, 0.16, 0.78) } as React.CSSProperties}
                  onChange={(e) => onChange({ upcomingWordDimming: Number(e.target.value) })}
                  aria-label="Upcoming word dimming"
                />
                <span className="slider-value font-mono">{Math.round(appearance.upcomingWordDimming * 100)}%</span>
              </div>
            </div>

            <div className="control-row">
              <div className="control-label-group">
                <span className="control-label">Completed Brightness</span>
              </div>
              <div className="slider-control">
                <input
                  type="range"
                  className="fl-slider"
                  min={0.75}
                  max={1.4}
                  step={0.05}
                  value={appearance.completedWordBrightness}
                  style={{ '--progress': sliderPct(appearance.completedWordBrightness, 0.75, 1.4) } as React.CSSProperties}
                  onChange={(e) => onChange({ completedWordBrightness: Number(e.target.value) })}
                  aria-label="Completed word brightness"
                />
                <span className="slider-value font-mono">{Math.round(appearance.completedWordBrightness * 100)}%</span>
              </div>
            </div>
          </>
        )}
      </div>

      {/* Column 2: Typography, Glass Borders, Dual-Vocal & Motion */}
      <div className="appearance-column">
        <div className="section-heading">Typography & Layout</div>

        <div className="control-row">
          <div className="control-label-group">
            <span className="control-label">Font Family</span>
          </div>
          <select
            className="fl-select"
            value={appearance.fontFamily}
            onChange={(e) => onChange({ fontFamily: e.target.value })}
            aria-label="Font family"
          >
            {FONT_FAMILY_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <div className="control-row">
          <div className="control-label-group">
            <span className="control-label">Font Size</span>
          </div>
          <div className="slider-control">
            <input
              type="range"
              className="fl-slider"
              min={14}
              max={34}
              step={1}
              value={appearance.fontSize}
              style={{ '--progress': sliderPct(appearance.fontSize, 14, 34) } as React.CSSProperties}
              onChange={(e) => onChange({ fontSize: Number(e.target.value) })}
              aria-label="Font size"
            />
            <span className="slider-value font-mono">{appearance.fontSize}px</span>
          </div>
        </div>

        <div className="control-row">
          <div className="control-label-group">
            <span className="control-label">Weight & Align</span>
          </div>
          <div className="inline-label-pair">
            <div className="segmented-control">
              {FONT_WEIGHTS.map((weight) => (
                <button
                  key={weight}
                  type="button"
                  className={`segment-btn clickable ${appearance.fontWeight === weight ? 'is-active' : ''}`}
                  onClick={() => onChange({ fontWeight: weight })}
                >
                  {weight}
                </button>
              ))}
            </div>
            <div className="segmented-control">
              {(
                [
                  { value: 'left', icon: AlignLeft, label: 'Align left' },
                  { value: 'center', icon: AlignCenter, label: 'Align center' },
                  { value: 'right', icon: AlignRight, label: 'Align right' },
                ] as Array<{ value: LyricsAlignment; icon: typeof AlignLeft; label: string }>
              ).map(({ value, icon: Icon, label }) => (
                <button
                  key={value}
                  type="button"
                  className={`segment-btn icon-only clickable ${appearance.alignment === value ? 'is-active' : ''}`}
                  onClick={() => onChange({ alignment: value })}
                  aria-label={label}
                  title={label}
                >
                  <Icon size={13} />
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="control-row">
          <div className="control-label-group">
            <span className="control-label">Layout Mode</span>
          </div>
          <div className="segmented-control">
            {LAYOUT_MODES.map((mode) => (
              <button
                key={mode.value}
                type="button"
                className={`segment-btn clickable ${appearance.layoutMode === mode.value ? 'is-active' : ''}`}
                onClick={() => onChange({ layoutMode: mode.value })}
              >
                {mode.label}
              </button>
            ))}
          </div>
        </div>

        <div className="control-row">
          <div className="control-label-group">
            <span className="control-label">Inactive Line Dimming</span>
          </div>
          <div className="slider-control">
            <input
              type="range"
              className="fl-slider"
              min={0.15}
              max={0.75}
              step={0.01}
              value={appearance.inactiveOpacity}
              style={{ '--progress': sliderPct(appearance.inactiveOpacity, 0.15, 0.75) } as React.CSSProperties}
              onChange={(e) => onChange({ inactiveOpacity: Number(e.target.value) })}
              aria-label="Inactive line opacity"
            />
            <span className="slider-value font-mono">{Math.round(appearance.inactiveOpacity * 100)}%</span>
          </div>
        </div>

        <div className="control-row">
          <div className="control-label-group">
            <span className="control-label">Corner Radius</span>
          </div>
          <div className="slider-control">
            <input
              type="range"
              className="fl-slider"
              min={0}
              max={28}
              step={1}
              value={appearance.roundedCorners}
              style={{ '--progress': sliderPct(appearance.roundedCorners, 0, 28) } as React.CSSProperties}
              onChange={(e) => onChange({ roundedCorners: Number(e.target.value) })}
              aria-label="Corner radius"
            />
            <span className="slider-value font-mono">{appearance.roundedCorners}px</span>
          </div>
        </div>

        <div className="control-row">
          <div className="control-label-group">
            <span className="control-label">Glass Border</span>
          </div>
          <div className="slider-control">
            <input
              type="range"
              className="fl-slider"
              min={0}
              max={0.45}
              step={0.02}
              value={appearance.glassBorderOpacity}
              style={{ '--progress': sliderPct(appearance.glassBorderOpacity, 0, 0.45) } as React.CSSProperties}
              onChange={(e) => {
                const borderVal = Number(e.target.value);
                onChange({
                  glassBorderOpacity: borderVal,
                  glassShadowIntensity: Math.min(1, Math.round((borderVal / 0.45) * 100) / 100),
                });
              }}
              aria-label="Glass border opacity"
            />
            <span className="slider-value font-mono">{Math.round(appearance.glassBorderOpacity * 100)}%</span>
          </div>
        </div>

        <div className="control-row">
          <div className="control-label-group">
            <span className="control-label">Motion Level</span>
          </div>
          <div className="inline-label-pair">
            <div className="segmented-control">
              {ANIMATION_MODES.map((mode) => (
                <button
                  key={mode.value}
                  type="button"
                  className={`segment-btn clickable ${appearance.animationPreference === mode.value ? 'is-active' : ''}`}
                  onClick={() => onChange({ animationPreference: mode.value })}
                >
                  {mode.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="section-heading spaced">Dual-Vocal Duet Styling</div>

        <div className="toggle-row">
          <div className="control-label-group">
            <span className="control-label">Split Dual-Vocal Layout</span>
            <span className="control-hint">Active only on explicitly tagged A / B lines</span>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={appearance.dualVocalMode}
            className="fl-switch"
            onClick={() => onChange({ dualVocalMode: !appearance.dualVocalMode })}
          >
            <span className="fl-switch-thumb" />
          </button>
        </div>

        <div className="control-row">
          <div className="control-label-group">
            <span className="control-label">Vocalist A (Left) & B (Right)</span>
          </div>
          <div className="inline-label-pair">
            <label className="color-picker-chip clickable" title="Vocalist A accent">
              <input
                type="color"
                value={appearance.vocalAColor}
                onChange={(e) => onChange({ vocalAColor: e.target.value })}
                aria-label="Vocalist A color"
              />
              <span className="color-picker-dot" style={{ backgroundColor: appearance.vocalAColor }} />
            </label>
            <input
              type="text"
              className="mini-text-input"
              value={appearance.vocalALabel}
              maxLength={14}
              onChange={(e) => onChange({ vocalALabel: e.target.value })}
              aria-label="Vocalist A label"
            />
            <label className="color-picker-chip clickable" title="Vocalist B accent">
              <input
                type="color"
                value={appearance.vocalBColor}
                onChange={(e) => onChange({ vocalBColor: e.target.value })}
                aria-label="Vocalist B color"
              />
              <span className="color-picker-dot" style={{ backgroundColor: appearance.vocalBColor }} />
            </label>
            <input
              type="text"
              className="mini-text-input"
              value={appearance.vocalBLabel}
              maxLength={14}
              onChange={(e) => onChange({ vocalBLabel: e.target.value })}
              aria-label="Vocalist B label"
            />
          </div>
        </div>

        <div className="toggle-group">
          <div className="toggle-row">
            <div className="control-label-group">
              <span className="control-label">Active Verse Glow</span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={appearance.glowEffect}
              className="fl-switch"
              onClick={() => onChange({ glowEffect: !appearance.glowEffect })}
            >
              <span className="fl-switch-thumb" />
            </button>
          </div>
        </div>

        {onRestoreDefaults && (
          <div className="panel-footer-actions">
            <button
              type="button"
              className="reset-subtle-btn clickable"
              onClick={onRestoreDefaults}
            >
              <RotateCcw size={12} />
              <span>Restore Overlay Defaults</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
