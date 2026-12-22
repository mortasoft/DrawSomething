import {
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  DrawOperation,
  Point,
  StrokePointsPayload,
  StrokeStartPayload,
  StrokeToolType,
} from '@drawsomething/shared';

/**
 * Validation and rate limiting for everything that arrives over Socket.IO.
 * Client payloads are untrusted: TypeScript types say nothing about them.
 */

export const MAX_POINTS_PER_STROKE = 40_000;
const MAX_LIVE_POINTS_PER_BATCH = 2_000;
const MAX_OPERATION_ID_LEN = 64;
const MAX_BRUSH_SIZE = 64;
const MAX_TOKEN_LEN = 128;
const MAX_TEXT_LEN = 200;

const COLOR_RE = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;
const STROKE_TOOLS: readonly StrokeToolType[] = [
  'pencil',
  'pen',
  'marker',
  'spray',
  'calligraphy',
  'eraser',
];

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Returns a bounded string, or the fallback when the value is not a string. */
export function asText(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value.slice(0, MAX_TEXT_LEN) : fallback;
}

/** Returns the trimmed session token, or '' when it is missing or malformed. */
export function asToken(value: unknown): string {
  if (typeof value !== 'string' || value.length > MAX_TOKEN_LEN) return '';
  return value.trim();
}

export function asFiniteNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function sanitizePoint(raw: unknown): Point | null {
  if (!isPlainObject(raw)) return null;
  const { x, y, p } = raw;
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  const point: Point = {
    x: clamp(x as number, 0, CANVAS_WIDTH),
    y: clamp(y as number, 0, CANVAS_HEIGHT),
  };
  if (Number.isFinite(p)) point.p = clamp(p as number, 0, 1);
  return point;
}

function sanitizePoints(raw: unknown, max: number): Point[] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > max) return null;
  const points: Point[] = [];
  for (const item of raw) {
    const point = sanitizePoint(item);
    if (!point) return null;
    points.push(point);
  }
  return points;
}

function sanitizeOperationId(raw: unknown): string | null {
  return typeof raw === 'string' &&
    raw.length > 0 &&
    raw.length <= MAX_OPERATION_ID_LEN
    ? raw
    : null;
}

function sanitizeStrokeStyle(raw: Record<string, unknown>) {
  const id = sanitizeOperationId(raw.id);
  if (!id) return null;
  if (!STROKE_TOOLS.includes(raw.tool as StrokeToolType)) return null;
  if (typeof raw.color !== 'string' || !COLOR_RE.test(raw.color)) return null;
  if (!Number.isFinite(raw.size)) return null;
  return {
    id,
    tool: raw.tool as StrokeToolType,
    color: raw.color,
    size: clamp(raw.size as number, 1, MAX_BRUSH_SIZE),
    seed: asFiniteNumber(raw.seed, 0) >>> 0,
  };
}

/** Rebuilds an operation from known fields only; returns null if malformed. */
export function sanitizeOperation(raw: unknown): DrawOperation | null {
  if (!isPlainObject(raw)) return null;
  if (raw.type === 'stroke') {
    const style = sanitizeStrokeStyle(raw);
    const points = sanitizePoints(raw.points, MAX_POINTS_PER_STROKE);
    return style && points ? { ...style, type: 'stroke', points } : null;
  }
  const id = sanitizeOperationId(raw.id);
  if (!id) return null;
  if (raw.type === 'clear') return { id, type: 'clear' };
  if (raw.type === 'fill') {
    const point = sanitizePoint(raw);
    if (!point || typeof raw.color !== 'string' || !COLOR_RE.test(raw.color)) {
      return null;
    }
    return { id, type: 'fill', x: point.x, y: point.y, color: raw.color };
  }
  return null;
}

export function sanitizeOperations(raw: unknown, max: number): DrawOperation[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .slice(0, max)
    .map(sanitizeOperation)
    .filter((op): op is DrawOperation => op !== null);
}

export function sanitizeStrokeStart(
  raw: Record<string, unknown>
): StrokeStartPayload | null {
  const style = sanitizeStrokeStyle(raw);
  const point = sanitizePoint(raw.point);
  return style && point ? { ...style, point } : null;
}

export function sanitizeStrokePoints(
  raw: Record<string, unknown>
): StrokePointsPayload | null {
  const id = sanitizeOperationId(raw.id);
  const points = sanitizePoints(raw.points, MAX_LIVE_POINTS_PER_BATCH);
  return id && points ? { id, points } : null;
}

/** Token bucket: allows bursts up to `capacity`, refilled continuously. */
export class TokenBucket {
  private tokens: number;
  private updatedAt = Date.now();

  constructor(
    private readonly capacity: number,
    private readonly refillPerSec: number
  ) {
    this.tokens = capacity;
  }

  public take(cost = 1): boolean {
    const now = Date.now();
    const elapsedSec = Math.max(0, now - this.updatedAt) / 1000;
    this.tokens = Math.min(
      this.capacity,
      this.tokens + elapsedSec * this.refillPerSec
    );
    this.updatedAt = now;
    if (this.tokens < cost) return false;
    this.tokens -= cost;
    return true;
  }
}

/** Fixed-window counter per key (e.g. IP). Expired windows are pruned. */
export class WindowLimiter {
  private readonly windows = new Map<string, { count: number; start: number }>();
  private lastPruneAt = Date.now();

  constructor(
    private readonly max: number,
    private readonly windowMs: number
  ) {}

  public take(key: string): boolean {
    const now = Date.now();
    if (now - this.lastPruneAt > this.windowMs) {
      this.lastPruneAt = now;
      for (const [k, w] of this.windows) {
        if (now - w.start > this.windowMs) this.windows.delete(k);
      }
    }
    const current = this.windows.get(key);
    if (!current || now - current.start > this.windowMs) {
      this.windows.set(key, { count: 1, start: now });
      return true;
    }
    if (current.count >= this.max) return false;
    current.count += 1;
    return true;
  }
}
