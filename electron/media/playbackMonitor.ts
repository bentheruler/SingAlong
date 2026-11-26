import { RawMediaSession } from './types';

/**
 * Computes current playback position in milliseconds from GSMTC timeline properties.
 * When actively playing, interpolates smoothly from `lastUpdatedTimeMs` (or snapshot
 * arrival timestamp when Windows does not supply a recent timeline update timestamp).
 */
export function computeEffectivePositionMs(
  session: RawMediaSession,
  snapshotReceivedAtMs: number,
  nowMs: number
): number {
  const basePos = Math.max(0, session.positionMs || 0);
  const duration = Math.max(0, session.durationMs || 0);

  if (session.playbackStatus !== 'playing') {
    return duration > 0 ? Math.min(duration, basePos) : basePos;
  }

  // Some media apps report a stale or epoch-zero LastUpdatedTime; fall back to arrival time
  const hasValidAnchor =
    session.lastUpdatedTimeMs !== null &&
    session.lastUpdatedTimeMs > 0 &&
    Math.abs(snapshotReceivedAtMs - session.lastUpdatedTimeMs) < 60 * 60 * 1000;

  const anchorMs = hasValidAnchor ? (session.lastUpdatedTimeMs as number) : snapshotReceivedAtMs;
  const elapsedMs = Math.max(0, nowMs - anchorMs);
  const interpolated = basePos + elapsedMs;

  return duration > 0 ? Math.min(duration, interpolated) : interpolated;
}
