import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'events';
import {
  BridgeSnapshot,
  IMediaBridge,
  MediaControlCommand,
  MediaDetectionState,
  RawMediaSession,
} from '../electron/media/types';
import {
  normalizeSessionMetadata,
  resolveFriendlySourceName,
} from '../electron/media/metadataNormalizer';
import { selectActiveSession } from '../electron/media/sessionSelector';
import { computeEffectivePositionMs } from '../electron/media/playbackMonitor';
import { MediaService } from '../electron/media/mediaService';

class MockMediaBridge extends EventEmitter implements IMediaBridge {
  public startCalls = 0;
  public stopCalls = 0;
  public refreshCalls = 0;
  public controlCalls: MediaControlCommand[] = [];

  public start(): void {
    this.startCalls += 1;
    this.emit('ready');
  }

  public stop(): void {
    this.stopCalls += 1;
  }

  public refresh(): void {
    this.refreshCalls += 1;
  }

  public sendControl(command: MediaControlCommand): boolean {
    this.controlCalls.push(command);
    return true;
  }

  public pushSnapshot(snapshot: BridgeSnapshot): void {
    this.emit('snapshot', snapshot);
  }

  public pushError(message: string): void {
    this.emit('error', new Error(message));
  }
}

function makeSession(overrides: Partial<RawMediaSession> = {}): RawMediaSession {
  return {
    sessionId: 'Spotify.exe',
    sourceAppId: 'Spotify.exe',
    isSystemCurrent: true,
    playbackStatus: 'playing',
    playbackType: 'music',
    title: 'Midnight City',
    artist: 'M83',
    albumTitle: "Hurry Up, We're Dreaming",
    albumArtist: '',
    subtitle: '',
    trackNumber: 1,
    positionMs: 15000,
    durationMs: 243000,
    lastUpdatedTimeMs: 1_000_000,
    ...overrides,
  };
}

test('metadataNormalizer resolves friendly source names and parses Artist - Title fallback', () => {
  assert.equal(resolveFriendlySourceName('Chrome._crx_pjibgcllelbfgfagdaldikeohf'), 'Spotify Web');
  assert.equal(resolveFriendlySourceName('Spotify.exe'), 'Spotify');
  assert.equal(resolveFriendlySourceName('Microsoft.ZuneMusic_8wekyb3d8bbwe!Microsoft.ZuneMusic'), 'Media Player');

  const parsed = normalizeSessionMetadata(
    makeSession({
      sourceAppId: 'chrome.exe',
      title: 'Daft Punk - Instant Crush - YouTube',
      artist: '',
    })
  );
  assert.equal(parsed.sourceAppName, 'Google Chrome');
  assert.equal(parsed.artist, 'Daft Punk');
  assert.equal(parsed.title, 'Instant Crush');
  assert.equal(parsed.hasMetadata, true);
});

test('metadataNormalizer handles completely missing metadata gracefully', () => {
  const empty = normalizeSessionMetadata(
    makeSession({
      title: '   ',
      artist: '',
      albumTitle: '',
      albumArtist: '',
      subtitle: '',
      durationMs: 0,
    })
  );
  assert.equal(empty.hasMetadata, false);
  assert.equal(empty.title, '');
  assert.equal(empty.artist, '');
  assert.equal(empty.trackKey, '');
});

test('sessionSelector prefers active playback and avoids erratic switching on pause', () => {
  const spotifyPaused = makeSession({
    sessionId: 'Spotify.exe',
    sourceAppId: 'Spotify.exe',
    playbackStatus: 'paused',
    isSystemCurrent: false,
    title: 'Clocks',
    artist: 'Coldplay',
  });
  const chromePlaying = makeSession({
    sessionId: 'chrome.exe',
    sourceAppId: 'chrome.exe',
    playbackStatus: 'playing',
    isSystemCurrent: false,
    title: 'Dreams',
    artist: 'Fleetwood Mac',
  });

  // 1. Prefer playing session over paused session
  const selected1 = selectActiveSession([spotifyPaused, chromePlaying], 'Spotify.exe');
  assert.equal(selected1?.sessionId, 'chrome.exe');

  // 2. When chrome pauses and spotify is also paused (marked system current), keep chrome sticky!
  const chromePaused = { ...chromePlaying, playbackStatus: 'paused' as const, isSystemCurrent: false };
  const spotifyPausedCurrent = { ...spotifyPaused, isSystemCurrent: true };
  const selected2 = selectActiveSession([spotifyPausedCurrent, chromePaused], 'chrome.exe');
  assert.equal(selected2?.sessionId, 'chrome.exe');

  // 3. When spotify resumes playing while chrome is paused, switch immediately to spotify
  const spotifyPlaying = { ...spotifyPaused, playbackStatus: 'playing' as const };
  const selected3 = selectActiveSession([spotifyPlaying, chromePaused], 'chrome.exe');
  assert.equal(selected3?.sessionId, 'Spotify.exe');
});

test('playbackMonitor interpolates playing position and freezes when paused', () => {
  const playing = makeSession({
    playbackStatus: 'playing',
    positionMs: 10_000,
    durationMs: 100_000,
    lastUpdatedTimeMs: 50_000,
  });
  assert.equal(computeEffectivePositionMs(playing, 50_200, 52_500), 12_500);

  const paused = makeSession({
    playbackStatus: 'paused',
    positionMs: 12_500,
    durationMs: 100_000,
    lastUpdatedTimeMs: 50_000,
  });
  assert.equal(computeEffectivePositionMs(paused, 50_200, 60_000), 12_500);
});

test('MediaService handles start, track change, pause/resume, player close, and errors', () => {
  let clock = 1_000_000;
  const bridge = new MockMediaBridge();
  const service = new MediaService({
    bridge,
    tickIntervalMs: 10_000,
    idleGraceMs: 0,
    now: () => clock,
  });

  const observed: MediaDetectionState[] = [];
  service.on('state-changed', (s: MediaDetectionState) => observed.push(s));

  // Enable -> starting
  service.setEnabled(true);
  assert.equal(bridge.startCalls, 1);
  assert.equal(service.getState().status, 'starting');

  // Snapshot 1: Starting playback
  bridge.pushSnapshot({
    type: 'snapshot',
    timestampMs: clock,
    currentSessionId: 'Spotify.exe',
    sessions: [makeSession({ lastUpdatedTimeMs: clock })],
  });
  assert.equal(service.getState().status, 'active');
  assert.equal(service.getState().track?.title, 'Midnight City');
  assert.equal(service.getState().trackChangeSeq, 1);

  // Snapshot 2: Track change (with transient changing gap first -> should preserve track, then new track)
  clock += 1000;
  bridge.pushSnapshot({
    type: 'snapshot',
    timestampMs: clock,
    currentSessionId: 'Spotify.exe',
    sessions: [
      makeSession({
        playbackStatus: 'changing',
        title: '',
        artist: '',
        lastUpdatedTimeMs: clock,
      }),
    ],
  });
  assert.equal(service.getState().track?.title, 'Midnight City');
  assert.equal(service.getState().trackChangeSeq, 1);

  clock += 200;
  bridge.pushSnapshot({
    type: 'snapshot',
    timestampMs: clock,
    currentSessionId: 'Spotify.exe',
    sessions: [
      makeSession({
        playbackStatus: 'playing',
        title: 'Starboy',
        artist: 'The Weeknd',
        positionMs: 0,
        lastUpdatedTimeMs: clock,
      }),
    ],
  });
  assert.equal(service.getState().track?.title, 'Starboy');
  assert.equal(service.getState().trackChangeSeq, 2);

  // Snapshot 3: Pause & resume
  clock += 5000;
  bridge.pushSnapshot({
    type: 'snapshot',
    timestampMs: clock,
    currentSessionId: 'Spotify.exe',
    sessions: [
      makeSession({
        playbackStatus: 'paused',
        title: 'Starboy',
        artist: 'The Weeknd',
        positionMs: 5000,
        lastUpdatedTimeMs: clock,
      }),
    ],
  });
  assert.equal(service.getState().playbackStatus, 'paused');
  assert.equal(service.getState().positionMs, 5000);

  // Snapshot 4: Player closed -> idle empty state
  clock += 2000;
  bridge.pushSnapshot({
    type: 'snapshot',
    timestampMs: clock,
    currentSessionId: null,
    sessions: [],
  });
  assert.equal(service.getState().status, 'idle');
  assert.equal(service.getState().track, null);
  assert.equal(service.getState().sessionCount, 0);

  // Error handling & refresh retry
  bridge.pushError('Simulated bridge failure');
  assert.equal(service.getState().status, 'error');
  assert.match(service.getState().errorMessage ?? '', /Simulated bridge failure/);

  service.refresh();
  assert.equal(bridge.refreshCalls, 1);
  assert.equal(service.getState().status, 'starting');

  service.dispose();
  assert.equal(bridge.stopCalls, 1);
  assert.ok(observed.length >= 6);
});

test('MediaService suppresses brief empty-session gaps during track transitions', async () => {
  const clock = 2_000_000;
  const bridge = new MockMediaBridge();
  const service = new MediaService({
    bridge,
    tickIntervalMs: 10_000,
    idleGraceMs: 80,
    now: () => clock,
  });

  service.setEnabled(true);
  bridge.pushSnapshot({
    type: 'snapshot',
    timestampMs: clock,
    currentSessionId: 'Chrome._crx_pjibgcllelbfgfagdaldikeohf',
    sessions: [makeSession({ sessionId: 'Chrome._crx_pjibgcllelbfgfagdaldikeohf', title: 'Track A' })],
  });
  assert.equal(service.getState().status, 'active');

  // Empty snapshot arrives briefly (< 80ms) before next track appears
  bridge.pushSnapshot({
    type: 'snapshot',
    timestampMs: clock + 20,
    currentSessionId: null,
    sessions: [],
  });
  assert.equal(service.getState().status, 'active');

  await new Promise((r) => setTimeout(r, 30));
  bridge.pushSnapshot({
    type: 'snapshot',
    timestampMs: clock + 50,
    currentSessionId: 'Chrome._crx_pjibgcllelbfgfagdaldikeohf',
    sessions: [makeSession({ sessionId: 'Chrome._crx_pjibgcllelbfgfagdaldikeohf', title: 'Track B' })],
  });
  assert.equal(service.getState().status, 'active');
  assert.equal(service.getState().track?.title, 'Track B');

  // Sustained empty snapshot transitions cleanly to idle after grace period
  bridge.pushSnapshot({
    type: 'snapshot',
    timestampMs: clock + 100,
    currentSessionId: null,
    sessions: [],
  });
  await new Promise((r) => setTimeout(r, 120));
  assert.equal(service.getState().status, 'idle');

  service.dispose();
});

test('MediaService forwards play-pause, next, previous, and seek control commands', () => {
  const clock = 3_000_000;
  const bridge = new MockMediaBridge();
  const service = new MediaService({
    bridge,
    tickIntervalMs: 10_000,
    idleGraceMs: 0,
    now: () => clock,
  });

  // Control commands return false when not active
  assert.equal(service.sendControl({ action: 'play-pause' }), false);

  service.setEnabled(true);
  bridge.pushSnapshot({
    type: 'snapshot',
    timestampMs: clock,
    currentSessionId: 'Chrome._crx_pjibgcllelbfgfagdaldikeohf',
    sessions: [
      makeSession({
        sessionId: 'Chrome._crx_pjibgcllelbfgfagdaldikeohf',
        positionMs: 10_000,
        durationMs: 200_000,
      }),
    ],
  });

  assert.equal(service.sendControl({ action: 'play-pause' }), true);
  assert.equal(service.sendControl({ action: 'next' }), true);
  assert.equal(service.sendControl({ action: 'previous' }), true);
  assert.equal(service.sendControl({ action: 'seek', positionMs: 45_000 }), true);

  assert.equal(bridge.controlCalls.length, 4);
  assert.equal(bridge.controlCalls[0].sessionId, 'Chrome._crx_pjibgcllelbfgfagdaldikeohf');
  assert.equal(bridge.controlCalls[3].positionMs, 45_000);
  assert.equal(service.getState().positionMs, 45_000);

  service.dispose();
});
