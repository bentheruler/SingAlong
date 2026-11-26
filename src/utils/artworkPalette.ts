import { ArtworkPalette } from '../types/lyrics';

export const DEFAULT_ARTWORK_PALETTE: ArtworkPalette = {
  artworkId: 'default',
  primaryAccent: '#7c9cff',
  secondaryAccent: '#a996fa',
  glowColor: 'rgba(124, 156, 255, 0.42)',
  ambientGradient:
    'radial-gradient(circle at 18% 20%, rgba(124, 156, 255, 0.34), transparent 58%), radial-gradient(circle at 82% 80%, rgba(169, 150, 250, 0.26), transparent 60%), linear-gradient(145deg, #161a27 0%, #0e1118 100%)',
  glassTint: 'rgba(28, 34, 52, 0.56)',
  isDarkArtwork: true,
};

interface RgbColor {
  r: number;
  g: number;
  b: number;
}

const PALETTE_CACHE_STORAGE_KEY = 'fl_artwork_palettes_v1';
const MAX_PALETTE_CACHE_ENTRIES = 60;
const memoryPaletteCache = new Map<string, ArtworkPalette>();
let cacheHydrated = false;

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

export function rgbToHex({ r, g, b }: RgbColor): string {
  return `#${[clampByte(r), clampByte(g), clampByte(b)]
    .map((v) => v.toString(16).padStart(2, '0'))
    .join('')}`;
}

export function hexToRgb(hex: string): RgbColor {
  const cleaned = hex.replace('#', '').trim();
  const full = cleaned.length === 3
    ? cleaned.split('').map((c) => c + c).join('')
    : cleaned;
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

function srgbChannelToLinear(c: number): number {
  const s = c / 255;
  return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

export function relativeLuminance(rgb: RgbColor): number {
  return (
    0.2126 * srgbChannelToLinear(rgb.r) +
    0.7152 * srgbChannelToLinear(rgb.g) +
    0.0722 * srgbChannelToLinear(rgb.b)
  );
}

export function getContrastRatio(a: RgbColor, b: RgbColor): number {
  const lumA = relativeLuminance(a);
  const lumB = relativeLuminance(b);
  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);
  return (lighter + 0.05) / (darker + 0.05);
}

function mixRgb(a: RgbColor, b: RgbColor, t: number): RgbColor {
  return {
    r: clampByte(a.r + (b.r - a.r) * t),
    g: clampByte(a.g + (b.g - a.g) * t),
    b: clampByte(a.b + (b.b - a.b) * t),
  };
}

function getSaturation(rgb: RgbColor): number {
  const max = Math.max(rgb.r, rgb.g, rgb.b) / 255;
  const min = Math.min(rgb.r, rgb.g, rgb.b) / 255;
  if (max === min) return 0;
  const l = (max + min) / 2;
  const d = max - min;
  return l > 0.5 ? d / (2 - max - min) : d / (max + min);
}

function rgbToHsl(rgb: RgbColor): { h: number; s: number; l: number } {
  const r = rgb.r / 255;
  const g = rgb.g / 255;
  const b = rgb.b / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) {
    return { h: 0, s: 0, l };
  }
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === r) {
    h = (g - b) / d + (g < b ? 6 : 0);
  } else if (max === g) {
    h = (b - r) / d + 2;
  } else {
    h = (r - g) / d + 4;
  }
  h /= 6;
  return { h, s, l };
}

function hslToRgb(h: number, s: number, l: number): RgbColor {
  if (s === 0) {
    const v = clampByte(l * 255);
    return { r: v, g: v, b: v };
  }
  const hue2rgb = (p: number, q: number, t: number): number => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return {
    r: clampByte(hue2rgb(p, q, h + 1 / 3) * 255),
    g: clampByte(hue2rgb(p, q, h) * 255),
    b: clampByte(hue2rgb(p, q, h - 1 / 3) * 255),
  };
}

/**
 * Ensures an accent color maintains WCAG AA readability (>= minRatio) against a dark or light surface
 * while preserving HSL chroma/hue instead of washing out to gray.
 */
export function ensureReadableAccent(
  color: RgbColor,
  surface: RgbColor,
  minRatio = 4.5
): RgbColor {
  if (getContrastRatio(color, surface) >= minRatio) {
    return color;
  }

  const surfaceIsDark = relativeLuminance(surface) < 0.45;
  const { h, s, l } = rgbToHsl(color);
  // Keep strong saturation on chromatic artwork hues instead of muddying toward gray
  const preservedSat = s > 0.08 ? Math.max(s, 0.52) : s;

  for (let step = 1; step <= 20; step += 1) {
    const nextL = surfaceIsDark
      ? l + (0.86 - l) * (step / 20)
      : l - (l - 0.22) * (step / 20);
    const candidate = hslToRgb(h, preservedSat, Math.max(0.18, Math.min(0.88, nextL)));
    if (getContrastRatio(candidate, surface) >= minRatio) {
      return candidate;
    }
  }

  const target: RgbColor = surfaceIsDark ? { r: 232, g: 238, b: 255 } : { r: 24, g: 28, b: 40 };
  let fallback = { ...color };
  for (let step = 1; step <= 16; step += 1) {
    fallback = mixRgb(color, target, step / 16);
    if (getContrastRatio(fallback, surface) >= minRatio) {
      return fallback;
    }
  }
  return fallback;
}

export function getLightSurfaceSafeAccent(hexColor: string): string {
  const rgb = hexToRgb(hexColor);
  const lightBg: RgbColor = { r: 244, g: 246, b: 251 };
  return rgbToHex(ensureReadableAccent(rgb, lightBg, 4.5));
}

/**
 * Pure pixel quantizer for artwork color extraction.
 * Expects RGBA bytes (`length % 4 === 0`). Works identically in Node tests and Browser canvas.
 */
export function extractPaletteFromPixels(
  artworkId: string,
  rgbaData: Uint8ClampedArray | number[]
): ArtworkPalette {
  const buckets = new Map<
    string,
    { rSum: number; gSum: number; bSum: number; count: number; satSum: number }
  >();

  let totalLum = 0;
  let totalPixels = 0;

  for (let i = 0; i + 3 < rgbaData.length; i += 4) {
    const a = rgbaData[i + 3];
    if (a < 40) continue;

    const r = rgbaData[i];
    const g = rgbaData[i + 1];
    const b = rgbaData[i + 2];
    const rgb = { r, g, b };

    totalLum += relativeLuminance(rgb);
    totalPixels += 1;

    // 5-bit quantization keeps subtle gradients grouped cleanly
    const key = `${r >> 5}:${g >> 5}:${b >> 5}`;
    const sat = getSaturation(rgb);
    const existing = buckets.get(key);
    if (existing) {
      existing.rSum += r;
      existing.gSum += g;
      existing.bSum += b;
      existing.count += 1;
      existing.satSum += sat;
    } else {
      buckets.set(key, { rSum: r, gSum: g, bSum: b, count: 1, satSum: sat });
    }
  }

  if (totalPixels === 0 || buckets.size === 0) {
    return { ...DEFAULT_ARTWORK_PALETTE, artworkId };
  }

  const swatches = Array.from(buckets.values()).map((bucket) => {
    const avg: RgbColor = {
      r: clampByte(bucket.rSum / bucket.count),
      g: clampByte(bucket.gSum / bucket.count),
      b: clampByte(bucket.bSum / bucket.count),
    };
    const avgSat = bucket.satSum / bucket.count;
    const lum = relativeLuminance(avg);
    // Use sub-linear pixel count and strong saturation priority so vivid hues outscore large dark backgrounds
    const midtoneBonus = 1 - Math.abs(lum - 0.48) * 0.65;
    const score =
      Math.pow(bucket.count, 0.55) *
      (0.18 + Math.pow(avgSat, 1.3) * 5.0) *
      Math.max(0.25, midtoneBonus);
    return { avg, avgSat, lum, count: bucket.count, score };
  });

  swatches.sort((a, b) => b.score - a.score);

  const darkBackdrop: RgbColor = { r: 16, g: 19, b: 27 };
  const primaryRaw = swatches[0].avg;
  const primaryReadable = ensureReadableAccent(primaryRaw, darkBackdrop, 4.6);

  // Pick a distinct secondary accent (prefer chromatic distance from primary)
  let secondaryRaw = swatches.length > 1 ? swatches[1].avg : mixRgb(primaryRaw, { r: 220, g: 226, b: 255 }, 0.35);
  let bestDist = -1;
  for (let i = 1; i < Math.min(swatches.length, 8); i += 1) {
    const cand = swatches[i].avg;
    const dist =
      Math.abs(cand.r - primaryRaw.r) +
      Math.abs(cand.g - primaryRaw.g) +
      Math.abs(cand.b - primaryRaw.b);
    if (dist > 85 && dist > bestDist) {
      bestDist = dist;
      secondaryRaw = cand;
    }
  }
  const secondaryReadable = ensureReadableAccent(secondaryRaw, darkBackdrop, 4.5);

  // Ambient backdrop uses deeper darkened tones for legible overlay scrims
  const baseDark1 = mixRgb(primaryRaw, { r: 12, g: 14, b: 20 }, 0.78);
  const baseDark2 = mixRgb(secondaryRaw, { r: 9, g: 11, b: 16 }, 0.84);
  const tintRgb = mixRgb(primaryRaw, { r: 20, g: 23, b: 32 }, 0.65);

  const primaryHex = rgbToHex(primaryReadable);
  const secondaryHex = rgbToHex(secondaryReadable);
  const glowColor = `rgba(${primaryReadable.r}, ${primaryReadable.g}, ${primaryReadable.b}, 0.44)`;
  const glassTint = `rgba(${tintRgb.r}, ${tintRgb.g}, ${tintRgb.b}, 0.58)`;
  const ambientGradient = [
    `radial-gradient(circle at 18% 22%, rgba(${primaryRaw.r}, ${primaryRaw.g}, ${primaryRaw.b}, 0.36), transparent 58%)`,
    `radial-gradient(circle at 84% 78%, rgba(${secondaryRaw.r}, ${secondaryRaw.g}, ${secondaryRaw.b}, 0.30), transparent 62%)`,
    `linear-gradient(145deg, ${rgbToHex(baseDark1)} 0%, ${rgbToHex(baseDark2)} 100%)`,
  ].join(', ');

  return {
    artworkId,
    primaryAccent: primaryHex,
    secondaryAccent: secondaryHex,
    glowColor,
    ambientGradient,
    glassTint,
    isDarkArtwork: totalLum / totalPixels < 0.42,
  };
}

function hydratePaletteCache(): void {
  if (cacheHydrated || typeof localStorage === 'undefined') return;
  cacheHydrated = true;
  try {
    const raw = localStorage.getItem(PALETTE_CACHE_STORAGE_KEY);
    if (!raw) return;
    const entries = JSON.parse(raw) as ArtworkPalette[];
    if (Array.isArray(entries)) {
      for (const entry of entries) {
        if (entry && entry.artworkId && entry.primaryAccent) {
          memoryPaletteCache.set(entry.artworkId, entry);
        }
      }
    }
  } catch {
    // Ignore malformed palette cache
  }
}

function persistPaletteCache(): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const recent = Array.from(memoryPaletteCache.values()).slice(-MAX_PALETTE_CACHE_ENTRIES);
    localStorage.setItem(PALETTE_CACHE_STORAGE_KEY, JSON.stringify(recent));
  } catch {
    // Ignore quota errors
  }
}

function rememberPalette(palette: ArtworkPalette): void {
  hydratePaletteCache();
  if (memoryPaletteCache.has(palette.artworkId)) {
    memoryPaletteCache.delete(palette.artworkId);
  }
  memoryPaletteCache.set(palette.artworkId, palette);
  if (memoryPaletteCache.size > MAX_PALETTE_CACHE_ENTRIES) {
    const oldest = memoryPaletteCache.keys().next().value;
    if (oldest !== undefined) {
      memoryPaletteCache.delete(oldest);
    }
  }
  persistPaletteCache();
}

export function getCachedPalette(artworkId: string): ArtworkPalette | null {
  hydratePaletteCache();
  return memoryPaletteCache.get(artworkId) ?? null;
}

/**
 * Downsamples artwork onto an offscreen 24x24 canvas once per track/artworkId
 * and returns a WCAG-guarded color palette.
 */
export async function extractPaletteFromDataUrl(
  artworkId: string,
  dataUrl: string | null | undefined
): Promise<ArtworkPalette> {
  if (!artworkId || !dataUrl) {
    return DEFAULT_ARTWORK_PALETTE;
  }

  const cached = getCachedPalette(artworkId);
  if (cached) {
    return cached;
  }

  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    return { ...DEFAULT_ARTWORK_PALETTE, artworkId };
  }

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Image load failed'));
      el.src = dataUrl;
    });

    const size = 24;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
      return { ...DEFAULT_ARTWORK_PALETTE, artworkId };
    }

    ctx.drawImage(img, 0, 0, size, size);
    const { data } = ctx.getImageData(0, 0, size, size);
    const palette = extractPaletteFromPixels(artworkId, data);
    rememberPalette(palette);
    return palette;
  } catch {
    return { ...DEFAULT_ARTWORK_PALETTE, artworkId };
  }
}
