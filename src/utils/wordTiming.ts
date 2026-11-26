import { LyricLine, LyricWord, LyricsAlignment, VocalistRole } from '../types/lyrics';

/**
 * Splits a lyric line into renderable tokens while preserving original whitespace
 * so `tokens.join('') === text`. Uses words for spaced scripts and characters
 * for unspaced scripts (e.g. CJK) so word/syllable sweeps remain smooth.
 */
export function tokenizeWordsForEstimation(text: string): string[] {
  const trimmed = text.trim();
  if (!trimmed) return [];

  if (/\s/.test(trimmed)) {
    const tokens = text.match(/\S+\s*/g);
    return tokens ? tokens : [text];
  }

  // Long unspaced strings (CJK or continuous lyrics): split into short visual units
  const chars = Array.from(text);
  if (chars.length <= 1) return [text];
  return chars;
}

/**
 * Resolves word timing segments for a single lyric line.
 * Real Enhanced LRC timestamps (`hasRealWordTiming: true`) are returned directly
 * with `isEstimated: false`. Line-level LRC entries receive proportional
 * character-weighted timing (`isEstimated: true`).
 */
export function buildEstimatedLineWords(
  line: LyricLine,
  nextLineTimeMs: number | null,
  trackDurationMs?: number
): LyricWord[] {
  if (line.hasRealWordTiming && line.words && line.words.length > 0) {
    return line.words;
  }

  const tokens = tokenizeWordsForEstimation(line.text);
  if (tokens.length === 0) {
    return [];
  }

  const lineStartMs = Math.max(0, line.timeMs);
  const weights = tokens.map((token) => Math.max(1, token.replace(/\s+/g, '').length));
  const totalWeight = weights.reduce((acc, w) => acc + w, 0);
  const charCount = line.text.trim().length;

  let rawGapMs: number;
  if (nextLineTimeMs !== null && nextLineTimeMs > lineStartMs) {
    rawGapMs = nextLineTimeMs - lineStartMs;
  } else if (trackDurationMs && trackDurationMs > lineStartMs) {
    rawGapMs = Math.min(trackDurationMs - lineStartMs, Math.max(2200, charCount * 95 + 500));
  } else {
    rawGapMs = Math.max(2000, Math.min(5800, charCount * 90 + 450));
  }

  // Cap overly long instrumental breaks so words finish naturally within vocal phrasing
  const naturalPhraseMs = Math.max(1350, charCount * 92 + 520);
  const vocalWindowMs = Math.max(420, Math.min(rawGapMs * 0.92, Math.max(naturalPhraseMs, 900)));

  const result: LyricWord[] = [];
  let cursorMs = lineStartMs;

  for (let i = 0; i < tokens.length; i += 1) {
    const shareMs = (weights[i] / totalWeight) * vocalWindowMs;
    const startMs = Math.round(cursorMs);
    const endMs =
      i === tokens.length - 1
        ? Math.round(lineStartMs + vocalWindowMs)
        : Math.max(startMs + 45, Math.round(cursorMs + shareMs));
    result.push({
      text: tokens[i],
      startMs,
      endMs,
      isEstimated: true,
    });
    cursorMs += shareMs;
  }

  return result;
}

export interface WordIlluminationState {
  state: 'upcoming' | 'active' | 'completed';
  /** Normalized progress within [0, 1]. */
  progress: number;
}

export function computeWordIlluminationProgress(
  word: LyricWord,
  effectiveTimeMs: number,
  speed = 1.0
): WordIlluminationState {
  if (effectiveTimeMs < word.startMs) {
    return { state: 'upcoming', progress: 0 };
  }
  if (effectiveTimeMs >= word.endMs) {
    return { state: 'completed', progress: 1 };
  }
  const span = Math.max(40, word.endMs - word.startMs);
  const raw = Math.max(0, Math.min(1, (effectiveTimeMs - word.startMs) / span));
  const clampedSpeed = Math.max(0.5, Math.min(1.6, speed));
  // Smooth gamma curve reaches 1.0 cleanly at word.endMs for all speeds without abrupt snapping
  const progress = clampedSpeed === 1.0 ? raw : Math.pow(raw, 1 / clampedSpeed);
  return {
    state: 'active',
    progress: Math.max(0, Math.min(1, progress)),
  };
}

function parseHexRgb(hex: string): { r: number; g: number; b: number } {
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
    return { r: 124, g: 156, b: 255 };
  }
  return {
    r: (parsed >> 16) & 255,
    g: (parsed >> 8) & 255,
    b: parsed & 255,
  };
}

function toHex({ r, g, b }: { r: number; g: number; b: number }): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return `#${[clamp(r), clamp(g), clamp(b)]
    .map((v) => v.toString(16).padStart(2, '0'))
    .join('')}`;
}

export function mixHexColors(hexA: string, hexB: string, ratio = 0.5): string {
  const t = Math.max(0, Math.min(1, ratio));
  const a = parseHexRgb(hexA);
  const b = parseHexRgb(hexB);
  return toHex({
    r: a.r + (b.r - a.r) * t,
    g: a.g + (b.g - a.g) * t,
    b: a.b + (b.b - a.b) * t,
  });
}

export function brightenHexColor(hex: string, mixWhite: number): string {
  return mixHexColors(hex, '#ffffff', mixWhite);
}

/**
 * Generates layered, crisp readability + luminous glow shadows scaled smoothly
 * by intensity and context without washing out lyric contours.
 */
export function buildMultiLayerGlow(
  hexColor: string,
  intensity: number,
  enabled: boolean,
  scale = 1.0
): string {
  if (!enabled || intensity <= 0.01) {
    return '0 1px 3px rgba(0, 0, 0, 0.58)';
  }

  const { r, g, b } = parseHexRgb(hexColor);
  const clamped = Math.max(0, Math.min(1, intensity)) * Math.max(0.25, scale);

  const tightBlur = Math.round(4 + clamped * 5);
  const wideBlur = Math.round(11 + clamped * 13);
  const coreAlpha = Math.min(0.95, 0.48 + clamped * 0.42).toFixed(2);
  const haloAlpha = Math.min(0.75, 0.28 + clamped * 0.34).toFixed(2);

  const layers = [
    '0 1px 3px rgba(0, 0, 0, 0.78)',
    `0 0 ${tightBlur}px rgba(${r}, ${g}, ${b}, ${coreAlpha})`,
    `0 0 ${wideBlur}px rgba(${r}, ${g}, ${b}, ${haloAlpha})`,
  ];

  if (clamped > 0.45) {
    const outerBlur = Math.round(20 + clamped * 10);
    const outerAlpha = Math.min(0.42, 0.16 + clamped * 0.2).toFixed(2);
    layers.push(`0 0 ${outerBlur}px rgba(${r}, ${g}, ${b}, ${outerAlpha})`);
  }

  return layers.join(', ');
}

export interface WordVisualOptions {
  accentColor: string;
  baseTextColor: string;
  glowEffect: boolean;
  illuminationGlow: number;
  illuminationSpeed: number;
  completedWordBrightness: number;
  upcomingWordDimming: number;
  progressiveIllumination: boolean;
  reducedMotion?: boolean;
}

export interface WordVisualState {
  mode: 'static' | 'upcoming' | 'active' | 'completed';
  progress: number;
  color: string;
  opacity: number;
  brightness: number;
  textShadow: string;
}

export function resolveWordVisualState(
  word: LyricWord,
  effectiveTimeMs: number,
  options: WordVisualOptions
): WordVisualState {
  if (!options.progressiveIllumination || options.reducedMotion) {
    return {
      mode: 'static',
      progress: 1,
      color: options.accentColor,
      opacity: 1,
      brightness: 1,
      textShadow: buildMultiLayerGlow(
        options.accentColor,
        options.illuminationGlow,
        options.glowEffect,
        1.0
      ),
    };
  }

  const { state, progress } = computeWordIlluminationProgress(
    word,
    effectiveTimeMs,
    options.illuminationSpeed
  );

  if (state === 'upcoming') {
    return {
      mode: 'upcoming',
      progress: 0,
      color: options.baseTextColor,
      opacity: options.upcomingWordDimming,
      brightness: 1,
      textShadow: '0 1px 2px rgba(0, 0, 0, 0.5)',
    };
  }

  if (state === 'completed') {
    const completedColor =
      options.completedWordBrightness > 1
        ? brightenHexColor(
            options.accentColor,
            Math.min(0.65, (options.completedWordBrightness - 1) * 1.1)
          )
        : options.completedWordBrightness < 1
          ? mixHexColors(
              options.accentColor,
              '#1d2230',
              Math.min(0.6, (1 - options.completedWordBrightness) * 1.4)
            )
          : options.accentColor;

    return {
      mode: 'completed',
      progress: 1,
      color: completedColor,
      opacity: 1,
      brightness: options.completedWordBrightness,
      textShadow: buildMultiLayerGlow(
        completedColor,
        options.illuminationGlow,
        options.glowEffect,
        0.65
      ),
    };
  }

  const activeHighlight = brightenHexColor(options.accentColor, 0.45);
  return {
    mode: 'active',
    progress,
    color: activeHighlight,
    opacity: 1,
    brightness: Math.max(1.06, options.completedWordBrightness),
    textShadow: buildMultiLayerGlow(
      activeHighlight,
      options.illuminationGlow,
      options.glowEffect,
      1.15
    ),
  };
}

export interface VocalPresentationOptions {
  showDualVocal: boolean;
  effectiveAccent: string;
  vocalAColor: string;
  vocalBColor: string;
  vocalALabel: string;
  vocalBLabel: string;
  defaultAlignment: LyricsAlignment;
}

export interface VocalLinePresentation {
  accentColor: string;
  secondaryAccentColor: string | null;
  label: string | null;
  alignment: LyricsAlignment;
  roleClass: string;
  isDualBoth: boolean;
}

export function resolveVocalLinePresentation(
  vocalist: VocalistRole | undefined,
  options: VocalPresentationOptions
): VocalLinePresentation {
  if (!options.showDualVocal || !vocalist) {
    return {
      accentColor: options.effectiveAccent,
      secondaryAccentColor: null,
      label: null,
      alignment: options.defaultAlignment,
      roleClass: '',
      isDualBoth: false,
    };
  }

  const labelA = options.vocalALabel.trim() || 'Vocal A';
  const labelB = options.vocalBLabel.trim() || 'Vocal B';

  if (vocalist === 'A') {
    return {
      accentColor: options.vocalAColor,
      secondaryAccentColor: null,
      label: labelA,
      alignment: 'left',
      roleClass: 'duet-vocal-A',
      isDualBoth: false,
    };
  }

  if (vocalist === 'B') {
    return {
      accentColor: options.vocalBColor,
      secondaryAccentColor: null,
      label: labelB,
      alignment: 'right',
      roleClass: 'duet-vocal-B',
      isDualBoth: false,
    };
  }

  return {
    accentColor: mixHexColors(options.vocalAColor, options.vocalBColor, 0.5),
    secondaryAccentColor: options.vocalBColor,
    label: `${labelA} & ${labelB}`,
    alignment: 'center',
    roleClass: 'duet-vocal-both',
    isDualBoth: true,
  };
}
