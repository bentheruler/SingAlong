import React, { useEffect, useState } from 'react';
import { Search, RotateCcw, Check, X } from 'lucide-react';
import {
  LyricsCandidate,
  LyricsResolutionState,
  ManualSearchResponse,
} from '../types/lyricsEngine';
import { formatTime } from '../utils/lrcParser';
import './ManualLyricsSearch.css';

interface ManualLyricsSearchProps {
  defaultTitle: string;
  defaultArtist: string;
  lyricsState: LyricsResolutionState | null;
  isElectron: boolean;
  onSearch: (title: string, artist: string) => Promise<ManualSearchResponse>;
  onSelectCandidate: (candidate: LyricsCandidate) => void;
  onClearOverride: () => void;
  onClose?: () => void;
}

export const ManualLyricsSearch: React.FC<ManualLyricsSearchProps> = ({
  defaultTitle,
  defaultArtist,
  lyricsState,
  isElectron,
  onSearch,
  onSelectCandidate,
  onClearOverride,
  onClose,
}) => {
  const [title, setTitle] = useState(defaultTitle);
  const [artist, setArtist] = useState(defaultArtist);
  const [searching, setSearching] = useState(false);
  const [response, setResponse] = useState<ManualSearchResponse | null>(null);

  useEffect(() => {
    setTitle(defaultTitle);
    setArtist(defaultArtist);
  }, [defaultTitle, defaultArtist]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() && !artist.trim()) return;
    setSearching(true);
    try {
      const res = await onSearch(title.trim(), artist.trim());
      setResponse(res);
    } finally {
      setSearching(false);
    }
  };

  return (
    <div className="manual-search-panel">
      <div className="manual-search-header">
        <div className="manual-search-title-group">
          <span className="manual-search-heading">Manual LRCLIB Search</span>
          {lyricsState?.isManualOverride && (
            <button
              type="button"
              className="manual-auto-btn clickable"
              onClick={onClearOverride}
            >
              <RotateCcw size={11} />
              <span>Return to Auto</span>
            </button>
          )}
        </div>
        {onClose && (
          <button
            type="button"
            className="manual-close-btn clickable"
            onClick={onClose}
            aria-label="Close manual lyrics search"
          >
            <X size={13} />
          </button>
        )}
      </div>

      <form className="manual-search-form" onSubmit={handleSubmit}>
        <input
          type="text"
          className="manual-input"
          placeholder="Song title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
        <input
          type="text"
          className="manual-input"
          placeholder="Artist (optional)"
          value={artist}
          onChange={(e) => setArtist(e.target.value)}
        />
        <button
          type="submit"
          className="manual-submit-btn clickable"
          disabled={!isElectron || searching || (!title.trim() && !artist.trim())}
        >
          <Search size={13} />
          <span>{searching ? 'Searching…' : 'Search'}</span>
        </button>
      </form>

      {!isElectron && (
        <div className="manual-search-empty">
          LRCLIB network search runs inside the Electron desktop app.
        </div>
      )}

      {response?.errorMessage && (
        <div className="manual-search-error">{response.errorMessage}</div>
      )}

      {response && !response.errorMessage && response.results.length === 0 && (
        <div className="manual-search-empty">
          No matching tracks found on LRCLIB for that query.
        </div>
      )}

      {response && response.results.length > 0 && (
        <div className="manual-results-list">
          {response.results.slice(0, 8).map((item) => {
            const isSelected = lyricsState?.matchedTrack?.id === item.id;
            return (
              <button
                type="button"
                key={item.id}
                className={`manual-result-row clickable ${isSelected ? 'is-selected' : ''}`}
                onClick={() => onSelectCandidate(item)}
              >
                <div className="manual-result-meta">
                  <div className="manual-result-title">
                    <span>{item.trackName}</span>
                    {item.albumName && (
                      <span className="manual-result-album">· {item.albumName}</span>
                    )}
                  </div>
                  <div className="manual-result-sub">
                    <span>{item.artistName || 'Unknown Artist'}</span>
                    {item.durationSec !== null && (
                      <span className="font-mono"> · {formatTime(item.durationSec * 1000)}</span>
                    )}
                  </div>
                </div>

                <div className="manual-result-badges">
                  <span
                    className={`manual-type-badge ${
                      item.isSynced
                        ? 'is-synced'
                        : item.instrumental
                          ? 'is-inst'
                          : 'is-plain'
                    }`}
                  >
                    {item.instrumental
                      ? 'Instrumental'
                      : item.isSynced
                        ? 'Synced'
                        : 'Plain'}
                  </span>
                  {isSelected && <Check size={13} className="manual-selected-icon" />}
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
