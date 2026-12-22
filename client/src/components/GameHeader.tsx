import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  Flag,
  LogOut,
  Menu,
  Monitor,
  Music,
  Palette,
  Puzzle,
  Tv,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  RoomStateView,
  TELEPHONE_TEXT_DURATION_SEC,
  WORD_PICK_DURATION_SEC,
} from '@drawsomething/shared';
import { Presence } from './Presence';
import { soundFX } from '../utils/sound';
import { musicEngine } from '../utils/music';
import { AudioControls } from './AudioControls';
import { PlayerAvatarBadge } from './PlayerAvatarBadge';

const menuItem =
  'w-full min-h-[44px] px-3 rounded-xl border-2 border-ink font-extrabold text-sm text-ink flex items-center gap-2 cursor-pointer';

interface GameHeaderProps {
  state: RoomStateView;
  tvMode?: boolean;
  publicWins?: number;
  onToggleTvMode?: () => void;
  onOpenShare?: () => void;
  onLeave: () => void;
  musicEnabled: boolean;
  musicVolume: number;
  sfxMuted: boolean;
  onToggleMusic: () => void;
  onChangeMusicVolume: (volume: number) => void;
  onToggleSfx: () => void;
}

export const GameHeader: React.FC<GameHeaderProps> = ({
  state,
  tvMode = false,
  publicWins = 0,
  onToggleTvMode,
  onOpenShare,
  onLeave,
  musicEnabled,
  musicVolume,
  sfxMuted,
  onToggleMusic,
  onChangeMusicVolume,
  onToggleSfx,
}) => {
  const [remainingMs, setRemainingMs] = useState(0);
  const lastTickSecRef = useRef<number | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const handleOutside = (e: PointerEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenuOpen(false);
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    window.addEventListener('pointerdown', handleOutside);
    window.addEventListener('keydown', handleEscape);
    return () => {
      window.removeEventListener('pointerdown', handleOutside);
      window.removeEventListener('keydown', handleEscape);
    };
  }, [menuOpen]);

  useEffect(() => {
    lastTickSecRef.current = null;
    if (!state.phaseEndsAt) {
      setRemainingMs(0);
      return;
    }

    const update = () => {
      const rem = Math.max(0, (state.phaseEndsAt ?? 0) - Date.now());
      setRemainingMs(rem);

      if (state.phase === 'drawing') {
        const sec = Math.ceil(rem / 1000);
        if (sec > 0 && sec <= 10 && lastTickSecRef.current !== sec) {
          lastTickSecRef.current = sec;
          soundFX.playTick();
        }
      }
    };

    update();
    const timer = setInterval(update, 120);
    return () => clearInterval(timer);
  }, [state.phaseEndsAt, state.phase, state.currentRound]);

  const totalSec =
    state.phase === 'choosing_word'
      ? WORD_PICK_DURATION_SEC
      : state.phase === 'telephone_prompt' || state.phase === 'telephone_guess'
        ? TELEPHONE_TEXT_DURATION_SEC
        : state.activeTurnDurationSec || state.settings.turnDurationSec;
  const remainingSec = Math.ceil(remainingMs / 1000);
  const pct = Math.min(100, Math.max(0, (remainingMs / (totalSec * 1000)) * 100));

  const barColor =
    pct > 50 ? 'bg-mint' : pct > 20 ? 'bg-sun' : 'bg-coral';
  const isUrgent =
    (state.phase === 'drawing' ||
      state.phase === 'telephone_prompt' ||
      state.phase === 'telephone_draw' ||
      state.phase === 'telephone_guess') &&
    remainingSec > 0 &&
    remainingSec <= 10;

  const amDrawing =
    state.meRole === 'player' && state.drawerIds.includes(state.meId);
  const shortLabel =
    state.phase === 'drawing'
      ? amDrawing
        ? state.currentWord?.word
        : state.wordCategory
      : null;

  useEffect(() => {
    musicEngine.setUrgent(isUrgent);
    return () => musicEngine.setUrgent(false);
  }, [isUrgent]);

  return (
    <header className="game-header w-full shrink-0 mx-auto arcade-card-sm rounded-2xl px-2.5 py-2 short:py-1.5 sm:px-5 sm:py-3 space-y-1.5 short:space-y-1 sm:space-y-2">
      <div className="game-header-row flex flex-wrap items-center justify-between gap-1.5 short:gap-1 sm:gap-2">
        {/* Brand + Round */}
        <div className="game-header-brand flex items-center gap-1.5 sm:gap-2.5 order-1 short:flex-1 short:min-w-0">
          <span className={`font-display text-lg sm:text-2xl font-bold text-ink ${shortLabel ? 'short:hidden' : ''}`}>
            Dibuja<span className="text-coral">Ya!</span>
          </span>
          <span className="px-2 sm:px-2.5 py-0.5 sm:py-1 rounded-xl bg-sun border-2 border-ink font-display font-bold text-xs sm:text-sm">
            {state.settings.gameMode === 'telephone' && state.telephoneTask
              ? `Paso ${state.telephoneTask.stepIndex + 1}/${state.telephoneTask.totalSteps}`
              : `${state.currentRound}/${state.settings.totalRounds}`}
          </span>
          {/* Short phones: the logo makes room for the word or the hint */}
          {shortLabel && (
            <span className="hidden short:block min-w-0 font-display font-bold text-sm leading-tight text-ink">
              <span className="block font-sans text-xs leading-none text-slate-600">
                {amDrawing ? 'Dibuja' : 'Pista'}
              </span>
              <span>{shortLabel}</span>
            </span>
          )}
          {state.isPublicMatch && (
            <span
              title="Partida pública 1v1"
              className="hidden sm:inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-sky-100 border-2 border-ink font-extrabold text-xs text-ink"
            >
              Pública
              {publicWins > 0 && (
                <span className="text-amber-700">· 🏆 {publicWins}</span>
              )}
            </span>
          )}
          {state.phase === 'drawing' && state.wordCategory && (
            <span className="hidden md:inline-flex short:hidden px-2.5 py-1 rounded-xl bg-indigo-100 border-2 border-ink font-extrabold text-xs text-indigo-950">
              {state.wordCategory}
            </span>
          )}
          {state.spectators.length > 0 && (
            <span
              title={`${state.spectators.length} espectador(es)`}
              className="inline-flex items-center gap-1 px-2 py-0.5 sm:py-1 rounded-xl bg-sky-100 border-2 border-ink font-extrabold text-xs text-ink"
            >
              <Eye className="w-3.5 h-3.5 text-brand" />
              {state.spectators.length}
            </span>
          )}
        </div>

        {/* Timer + Controls (top-right on mobile so header stays compact) */}
        <div className="game-header-actions flex items-center gap-1.5 sm:gap-2 order-2 lg:order-3">
          {onOpenShare && (
            <button
              type="button"
              onClick={() => {
                soundFX.playButtonClick();
                onOpenShare();
              }}
              title="Ver como Espectador / TV"
              aria-label="Ver como Espectador o TV"
              className="arcade-btn min-h-[44px] px-2.5 sm:px-3 py-1 rounded-xl bg-sky-100 text-ink font-display font-bold text-xs hidden lg:flex items-center justify-center gap-1 cursor-pointer"
            >
              <Tv className="w-3.5 h-3.5" />
              <span className="hidden xl:inline">TV / Espectador</span>
              <span className="xl:hidden">TV</span>
            </button>
          )}
          {state.meRole === 'spectator' && onToggleTvMode && (
            <button
              type="button"
              onClick={() => {
                soundFX.playToggle(!tvMode);
                onToggleTvMode();
              }}
              title="Alternar Modo TV"
              aria-pressed={tvMode}
              className={`arcade-btn min-h-[44px] px-2.5 sm:px-3 py-1 rounded-xl font-display font-bold text-xs hidden lg:flex items-center justify-center gap-1 cursor-pointer ${
                tvMode
                  ? 'bg-sun text-ink'
                  : 'bg-slate-100 text-slate-700'
              }`}
            >
              <Monitor className="w-3.5 h-3.5" />
              <span>TV</span>
            </button>
          )}
          {state.phaseEndsAt && (
            <div
              role="timer"
              aria-label={`Tiempo restante: ${remainingSec} segundos`}
              className={`min-w-[48px] sm:min-w-[58px] min-h-[44px] short:min-h-10 text-center px-2 sm:px-2.5 py-1 rounded-xl border-2 border-ink font-display font-bold text-base flex items-center justify-center ${
                isUrgent
                  ? 'bg-coral text-ink animate-pulse'
                  : 'bg-white text-ink'
              }`}
            >
              {remainingSec}s
            </div>
          )}
          <div className="hidden lg:block">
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

          {/* Mobile and tablet: secondary actions grouped in one menu */}
          <div ref={menuRef} className="relative lg:hidden">
            <button
              type="button"
              onClick={() => {
                soundFX.playButtonClick();
                setMenuOpen((v) => !v);
              }}
              aria-label="Opciones de sonido y TV"
              aria-expanded={menuOpen}
              className="arcade-btn min-w-[44px] min-h-[44px] short:min-h-10 p-2 rounded-xl bg-white flex items-center justify-center cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <Presence>
            {menuOpen && (
              <div className="absolute right-0 top-full mt-2 z-50 w-60 arcade-card-sm rounded-2xl p-3 space-y-2 animate-pop-in">
                <button
                  type="button"
                  aria-pressed={musicEnabled}
                  onClick={() => {
                    soundFX.playToggle(!musicEnabled);
                    onToggleMusic();
                  }}
                  className={`${menuItem} ${musicEnabled ? 'bg-sun' : 'bg-slate-50'}`}
                >
                  <Music className="w-4 h-4" />
                  Música: {musicEnabled ? 'activada' : 'apagada'}
                </button>
                {musicEnabled && (
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={musicVolume}
                    onChange={(e) => onChangeMusicVolume(Number(e.target.value))}
                    aria-label="Volumen de la música"
                    className="w-full h-8 accent-coral cursor-pointer"
                  />
                )}
                <button
                  type="button"
                  onClick={onToggleSfx}
                  className={`${menuItem} bg-slate-50`}
                >
                  {sfxMuted ? (
                    <VolumeX className="w-4 h-4 text-rose-600" />
                  ) : (
                    <Volume2 className="w-4 h-4" />
                  )}
                  {sfxMuted ? 'Activar todo el audio' : 'Silenciar todo'}
                </button>
                {state.meRole === 'spectator' && onToggleTvMode && (
                  <button
                    type="button"
                    aria-pressed={tvMode}
                    onClick={() => {
                      soundFX.playToggle(!tvMode);
                      onToggleTvMode();
                    }}
                    className={`${menuItem} ${tvMode ? 'bg-sun' : 'bg-slate-50'}`}
                  >
                    <Monitor className="w-4 h-4" />
                    TV: {tvMode ? 'activada' : 'apagada'}
                  </button>
                )}
                {onOpenShare && (
                  <button
                    type="button"
                    onClick={() => {
                      soundFX.playButtonClick();
                      setMenuOpen(false);
                      onOpenShare();
                    }}
                    className={`${menuItem} bg-sky-100`}
                  >
                    <Tv className="w-4 h-4" />
                    TV / Espectador
                  </button>
                )}
              </div>
            )}
            </Presence>
          </div>
          <button
            type="button"
            onClick={() => {
              soundFX.playBack();
              onLeave();
            }}
            aria-label="Salir de la partida"
            className="arcade-btn min-w-[44px] min-h-[44px] short:min-h-10 p-2 rounded-xl bg-rose-100 flex items-center justify-center cursor-pointer"
          >
            <LogOut className="w-4 h-4 text-rose-700" />
          </button>
        </div>

        {/* Players Score Pills */}
        <div className="game-header-players w-full lg:w-auto grid grid-cols-2 sm:flex items-center gap-1.5 sm:gap-2 sm:flex-wrap sm:justify-center order-3 lg:order-2">
          {state.players.map((p) => {
            const isTelephone = state.settings.gameMode === 'telephone';
            const isDrawer =
              !isTelephone &&
              (state.drawerIds.includes(p.id) || p.id === state.drawerId);
            const hasGuessed = state.guessedPlayerIds.includes(p.id);
            const hasGaveUp = state.gaveUpPlayerIds.includes(p.id);
            const isActiveGuesser =
              !isTelephone &&
              !isDrawer &&
              (state.phase === 'drawing' || state.phase === 'choosing_word') &&
              !hasGuessed &&
              !hasGaveUp;
            return (
              <div
                key={p.id}
                className={`flex items-center gap-1.5 sm:gap-2 px-2 sm:px-2.5 py-1 short:py-px rounded-xl border-2 border-ink min-w-0 ${
                  hasGuessed
                    ? 'bg-emerald-100'
                    : p.id === state.meId
                      ? 'bg-amber-50'
                      : 'bg-slate-50'
                } ${!p.connected ? 'opacity-60' : ''}`}
              >
                <PlayerAvatarBadge
                  nickname={p.nickname}
                  avatarColor={p.avatarColor}
                  avatar={p.avatar}
                  size="sm"
                />
                <div className="leading-tight min-w-0 flex-1 short:flex short:items-center short:justify-between short:gap-1.5">
                  <div className="flex items-center gap-1 text-xs font-extrabold min-w-0">
                    <span className="game-header-name truncate">{p.nickname}</span>
                    {isDrawer && (
                      <Palette className="w-3.5 h-3.5 text-coral shrink-0" aria-label="Dibujante" />
                    )}
                    {hasGuessed && (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" aria-label="Adivinó" />
                    )}
                    {!hasGuessed && hasGaveUp && (
                      <Flag className="w-3.5 h-3.5 text-amber-600 shrink-0" aria-label="Se rindió" />
                    )}
                    {isActiveGuesser && (
                      <Puzzle className="w-3.5 h-3.5 text-brand shrink-0" aria-label="Adivinando" />
                    )}
                  </div>
                  <div className="font-display font-bold text-xs text-indigo-950 shrink-0">
                    {p.score}<span className="game-header-unit"> pts</span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Countdown Progress Bar */}
      {state.phaseEndsAt && (
        <div
          role="progressbar"
          aria-label="Progreso del tiempo restante"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(pct)}
          className="game-header-bar w-full h-2 sm:h-2.5 rounded-full bg-slate-200 border-2 border-ink overflow-hidden"
        >
          <div
            className={`h-full transition-all duration-150 ${barColor}`}
            style={{ width: `${pct}%` }}
          />
        </div>
      )}
    </header>
  );
};
