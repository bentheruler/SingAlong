import { RawMediaSession } from './types';

function hasSessionMetadata(session: RawMediaSession): boolean {
  return Boolean((session.title && session.title.trim()) || (session.artist && session.artist.trim()));
}

function isMusicLike(session: RawMediaSession): boolean {
  return session.playbackType === 'music' || session.playbackType === 'unknown';
}

function scoreSession(session: RawMediaSession, previousSessionId: string | null): number {
  let score = 0;

  if (session.playbackStatus === 'playing') {
    score += 1000;
  } else if (session.playbackStatus === 'changing') {
    score += 650;
  } else if (session.playbackStatus === 'paused') {
    score += 400;
  } else if (session.playbackStatus === 'opened') {
    score += 150;
  } else if (session.playbackStatus === 'stopped') {
    score += 80;
  }

  if (hasSessionMetadata(session)) {
    score += 200;
  }

  if (isMusicLike(session)) {
    score += 60;
  }

  if (session.isSystemCurrent) {
    score += 45;
  }

  // Stickiness prevents erratic switching between competing paused/background sessions
  if (previousSessionId && session.sessionId === previousSessionId) {
    score += 120;
  }

  return score;
}

/**
 * Selects the best active Windows media session using:
 * 1. Active playback preference (`playing` always outranks paused/stopped)
 * 2. Anti-flap stickiness (keeps current playing session unless another playing session
 *    with metadata takes system focus, and keeps paused session sticky while paused)
 * 3. Metadata & music-type preference
 */
export function selectActiveSession(
  sessions: RawMediaSession[],
  previousSessionId: string | null
): RawMediaSession | null {
  const usable = sessions.filter((s) => s.playbackStatus !== 'closed');
  if (usable.length === 0) {
    return null;
  }

  const prev = previousSessionId
    ? usable.find((s) => s.sessionId === previousSessionId) ?? null
    : null;

  const playingSessions = usable.filter((s) => s.playbackStatus === 'playing');
  if (playingSessions.length > 0) {
    // Keep previously selected playing session unless a different playing session
    // with metadata is explicitly marked as Windows' current session
    if (prev && prev.playbackStatus === 'playing' && hasSessionMetadata(prev)) {
      const systemCurrentCompetitor = playingSessions.find(
        (s) =>
          s.sessionId !== prev.sessionId &&
          s.isSystemCurrent &&
          hasSessionMetadata(s)
      );
      if (!systemCurrentCompetitor) {
        return prev;
      }
      return systemCurrentCompetitor;
    }

    return [...playingSessions].sort(
      (a, b) => scoreSession(b, previousSessionId) - scoreSession(a, previousSessionId)
    )[0];
  }

  // Nothing is actively playing right now: keep previous session sticky if it is paused or changing
  if (
    prev &&
    (prev.playbackStatus === 'paused' || prev.playbackStatus === 'changing') &&
    hasSessionMetadata(prev)
  ) {
    return prev;
  }

  // Ignore completely empty idle/stopped sessions when no track is loaded anywhere
  const ranked = [...usable].sort((a, b) => {
    const scoreDiff = scoreSession(b, previousSessionId) - scoreSession(a, previousSessionId);
    if (scoreDiff !== 0) return scoreDiff;
    return (b.lastUpdatedTimeMs ?? 0) - (a.lastUpdatedTimeMs ?? 0);
  });

  return ranked[0] ?? null;
}
