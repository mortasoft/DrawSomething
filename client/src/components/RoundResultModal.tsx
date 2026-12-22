import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  Bomb,
  ChevronDown,
  Clock,
  Flag,
  PartyPopper,
  Trophy,
} from 'lucide-react';
import {
  CHAOS_MODIFIERS,
  ROUND_RESULT_AUTO_ADVANCE_SEC,
  RoomStateView,
} from '@drawsomething/shared';
import { soundFX } from '../utils/sound';
import { TimelapsePlayer } from './TimelapsePlayer';
import { CelebrationConfetti } from './CelebrationConfetti';
import { WordRevealTiles } from './WordRevealTiles';
import { CountUp } from './CountUp';

interface RoundResultModalProps {
  state: RoomStateView;
  onNextRound: () => void;
}

export const RoundResultModal: React.FC<RoundResultModalProps> = ({
  state,
  onNextRound,
}) => {
  const result = state.lastRoundResult;
  const autoAdvance =
    state.settings.roundResultAutoAdvance !== false &&
    Boolean(state.phaseEndsAt);
  const [countdown, setCountdown] = useState(ROUND_RESULT_AUTO_ADVANCE_SEC);
  // Phones only: the score formulas take the place of the drawing
  const [showDetails, setShowDetails] = useState(false);

  useEffect(() => {
    if (!autoAdvance || !state.phaseEndsAt) {
      setCountdown(0);
      return;
    }
    const update = () => {
      const sec = Math.max(
        0,
        Math.ceil(((state.phaseEndsAt ?? 0) - Date.now()) / 1000)
      );
      setCountdown(sec);
    };
    update();
    const timer = setInterval(update, 150);
    return () => clearInterval(timer);
  }, [state.phaseEndsAt, autoAdvance]);

  if (!result) return null;

  const drawer = state.players.find((p) => p.id === result.drawerId);
  const coDrawer = result.coDrawerId
    ? state.players.find((p) => p.id === result.coDrawerId)
    : null;
  const drawerLabel = coDrawer
    ? `${drawer?.nickname ?? 'Jugador'} & ${coDrawer.nickname}`
    : drawer?.nickname ?? 'Jugador';
  const isFinalRound = state.currentRound >= state.settings.totalRounds;
  const isSpectator = state.meRole === 'spectator';
  const getName = (id: string) =>
    state.players.find((p) => p.id === id)?.nickname ?? 'Jugador';
  const isTurbo = result.chaosModifier === 'speed_turbo';
  const solvedGuesses = result.guesses.filter((g) => g.guessed);
  const avgSpeedBonus = solvedGuesses.length
    ? Math.round(
        solvedGuesses.reduce((sum, g) => sum + g.speedBonus, 0) /
          solvedGuesses.length
      )
    : 0;

  const phoneDetail = showDetails
    ? ''
    : 'max-sm:hidden [@media(max-height:30rem)]:hidden';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="round-result-title"
      className="fixed inset-0 z-40 bg-ink/70 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 overflow-y-auto"
    >
      {result.guessed && (
        <CelebrationConfetti key={result.roundNumber} count={40} />
      )}
      <div className="arcade-card round-result rounded-3xl p-3 sm:p-6 max-w-md w-full text-center flex flex-col gap-2.5 short:gap-2 sm:gap-3 animate-pop-in my-auto">
        {/* Status Banner */}
        <div className="round-result-wide shrink-0 flex flex-wrap items-center justify-center gap-x-3 gap-y-1.5">
          <div
            className={`[@media(max-height:36rem)]:hidden w-10 h-10 sm:w-12 sm:h-12 shrink-0 rounded-xl sm:rounded-2xl border-[3px] border-ink shadow-hard-2 sm:shadow-hard-3 flex items-center justify-center ${result.guessed
                ? 'bg-mint'
                : result.gaveUp
                  ? 'bg-amber-300'
                  : 'bg-coral text-ink'
              }`}
          >
            {result.guessed ? (
              <PartyPopper className="w-5 h-5 sm:w-6 sm:h-6" />
            ) : result.gaveUp ? (
              <Flag className="w-5 h-5 sm:w-6 sm:h-6" />
            ) : (
              <Clock className="w-5 h-5 sm:w-6 sm:h-6" />
            )}
          </div>
          <h2
            id="round-result-title"
            className="font-display text-xl sm:text-3xl font-bold"
          >
            {result.guessed
              ? '¡Palabra Adivinada!'
              : result.gaveUp
                ? 'Turno Rendido'
                : '¡Tiempo Agotado!'}
          </h2>
          {result.chaosModifier && (() => {
            const mod = CHAOS_MODIFIERS.find((m) => m.id === result.chaosModifier);
            return mod ? (
              <div className="basis-full sm:basis-auto flex justify-center">
              <div className="inline-flex items-center gap-1.5 px-3 py-1 short:py-0.5 rounded-full bg-fuchsia-100 border-2 border-ink text-xs font-extrabold text-ink">
                <span>🎲</span>
                <span>{mod.emoji}</span>
                <span>{mod.label}</span>
              </div>
              </div>
            ) : null;
          })()}
        </div>

        {/* Compact Timelapse Preview */}
        {result.operations.length > 0 && (
          <div
            className={`round-result-drawing ${showDetails ? 'max-sm:hidden' : ''}`}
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

        {/* Secret Word Reveal */}
        <div
          className={`shrink-0 px-3 py-2 sm:p-3 rounded-2xl bg-amber-50 border-[3px] border-ink space-y-1.5 ${
            showDetails ? 'short:hidden' : ''
          }`}
        >
          <div className="text-xs font-extrabold uppercase tracking-wider text-slate-600">
            La palabra secreta era ({result.category})
          </div>
          <WordRevealTiles word={result.normalizedWord} />
        </div>

        {/* Points Breakdown */}
        {result.guessed ? (
          <div className="round-result-points shrink-0 space-y-1.5 text-sm font-bold bg-indigo-50/80 px-3 py-2 sm:p-3 rounded-2xl border-2 border-ink">
            <div className={`flex justify-between ${phoneDetail}`}>
              <span>Base de la palabra ({result.difficulty === 'easy' ? 'Fácil' : 'Difícil'})</span>
              <span className="font-display font-bold">+{result.basePoints}</span>
            </div>
              <div
                className={`space-y-1 sm:space-y-1.5 sm:border-t-2 border-indigo-200 sm:pt-1.5 ${
                  showDetails ? 'max-sm:border-t-2 max-sm:pt-1.5' : ''
                }`}
              >
                {result.guesses.map((g, idx) => (
                  <div
                    key={g.playerId}
                    className="flex items-start justify-between gap-2 text-sm sm:text-base"
                  >
                    <div className="flex flex-col min-w-0 gap-0.5">
                      <span className="flex items-center gap-1.5 min-w-0 truncate">
                        {g.guessOrder !== null && result.guesses.length > 1 && (
                          <span className="px-1.5 py-0.5 rounded-md bg-amber-200 border border-ink text-xs font-display font-bold shrink-0">
                            #{g.guessOrder}
                          </span>
                        )}
                        <span className="truncate">{getName(g.playerId)}</span>
                        {g.guessed && g.bombUsed && (
                          <Bomb
                            className="w-3.5 h-3.5 text-amber-700 shrink-0"
                            aria-label="Usó bomba (-25%)"
                          />
                        )}
                      </span>
                      {g.guessed && (
                        <span
                          className={`text-left text-xs font-bold text-slate-600 leading-tight ${phoneDetail}`}
                        >
                          Base {result.basePoints} + velocidad {g.speedBonus}
                          {g.bombUsed ? ' · bomba −25%' : ''}
                          {isTurbo ? ' · turbo ×1.5' : ''}
                          {` · ${g.durationUsedSec}s`}
                        </span>
                      )}
                    </div>
                    {g.guessed ? (
                      <span className="font-display font-bold text-brand-dark shrink-0">
                        +<CountUp value={g.points} delayMs={300 + idx * 150} /> pts
                      </span>
                    ) : (
                      <span className="text-xs font-extrabold text-slate-600 shrink-0">
                        {g.gaveUp ? 'Se rindió' : 'No adivinó'}
                      </span>
                    )}
                  </div>
                ))}
              </div>
              <div className="border-t-2 border-indigo-200 pt-1.5 space-y-0.5">
                <div className="flex justify-between gap-2 text-sm sm:text-base">
                  <span className="min-w-0 text-left break-words">
                    {drawerLabel}{' '}
                    {coDrawer ? '(Dibujaron · cada uno)' : '(Dibujó)'}
                  </span>
                  <span className="font-display font-bold text-coral-dark shrink-0">
                    +<CountUp value={result.drawerPoints} delayMs={300} /> pts
                  </span>
                </div>
                <div
                  className={`text-xs font-bold text-slate-600 leading-tight text-right ${phoneDetail}`}
                >
                  Base {result.basePoints}×0.75 + vel. media {avgSpeedBonus}×0.5 ·
                  aciertos {solvedGuesses.length}/{result.guesses.length}
                  {isTurbo ? ' · turbo ×1.5' : ''}
                  {coDrawer ? ' · repartido entre 2' : ''}
                </div>
                {result.detailMetrics && result.detailBonus > 0 && (
                  <div className="mt-1.5 px-2.5 py-1 sm:py-1.5 rounded-xl bg-emerald-50 border-2 border-ink text-left space-y-1">
                    <div className="flex justify-between gap-2 text-xs font-extrabold text-emerald-900">
                      <span>
                        🎨 Bonus por detalle
                        <span className={phoneDetail}>
                          {' '}
                          ({result.detailMetrics.colorsUsed} colores ·{' '}
                          {result.detailMetrics.strokeCount} trazos ·{' '}
                          {result.detailMetrics.fillCount} rellenos)
                        </span>
                      </span>
                      <span className="font-display font-bold shrink-0">
                        +{result.detailBonus} pts
                        {coDrawer ? ' total' : ''}
                      </span>
                    </div>
                    <div
                      className={`text-xs font-bold text-emerald-800/80 leading-tight ${phoneDetail}`}
                    >
                      Colores +{result.detailMetrics.colorsBonus} (máx. 5) ·
                      Trazos +{result.detailMetrics.strokesBonus} (máx. 20) ·
                      Rellenos +{result.detailMetrics.fillsBonus} (máx. 2)
                      {result.detailMetrics.colorsBonus +
                        result.detailMetrics.strokesBonus +
                        result.detailMetrics.fillsBonus >
                      result.detailBonus
                        ? ` · Tope aplicado: +${result.detailBonus}`
                        : ''}
                      {coDrawer
                        ? ` · Repartido entre 2: +${result.detailBonusPerDrawer} c/u`
                        : ''}
                    </div>
                  </div>
                )}
              </div>
              <button
                type="button"
                aria-expanded={showDetails}
                onClick={() => {
                  soundFX.playButtonClick();
                  setShowDetails((v) => !v);
                }}
                className="sm:hidden w-full min-h-9 flex items-center justify-center gap-1 text-xs font-extrabold text-brand-dark cursor-pointer"
              >
                {showDetails ? 'Ver dibujo' : 'Ver detalle de puntos'}
                <ChevronDown
                  className={`w-4 h-4 ${showDetails ? 'rotate-180' : ''}`}
                />
              </button>
            </div>
            ) : (
            <div className="round-result-points shrink-0 p-3 short:p-2 rounded-2xl bg-slate-100 border-2 border-ink text-sm font-extrabold text-slate-600">
              Ningún jugador sumó puntos en esta ronda.
            </div>
        )}

            {isSpectator ? (
              <div className="round-result-wide shrink-0 w-full py-3 short:py-2 rounded-2xl bg-indigo-50 border-2 border-ink text-indigo-950 font-display font-bold text-sm">
                {autoAdvance
                  ? isFinalRound
                    ? `Mostrando resultados en ${countdown}s...`
                    : `Siguiente turno en ${countdown}s...`
                  : isFinalRound
                    ? 'Esperando a que un jugador muestre los resultados...'
                    : 'Esperando a que un jugador continúe al siguiente turno...'}
              </div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  soundFX.playConfirm();
                  onNextRound();
                }}
                className="round-result-wide arcade-btn shrink-0 w-full min-h-[52px] short:min-h-11 py-3 short:py-2 rounded-2xl bg-sun text-ink font-display font-bold text-lg flex items-center justify-center gap-2 cursor-pointer"
              >
                {isFinalRound ? (
                  <>
                    <Trophy className="w-5 h-5" />
                    {autoAdvance
                      ? `Ver Resultados (${countdown}s)`
                      : 'Ver Resultados'}
                  </>
                ) : (
                  <>
                    {autoAdvance
                      ? `Siguiente turno (${countdown}s)`
                      : 'Siguiente turno'}
                    <ArrowRight className="w-5 h-5" />
                  </>
                )}
              </button>
            )}
          </div>
    </div>
      );
};
