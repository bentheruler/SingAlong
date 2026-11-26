import { LyricLine, LyricWord, VocalistRole } from '../types/lyrics';

const LINE_TIMESTAMP_REGEX = /^\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/;
const OFFSET_REGEX = /^\[offset:\s*(-?\d+)\s*\]$/i;
const METADATA_TAG_REGEX = /^\[(ar|ti|al|au|by|length|re|ve):.*\]$/i;
const VOCALIST_TAG_REGEX = /^\{(?:v|vocal)\s*:\s*(A|B|both)\}\s*/i;
const INLINE_WORD_TAG_REGEX = /<(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?>/g;

function parseTimestampMs(minutesStr: string, secondsStr: string, fractionStr?: string): number {
  const minutes = parseInt(minutesStr, 10);
  const seconds = parseInt(secondsStr, 10);
  let millis = 0;

  if (fractionStr) {
    if (fractionStr.length === 1) {
      millis = parseInt(fractionStr, 10) * 100;
    } else if (fractionStr.length === 2) {
      millis = parseInt(fractionStr, 10) * 10;
    } else {
      millis = parseInt(fractionStr.slice(0, 3), 10);
    }
  }

  return (minutes * 60 + seconds) * 1000 + millis;
}

function parseEnhancedWords(
  rawContent: string,
  lineStartMs: number
): { cleanText: string; words?: LyricWord[]; hasRealWordTiming: boolean } {
  INLINE_WORD_TAG_REGEX.lastIndex = 0;
  const matches: Array<{ index: number; length: number; timeMs: number }> = [];
  let match: RegExpExecArray | null;
  while ((match = INLINE_WORD_TAG_REGEX.exec(rawContent)) !== null) {
    matches.push({
      index: match.index,
      length: match[0].length,
      timeMs: parseTimestampMs(match[1], match[2], match[3]),
    });
  }

  if (matches.length === 0) {
    return { cleanText: rawContent.trim(), hasRealWordTiming: false };
  }

  const words: LyricWord[] = [];
  let cleanText = '';

  // Text before the first <mm:ss.xx> tag belongs to the line start
  if (matches[0].index > 0) {
    const prefix = rawContent.slice(0, matches[0].index);
    if (prefix.length > 0) {
      const endMs = Math.max(lineStartMs + 80, matches[0].timeMs);
      words.push({
        text: prefix,
        startMs: lineStartMs,
        endMs,
        isEstimated: false,
      });
      cleanText += prefix;
    }
  }

  for (let i = 0; i < matches.length; i += 1) {
    const current = matches[i];
    const next = matches[i + 1];
    const segStart = current.index + current.length;
    const segEnd = next ? next.index : rawContent.length;
    const segText = rawContent.slice(segStart, segEnd);

    if (segText.length === 0) {
      // Trailing closing timestamp tag (e.g. `<00:15.20>` at end of line)
      if (words.length > 0 && current.timeMs > words[words.length - 1].startMs) {
        words[words.length - 1].endMs = current.timeMs;
      }
      continue;
    }

    const startMs = Math.max(lineStartMs, current.timeMs);
    const defaultEndMs = startMs + Math.max(320, segText.trim().length * 130);
    const endMs = next && next.timeMs > startMs ? next.timeMs : defaultEndMs;

    words.push({
      text: segText,
      startMs,
      endMs,
      isEstimated: false,
    });
    cleanText += segText;
  }

  return {
    cleanText: cleanText.trim(),
    words: words.length > 0 ? words : undefined,
    hasRealWordTiming: words.length > 0,
  };
}

export function hasSyncedTimestamps(lrcContent: string): boolean {
  const lines = lrcContent.split(/\r?\n/);
  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (LINE_TIMESTAMP_REGEX.test(trimmed)) {
      return true;
    }
  }
  return false;
}

export function hasExplicitDualVocals(lines: LyricLine[]): boolean {
  for (const line of lines) {
    if (line.vocalist === 'A' || line.vocalist === 'B' || line.vocalist === 'both') {
      return true;
    }
  }
  return false;
}

export function parseLrc(lrcContent: string): LyricLine[] {
  const lines = lrcContent.split(/\r?\n/);
  const parsed: LyricLine[] = [];
  let offsetMs = 0;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i].trim();
    if (!line) continue;

    const offsetMatch = line.match(OFFSET_REGEX);
    if (offsetMatch) {
      offsetMs = parseInt(offsetMatch[1], 10) || 0;
      continue;
    }

    if (METADATA_TAG_REGEX.test(line)) {
      continue;
    }

    let rest = line;
    const timestamps: number[] = [];

    while (true) {
      const match = rest.match(LINE_TIMESTAMP_REGEX);
      if (!match) break;

      const rawMs = parseTimestampMs(match[1], match[2], match[3]);
      timestamps.push(Math.max(0, rawMs + offsetMs));
      rest = rest.slice(match[0].length);
    }

    let content = rest.trimStart();
    let vocalist: VocalistRole | undefined;
    const vocalMatch = content.match(VOCALIST_TAG_REGEX);
    if (vocalMatch) {
      const normalizedRole = vocalMatch[1].toLowerCase();
      vocalist =
        normalizedRole === 'both'
          ? 'both'
          : (normalizedRole.toUpperCase() as 'A' | 'B');
      content = content.slice(vocalMatch[0].length);
    }

    if (timestamps.length === 0) {
      continue;
    }

    for (let t = 0; t < timestamps.length; t += 1) {
      const lineTimeMs = timestamps[t];
      const enhanced = parseEnhancedWords(content, lineTimeMs);
      const item: LyricLine = {
        id: `line-${lineTimeMs}-${parsed.length}`,
        timeMs: lineTimeMs,
        text: enhanced.cleanText || '♪',
      };
      if (vocalist) {
        item.vocalist = vocalist;
      }
      if (enhanced.hasRealWordTiming && enhanced.words) {
        item.hasRealWordTiming = true;
        item.words = enhanced.words;
      }
      parsed.push(item);
    }
  }

  return parsed.sort((a, b) => a.timeMs - b.timeMs);
}

export function applyLineVocalist(
  lines: LyricLine[],
  lineIndex: number,
  role: VocalistRole | undefined
): LyricLine[] {
  if (lineIndex < 0 || lineIndex >= lines.length) return lines;
  return lines.map((line, idx) => {
    if (idx !== lineIndex) return line;
    if (role === undefined) {
      const { vocalist: _removed, ...rest } = line;
      return rest;
    }
    return { ...line, vocalist: role };
  });
}

export function clearAllLineVocalists(lines: LyricLine[]): LyricLine[] {
  return lines.map((line) => {
    const { vocalist: _removed, ...rest } = line;
    return rest;
  });
}

export function serializeLrc(lines: LyricLine[]): string {
  return [...lines]
    .sort((a, b) => a.timeMs - b.timeMs)
    .map((line) => {
      const tag = `[${formatTime(line.timeMs)}]`;
      const vocalPrefix = line.vocalist ? `{v:${line.vocalist}} ` : '';
      if (line.hasRealWordTiming && line.words && line.words.length > 0) {
        const enhanced = line.words
          .map((w) => `<${formatTime(w.startMs)}>${w.text}`)
          .join('');
        return `${tag} ${vocalPrefix}${enhanced}`;
      }
      return `${tag} ${vocalPrefix}${line.text}`;
    })
    .join('\n');
}

export function parsePlainLyrics(plainContent: string): string[] {
  return plainContent
    .split(/\r?\n/)
    .map((line) =>
      line
        .replace(/\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g, '')
        .replace(/^\s*\{(?:v|vocal):(A|B|both)\}\s*/i, '')
        .trim()
    )
    .filter((line) => line.length > 0);
}

export function formatTime(ms: number): string {
  const clamped = Math.max(0, Math.floor(ms));
  const minutes = Math.floor(clamped / 60000);
  const seconds = Math.floor((clamped % 60000) / 1000);
  const centiseconds = Math.floor((clamped % 1000) / 10);

  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${String(centiseconds).padStart(2, '0')}`;
}
