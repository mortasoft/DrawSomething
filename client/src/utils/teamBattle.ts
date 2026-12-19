import {
  SCORING,
  WORD_BANK,
  Language,
  WordDifficulty,
  WordEntry,
  getWordBasePoints,
} from '@drawsomething/shared';

export type TeamId = 'A' | 'B';
export type TeamBattleOutcome = 'correct' | 'gaveUp' | 'timeout';

export interface TeamBattleTeam {
  id: TeamId;
  name: string;
  players: string[];
}

export interface TeamBattleConfig {
  teams: [TeamBattleTeam, TeamBattleTeam];
  totalRounds: number;
  turnDurationSec: number;
  language: Language;
  selectedCategories: string[];
}

export interface TeamBattleTurn {
  index: number;
  round: number;
  slot: number;
  teamId: TeamId;
  playerIndex: number;
  playerName: string;
}

export interface TeamBattleTurnResult {
  turnIndex: number;
  round: number;
  teamId: TeamId;
  playerIndex: number;
  playerName: string;
  word: string;
  normalizedWord: string;
  category: string;
  difficulty: WordDifficulty;
  guessed: boolean;
  gaveUp: boolean;
  timedOut: boolean;
  basePoints: number;
  speedBonus: number;
  points: number;
  durationUsedSec: number;
  durationSec: number;
}

export interface TeamBattlePlayerSummary {
  index: number;
  name: string;
  points: number;
  draws: number;
  correct: number;
}

export interface TeamBattleTeamSummary {
  teamId: TeamId;
  name: string;
  totalPoints: number;
  draws: number;
  correct: number;
  players: TeamBattlePlayerSummary[];
}

export const TEAM_UI: Record<
  TeamId,
  {
    badge: string;
    solidBg: string;
    softBg: string;
    accentText: string;
    accentBorder: string;
    bar: string;
  }
> = {
  A: {
    badge: 'bg-[#FF4D6D] text-white',
    solidBg: 'bg-[#FF4D6D]',
    softBg: 'bg-rose-50',
    accentText: 'text-[#FF4D6D]',
    accentBorder: 'border-[#FF4D6D]',
    bar: 'bg-[#FF4D6D]',
  },
  B: {
    badge: 'bg-[#3A86FF] text-white',
    solidBg: 'bg-[#3A86FF]',
    softBg: 'bg-sky-50',
    accentText: 'text-[#3A86FF]',
    accentBorder: 'border-[#3A86FF]',
    bar: 'bg-[#3A86FF]',
  },
};

export const TEAM_BATTLE_ROUND_OPTIONS = [2, 4, 6, 8] as const;
export const TEAM_BATTLE_DURATION_OPTIONS = [60, 90, 120] as const;
export const TEAM_BATTLE_MIN_PLAYERS = 1;
export const TEAM_BATTLE_MAX_PLAYERS = 5;

export function createDefaultTeamBattleConfig(): TeamBattleConfig {
  return {
    teams: [
      {
        id: 'A',
        name: 'Equipo A',
        players: ['Jugador 1', 'Jugador 2'],
      },
      {
        id: 'B',
        name: 'Equipo B',
        players: ['Jugador 1', 'Jugador 2'],
      },
    ],
    totalRounds: 4,
    turnDurationSec: 90,
    language: 'es',
    selectedCategories: [],
  };
}

export function sanitizeTeamBattleConfig(
  raw: TeamBattleConfig
): TeamBattleConfig {
  const rounds = Number(raw.totalRounds);
  const duration = Number(raw.turnDurationSec);
  const totalRounds = (TEAM_BATTLE_ROUND_OPTIONS as readonly number[]).includes(
    rounds
  )
    ? rounds
    : 4;
  const turnDurationSec = (
    TEAM_BATTLE_DURATION_OPTIONS as readonly number[]
  ).includes(duration)
    ? duration
    : 90;
  const language: Language = raw.language === 'en' ? 'en' : 'es';

  const teams = raw.teams.map((team, teamIdx) => {
    const id: TeamId = teamIdx === 0 ? 'A' : 'B';
    const defaultTeamName = id === 'A' ? 'Equipo A' : 'Equipo B';
    const name = team.name.trim() || defaultTeamName;
    const players = team.players.map((player, idx) => {
      const clean = player.trim();
      return clean.length > 0 ? clean.slice(0, 18) : `Jugador ${idx + 1}`;
    });
    return {
      id,
      name: name.slice(0, 22),
      players:
        players.length > 0 ? players.slice(0, TEAM_BATTLE_MAX_PLAYERS) : ['Jugador 1'],
    };
  }) as [TeamBattleTeam, TeamBattleTeam];

  return {
    teams,
    totalRounds,
    turnDurationSec,
    language,
    selectedCategories: [...raw.selectedCategories],
  };
}

/**
 * Builds the full turn order for a match.
 * Teams strictly alternate every turn and players rotate within their team.
 * Every round both teams play the same amount of turns (the size of the
 * largest roster) so no team is favored when roster sizes differ.
 */
export function buildTurnSchedule(
  config: TeamBattleConfig
): TeamBattleTurn[] {
  const [teamA, teamB] = config.teams;
  const turnsPerTeamPerRound = Math.max(
    teamA.players.length,
    teamB.players.length
  );
  const teamTurnCounts: Record<TeamId, number> = { A: 0, B: 0 };
  const turns: TeamBattleTurn[] = [];

  for (let round = 1; round <= config.totalRounds; round++) {
    for (let slot = 0; slot < turnsPerTeamPerRound; slot++) {
      for (const team of [teamA, teamB]) {
        const teamTurnCount = teamTurnCounts[team.id];
        const playerIndex = teamTurnCount % team.players.length;
        turns.push({
          index: turns.length,
          round,
          slot,
          teamId: team.id,
          playerIndex,
          playerName: team.players[playerIndex],
        });
        teamTurnCounts[team.id] = teamTurnCount + 1;
      }
    }
  }

  return turns;
}

function pickFromPool(
  pool: WordEntry[],
  usedNormalized: Set<string>,
  excludeNormalized?: Set<string>
): WordEntry {
  const freshAndAllowed = pool.filter(
    (entry) =>
      !usedNormalized.has(entry.normalized) &&
      !excludeNormalized?.has(entry.normalized)
  );
  if (freshAndAllowed.length > 0) {
    return freshAndAllowed[Math.floor(Math.random() * freshAndAllowed.length)];
  }

  const fresh = pool.filter((entry) => !usedNormalized.has(entry.normalized));
  if (fresh.length > 0) {
    return fresh[Math.floor(Math.random() * fresh.length)];
  }

  const allowed = pool.filter(
    (entry) => !excludeNormalized?.has(entry.normalized)
  );
  const source = allowed.length > 0 ? allowed : pool;
  return source[Math.floor(Math.random() * source.length)];
}

/**
 * Picks a local word pair (one easy, one hard) from the shared built-in word
 * bank, filtered by the configured language and categories.
 */
export function pickTeamWordChoices(
  language: Language,
  selectedCategories: string[],
  usedNormalized: Set<string>
): [WordEntry, WordEntry] {
  const bank = WORD_BANK[language];
  const selected = new Set(
    selectedCategories.map((category) =>
      category.trim().toLocaleLowerCase(language)
    )
  );

  const filterByCategories = (pool: WordEntry[]) => {
    if (selected.size === 0) return pool;
    const filtered = pool.filter((entry) =>
      selected.has(entry.category.toLocaleLowerCase(language))
    );
    return filtered.length > 0 ? filtered : pool;
  };

  const easyPool = filterByCategories(bank.easy);
  const hardPool = filterByCategories(bank.hard);

  const easy = pickFromPool(easyPool, usedNormalized);
  const excludeForHard = new Set<string>([easy.normalized]);
  const hard = pickFromPool(hardPool, usedNormalized, excludeForHard);

  return [easy, hard];
}

export interface ComputeTurnResultInput {
  turn: TeamBattleTurn;
  word: WordEntry;
  outcome: TeamBattleOutcome;
  elapsedMs: number;
  durationSec: number;
}

export function computeTeamTurnResult({
  turn,
  word,
  outcome,
  elapsedMs,
  durationSec,
}: ComputeTurnResultInput): TeamBattleTurnResult {
  const durationMs = Math.max(1, durationSec * 1000);
  const clampedElapsed = Math.max(0, Math.min(durationMs, elapsedMs));
  const remainingMs =
    outcome === 'timeout'
      ? 0
      : Math.max(0, durationMs - clampedElapsed);
  const guessed = outcome === 'correct';
  const basePoints = getWordBasePoints(word.difficulty);
  const speedBonus = guessed
    ? Math.round(
        Math.max(0, Math.min(1, remainingMs / durationMs)) *
          SCORING.maxSpeedBonus
      )
    : 0;
  const points = guessed ? basePoints + speedBonus : 0;
  const durationUsedSec =
    outcome === 'timeout'
      ? durationSec
      : Math.min(durationSec, Math.max(0, Math.round(clampedElapsed / 1000)));

  return {
    turnIndex: turn.index,
    round: turn.round,
    teamId: turn.teamId,
    playerIndex: turn.playerIndex,
    playerName: turn.playerName,
    word: word.word,
    normalizedWord: word.normalized,
    category: word.category,
    difficulty: word.difficulty,
    guessed,
    gaveUp: outcome === 'gaveUp',
    timedOut: outcome === 'timeout',
    basePoints,
    speedBonus,
    points,
    durationUsedSec,
    durationSec,
  };
}

export function summarizeTeamBattle(
  config: TeamBattleConfig,
  results: TeamBattleTurnResult[]
): Record<TeamId, TeamBattleTeamSummary> {
  const buildTeamSummary = (team: TeamBattleTeam): TeamBattleTeamSummary => {
    const teamResults = results.filter((result) => result.teamId === team.id);
    const players: TeamBattlePlayerSummary[] = team.players.map(
      (name, index) => {
        const playerResults = teamResults.filter(
          (result) => result.playerIndex === index
        );
        return {
          index,
          name,
          points: playerResults.reduce((sum, r) => sum + r.points, 0),
          draws: playerResults.length,
          correct: playerResults.filter((r) => r.guessed).length,
        };
      }
    );
    return {
      teamId: team.id,
      name: team.name,
      totalPoints: teamResults.reduce((sum, r) => sum + r.points, 0),
      draws: teamResults.length,
      correct: teamResults.filter((r) => r.guessed).length,
      players,
    };
  };

  return {
    A: buildTeamSummary(config.teams[0]),
    B: buildTeamSummary(config.teams[1]),
  };
}
