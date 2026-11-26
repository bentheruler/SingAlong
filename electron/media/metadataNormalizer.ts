import { NormalizedMediaTrack, RawMediaSession } from './types';

const SOURCE_APP_RULES: Array<{ test: RegExp; name: string }> = [
  { test: /^spotify/i, name: 'Spotify' },
  { test: /^appleinc\.applemusic/i, name: 'Apple Music' },
  { test: /^microsoft\.zunemusic|^microsoft\.media\.player/i, name: 'Media Player' },
  { test: /^chrome\._crx_cinhimbnkkaeohfgghhklpknlkffjgod/i, name: 'YouTube Music' },
  { test: /^chrome\._crx_pjibgcllelbfgfagdaldikeohf/i, name: 'Spotify Web' },
  { test: /^chrome\._crx_/i, name: 'Chrome App' },
  { test: /^chrome|^google\.chrome/i, name: 'Google Chrome' },
  { test: /^msedge\._crx_/i, name: 'Edge App' },
  { test: /^msedge|^microsoft\.microsoftedge/i, name: 'Microsoft Edge' },
  { test: /^firefox|^308046b0af4a39cb/i, name: 'Firefox' },
  { test: /^brave/i, name: 'Brave' },
  { test: /^opera/i, name: 'Opera' },
  { test: /^vlc/i, name: 'VLC Media Player' },
  { test: /^foobar2000/i, name: 'foobar2000' },
  { test: /^musicbee/i, name: 'MusicBee' },
  { test: /^tidal/i, name: 'TIDAL' },
  { test: /^amazonmusic/i, name: 'Amazon Music' },
  { test: /^deezer/i, name: 'Deezer' },
  { test: /^itunes/i, name: 'iTunes' },
  { test: /floating-lyrics|electron/i, name: 'Floating Lyrics' },
];

const TRAILING_PLAYER_SUFFIXES = [
  /\s+-\s+youtube music$/i,
  /\s+-\s+youtube$/i,
  /\s+\|\s+spotify$/i,
  /\s+-\s+soundcloud$/i,
];

function cleanText(input: string | undefined | null): string {
  if (!input) return '';
  return input.replace(/\s+/g, ' ').trim();
}

export function resolveFriendlySourceName(sourceAppId: string): string {
  const raw = cleanText(sourceAppId);
  if (!raw) return 'Unknown Player';

  for (const rule of SOURCE_APP_RULES) {
    if (rule.test.test(raw)) {
      return rule.name;
    }
  }

  // Extract readable basename from AUMID or executable name
  let candidate = raw;
  const bangIdx = candidate.indexOf('!');
  if (bangIdx > 0) {
    candidate = candidate.slice(0, bangIdx);
  }
  const underscoreIdx = candidate.indexOf('_');
  if (underscoreIdx > 0 && !candidate.includes('._crx_')) {
    candidate = candidate.slice(0, underscoreIdx);
  }
  candidate = candidate.replace(/\.exe$/i, '');

  const dotParts = candidate.split('.');
  const tail = dotParts[dotParts.length - 1] || candidate;
  if (!tail) return 'Media Player';

  return tail.charAt(0).toUpperCase() + tail.slice(1);
}

export function stripCommonTitleSuffixes(title: string): string {
  let cleaned = cleanText(title);
  for (const pattern of TRAILING_PLAYER_SUFFIXES) {
    cleaned = cleaned.replace(pattern, '').trim();
  }
  return cleaned;
}

export function normalizeSessionMetadata(raw: RawMediaSession): NormalizedMediaTrack {
  let title = stripCommonTitleSuffixes(raw.title);
  let artist = cleanText(raw.artist);
  const album = cleanText(raw.albumTitle);
  const albumArtist = cleanText(raw.albumArtist);
  const subtitle = cleanText(raw.subtitle);

  if (!artist && albumArtist) {
    artist = albumArtist;
  }

  // Handle browsers / web players that pack "Artist - Song Title" into Title with empty Artist
  if (!artist && title) {
    const dashMatch = title.match(/^(.{1,60}?)\s+[–—-]\s+(.{1,100})$/);
    if (dashMatch) {
      artist = cleanText(dashMatch[1]);
      title = cleanText(dashMatch[2]);
    } else if (subtitle && !/^youtube/i.test(subtitle)) {
      artist = subtitle;
    }
  }

  // Some web players append " - Topic" to YouTube auto-generated artist channels
  artist = artist.replace(/\s+-\s+topic$/i, '').trim();

  const sourceAppName = resolveFriendlySourceName(raw.sourceAppId);
  const hasMetadata = Boolean(title || artist);
  const trackKey = hasMetadata
    ? `${title.toLowerCase()}::${artist.toLowerCase()}::${album.toLowerCase()}`
    : '';

  return {
    title,
    artist,
    album,
    sourceAppId: raw.sourceAppId,
    sourceAppName,
    trackKey,
    hasMetadata,
    artworkId: raw.artworkId ?? null,
    artworkDataUrl: raw.artworkDataUrl ?? null,
  };
}
