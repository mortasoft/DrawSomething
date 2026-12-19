import {
  DrawOperation,
  DrawingDetailMetrics,
  SCORING,
  WORD_BANK,
  Language,
  WordDifficulty,
  WordEntry,
  computeDrawingDetailMetrics,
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
  detailMetrics: DrawingDetailMetrics | null;
  detailBonus: number;
  points: number;
  durationUsedSec: number;
  durationSec: number;
  operations: DrawOperation[];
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
  detailBonusTotal: number;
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
  operations?: DrawOperation[];
}

export function computeTeamTurnResult({
  turn,
  word,
  outcome,
  elapsedMs,
  durationSec,
  operations = [],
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
  const detailMetrics = computeDrawingDetailMetrics(operations);
  const detailBonus = guessed ? detailMetrics.totalBonus : 0;
  const points = guessed ? basePoints + speedBonus + detailBonus : 0;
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
    detailMetrics,
    detailBonus,
    points,
    durationUsedSec,
    durationSec,
    operations,
  };
}

/**
 * Builds one extra sudden-death round, continuing each team's rotation and
 * keeping strict team alternation. Used when the match ends tied.
 */
export function buildExtraRoundTurns(
  config: TeamBattleConfig,
  existingTurns: TeamBattleTurn[]
): TeamBattleTurn[] {
  const [teamA, teamB] = config.teams;
  const turnsPerTeamPerRound = Math.max(
    teamA.players.length,
    teamB.players.length
  );
  const counts: Record<TeamId, number> = {
    A: existingTurns.filter((turn) => turn.teamId === 'A').length,
    B: existingTurns.filter((turn) => turn.teamId === 'B').length,
  };
  const lastRound = existingTurns.reduce(
    (max, turn) => Math.max(max, turn.round),
    config.totalRounds
  );
  const round = lastRound + 1;
  const extraTurns: TeamBattleTurn[] = [];

  for (let slot = 0; slot < turnsPerTeamPerRound; slot++) {
    for (const team of [teamA, teamB]) {
      const teamTurnCount = counts[team.id];
      const playerIndex = teamTurnCount % team.players.length;
      extraTurns.push({
        index: existingTurns.length + extraTurns.length,
        round,
        slot,
        teamId: team.id,
        playerIndex,
        playerName: team.players[playerIndex],
      });
      counts[team.id] = teamTurnCount + 1;
    }
  }

  return extraTurns;
}

export const TEAM_BATTLE_MATCH_STORAGE_KEY =
  'drawsomething_team_battle_match_v1';
export const TEAM_BATTLE_SETUP_STORAGE_KEY =
  'drawsomething_team_battle_setup_v1';

export type PersistedTeamBattlePhase =
  | 'word_pick'
  | 'drawing'
  | 'result'
  | 'game_over';

export interface PersistedTeamBattleMatch {
  version: 1;
  phase: PersistedTeamBattlePhase;
  config: TeamBattleConfig;
  turns: TeamBattleTurn[];
  turnIndex: number;
  wordChoices: [WordEntry, WordEntry] | null;
  wordRerollUsed: boolean;
  chosenWord: WordEntry | null;
  results: TeamBattleTurnResult[];
  lastResult: TeamBattleTurnResult | null;
  usedWords: string[];
  savedAt: number;
}

function isWordEntryLike(value: unknown): value is WordEntry {
  if (!value || typeof value !== 'object') return false;
  const entry = value as Partial<WordEntry>;
  return (
    typeof entry.word === 'string' &&
    typeof entry.normalized === 'string' &&
    typeof entry.category === 'string' &&
    (entry.difficulty === 'easy' || entry.difficulty === 'hard') &&
    typeof entry.points === 'number'
  );
}

function normalizeStoredResult(value: unknown): TeamBattleTurnResult | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Partial<TeamBattleTurnResult>;
  if (
    typeof raw.turnIndex !== 'number' ||
    typeof raw.round !== 'number' ||
    (raw.teamId !== 'A' && raw.teamId !== 'B') ||
    typeof raw.playerIndex !== 'number' ||
    typeof raw.playerName !== 'string' ||
    typeof raw.word !== 'string' ||
    typeof raw.normalizedWord !== 'string' ||
    typeof raw.category !== 'string' ||
    (raw.difficulty !== 'easy' && raw.difficulty !== 'hard') ||
    typeof raw.guessed !== 'boolean' ||
    typeof raw.points !== 'number' ||
    typeof raw.basePoints !== 'number' ||
    typeof raw.speedBonus !== 'number' ||
    typeof raw.durationUsedSec !== 'number' ||
    typeof raw.durationSec !== 'number'
  ) {
    return null;
  }
  const rawDetail = raw.detailMetrics as Partial<DrawingDetailMetrics> | null | undefined;
  const detailMetrics =
    rawDetail &&
    typeof rawDetail === 'object' &&
    typeof rawDetail.colorsUsed === 'number' &&
    typeof rawDetail.strokeCount === 'number' &&
    typeof rawDetail.fillCount === 'number' &&
    typeof rawDetail.colorsBonus === 'number' &&
    typeof rawDetail.strokesBonus === 'number' &&
    typeof rawDetail.fillsBonus === 'number' &&
    typeof rawDetail.totalBonus === 'number'
      ? (rawDetail as DrawingDetailMetrics)
      : null;

  return {
    ...(raw as TeamBattleTurnResult),
    gaveUp: Boolean(raw.gaveUp),
    timedOut: Boolean(raw.timedOut),
    detailMetrics,
    detailBonus: typeof raw.detailBonus === 'number' ? raw.detailBonus : 0,
    operations: Array.isArray(raw.operations) ? raw.operations : [],
  };
}

export function saveTeamBattleMatch(match: PersistedTeamBattleMatch): void {
  try {
    localStorage.setItem(TEAM_BATTLE_MATCH_STORAGE_KEY, JSON.stringify(match));
  } catch {
    // Ignore storage quota / private mode errors
  }
}

export function loadTeamBattleMatch(): PersistedTeamBattleMatch | null {
  try {
    const rawText = localStorage.getItem(TEAM_BATTLE_MATCH_STORAGE_KEY);
    if (!rawText) return null;
    const raw = JSON.parse(rawText) as Partial<PersistedTeamBattleMatch>;
    if (!raw || raw.version !== 1 || !raw.config) return null;
    const phase = raw.phase;
    if (
      phase !== 'word_pick' &&
      phase !== 'drawing' &&
      phase !== 'result' &&
      phase !== 'game_over'
    ) {
      return null;
    }
    const config = sanitizeTeamBattleConfig(raw.config);
    if (!Array.isArray(raw.turns) || raw.turns.length === 0) return null;
    const turns = raw.turns.filter(
      (turn): turn is TeamBattleTurn =>
        Boolean(turn) &&
        typeof turn.index === 'number' &&
        typeof turn.round === 'number' &&
        (turn.teamId === 'A' || turn.teamId === 'B') &&
        typeof turn.playerIndex === 'number' &&
        typeof turn.playerName === 'string'
    );
    if (turns.length !== raw.turns.length) return null;
    const turnIndex = raw.turnIndex;
    if (
      typeof turnIndex !== 'number' ||
      turnIndex < 0 ||
      turnIndex >= turns.length
    ) {
      return null;
    }
    const results = Array.isArray(raw.results)
      ? raw.results.map(normalizeStoredResult)
      : [];
    if (results.some((result) => result === null)) return null;
    const cleanResults = results as TeamBattleTurnResult[];
    const lastResult = raw.lastResult
      ? normalizeStoredResult(raw.lastResult)
      : null;
    if (raw.lastResult && !lastResult) return null;
    const wordChoices =
      Array.isArray(raw.wordChoices) &&
      raw.wordChoices.length === 2 &&
      isWordEntryLike(raw.wordChoices[0]) &&
      isWordEntryLike(raw.wordChoices[1])
        ? ([raw.wordChoices[0], raw.wordChoices[1]] as [WordEntry, WordEntry])
        : null;
    const chosenWord = isWordEntryLike(raw.chosenWord)
      ? raw.chosenWord
      : null;

    if (phase === 'word_pick' && !wordChoices) return null;
    if (phase === 'drawing' && !chosenWord) return null;
    if (phase === 'result' && !lastResult) return null;
    if (phase === 'game_over' && cleanResults.length === 0) return null;

    return {
      version: 1,
      phase,
      config,
      turns,
      turnIndex,
      wordChoices,
      wordRerollUsed: Boolean(raw.wordRerollUsed),
      chosenWord,
      results: cleanResults,
      lastResult,
      usedWords: Array.isArray(raw.usedWords)
        ? raw.usedWords.filter((word): word is string => typeof word === 'string')
        : [],
      savedAt: typeof raw.savedAt === 'number' ? raw.savedAt : Date.now(),
    };
  } catch {
    return null;
  }
}

export function clearTeamBattleMatch(): void {
  try {
    localStorage.removeItem(TEAM_BATTLE_MATCH_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function saveTeamBattleSetupDraft(config: TeamBattleConfig): void {
  try {
    localStorage.setItem(
      TEAM_BATTLE_SETUP_STORAGE_KEY,
      JSON.stringify(sanitizeTeamBattleConfig(config))
    );
  } catch {
    // Ignore storage errors
  }
}

export function loadTeamBattleSetupDraft(): TeamBattleConfig | null {
  try {
    const rawText = localStorage.getItem(TEAM_BATTLE_SETUP_STORAGE_KEY);
    if (!rawText) return null;
    const raw = JSON.parse(rawText) as TeamBattleConfig;
    if (!raw || !Array.isArray(raw.teams) || raw.teams.length !== 2) {
      return null;
    }
    return sanitizeTeamBattleConfig(raw);
  } catch {
    return null;
  }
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
      detailBonusTotal: teamResults.reduce(
        (sum, r) => sum + (r.detailBonus ?? 0),
        0
      ),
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
