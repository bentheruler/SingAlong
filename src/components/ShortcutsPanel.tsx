import React, { useState, useEffect } from 'react';
import { RotateCcw } from 'lucide-react';
import { ShortcutBindings } from '../types/lyrics';
import { DEFAULT_SETTINGS } from '../constants/defaultSettings';
import './ShortcutsPanel.css';

interface ShortcutsPanelProps {
  shortcuts: ShortcutBindings;
  onChange: (patch: Partial<ShortcutBindings>) => void;
}

interface ShortcutDefinition {
  key: keyof ShortcutBindings;
  label: string;
  description: string;
  scope: 'Global' | 'Window';
}

const SHORTCUT_ITEMS: ShortcutDefinition[] = [
  {
    key: 'toggleOverlay',
    label: 'Toggle Floating Overlay',
    description: 'Show or hide the lyrics overlay from any application',
    scope: 'Global',
  },
  {
    key: 'lockWindow',
    label: 'Lock / Unlock Click-Through',
    description: 'Make overlay mouse-transparent while gaming or browsing',
    scope: 'Global',
  },
  {
    key: 'playPause',
    label: 'Play / Pause Playback',
    description: 'Pause or resume lyric progression',
    scope: 'Window',
  },
  {
    key: 'prevTrack',
    label: 'Previous Track',
    description: 'Switch to the previous song in your library',
    scope: 'Window',
  },
  {
    key: 'nextTrack',
    label: 'Next Track',
    description: 'Switch to the next song in your library',
    scope: 'Window',
  },
  {
    key: 'offsetBackward',
    label: 'Delay Lyrics (-0.5s)',
    description: 'Shift lyrics later when timestamps run slightly ahead',
    scope: 'Window',
  },
  {
    key: 'offsetForward',
    label: 'Advance Lyrics (+0.5s)',
    description: 'Shift lyrics earlier when timestamps lag behind audio',
    scope: 'Window',
  },
];

function formatKeyEvent(e: KeyboardEvent): string | null {
  if (['Control', 'Alt', 'Shift', 'Meta'].includes(e.key)) {
    return null;
  }

  const parts: string[] = [];
  if (e.ctrlKey) parts.push('Ctrl');
  if (e.altKey) parts.push('Alt');
  if (e.shiftKey) parts.push('Shift');

  let keyName = e.key;
  if (keyName === ' ') keyName = 'Space';
  else if (keyName === 'ArrowRight') keyName = 'Right';
  else if (keyName === 'ArrowLeft') keyName = 'Left';
  else if (keyName === 'ArrowUp') keyName = 'Up';
  else if (keyName === 'ArrowDown') keyName = 'Down';
  else if (keyName.length === 1) keyName = keyName.toUpperCase();

  parts.push(keyName);
  return parts.join(' + ');
}

export const ShortcutsPanel: React.FC<ShortcutsPanelProps> = ({ shortcuts, onChange }) => {
  const [recordingKey, setRecordingKey] = useState<keyof ShortcutBindings | null>(null);

  useEffect(() => {
    if (!recordingKey) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();

      if (e.key === 'Escape') {
        setRecordingKey(null);
        return;
      }

      const combo = formatKeyEvent(e);
      if (combo) {
        onChange({ [recordingKey]: combo });
        setRecordingKey(null);
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [recordingKey, onChange]);

  return (
    <div className="shortcuts-panel">
      <div className="shortcuts-toolbar">
        <div className="shortcuts-intro">
          Click any keybinding to record a new combination. Press <kbd className="inline-kbd">Esc</kbd> to cancel.
        </div>
        <button
          type="button"
          className="reset-btn clickable"
          onClick={() => onChange(DEFAULT_SETTINGS.shortcuts)}
        >
          <RotateCcw size={13} />
          <span>Reset Defaults</span>
        </button>
      </div>

      <div className="shortcuts-list">
        {SHORTCUT_ITEMS.map((item) => {
          const isRecording = recordingKey === item.key;
          const keys = shortcuts[item.key].split('+').map((k) => k.trim());

          return (
            <div key={item.key} className="shortcut-row">
              <div className="shortcut-info">
                <div className="shortcut-title-line">
                  <span className="control-label">{item.label}</span>
                  <span className={`scope-pill ${item.scope === 'Global' ? 'is-global' : ''}`}>
                    {item.scope}
                  </span>
                </div>
                <span className="control-hint">{item.description}</span>
              </div>

              <button
                type="button"
                className={`keybind-trigger clickable ${isRecording ? 'is-recording' : ''}`}
                onClick={() => setRecordingKey(isRecording ? null : item.key)}
              >
                {isRecording ? (
                  <span className="recording-prompt">Press keys...</span>
                ) : (
                  <span className="keycap-group">
                    {keys.map((k, idx) => (
                      <React.Fragment key={`${k}-${idx}`}>
                        {idx > 0 && <span className="keycap-plus">+</span>}
                        <kbd className="keycap">{k}</kbd>
                      </React.Fragment>
                    ))}
                  </span>
                )}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
};
