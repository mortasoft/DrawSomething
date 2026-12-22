import React from 'react';
import { Brush, RefreshCw, Sparkles } from 'lucide-react';
import { RoomStateView } from '@drawsomething/shared';
import { WordChoiceCard } from './WordChoiceCard';
import { soundFX } from '../utils/sound';
import { ChaosRouletteBanner } from './ChaosRouletteBanner';

interface WordPickerOverlayProps {
  state: RoomStateView;
  onPickWord: (normalized: string) => void;
  onReroll: () => void;
}

export const WordPickerOverlay: React.FC<WordPickerOverlayProps> = ({
  state,
  onPickWord,
  onReroll,
}) => {
  const isSpectator = state.meRole === 'spectator';
  const isPrimaryDrawer = state.meRole === 'player' && state.meId === state.drawerId;
  const isCoDrawer =
    state.meRole === 'player' &&
    !isPrimaryDrawer &&
    state.drawerIds.includes(state.meId);
  const drawer = state.players.find((p) => p.id === state.drawerId);
  const roundKey = `${state.roomCode}-${state.currentRound}`;
  const showChaosBanner =
    state.settings.gameMode === 'chaos' && Boolean(state.chaosModifier);

  if (!isPrimaryDrawer) {
    return (
      <div className="arcade-card rounded-3xl p-6 short:p-4 roomy:p-12 max-w-lg w-full mx-auto text-center space-y-5 short:space-y-3 animate-pop-in">
        {showChaosBanner && state.chaosModifier && (
          <ChaosRouletteBanner
            roundKey={roundKey}
            modifierId={state.chaosModifier}
            chaosColors={state.chaosColors}
          />
        )}
        <div className="w-20 h-20 short:w-14 short:h-14 short:rounded-2xl mx-auto rounded-3xl bg-sun border-[3px] border-ink shadow-hard-4 flex items-center justify-center animate-float-slow">
          <Brush className="w-10 h-10 short:w-7 short:h-7 text-ink" />
        </div>
        <div className="space-y-2">
          <h2 className="font-display text-2xl roomy:text-3xl font-bold">
            {isCoDrawer
              ? '¡Te toca dibujar en equipo!'
              : isSpectator
                ? 'Esperando el siguiente dibujo...'
                : '¡Prepárate para adivinar!'}
          </h2>
          <p className="font-bold text-slate-600 text-base">
            <span className="text-coral-dark font-extrabold">
              {drawer?.nickname ?? 'El dibujante'}
            </span>{' '}
            está eligiendo entre 2 palabras para dibujar...
          </p>
        </div>
        <div className="inline-flex short:hidden items-center gap-2 px-4 py-2 rounded-full bg-indigo-50 border-2 border-ink text-xs font-extrabold text-indigo-950">
          {isCoDrawer
            ? 'Modo Colaborativo · Dibujarás junto a tu pareja en el mismo lienzo'
            : isSpectator
              ? 'Modo Espectador · Disfruta el dibujo en vivo'
              : 'Usa el mouse o tu teclado físico cuando aparezcan las fichas'}
        </div>
      </div>
    );
  }

  const choices = state.wordChoices ?? [];
  const extraRerollsRemaining = state.extraWordRerollsRemaining ?? 0;
  const extraRerollsPerPlayer = state.settings.extraWordRerollsPerPlayer ?? 0;
  const canReroll = !state.rerollUsed || extraRerollsRemaining > 0;
  const usingExtraReroll = state.rerollUsed && extraRerollsRemaining > 0;

  return (
    <div className="word-picker arcade-card rounded-3xl p-4 short:p-2.5 roomy:p-8 max-w-2xl w-full mx-auto space-y-3 short:space-y-2 roomy:space-y-6 animate-pop-in">
      <div className="text-center space-y-1.5">
        <div className="inline-flex short:hidden items-center gap-1.5 px-3 py-1 rounded-full bg-coral text-ink border-2 border-ink text-xs font-extrabold uppercase tracking-wider">
          <Sparkles className="w-3.5 h-3.5" /> Tu turno de dibujar
        </div>
        <h2 className="font-display text-xl roomy:text-3xl font-bold">
          Elige una palabra para dibujar
        </h2>
        <p className="hidden roomy:block text-sm font-bold text-slate-600">
          Las palabras difíciles otorgan el doble de puntos base.
        </p>
      </div>

      {showChaosBanner && state.chaosModifier && (
        <ChaosRouletteBanner
          roundKey={roundKey}
          modifierId={state.chaosModifier}
          chaosColors={state.chaosColors}
        />
      )}

      <div className="word-choices grid grid-cols-1 sm:grid-cols-2 gap-3 short:gap-2 roomy:gap-4">
        {choices.map((entry) => (
          <WordChoiceCard
            key={entry.normalized}
            entry={entry}
            onPick={() => {
              soundFX.playConfirm();
              onPickWord(entry.normalized);
            }}
          />
        ))}
      </div>

      <div className="flex flex-col items-center gap-2">
        <button
          type="button"
          disabled={!canReroll}
          onClick={() => {
            if (!canReroll) return;
            soundFX.playReroll();
            onReroll();
          }}
          className="arcade-btn min-h-[44px] px-5 py-2.5 short:py-1.5 rounded-2xl bg-indigo-100 text-ink font-bold text-sm flex items-center gap-2 cursor-pointer disabled:cursor-not-allowed disabled:opacity-55"
        >
          <RefreshCw className="w-4 h-4" />
          {!canReroll
            ? 'Sin cambios de palabra disponibles'
            : usingExtraReroll
              ? `Cambiar palabras (extra: quedan ${extraRerollsRemaining})`
              : 'Cambiar palabras (1 por turno)'}
        </button>
        {extraRerollsPerPlayer > 0 && (
          <div className="inline-flex short:hidden items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 border-2 border-ink text-xs font-extrabold text-emerald-900">
            <RefreshCw className="w-3 h-3" />
            Cambios extra restantes en la partida: {extraRerollsRemaining} /{' '}
            {extraRerollsPerPlayer}
          </div>
        )}
      </div>
    </div>
  );
};
