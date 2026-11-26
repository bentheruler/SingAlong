import React from 'react';
import { Radio, RefreshCw, AlertCircle, Search } from 'lucide-react';
import { MediaDetectionState } from '../types/media';
import { LyricsResolutionState } from '../types/lyricsEngine';
import './MediaStatusBar.css';

interface MediaStatusBarProps {
  enabled: boolean;
  isElectron: boolean;
  mediaState: MediaDetectionState | null;
  lyricsState: LyricsResolutionState | null;
  hasLocalMatch?: boolean;
  showSearchOpen?: boolean;
  onToggleEnabled: (enabled: boolean) => void;
  onRefresh: () => void;
  onRetryLyrics: () => void;
  onToggleManualSearch: () => void;
}

export const MediaStatusBar: React.FC<MediaStatusBarProps> = ({
  enabled,
  isElectron,
  mediaState,
  lyricsState,
  hasLocalMatch = false,
  showSearchOpen = false,
  onToggleEnabled,
  onRefresh,
  onRetryLyrics,
  onToggleManualSearch,
}) => {
  const status = !isElectron ? 'browser' : !enabled ? 'disabled' : mediaState?.status ?? 'starting';

  const renderLyricsPill = () => {
    if (hasLocalMatch && !lyricsState?.isManualOverride) {
      return <span className="media-lyrics-pill is-synced">Local LRC</span>;
    }
    if (!lyricsState || lyricsState.status === 'idle') return null;

    switch (lyricsState.status) {
      case 'loading':
        return <span className="media-lyrics-pill is-loading">Searching…</span>;
      case 'synced':
        return (
          <span className="media-lyrics-pill is-synced">
            {lyricsState.isManualOverride ? 'Manual · Synced' : 'LRCLIB · Synced'}
          </span>
        );
      case 'plain':
        return (
          <span className="media-lyrics-pill is-plain">
            {lyricsState.isManualOverride ? 'Manual · Plain' : 'LRCLIB · Unsynced'}
          </span>
        );
      case 'instrumental':
        return <span className="media-lyrics-pill">Instrumental</span>;
      case 'not_found':
        return <span className="media-lyrics-pill is-missing">No lyrics</span>;
      case 'error':
        return (
          <span className="media-lyrics-pill is-error" title={lyricsState.errorMessage || undefined}>
            Lyrics error
          </span>
        );
      default:
        return null;
    }
  };

  const renderSummary = () => {
    if (status === 'browser') {
      return (
        <span className="media-bar-text muted">
          Browser preview mode · Sample lyrics active (run Electron for Windows GSMTC)
        </span>
      );
    }

    if (status === 'disabled') {
      return (
        <span className="media-bar-text muted">
          Auto-detection paused · Playing local sample library
        </span>
      );
    }

    if (status === 'starting') {
      return (
        <span className="media-bar-text muted">
          Connecting to Windows media sessions...
        </span>
      );
    }

    if (status === 'error') {
      return (
        <span className="media-bar-text error">
          <AlertCircle size={13} />
          <span>{mediaState?.errorMessage || 'Media detection unavailable'}</span>
        </span>
      );
    }

    if (status === 'idle' || !mediaState?.track) {
      return (
        <span className="media-bar-text muted">
          No active Windows media session · Showing sample preview
        </span>
      );
    }

    const { track, sourceAppName, playbackStatus, sessionCount } = mediaState;
    const displayTitle = track.title || 'Untitled Track';
    const displayArtist = track.artist || 'Unknown Artist';

    return (
      <div className="media-bar-active">
        <span className="media-source-pill">{sourceAppName || 'Media'}</span>
        <span className="media-track-summary">
          <strong>{displayTitle}</strong>
          <span className="media-sep">·</span>
          <span>{displayArtist}</span>
        </span>
        <span className={`media-playback-pill ${playbackStatus === 'playing' ? 'is-playing' : ''}`}>
          {playbackStatus === 'playing' ? 'Playing' : playbackStatus === 'paused' ? 'Paused' : playbackStatus}
        </span>
        {renderLyricsPill()}
        {sessionCount > 1 && (
          <span className="media-sessions-pill" title={`${sessionCount} active Windows media sessions`}>
            {sessionCount}
          </span>
        )}
      </div>
    );
  };

  const showLyricsControls = isElectron && enabled && status === 'active';

  return (
    <div className={`media-status-bar status-${status}`}>
      <div className="media-bar-left">
        <span className={`media-bar-icon ${status === 'active' && mediaState?.playbackStatus === 'playing' ? 'is-live' : ''}`}>
          <Radio size={13} />
        </span>
        <span className="media-bar-label">Auto-Detect</span>
        <span className="media-divider" />
        {renderSummary()}
      </div>

      <div className="media-bar-actions">
        {showLyricsControls && (
          <button
            type="button"
            className={`media-refresh-btn clickable ${showSearchOpen ? 'is-active' : ''}`}
            onClick={onToggleManualSearch}
            title="Search LRCLIB manually or pick a different version"
          >
            <Search size={11} />
            <span>Search</span>
          </button>
        )}

        {isElectron && enabled && (
          <button
            type="button"
            className="media-refresh-btn clickable"
            onClick={
              status === 'active' &&
              (lyricsState?.status === 'error' || lyricsState?.status === 'not_found')
                ? onRetryLyrics
                : onRefresh
            }
            title={
              status === 'error'
                ? 'Retry Windows media detection'
                : lyricsState?.status === 'error'
                  ? 'Retry lyrics lookup'
                  : 'Refresh media sessions'
            }
          >
            <RefreshCw size={11} />
            <span>
              {status === 'error' || lyricsState?.status === 'error' ? 'Retry' : 'Refresh'}
            </span>
          </button>
        )}

        <button
          type="button"
          role="switch"
          aria-checked={enabled}
          aria-label="Toggle automatic Windows media detection"
          className="fl-switch"
          onClick={() => onToggleEnabled(!enabled)}
        >
          <span className="fl-switch-thumb" />
        </button>
      </div>
    </div>
  );
};
