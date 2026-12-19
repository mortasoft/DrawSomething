import React, { useMemo } from 'react';
import { Clock, Flame, Palette, Sparkles, Target, Trophy, Zap } from 'lucide-react';
import { PlayerInfo, RoundRecord } from '@drawsomething/shared';
import { computeGameStats } from '../utils/gameStats';

interface GameSummaryStatsProps {
  history: RoundRecord[];
  players: PlayerInfo[];
}

export const GameSummaryStats: React.FC<GameSummaryStatsProps> = ({
  history,
  players,
}) => {
  const stats = useMemo(
    () => computeGameStats(history, players),
    [history, players]
  );

  if (history.length === 0) return null;

  const highlights: Array<{
    key: string;
    icon: React.ReactNode;
    title: string;
    main: string;
    detail: string;
  }> = [];

  if (stats.fastestGuess) {
    highlights.push({
      key: 'fastest',
      icon: <Zap className="w-4 h-4 text-amber-600" />,
      title: 'Adivinanza más rápida',
      main: `${stats.fastestGuess.nickname} · ${stats.fastestGuess.word}`,
      detail: `${stats.fastestGuess.durationSec}s · Ronda ${stats.fastestGuess.roundNumber}`,
    });
  }
  if (stats.topGuesser) {
    highlights.push({
      key: 'top-guesser',
      icon: <Target className="w-4 h-4 text-[#3A86FF]" />,
      title: 'Mejor adivinador',
      main: stats.topGuesser.nickname,
      detail: `${stats.topGuesser.guesserPoints} pts · ${stats.topGuesser.correctGuesses}/${stats.topGuesser.guessAttempts} aciertos${
        stats.topGuesser.averageGuessSec !== null
          ? ` · media ${stats.topGuesser.averageGuessSec}s`
          : ''
      }`,
    });
  }
  if (stats.bestDrawer) {
    highlights.push({
      key: 'best-drawer',
      icon: <Palette className="w-4 h-4 text-[#FF4D6D]" />,
      title: 'Mejor dibujante',
      main: stats.bestDrawer.nickname,
      detail: `${stats.bestDrawer.drawerPoints} pts · ${stats.bestDrawer.successfulDraws}/${stats.bestDrawer.draws} dibujos resueltos`,
    });
  }
  if (stats.bestStreak && stats.bestStreak.streak > 1) {
    highlights.push({
      key: 'best-streak',
      icon: <Flame className="w-4 h-4 text-orange-500" />,
      title: 'Mejor racha',
      main: stats.bestStreak.nickname,
      detail: `${stats.bestStreak.streak} aciertos consecutivos`,
    });
  }

  return (
    <section
      aria-label="Estadísticas y resumen de la partida"
      className="space-y-3"
    >
      <h2 className="font-display text-2xl sm:text-3xl font-bold text-white drop-shadow-[0_3px_0_#1E1B4B] flex items-center gap-2">
        <Sparkles className="w-6 h-6 text-[#FFBE0B]" />
        Resumen y estadísticas
      </h2>

      <div className="arcade-card rounded-3xl p-4 sm:p-6 bg-white space-y-4">
        {/* Global stats */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <div className="rounded-2xl border-2 border-[#1E1B4B] bg-indigo-50 p-3 text-center">
            <div className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
              Dibujos
            </div>
            <div className="font-display font-bold text-2xl text-[#1E1B4B]">
              {stats.totalRounds}
            </div>
          </div>
          <div className="rounded-2xl border-2 border-[#1E1B4B] bg-emerald-50 p-3 text-center">
            <div className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
              Aciertos
            </div>
            <div className="font-display font-bold text-2xl text-[#1E1B4B]">
              {stats.successRatePct}%
            </div>
            <div className="text-[10px] font-extrabold text-slate-500">
              {stats.guessedRounds}/{stats.totalRounds}
            </div>
          </div>
          <div className="rounded-2xl border-2 border-[#1E1B4B] bg-amber-50 p-3 text-center">
            <div className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
              Tiempo medio
            </div>
            <div className="font-display font-bold text-2xl text-[#1E1B4B] inline-flex items-center gap-1">
              <Clock className="w-4 h-4" />
              {stats.averageGuessSec !== null
                ? `${stats.averageGuessSec}s`
                : '—'}
            </div>
          </div>
          <div className="rounded-2xl border-2 border-[#1E1B4B] bg-sky-50 p-3 text-center">
            <div className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
              Puntos repartidos
            </div>
            <div className="font-display font-bold text-2xl text-[#1E1B4B] inline-flex items-center gap-1">
              <Trophy className="w-4 h-4 text-amber-500" />
              {stats.totalPointsAwarded}
            </div>
          </div>
        </div>

        {/* Highlights */}
        {highlights.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {highlights.map((item) => (
              <div
                key={item.key}
                className="rounded-2xl border-2 border-[#1E1B4B] bg-slate-50 p-3 flex items-start gap-2.5"
              >
                <div className="w-8 h-8 shrink-0 rounded-xl bg-white border-2 border-[#1E1B4B] flex items-center justify-center">
                  {item.icon}
                </div>
                <div className="min-w-0">
                  <div className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                    {item.title}
                  </div>
                  <div className="font-display font-bold text-base text-[#1E1B4B] truncate">
                    {item.main}
                  </div>
                  <div className="text-[11px] font-extrabold text-slate-600">
                    {item.detail}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Per-player breakdown */}
        <div className="space-y-2">
          <h3 className="font-display text-lg font-bold text-[#1E1B4B]">
            Rendimiento por jugador
          </h3>
          <div className="space-y-1.5">
            {stats.players.map((player, idx) => (
              <div
                key={player.playerId}
                className="rounded-2xl border-2 border-[#1E1B4B] bg-white p-3 flex flex-col lg:flex-row lg:items-center gap-2 lg:gap-3"
              >
                <div className="flex items-center gap-2 min-w-[160px]">
                  <span className="w-7 h-7 shrink-0 rounded-lg bg-[#FFBE0B] border-2 border-[#1E1B4B] flex items-center justify-center font-display font-bold text-xs">
                    #{idx + 1}
                  </span>
                  <div className="min-w-0">
                    <div className="font-display font-bold text-base text-[#1E1B4B] truncate">
                      {player.nickname}
                    </div>
                    <div className="text-[10px] font-extrabold text-slate-500">
                      {player.score} pts totales
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5 text-[11px] font-extrabold text-[#1E1B4B]">
                  <span className="px-2 py-1 rounded-lg bg-white border-2 border-[#1E1B4B]">
                    🎯 {player.correctGuesses}/{player.guessAttempts} aciertos (
                    {player.accuracyPct}%)
                  </span>
                  <span className="px-2 py-1 rounded-lg bg-sky-50 border-2 border-[#1E1B4B]">
                    🔎 +{player.guesserPoints} adivinando
                  </span>
                  <span className="px-2 py-1 rounded-lg bg-amber-50 border-2 border-[#1E1B4B]">
                    🎨 +{player.drawerPoints} dibujando (
                    {player.successfulDraws}/{player.draws})
                  </span>
                  {player.averageGuessSec !== null && (
                    <span className="px-2 py-1 rounded-lg bg-white border-2 border-[#1E1B4B]">
                      ⚡ media {player.averageGuessSec}s
                    </span>
                  )}
                  {player.bestStreak > 1 && (
                    <span className="px-2 py-1 rounded-lg bg-orange-50 border-2 border-[#1E1B4B]">
                      🔥 racha ×{player.bestStreak}
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
};
