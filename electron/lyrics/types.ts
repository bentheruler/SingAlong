export interface LyricsQuery {
  trackKey: string;
  title: string;
  artist: string;
  album?: string;
  durationSec?: number;
}

export interface LyricsSearchQuery {
  title: string;
  artist?: string;
  album?: string;
  q?: string;
}

export interface LyricsCandidate {
  id: string;
  provider: string;
  trackName: string;
  artistName: string;
  albumName: string;
  durationSec: number | null;
  instrumental: boolean;
  syncedLyrics: string | null;
  plainLyrics: string | null;
  isSynced: boolean;
}

export type LyricsProviderErrorCode =
  | 'network'
  | 'timeout'
  | 'rate_limited'
  | 'provider_unavailable'
  | 'malformed_response'
  | 'aborted'
  | 'unknown';

export class LyricsProviderError extends Error {
  public readonly code: LyricsProviderErrorCode;
  public readonly statusCode?: number;

  constructor(code: LyricsProviderErrorCode, message: string, statusCode?: number) {
    super(message);
    this.name = 'LyricsProviderError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

export interface ILyricsProvider {
  readonly name: string;
  getExact(query: LyricsQuery, signal?: AbortSignal): Promise<LyricsCandidate | null>;
  search(query: LyricsSearchQuery, signal?: AbortSignal): Promise<LyricsCandidate[]>;
}

export type LyricsResolutionStatus =
  | 'idle'
  | 'loading'
  | 'synced'
  | 'plain'
  | 'instrumental'
  | 'not_found'
  | 'error';

export interface LyricsMatchSummary {
  id: string;
  provider: string;
  trackName: string;
  artistName: string;
  albumName: string;
  durationSec: number | null;
  instrumental: boolean;
  isSynced: boolean;
  score: number;
}

export interface CachedLyricsEntry {
  cacheKey: string;
  trackKey: string;
  provider: string;
  status: 'synced' | 'plain' | 'instrumental' | 'not_found';
  candidate: LyricsCandidate | null;
  retrievedAtMs: number;
  expiresAtMs: number;
}

export interface LyricsResolutionState {
  status: LyricsResolutionStatus;
  trackKey: string | null;
  query: LyricsQuery | null;
  provider: string | null;
  isSynced: boolean;
  instrumental: boolean;
  fromCache: boolean;
  isManualOverride: boolean;
  syncedLyrics: string | null;
  plainLyrics: string | null;
  matchedTrack: {
    id: string;
    trackName: string;
    artistName: string;
    albumName: string;
    durationSec: number | null;
  } | null;
  errorMessage: string | null;
  errorCode: LyricsProviderErrorCode | null;
  requestId: number;
  updatedAtMs: number;
}

export interface ManualSearchResponse {
  query: LyricsSearchQuery;
  results: Array<LyricsCandidate & { score: number }>;
  errorMessage: string | null;
  errorCode: LyricsProviderErrorCode | null;
}
