import type { WordDifficulty } from './types.js';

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
