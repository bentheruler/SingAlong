import fs from 'fs';
import path from 'path';

export interface WindowBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface WorkArea {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface PersistedWindowState {
  version: 1;
  overlayBounds: WindowBounds | null;
}

const DEFAULT_WIDTH = 680;
const DEFAULT_HEIGHT = 210;
const MIN_WIDTH = 360;
const MIN_HEIGHT = 130;

export function getDefaultOverlayBounds(primaryWorkArea: WorkArea): WindowBounds {
  const width = Math.min(DEFAULT_WIDTH, Math.max(MIN_WIDTH, primaryWorkArea.width - 40));
  const height = Math.min(DEFAULT_HEIGHT, Math.max(MIN_HEIGHT, primaryWorkArea.height - 40));
  return {
    x: Math.round(primaryWorkArea.x + (primaryWorkArea.width - width) / 2),
    y: Math.round(primaryWorkArea.y + primaryWorkArea.height - height - 40),
    width,
    height,
  };
}

export function validateOverlayBounds(
  saved: WindowBounds | null | undefined,
  workAreas: WorkArea[],
  primaryWorkArea: WorkArea
): WindowBounds {
  if (!saved || !Number.isFinite(saved.x) || !Number.isFinite(saved.y)) {
    return getDefaultOverlayBounds(primaryWorkArea);
  }

  const width = Math.max(MIN_WIDTH, Math.round(saved.width || DEFAULT_WIDTH));
  const height = Math.max(MIN_HEIGHT, Math.round(saved.height || DEFAULT_HEIGHT));

  // Verify at least 80x48px of the saved window intersects an active display work area
  const isVisibleOnAnyDisplay = workAreas.some((area) => {
    const overlapX = Math.min(saved.x + width, area.x + area.width) - Math.max(saved.x, area.x);
    const overlapY = Math.min(saved.y + height, area.y + area.height) - Math.max(saved.y, area.y);
    return overlapX >= 80 && overlapY >= 48;
  });

  if (!isVisibleOnAnyDisplay) {
    return getDefaultOverlayBounds(primaryWorkArea);
  }

  return {
    x: Math.round(saved.x),
    y: Math.round(saved.y),
    width,
    height,
  };
}

export function snapBoundsToWorkArea(
  bounds: WindowBounds,
  workArea: WorkArea,
  thresholdPx = 16
): WindowBounds {
  let { x, y } = bounds;
  const { width, height } = bounds;

  const leftEdge = workArea.x;
  const rightEdge = workArea.x + workArea.width - width;
  const topEdge = workArea.y;
  const bottomEdge = workArea.y + workArea.height - height;

  if (Math.abs(x - leftEdge) <= thresholdPx) x = leftEdge;
  else if (Math.abs(x - rightEdge) <= thresholdPx) x = rightEdge;

  if (Math.abs(y - topEdge) <= thresholdPx) y = topEdge;
  else if (Math.abs(y - bottomEdge) <= thresholdPx) y = bottomEdge;

  return { x: Math.round(x), y: Math.round(y), width, height };
}

export class WindowStateStore {
  private readonly filePath: string;
  private state: PersistedWindowState = { version: 1, overlayBounds: null };
  private loaded = false;

  constructor(filePath: string) {
    this.filePath = filePath;
  }

  public getOverlayBounds(): WindowBounds | null {
    this.ensureLoaded();
    return this.state.overlayBounds;
  }

  public setOverlayBounds(bounds: WindowBounds): void {
    this.ensureLoaded();
    this.state.overlayBounds = {
      x: Math.round(bounds.x),
      y: Math.round(bounds.y),
      width: Math.max(MIN_WIDTH, Math.round(bounds.width)),
      height: Math.max(MIN_HEIGHT, Math.round(bounds.height)),
    };
    this.persistSafe();
  }

  private ensureLoaded(): void {
    if (this.loaded) return;
    this.loaded = true;
    try {
      if (!fs.existsSync(this.filePath)) return;
      const raw = fs.readFileSync(this.filePath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<PersistedWindowState>;
      if (parsed && parsed.version === 1 && parsed.overlayBounds) {
        this.state = {
          version: 1,
          overlayBounds: parsed.overlayBounds,
        };
      }
    } catch {
      this.state = { version: 1, overlayBounds: null };
    }
  }

  private persistSafe(): void {
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      const tmp = `${this.filePath}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.state), 'utf8');
      fs.renameSync(tmp, this.filePath);
    } catch {
      // Best-effort persistence
    }
  }
}
