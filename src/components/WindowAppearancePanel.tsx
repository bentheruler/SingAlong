import React from 'react';
import { RotateCcw } from 'lucide-react';
import {
  AnimationPreference,
  ColorSourceMode,
  LayoutDensity,
  MainWindowAppearanceSettings,
  WindowSurfaceStyle,
  WindowThemeMode,
} from '../types/lyrics';
import { ACCENT_PRESETS, FONT_FAMILY_OPTIONS } from '../constants/defaultSettings';
import './AppearancePanel.css';

interface WindowAppearancePanelProps {
  windowAppearance: MainWindowAppearanceSettings;
  onChange: (patch: Partial<MainWindowAppearanceSettings>) => void;
  onRestoreDefaults?: () => void;
}

const THEME_MODES: Array<{ value: WindowThemeMode; label: string }> = [
  { value: 'dark', label: 'Dark' },
  { value: 'light', label: 'Light' },
  { value: 'system', label: 'System' },
];

const SURFACE_STYLES: Array<{ value: WindowSurfaceStyle; label: string }> = [
  { value: 'solid', label: 'Solid' },
  { value: 'translucent', label: 'Translucent' },
  { value: 'glass', label: 'Glass' },
];

const DENSITY_OPTIONS: Array<{ value: LayoutDensity; label: string }> = [
  { value: 'compact', label: 'Compact' },
  { value: 'comfortable', label: 'Comfortable' },
  { value: 'spacious', label: 'Spacious' },
];

const MOTION_OPTIONS: Array<{ value: AnimationPreference; label: string }> = [
  { value: 'full', label: 'Full' },
  { value: 'subtle', label: 'Subtle' },
  { value: 'reduced', label: 'Reduced' },
];

const COLOR_SOURCES: Array<{ value: ColorSourceMode; label: string }> = [
  { value: 'auto', label: 'Auto Artwork' },
  { value: 'custom', label: 'Custom' },
];

const WEIGHTS: Array<MainWindowAppearanceSettings['fontWeight']> = ['400', '500', '600'];

export const WindowAppearancePanel: React.FC<WindowAppearancePanelProps> = ({
  windowAppearance,
  onChange,
  onRestoreDefaults,
}) => {
  const sliderPct = (value: number, min: number, max: number) =>
    `${Math.max(0, Math.min(100, ((value - min) / (max - min)) * 100))}%`;

  return (
    <div className="appearance-panel">
      {/* Column 1: Theme, Surface & Color */}
      <div className="appearance-column">
        <div className="section-heading">Theme & Window Material</div>

        <div className="control-row">
          <div className="control-label-group">
            <span className="control-label">Color Theme</span>
            <span className="control-hint">Follow Windows or lock Light / Dark</span>
          </div>
          <div className="segmented-control">
            {THEME_MODES.map((opt) => (
              <button
                key={opt.value}
                type="button"
                className={`segment-btn clickable ${windowAppearance.theme === opt.value ? 'is-active' : ''}`}
                onClick={() => onChange({ theme: opt.value })}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="control-row">
          <div className="control-label-group">
            <span className="control-label">Surface Style</span>
            <span className="control-hint">Windows 11 Mica / frosted glass layers</span>
          </div>
          <div className="segmented-control">
            {SURFACE_STYLES.map((opt) => (
              <button
                key={opt.value}
                type="button"
                className={`segment-btn clickable ${windowAppearance.surfaceStyle === opt.value ? 'is-active' : ''}`}
                onClick={() => onChange({ surfaceStyle: opt.value })}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="control-row">
          <div className="control-label-group">
            <span className="control-label">Panel Transparency</span>
          </div>
          <div className="slider-control">
            <input
              type="range"
              className="fl-slider"
              min={0.55}
              max={1.0}
              step={0.02}
              value={windowAppearance.panelTransparency}
              style={{ '--progress': sliderPct(windowAppearance.panelTransparency, 0.55, 1.0) } as React.CSSProperties}
              onChange={(e) => onChange({ panelTransparency: Number(e.target.value) })}
              aria-label="Window panel transparency"
            />
            <span className="slider-value font-mono">
              {Math.round(windowAppearance.panelTransparency * 100)}%
            </span>
          </div>
        </div>

        <div className="control-row">
          <div className="control-label-group">
            <span className="control-label">Glass Blur</span>
          </div>
          <div className="slider-control">
            <input
              type="range"
              className="fl-slider"
              min={0}
              max={36}
              step={1}
              value={windowAppearance.backgroundBlur}
              style={{ '--progress': sliderPct(windowAppearance.backgroundBlur, 0, 36) } as React.CSSProperties}
              onChange={(e) => onChange({ backgroundBlur: Number(e.target.value) })}
              aria-label="Window background blur"
            />
            <span className="slider-value font-mono">{windowAppearance.backgroundBlur}px</span>
          </div>
        </div>

        <div className="section-heading spaced">Accent & Ambient Gradient</div>

        <div className="control-row">
          <div className="control-label-group">
            <span className="control-label">Accent Source</span>
          </div>
          <div className="segmented-control">
            {COLOR_SOURCES.map((src) => (
              <button
                key={src.value}
                type="button"
                className={`segment-btn clickable ${windowAppearance.colorSource === src.value ? 'is-active' : ''}`}
                onClick={() => onChange({ colorSource: src.value })}
              >
                {src.label}
              </button>
            ))}
          </div>
        </div>

        {windowAppearance.colorSource === 'custom' && (
          <div className="control-row">
            <div className="control-label-group">
              <span className="control-label">Window Accent Color</span>
            </div>
            <div className="palette-swatches">
              {ACCENT_PRESETS.map((preset) => {
                const isSelected =
                  windowAppearance.customAccent.toLowerCase() === preset.color.toLowerCase();
                return (
                  <button
                    key={preset.color}
                    type="button"
                    className={`color-swatch clickable ${isSelected ? 'is-selected' : ''}`}
                    style={{ backgroundColor: preset.color }}
                    onClick={() => onChange({ customAccent: preset.color })}
                    title={preset.name}
                    aria-label={`Select ${preset.name}`}
                  />
                );
              })}
              <label className="color-picker-chip clickable" title="Custom window accent">
                <input
                  type="color"
                  value={windowAppearance.customAccent}
                  onChange={(e) => onChange({ customAccent: e.target.value })}
                  aria-label="Custom window accent color"
                />
                <span
                  className="color-picker-dot"
                  style={{ backgroundColor: windowAppearance.customAccent }}
                />
              </label>
            </div>
          </div>
        )}

        {windowAppearance.surfaceStyle === 'solid' && (
          <div className="control-row">
            <div className="control-label-group">
              <span className="control-label">Window Background</span>
            </div>
            <label className="color-picker-chip clickable" title="Choose window background color">
              <input
                type="color"
                value={windowAppearance.backgroundColor}
                onChange={(e) => onChange({ backgroundColor: e.target.value })}
                aria-label="Window background color"
              />
              <span
                className="color-picker-dot"
                style={{ backgroundColor: windowAppearance.backgroundColor }}
              />
            </label>
          </div>
        )}

        <div className="control-row">
          <div className="control-label-group">
            <span className="control-label">Artwork Tint Strength</span>
          </div>
          <div className="slider-control">
            <input
              type="range"
              className="fl-slider"
              min={0}
              max={0.8}
              step={0.04}
              value={windowAppearance.artworkTintStrength}
              style={{ '--progress': sliderPct(windowAppearance.artworkTintStrength, 0, 0.8) } as React.CSSProperties}
              onChange={(e) => onChange({ artworkTintStrength: Number(e.target.value) })}
              aria-label="Window artwork tint strength"
            />
            <span className="slider-value font-mono">
              {Math.round(windowAppearance.artworkTintStrength * 100)}%
            </span>
          </div>
        </div>

        <div className="toggle-row">
          <div className="control-label-group">
            <span className="control-label">Ambient Gradient Backdrop</span>
            <span className="control-hint">Subtle artwork-derived atmosphere in workspace</span>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={windowAppearance.useGradientBackground}
            className="fl-switch"
            onClick={() =>
              onChange({ useGradientBackground: !windowAppearance.useGradientBackground })
            }
          >
            <span className="fl-switch-thumb" />
          </button>
        </div>
      </div>

      {/* Column 2: Typography, Layout, Borders & Motion */}
      <div className="appearance-column">
        <div className="section-heading">Typography & Layout</div>

        <div className="control-row">
          <div className="control-label-group">
            <span className="control-label">Interface Font</span>
          </div>
          <select
            className="fl-select"
            value={windowAppearance.fontFamily}
            onChange={(e) => onChange({ fontFamily: e.target.value })}
            aria-label="Interface font family"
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
            <span className="control-label">Interface Weight</span>
          </div>
          <div className="segmented-control">
            {WEIGHTS.map((w) => (
              <button
                key={w}
                type="button"
                className={`segment-btn clickable ${windowAppearance.fontWeight === w ? 'is-active' : ''}`}
                onClick={() => onChange({ fontWeight: w })}
              >
                {w}
              </button>
            ))}
          </div>
        </div>

        <div className="control-row">
          <div className="control-label-group">
            <span className="control-label">Layout Density</span>
          </div>
          <div className="segmented-control">
            {DENSITY_OPTIONS.map((d) => (
              <button
                key={d.value}
                type="button"
                className={`segment-btn clickable ${windowAppearance.layoutDensity === d.value ? 'is-active' : ''}`}
                onClick={() => onChange({ layoutDensity: d.value })}
              >
                {d.label}
              </button>
            ))}
          </div>
        </div>

        <div className="control-row">
          <div className="control-label-group">
            <span className="control-label">Sidebar Width</span>
          </div>
          <div className="slider-control">
            <input
              type="range"
              className="fl-slider"
              min={180}
              max={276}
              step={4}
              value={windowAppearance.sidebarWidth}
              style={{ '--progress': sliderPct(windowAppearance.sidebarWidth, 180, 276) } as React.CSSProperties}
              onChange={(e) => onChange({ sidebarWidth: Number(e.target.value) })}
              aria-label="Sidebar width"
            />
            <span className="slider-value font-mono">{windowAppearance.sidebarWidth}px</span>
          </div>
        </div>

        <div className="control-row">
          <div className="control-label-group">
            <span className="control-label">Panel Corner Radius</span>
          </div>
          <div className="slider-control">
            <input
              type="range"
              className="fl-slider"
              min={4}
              max={20}
              step={1}
              value={windowAppearance.cornerRadius}
              style={{ '--progress': sliderPct(windowAppearance.cornerRadius, 4, 20) } as React.CSSProperties}
              onChange={(e) => onChange({ cornerRadius: Number(e.target.value) })}
              aria-label="Panel corner radius"
            />
            <span className="slider-value font-mono">{windowAppearance.cornerRadius}px</span>
          </div>
        </div>

        <div className="control-row">
          <div className="control-label-group">
            <span className="control-label">Border & Shadow</span>
          </div>
          <div className="slider-control">
            <input
              type="range"
              className="fl-slider"
              min={0}
              max={1}
              step={0.05}
              value={windowAppearance.borderIntensity}
              style={{ '--progress': sliderPct(windowAppearance.borderIntensity, 0, 1) } as React.CSSProperties}
              onChange={(e) =>
                onChange({
                  borderIntensity: Number(e.target.value),
                  shadowIntensity: Number(e.target.value),
                })
              }
              aria-label="Border and shadow intensity"
            />
            <span className="slider-value font-mono">
              {Math.round(windowAppearance.borderIntensity * 100)}%
            </span>
          </div>
        </div>

        <div className="control-row">
          <div className="control-label-group">
            <span className="control-label">Animation Level</span>
          </div>
          <div className="segmented-control">
            {MOTION_OPTIONS.map((m) => (
              <button
                key={m.value}
                type="button"
                className={`segment-btn clickable ${windowAppearance.animationPreference === m.value ? 'is-active' : ''}`}
                onClick={() => onChange({ animationPreference: m.value })}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>

        <div className="toggle-row">
          <div className="control-label-group">
            <span className="control-label">Show Navigation Sidebar</span>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={windowAppearance.sidebarVisible}
            className="fl-switch"
            onClick={() => onChange({ sidebarVisible: !windowAppearance.sidebarVisible })}
          >
            <span className="fl-switch-thumb" />
          </button>
        </div>

        {onRestoreDefaults && (
          <div className="panel-footer-actions">
            <button
              type="button"
              className="reset-subtle-btn clickable"
              onClick={onRestoreDefaults}
            >
              <RotateCcw size={12} />
              <span>Restore Window Defaults</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
