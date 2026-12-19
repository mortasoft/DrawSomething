import React, { useEffect, useState } from 'react';
import { ArrowRight, Bomb, Clock, Flag, PartyPopper, Trophy } from 'lucide-react';
import {
  CHAOS_MODIFIERS,
  ROUND_RESULT_AUTO_ADVANCE_SEC,
  RoomStateView,
} from '@drawsomething/shared';
import { soundFX } from '../utils/sound';
import { TimelapsePlayer } from './TimelapsePlayer';
import { CelebrationConfetti } from './CelebrationConfetti';
import { WordRevealTiles } from './WordRevealTiles';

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

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="round-result-title"
      className="fixed inset-0 z-40 bg-[#1E1B4B]/70 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
    >
      {result.guessed && (
        <CelebrationConfetti key={result.roundNumber} count={40} />
      )}
      <div className="arcade-card rounded-3xl p-5 sm:p-7 max-w-md w-full text-center space-y-4 animate-pop-in my-auto">
        {/* Status Banner */}
        <div className="space-y-2">
          <div
            className={`w-16 h-16 mx-auto rounded-2xl border-[3px] border-[#1E1B4B] shadow-[0_4px_0_#1E1B4B] flex items-center justify-center ${result.guessed
                ? 'bg-[#06D6A0]'
                : result.gaveUp
                  ? 'bg-amber-300'
                  : 'bg-[#FF4D6D] text-white'
              }`}
          >
            {result.guessed ? (
              <PartyPopper className="w-8 h-8" />
            ) : result.gaveUp ? (
              <Flag className="w-8 h-8" />
            ) : (
              <Clock className="w-8 h-8" />
            )}
          </div>
          <h2
            id="round-result-title"
            className="font-display text-3xl font-bold"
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
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-fuchsia-100 border-2 border-[#1E1B4B] text-xs font-extrabold text-[#1E1B4B]">
                <span>🎲</span>
                <span>{mod.emoji}</span>
                <span>{mod.label}</span>
              </div>
            ) : null;
          })()}
        </div>

        {/* Compact Timelapse Preview */}
        {result.operations.length > 0 && (
          <TimelapsePlayer
            operations={result.operations}
            autoPlay
            loop={false}
            compact
          />
        )}

        {/* Secret Word Reveal */}
        <div className="p-3 sm:p-4 rounded-2xl bg-amber-50 border-[3px] border-[#1E1B4B] space-y-2">
          <div className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
            La palabra secreta era ({result.category})
          </div>
          <WordRevealTiles word={result.normalizedWord} />
        </div>

        {/* Points Breakdown */}
        {result.guessed ? (
          <div className="space-y-2 text-sm font-bold bg-indigo-50/80 p-4 rounded-2xl border-2 border-[#1E1B4B]">
            <div className="flex justify-between">
              <span>Base de la palabra ({result.difficulty === 'easy' ? 'Fácil' : 'Difícil'})</span>
              <span className="font-display font-bold">+{result.basePoints}</span>
            </div>
              <div className="border-t-2 border-indigo-200 pt-2 mt-2 space-y-2">
                {result.guesses.map((g) => (
                  <div
                    key={g.playerId}
                    className="flex items-start justify-between gap-2 text-sm sm:text-base"
                  >
                    <div className="flex flex-col min-w-0 gap-0.5">
                      <span className="flex items-center gap-1.5 min-w-0 truncate">
                        {g.guessOrder !== null && result.guesses.length > 1 && (
                          <span className="px-1.5 py-0.5 rounded-md bg-amber-200 border border-[#1E1B4B] text-xs font-display font-bold shrink-0">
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
                        <span className="text-[10px] font-bold text-slate-500 leading-tight">
                          Base {result.basePoints} + velocidad {g.speedBonus}
                          {g.bombUsed ? ' · bomba −25%' : ''}
                          {isTurbo ? ' · turbo ×1.5' : ''}
                          {` · ${g.durationUsedSec}s`}
                        </span>
                      )}
                    </div>
                    {g.guessed ? (
                      <span className="font-display font-bold text-[#3A86FF] shrink-0">
                        +{g.points} pts
                      </span>
                    ) : (
                      <span className="text-xs font-extrabold text-slate-500 shrink-0">
                        {g.gaveUp ? 'Se rindió' : 'No adivinó'}
                      </span>
                    )}
                  </div>
                ))}
              </div>
              <div className="border-t-2 border-indigo-200 pt-2 mt-2 space-y-0.5">
                <div className="flex justify-between gap-2 text-base">
                  <span>
                    {drawerLabel}{' '}
                    {coDrawer ? '(Dibujaron · cada uno)' : '(Dibujó)'}
                  </span>
                  <span className="font-display font-bold text-[#FF4D6D] shrink-0">
                    +{result.drawerPoints} pts
                  </span>
                </div>
                <div className="text-[10px] font-bold text-slate-500 leading-tight text-right">
                  Base {result.basePoints}×0.75 + vel. media {avgSpeedBonus}×0.5 ·
                  aciertos {solvedGuesses.length}/{result.guesses.length}
                  {isTurbo ? ' · turbo ×1.5' : ''}
                  {coDrawer ? ' · repartido entre 2' : ''}
                </div>
                {result.detailMetrics && result.detailBonus > 0 && (
                  <div className="mt-2 p-2.5 rounded-xl bg-emerald-50 border-2 border-[#1E1B4B] text-left space-y-1">
                    <div className="flex justify-between gap-2 text-xs font-extrabold text-emerald-900">
                      <span>
                        🎨 Bonus por detalle ({result.detailMetrics.colorsUsed}{' '}
                        colores · {result.detailMetrics.strokeCount} trazos ·{' '}
                        {result.detailMetrics.fillCount} rellenos)
                      </span>
                      <span className="font-display font-bold shrink-0">
                        +{result.detailBonus} pts
                        {coDrawer ? ' total' : ''}
                      </span>
                    </div>
                    <div className="text-[10px] font-bold text-emerald-800/80 leading-tight">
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
            </div>
            ) : (
            <div className="p-3 rounded-2xl bg-slate-100 border-2 border-[#1E1B4B] text-sm font-extrabold text-slate-600">
              Ningún jugador sumó puntos en esta ronda.
            </div>
        )}

            {isSpectator ? (
              <div className="w-full py-3 rounded-2xl bg-indigo-50 border-2 border-[#1E1B4B] text-indigo-950 font-display font-bold text-sm">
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
                className="arcade-btn w-full min-h-[52px] py-3.5 rounded-2xl bg-[#FFBE0B] text-[#1E1B4B] font-display font-bold text-lg flex items-center justify-center gap-2 cursor-pointer"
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
