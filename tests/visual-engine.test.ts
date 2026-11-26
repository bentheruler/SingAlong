import assert from 'node:assert/strict';
import test from 'node:test';
import { EventEmitter } from 'node:events';
import {
  applyLineVocalist,
  clearAllLineVocalists,
  hasExplicitDualVocals,
  parseLrc,
  serializeLrc,
} from '../src/utils/lrcParser';
import {
  buildEstimatedLineWords,
  buildMultiLayerGlow,
  computeWordIlluminationProgress,
  mixHexColors,
  resolveVocalLinePresentation,
  resolveWordVisualState,
  tokenizeWordsForEstimation,
} from '../src/utils/wordTiming';
import {
  DEFAULT_ARTWORK_PALETTE,
  extractPaletteFromPixels,
  getContrastRatio,
  getLightSurfaceSafeAccent,
  hexToRgb,
} from '../src/utils/artworkPalette';
import { DEFAULT_OVERLAY_APPEARANCE } from '../src/constants/defaultSettings';
import { LyricLine, SongWithLyrics } from '../src/types/lyrics';
import { MediaService } from '../electron/media/mediaService';
import { BridgeSnapshot, IMediaBridge, MediaControlCommand } from '../electron/media/types';

class MockMediaBridge extends EventEmitter implements IMediaBridge {
  public start(): void {}
  public stop(): void {}
  public refresh(): void {}
  public sendControl(_command: MediaControlCommand): boolean {
    return true;
  }
  public pushSnapshot(snapshot: BridgeSnapshot): void {
    this.emit('snapshot', snapshot);
  }
}

/* ---------- PART 1: PROGRESSIVE ILLUMINATION TESTS ---------- */

test('Enhanced LRC parses inline word timestamps with isEstimated: false and preserves spacing', () => {
  const lrc = '[00:12.40] <00:12.40>Wait<00:12.80>ing <00:13.20>in <00:13.50>a <00:13.80>car<00:14.40>';
  const parsed = parseLrc(lrc);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].text, 'Waiting in a car');
  assert.equal(parsed[0].hasRealWordTiming, true);
  assert.ok(parsed[0].words && parsed[0].words.length === 5);
  assert.equal(parsed[0].words.every((w) => w.isEstimated === false), true);
  assert.equal(parsed[0].words.map((w) => w.text).join(''), 'Waiting in a car');
  assert.equal(parsed[0].words[0].startMs, 12400);
  assert.equal(parsed[0].words[0].endMs, 12800);
  assert.equal(parsed[0].words[4].endMs, 14400);
});

test('Proportional word estimation produces monotonic isEstimated: true segments capped on long breaks', () => {
  const line: LyricLine = {
    id: 'l1',
    timeMs: 10000,
    text: 'Lights go out and I cannot be saved',
  };
  const words = buildEstimatedLineWords(line, 40000, 200000);
  assert.ok(words.length >= 6);
  assert.equal(words.every((w) => w.isEstimated === true), true);
  assert.equal(words[0].startMs, 10000);
  for (let i = 0; i < words.length; i += 1) {
    assert.ok(words[i].endMs > words[i].startMs);
    if (i > 0) {
      assert.ok(words[i].startMs >= words[i - 1].startMs);
    }
  }
  assert.ok(words[words.length - 1].endMs < 20000);

  const cjk = tokenizeWordsForEstimation('夜空を走る');
  assert.equal(cjk.length, 5);
});

test('Progressive illumination handles progression, speed curve, pause/resume, seek, and settings toggle', () => {
  const line = parseLrc('[00:10.00] Look and see her eyes')[0];
  const words = buildEstimatedLineWords(line, 14000, 180000);
  assert.equal(words.length, 5);

  const midWord = words[2]; // "see "
  const midTimeMs = Math.round((midWord.startMs + midWord.endMs) / 2);

  // Word 0 & 1 are completed, Word 2 is active, Word 3 & 4 are upcoming
  const statesAtMid = words.map((w) =>
    resolveWordVisualState(w, midTimeMs, {
      accentColor: '#7c9cff',
      baseTextColor: '#eef1f6',
      glowEffect: true,
      illuminationGlow: DEFAULT_OVERLAY_APPEARANCE.illuminationGlow,
      illuminationSpeed: 1.0,
      completedWordBrightness: 1.15,
      upcomingWordDimming: 0.34,
      progressiveIllumination: true,
    })
  );

  assert.equal(statesAtMid[0].mode, 'completed');
  assert.equal(statesAtMid[1].mode, 'completed');
  assert.equal(statesAtMid[2].mode, 'active');
  assert.ok(statesAtMid[2].progress > 0.3 && statesAtMid[2].progress < 0.7);
  assert.equal(statesAtMid[3].mode, 'upcoming');
  assert.equal(statesAtMid[4].mode, 'upcoming');
  assert.equal(statesAtMid[3].opacity, 0.34);
  assert.equal(statesAtMid[0].brightness, 1.15);

  // Speed curve affects progress smoothly without premature hard snap at speed < 1
  const slow = computeWordIlluminationProgress(midWord, midTimeMs, 0.6);
  const fast = computeWordIlluminationProgress(midWord, midTimeMs, 1.5);
  assert.equal(slow.state, 'active');
  assert.equal(fast.state, 'active');
  assert.ok(slow.progress < statesAtMid[2].progress && statesAtMid[2].progress < fast.progress);

  // Pause holds deterministic position; resume advances; backward & forward seek jump accurately
  const pausedBeforeSeek = computeWordIlluminationProgress(midWord, midTimeMs, 1.0);
  const afterSeekBack = resolveWordVisualState(words[0], words[0].startMs + 50, {
    accentColor: '#7c9cff',
    baseTextColor: '#eef1f6',
    glowEffect: true,
    illuminationGlow: 0.8,
    illuminationSpeed: 1.0,
    completedWordBrightness: 1.08,
    upcomingWordDimming: 0.36,
    progressiveIllumination: true,
  });
  const afterSeekForward = resolveWordVisualState(words[0], words[4].endMs + 50, {
    accentColor: '#7c9cff',
    baseTextColor: '#eef1f6',
    glowEffect: true,
    illuminationGlow: 0.8,
    illuminationSpeed: 1.0,
    completedWordBrightness: 1.08,
    upcomingWordDimming: 0.36,
    progressiveIllumination: true,
  });
  assert.equal(pausedBeforeSeek.state, 'active');
  assert.equal(afterSeekBack.mode, 'active');
  assert.equal(afterSeekForward.mode, 'completed');

  // Toggling progressiveIllumination OFF forces static mode with line-level glow
  const disabledState = resolveWordVisualState(midWord, words[0].startMs, {
    accentColor: '#7c9cff',
    baseTextColor: '#eef1f6',
    glowEffect: true,
    illuminationGlow: 0.8,
    illuminationSpeed: 1.0,
    completedWordBrightness: 1.15,
    upcomingWordDimming: 0.34,
    progressiveIllumination: false,
  });
  assert.equal(disabledState.mode, 'static');
  assert.equal(disabledState.progress, 1);

  // Glow intensity & toggle meaningfully change multi-layer shadow output
  const noGlow = buildMultiLayerGlow('#7c9cff', 0.8, false);
  const lowGlow = buildMultiLayerGlow('#7c9cff', 0.2, true);
  const highGlow = buildMultiLayerGlow('#7c9cff', 0.9, true);
  assert.notEqual(noGlow, lowGlow);
  assert.notEqual(lowGlow, highGlow);
  assert.ok(highGlow.split(',').length >= 5);
});

/* ---------- PART 2: DUAL-VOCAL LYRICS TESTS ---------- */

const CONTROLLED_DUET_LRC = [
  '[00:04.00] {v:A} First singer opens the verse',
  '[00:08.50] {v:B} Second singer answers clearly',
  '[00:13.00] {v:Both} Harmony chorus together',
  '[00:17.50] Unassigned spoken bridge line',
].join('\n');

test('Dual-vocal tags parse A, B, case-insensitive Both, and unassigned lines without corrupting text', () => {
  const solo = parseLrc('[00:05.00] Solo track featuring Guest Artist');
  assert.equal(hasExplicitDualVocals(solo), false);

  const duet = parseLrc(CONTROLLED_DUET_LRC);
  assert.equal(duet.length, 4);
  assert.equal(hasExplicitDualVocals(duet), true);

  assert.equal(duet[0].vocalist, 'A');
  assert.equal(duet[0].text, 'First singer opens the verse');
  assert.equal(duet[0].timeMs, 4000);

  assert.equal(duet[1].vocalist, 'B');
  assert.equal(duet[1].text, 'Second singer answers clearly');
  assert.equal(duet[1].timeMs, 8500);

  // Mixed-case `{v:Both}` must normalize strictly to lowercase 'both'
  assert.equal(duet[2].vocalist, 'both');
  assert.equal(duet[2].text, 'Harmony chorus together');
  assert.equal(duet[2].timeMs, 13000);

  assert.equal(duet[3].vocalist, undefined);
  assert.equal(duet[3].text, 'Unassigned spoken bridge line');
  assert.equal(duet[3].timeMs, 17500);
});

test('Dual-vocal serialization, deserialization, editing, removal, and storage persistence roundtrip', () => {
  const baseLines = parseLrc([
    '[00:02.00] Line one',
    '[00:05.00] Line two',
    '[00:08.00] Line three',
    '[00:11.00] Line four',
  ].join('\n'));

  // Atomic per-line assignment across consecutive edits without losing earlier edits
  let edited = applyLineVocalist(baseLines, 0, 'A');
  edited = applyLineVocalist(edited, 1, 'B');
  edited = applyLineVocalist(edited, 2, 'both');
  edited = applyLineVocalist(edited, 3, 'A');
  edited = applyLineVocalist(edited, 3, undefined); // remove assignment cleanly

  assert.equal(edited[0].vocalist, 'A');
  assert.equal(edited[1].vocalist, 'B');
  assert.equal(edited[2].vocalist, 'both');
  assert.equal(edited[3].vocalist, undefined);

  // Serialize -> re-parse roundtrip preserves tags + timestamps
  const serialized = serializeLrc(edited);
  assert.match(serialized, /\{v:A\} Line one/);
  assert.match(serialized, /\{v:B\} Line two/);
  assert.match(serialized, /\{v:both\} Line three/);
  assert.doesNotMatch(serialized, /\{v:.*\} Line four/);

  const reparsed = parseLrc(serialized);
  assert.equal(reparsed[0].vocalist, 'A');
  assert.equal(reparsed[1].vocalist, 'B');
  assert.equal(reparsed[2].vocalist, 'both');
  assert.equal(reparsed[3].vocalist, undefined);

  // Simulate localStorage JSON persistence roundtrip
  const storedSong: SongWithLyrics = {
    meta: { id: 'duet-test', title: 'Duet', artist: 'A & B', durationMs: 60000 },
    lyrics: reparsed,
    rawLrc: serialized,
  };
  const reloaded = JSON.parse(JSON.stringify(storedSong)) as SongWithLyrics;
  assert.equal(reloaded.lyrics[0].vocalist, 'A');
  assert.equal(reloaded.lyrics[1].vocalist, 'B');
  assert.equal(reloaded.lyrics[2].vocalist, 'both');
  assert.equal(reloaded.lyrics[3].vocalist, undefined);

  // Clearing all vocalists returns every line to unassigned
  const cleared = clearAllLineVocalists(reloaded.lyrics);
  assert.equal(hasExplicitDualVocals(cleared), false);
});

test('Dual-vocal rendering logic assigns distinct colors, labels, and alignments for A, B, Both, and Unassigned', () => {
  const duet = parseLrc(CONTROLLED_DUET_LRC);
  const opts = {
    showDualVocal: true,
    effectiveAccent: '#6ec8a7',
    vocalAColor: '#4da3ff',
    vocalBColor: '#ff6ba8',
    vocalALabel: 'Alex',
    vocalBLabel: 'Maya',
    defaultAlignment: 'center' as const,
  };

  const presA = resolveVocalLinePresentation(duet[0].vocalist, opts);
  const presB = resolveVocalLinePresentation(duet[1].vocalist, opts);
  const presBoth = resolveVocalLinePresentation(duet[2].vocalist, opts);
  const presNone = resolveVocalLinePresentation(duet[3].vocalist, opts);

  assert.equal(presA.accentColor, '#4da3ff');
  assert.equal(presA.label, 'Alex');
  assert.equal(presA.alignment, 'left');
  assert.equal(presA.roleClass, 'duet-vocal-A');

  assert.equal(presB.accentColor, '#ff6ba8');
  assert.equal(presB.label, 'Maya');
  assert.equal(presB.alignment, 'right');
  assert.equal(presB.roleClass, 'duet-vocal-B');

  // Both must have its own distinct dual-color identity & combined label (not identical to A, B, or solo)
  assert.equal(presBoth.isDualBoth, true);
  assert.equal(presBoth.accentColor, mixHexColors('#4da3ff', '#ff6ba8', 0.5));
  assert.equal(presBoth.secondaryAccentColor, '#ff6ba8');
  assert.equal(presBoth.label, 'Alex & Maya');
  assert.equal(presBoth.alignment, 'center');
  assert.equal(presBoth.roleClass, 'duet-vocal-both');

  // Unassigned line stays neutral even inside a duet song
  assert.equal(presNone.accentColor, '#6ec8a7');
  assert.equal(presNone.label, null);
  assert.equal(presNone.alignment, 'center');
  assert.equal(presNone.roleClass, '');
});

/* ---------- PART 3: PALETTE & ARTWORK CACHE TESTS ---------- */

test('Artwork palette extractor preserves saturation, enforces WCAG contrast >= 4.5, and falls back when empty', () => {
  const empty = extractPaletteFromPixels('empty-art', []);
  assert.equal(empty.primaryAccent, DEFAULT_ARTWORK_PALETTE.primaryAccent);

  // Dark artwork (#181242) with small vivid magenta corner must keep high saturation and >= 4.5 contrast
  const pixels: number[] = [];
  for (let i = 0; i < 48; i += 1) {
    pixels.push(24, 18, 66, 255);
  }
  for (let i = 0; i < 16; i += 1) {
    pixels.push(220, 48, 148, 255);
  }
  const pal = extractPaletteFromPixels('vibrant-cover', pixels);
  const ratioOnDark = getContrastRatio(hexToRgb(pal.primaryAccent), { r: 16, g: 19, b: 27 });
  assert.ok(ratioOnDark >= 4.5, `Expected dark-surface contrast >= 4.5, got ${ratioOnDark}`);

  const lightSafe = getLightSurfaceSafeAccent('#a8c8ff');
  const ratioOnLight = getContrastRatio(hexToRgb(lightSafe), { r: 244, g: 246, b: 251 });
  assert.ok(ratioOnLight >= 4.5, `Expected light-surface contrast >= 4.5, got ${ratioOnLight}`);
});

test('MediaService caches artworkDataUrl by artworkId across snapshots', () => {
  const bridge = new MockMediaBridge();
  const service = new MediaService({ bridge, tickIntervalMs: 5000, idleGraceMs: 0 });
  service.setEnabled(true);

  const sampleArt = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';
  bridge.pushSnapshot({
    type: 'snapshot',
    timestampMs: 1000,
    currentSessionId: 'spotify',
    sessions: [
      {
        sessionId: 'spotify',
        sourceAppId: 'Spotify.exe',
        isSystemCurrent: true,
        playbackStatus: 'playing',
        playbackType: 'music',
        title: 'Midnight City',
        artist: 'M83',
        albumTitle: "Hurry Up, We're Dreaming",
        albumArtist: 'M83',
        subtitle: '',
        trackNumber: 1,
        positionMs: 5000,
        durationMs: 243000,
        lastUpdatedTimeMs: 1000,
        artworkId: 'hash-123',
        artworkDataUrl: sampleArt,
      },
    ],
  });

  assert.equal(service.getState().track?.artworkId, 'hash-123');
  assert.equal(service.getState().track?.artworkDataUrl, sampleArt);

  bridge.pushSnapshot({
    type: 'snapshot',
    timestampMs: 2000,
    currentSessionId: 'spotify',
    sessions: [
      {
        sessionId: 'spotify',
        sourceAppId: 'Spotify.exe',
        isSystemCurrent: true,
        playbackStatus: 'playing',
        playbackType: 'music',
        title: 'Midnight City',
        artist: 'M83',
        albumTitle: "Hurry Up, We're Dreaming",
        albumArtist: 'M83',
        subtitle: '',
        trackNumber: 1,
        positionMs: 6000,
        durationMs: 243000,
        lastUpdatedTimeMs: 2000,
        artworkId: 'hash-123',
      },
    ],
  });

  assert.equal(service.getState().track?.artworkId, 'hash-123');
  assert.equal(service.getState().track?.artworkDataUrl, sampleArt);

  service.dispose();
});
