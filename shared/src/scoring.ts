import type {
  DrawOperation,
  DrawingDetailMetrics,
  WordDifficulty,
} from './types.js';

/**
 * Central scoring configuration so server logic, UI breakdown and tests
 * always share the same numbers.
 */
export const SCORING = {
  easyWordPoints: 100,
  hardWordPoints: 200,
  maxSpeedBonus: 100,
  bombMultiplier: 0.75,
  turboMultiplier: 1.5,
  drawerBaseWeight: 0.75,
  drawerSpeedWeight: 0.5,
  drawerBaseRatioFactor: 0.6,
  drawerSolveRatioFactor: 0.4,
} as const;

export const DETAIL_BONUS_CONFIG = {
  pointsPerColor: 8,
  maxColors: 5,
  pointsPerStroke: 2,
  maxStrokes: 20,
  pointsPerFill: 10,
  maxFills: 2,
  maxTotal: 80,
} as const;

function normalizeColorKey(color: string): string {
  const clean = color.trim().toUpperCase();
  if (/^#[0-9A-F]{3}$/.test(clean)) {
    return `#${clean[1]}${clean[1]}${clean[2]}${clean[2]}${clean[3]}${clean[3]}`;
  }
  return clean;
}

/**
 * Measures drawing detail for the artistic bonus:
 * - Counts only operations after the last "clear".
 * - Ignores eraser strokes.
 * - Counts distinct non-white colors used in strokes and fills.
 * - Rewards colors, strokes and fill operations, with individual caps and a
 *   global cap (see DETAIL_BONUS_CONFIG).
 */
export function computeDrawingDetailMetrics(
  operations: DrawOperation[]
): DrawingDetailMetrics {
  let startIndex = 0;
  for (let i = operations.length - 1; i >= 0; i--) {
    if (operations[i].type === 'clear') {
      startIndex = i + 1;
      break;
    }
  }

  const colors = new Set<string>();
  let strokeCount = 0;
  let fillCount = 0;

  for (let i = startIndex; i < operations.length; i++) {
    const op = operations[i];
    if (op.type === 'stroke') {
      if (op.tool === 'eraser') continue;
      strokeCount += 1;
      const color = normalizeColorKey(op.color);
      if (color && color !== '#FFFFFF') colors.add(color);
    } else if (op.type === 'fill') {
      fillCount += 1;
      const color = normalizeColorKey(op.color);
      if (color && color !== '#FFFFFF') colors.add(color);
    }
  }

  const colorsUsed = colors.size;
  const colorsBonus =
    Math.min(colorsUsed, DETAIL_BONUS_CONFIG.maxColors) *
    DETAIL_BONUS_CONFIG.pointsPerColor;
  const strokesBonus =
    Math.min(strokeCount, DETAIL_BONUS_CONFIG.maxStrokes) *
    DETAIL_BONUS_CONFIG.pointsPerStroke;
  const fillsBonus =
    Math.min(fillCount, DETAIL_BONUS_CONFIG.maxFills) *
    DETAIL_BONUS_CONFIG.pointsPerFill;
  const totalBonus = Math.min(
    DETAIL_BONUS_CONFIG.maxTotal,
    colorsBonus + strokesBonus + fillsBonus
  );

  return {
    colorsUsed,
    strokeCount,
    fillCount,
    colorsBonus,
    strokesBonus,
    fillsBonus,
    totalBonus,
  };
}

export function getWordBasePoints(difficulty: WordDifficulty): number {
  return difficulty === 'easy'
    ? SCORING.easyWordPoints
    : SCORING.hardWordPoints;
}

export interface GuesserScoreInput {
  basePoints: number;
  remainingMs: number;
  totalDurationMs: number;
  bombUsed: boolean;
  speedTurbo: boolean;
}

export interface GuesserScoreResult {
  speedBonus: number;
  points: number;
}

export function computeGuesserScore({
  basePoints,
  remainingMs,
  totalDurationMs,
  bombUsed,
  speedTurbo,
}: GuesserScoreInput): GuesserScoreResult {
  const remainingRatio =
    totalDurationMs > 0
      ? Math.max(0, Math.min(1, remainingMs / totalDurationMs))
      : 0;
  const speedBonus = Math.round(remainingRatio * SCORING.maxSpeedBonus);
  const bombMultiplier = bombUsed ? SCORING.bombMultiplier : 1;
  const turboMultiplier = speedTurbo ? SCORING.turboMultiplier : 1;
  const points = Math.round(
    (basePoints + speedBonus) * bombMultiplier * turboMultiplier
  );
  return { speedBonus, points };
}

export interface DrawerScoreInput {
  basePoints: number;
  solvedSpeedBonuses: number[];
  totalGuessers: number;
  speedTurbo: boolean;
  drawerCount?: number;
}

/**
 * Returns the points awarded to EACH drawer (co-drawers split the pool).
 */
export function computeDrawerPoints({
  basePoints,
  solvedSpeedBonuses,
  totalGuessers,
  speedTurbo,
  drawerCount = 1,
}: DrawerScoreInput): number {
  const solvedCount = solvedSpeedBonuses.length;
  if (solvedCount === 0 || basePoints <= 0) return 0;

  const avgSpeedBonus =
    solvedSpeedBonuses.reduce((sum, bonus) => sum + bonus, 0) / solvedCount;
  const solveRatio = Math.min(1, solvedCount / Math.max(1, totalGuessers));
  const turboMultiplier = speedTurbo ? SCORING.turboMultiplier : 1;

  const totalPool =
    (basePoints * SCORING.drawerBaseWeight +
      avgSpeedBonus * SCORING.drawerSpeedWeight) *
    (SCORING.drawerBaseRatioFactor +
      SCORING.drawerSolveRatioFactor * solveRatio) *
    turboMultiplier;

  const drawers = Math.max(1, drawerCount);
  return Math.round(totalPool / drawers);
}
