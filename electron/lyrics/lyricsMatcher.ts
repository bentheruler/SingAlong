import { LyricsCandidate, LyricsQuery, LyricsSearchQuery } from './types';

const VERSION_QUALIFIERS = [
  'remix',
  'live',
  'acoustic',
  'instrumental',
  'demo',
  'radio edit',
  'extended',
  'sped up',
  'slowed',
  'reverb',
  'cover',
  'karaoke',
  'unplugged',
  'orchestral',
  'vip',
  'club mix',
  'dub',
];

const NOISE_TAGS_REGEX = /\s*[\(\[](?:explicit|clean|remaster(?:ed)?(?:\s*\d{4})?|official\s+(?:video|audio|lyric\s+video|music\s+video)|lyrics?|hd|4k)[\)\]]/gi;
const FEATURED_BRACKET_REGEX = /\s*[\(\[]\s*(?:feat\.?|ft\.?|featuring)\s+[^\)\]]+[\)\]]/gi;
const FEATURED_INLINE_REGEX = /\s+(?:feat\.?|ft\.?|featuring)\s+.+$/i;

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[’'`]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripNoisePreserveVersion(title: string): string {
  return title
    .replace(NOISE_TAGS_REGEX, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function stripFeaturedFromTitle(title: string): string {
  return stripNoisePreserveVersion(title)
    .replace(FEATURED_BRACKET_REGEX, ' ')
    .replace(FEATURED_INLINE_REGEX, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function splitArtists(artist: string): string[] {
  return artist
    .split(/,|&|\bfeat\.?\b|\bft\.?\b|\bfeaturing\b|\band\b|\bx\b/i)
    .map((part) => normalizeText(part))
    .filter((part) => part.length > 0);
}

function extractQualifiers(text: string): Set<string> {
  const normalized = normalizeText(text);
  const found = new Set<string>();
  for (const q of VERSION_QUALIFIERS) {
    const regex = new RegExp(`\\b${q.replace(/\s+/g, '\\s+')}\\b`, 'i');
    if (regex.test(normalized)) {
      found.add(q);
    }
  }
  return found;
}

function tokenOverlapRatio(a: string, b: string): number {
  const tokensA = new Set(a.split(' ').filter(Boolean));
  const tokensB = new Set(b.split(' ').filter(Boolean));
  if (tokensA.size === 0 || tokensB.size === 0) return 0;

  let overlap = 0;
  for (const t of tokensA) {
    if (tokensB.has(t)) overlap += 1;
  }
  return (2 * overlap) / (tokensA.size + tokensB.size);
}

export function scoreLyricsCandidate(
  candidate: LyricsCandidate,
  query: LyricsQuery
): number {
  let score = 0;

  const qTitleFull = normalizeText(stripNoisePreserveVersion(query.title));
  const qTitleBase = normalizeText(stripFeaturedFromTitle(query.title));
  const cTitleFull = normalizeText(stripNoisePreserveVersion(candidate.trackName));
  const cTitleBase = normalizeText(stripFeaturedFromTitle(candidate.trackName));

  // 1. Title matching (up to +55)
  if (!cTitleFull || !qTitleFull) {
    score -= 40;
  } else if (cTitleFull === qTitleFull) {
    score += 55;
  } else if (cTitleBase && qTitleBase && cTitleBase === qTitleBase) {
    score += 48;
  } else {
    const overlap = Math.max(
      tokenOverlapRatio(qTitleFull, cTitleFull),
      tokenOverlapRatio(qTitleBase, cTitleBase)
    );
    if (overlap >= 0.75) {
      score += Math.round(overlap * 42);
    } else if (overlap >= 0.5) {
      score += Math.round(overlap * 28);
    } else {
      score -= 35;
    }
  }

  // 2. Version / Remix / Live / Acoustic preservation
  const qQualifiers = extractQualifiers(query.title);
  const cQualifiers = extractQualifiers(candidate.trackName);

  for (const q of qQualifiers) {
    if (cQualifiers.has(q)) {
      score += 18;
    } else {
      score -= 22;
    }
  }
  for (const c of cQualifiers) {
    if (!qQualifiers.has(c)) {
      // Penalize unexpected remix / live / karaoke / cover versions on studio tracks
      score -= c === 'karaoke' || c === 'cover' ? 40 : 25;
    }
  }

  // 3. Artist matching (up to +35)
  const qArtistNorm = normalizeText(query.artist);
  const cArtistNorm = normalizeText(candidate.artistName);
  if (qArtistNorm && cArtistNorm) {
    if (qArtistNorm === cArtistNorm) {
      score += 35;
    } else {
      const qParts = splitArtists(query.artist);
      const cParts = splitArtists(candidate.artistName);
      const primaryMatch =
        qParts.length > 0 &&
        cParts.length > 0 &&
        (qParts[0] === cParts[0] ||
          cParts.includes(qParts[0]) ||
          qParts.includes(cParts[0]));

      const allPartOverlap = tokenOverlapRatio(qParts.join(' '), cParts.join(' '));
      if (primaryMatch && allPartOverlap >= 0.5) {
        score += 30;
      } else if (primaryMatch) {
        score += 24;
      } else if (allPartOverlap >= 0.5) {
        score += 18;
      } else {
        score -= 30;
      }
    }
  } else if (qArtistNorm && !cArtistNorm) {
    score -= 10;
  }

  // 4. Duration matching (neutral if missing)
  if (
    query.durationSec !== undefined &&
    query.durationSec > 0 &&
    candidate.durationSec !== null &&
    candidate.durationSec > 0
  ) {
    const diff = Math.abs(query.durationSec - candidate.durationSec);
    if (diff <= 2) score += 20;
    else if (diff <= 5) score += 14;
    else if (diff <= 12) score += 6;
    else if (diff > 30) score -= 22;
  }

  // 5. Album matching (neutral if missing)
  const qAlbum = query.album ? normalizeText(stripNoisePreserveVersion(query.album)) : '';
  const cAlbum = candidate.albumName ? normalizeText(stripNoisePreserveVersion(candidate.albumName)) : '';
  if (qAlbum && cAlbum) {
    if (qAlbum === cAlbum) {
      score += 12;
    } else if (cAlbum.includes(qAlbum) || qAlbum.includes(cAlbum)) {
      score += 7;
    }
  }

  // 6. Lyrics usability preference (synced strongly preferred over plain, plain over empty)
  if (candidate.isSynced) {
    score += 26;
  } else if (candidate.plainLyrics) {
    score += 6;
  } else if (candidate.instrumental) {
    score += 4;
  } else {
    score -= 50;
  }

  return score;
}

export const MIN_CONFIDENCE_SCORE = 52;

export function rankLyricsCandidates(
  candidates: LyricsCandidate[],
  query: LyricsQuery
): Array<LyricsCandidate & { score: number }> {
  const uniqueById = new Map<string, LyricsCandidate>();
  for (const c of candidates) {
    if (!uniqueById.has(c.id)) {
      uniqueById.set(c.id, c);
    }
  }

  return Array.from(uniqueById.values())
    .map((candidate) => ({
      ...candidate,
      score: scoreLyricsCandidate(candidate, query),
    }))
    .sort((a, b) => b.score - a.score);
}

export function pickBestLyricsCandidate(
  candidates: LyricsCandidate[],
  query: LyricsQuery
): (LyricsCandidate & { score: number }) | null {
  const ranked = rankLyricsCandidates(candidates, query);
  if (ranked.length === 0) return null;
  const best = ranked[0];
  return best.score >= MIN_CONFIDENCE_SCORE ? best : null;
}

/**
 * Generates clean fallback search queries when exact/initial lookup returns nothing,
 * while preserving meaningful qualifiers like Remix / Live / Acoustic.
 */
export function buildFallbackSearchQueries(query: LyricsQuery): LyricsSearchQuery[] {
  const queries: LyricsSearchQuery[] = [];
  const cleanedTitle = stripNoisePreserveVersion(query.title);
  const noFeatTitle = stripFeaturedFromTitle(query.title);
  const primaryArtist = query.artist ? query.artist.split(/,|&|\bfeat\.?\b|\bft\.?\b/i)[0].trim() : '';

  if (cleanedTitle) {
    queries.push({
      title: cleanedTitle,
      artist: primaryArtist || query.artist,
    });
  }

  if (noFeatTitle && noFeatTitle.toLowerCase() !== cleanedTitle.toLowerCase()) {
    queries.push({
      title: noFeatTitle,
      artist: primaryArtist || query.artist,
    });
  }

  if (noFeatTitle || cleanedTitle) {
    const keywordQuery = [noFeatTitle || cleanedTitle, primaryArtist].filter(Boolean).join(' ');
    if (keywordQuery) {
      queries.push({
        title: noFeatTitle || cleanedTitle,
        q: keywordQuery,
      });
    }
  }

  return queries;
}
