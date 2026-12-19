import { PlayerInfo, RoundRecord } from '@drawsomething/shared';

export interface PlayerGameStats {
  playerId: string;
  nickname: string;
  score: number;
  guessAttempts: number;
  correctGuesses: number;
  accuracyPct: number;
  guesserPoints: number;
  drawerPoints: number;
  draws: number;
  successfulDraws: number;
  averageGuessSec: number | null;
  fastestGuessSec: number | null;
  bestStreak: number;
}

export interface FastestGuessHighlight {
  playerId: string;
  nickname: string;
  word: string;
  durationSec: number;
  roundNumber: number;
}

export interface GameSummary {
  totalRounds: number;
  guessedRounds: number;
  failedRounds: number;
  successRatePct: number;
  averageGuessSec: number | null;
  totalPointsAwarded: number;
  players: PlayerGameStats[];
  fastestGuess: FastestGuessHighlight | null;
  topGuesser: {
    playerId: string;
    nickname: string;
    correctGuesses: number;
    guessAttempts: number;
    guesserPoints: number;
    averageGuessSec: number | null;
  } | null;
  bestDrawer: {
    playerId: string;
    nickname: string;
    drawerPoints: number;
    draws: number;
    successfulDraws: number;
  } | null;
  bestStreak: {
    playerId: string;
    nickname: string;
    streak: number;
  } | null;
}

interface MutableStats {
  playerId: string;
  nickname: string;
  score: number;
  guessAttempts: number;
  correctGuesses: number;
  guesserPoints: number;
  drawerPoints: number;
  draws: number;
  successfulDraws: number;
  guessTimeSumSec: number;
  fastestGuessSec: number | null;
  bestStreak: number;
}

/**
 * Aggregates final match statistics from the full round history.
 * Works for classic rounds (multiple guessers per round) and also tolerates
 * collaborative rounds with co-drawers.
 */
export function computeGameStats(
  history: RoundRecord[],
  players: PlayerInfo[]
): GameSummary {
  const statsById = new Map<string, MutableStats>();

  const ensureStats = (playerId: string, fallbackName?: string): MutableStats => {
    let stats = statsById.get(playerId);
    if (!stats) {
      const player = players.find((p) => p.id === playerId);
      stats = {
        playerId,
        nickname: player?.nickname ?? fallbackName ?? 'Jugador',
        score: player?.score ?? 0,
        guessAttempts: 0,
        correctGuesses: 0,
        guesserPoints: 0,
        drawerPoints: 0,
        draws: 0,
        successfulDraws: 0,
        guessTimeSumSec: 0,
        fastestGuessSec: null,
        bestStreak: 0,
      };
      statsById.set(playerId, stats);
    }
    return stats;
  };

  for (const player of players) {
    ensureStats(player.id);
  }

  const currentStreak = new Map<string, number>();
  let totalCorrectGuessTimesSec = 0;
  let totalCorrectGuesses = 0;
  let fastestGuess: FastestGuessHighlight | null = null;
  let guessedRounds = 0;

  for (const record of history) {
    if (record.guessed) guessedRounds += 1;

    const drawerIds = Array.from(
      new Set(
        [record.drawerId, record.coDrawerId].filter(
          (id): id is string => typeof id === 'string' && id.length > 0
        )
      )
    );
    for (const drawerId of drawerIds) {
      const stats = ensureStats(drawerId);
      stats.draws += 1;
      stats.drawerPoints += record.drawerPoints;
      if (record.guessed) stats.successfulDraws += 1;
    }

    for (const guess of record.guesses) {
      const stats = ensureStats(guess.playerId);
      stats.guessAttempts += 1;
      if (guess.guessed) {
        stats.correctGuesses += 1;
        stats.guesserPoints += guess.points;
        totalCorrectGuesses += 1;
        totalCorrectGuessTimesSec += guess.durationUsedSec;
        stats.guessTimeSumSec += guess.durationUsedSec;
        if (
          stats.fastestGuessSec === null ||
          guess.durationUsedSec < stats.fastestGuessSec
        ) {
          stats.fastestGuessSec = guess.durationUsedSec;
        }
        if (
          !fastestGuess ||
          guess.durationUsedSec < fastestGuess.durationSec
        ) {
          fastestGuess = {
            playerId: guess.playerId,
            nickname: stats.nickname,
            word: record.word,
            durationSec: guess.durationUsedSec,
            roundNumber: record.roundNumber,
          };
        }
        const nextStreak = (currentStreak.get(guess.playerId) ?? 0) + 1;
        currentStreak.set(guess.playerId, nextStreak);
        if (nextStreak > stats.bestStreak) {
          stats.bestStreak = nextStreak;
        }
      } else {
        currentStreak.set(guess.playerId, 0);
      }
    }
  }

  const playerStats: PlayerGameStats[] = Array.from(statsById.values()).map(
    (stats) => ({
      playerId: stats.playerId,
      nickname: stats.nickname,
      score: stats.score,
      guessAttempts: stats.guessAttempts,
      correctGuesses: stats.correctGuesses,
      accuracyPct:
        stats.guessAttempts > 0
          ? Math.round((stats.correctGuesses / stats.guessAttempts) * 100)
          : 0,
      guesserPoints: stats.guesserPoints,
      drawerPoints: stats.drawerPoints,
      draws: stats.draws,
      successfulDraws: stats.successfulDraws,
      averageGuessSec:
        stats.correctGuesses > 0
          ? Math.round((stats.guessTimeSumSec / stats.correctGuesses) * 10) /
            10
          : null,
      fastestGuessSec: stats.fastestGuessSec,
      bestStreak: stats.bestStreak,
    })
  );

  playerStats.sort(
    (a, b) =>
      b.score - a.score ||
      b.correctGuesses - a.correctGuesses ||
      a.nickname.localeCompare(b.nickname)
  );

  const topGuesserStats = playerStats
    .filter((p) => p.correctGuesses > 0 || p.guesserPoints > 0)
    .sort(
      (a, b) =>
        b.guesserPoints - a.guesserPoints ||
        b.correctGuesses - a.correctGuesses ||
        (a.averageGuessSec ?? Infinity) - (b.averageGuessSec ?? Infinity)
    )[0];

  const bestDrawerStats = playerStats
    .filter((p) => p.draws > 0 && p.drawerPoints > 0)
    .sort(
      (a, b) =>
        b.drawerPoints - a.drawerPoints ||
        b.successfulDraws - a.successfulDraws
    )[0];

  const bestStreakStats = playerStats
    .filter((p) => p.bestStreak > 0)
    .sort((a, b) => b.bestStreak - a.bestStreak)[0];

  return {
    totalRounds: history.length,
    guessedRounds,
    failedRounds: history.length - guessedRounds,
    successRatePct:
      history.length > 0
        ? Math.round((guessedRounds / history.length) * 100)
        : 0,
    averageGuessSec:
      totalCorrectGuesses > 0
        ? Math.round(
            (totalCorrectGuessTimesSec / totalCorrectGuesses) * 10
          ) / 10
        : null,
    totalPointsAwarded: players.reduce((sum, p) => sum + p.score, 0),
    players: playerStats,
    fastestGuess,
    topGuesser: topGuesserStats
      ? {
          playerId: topGuesserStats.playerId,
          nickname: topGuesserStats.nickname,
          correctGuesses: topGuesserStats.correctGuesses,
          guessAttempts: topGuesserStats.guessAttempts,
          guesserPoints: topGuesserStats.guesserPoints,
          averageGuessSec: topGuesserStats.averageGuessSec,
        }
      : null,
    bestDrawer: bestDrawerStats
      ? {
          playerId: bestDrawerStats.playerId,
          nickname: bestDrawerStats.nickname,
          drawerPoints: bestDrawerStats.drawerPoints,
          draws: bestDrawerStats.draws,
          successfulDraws: bestDrawerStats.successfulDraws,
        }
      : null,
    bestStreak: bestStreakStats
      ? {
          playerId: bestStreakStats.playerId,
          nickname: bestStreakStats.nickname,
          streak: bestStreakStats.bestStreak,
        }
      : null,
  };
}
