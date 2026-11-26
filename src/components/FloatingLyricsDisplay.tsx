import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Lock, Unlock, Pause, Play, X } from 'lucide-react';
import {
  ArtworkPalette,
  LyricLine,
  LyricWord,
  OverlayAppearanceSettings,
} from '../types/lyrics';
import { LyricsResolutionStatus } from '../types/lyricsEngine';
import { DEFAULT_ARTWORK_PALETTE } from '../utils/artworkPalette';
import { hasExplicitDualVocals } from '../utils/lrcParser';
import {
  buildEstimatedLineWords,
  buildMultiLayerGlow,
  resolveVocalLinePresentation,
  resolveWordVisualState,
} from '../utils/wordTiming';
import './FloatingLyricsDisplay.css';

export function findActiveLyricIndex(lyrics: LyricLine[], timeMs: number): number {
  let activeIndex = -1;
  for (let i = 0; i < lyrics.length; i += 1) {
    if (timeMs >= lyrics[i].timeMs) {
      activeIndex = i;
    } else {
      break;
    }
  }
  return activeIndex;
}

interface FloatingLyricsDisplayProps {
  lyrics: LyricLine[];
  plainLyricsLines?: string[];
  lyricsStatus?: LyricsResolutionStatus;
  currentTimeMs: number;
  anchorPosMs?: number;
  anchorAtMs?: number;
  timingOffsetMs?: number;
  activeIndexOverride?: number;
  songTitle: string;
  artist: string;
  artworkDataUrl?: string | null;
  palette?: ArtworkPalette | null;
  sourceLabel?: string | null;
  emptyMessage?: string;
  appearance: OverlayAppearanceSettings;
  isPreview?: boolean;
  isPlaying?: boolean;
  durationMs?: number;
  onSeek?: (timeMs: number) => void;
  onTogglePlay?: () => void;
  onToggleLock?: () => void;
  onHide?: () => void;
}

interface WordTextProps {
  line: LyricLine;
  words: LyricWord[];
  isActive: boolean;
  currentTimeMs: number;
  accentColor: string;
  secondaryAccentColor: string | null;
  baseTextColor: string;
  appearance: OverlayAppearanceSettings;
  reducedMotion: boolean;
}

const WordIlluminatedText: React.FC<WordTextProps> = React.memo(
  ({
    line,
    words,
    isActive,
    currentTimeMs,
    accentColor,
    secondaryAccentColor,
    baseTextColor,
    appearance,
    reducedMotion,
  }) => {
    const useSweep =
      isActive &&
      appearance.progressiveIllumination &&
      !reducedMotion &&
      words.length > 0;

    if (!useSweep) {
      return <span className="lyric-text">{line.text}</span>;
    }

    return (
      <span className="lyric-text lyric-word-stream">
        {words.map((word, wIdx) => {
          const visual = resolveWordVisualState(word, currentTimeMs, {
            accentColor,
            baseTextColor,
            glowEffect: appearance.glowEffect,
            illuminationGlow: appearance.illuminationGlow,
            illuminationSpeed: appearance.illuminationSpeed,
            completedWordBrightness: appearance.completedWordBrightness,
            upcomingWordDimming: appearance.upcomingWordDimming,
            progressiveIllumination: appearance.progressiveIllumination,
            reducedMotion,
          });

          const dualBloom =
            secondaryAccentColor && appearance.glowEffect && appearance.illuminationGlow > 0.05
              ? `, 0 0 ${Math.round(14 + appearance.illuminationGlow * 16)}px ${secondaryAccentColor}99`
              : '';

          if (visual.mode === 'completed') {
            return (
              <span
                key={`${line.id}-w-${wIdx}`}
                className="lyric-word is-completed"
                style={{
                  color: visual.color,
                  textShadow: `${visual.textShadow}${dualBloom}`,
                }}
              >
                {word.text}
              </span>
            );
          }

          if (visual.mode === 'upcoming' || visual.progress <= 0.015) {
            return (
              <span
                key={`${line.id}-w-${wIdx}`}
                className="lyric-word is-upcoming"
                style={{
                  color: baseTextColor,
                  opacity: appearance.upcomingWordDimming,
                  textShadow: '0 1px 2px rgba(0, 0, 0, 0.5)',
                }}
              >
                {word.text}
              </span>
            );
          }

          const rightCrop = Math.max(0, 100 - visual.progress * 100);
          const activeWordGlow = buildMultiLayerGlow(
            visual.color,
            appearance.illuminationGlow,
            appearance.glowEffect,
            1.1
          );

          return (
            <span
              key={`${line.id}-w-${wIdx}`}
              className="lyric-word is-illuminating"
              style={{
                textShadow: `${activeWordGlow}${dualBloom}`,
              }}
            >
              <span
                className="lyric-word-base"
                style={{
                  color: baseTextColor,
                  opacity: appearance.upcomingWordDimming,
                }}
              >
                {word.text}
              </span>
              <span
                className="lyric-word-fill"
                aria-hidden="true"
                style={{
                  color: visual.color,
                  clipPath: `inset(0 ${rightCrop.toFixed(1)}% 0 0)`,
                  textShadow: 'none',
                }}
              >
                {word.text}
              </span>
            </span>
          );
        })}
      </span>
    );
  },
  (prev, next) => {
    if (prev.isActive !== next.isActive) return false;
    if (!next.isActive) {
      return (
        prev.line === next.line &&
        prev.baseTextColor === next.baseTextColor &&
        prev.accentColor === next.accentColor &&
        prev.secondaryAccentColor === next.secondaryAccentColor
      );
    }
    return (
      prev.line === next.line &&
      prev.words === next.words &&
      prev.currentTimeMs === next.currentTimeMs &&
      prev.accentColor === next.accentColor &&
      prev.secondaryAccentColor === next.secondaryAccentColor &&
      prev.baseTextColor === next.baseTextColor &&
      prev.appearance === next.appearance &&
      prev.reducedMotion === next.reducedMotion
    );
  }
);

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '').trim();
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;
  const parsed = parseInt(full, 16);
  if (Number.isNaN(parsed)) {
    return `rgba(16, 18, 24, ${alpha})`;
  }
  const r = (parsed >> 16) & 255;
  const g = (parsed >> 8) & 255;
  const b = parsed & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

const FloatingLyricsDisplayInner: React.FC<FloatingLyricsDisplayProps> = ({
  lyrics,
  plainLyricsLines = [],
  lyricsStatus = 'synced',
  currentTimeMs,
  anchorPosMs,
  anchorAtMs,
  timingOffsetMs = 0,
  activeIndexOverride,
  songTitle,
  artist,
  artworkDataUrl,
  palette,
  sourceLabel,
  emptyMessage,
  appearance,
  isPreview = false,
  isPlaying = false,
  durationMs,
  onSeek,
  onTogglePlay,
  onToggleLock,
  onHide,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const activeLineRef = useRef<HTMLDivElement>(null);
  const prevActiveIndexRef = useRef<number | null>(null);
  const prevSongKeyRef = useRef<string>('');

  // Cross-fade buffer for smooth artwork transitions
  const [artworkLayerA, setArtworkLayerA] = useState<string | null>(artworkDataUrl ?? null);
  const [artworkLayerB, setArtworkLayerB] = useState<string | null>(null);
  const [activeArtSlot, setActiveArtSlot] = useState<'A' | 'B'>('A');

  useEffect(() => {
    const nextUrl = artworkDataUrl ?? null;
    if (activeArtSlot === 'A') {
      if (nextUrl === artworkLayerA) return;
      setArtworkLayerB(nextUrl);
      setActiveArtSlot('B');
    } else {
      if (nextUrl === artworkLayerB) return;
      setArtworkLayerA(nextUrl);
      setActiveArtSlot('A');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [artworkDataUrl]);

  const [osReducedMotion, setOsReducedMotion] = useState<boolean>(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false
  );

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = () => setOsReducedMotion(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const reducedMotion =
    osReducedMotion || appearance.animationPreference === 'reduced';
  const subtleMotion = appearance.animationPreference === 'subtle';

  const resolvedPalette = palette ?? DEFAULT_ARTWORK_PALETTE;
  const effectiveAccent =
    appearance.colorSource === 'auto'
      ? resolvedPalette.primaryAccent
      : appearance.highlightColor;

  const isPlainMode = lyrics.length === 0 && plainLyricsLines.length > 0;
  const isSyncedMode = lyrics.length > 0;
  const showDualVocal = useMemo(
    () => appearance.dualVocalMode && hasExplicitDualVocals(lyrics),
    [appearance.dualVocalMode, lyrics]
  );

  const lineWordsList = useMemo(() => {
    return lyrics.map((line, idx) => {
      const nextTime = idx + 1 < lyrics.length ? lyrics[idx + 1].timeMs : null;
      return buildEstimatedLineWords(line, nextTime, durationMs);
    });
  }, [lyrics, durationMs]);

  // Leaf-level smooth clock ONLY when active progressive sweep is running
  const computePropTimeMs = () => {
    if (anchorPosMs !== undefined && anchorAtMs !== undefined) {
      const elapsed = isPlaying ? Math.max(0, Date.now() - anchorAtMs) : 0;
      let raw = anchorPosMs + elapsed;
      if (durationMs && durationMs > 0 && raw >= durationMs) {
        raw = durationMs;
      }
      return Math.max(0, raw + timingOffsetMs);
    }
    return Math.max(0, currentTimeMs);
  };

  const [sweepTimeMs, setSweepTimeMs] = useState<number>(computePropTimeMs);

  useEffect(() => {
    setSweepTimeMs(computePropTimeMs());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentTimeMs, anchorPosMs, anchorAtMs, timingOffsetMs, isPlaying, durationMs]);

  useEffect(() => {
    if (
      !isPlaying ||
      !isSyncedMode ||
      !appearance.progressiveIllumination ||
      reducedMotion ||
      anchorPosMs === undefined ||
      anchorAtMs === undefined
    ) {
      return;
    }

    const timer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      const elapsed = Math.max(0, Date.now() - anchorAtMs);
      let nextRaw = anchorPosMs + elapsed;
      if (durationMs && durationMs > 0 && nextRaw >= durationMs) {
        nextRaw = durationMs;
      }
      const nextEffective = Math.max(0, nextRaw + timingOffsetMs);

      setSweepTimeMs((prev) => {
        const prevIdx = findActiveLyricIndex(lyrics, prev);
        const nextIdx = findActiveLyricIndex(lyrics, nextEffective);
        if (prevIdx === nextIdx && nextIdx >= 0) {
          const lineWords = lineWordsList[nextIdx];
          const lastWord = lineWords && lineWords.length > 0 ? lineWords[lineWords.length - 1] : null;
          const nextLine = nextIdx + 1 < lyrics.length ? lyrics[nextIdx + 1] : null;
          if (
            lastWord &&
            prev > lastWord.endMs + 100 &&
            nextEffective > lastWord.endMs + 100 &&
            (!nextLine || nextEffective < nextLine.timeMs)
          ) {
            return prev;
          }
        }
        return nextEffective;
      });
    }, 100);

    return () => window.clearInterval(timer);
  }, [
    isPlaying,
    isSyncedMode,
    appearance.progressiveIllumination,
    reducedMotion,
    anchorPosMs,
    anchorAtMs,
    timingOffsetMs,
    durationMs,
    lyrics,
    lineWordsList,
  ]);

  const effectiveRenderTimeMs =
    isPlaying &&
    isSyncedMode &&
    appearance.progressiveIllumination &&
    !reducedMotion &&
    anchorPosMs !== undefined &&
    anchorAtMs !== undefined
      ? sweepTimeMs
      : currentTimeMs;

  const activeIndex = isSyncedMode
    ? activeIndexOverride !== undefined && !appearance.progressiveIllumination
      ? activeIndexOverride
      : findActiveLyricIndex(lyrics, effectiveRenderTimeMs)
    : -1;

  // Reset scroll to top when switching into plain lyrics for a new song
  const songIdentity = `${songTitle}::${artist}`;
  useEffect(() => {
    if (prevSongKeyRef.current !== songIdentity) {
      prevSongKeyRef.current = songIdentity;
      prevActiveIndexRef.current = null;
      if (isPlainMode && containerRef.current) {
        containerRef.current.scrollTo({ top: 0, behavior: 'instant' });
      }
    }
  }, [songIdentity, isPlainMode]);

  // Auto-scroll only when activeIndex changes in synced mode
  useEffect(() => {
    if (!isSyncedMode) return;
    const container = containerRef.current;
    const element = activeLineRef.current;
    if (!container || !element) {
      prevActiveIndexRef.current = activeIndex;
      return;
    }

    const prev = prevActiveIndexRef.current;
    const isInitialOrJump =
      reducedMotion || prev === null || Math.abs(activeIndex - prev) > 1;
    prevActiveIndexRef.current = activeIndex;

    const scrollToActive = () => {
      const targetScroll =
        element.offsetTop - container.clientHeight / 2 + element.clientHeight / 2;
      const clamped = Math.max(0, targetScroll);
      if (isInitialOrJump) {
        container.scrollTop = clamped;
      } else {
        container.scrollTo({ top: clamped, behavior: 'smooth' });
      }
    };

    scrollToActive();
    if (isInitialOrJump) {
      const rafId = window.requestAnimationFrame(scrollToActive);
      return () => window.cancelAnimationFrame(rafId);
    }
  }, [activeIndex, appearance.layoutMode, isSyncedMode, reducedMotion, showDualVocal]);

  // Determine effective background mode (graceful fallback if artwork requested without art)
  const hasArtwork = Boolean(artworkDataUrl);
  const bgMode = appearance.backgroundMode;
  const isArtworkMode = bgMode === 'artwork' && hasArtwork;
  const effectiveBlurPx =
    bgMode === 'transparent' ? 0 : appearance.backgroundBlur;

  const baseLayerStyle: React.CSSProperties = {};
  if (bgMode === 'transparent') {
    baseLayerStyle.backgroundColor = `rgba(11, 13, 18, ${Math.min(0.24, appearance.opacity * 0.25)})`;
  } else if (bgMode === 'solid') {
    baseLayerStyle.backgroundColor = hexToRgba(appearance.solidColor, appearance.opacity);
  } else if (bgMode === 'gradient' || (bgMode === 'artwork' && !hasArtwork)) {
    baseLayerStyle.background = resolvedPalette.ambientGradient;
    baseLayerStyle.opacity = Math.max(0.45, appearance.opacity);
  } else if (bgMode === 'frosted') {
    const tintMix = appearance.artworkTintStrength;
    baseLayerStyle.background =
      hasArtwork && tintMix > 0.02
        ? `linear-gradient(155deg, ${resolvedPalette.glassTint}, rgba(14, 17, 23, ${appearance.opacity}))`
        : `rgba(14, 17, 23, ${appearance.opacity})`;
    baseLayerStyle.backdropFilter =
      effectiveBlurPx > 0 ? `blur(${effectiveBlurPx}px) saturate(1.24)` : 'none';
    baseLayerStyle.WebkitBackdropFilter =
      effectiveBlurPx > 0 ? `blur(${effectiveBlurPx}px) saturate(1.24)` : 'none';
  } else if (isArtworkMode) {
    baseLayerStyle.backgroundColor = `rgba(10, 12, 18, ${Math.max(0.35, appearance.opacity * 0.85)})`;
    baseLayerStyle.backdropFilter =
      effectiveBlurPx > 0 ? `blur(${Math.min(28, effectiveBlurPx)}px) saturate(1.15)` : 'none';
    baseLayerStyle.WebkitBackdropFilter =
      effectiveBlurPx > 0 ? `blur(${Math.min(28, effectiveBlurPx)}px) saturate(1.15)` : 'none';
  }

  const dimAlpha = isArtworkMode
    ? appearance.backgroundDim
    : bgMode === 'gradient' || (bgMode === 'artwork' && !hasArtwork)
      ? Math.max(0.18, appearance.backgroundDim * 0.65)
      : 0;

  const outerStyle: React.CSSProperties = {
    borderRadius: `${appearance.roundedCorners}px`,
    borderColor: `rgba(255, 255, 255, ${appearance.glassBorderOpacity})`,
    boxShadow:
      appearance.glassShadowIntensity > 0
        ? `0 16px 38px rgba(0, 0, 0, ${(0.65 * appearance.glassShadowIntensity).toFixed(2)}), 0 0 0 1px rgba(255, 255, 255, ${(appearance.glassBorderOpacity * 0.45).toFixed(2)})`
        : 'none',
  };

  const getVocalPresentation = (line: LyricLine) =>
    resolveVocalLinePresentation(line.vocalist, {
      showDualVocal,
      effectiveAccent,
      vocalAColor: appearance.vocalAColor,
      vocalBColor: appearance.vocalBColor,
      vocalALabel: appearance.vocalALabel,
      vocalBLabel: appearance.vocalBLabel,
      defaultAlignment: appearance.alignment,
    });

  const isKaraoke = appearance.layoutMode === 'karaoke';

  const renderVocalTag = (line: LyricLine, pres: ReturnType<typeof getVocalPresentation>) => {
    if (!showDualVocal || !pres.label || !line.vocalist) return null;
    if (pres.isDualBoth) {
      return (
        <span
          className="duet-speaker-pill duet-pill-both"
          style={{
            color: '#f4f7fc',
            borderColor: `${appearance.vocalAColor}66`,
            background: `linear-gradient(90deg, ${appearance.vocalAColor}33, ${appearance.vocalBColor}33)`,
          }}
        >
          <span className="duet-dot" style={{ backgroundColor: appearance.vocalAColor }} />
          <span className="duet-dot" style={{ backgroundColor: appearance.vocalBColor }} />
          <span>{pres.label}</span>
        </span>
      );
    }

    return (
      <span
        className={`duet-speaker-pill duet-pill-${line.vocalist}`}
        style={{
          color: pres.accentColor,
          borderColor: `${pres.accentColor}59`,
          backgroundColor: `${pres.accentColor}22`,
        }}
      >
        <span className="duet-dot" style={{ backgroundColor: pres.accentColor }} />
        <span>{pres.label}</span>
      </span>
    );
  };

  const buildActiveRowGlow = (
    accent: string,
    secondaryAccent: string | null,
    isDualBoth: boolean
  ): string => {
    const usePerWordSweepGlow =
      appearance.progressiveIllumination && !reducedMotion;
    const baseScale = usePerWordSweepGlow ? 0.55 : 1.05;
    const primary = buildMultiLayerGlow(
      accent,
      appearance.illuminationGlow,
      appearance.glowEffect,
      baseScale
    );
    if (isDualBoth && secondaryAccent && appearance.glowEffect && appearance.illuminationGlow > 0.05) {
      return `${primary}, 0 0 ${Math.round(18 + appearance.illuminationGlow * 18)}px ${secondaryAccent}66`;
    }
    return primary;
  };

  const renderViewportContent = () => {
    if (lyricsStatus === 'loading') {
      return (
        <div className="overlay-status-state">
          <div className="overlay-loading-bars" aria-hidden="true">
            <span />
            <span />
            <span />
          </div>
          <span
            className="overlay-status-title"
            style={{
              fontFamily: appearance.fontFamily,
              color: appearance.textColor,
            }}
          >
            Finding lyrics…
          </span>
          {songTitle && (
            <span className="overlay-status-sub">
              {songTitle}
              {artist ? ` — ${artist}` : ''}
            </span>
          )}
        </div>
      );
    }

    if (isPlainMode) {
      return (
        <div className="plain-lyrics-list">
          {plainLyricsLines.map((line, idx) => (
            <div
              key={`plain-${idx}`}
              className="lyric-row plain-lyric-row"
              style={{
                fontSize: `${Math.max(14, Math.round(appearance.fontSize * 0.86))}px`,
                fontWeight: appearance.fontWeight,
                fontFamily: appearance.fontFamily,
                color: appearance.textColor,
                opacity: 0.92,
              }}
            >
              <span className="lyric-text">{line}</span>
            </div>
          ))}
          <div className="plain-lyrics-bottom-pad" />
        </div>
      );
    }

    if (!isSyncedMode) {
      const titleText =
        lyricsStatus === 'instrumental'
          ? 'Instrumental Track'
          : songTitle || 'Waiting for media';
      const subText =
        lyricsStatus === 'instrumental'
          ? `${songTitle}${artist ? ` — ${artist}` : ''}`
          : emptyMessage ||
            (lyricsStatus === 'error'
              ? 'Could not reach lyrics provider'
              : 'No lyrics found for this track');

      return (
        <div className="overlay-status-state">
          <span
            className="overlay-status-title"
            style={{
              fontFamily: appearance.fontFamily,
              color: effectiveAccent,
            }}
          >
            {titleText}
          </span>
          <span className="overlay-status-sub">{subText}</span>
        </div>
      );
    }

    if (isKaraoke) {
      const activeLine = activeIndex >= 0 ? lyrics[activeIndex] : null;
      const activeWords = activeIndex >= 0 ? lineWordsList[activeIndex] : [];
      const pres = activeLine
        ? getVocalPresentation(activeLine)
        : {
            accentColor: effectiveAccent,
            secondaryAccentColor: null,
            label: null,
            alignment: appearance.alignment,
            roleClass: '',
            isDualBoth: false,
          };

      return (
        <div className="karaoke-stage">
          {activeLine && showDualVocal && pres.label && (
            <div className={`karaoke-duet-tag align-${pres.alignment}`}>
              {renderVocalTag(activeLine, pres)}
            </div>
          )}
          <div
            className={`lyric-row is-active karaoke-primary ${pres.roleClass}`}
            style={{
              fontSize: `${Math.round(appearance.fontSize * 1.18)}px`,
              fontWeight: appearance.fontWeight,
              fontFamily: appearance.fontFamily,
              color: pres.accentColor,
              textAlign: pres.alignment,
              textShadow: buildActiveRowGlow(
                pres.accentColor,
                pres.secondaryAccentColor,
                pres.isDualBoth
              ),
            }}
          >
            {activeLine ? (
              <WordIlluminatedText
                line={activeLine}
                words={activeWords}
                isActive
                currentTimeMs={effectiveRenderTimeMs}
                accentColor={pres.accentColor}
                secondaryAccentColor={pres.secondaryAccentColor}
                baseTextColor={appearance.textColor}
                appearance={appearance}
                reducedMotion={reducedMotion}
              />
            ) : (
              'Ready'
            )}
          </div>
          {activeIndex + 1 < lyrics.length && (
            <div
              className="lyric-row karaoke-next"
              onClick={() => onSeek && onSeek(lyrics[activeIndex + 1].timeMs)}
              style={{
                fontSize: `${Math.max(13, Math.round(appearance.fontSize * 0.72))}px`,
                fontFamily: appearance.fontFamily,
                color: appearance.textColor,
                opacity: Math.max(0.28, appearance.inactiveOpacity),
              }}
            >
              {lyrics[activeIndex + 1].text}
            </div>
          )}
        </div>
      );
    }

    return (
      <>
        <div className="lyrics-spacer" />
        {lyrics.map((line, index) => {
          const isActive = index === activeIndex;
          const isPassed = index < activeIndex;
          const pres = getVocalPresentation(line);
          const words = lineWordsList[index] ?? [];

          const inactiveTint =
            showDualVocal && line.vocalist
              ? pres.accentColor
              : appearance.textColor;

          const rowBorderCue: React.CSSProperties =
            showDualVocal && line.vocalist === 'A'
              ? { borderLeft: `2px solid ${pres.accentColor}${isActive ? 'cc' : '55'}` }
              : showDualVocal && line.vocalist === 'B'
                ? { borderRight: `2px solid ${pres.accentColor}${isActive ? 'cc' : '55'}` }
                : showDualVocal && pres.isDualBoth
                  ? {
                      background: isActive
                        ? `linear-gradient(90deg, ${appearance.vocalAColor}18, ${appearance.vocalBColor}18)`
                        : 'transparent',
                    }
                  : {};

          const lineStyle: React.CSSProperties = {
            fontSize: `${appearance.fontSize}px`,
            fontWeight: isActive ? '700' : appearance.fontWeight,
            fontFamily: appearance.fontFamily,
            color: isActive ? pres.accentColor : inactiveTint,
            textAlign: showDualVocal ? pres.alignment : undefined,
            opacity: isActive
              ? 1
              : isPassed
                ? Math.max(0.24, appearance.inactiveOpacity * 0.76)
                : Math.max(0.28, appearance.inactiveOpacity),
            textShadow: isActive
              ? buildActiveRowGlow(pres.accentColor, pres.secondaryAccentColor, pres.isDualBoth)
              : '0 1px 2px rgba(0, 0, 0, 0.45)',
            ...rowBorderCue,
          };

          const rowAlignClass =
            showDualVocal && !line.vocalist ? `duet-unassigned-${appearance.alignment}` : '';

          return (
            <div
              key={line.id}
              ref={isActive ? activeLineRef : null}
              className={`lyric-row ${isActive ? 'is-active' : ''} ${
                isPassed ? 'is-passed' : ''
              } ${pres.roleClass} ${rowAlignClass}`}
              style={lineStyle}
              onClick={() => onSeek && onSeek(line.timeMs)}
            >
              {showDualVocal && pres.label && (
                <div className="duet-line-tag-wrap">{renderVocalTag(line, pres)}</div>
              )}
              <WordIlluminatedText
                line={line}
                words={words}
                isActive={isActive}
                currentTimeMs={effectiveRenderTimeMs}
                accentColor={pres.accentColor}
                secondaryAccentColor={pres.secondaryAccentColor}
                baseTextColor={appearance.textColor}
                appearance={appearance}
                reducedMotion={reducedMotion}
              />
            </div>
          );
        })}
        <div className="lyrics-spacer" />
      </>
    );
  };

  return (
    <div
      className={[
        'floating-lyrics-overlay',
        isPreview ? 'is-preview' : 'is-standalone',
        appearance.autoHideControls ? 'auto-hide-header' : '',
        appearance.clickThrough ? 'is-locked' : '',
        `bg-mode-${bgMode}`,
        reducedMotion ? 'is-reduced-motion' : subtleMotion ? 'is-subtle-motion' : '',
      ]
        .filter(Boolean)
        .join(' ')}
      style={outerStyle}
    >
      {/* Layer 1: Base / Frosted / Solid / Gradient Backdrop */}
      <div className="overlay-layer-base" style={baseLayerStyle} aria-hidden="true" />

      {/* Layer 2: Cross-fading Album Artwork Layer (isolated opacity & blur) */}
      {bgMode === 'artwork' && (artworkLayerA || artworkLayerB) && (
        <div
          className="overlay-layer-artwork"
          style={{ opacity: hasArtwork ? appearance.artworkOpacity : 0 }}
          aria-hidden="true"
        >
          {artworkLayerA && (
            <img
              src={artworkLayerA}
              alt=""
              className={`overlay-artwork-img ${activeArtSlot === 'A' ? 'is-visible' : ''}`}
              style={{
                filter:
                  appearance.backgroundBlur > 0
                    ? `blur(${appearance.backgroundBlur}px) saturate(1.18)`
                    : 'none',
              }}
            />
          )}
          {artworkLayerB && (
            <img
              src={artworkLayerB}
              alt=""
              className={`overlay-artwork-img ${activeArtSlot === 'B' ? 'is-visible' : ''}`}
              style={{
                filter:
                  appearance.backgroundBlur > 0
                    ? `blur(${appearance.backgroundBlur}px) saturate(1.18)`
                    : 'none',
              }}
            />
          )}
        </div>
      )}

      {/* Layer 3: Readability Dimming Scrim */}
      {dimAlpha > 0 && (
        <div
          className="overlay-layer-scrim"
          style={{
            background: `linear-gradient(180deg, rgba(10, 12, 18, ${(dimAlpha * 0.92).toFixed(2)}) 0%, rgba(10, 12, 18, ${Math.min(0.96, dimAlpha * 1.06).toFixed(2)}) 100%)`,
          }}
          aria-hidden="true"
        />
      )}

      {/* Layer 4: Foreground Lyrics & Controls (Always 100% Opaque) */}
      <div className="overlay-layer-foreground">
        <div className="overlay-header">
          <div className="song-badge">
            {artworkDataUrl ? (
              <img src={artworkDataUrl} alt="" className="overlay-mini-cover" />
            ) : (
              <span
                className={`live-indicator ${isPlaying ? 'is-playing' : ''}`}
                style={
                  isPlaying
                    ? {
                        backgroundColor: effectiveAccent,
                        boxShadow: `0 0 8px ${effectiveAccent}88`,
                      }
                    : undefined
                }
              />
            )}
            <span className="song-meta-text">
              <strong>{songTitle || 'No Track Detected'}</strong>
              {artist && (
                <>
                  <span className="song-meta-sep">·</span>
                  <span>{artist}</span>
                </>
              )}
            </span>
            {sourceLabel && <span className="overlay-source-tag">{sourceLabel}</span>}
            {isPlainMode && <span className="overlay-unsynced-tag">Unsynced</span>}
          </div>

          {!isPreview && (
            <div className="overlay-window-controls">
              {onTogglePlay && (
                <button
                  type="button"
                  className="overlay-icon-btn clickable"
                  onClick={onTogglePlay}
                  title={isPlaying ? 'Pause' : 'Play'}
                  aria-label={isPlaying ? 'Pause playback' : 'Resume playback'}
                >
                  {isPlaying ? <Pause size={13} /> : <Play size={13} />}
                </button>
              )}
              {onToggleLock && (
                <button
                  type="button"
                  className={`overlay-icon-btn clickable ${appearance.clickThrough ? 'is-active' : ''}`}
                  onClick={onToggleLock}
                  title={appearance.clickThrough ? 'Unlock click-through' : 'Lock click-through'}
                  aria-label="Toggle click-through lock"
                >
                  {appearance.clickThrough ? <Lock size={13} /> : <Unlock size={13} />}
                </button>
              )}
              {onHide && (
                <button
                  type="button"
                  className="overlay-icon-btn clickable"
                  onClick={onHide}
                  title="Hide overlay"
                  aria-label="Hide overlay"
                >
                  <X size={13} />
                </button>
              )}
            </div>
          )}
        </div>

        <div
          ref={containerRef}
          className={`lyrics-scroll-viewport align-${appearance.alignment} mode-${appearance.layoutMode} ${
            isPlainMode ? 'is-plain-scroll' : ''
          } ${showDualVocal ? 'is-dual-vocal' : ''}`}
        >
          {renderViewportContent()}
        </div>
      </div>
    </div>
  );
};

export const FloatingLyricsDisplay = React.memo(FloatingLyricsDisplayInner, (prev, next) => {
  if (
    prev.anchorPosMs !== next.anchorPosMs ||
    prev.anchorAtMs !== next.anchorAtMs ||
    prev.timingOffsetMs !== next.timingOffsetMs
  ) {
    return false;
  }

  if (next.appearance.progressiveIllumination && prev.currentTimeMs !== next.currentTimeMs) {
    return false;
  }

  const prevIdx =
    prev.lyrics.length > 0
      ? prev.activeIndexOverride !== undefined
        ? prev.activeIndexOverride
        : findActiveLyricIndex(prev.lyrics, prev.currentTimeMs)
      : -1;
  const nextIdx =
    next.lyrics.length > 0
      ? next.activeIndexOverride !== undefined
        ? next.activeIndexOverride
        : findActiveLyricIndex(next.lyrics, next.currentTimeMs)
      : -1;

  return (
    prevIdx === nextIdx &&
    prev.lyrics === next.lyrics &&
    prev.plainLyricsLines === next.plainLyricsLines &&
    prev.lyricsStatus === next.lyricsStatus &&
    prev.songTitle === next.songTitle &&
    prev.artist === next.artist &&
    prev.artworkDataUrl === next.artworkDataUrl &&
    prev.palette === next.palette &&
    prev.sourceLabel === next.sourceLabel &&
    prev.emptyMessage === next.emptyMessage &&
    prev.appearance === next.appearance &&
    prev.isPreview === next.isPreview &&
    prev.isPlaying === next.isPlaying &&
    prev.durationMs === next.durationMs
  );
});
