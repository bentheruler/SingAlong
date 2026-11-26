import React, { useState } from 'react';
import { Music, Plus, FileText, CheckCircle2, RotateCcw, Users, Download } from 'lucide-react';
import { LyricLine, SongWithLyrics, VocalistRole } from '../types/lyrics';
import {
  applyLineVocalist,
  clearAllLineVocalists,
  formatTime,
  hasExplicitDualVocals,
  parseLrc,
  serializeLrc,
} from '../utils/lrcParser';
import { mixHexColors } from '../utils/wordTiming';
import './LyricsEditor.css';

export interface LiveTrackImportCandidate {
  title: string;
  artist: string;
  album?: string;
  durationMs: number;
  artworkId?: string;
  artworkDataUrl?: string;
  lyrics: LyricLine[];
  hasLocalMatch: boolean;
}

interface LyricsEditorProps {
  songs: SongWithLyrics[];
  currentSong: SongWithLyrics;
  currentTimeMs: number;
  vocalALabel?: string;
  vocalBLabel?: string;
  vocalAColor?: string;
  vocalBColor?: string;
  liveTrack?: LiveTrackImportCandidate | null;
  onSelectSong: (song: SongWithLyrics) => void;
  onAddSong: (newSong: SongWithLyrics) => void;
  onUpdateLyrics: (songId: string, updatedLyrics: string) => void;
  onSetLineVocalist?: (songId: string, lineIndex: number, role: VocalistRole | undefined) => void;
  onClearSongVocals?: (songId: string) => void;
  onImportLiveTrack?: () => void;
  onSeek: (timeMs: number) => void;
  onRestoreSamples: () => void;
}

const VOCAL_CYCLE: Array<{ value: VocalistRole | undefined; label: string; title: string }> = [
  { value: undefined, label: 'Solo', title: 'Standard single vocal (no split)' },
  { value: 'A', label: 'A', title: 'Assign to Vocalist A (left)' },
  { value: 'B', label: 'B', title: 'Assign to Vocalist B (right)' },
  { value: 'both', label: 'Both', title: 'Assign to Both (centered)' },
];

export const LyricsEditor: React.FC<LyricsEditorProps> = ({
  songs,
  currentSong,
  currentTimeMs,
  vocalALabel = 'Vocal A',
  vocalBLabel = 'Vocal B',
  vocalAColor = '#7c9cff',
  vocalBColor = '#f08cae',
  liveTrack,
  onSelectSong,
  onAddSong,
  onUpdateLyrics,
  onSetLineVocalist,
  onClearSongVocals,
  onImportLiveTrack,
  onSeek,
  onRestoreSamples,
}) => {
  const [isEditing, setIsEditing] = useState(false);
  const [editorText, setEditorText] = useState('');
  const [newTitle, setNewTitle] = useState('');
  const [newArtist, setNewArtist] = useState('');
  const [isCreating, setIsCreating] = useState(false);

  // Determine currently active lyric index
  let activeIndex = -1;
  for (let i = 0; i < currentSong.lyrics.length; i += 1) {
    if (currentTimeMs >= currentSong.lyrics[i].timeMs) {
      activeIndex = i;
    } else {
      break;
    }
  }

  const songHasDualVocals = hasExplicitDualVocals(currentSong.lyrics);

  const startEdit = () => {
    const serialized = serializeLrc(currentSong.lyrics);
    setEditorText(serialized || currentSong.rawLrc || '');
    setIsEditing(true);
    setIsCreating(false);
  };

  const saveEdit = () => {
    onUpdateLyrics(currentSong.meta.id, editorText);
    setIsEditing(false);
  };

  const handleSetLineVocalist = (lineIndex: number, role: VocalistRole | undefined) => {
    if (onSetLineVocalist) {
      onSetLineVocalist(currentSong.meta.id, lineIndex, role);
    } else {
      const nextLines = applyLineVocalist(currentSong.lyrics, lineIndex, role);
      onUpdateLyrics(currentSong.meta.id, serializeLrc(nextLines));
    }
  };

  const handleClearAllVocals = () => {
    if (onClearSongVocals) {
      onClearSongVocals(currentSong.meta.id);
    } else {
      const nextLines = clearAllLineVocalists(currentSong.lyrics);
      onUpdateLyrics(currentSong.meta.id, serializeLrc(nextLines));
    }
  };

  const handleCreateSong = () => {
    if (!newTitle.trim()) return;
    const raw = editorText || '[00:00.00] New Song Lyrics';
    const parsed = parseLrc(raw);
    const lastTs = parsed.length > 0 ? parsed[parsed.length - 1].timeMs + 15000 : 180000;
    const newSong: SongWithLyrics = {
      meta: {
        id: `song-${Date.now()}`,
        title: newTitle.trim(),
        artist: newArtist.trim() || 'Unknown Artist',
        durationMs: Math.max(120000, lastTs),
      },
      lyrics: parsed,
      rawLrc: serializeLrc(parsed),
    };
    onAddSong(newSong);
    onSelectSong(newSong);
    setIsCreating(false);
    setNewTitle('');
    setNewArtist('');
    setEditorText('');
  };

  const bothMixedColor = mixHexColors(vocalAColor, vocalBColor, 0.5);

  return (
    <div className="lyrics-editor-container">
      {/* Song List Sidebar */}
      <div className="song-selection-pane">
        <div className="pane-header">
          <div className="pane-title">Library</div>
          <div className="pane-actions">
            <button
              type="button"
              className="icon-ghost-btn clickable"
              onClick={onRestoreSamples}
              title="Restore sample tracks"
              aria-label="Restore sample tracks"
            >
              <RotateCcw size={13} />
            </button>
            <button
              type="button"
              className="add-song-btn clickable"
              onClick={() => {
                setIsCreating(true);
                setIsEditing(false);
                setEditorText(
                  '[00:02.00] Enter your lyrics with timestamps\n[00:07.50] {v:A} Optional vocalist tag for duets\n[00:12.00] {v:B} Reply line for second vocalist'
                );
              }}
            >
              <Plus size={13} />
              <span>Add</span>
            </button>
          </div>
        </div>

        <div className="songs-list">
          {songs.map((song) => {
            const isSelected = song.meta.id === currentSong.meta.id;
            const hasDuet = hasExplicitDualVocals(song.lyrics);
            return (
              <button
                type="button"
                key={song.meta.id}
                className={`song-item clickable ${isSelected ? 'is-selected' : ''}`}
                onClick={() => {
                  onSelectSong(song);
                  setIsEditing(false);
                  setIsCreating(false);
                }}
              >
                <div className="song-icon">
                  {song.meta.artworkDataUrl ? (
                    <img src={song.meta.artworkDataUrl} alt="" className="song-mini-thumb" />
                  ) : (
                    <Music size={14} />
                  )}
                </div>
                <div className="song-info">
                  <div className="song-name">{song.meta.title}</div>
                  <div className="song-sub">
                    {song.meta.artist}
                    {hasDuet ? ' · Duet' : ''}
                  </div>
                </div>
                {isSelected && <CheckCircle2 size={13} className="selected-check" />}
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Lyrics / LRC Editor Content */}
      <div className="editor-main-pane">
        {liveTrack && !liveTrack.hasLocalMatch && liveTrack.lyrics.length > 0 && onImportLiveTrack && (
          <div className="live-import-banner">
            <div className="live-import-info">
              <span className="live-import-badge">Live Track</span>
              <span className="live-import-text">
                <strong>{liveTrack.title}</strong> — {liveTrack.artist}
              </span>
            </div>
            <button
              type="button"
              className="btn-primary live-import-btn clickable"
              onClick={onImportLiveTrack}
            >
              <Download size={13} />
              <span>Import to Library to Edit / Assign Vocals</span>
            </button>
          </div>
        )}

        {isCreating ? (
          <div className="editor-creation-form">
            <h3 className="editor-heading">Add Track & Timestamped Lyrics</h3>
            <div className="form-row">
              <input
                type="text"
                className="custom-input"
                placeholder="Track Title (e.g. Midnight City)"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
              />
              <input
                type="text"
                className="custom-input"
                placeholder="Artist (e.g. M83)"
                value={newArtist}
                onChange={(e) => setNewArtist(e.target.value)}
              />
            </div>
            <div className="textarea-wrapper">
              <div className="textarea-label">
                LRC Content (supports [mm:ss.xx], &lt;mm:ss.xx&gt; word tags, and {'{v:A}'}/{'{v:B}'}/{'{v:both}'})
              </div>
              <textarea
                className="custom-textarea font-mono"
                value={editorText}
                onChange={(e) => setEditorText(e.target.value)}
                placeholder="[00:15.50] Paste or write timestamped lyrics here..."
                rows={11}
              />
            </div>
            <div className="form-actions">
              <button type="button" className="btn-secondary clickable" onClick={() => setIsCreating(false)}>
                Cancel
              </button>
              <button
                type="button"
                className="btn-primary clickable"
                disabled={!newTitle.trim()}
                onClick={handleCreateSong}
              >
                Save to Library
              </button>
            </div>
          </div>
        ) : isEditing ? (
          <div className="editor-edit-mode">
            <div className="editor-top-bar">
              <div>
                <h3 className="editor-heading">Editing LRC: {currentSong.meta.title}</h3>
                <span className="editor-subtext">
                  Standard [mm:ss.xx], inline &lt;mm:ss.xx&gt; word tags, or {'{v:A}'} / {'{v:B}'} / {'{v:both}'}
                </span>
              </div>
              <div className="form-actions inline">
                <button type="button" className="btn-secondary clickable" onClick={() => setIsEditing(false)}>
                  Cancel
                </button>
                <button type="button" className="btn-primary clickable" onClick={saveEdit}>
                  Save Changes
                </button>
              </div>
            </div>
            <textarea
              className="custom-textarea font-mono"
              value={editorText}
              onChange={(e) => setEditorText(e.target.value)}
              rows={13}
            />
          </div>
        ) : (
          <div className="editor-preview-mode">
            <div className="editor-top-bar">
              <div>
                <h3 className="editor-heading">{currentSong.meta.title}</h3>
                <span className="editor-subtext">
                  {currentSong.meta.artist} · {currentSong.lyrics.length} timed lines · assign {vocalALabel}/{vocalBLabel} per line
                </span>
              </div>
              <div className="editor-top-actions">
                {songHasDualVocals && (
                  <button
                    type="button"
                    className="btn-secondary clickable"
                    onClick={handleClearAllVocals}
                    title="Clear all explicit vocalist tags on this song"
                  >
                    <Users size={13} />
                    <span>Clear Duet Tags</span>
                  </button>
                )}
                <button type="button" className="btn-secondary clickable" onClick={startEdit}>
                  <FileText size={13} />
                  <span>Edit LRC</span>
                </button>
              </div>
            </div>

            <div className="parsed-lines-preview">
              {currentSong.lyrics.map((line, idx) => {
                const isActive = idx === activeIndex;
                const rowAccent =
                  line.vocalist === 'A'
                    ? vocalAColor
                    : line.vocalist === 'B'
                      ? vocalBColor
                      : line.vocalist === 'both'
                        ? bothMixedColor
                        : undefined;

                return (
                  <div
                    key={line.id || idx}
                    className={`parsed-line-row ${isActive ? 'is-active' : ''} ${
                      line.vocalist ? `has-vocal-${line.vocalist}` : ''
                    }`}
                    style={
                      rowAccent
                        ? { borderLeftColor: rowAccent, borderLeftWidth: '3px' }
                        : undefined
                    }
                  >
                    <button
                      type="button"
                      className="parsed-line-seek clickable"
                      onClick={() => onSeek(line.timeMs)}
                    >
                      <span className="timestamp-badge font-mono">
                        {formatTime(line.timeMs)}
                      </span>
                      <span className="parsed-line-text">{line.text}</span>
                    </button>
                    <div
                      className="line-vocal-group"
                      role="group"
                      aria-label={`Vocalist for line ${idx + 1}`}
                    >
                      {VOCAL_CYCLE.map((opt) => {
                        const selected = line.vocalist === opt.value;
                        const activeColor =
                          opt.value === 'A'
                            ? vocalAColor
                            : opt.value === 'B'
                              ? vocalBColor
                              : opt.value === 'both'
                                ? bothMixedColor
                                : undefined;

                        return (
                          <button
                            key={opt.label}
                            type="button"
                            className={`line-vocal-btn clickable ${
                              selected ? 'is-selected' : ''
                            } ${opt.value ? `role-${opt.value}` : 'role-solo'}`}
                            style={
                              selected && activeColor
                                ? {
                                    backgroundColor: `${activeColor}28`,
                                    color: activeColor,
                                    boxShadow: `inset 0 0 0 1px ${activeColor}66`,
                                  }
                                : undefined
                            }
                            onClick={() => handleSetLineVocalist(idx, opt.value)}
                            title={opt.title}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
