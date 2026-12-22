import React from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Clock,
  Film,
  Flag,
  PartyPopper,
  Sparkles,
  Star,
  Swords,
  Trophy,
} from 'lucide-react';
import { soundFX } from '../utils/sound';
import { CelebrationConfetti } from './CelebrationConfetti';
import { TimelapsePlayer } from './TimelapsePlayer';
import { WordRevealTiles } from './WordRevealTiles';
import {
  TEAM_UI,
  TeamBattleConfig,
  TeamBattleTeamSummary,
  TeamBattleTurn,
  TeamBattleTurnResult,
  summarizeTeamBattle,
} from '../utils/teamBattle';

interface TeamBattleScoreboardProps {
  config: TeamBattleConfig;
  result: TeamBattleTurnResult;
  results: TeamBattleTurnResult[];
  nextTurn: TeamBattleTurn | null;
  turnNumber: number;
  totalTurns: number;
  onNext: () => void;
  onExit: () => void;
  audioControls?: React.ReactNode;
  broadcastButton?: React.ReactNode;
}

export const TeamBattleScoreboard: React.FC<TeamBattleScoreboardProps> = ({
  config,
  result,
  results,
  nextTurn,
  turnNumber,
  totalTurns,
  onNext,
  onExit,
  audioControls,
  broadcastButton,
}) => {
  const summaries = summarizeTeamBattle(config, results);
  const team = config.teams.find((t) => t.id === result.teamId)!;
  const ui = TEAM_UI[result.teamId];
  const nextTeam = nextTurn
    ? config.teams.find((t) => t.id === nextTurn.teamId)!
    : null;
  const isFinal = nextTurn === null;
  const isTied =
    summaries.A.totalPoints === summaries.B.totalPoints;
  const needsTiebreak = isFinal && isTied;
  const isTiebreakRound = result.round > config.totalRounds;
  const roundLabel = isTiebreakRound
    ? `Muerte súbita · Desempate ${result.round - config.totalRounds}`
    : `Ronda ${result.round}/${config.totalRounds}`;

  return (
    <div className="min-h-[100dvh] w-full max-w-5xl mx-auto p-3 sm:p-6 flex flex-col gap-3 sm:gap-4 relative">
      {result.guessed && <CelebrationConfetti key={result.turnIndex} count={44} />}
      {/* Top bar */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#FFBE0B] border-2 border-[#1E1B4B] shadow-[0_3px_0_#1E1B4B] text-xs font-extrabold uppercase tracking-wider text-[#1E1B4B]">
            <Sparkles className="w-3.5 h-3.5" />
            Marcador
          </span>
          {isTiebreakRound && (
            <span className="px-3 py-1.5 rounded-full bg-[#8338EC] text-white border-2 border-[#1E1B4B] text-xs font-extrabold">
              ⚡ Desempate
            </span>
          )}
          <span className="px-3 py-1.5 rounded-full bg-white border-2 border-[#1E1B4B] text-xs font-extrabold text-[#1E1B4B]">
            {roundLabel} · Dibujo {turnNumber}/{totalTurns}
          </span>
        </div>
        <div className="flex items-center gap-2 flex-wrap justify-end">
          {broadcastButton}
          {audioControls}
          <button
            type="button"
            onClick={() => {
              soundFX.playBack();
              onExit();
            }}
            className="arcade-btn min-h-[44px] px-3 py-2 rounded-xl bg-white text-[#1E1B4B] font-display font-bold text-xs sm:text-sm cursor-pointer"
          >
            Salir
          </button>
        </div>
      </div>

      <h1 className="font-display text-2xl sm:text-4xl font-bold text-white text-center drop-shadow-[0_4px_0_#1E1B4B]">
        Así va la batalla
      </h1>

      {/* Drawing result */}
      <div
        role="status"
        aria-live="polite"
        className="arcade-card rounded-3xl p-5 sm:p-7 bg-white text-center space-y-4 animate-pop-in"
      >
        <div className="space-y-2">
          <div
            className={`w-16 h-16 mx-auto rounded-2xl border-[3px] border-[#1E1B4B] shadow-[0_4px_0_#1E1B4B] flex items-center justify-center ${
              result.guessed
                ? 'bg-[#06D6A0]'
                : result.gaveUp
                  ? 'bg-amber-300'
                  : 'bg-[#FF4D6D] text-white'
            }`}
          >
            {result.guessed ? (
              <PartyPopper className="w-8 h-8 text-[#1E1B4B]" />
            ) : result.gaveUp ? (
              <Flag className="w-8 h-8 text-[#1E1B4B]" />
            ) : (
              <Clock className="w-8 h-8" />
            )}
          </div>
          <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#1E1B4B]">
            {result.guessed
              ? '¡Palabra Adivinada!'
              : result.gaveUp
                ? 'Se Rindieron'
                : '¡Tiempo Agotado!'}
          </h2>
          <div className="flex flex-wrap items-center justify-center gap-2 text-xs sm:text-sm font-extrabold text-slate-600">
            <span
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full border-2 border-[#1E1B4B] ${ui.badge}`}
            >
              <Swords className="w-3.5 h-3.5" />
              {team.name}
            </span>
            <span>
              Dibujó <strong className="text-[#1E1B4B]">{result.playerName}</strong>
            </span>
          </div>
        </div>

        {/* Secret word reveal */}
        <div className="p-3 sm:p-4 rounded-2xl bg-amber-50 border-[3px] border-[#1E1B4B] space-y-2">
          <div className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
            La palabra era ({result.category})
          </div>
          <WordRevealTiles word={result.word} />
          <div className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-white border-2 border-[#1E1B4B] text-[11px] font-extrabold uppercase">
            <Star className="w-3 h-3 fill-amber-400 text-[#1E1B4B]" />
            {result.difficulty === 'easy' ? 'Fácil' : 'Difícil'}
          </div>
        </div>

        {/* Drawing timelapse */}
        {result.operations.length > 0 && (
          <div className="max-w-md mx-auto w-full space-y-1.5">
            <div className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500 inline-flex items-center gap-1">
              <Film className="w-3.5 h-3.5" />
              Timelapse del dibujo
            </div>
            <TimelapsePlayer
              operations={result.operations}
              autoPlay
              loop={false}
              compact
            />
          </div>
        )}

        {/* Points breakdown */}
        {result.guessed ? (
          <div className="space-y-2 text-sm font-bold bg-indigo-50/80 p-4 rounded-2xl border-2 border-[#1E1B4B] max-w-md mx-auto">
            <div className="flex justify-between gap-2">
              <span>
                Base de la palabra (
                {result.difficulty === 'easy' ? 'Fácil' : 'Difícil'})
              </span>
              <span className="font-display font-bold">
                +{result.basePoints}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span>
                Bonus por velocidad ({result.durationUsedSec}s de{' '}
                {result.durationSec}s)
              </span>
              <span className="font-display font-bold">
                +{result.speedBonus}
              </span>
            </div>
            {result.detailMetrics && result.detailBonus > 0 && (
              <>
                <div className="flex justify-between gap-2">
                  <span>
                    🎨 Bonus por detalle ({result.detailMetrics.colorsUsed}{' '}
                    colores · {result.detailMetrics.strokeCount} trazos ·{' '}
                    {result.detailMetrics.fillCount} rellenos)
                  </span>
                  <span className="font-display font-bold text-emerald-700">
                    +{result.detailBonus}
                  </span>
                </div>
                <div className="text-[10px] font-bold text-slate-500 leading-tight text-right">
                  Colores +{result.detailMetrics.colorsBonus} (máx. 5) · Trazos +
                  {result.detailMetrics.strokesBonus} (máx. 20) · Rellenos +
                  {result.detailMetrics.fillsBonus} (máx. 2)
                  {result.detailMetrics.colorsBonus +
                    result.detailMetrics.strokesBonus +
                    result.detailMetrics.fillsBonus >
                  result.detailBonus
                    ? ` · Tope aplicado: +${result.detailBonus}`
                    : ''}
                </div>
              </>
            )}
            <div className="border-t-2 border-indigo-200 pt-2 mt-2 flex justify-between gap-2 items-center text-base">
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                Total para {team.name}
              </span>
              <span className={`font-display font-bold text-xl ${ui.accentText}`}>
                +{result.points} pts
              </span>
            </div>
          </div>
        ) : (
          <div className="p-3.5 rounded-2xl bg-slate-100 border-2 border-[#1E1B4B] text-sm font-extrabold text-slate-600 max-w-md mx-auto">
            {result.gaveUp
              ? 'Se rindieron antes de terminar el tiempo.'
              : 'El tiempo se agotó sin acertar.'}{' '}
            0 puntos para {team.name}.
          </div>
        )}
      </div>

      {/* Team scoreboard */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
        {([config.teams[0], config.teams[1]] as const).map((teamItem) => {
          const summary: TeamBattleTeamSummary = summaries[teamItem.id];
          const teamUi = TEAM_UI[teamItem.id];
          const isNext = nextTurn?.teamId === teamItem.id;
          const isCurrent = result.teamId === teamItem.id;
          return (
            <div
              key={teamItem.id}
              className={`arcade-card rounded-3xl p-4 sm:p-5 space-y-3 ${teamUi.softBg} ${
                isNext ? 'ring-4 ring-[#FFBE0B] shadow-[0_6px_0_#1E1B4B]' : ''
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className={`w-9 h-9 shrink-0 rounded-xl border-[3px] border-[#1E1B4B] flex items-center justify-center font-display font-bold text-sm shadow-[0_2px_0_#1E1B4B] ${teamUi.badge}`}
                  >
                    {teamItem.id}
                  </span>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-display font-bold text-base sm:text-lg text-[#1E1B4B] truncate">
                        {teamItem.name}
                      </span>
                      {isNext && (
                        <span className="px-1.5 py-0.5 rounded-full bg-[#FFBE0B] border-2 border-[#1E1B4B] text-[9px] font-extrabold uppercase">
                          Sigue
                        </span>
                      )}
                      {isCurrent && (
                        <span className="px-1.5 py-0.5 rounded-full bg-white border-2 border-[#1E1B4B] text-[9px] font-extrabold uppercase">
                          Último
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] font-extrabold text-slate-500">
                      {summary.correct}/{summary.draws} aciertos
                      {summary.detailBonusTotal > 0
                        ? ` · 🎨 +${summary.detailBonusTotal} detalle`
                        : ''}
                    </div>
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div className="font-display font-bold text-2xl sm:text-3xl leading-none text-[#1E1B4B]">
                    {summary.totalPoints}
                  </div>
                  <div className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                    puntos
                  </div>
                </div>
              </div>

              <div className="space-y-1.5">
                {summary.players.map((player) => {
                  const wasDrawer =
                    isCurrent && player.index === result.playerIndex;
                  return (
                    <div
                      key={player.index}
                      className={`flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white border-2 ${
                        wasDrawer
                          ? 'border-[#FFBE0B] shadow-[0_2px_0_#FFBE0B]'
                          : 'border-[#1E1B4B]'
                      }`}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <span
                          className={`w-6 h-6 shrink-0 rounded-md border-2 border-[#1E1B4B] flex items-center justify-center text-[11px] font-extrabold ${teamUi.softBg} ${teamUi.accentText}`}
                        >
                          {player.index + 1}
                        </span>
                        <span className="truncate font-bold text-sm text-[#1E1B4B]">
                          {player.name}
                        </span>
                        {wasDrawer && (
                          <span className="px-1.5 py-0.5 rounded-md bg-[#FFBE0B] border border-[#1E1B4B] text-[9px] font-extrabold uppercase shrink-0">
                            Dibujó
                          </span>
                        )}
                      </span>
                      <span className="font-display font-bold text-sm text-[#1E1B4B] shrink-0">
                        {player.points} pts
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      {/* Next turn */}
      <div className="arcade-card rounded-3xl p-4 sm:p-5 bg-white flex flex-col sm:flex-row items-center justify-between gap-3">
        <div className="text-center sm:text-left space-y-1">
          <div className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
            {needsTiebreak
              ? 'Empate · Muerte súbita'
              : isFinal
                ? 'Fin de los dibujos'
                : 'Próximo turno'}
          </div>
          {needsTiebreak ? (
            <div className="font-display text-xl sm:text-2xl font-bold text-[#1E1B4B]">
              ¡Empate {summaries.A.totalPoints} —{' '}
              {summaries.B.totalPoints}! Se jugará una ronda de desempate
            </div>
          ) : nextTurn && nextTeam ? (
            <div className="font-display text-xl sm:text-2xl font-bold text-[#1E1B4B]">
              {nextTeam.name} · Dibuja{' '}
              <span className={TEAM_UI[nextTurn.teamId].accentText}>
                {nextTurn.playerName}
              </span>
            </div>
          ) : (
            <div className="font-display text-xl sm:text-2xl font-bold text-[#1E1B4B]">
              ¡Último dibujo completado!
            </div>
          )}
          <div className="text-xs font-bold text-slate-500">
            {needsTiebreak
              ? 'Ambos equipos tendrán los mismos turnos en la ronda extra; si siguen empatados se jugará otra.'
              : nextTurn
                ? `${
                    nextTurn.round > config.totalRounds
                      ? `Muerte súbita · Desempate ${
                          nextTurn.round - config.totalRounds
                        }`
                      : `Ronda ${nextTurn.round}/${config.totalRounds}`
                  } · Dibujo ${turnNumber + 1}/${totalTurns}`
                : 'Descubre al equipo ganador y el resumen de la batalla'}
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            soundFX.playConfirm();
            onNext();
          }}
          className="arcade-btn w-full sm:w-auto min-h-[52px] px-6 py-3.5 rounded-2xl bg-[#FFBE0B] text-[#1E1B4B] font-display font-bold text-lg flex items-center justify-center gap-2 cursor-pointer shrink-0"
        >
          {needsTiebreak ? (
            <>
              <Swords className="w-5 h-5" />
              Jugar desempate
            </>
          ) : isFinal ? (
            <>
              <Trophy className="w-5 h-5" />
              Ver resultado final
            </>
          ) : (
            <>
              Siguiente turno
              <ArrowRight className="w-5 h-5" />
            </>
          )}
        </button>
      </div>
    </div>
  );
};
