import { DrawOperation, StrokeOperation } from '@drawsomething/shared';
import {
  TeamBattleConfig,
  TeamBattleTurn,
  TeamBattleTurnResult,
} from './teamBattle';

export type TeamBattleBroadcastPhase =
  | 'setup'
  | 'word_pick'
  | 'drawing'
  | 'result'
  | 'game_over';

export interface TeamBattleDrawingBroadcastState {
  operations: DrawOperation[];
  paused: boolean;
  endsAt: number | null;
  remainingMs: number;
  durationMs: number;
}

export interface TeamBattleBroadcastSnapshot {
  phase: TeamBattleBroadcastPhase;
  config: TeamBattleConfig | null;
  turn: TeamBattleTurn | null;
  nextTurn: TeamBattleTurn | null;
  turnNumber: number;
  totalTurns: number;
  /** Results never contain drawing operations to keep broadcasts lightweight. */
  results: TeamBattleTurnResult[];
  lastResult: TeamBattleTurnResult | null;
  drawing: {
    operations: DrawOperation[];
    paused: boolean;
    endsAt: number | null;
    remainingMs: number;
    durationMs: number;
  } | null;
  /** Public info about the secret word while drawing (never the word itself). */
  wordInfo: {
    category: string;
    length: number;
  } | null;
}

export interface TeamBattleLivePayload {
  stroke: StrokeOperation | null;
}

export function stripResultForBroadcast(
  result: TeamBattleTurnResult
): TeamBattleTurnResult {
  return { ...result, operations: [] };
}
