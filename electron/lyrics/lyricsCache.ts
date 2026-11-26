import fs from 'fs';
import path from 'path';
import { CachedLyricsEntry, LyricsCandidate, LyricsQuery } from './types';

interface CacheFileShape {
  version: 1;
  entries: Record<string, CachedLyricsEntry>;
  overrides: Record<string, CachedLyricsEntry>;
}

const POSITIVE_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const NEGATIVE_TTL_MS = 15 * 60 * 1000; // 15 minutes
const MAX_ENTRIES = 300;

export function buildAutoCacheKey(query: LyricsQuery): string {
  const durBucket =
    query.durationSec !== undefined && query.durationSec > 0
      ? String(Math.round(query.durationSec / 2) * 2)
      : 'any';
  return `${query.trackKey}::dur=${durBucket}`;
}

export class LyricsCache {
  private readonly filePath: string;
  private readonly now: () => number;
  private data: CacheFileShape = { version: 1, entries: {}, overrides: {} };
  private loaded = false;

  constructor(filePath: string, now: () => number = () => Date.now()) {
    this.filePath = filePath;
    this.now = now;
  }

  public getOverride(trackKey: string): CachedLyricsEntry | null {
    this.ensureLoaded();
    if (!trackKey) return null;
    return this.data.overrides[trackKey] ?? null;
  }

  public setOverride(trackKey: string, candidate: LyricsCandidate): CachedLyricsEntry {
    this.ensureLoaded();
    const nowMs = this.now();
    const status: CachedLyricsEntry['status'] = candidate.instrumental
      ? 'instrumental'
      : candidate.isSynced
        ? 'synced'
        : 'plain';

    const entry: CachedLyricsEntry = {
      cacheKey: `override::${trackKey}`,
      trackKey,
      provider: candidate.provider,
      status,
      candidate,
      retrievedAtMs: nowMs,
      expiresAtMs: nowMs + POSITIVE_TTL_MS * 12,
    };

    this.data.overrides[trackKey] = entry;
    this.persistSafe();
    return entry;
  }

  public clearOverride(trackKey: string): void {
    this.ensureLoaded();
    if (this.data.overrides[trackKey]) {
      delete this.data.overrides[trackKey];
      this.persistSafe();
    }
  }

  public get(query: LyricsQuery): CachedLyricsEntry | null {
    this.ensureLoaded();
    const key = buildAutoCacheKey(query);
    const entry = this.data.entries[key];
    if (!entry) return null;

    const nowMs = this.now();
    if (entry.expiresAtMs <= nowMs) {
      delete this.data.entries[key];
      this.persistSafe();
      return null;
    }

    // Touch timestamp for lightweight LRU ordering
    return entry;
  }

  public setPositive(query: LyricsQuery, candidate: LyricsCandidate): CachedLyricsEntry {
    this.ensureLoaded();
    const key = buildAutoCacheKey(query);
    const nowMs = this.now();
    const status: CachedLyricsEntry['status'] = candidate.instrumental
      ? 'instrumental'
      : candidate.isSynced
        ? 'synced'
        : 'plain';

    const entry: CachedLyricsEntry = {
      cacheKey: key,
      trackKey: query.trackKey,
      provider: candidate.provider,
      status,
      candidate,
      retrievedAtMs: nowMs,
      expiresAtMs: nowMs + POSITIVE_TTL_MS,
    };

    this.data.entries[key] = entry;
    this.evictIfNeeded();
    this.persistSafe();
    return entry;
  }

  public setNotFound(query: LyricsQuery, providerName: string): CachedLyricsEntry {
    this.ensureLoaded();
    const key = buildAutoCacheKey(query);
    const nowMs = this.now();

    const entry: CachedLyricsEntry = {
      cacheKey: key,
      trackKey: query.trackKey,
      provider: providerName,
      status: 'not_found',
      candidate: null,
      retrievedAtMs: nowMs,
      expiresAtMs: nowMs + NEGATIVE_TTL_MS,
    };

    this.data.entries[key] = entry;
    this.evictIfNeeded();
    this.persistSafe();
    return entry;
  }

  private ensureLoaded(): void {
    if (this.loaded) return;
    this.loaded = true;

    try {
      if (!fs.existsSync(this.filePath)) return;
      const raw = fs.readFileSync(this.filePath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<CacheFileShape>;
      if (parsed && parsed.version === 1) {
        this.data = {
          version: 1,
          entries: parsed.entries && typeof parsed.entries === 'object' ? parsed.entries : {},
          overrides: parsed.overrides && typeof parsed.overrides === 'object' ? parsed.overrides : {},
        };
      }
    } catch {
      this.data = { version: 1, entries: {}, overrides: {} };
    }
  }

  private evictIfNeeded(): void {
    const keys = Object.keys(this.data.entries);
    if (keys.length <= MAX_ENTRIES) return;

    const sorted = keys.sort(
      (a, b) => this.data.entries[a].retrievedAtMs - this.data.entries[b].retrievedAtMs
    );
    const removeCount = keys.length - MAX_ENTRIES;
    for (let i = 0; i < removeCount; i++) {
      delete this.data.entries[sorted[i]];
    }
  }

  private persistSafe(): void {
    try {
      const dir = path.dirname(this.filePath);
      fs.mkdirSync(dir, { recursive: true });
      const tmpPath = `${this.filePath}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(this.data), 'utf8');
      fs.renameSync(tmpPath, this.filePath);
    } catch {
      // Cache persistence is best-effort and must never crash lyrics lookup
    }
  }
}
