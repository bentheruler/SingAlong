import React from 'react';
import { Play, Pause, SkipBack, SkipForward, RotateCcw, RotateCw } from 'lucide-react';
import { ArtworkPalette, OverlayAppearanceSettings, SongWithLyrics } from '../types/lyrics';
import { LyricsResolutionStatus } from '../types/lyricsEngine';
import { MediaControlCapabilities } from '../types/media';
import { FloatingLyricsDisplay } from './FloatingLyricsDisplay';
import { formatTime } from '../utils/lrcParser';
import './PreviewStage.css';

interface PreviewStageProps {
  song: SongWithLyrics;
  plainLyricsLines?: string[];
  lyricsStatus?: LyricsResolutionStatus;
  palette?: ArtworkPalette | null;
  currentTimeMs: number;
  anchorPosMs?: number;
  anchorAtMs?: number;
  isPlaying: boolean;
  appearance: OverlayAppearanceSettings;
  timingOffsetMs: number;
  liveSourceName?: string | null;
  capabilities?: MediaControlCapabilities;
  emptyLyricsMessage?: string;
  onTogglePlay: () => void;
  onSeek: (timeMs: number) => void;
  onPrevTrack: () => void;
  onNextTrack: () => void;
  onNudgeOffset: (deltaMs: number) => void;
  onResetOffset?: () => void;
}

export const PreviewStage: React.FC<PreviewStageProps> = ({
  song,
  plainLyricsLines = [],
  lyricsStatus = 'synced',
  palette,
  currentTimeMs,
  anchorPosMs,
  anchorAtMs,
  isPlaying,
  appearance,
  timingOffsetMs,
  liveSourceName,
  capabilities,
  emptyLyricsMessage,
  onTogglePlay,
  onSeek,
  onPrevTrack,
  onNextTrack,
  onNudgeOffset,
  onResetOffset,
}) => {
  const duration = Math.max(1, song.meta.durationMs);
  const effectiveTimeMs = Math.max(0, currentTimeMs + timingOffsetMs);
  const progressPct = Math.min(100, Math.max(0, (currentTimeMs / duration) * 100));
  const isLiveMode = Boolean(liveSourceName);

  const canPrev = !isLiveMode || (capabilities?.canPrevious ?? true);
  const canPlayPause = !isLiveMode || (capabilities?.canPlayPause ?? true);
  const canNext = !isLiveMode || (capabilities?.canNext ?? true);
  const canSeek =
    !isLiveMode || (song.meta.durationMs > 0 && (capabilities?.canSeek ?? true));

  return (
    <section className="preview-stage-wrapper" aria-label="Live Floating Overlay Preview">
      <div className="preview-desktop-backdrop">
        <div className="preview-stage-label">
          {isLiveMode ? `Live Overlay · ${liveSourceName}` : 'Live Overlay Preview'}
        </div>
        <div className="preview-overlay-frame">
          <FloatingLyricsDisplay
            lyrics={song.lyrics}
            plainLyricsLines={plainLyricsLines}
            lyricsStatus={lyricsStatus}
            currentTimeMs={effectiveTimeMs}
            anchorPosMs={anchorPosMs}
            anchorAtMs={anchorAtMs}
            timingOffsetMs={timingOffsetMs}
            songTitle={song.meta.title}
            artist={song.meta.artist}
            artworkDataUrl={song.meta.artworkDataUrl}
            palette={palette}
            sourceLabel={liveSourceName}
            emptyMessage={emptyLyricsMessage}
            appearance={appearance}
            isPreview
            isPlaying={isPlaying}
            durationMs={song.meta.durationMs}
            onSeek={canSeek ? onSeek : undefined}
          />
        </div>
      </div>

      <div className="preview-transport-bar">
        <div className="transport-track-info">
          <span className="transport-title">{song.meta.title || 'Untitled Track'}</span>
          <span className="transport-artist">{song.meta.artist || 'Unknown Artist'}</span>
        </div>

        <div className="transport-controls">
          <button
            type="button"
            className="transport-icon-btn clickable"
            onClick={onPrevTrack}
            disabled={!canPrev}
            title={isLiveMode ? `Previous track (${liveSourceName})` : 'Previous sample track'}
            aria-label="Previous track"
          >
            <SkipBack size={14} />
          </button>
          <button
            type="button"
            className="transport-play-btn clickable"
            onClick={onTogglePlay}
            disabled={!canPlayPause}
            title={
              isLiveMode
                ? `${isPlaying ? 'Pause' : 'Play'} (${liveSourceName})`
                : isPlaying
                  ? 'Pause'
                  : 'Play'
            }
            aria-label={isPlaying ? 'Pause' : 'Play'}
          >
            {isPlaying ? <Pause size={14} /> : <Play size={14} />}
          </button>
          <button
            type="button"
            className="transport-icon-btn clickable"
            onClick={onNextTrack}
            disabled={!canNext}
            title={isLiveMode ? `Next track (${liveSourceName})` : 'Next sample track'}
            aria-label="Next track"
          >
            <SkipForward size={14} />
          </button>
        </div>

        <div className="transport-scrubber">
          <span className="transport-time font-mono">{formatTime(currentTimeMs)}</span>
          <input
            type="range"
            className="fl-slider"
            min={0}
            max={duration}
            step={250}
            disabled={!canSeek}
            value={Math.min(duration, currentTimeMs)}
            style={{ '--progress': `${progressPct}%` } as React.CSSProperties}
            onChange={(e) => onSeek(Number(e.target.value))}
            aria-label="Playback position"
            title={!canSeek ? 'Current player does not support timeline seeking via GSMTC' : 'Seek playback'}
          />
          <span className="transport-time font-mono">
            {song.meta.durationMs > 0 ? formatTime(duration) : '--:--'}
          </span>
        </div>

        <div className="transport-offset-group" title="Lyric timing offset (click readout to reset)">
          <button
            type="button"
            className="offset-chip clickable"
            onClick={() => onNudgeOffset(-500)}
            aria-label="Delay lyrics by 0.5 seconds"
          >
            <RotateCcw size={11} />
            <span>0.5s</span>
          </button>
          <button
            type="button"
            className="offset-readout font-mono clickable"
            onClick={onResetOffset}
            title="Reset lyric timing offset to 0.0s"
          >
            {timingOffsetMs >= 0
              ? `+${(timingOffsetMs / 1000).toFixed(1)}s`
              : `${(timingOffsetMs / 1000).toFixed(1)}s`}
          </button>
          <button
            type="button"
            className="offset-chip clickable"
            onClick={() => onNudgeOffset(500)}
            aria-label="Advance lyrics by 0.5 seconds"
          >
            <span>0.5s</span>
            <RotateCw size={11} />
          </button>
        </div>
      </div>
    </section>
  );
};
