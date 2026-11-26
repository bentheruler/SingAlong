import React, { useState } from 'react';
import { RotateCcw, RefreshCw, Radio } from 'lucide-react';
import {
  GeneralSettings,
  OverlayAppearanceSettings,
  ThemeMode,
} from '../types/lyrics';
import { MediaDetectionState } from '../types/media';
import './BehaviorPanel.css';

interface BehaviorPanelProps {
  appearance: OverlayAppearanceSettings;
  general: GeneralSettings;
  isElectron: boolean;
  mediaState: MediaDetectionState | null;
  onRefreshMedia: () => void;
  onAppearanceChange: (patch: Partial<OverlayAppearanceSettings>) => void;
  onGeneralChange: (patch: Partial<GeneralSettings>) => void;
  onResetAll: () => void;
}

const THEME_OPTIONS: Array<{ value: ThemeMode; label: string }> = [
  { value: 'charcoal', label: 'Charcoal' },
  { value: 'graphite', label: 'Graphite' },
  { value: 'obsidian', label: 'Obsidian' },
];

export const BehaviorPanel: React.FC<BehaviorPanelProps> = ({
  appearance,
  general,
  isElectron,
  mediaState,
  onRefreshMedia,
  onAppearanceChange,
  onGeneralChange,
  onResetAll,
}) => {
  const [confirmReset, setConfirmReset] = useState(false);

  const handleResetClick = () => {
    if (!confirmReset) {
      setConfirmReset(true);
      setTimeout(() => setConfirmReset(false), 3500);
      return;
    }
    onResetAll();
    setConfirmReset(false);
  };

  return (
    <div className="behavior-panel">
      <div className="behavior-section">
        <div className="section-heading">Automatic Media Detection</div>

        <div className="behavior-row">
          <div className="control-label-group">
            <span className="control-label">Detect Windows Media Sessions</span>
            <span className="control-hint">
              Automatically track music playing via Windows GSMTC (Spotify, Chrome, Edge, Media Player)
            </span>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={general.autoDetectMedia}
            className="fl-switch"
            onClick={() => onGeneralChange({ autoDetectMedia: !general.autoDetectMedia })}
          >
            <span className="fl-switch-thumb" />
          </button>
        </div>

        <div className="behavior-media-card">
          <div className="behavior-media-meta">
            <div className="behavior-media-title-row">
              <Radio size={13} className={mediaState?.status === 'active' ? 'is-live-icon' : ''} />
              <span className="behavior-media-status">
                {!isElectron
                  ? 'Browser preview mode (run Electron for native GSMTC)'
                  : !general.autoDetectMedia
                    ? 'Detection disabled'
                    : mediaState?.status === 'active' && mediaState.track
                      ? `${mediaState.sourceAppName || 'Media'} · ${mediaState.track.title || 'Untitled Track'}${mediaState.track.artist ? ` — ${mediaState.track.artist}` : ''}`
                      : mediaState?.status === 'error'
                        ? `Error: ${mediaState.errorMessage || 'Detection failed'}`
                        : 'Waiting for active Windows media playback'}
              </span>
            </div>
            {isElectron && general.autoDetectMedia && mediaState && mediaState.sessions.length > 0 && (
              <div className="behavior-session-chips">
                {mediaState.sessions.map((s) => (
                  <span
                    key={s.sessionId}
                    className={`session-chip ${s.isSelected ? 'is-selected' : ''}`}
                  >
                    {s.sourceAppName} ({s.playbackStatus})
                  </span>
                ))}
              </div>
            )}
          </div>

          {isElectron && general.autoDetectMedia && (
            <button
              type="button"
              className="reset-btn clickable"
              onClick={onRefreshMedia}
            >
              <RefreshCw size={12} />
              <span>{mediaState?.status === 'error' ? 'Retry' : 'Refresh'}</span>
            </button>
          )}
        </div>
      </div>

      <div className="behavior-section">
        <div className="section-heading">Overlay Window</div>

        <div className="behavior-row">
          <div className="control-label-group">
            <span className="control-label">Always on Top</span>
            <span className="control-hint">Keep floating lyrics above games, video players, and browsers</span>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={appearance.stayOnTop}
            className="fl-switch"
            onClick={() => onAppearanceChange({ stayOnTop: !appearance.stayOnTop })}
          >
            <span className="fl-switch-thumb" />
          </button>
        </div>

        <div className="behavior-row">
          <div className="control-label-group">
            <span className="control-label">Click-Through Lock</span>
            <span className="control-hint">Pass mouse clicks straight through the overlay to windows underneath</span>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={appearance.clickThrough}
            className="fl-switch"
            onClick={() => onAppearanceChange({ clickThrough: !appearance.clickThrough })}
          >
            <span className="fl-switch-thumb" />
          </button>
        </div>

        <div className="behavior-row">
          <div className="control-label-group">
            <span className="control-label">Auto-hide Header on Idle</span>
            <span className="control-hint">Dim song badge and window controls until pointer hovers</span>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={appearance.autoHideControls}
            className="fl-switch"
            onClick={() => onAppearanceChange({ autoHideControls: !appearance.autoHideControls })}
          >
            <span className="fl-switch-thumb" />
          </button>
        </div>
      </div>

      <div className="behavior-section">
        <div className="section-heading">Desktop & System Tray</div>

        <div className="behavior-row">
          <div className="control-label-group">
            <span className="control-label">Close Window to System Tray</span>
            <span className="control-hint">Keep lyrics companion running quietly in the Windows tray</span>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={general.closeToTray}
            className="fl-switch"
            onClick={() => onGeneralChange({ closeToTray: !general.closeToTray })}
          >
            <span className="fl-switch-thumb" />
          </button>
        </div>

        <div className="behavior-row">
          <div className="control-label-group">
            <span className="control-label">Minimize to Tray</span>
            <span className="control-hint">Hide settings window from the taskbar when minimized</span>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={general.minimizeToTray}
            className="fl-switch"
            onClick={() => onGeneralChange({ minimizeToTray: !general.minimizeToTray })}
          >
            <span className="fl-switch-thumb" />
          </button>
        </div>

        <div className="behavior-row">
          <div className="control-label-group">
            <span className="control-label">Snap Overlay to Screen Edges</span>
            <span className="control-hint">Assist alignment along monitor corners and taskbar</span>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={general.snapToEdges}
            className="fl-switch"
            onClick={() => onGeneralChange({ snapToEdges: !general.snapToEdges })}
          >
            <span className="fl-switch-thumb" />
          </button>
        </div>

        <div className="behavior-row">
          <div className="control-label-group">
            <span className="control-label">Launch at Windows Startup</span>
            <span className="control-hint">Start Floating Lyrics automatically when signing in</span>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={general.launchAtStartup}
            className="fl-switch"
            onClick={() => onGeneralChange({ launchAtStartup: !general.launchAtStartup })}
          >
            <span className="fl-switch-thumb" />
          </button>
        </div>
      </div>

      <div className="behavior-section">
        <div className="section-heading">Interface Surface</div>

        <div className="behavior-row">
          <div className="control-label-group">
            <span className="control-label">Settings Window Theme</span>
            <span className="control-hint">Adjust ambient surface contrast for the control window</span>
          </div>
          <div className="segmented-control">
            {THEME_OPTIONS.map((t) => (
              <button
                key={t.value}
                type="button"
                className={`segment-btn clickable ${general.themeMode === t.value ? 'is-active' : ''}`}
                onClick={() => onGeneralChange({ themeMode: t.value })}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        <div className="behavior-row behavior-reset-row">
          <div className="control-label-group">
            <span className="control-label">Restore Factory Defaults</span>
            <span className="control-hint">Reset appearance, behavior, and shortcut preferences</span>
          </div>
          <button
            type="button"
            className={`reset-btn clickable ${confirmReset ? 'is-confirm' : ''}`}
            onClick={handleResetClick}
          >
            <RotateCcw size={13} />
            <span>{confirmReset ? 'Click again to confirm' : 'Reset Settings'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
