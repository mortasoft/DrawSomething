import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  Clock,
  Home,
  MessageCircle,
  Pause,
  Play,
  RotateCcw,
  SkipForward,
  Sparkles,
  UserPlus,
} from 'lucide-react';
import {
  MAX_PLAYERS,
  REMATCH_DELAY_SEC,
  RoomStateView,
} from '@drawsomething/shared';
import { soundFX } from '../utils/sound';
import { AudioControls } from './AudioControls';
import { PlayerAvatarBadge } from './PlayerAvatarBadge';
import { TimelapsePlayer } from './TimelapsePlayer';

interface TelephoneAlbumViewProps {
  state: RoomStateView;
  onNavigateAlbum: (chainIndex: number, visibleSteps: number) => void;
  onRematch: () => void;
  onSwitchToPlayer?: () => void;
  onLeave: () => void;
  musicEnabled: boolean;
  musicVolume: number;
  sfxMuted: boolean;
  onToggleMusic: () => void;
  onChangeMusicVolume: (volume: number) => void;
  onToggleSfx: () => void;
}

export const TelephoneAlbumView: React.FC<TelephoneAlbumViewProps> = ({
  state,
  onNavigateAlbum,
  onRematch,
  onSwitchToPlayer,
  onLeave,
  musicEnabled,
  musicVolume,
  sfxMuted,
  onToggleMusic,
  onChangeMusicVolume,
  onToggleSfx,
}) => {
  const isSpectator = state.meRole === 'spectator';
  const chains = state.telephoneChains;
  const album = state.telephoneAlbum ?? { chainIndex: 0, visibleSteps: 1 };
  const currentChain = chains[album.chainIndex] ?? chains[0];

  const [countdown, setCountdown] = useState(REMATCH_DELAY_SEC);
  const [autoAdvance, setAutoAdvance] = useState(false);

  useEffect(() => {
    const update = () => {
      if (!state.phaseEndsAt) {
        setCountdown(0);
        return;
      }
      setCountdown(
        Math.max(0, Math.ceil((state.phaseEndsAt - Date.now()) / 1000))
      );
    };
    update();
    const timer = setInterval(update, 150);
    return () => clearInterval(timer);
  }, [state.phaseEndsAt]);

  useEffect(() => {
    if (!autoAdvance || isSpectator || !currentChain) return;
    const timer = setInterval(() => {
      if (album.visibleSteps < currentChain.steps.length) {
        onNavigateAlbum(album.chainIndex, album.visibleSteps + 1);
      } else if (album.chainIndex < chains.length - 1) {
        onNavigateAlbum(album.chainIndex + 1, 1);
      } else {
        setAutoAdvance(false);
      }
    }, 3500);
    return () => clearInterval(timer);
  }, [
    autoAdvance,
    isSpectator,
    album.chainIndex,
    album.visibleSteps,
    currentChain,
    chains.length,
    onNavigateAlbum,
  ]);

  const getPlayer = (id: string) => state.players.find((p) => p.id === id);
  const rematchLocked = countdown > 0;
  const rematchDisabled = state.players.length < 2 || rematchLocked;

  const visibleSteps = currentChain
    ? currentChain.steps.slice(0, album.visibleSteps)
    : [];
  const allStepsVisible =
    currentChain && album.visibleSteps >= currentChain.steps.length;
  const firstStep = currentChain?.steps[0];
  const lastStep = currentChain?.steps[currentChain.steps.length - 1];

  return (
    <div className="min-h-screen p-4 py-8 max-w-4xl mx-auto space-y-6">
      {/* Top bar */}
      <div className="flex items-center justify-between gap-2">
        <div className="font-display text-3xl font-bold text-white drop-shadow-[0_3px_0_#1E1B4B]">
          Dibuja<span className="text-[#FFBE0B]">Ya!</span>
        </div>
        <AudioControls
          compact
          musicEnabled={musicEnabled}
          musicVolume={musicVolume}
          sfxMuted={sfxMuted}
          onToggleMusic={onToggleMusic}
          onChangeMusicVolume={onChangeMusicVolume}
          onToggleSfx={onToggleSfx}
        />
      </div>

      {/* Album Header */}
      <div className="arcade-card rounded-3xl p-5 sm:p-6 space-y-4 bg-gradient-to-b from-amber-50 to-white">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-xs font-extrabold uppercase tracking-widest text-[#8338EC]">
              📞 Teléfono Descompuesto
            </div>
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#1E1B4B]">
              Álbum Animado de Cadenas
            </h1>
            <span className="inline-flex items-center gap-1 mt-1.5 px-2.5 py-0.5 rounded-full bg-indigo-100 border-2 border-[#1E1B4B] text-[10px] font-extrabold uppercase text-indigo-900">
              Modo cooperativo · sin puntuación
            </span>
          </div>

          {!isSpectator && currentChain && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  soundFX.playOptionSelect();
                  setAutoAdvance((v) => !v);
                }}
                className={`arcade-btn px-3 py-2 rounded-xl font-extrabold text-xs flex items-center gap-1.5 cursor-pointer ${
                  autoAdvance
                    ? 'bg-[#FF4D6D] text-white'
                    : 'bg-indigo-100 text-[#1E1B4B]'
                }`}
              >
                {autoAdvance ? (
                  <>
                    <Pause className="w-3.5 h-3.5" /> Pausar auto
                  </>
                ) : (
                  <>
                    <Play className="w-3.5 h-3.5 fill-current" /> Auto-reproducir
                  </>
                )}
              </button>

              {!allStepsVisible ? (
                <button
                  type="button"
                  onClick={() => {
                    soundFX.playConfirm();
                    onNavigateAlbum(album.chainIndex, album.visibleSteps + 1);
                  }}
                  className="arcade-btn px-3.5 py-2 rounded-xl bg-[#FFBE0B] text-[#1E1B4B] font-display font-bold text-xs flex items-center gap-1.5 cursor-pointer"
                >
                  Siguiente paso <ArrowRight className="w-3.5 h-3.5" />
                </button>
              ) : album.chainIndex < chains.length - 1 ? (
                <button
                  type="button"
                  onClick={() => {
                    soundFX.playConfirm();
                    onNavigateAlbum(album.chainIndex + 1, 1);
                  }}
                  className="arcade-btn px-3.5 py-2 rounded-xl bg-[#06D6A0] text-[#1E1B4B] font-display font-bold text-xs flex items-center gap-1.5 cursor-pointer"
                >
                  Siguiente cadena <SkipForward className="w-3.5 h-3.5" />
                </button>
              ) : null}

              {!allStepsVisible && (
                <button
                  type="button"
                  onClick={() => {
                    soundFX.playOptionSelect();
                    onNavigateAlbum(
                      album.chainIndex,
                      currentChain.steps.length
                    );
                  }}
                  className="arcade-btn px-3 py-2 rounded-xl bg-slate-100 text-slate-700 font-extrabold text-xs cursor-pointer"
                >
                  Mostrar todo
                </button>
              )}
            </div>
          )}
        </div>

        {/* Chain Selector Tabs */}
        <div className="flex flex-wrap gap-2">
          {chains.map((chain, idx) => {
            const owner = getPlayer(chain.ownerId);
            const active = idx === album.chainIndex;
            return (
              <button
                key={chain.chainId}
                type="button"
                disabled={isSpectator}
                onClick={() => {
                  soundFX.playOptionSelect();
                  onNavigateAlbum(idx, 1);
                }}
                className={`px-3 py-1.5 rounded-xl border-2 border-[#1E1B4B] font-extrabold text-xs flex items-center gap-1.5 transition-colors ${
                  active
                    ? 'bg-[#FFBE0B] text-[#1E1B4B]'
                    : 'bg-white text-slate-700'
                } ${isSpectator ? 'cursor-default' : 'cursor-pointer hover:bg-amber-100'}`}
              >
                <PlayerAvatarBadge
                  nickname={owner?.nickname ?? 'Jugador'}
                  avatarColor={owner?.avatarColor ?? '#3A86FF'}
                  avatar={owner?.avatar}
                  size="xs"
                />
                <span>Cadena de {owner?.nickname ?? `Jugador ${idx + 1}`}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Animated Chain Timeline */}
      {currentChain && (
        <div className="space-y-4">
          {visibleSteps.map((step) => {
            const author = getPlayer(step.authorId);
            return (
              <div
                key={`${currentChain.chainId}-${step.stepIndex}`}
                className="arcade-card-sm rounded-3xl p-4 sm:p-5 space-y-3 bg-white animate-pop-in"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <PlayerAvatarBadge
                      nickname={author?.nickname ?? 'Jugador'}
                      avatarColor={author?.avatarColor ?? '#3A86FF'}
                      avatar={author?.avatar}
                      size="sm"
                    />
                    <span className="font-display font-bold text-base text-[#1E1B4B]">
                      {author?.nickname ?? 'Jugador'}
                    </span>
                  </div>
                  <span
                    className={`px-2.5 py-0.5 rounded-full border-2 border-[#1E1B4B] font-extrabold text-[11px] uppercase ${
                      step.kind === 'prompt'
                        ? 'bg-[#FFBE0B]'
                        : step.kind === 'draw'
                          ? 'bg-[#3A86FF] text-white'
                          : 'bg-[#06D6A0]'
                    }`}
                  >
                    {step.kind === 'prompt'
                      ? 'Frase inicial'
                      : step.kind === 'draw'
                        ? 'Dibujo'
                        : 'Adivinanza'}
                  </span>
                </div>

                {step.kind === 'draw' ? (
                  <TimelapsePlayer
                    operations={step.operations ?? []}
                    autoPlay
                    loop={false}
                    downloadFilename={`dibujaya-telefono-c${album.chainIndex + 1}-p${step.stepIndex + 1}.png`}
                  />
                ) : (
                  <div className="p-4 rounded-2xl bg-indigo-50 border-2 border-[#1E1B4B] flex items-center gap-3">
                    <MessageCircle className="w-5 h-5 text-[#8338EC] shrink-0" />
                    <span className="font-display font-bold text-xl sm:text-2xl text-[#1E1B4B]">
                      &ldquo;{step.text}&rdquo;
                    </span>
                  </div>
                )}
              </div>
            );
          })}

          {allStepsVisible && firstStep && lastStep && (
            <div className="arcade-card-sm rounded-3xl p-5 bg-gradient-to-r from-amber-50 via-white to-emerald-50 text-center space-y-2 animate-pop-in">
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#FF4D6D] text-white border-2 border-[#1E1B4B] text-xs font-extrabold uppercase">
                <Sparkles className="w-3.5 h-3.5" /> Evolución de la cadena
              </div>
              <div className="font-display font-bold text-lg sm:text-xl text-[#1E1B4B]">
                &ldquo;{firstStep.text}&rdquo; → &ldquo;{lastStep.text}&rdquo;
              </div>
            </div>
          )}
        </div>
      )}

      {/* Footer Actions */}
      <div className="arcade-card-sm rounded-3xl p-5 flex flex-wrap items-center justify-center gap-3 bg-white">
        {isSpectator ? (
          <>
            {onSwitchToPlayer && state.players.length < MAX_PLAYERS && (
              <button
                type="button"
                onClick={() => {
                  soundFX.playConfirm();
                  onSwitchToPlayer();
                }}
                className="arcade-btn px-6 py-3 rounded-2xl bg-[#06D6A0] text-[#1E1B4B] font-display font-bold text-base flex items-center gap-2 cursor-pointer"
              >
                <UserPlus className="w-5 h-5" />
                Unirme como jugador ({state.players.length}/{MAX_PLAYERS})
              </button>
            )}
            <div className="px-4 py-2 rounded-2xl bg-indigo-50 border-2 border-[#1E1B4B] text-xs font-extrabold text-indigo-950">
              Esperando a que los jugadores inicien otra partida...
            </div>
          </>
        ) : (
          <button
            type="button"
            disabled={rematchDisabled}
            onClick={() => {
              if (rematchDisabled) return;
              soundFX.playConfirm();
              onRematch();
            }}
            className={`arcade-btn px-6 py-3 rounded-2xl font-display font-bold text-base flex items-center gap-2 ${
              rematchLocked
                ? 'bg-slate-200 text-slate-500 cursor-not-allowed'
                : 'bg-[#06D6A0] text-[#1E1B4B] cursor-pointer'
            }`}
          >
            {rematchLocked ? (
              <>
                <Clock className="w-5 h-5" />
                Revancha en {countdown}s
              </>
            ) : (
              <>
                <RotateCcw className="w-5 h-5" />
                ¡Jugar otra vez!
              </>
            )}
          </button>
        )}

        <button
          type="button"
          onClick={() => {
            soundFX.playBack();
            onLeave();
          }}
          className="arcade-btn px-5 py-3 rounded-2xl bg-white text-[#1E1B4B] font-display font-bold text-base flex items-center gap-2 cursor-pointer"
        >
          <Home className="w-5 h-5" />
          Volver al inicio
        </button>
      </div>
    </div>
  );
};
