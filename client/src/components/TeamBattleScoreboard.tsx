import React, { useState } from 'react';
import {
  ArrowRight,
  Brush,
  CheckCircle2,
  Clock,
  Flag,
  PartyPopper,
  Sparkles,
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
import { CountUp } from './CountUp';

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

type ResultTab = 'drawing' | 'points' | 'teams';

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
  const hasDrawing = result.operations.length > 0;
  // Small screens show one panel at a time; larger ones show everything
  const [tab, setTab] = useState<ResultTab>(hasDrawing ? 'drawing' : 'points');
  const tabs: { id: ResultTab; label: string }[] = [
    ...(hasDrawing ? [{ id: 'drawing' as const, label: 'Dibujo' }] : []),
    { id: 'points', label: 'Puntos' },
    { id: 'teams', label: 'Equipos' },
  ];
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

  const renderPlayers = (teamId: 'A' | 'B') =>
    summaries[teamId].players.map((player) => {
      const wasDrawer =
        result.teamId === teamId && player.index === result.playerIndex;
      return (
        <div
          key={player.index}
          title={wasDrawer ? `${player.name} dibujó este turno` : undefined}
          className={`flex items-center justify-between gap-1.5 px-2 py-0.5 sm:py-1.5 compact:py-0.5 rounded-lg border-2 border-ink text-xs sm:text-sm compact:text-xs min-w-0 ${
            wasDrawer ? 'bg-sun' : 'bg-white'
          }`}
        >
          <span className="flex items-center gap-1 min-w-0 font-bold text-ink">
            {wasDrawer && (
              <Brush className="w-3.5 h-3.5 shrink-0" aria-label="Dibujó" />
            )}
            <span className="truncate">{player.name}</span>
          </span>
          <span className="font-display font-bold text-ink shrink-0">
            {player.points}
          </span>
        </div>
      );
    });

  return (
    <div className="team-result min-h-[100dvh] w-full max-w-5xl mx-auto p-3 sm:p-6 flex flex-col gap-3 sm:gap-4 relative">
      {result.guessed && <CelebrationConfetti key={result.turnIndex} count={44} />}
      {/* Top bar */}
      <div className="team-result-top flex items-center justify-between gap-2 flex-wrap">
        <div className="flex max-sm:hidden items-center gap-2 flex-wrap">
          <span className="inline-flex compact:hidden items-center gap-1.5 px-3 py-1.5 rounded-full bg-sun border-2 border-ink shadow-hard-3 text-xs font-extrabold uppercase tracking-wider text-ink">
            <Sparkles className="w-3.5 h-3.5" />
            Marcador
          </span>
          {isTiebreakRound && (
            <span className="px-3 py-1.5 rounded-full bg-grape text-white border-2 border-ink text-xs font-extrabold">
              ⚡ Desempate
            </span>
          )}
          <span className="px-3 py-1.5 rounded-full bg-white border-2 border-ink text-xs font-extrabold text-ink">
            {roundLabel} · Dibujo {turnNumber}/{totalTurns}
          </span>
        </div>
        <div className="flex items-center gap-2 max-sm:w-full justify-end">
          {broadcastButton}
          {audioControls}
          <button
            type="button"
            onClick={() => {
              soundFX.playBack();
              onExit();
            }}
            className="arcade-btn min-h-[44px] px-3 py-2 rounded-xl bg-white text-ink font-display font-bold text-xs sm:text-sm cursor-pointer max-sm:order-first max-sm:mr-auto"
          >
            Salir
          </button>
        </div>
      </div>

      <h1 className="team-result-title font-display text-2xl sm:text-4xl font-bold text-white text-center drop-shadow-[0_4px_0_var(--color-ink)]">
        Así va la batalla
      </h1>

      {/* Drawing result */}
      <div
        role="status"
        aria-live="polite"
        className="team-result-card arcade-card rounded-3xl p-5 bg-white text-center animate-pop-in"
      >
        <div className="team-result-head flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1">
          <div
            className={`w-8 h-8 sm:w-11 sm:h-11 compact:w-7 compact:h-7 shrink-0 rounded-lg sm:rounded-xl border-2 sm:border-[3px] border-ink shadow-hard-2 flex items-center justify-center ${
              result.guessed
                ? 'bg-mint'
                : result.gaveUp
                  ? 'bg-amber-300'
                  : 'bg-coral text-ink'
            }`}
          >
            {result.guessed ? (
              <PartyPopper className="w-4 h-4 sm:w-6 sm:h-6 compact:w-4 compact:h-4 text-ink" />
            ) : result.gaveUp ? (
              <Flag className="w-4 h-4 sm:w-6 sm:h-6 compact:w-4 compact:h-4 text-ink" />
            ) : (
              <Clock className="w-4 h-4 sm:w-6 sm:h-6 compact:w-4 compact:h-4" />
            )}
          </div>
          <h2 className="font-display text-xl sm:text-2xl compact:text-lg font-bold text-ink">
            {result.guessed
              ? '¡Palabra Adivinada!'
              : result.gaveUp
                ? 'Se Rindieron'
                : '¡Tiempo Agotado!'}
          </h2>
          <div className="basis-full flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-xs sm:text-sm compact:text-xs font-extrabold text-slate-600">
            <span
              className={`inline-flex items-center gap-1 px-2.5 py-1 compact:py-0 rounded-full border-2 border-ink ${ui.badge}`}
            >
              <Swords className="w-3.5 h-3.5" />
              {team.name}
            </span>
            <span>
              Dibujó <strong className="text-ink">{result.playerName}</strong>
            </span>
          </div>
        </div>

        {/* Secret word reveal */}
        <div className="team-result-word px-3 py-1.5 sm:py-2 rounded-2xl bg-amber-50 border-[3px] border-ink space-y-1.5">
          <div className="team-result-word-label text-xs font-extrabold uppercase tracking-wider text-slate-600">
            {result.category} ·{' '}
            {result.difficulty === 'easy' ? 'Fácil' : 'Difícil'}
          </div>
          <WordRevealTiles word={result.word} />
        </div>

        {/* One panel at a time on small screens */}
        <div
          role="group"
          aria-label="Qué mostrar"
          className="team-result-tabs hidden compact:flex rounded-xl border-2 border-ink overflow-hidden"
        >
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              aria-pressed={tab === t.id}
              onClick={() => {
                soundFX.playOptionSelect();
                setTab(t.id);
              }}
              className={`flex-1 min-h-9 font-display font-bold text-xs text-ink cursor-pointer ${
                tab === t.id ? 'bg-sun' : 'bg-white'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Drawing timelapse */}
        {hasDrawing && (
          <div
            className={`team-result-drawing ${tab === 'drawing' ? '' : 'compact:hidden'}`}
          >
            <div className="round-result-drawing-fit">
              <TimelapsePlayer
                operations={result.operations}
                autoPlay
                loop={false}
                compact
              />
            </div>
          </div>
        )}

        {/* Players, small screens only: the team cards list them elsewhere */}
        <div
          className={`team-result-panel hidden ${tab === 'teams' ? 'compact:grid' : ''} grid-cols-2 gap-2 content-center`}
        >
          {(['A', 'B'] as const).map((id) => (
            <div key={id} className="space-y-1 min-w-0">
              {renderPlayers(id)}
            </div>
          ))}
        </div>

        {/* Points breakdown */}
        {result.guessed ? (
          <div
            className={`team-result-panel team-result-points space-y-1.5 compact:space-y-0.5 text-sm compact:text-xs text-left font-bold bg-indigo-50/80 p-3 compact:py-1.5 rounded-2xl border-2 border-ink ${
              tab === 'points' ? '' : 'compact:hidden'
            }`}
          >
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
                    🎨 Bonus por detalle
                    <span className="team-result-formula">
                      {' '}
                      ({result.detailMetrics.colorsUsed} colores ·{' '}
                      {result.detailMetrics.strokeCount} trazos ·{' '}
                      {result.detailMetrics.fillCount} rellenos)
                    </span>
                  </span>
                  <span className="font-display font-bold text-emerald-700">
                    +{result.detailBonus}
                  </span>
                </div>
                <div className="team-result-formula text-xs font-bold text-slate-600 leading-tight text-right">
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
            <div className="border-t-2 border-indigo-200 pt-1.5 flex justify-between gap-2 items-center text-base compact:text-sm">
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                Total para {team.name}
              </span>
              <span className={`font-display font-bold text-xl compact:text-base shrink-0 ${ui.accentText}`}>
                +<CountUp value={result.points} delayMs={300} /> pts
              </span>
            </div>
          </div>
        ) : (
          <div
            className={`team-result-panel team-result-points p-3 rounded-2xl bg-slate-100 border-2 border-ink text-sm font-extrabold text-slate-600 ${
              tab === 'points' ? '' : 'compact:hidden'
            }`}
          >
            {result.gaveUp
              ? 'Se rindieron antes de terminar el tiempo.'
              : 'El tiempo se agotó sin acertar.'}{' '}
            0 puntos para {team.name}.
          </div>
        )}
      </div>

      {/* Team scoreboard */}
      <div className="team-result-teams grid grid-cols-2 gap-3 compact:gap-2 sm:gap-4">
        {([config.teams[0], config.teams[1]] as const).map((teamItem) => {
          const summary: TeamBattleTeamSummary = summaries[teamItem.id];
          const teamUi = TEAM_UI[teamItem.id];
          const isNext = nextTurn?.teamId === teamItem.id;
          const isCurrent = result.teamId === teamItem.id;
          return (
            <div
              key={teamItem.id}
              className={`arcade-card rounded-2xl sm:rounded-3xl compact:rounded-2xl p-3 sm:p-4 compact:px-2 compact:py-1 space-y-2 ${teamUi.softBg} ${
                isNext
                  ? 'ring-4 compact:ring-0 ring-sun shadow-hard-6 compact:shadow-hard-3'
                  : 'compact:shadow-hard-3'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className={`w-9 h-9 compact:w-7 compact:h-7 shrink-0 rounded-xl compact:rounded-lg border-[3px] compact:border-2 border-ink flex items-center justify-center font-display font-bold text-sm shadow-hard-2 ${teamUi.badge}`}
                  >
                    {teamItem.id}
                  </span>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="font-display font-bold text-base sm:text-lg compact:text-sm text-ink truncate">
                        {teamItem.name}
                      </span>
                      {isNext && (
                        <span className="compact:hidden px-1.5 py-0.5 rounded-full bg-sun border-2 border-ink text-xs font-extrabold uppercase">
                          Sigue
                        </span>
                      )}
                      {isCurrent && (
                        <span className="compact:hidden px-1.5 py-0.5 rounded-full bg-white border-2 border-ink text-xs font-extrabold uppercase">
                          Último
                        </span>
                      )}
                    </div>
                    <div className="compact:hidden text-xs font-extrabold text-slate-600">
                      {summary.correct}/{summary.draws} aciertos
                      {summary.detailBonusTotal > 0
                        ? ` · 🎨 +${summary.detailBonusTotal} detalle`
                        : ''}
                    </div>
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div className="font-display font-bold text-2xl compact:text-lg leading-none text-ink">
                    <CountUp
                      value={summary.totalPoints}
                      from={summary.totalPoints - (isCurrent ? result.points : 0)}
                      delayMs={600}
                    />
                  </div>
                  <div className="compact:hidden text-xs font-extrabold uppercase tracking-wider text-slate-600">
                    puntos
                  </div>
                </div>
              </div>

              <div className="compact:hidden grid grid-cols-2 gap-1.5">
                {renderPlayers(teamItem.id)}
              </div>
            </div>
          );
        })}
      </div>

      {/* Next turn */}
      <div className="team-result-next arcade-card rounded-2xl sm:rounded-3xl p-2.5 sm:px-5 sm:py-3 compact:p-2 bg-white flex flex-col sm:flex-row items-center justify-between gap-2 sm:gap-3">
        <div className="text-center sm:text-left min-w-0">
          <div className="compact:hidden text-xs font-extrabold uppercase tracking-wider text-slate-600">
            {needsTiebreak
              ? 'Empate · Muerte súbita'
              : isFinal
                ? 'Fin de los dibujos'
                : 'Próximo turno'}
          </div>
          {needsTiebreak ? (
            <div className="font-display text-xl compact:text-sm font-bold text-ink">
              ¡Empate {summaries.A.totalPoints} —{' '}
              {summaries.B.totalPoints}! Se jugará una ronda de desempate
            </div>
          ) : nextTurn && nextTeam ? (
            <div className="font-display text-xl compact:text-sm font-bold text-ink">
              {nextTeam.name} · Dibuja{' '}
              <span className={TEAM_UI[nextTurn.teamId].accentText}>
                {nextTurn.playerName}
              </span>
            </div>
          ) : (
            <div className="font-display text-xl compact:text-sm font-bold text-ink">
              ¡Último dibujo completado!
            </div>
          )}
          <div className="text-xs font-bold text-slate-600 short:hidden">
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
          className="arcade-btn w-full sm:w-auto min-h-[52px] compact:min-h-11 px-6 py-3 compact:py-1.5 rounded-2xl bg-sun text-ink font-display font-bold text-lg flex items-center justify-center gap-2 cursor-pointer shrink-0"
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
