import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Download,
  Film,
  Home,
  RotateCcw,
  Search,
  Trophy,
  UserPlus,
  XCircle,
} from 'lucide-react';
import {
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  CHAOS_MODIFIERS,
  MAX_PLAYERS,
  REMATCH_DELAY_SEC,
  RoomStateView,
  RoundRecord,
  renderOperations,
} from '@drawsomething/shared';
import { AudioControls } from './AudioControls';
import { PlayerAvatarBadge } from './PlayerAvatarBadge';
import { TimelapseModal } from './TimelapseModal';
import { TimelapsePlayer } from './TimelapsePlayer';
import { CelebrationConfetti } from './CelebrationConfetti';
import { GameSummaryStats } from './GameSummaryStats';
import { soundFX } from '../utils/sound';
import { Presence } from './Presence';
import { CountUp } from './CountUp';

interface GalleryCardProps {
  record: RoundRecord;
  drawerName: string;
  onWatchTimelapse: () => void;
}

const GalleryCard: React.FC<GalleryCardProps> = ({
  record,
  drawerName,
  onWatchTimelapse,
}) => {
  const handleDownload = () => {
    const canvas = document.createElement('canvas');
    canvas.width = CANVAS_WIDTH;
    canvas.height = CANVAS_HEIGHT;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    renderOperations(ctx, record.operations);
    soundFX.playCopy();
    const link = document.createElement('a');
    link.download = `dibujaya-ronda-${record.roundNumber}-${record.normalizedWord.toLowerCase()}.png`;
    link.href = canvas.toDataURL('image/png');
    link.click();
  };

  return (
    <div className="arcade-card-sm rounded-3xl p-3.5 space-y-3 flex flex-col">
      <div className="relative">
        <TimelapsePlayer
          operations={record.operations}
          compact
          autoPlay={false}
          startAtEnd
        />
        <span className="absolute top-2 left-2 z-10 px-2.5 py-0.5 rounded-full bg-sun border-2 border-ink font-display font-bold text-xs">
          Ronda {record.roundNumber}
        </span>
        <span
          className={`absolute top-2 right-2 z-10 px-2 py-0.5 rounded-full border-2 border-ink font-extrabold text-xs flex items-center gap-1 ${record.guessed
              ? 'bg-mint text-ink'
              : 'bg-rose-600 text-white'
            }`}
        >
          {record.guessed ? (
            <>
              <CheckCircle2 className="w-3.5 h-3.5" />{' '}
              {record.guesses.length > 1
                ? `${record.guesses.filter((g) => g.guessed).length}/${record.guesses.length} adivinaron`
                : 'Adivinada'}
            </>
          ) : (
            <>
              <XCircle className="w-3.5 h-3.5" /> Fallada
            </>
          )}
        </span>
      </div>

      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="font-display font-bold text-xl truncate">
            {record.word}
          </div>
          <div className="text-xs font-extrabold text-slate-600">
            Dibujó: {drawerName}
          </div>
          {record.chaosModifier && (() => {
            const mod = CHAOS_MODIFIERS.find((m) => m.id === record.chaosModifier);
            return mod ? (
              <div className="inline-flex items-center gap-1 mt-1 px-2 py-0.5 rounded-full bg-fuchsia-100 border border-ink text-xs font-extrabold text-ink">
                <span>{mod.emoji}</span>
                <span>{mod.label}</span>
              </div>
            ) : null;
          })()}
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {record.operations.length > 0 && (
            <button
              type="button"
              onClick={() => {
                soundFX.playButtonClick();
                onWatchTimelapse();
              }}
              title="Ver timelapse"
              className="arcade-btn px-2.5 py-2 rounded-xl bg-sun text-ink font-extrabold text-xs flex items-center gap-1 cursor-pointer"
            >
              <Film className="w-4 h-4" />
              Timelapse
            </button>
          )}
          <button
            type="button"
            onClick={handleDownload}
            className="arcade-btn px-3 py-2 rounded-xl bg-sky-100 text-ink font-extrabold text-xs flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-4 h-4" />
            PNG
          </button>
        </div>
      </div>
    </div>
  );
};

interface GameOverGalleryProps {
  state: RoomStateView;
  publicWins?: number;
  onRematch: () => void;
  onRequestRematch?: () => void;
  onRespondRematch?: (accept: boolean) => void;
  onSearchAnotherPublicMatch?: () => void;
  onSwitchToPlayer?: () => void;
  onLeave: () => void;
  musicEnabled: boolean;
  musicVolume: number;
  sfxMuted: boolean;
  onToggleMusic: () => void;
  onChangeMusicVolume: (volume: number) => void;
  onToggleSfx: () => void;
}

export const GameOverGallery: React.FC<GameOverGalleryProps> = ({
  state,
  publicWins = 0,
  onRematch,
  onRequestRematch,
  onRespondRematch,
  onSearchAnotherPublicMatch,
  onSwitchToPlayer,
  onLeave,
  musicEnabled,
  musicVolume,
  sfxMuted,
  onToggleMusic,
  onChangeMusicVolume,
  onToggleSfx,
}) => {
  const sorted = [...state.players].sort((a, b) => b.score - a.score);
  const isTie = sorted.length >= 2 && sorted[0].score === sorted[1].score;
  const winner = sorted[0];
  const isSpectator = state.meRole === 'spectator';
  const isPublicMatch = state.isPublicMatch;
  const incomingRematchRequest =
    isPublicMatch &&
    state.rematchRequest &&
    state.rematchRequest.requesterId !== state.meId;
  const myRematchRequest =
    isPublicMatch && state.rematchRequest?.requesterId === state.meId;
  const [countdown, setCountdown] = useState(REMATCH_DELAY_SEC);
  const [timelapseRecord, setTimelapseRecord] = useState<RoundRecord | null>(null);
  const [rematchRejected, setRematchRejected] = useState(false);
  const previousMyRematchRequestRef = useRef(false);

  useEffect(() => {
    const isMine = state.rematchRequest?.requesterId === state.meId;
    if (
      previousMyRematchRequestRef.current &&
      !isMine &&
      state.phase === 'game_over'
    ) {
      setRematchRejected(true);
    }
    if (isMine) {
      setRematchRejected(false);
    }
    previousMyRematchRequestRef.current = isMine;
  }, [state.rematchRequest, state.meId, state.phase]);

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

  const rematchLocked = countdown > 0;
  const rematchDisabled =
    state.players.length < 2 ||
    rematchLocked ||
    (isPublicMatch && Boolean(state.rematchRequest));

  const getPlayerName = (id: string) =>
    state.players.find((p) => p.id === id)?.nickname ?? 'Jugador';

  return (
    <div className="wide-short-page fade-enter min-h-screen p-4 py-8 max-w-5xl mx-auto space-y-6">
      <CelebrationConfetti count={56} />
      {/* Top bar */}
      <div className="flex items-center justify-between gap-2">
        <div className="font-display text-3xl font-bold text-white drop-shadow-[0_3px_0_var(--color-ink)]">
          Dibuja<span className="text-sun">Ya!</span>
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

      {/* Winner Podium Card */}
      <div className="result-hero arcade-card rounded-3xl p-6 sm:p-8 text-center space-y-5 animate-pop-in bg-gradient-to-b from-amber-50 to-white">
        <div className="w-20 h-20 mx-auto rounded-3xl bg-sun border-[3px] border-ink shadow-hard-4 flex items-center justify-center animate-float-slow">
          <Trophy className="w-10 h-10 text-ink" />
        </div>

        <div className="space-y-1">
          <div className="text-xs font-extrabold uppercase tracking-widest text-indigo-900">
            Fin de la Partida
          </div>
          <h1 className="font-display text-4xl sm:text-5xl font-bold text-ink">
            {isTie ? '¡Empate Épico!' : `¡Gana ${winner?.nickname}!`}
          </h1>
          {state.isPublicMatch && (
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-sky-100 border-2 border-ink text-xs font-extrabold text-ink">
              Partida pública 1v1
              {publicWins > 0 ? ` · 🏆 ${publicWins} victoria${publicWins === 1 ? '' : 's'} de la sesión` : ''}
            </div>
          )}
        </div>

        <div className="result-hero-scores grid grid-cols-1 sm:grid-cols-2 gap-4 max-w-lg mx-auto">
          {sorted.map((p, idx) => (
            <div
              key={p.id}
              className={`arcade-card-sm rounded-2xl p-4 flex items-center justify-between ${idx === 0 && !isTie ? 'bg-sun-soft' : 'bg-white'
                }`}
            >
              <div className="flex items-center gap-3">
                <span className="font-display font-bold text-xl text-slate-600">
                  #{idx + 1}
                </span>
                <PlayerAvatarBadge
                  nickname={p.nickname}
                  avatarColor={p.avatarColor}
                  avatar={p.avatar}
                  size="md"
                />
                <span className="font-display font-bold text-lg">
                  {p.nickname}
                </span>
              </div>
              <span className="font-display font-bold text-2xl text-brand-dark">
                <CountUp value={p.score} delayMs={250} durationMs={1100} />
              </span>
            </div>
          ))}
        </div>

        <div className="result-hero-actions flex flex-wrap items-center justify-center gap-3 pt-2">
          {isSpectator ? (
            <>
              {onSwitchToPlayer && state.players.length < MAX_PLAYERS && (
                <button
                  type="button"
                  onClick={() => {
                    soundFX.playConfirm();
                    onSwitchToPlayer();
                  }}
                  className="arcade-btn px-6 py-3.5 rounded-2xl bg-mint text-ink font-display font-bold text-lg flex items-center gap-2 cursor-pointer"
                >
                  <UserPlus className="w-5 h-5" />
                  Unirme como jugador ({state.players.length}/{MAX_PLAYERS})
                </button>
              )}
              <div className="px-4 py-2.5 rounded-2xl bg-indigo-50 border-2 border-ink text-xs sm:text-sm font-extrabold text-indigo-950">
                Esperando a que los jugadores inicien la revancha...
              </div>
            </>
          ) : isPublicMatch ? (
            <button
              type="button"
              disabled={rematchDisabled}
              onClick={() => {
                if (rematchDisabled) return;
                soundFX.playConfirm();
                onRequestRematch?.();
              }}
              className={`arcade-btn px-6 py-3.5 rounded-2xl font-display font-bold text-lg flex items-center gap-2 ${
                rematchLocked || state.rematchRequest
                  ? 'bg-slate-200 text-slate-600 cursor-not-allowed'
                  : 'bg-mint text-ink cursor-pointer'
              }`}
            >
              {rematchLocked ? (
                <>
                  <Clock className="w-5 h-5" />
                  Revancha en {countdown}s
                </>
              ) : myRematchRequest ? (
                <>
                  <Clock className="w-5 h-5" />
                  Esperando respuesta...
                </>
              ) : incomingRematchRequest ? (
                <>
                  <RotateCcw className="w-5 h-5" />
                  Revancha solicitada
                </>
              ) : (
                <>
                  <RotateCcw className="w-5 h-5" />
                  Pedir revancha
                </>
              )}
            </button>
          ) : (
            <button
              type="button"
              disabled={rematchDisabled}
              onClick={() => {
                if (rematchDisabled) return;
                soundFX.playConfirm();
                onRematch();
              }}
              className={`arcade-btn px-6 py-3.5 rounded-2xl font-display font-bold text-lg flex items-center gap-2 ${
                rematchLocked
                  ? 'bg-slate-200 text-slate-600 cursor-not-allowed'
                  : 'bg-mint text-ink cursor-pointer'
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
                  ¡Revancha Instantánea!
                </>
              )}
            </button>
          )}
          {isPublicMatch && onSearchAnotherPublicMatch && (
            <button
              type="button"
              onClick={() => {
                soundFX.playConfirm();
                onSearchAnotherPublicMatch();
              }}
              className="arcade-btn px-5 py-3.5 rounded-2xl bg-brand text-ink font-display font-bold text-lg flex items-center gap-2 cursor-pointer"
            >
              <Search className="w-5 h-5" />
              Buscar otra partida pública
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              soundFX.playBack();
              onLeave();
            }}
            className="arcade-btn px-5 py-3.5 rounded-2xl bg-white text-ink font-display font-bold text-lg flex items-center gap-2 cursor-pointer"
          >
            <Home className="w-5 h-5" />
            Volver al inicio
          </button>
        </div>

        {myRematchRequest && (
          <p className="text-xs font-extrabold text-indigo-700">
            Esperando a que{' '}
            {state.players.find((p) => p.id !== state.meId)?.nickname ?? 'tu rival'}{' '}
            acepte la revancha...
          </p>
        )}
        {rematchRejected && !state.rematchRequest && (
          <p className="text-xs font-extrabold text-rose-700">
            El otro jugador rechazó la revancha.
          </p>
        )}

        {rematchLocked && (
          <p className="text-xs font-extrabold text-slate-600">
            Tómate unos segundos para ver la galería de dibujos 🖼️
          </p>
        )}
      </div>

      {/* Match stats & summary */}
      <GameSummaryStats history={state.history} players={state.players} />

      {/* Gallery */}
      <div className="space-y-3">
        <h2 className="font-display text-2xl sm:text-3xl font-bold text-white drop-shadow-[0_3px_0_var(--color-ink)]">
          Galería de Dibujos de la Partida
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {state.history.map((rec) => {
            const dName = getPlayerName(rec.drawerId);
            const fullDrawerName = rec.coDrawerId
              ? `${dName} & ${getPlayerName(rec.coDrawerId)}`
              : dName;
            return (
              <GalleryCard
                key={rec.roundNumber}
                record={rec}
                drawerName={fullDrawerName}
                onWatchTimelapse={() => setTimelapseRecord(rec)}
              />
            );
          })}
        </div>
      </div>

      <Presence>
      {timelapseRecord && (
        <TimelapseModal
          record={timelapseRecord}
          drawerName={getPlayerName(timelapseRecord.drawerId)}
          onClose={() => setTimelapseRecord(null)}
        />
      )}
      </Presence>

      <Presence>
      {incomingRematchRequest && state.rematchRequest && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="public-rematch-request-title"
          className="fixed inset-0 z-[90] bg-ink/80 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="arcade-card rounded-3xl p-6 max-w-sm w-full text-center space-y-4 bg-white animate-pop-in">
            <div className="w-16 h-16 mx-auto rounded-2xl bg-sun border-[3px] border-ink shadow-hard-4 flex items-center justify-center">
              <RotateCcw className="w-8 h-8 text-ink" />
            </div>
            <div className="space-y-1">
              <h2
                id="public-rematch-request-title"
                className="font-display text-2xl font-bold text-ink"
              >
                ¿Revancha?
              </h2>
              <p className="text-sm font-bold text-slate-600">
                {getPlayerName(state.rematchRequest.requesterId)} quiere jugar
                otra partida contigo.
              </p>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => {
                  soundFX.playBack();
                  onRespondRematch?.(false);
                }}
                className="arcade-btn min-h-[48px] px-4 py-3 rounded-2xl bg-rose-100 text-rose-800 font-display font-bold text-sm flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <XCircle className="w-4 h-4" />
                Rechazar
              </button>
              <button
                type="button"
                onClick={() => {
                  soundFX.playConfirm();
                  onRespondRematch?.(true);
                }}
                className="arcade-btn min-h-[48px] px-4 py-3 rounded-2xl bg-mint text-ink font-display font-bold text-sm flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4" />
                Aceptar
              </button>
            </div>
          </div>
        </div>
      )}
      </Presence>
    </div>
  );
};
