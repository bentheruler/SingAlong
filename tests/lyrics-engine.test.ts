import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { LrclibProvider } from '../electron/lyrics/lrclibProvider';
import { LyricsCache } from '../electron/lyrics/lyricsCache';
import {
  pickBestLyricsCandidate,
  rankLyricsCandidates,
} from '../electron/lyrics/lyricsMatcher';
import { LyricsService } from '../electron/lyrics/lyricsService';
import {
  WindowStateStore,
  snapBoundsToWorkArea,
  validateOverlayBounds,
} from '../electron/windowState';
import {
  ILyricsProvider,
  LyricsCandidate,
  LyricsProviderError,
  LyricsQuery,
  LyricsResolutionState,
  LyricsSearchQuery,
} from '../electron/lyrics/types';
import { parseLrc, parsePlainLyrics } from '../src/utils/lrcParser';

function tempCachePath(name: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fl-lyrics-test-'));
  return path.join(dir, `${name}.json`);
}

function makeCandidate(overrides: Partial<LyricsCandidate> = {}): LyricsCandidate {
  return {
    id: '100',
    provider: 'lrclib',
    trackName: 'Midnight City',
    artistName: 'M83',
    albumName: "Hurry Up, We're Dreaming",
    durationSec: 243,
    instrumental: false,
    syncedLyrics: '[00:04.20] Waiting in a car\n[00:08.00] Waiting for a ride in the dark',
    plainLyrics: 'Waiting in a car\nWaiting for a ride in the dark',
    isSynced: true,
    ...overrides,
  };
}

class MockLyricsProvider implements ILyricsProvider {
  public readonly name = 'mock-lrclib';
  public exactCalls: LyricsQuery[] = [];
  public searchCalls: LyricsSearchQuery[] = [];
  public exactHandler: (q: LyricsQuery, signal?: AbortSignal) => Promise<LyricsCandidate | null> =
    async () => null;
  public searchHandler: (q: LyricsSearchQuery, signal?: AbortSignal) => Promise<LyricsCandidate[]> =
    async () => [];

  public async getExact(query: LyricsQuery, signal?: AbortSignal): Promise<LyricsCandidate | null> {
    this.exactCalls.push(query);
    return this.exactHandler(query, signal);
  }

  public async search(query: LyricsSearchQuery, signal?: AbortSignal): Promise<LyricsCandidate[]> {
    this.searchCalls.push(query);
    return this.searchHandler(query, signal);
  }
}

test('LRC parser supports [m:ss.xx], [mm:ss.xxx], [offset:] tags, and plain lyrics parsing', () => {
  const lrc = `
[ti:Midnight City]
[ar:M83]
[offset:500]
[0:04.20] Waiting in a car
[00:08.125] Waiting for a ride in the dark
[00:12] The night city grows
`;
  const lines = parseLrc(lrc);
  assert.equal(lines.length, 3);
  assert.equal(lines[0].timeMs, 4700);
  assert.equal(lines[1].timeMs, 8625);
  assert.equal(lines[2].timeMs, 12500);
  assert.equal(lines[0].text, 'Waiting in a car');

  const plain = parsePlainLyrics('Line one\n\n[00:10.00] Line two\n   \nLine three');
  assert.deepEqual(plain, ['Line one', 'Line two', 'Line three']);
});

test('lyricsMatcher distinguishes exact studio, remix, live, featured artists, duration, and synced preference', () => {
  const remix = makeCandidate({
    id: 'remix-1',
    trackName: 'Midnight City (Eric Prydz Private Remix)',
    durationSec: 360,
    isSynced: true,
  });
  const plainStudio = makeCandidate({
    id: 'studio-plain',
    trackName: 'Midnight City',
    durationSec: 243,
    syncedLyrics: null,
    isSynced: false,
  });
  const syncedStudio = makeCandidate({
    id: 'studio-synced',
    trackName: 'Midnight City',
    durationSec: 243,
    isSynced: true,
  });
  const liveVersion = makeCandidate({
    id: 'live-1',
    trackName: 'Midnight City (Live)',
    durationSec: 255,
    isSynced: true,
  });

  // Standard studio query should pick synced studio over remix/live/plain
  const bestStudio = pickBestLyricsCandidate(
    [remix, plainStudio, liveVersion, syncedStudio],
    {
      trackKey: 'midnight city::m83::',
      title: 'Midnight City',
      artist: 'M83',
      durationSec: 243,
    }
  );
  assert.equal(bestStudio?.id, 'studio-synced');

  // Remix query should specifically pick the remix candidate
  const bestRemix = pickBestLyricsCandidate([syncedStudio, remix], {
    trackKey: 'midnight city (eric prydz private remix)::m83::',
    title: 'Midnight City (Eric Prydz Private Remix)',
    artist: 'M83',
    durationSec: 360,
  });
  assert.equal(bestRemix?.id, 'remix-1');

  // Featured artists and missing album/duration still match strongly
  const featCandidate = makeCandidate({
    id: 'feat-1',
    trackName: 'Money In The Grave (feat. Rick Ross)',
    artistName: 'Drake',
    albumName: '',
    durationSec: 205,
  });
  const rankedFeat = rankLyricsCandidates([featCandidate], {
    trackKey: 'money in the grave (drake ft. rick ross)::drake, rick ross::',
    title: 'Money In The Grave',
    artist: 'Drake, Rick Ross',
  });
  assert.equal(rankedFeat[0].id, 'feat-1');
  assert.ok(rankedFeat[0].score >= 60);
});

test('LrclibProvider handles 200, 404, 429 rate limit, 503 unavailable, timeout, malformed JSON, and network error', async () => {
  // 1. 404 on /api/get returns null cleanly
  const provider404 = new LrclibProvider({
    fetchImpl: (async () => new Response(JSON.stringify({ statusCode: 404 }), { status: 404 })) as typeof fetch,
  });
  const res404 = await provider404.getExact({
    trackKey: 'k',
    title: 'Unknown',
    artist: 'Nobody',
  });
  assert.equal(res404, null);

  // 2. 429 rate_limited
  const provider429 = new LrclibProvider({
    fetchImpl: (async () => new Response('', { status: 429 })) as typeof fetch,
  });
  await assert.rejects(
    () => provider429.search({ title: 'Test' }),
    (err: unknown) => err instanceof LyricsProviderError && err.code === 'rate_limited'
  );

  // 3. 503 provider_unavailable
  const provider503 = new LrclibProvider({
    fetchImpl: (async () => new Response('', { status: 503 })) as typeof fetch,
  });
  await assert.rejects(
    () => provider503.search({ title: 'Test' }),
    (err: unknown) => err instanceof LyricsProviderError && err.code === 'provider_unavailable'
  );

  // 4. Malformed JSON
  const providerMalformed = new LrclibProvider({
    fetchImpl: (async () => new Response('not-json', { status: 200 })) as typeof fetch,
  });
  await assert.rejects(
    () => providerMalformed.getExact({ trackKey: 'k', title: 'A', artist: 'B' }),
    (err: unknown) => err instanceof LyricsProviderError && err.code === 'malformed_response'
  );

  // 5. Timeout
  const providerTimeout = new LrclibProvider({
    timeoutMs: 30,
    fetchImpl: ((_url: unknown, init?: RequestInit) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          const e = new Error('Aborted');
          e.name = 'AbortError';
          reject(e);
        });
      })) as typeof fetch,
  });
  await assert.rejects(
    () => providerTimeout.search({ title: 'Slow' }),
    (err: unknown) => err instanceof LyricsProviderError && err.code === 'timeout'
  );

  // 6. Network failure
  const providerNetErr = new LrclibProvider({
    fetchImpl: (async () => {
      throw new TypeError('fetch failed');
    }) as typeof fetch,
  });
  await assert.rejects(
    () => providerNetErr.search({ title: 'Offline' }),
    (err: unknown) => err instanceof LyricsProviderError && err.code === 'network'
  );
});

test('LyricsService handles synced, plain, no-results, cache hit/miss, retry, deduplication, and track-change cancellation', async () => {
  const provider = new MockLyricsProvider();
  const cache = new LyricsCache(tempCachePath('service-lifecycle'));
  const service = new LyricsService({
    providers: [provider],
    cache,
    debounceMs: 0,
  });

  // 1. Synced exact hit + cache hit on repeat
  provider.exactHandler = async () => makeCandidate({ id: 'sync-1' });
  service.handleTrackDetected({
    trackKey: 'midnight city::m83::',
    title: 'Midnight City',
    artist: 'M83',
    durationSec: 243,
  });
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(service.getState().status, 'synced');
  assert.equal(service.getState().fromCache, false);
  assert.equal(provider.exactCalls.length, 1);

  // Duplicate call for same track -> zero extra requests
  service.handleTrackDetected({
    trackKey: 'midnight city::m83::',
    title: 'Midnight City',
    artist: 'M83',
    durationSec: 243,
  });
  assert.equal(provider.exactCalls.length, 1);

  // Plain lyrics fallback when exact has no synced lyrics and search has plain only
  provider.exactHandler = async () =>
    makeCandidate({
      id: 'plain-1',
      trackName: 'Plain Song',
      artistName: 'Indie Artist',
      syncedLyrics: null,
      isSynced: false,
      plainLyrics: 'First verse\nSecond verse',
    });
  provider.searchHandler = async () => [];
  service.handleTrackDetected({
    trackKey: 'plain song::indie artist::',
    title: 'Plain Song',
    artist: 'Indie Artist',
    durationSec: 180,
  });
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(service.getState().status, 'plain');
  assert.equal(service.getState().isSynced, false);

  // Switching back to Midnight City -> cache hit (no new network call)
  const callsBefore = provider.exactCalls.length;
  service.handleTrackDetected({
    trackKey: 'midnight city::m83::',
    title: 'Midnight City',
    artist: 'M83',
    durationSec: 243,
  });
  assert.equal(service.getState().status, 'synced');
  assert.equal(service.getState().fromCache, true);
  assert.equal(provider.exactCalls.length, callsBefore);

  // Explicit retry bypasses cache
  service.retryCurrent();
  await new Promise((r) => setTimeout(r, 20));
  assert.ok(provider.exactCalls.length > callsBefore);

  // No results -> not_found
  provider.exactHandler = async () => null;
  provider.searchHandler = async () => [];
  service.handleTrackDetected({
    trackKey: 'nonexistent::unknown::',
    title: 'Nonexistent',
    artist: 'Unknown',
  });
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(service.getState().status, 'not_found');

  // Track change during slow active request cancels stale response
  let firstAborted = false;
  provider.exactHandler = async (q, signal) => {
    if (q.title === 'Slow Track') {
      await new Promise((resolve) => {
        const timer = setTimeout(resolve, 120);
        signal?.addEventListener('abort', () => {
          firstAborted = true;
          clearTimeout(timer);
          resolve(null);
        });
      });
      return makeCandidate({ id: 'slow-stale', trackName: 'Slow Track' });
    }
    return makeCandidate({ id: 'fast-new', trackName: 'Fast Track', artistName: 'Fast Artist' });
  };

  service.handleTrackDetected({
    trackKey: 'slow track::a::',
    title: 'Slow Track',
    artist: 'A',
  });
  await new Promise((r) => setTimeout(r, 15));
  service.handleTrackDetected({
    trackKey: 'fast track::fast artist::',
    title: 'Fast Track',
    artist: 'Fast Artist',
  });
  await new Promise((r) => setTimeout(r, 40));

  assert.equal(firstAborted, true);
  assert.equal(service.getState().matchedTrack?.id, 'fast-new');
  assert.equal(service.getState().status, 'synced');

  service.dispose();
});

test('LyricsService debounces rapid track skips and supports manual search & override', async () => {
  const provider = new MockLyricsProvider();
  const cache = new LyricsCache(tempCachePath('rapid-manual'));
  const service = new LyricsService({
    providers: [provider],
    cache,
    debounceMs: 60,
  });

  provider.exactHandler = async (q) =>
    makeCandidate({ id: `id-${q.title}`, trackName: q.title, artistName: q.artist });

  const states: LyricsResolutionState[] = [];
  service.on('state-changed', (s: LyricsResolutionState) => states.push(s));

  // Rapidly skip 3 tracks inside the 60ms debounce window
  service.handleTrackDetected({ trackKey: 't1::a::', title: 'Skip 1', artist: 'A' });
  service.handleTrackDetected({ trackKey: 't2::a::', title: 'Skip 2', artist: 'A' });
  service.handleTrackDetected({ trackKey: 't3::a::', title: 'Final Track', artist: 'A' });

  await new Promise((r) => setTimeout(r, 110));

  // Only Final Track should have triggered a provider lookup
  assert.equal(provider.exactCalls.length, 1);
  assert.equal(provider.exactCalls[0].title, 'Final Track');
  assert.equal(service.getState().matchedTrack?.trackName, 'Final Track');

  // Manual search + select override + return to auto
  const altCandidate = makeCandidate({
    id: 'manual-alt-99',
    trackName: 'Final Track (Acoustic)',
    artistName: 'A',
  });
  provider.searchHandler = async () => [altCandidate];
  const searchRes = await service.manualSearch({ title: 'Final Track', artist: 'A' });
  assert.equal(searchRes.results.length, 1);

  service.applyManualSelection(altCandidate);
  assert.equal(service.getState().isManualOverride, true);
  assert.equal(service.getState().matchedTrack?.id, 'manual-alt-99');

  service.clearManualOverride();
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(service.getState().isManualOverride, false);
  assert.equal(service.getState().matchedTrack?.id, 'id-Final Track');
  assert.ok(states.length >= 4);

  service.dispose();
});

test('LyricsService searches for synced candidates even when exact /api/get returns plain-only lyrics', async () => {
  const provider = new MockLyricsProvider();
  const cache = new LyricsCache(tempCachePath('prefer-synced-search'));
  const service = new LyricsService({
    providers: [provider],
    cache,
    debounceMs: 0,
  });

  provider.exactHandler = async () =>
    makeCandidate({
      id: 'plain-exact',
      trackName: 'Midnight City',
      artistName: 'M83',
      durationSec: 243,
      syncedLyrics: null,
      isSynced: false,
      plainLyrics: 'Waiting in a car',
    });

  provider.searchHandler = async () => [
    makeCandidate({
      id: 'synced-search-hit',
      trackName: 'Midnight City',
      artistName: 'M83',
      durationSec: 243,
      isSynced: true,
    }),
  ];

  service.handleTrackDetected({
    trackKey: 'midnight city::m83::',
    title: 'Midnight City',
    artist: 'M83',
    durationSec: 243,
  });
  await new Promise((r) => setTimeout(r, 30));

  assert.equal(service.getState().status, 'synced');
  assert.equal(service.getState().matchedTrack?.id, 'synced-search-hit');

  service.dispose();
});

test('LyricsService ignores 1s duration jitter, persists cache across restarts, and recovers from offline errors', async () => {
  const cacheFile = tempCachePath('restart-and-jitter');
  const provider = new MockLyricsProvider();

  // 1. Offline failure -> reconnect -> retry recovery
  let online = false;
  provider.exactHandler = async () => {
    if (!online) {
      throw new LyricsProviderError('network', 'Offline');
    }
    return makeCandidate({ id: 'sync-online-1' });
  };

  const service1 = new LyricsService({
    providers: [provider],
    cache: new LyricsCache(cacheFile),
    debounceMs: 0,
  });

  service1.handleTrackDetected({
    trackKey: 'midnight city::m83::',
    title: 'Midnight City',
    artist: 'M83',
    durationSec: 243,
  });
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(service1.getState().status, 'error');
  assert.equal(service1.getState().errorCode, 'network');

  online = true;
  service1.retryCurrent();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(service1.getState().status, 'synced');
  const callsAfterResolve = provider.exactCalls.length;

  // 1-second duration jitter must NOT re-query or flash loading
  service1.handleTrackDetected({
    trackKey: 'midnight city::m83::',
    title: 'Midnight City',
    artist: 'M83',
    durationSec: 244,
  });
  assert.equal(service1.getState().status, 'synced');
  assert.equal(provider.exactCalls.length, callsAfterResolve);

  service1.dispose();

  // 2. Simulate app restart with a fresh LyricsCache & failing provider -> cache hit wins offline!
  const offlineProvider = new MockLyricsProvider();
  offlineProvider.exactHandler = async () => {
    throw new LyricsProviderError('network', 'Should not be called on cache hit');
  };
  const service2 = new LyricsService({
    providers: [offlineProvider],
    cache: new LyricsCache(cacheFile),
    debounceMs: 0,
  });

  service2.handleTrackDetected({
    trackKey: 'midnight city::m83::',
    title: 'Midnight City',
    artist: 'M83',
    durationSec: 243,
  });
  assert.equal(service2.getState().status, 'synced');
  assert.equal(service2.getState().fromCache, true);
  assert.equal(offlineProvider.exactCalls.length, 0);

  service2.dispose();
});

test('windowState validates off-screen bounds, snaps to edges, and persists overlay geometry', () => {
  const storePath = tempCachePath('window-state');
  const store1 = new WindowStateStore(storePath);
  const primary = { x: 0, y: 0, width: 1920, height: 1040 };

  store1.setOverlayBounds({ x: 320, y: 740, width: 640, height: 200 });

  const store2 = new WindowStateStore(storePath);
  const loaded = store2.getOverlayBounds();
  assert.deepEqual(loaded, { x: 320, y: 740, width: 640, height: 200 });

  // Valid on current display
  assert.deepEqual(validateOverlayBounds(loaded, [primary], primary), {
    x: 320,
    y: 740,
    width: 640,
    height: 200,
  });

  // Off-screen (e.g. disconnected second monitor) falls back safely onto primary display
  const offscreen = validateOverlayBounds({ x: 3200, y: 200, width: 640, height: 200 }, [primary], primary);
  assert.equal(offscreen.x >= 0 && offscreen.x < primary.width, true);

  // Edge snapping within 16px threshold
  const snapped = snapBoundsToWorkArea({ x: 10, y: 830, width: 680, height: 200 }, primary, 16);
  assert.deepEqual(snapped, { x: 0, y: 840, width: 680, height: 200 });
});
