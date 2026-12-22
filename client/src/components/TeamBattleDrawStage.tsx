import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  Flag,
  Pause,
  Pencil,
  Play,
  Swords,
  Timer,
} from 'lucide-react';
import {
  DrawOperation,
  StrokeOperation,
  ToolType,
  WordEntry,
} from '@drawsomething/shared';
import { soundFX } from '../utils/sound';
import { musicEngine } from '../utils/music';
import {
  TEAM_UI,
  TeamBattleConfig,
  TeamBattleOutcome,
  TeamBattleTeamSummary,
  TeamBattleTurn,
  TeamId,
} from '../utils/teamBattle';
import { DrawingCanvas, createClearOp } from './DrawingCanvas';
import { ToolPalette } from './ToolPalette';
import type { TeamBattleDrawingBroadcastState } from '../utils/teamBattleBroadcast';

interface TeamBattleDrawStageProps {
  config: TeamBattleConfig;
  turn: TeamBattleTurn;
  word: WordEntry;
  turnNumber: number;
  totalTurns: number;
  summaries: Record<TeamId, TeamBattleTeamSummary>;
  /** Freezes the timer/input while a parent modal (e.g. exit confirmation) is open. */
  externalPaused?: boolean;
  onSpectatorStateChange?: (state: TeamBattleDrawingBroadcastState) => void;
  onLiveStrokeChange?: (stroke: StrokeOperation | null) => void;
  onComplete: (payload: {
    outcome: TeamBattleOutcome;
    elapsedMs: number;
    operations: DrawOperation[];
  }) => void;
  onExit: () => void;
  audioControls?: React.ReactNode;
  broadcastButton?: React.ReactNode;
  tool: ToolType;
  color: string;
  size: number;
  stylusOnly: boolean;
  stylusDetected: boolean;
  onSelectTool: (tool: ToolType) => void;
  onSelectColor: (color: string) => void;
  onSelectSize: (size: number) => void;
  onToggleStylusOnly: () => void;
  onStylusDetected: () => void;
}

type ConfirmAction = 'correct' | 'gaveUp' | null;

export const TeamBattleDrawStage: React.FC<TeamBattleDrawStageProps> = ({
  config,
  turn,
  word,
  turnNumber,
  totalTurns,
  summaries,
  externalPaused = false,
  onSpectatorStateChange,
  onLiveStrokeChange,
  onComplete,
  onExit,
  audioControls,
  broadcastButton,
  tool,
  color,
  size,
  stylusOnly,
  stylusDetected,
  onSelectTool,
  onSelectColor,
  onSelectSize,
  onToggleStylusOnly,
  onStylusDetected,
}) => {
  const team = config.teams.find((t) => t.id === turn.teamId)!;
  const ui = TEAM_UI[turn.teamId];
  const isTiebreak = turn.round > config.totalRounds;
  const roundLabel = isTiebreak
    ? `Muerte súbita · Desempate ${turn.round - config.totalRounds}`
    : `Ronda ${turn.round}/${config.totalRounds}`;

  const [operations, setOperations] = useState<DrawOperation[]>([]);
  const [redoStack, setRedoStack] = useState<DrawOperation[]>([]);
  const [peekWord, setPeekWord] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [confirmAction, setConfirmAction] = useState<ConfirmAction>(null);

  const durationMs = config.turnDurationSec * 1000;
  const endsAtRef = useRef<number>(Date.now() + durationMs);
  const remainingRef = useRef<number>(durationMs);
  const clockFrozenRef = useRef<boolean>(false);
  const finishedRef = useRef<boolean>(false);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;
  const operationsRef = useRef<DrawOperation[]>(operations);
  operationsRef.current = operations;
  const lastTickSecondRef = useRef<number | null>(null);
  const urgentRef = useRef<boolean>(false);
  const finishRef = useRef<(outcome: TeamBattleOutcome) => void>(() => {});
  const pauseRef = useRef<() => void>(() => {});
  const [remainingMs, setRemainingMs] = useState<number>(durationMs);

  finishRef.current = (outcome: TeamBattleOutcome) => {
    if (finishedRef.current) return;
    if (!clockFrozenRef.current) {
      remainingRef.current = Math.max(
        0,
        Math.min(durationMs, endsAtRef.current - Date.now())
      );
    }
    finishedRef.current = true;
    clockFrozenRef.current = true;
    musicEngine.setUrgent(false);
    urgentRef.current = false;
    const remainingNow =
      outcome === 'timeout'
        ? 0
        : Math.max(0, Math.min(durationMs, remainingRef.current));
    const elapsedMs =
      outcome === 'timeout'
        ? durationMs
        : Math.min(durationMs, Math.max(0, durationMs - remainingNow));
    onCompleteRef.current({
      outcome,
      elapsedMs,
      operations: operationsRef.current,
    });
  };

  const freezeClock = () => {
    if (clockFrozenRef.current || finishedRef.current) return;
    const remaining = Math.max(
      0,
      Math.min(durationMs, endsAtRef.current - Date.now())
    );
    remainingRef.current = remaining;
    setRemainingMs(remaining);
    clockFrozenRef.current = true;
  };

  const resumeClock = () => {
    if (!clockFrozenRef.current || finishedRef.current) return;
    endsAtRef.current = Date.now() + remainingRef.current;
    clockFrozenRef.current = false;
  };

  const handlePause = () => {
    if (finishedRef.current || isPaused || confirmAction) return;
    freezeClock();
    setIsPaused(true);
    musicEngine.setUrgent(false);
    urgentRef.current = false;
    soundFX.stopDrawStroke();
  };
  pauseRef.current = handlePause;

  const handleResume = () => {
    if (!isPaused) return;
    setIsPaused(false);
    resumeClock();
    soundFX.playOptionSelect();
  };

  const handleRequestAction = (action: Exclude<ConfirmAction, null>) => {
    if (finishedRef.current || confirmAction) return;
    freezeClock();
    setConfirmAction(action);
    soundFX.playButtonClick();
  };

  const handleCancelConfirm = () => {
    if (!confirmAction) return;
    setConfirmAction(null);
    resumeClock();
    soundFX.playBack();
  };

  const handleConfirmAction = () => {
    if (!confirmAction) return;
    const action = confirmAction;
    setConfirmAction(null);
    finishRef.current(action);
  };

  // Freeze/restore the clock around an external parent confirmation modal
  useEffect(() => {
    if (externalPaused) {
      freezeClock();
      musicEngine.setUrgent(false);
      urgentRef.current = false;
      soundFX.stopDrawStroke();
    } else if (!isPaused && !confirmAction) {
      resumeClock();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [externalPaused]);

  // Keep parent broadcast snapshot in sync with drawing operations / timer state
  useEffect(() => {
    if (!onSpectatorStateChange) return;
    const frozen = isPaused || confirmAction !== null || externalPaused;
    onSpectatorStateChange({
      operations,
      paused: frozen,
      endsAt: frozen ? null : endsAtRef.current,
      remainingMs: remainingRef.current,
      durationMs,
    });
  }, [
    operations,
    isPaused,
    confirmAction,
    externalPaused,
    onSpectatorStateChange,
    durationMs,
  ]);

  useEffect(() => {
    const tick = () => {
      if (clockFrozenRef.current) return;
      const t = Date.now();
      const remaining = Math.max(0, endsAtRef.current - t);
      remainingRef.current = remaining;
      setRemainingMs(remaining);
      if (remaining <= 0) {
        finishRef.current('timeout');
        return;
      }
      const sec = Math.ceil(remaining / 1000);
      if (sec <= 10 && sec > 0 && sec !== lastTickSecondRef.current) {
        lastTickSecondRef.current = sec;
        soundFX.playTick();
      }
      const urgent = remaining <= 10000;
      if (urgent !== urgentRef.current) {
        urgentRef.current = urgent;
        musicEngine.setUrgent(urgent);
      }
    };
    tick();
    const id = setInterval(tick, 100);
    return () => {
      clearInterval(id);
      musicEngine.setUrgent(false);
      soundFX.stopDrawStroke();
    };
  }, []);

  // Auto-pause if the tab/app goes to the background for privacy
  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        pauseRef.current();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () =>
      document.removeEventListener('visibilitychange', onVisibilityChange);
  }, []);

  // Escape cancels confirmation / resumes pause
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (confirmAction) {
        handleCancelConfirm();
      } else if (isPaused) {
        handleResume();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const remainingSec = Math.max(0, Math.ceil(remainingMs / 1000));
  const minutes = Math.floor(remainingSec / 60);
  const seconds = remainingSec % 60;
  const timerLabel = `${minutes}:${String(seconds).padStart(2, '0')}`;
  const timerPct = Math.max(
    0,
    Math.min(100, (remainingMs / Math.max(1, durationMs)) * 100)
  );
  const isLowTime = remainingMs <= 10000 && remainingMs > 0;
  const timerBarColor =
    timerPct > 50
      ? 'bg-[#06D6A0]'
      : timerPct > 20
        ? 'bg-[#FFBE0B]'
        : 'bg-[#FF4D6D]';

  const commitLocalOp = (op: DrawOperation) => {
    setOperations((prev) => [...prev, op]);
    setRedoStack([]);
  };

  const handleUndo = () => {
    setOperations((prev) => {
      if (prev.length === 0) return prev;
      const popped = prev[prev.length - 1];
      setRedoStack((stack) => [...stack, popped]);
      return prev.slice(0, -1);
    });
  };

  const handleRedo = () => {
    setRedoStack((prev) => {
      if (prev.length === 0) return prev;
      const restored = prev[prev.length - 1];
      setOperations((ops) => [...ops, restored]);
      return prev.slice(0, -1);
    });
  };

  const isInteracting = isPaused || confirmAction !== null || externalPaused;

  return (
    <div className="h-[100dvh] sm:h-auto sm:min-h-[100dvh] lg:h-[100dvh] w-full max-w-7xl mx-auto p-1.5 sm:p-4 flex flex-col gap-2 sm:gap-3">
      {/* Top bar */}
      <div className="flex items-center justify-between gap-2 flex-wrap shrink-0">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              soundFX.playBack();
              onExit();
            }}
            className="arcade-btn min-h-[44px] px-3 py-1.5 rounded-xl bg-white text-[#1E1B4B] font-display font-bold text-xs sm:text-sm cursor-pointer"
          >
            Salir
          </button>
          <button
            type="button"
            onClick={handlePause}
            aria-label="Pausar turno y ocultar el dibujo"
            title="Pausar turno y ocultar el dibujo"
            className="arcade-btn min-h-[44px] px-3 py-1.5 rounded-xl bg-white text-[#1E1B4B] font-display font-bold text-xs sm:text-sm flex items-center gap-1.5 cursor-pointer"
          >
            <Pause className="w-4 h-4" />
            Pausa
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-2 justify-center">
          {isTiebreak && (
            <span className="px-3 py-1.5 rounded-full bg-[#8338EC] text-white border-2 border-[#1E1B4B] text-xs font-extrabold">
              ⚡ Desempate
            </span>
          )}
          <span className="px-3 py-1.5 rounded-full bg-white border-2 border-[#1E1B4B] text-xs font-extrabold text-[#1E1B4B]">
            {roundLabel} · Dibujo {turnNumber}/{totalTurns}
          </span>
          <div className="flex items-center gap-1.5" aria-label="Marcador en vivo">
            {([config.teams[0], config.teams[1]] as const).map((teamItem) => {
              const teamUi = TEAM_UI[teamItem.id];
              return (
                <span
                  key={teamItem.id}
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-xl border-2 border-[#1E1B4B] text-xs font-extrabold ${teamUi.softBg} text-[#1E1B4B]`}
                >
                  <span
                    className={`px-1.5 py-0.5 rounded-md border border-[#1E1B4B] font-display text-[10px] ${teamUi.badge}`}
                  >
                    {teamItem.id}
                  </span>
                  <span className="hidden md:inline max-w-[80px] truncate">
                    {teamItem.name}
                  </span>
                  <span className="font-display">
                    {summaries[teamItem.id].totalPoints}
                  </span>
                </span>
              );
            })}
          </div>
          {broadcastButton}
          {audioControls}
        </div>
      </div>

      {/* Turn header */}
      <div className="arcade-card rounded-3xl p-3 sm:p-4 bg-white space-y-2.5 shrink-0">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-2xl border-2 border-[#1E1B4B] font-display font-bold text-xs sm:text-sm uppercase shrink-0 ${ui.badge}`}
            >
              <Swords className="w-3.5 h-3.5" />
              {team.name}
            </span>
            <div className="min-w-0">
              <div className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500 leading-tight">
                Turno de dibujar
              </div>
              <div className="font-display text-lg sm:text-2xl font-bold text-[#1E1B4B] leading-tight truncate flex items-center gap-1.5">
                <Pencil className="w-4 h-4 sm:w-5 sm:h-5 shrink-0 text-[#FF4D6D]" />
                {turn.playerName}
              </div>
            </div>
          </div>

          {/* Timer */}
          <div
            className={`flex-1 min-w-[150px] max-w-sm flex flex-col gap-1.5 px-3 py-2 rounded-2xl border-2 border-[#1E1B4B] ${
              isLowTime ? 'bg-rose-50' : 'bg-indigo-50/70'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-600 inline-flex items-center gap-1">
                <Clock className="w-3.5 h-3.5" />
                Tiempo
              </span>
              <span
                role="timer"
                aria-label={`Tiempo restante ${timerLabel}`}
                className={`font-display font-bold text-xl sm:text-2xl leading-none tabular-nums inline-flex items-center gap-1 ${
                  isLowTime ? 'text-[#FF4D6D] animate-pulse' : 'text-[#1E1B4B]'
                }`}
              >
                <Timer className="w-4 h-4" />
                {timerLabel}
              </span>
            </div>
            <div
              className="h-2.5 rounded-full bg-white border-2 border-[#1E1B4B] overflow-hidden"
              role="progressbar"
              aria-label="Tiempo restante"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(timerPct)}
            >
              <div
                className={`h-full transition-all duration-150 ${timerBarColor}`}
                style={{ width: `${timerPct}%` }}
              />
            </div>
          </div>

          {/* Actions */}
          <div className="flex items-center gap-2 w-full sm:w-auto">
            <button
              type="button"
              onClick={() => handleRequestAction('correct')}
              className="arcade-btn flex-1 sm:flex-none min-h-[48px] px-4 py-2.5 rounded-2xl bg-[#06D6A0] text-[#1E1B4B] font-display font-bold text-sm sm:text-base flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <CheckCircle2 className="w-5 h-5" />
              ¡Acertó!
            </button>
            <button
              type="button"
              onClick={() => handleRequestAction('gaveUp')}
              className="arcade-btn flex-1 sm:flex-none min-h-[48px] px-4 py-2.5 rounded-2xl bg-amber-300 text-[#1E1B4B] font-display font-bold text-sm sm:text-base flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Flag className="w-5 h-5" />
              Rendirse
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t-2 border-indigo-100">
          <div className="flex flex-wrap items-center gap-2">
            <span className="px-2.5 py-1 rounded-full bg-indigo-100 border-2 border-[#1E1B4B] text-xs font-extrabold text-indigo-950">
              Categoría: {word.category}
            </span>
            <span className="px-2.5 py-1 rounded-full bg-white border-2 border-[#1E1B4B] text-xs font-extrabold text-[#1E1B4B]">
              {word.normalized.length} letras
            </span>
            <span className="hidden sm:inline text-[11px] font-bold text-slate-500">
              Los compañeros del equipo adivinan en voz alta
            </span>
          </div>

          <button
            type="button"
            aria-label="Mantener pulsado para ver la palabra secreta"
            onPointerDown={(e) => {
              e.preventDefault();
              setPeekWord(true);
            }}
            onPointerUp={() => setPeekWord(false)}
            onPointerLeave={() => setPeekWord(false)}
            onPointerCancel={() => setPeekWord(false)}
            onContextMenu={(e) => e.preventDefault()}
            style={{ touchAction: 'none' }}
            className={`select-none min-h-[44px] px-3 py-1.5 rounded-xl border-2 border-[#1E1B4B] text-xs font-extrabold cursor-pointer transition-colors ${
              peekWord
                ? 'bg-[#FFBE0B] text-[#1E1B4B]'
                : 'bg-indigo-50 text-indigo-950'
            }`}
          >
            <span className="inline-flex items-center gap-1.5">
              {peekWord ? (
                <EyeOff className="w-3.5 h-3.5" />
              ) : (
                <Eye className="w-3.5 h-3.5" />
              )}
              {peekWord ? word.word : 'Mantén para ver la palabra'}
            </span>
          </button>
        </div>
      </div>

      {/* Canvas */}
      <div className="play-area play-area--side">
      <div className="canvas-stage flex-1 min-h-[240px] sm:flex-none w-full max-w-[880px] lg:max-w-none mx-auto">
        <div className="canvas-fit">
          <DrawingCanvas
            roundKey={`team-battle-${turn.index}-${turn.playerName}`}
            isDrawer={!isInteracting}
            locked={isInteracting}
            localOnly
            tool={tool}
            color={color}
            size={size}
            stylusOnly={stylusOnly}
            onStylusDetected={onStylusDetected}
            operations={operations}
            onStrokeCommit={commitLocalOp}
            onFill={commitLocalOp}
            onLocalLiveStroke={onLiveStrokeChange}
          />
        </div>
      </div>

      {/* Tool palette */}
      <div className="w-full max-w-[880px] mx-auto shrink-0">
        <ToolPalette
          tool={tool}
          color={color}
          size={size}
          canUndo={operations.length > 0}
          canRedo={redoStack.length > 0}
          stylusOnly={stylusOnly}
          stylusDetected={stylusDetected}
          onSelectTool={onSelectTool}
          onSelectColor={onSelectColor}
          onSelectSize={onSelectSize}
          onToggleStylusOnly={onToggleStylusOnly}
          onUndo={handleUndo}
          onRedo={handleRedo}
          onClear={() => commitLocalOp(createClearOp())}
        />
      </div>
      </div>

      {/* Pause / privacy screen */}
      {isPaused && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Partida en pausa"
          className="fixed inset-0 z-50 bg-[#1E1B4B] flex items-center justify-center p-4"
        >
          <div className="arcade-card rounded-3xl p-6 sm:p-8 max-w-md w-full text-center space-y-4 animate-pop-in bg-white">
            <div className="w-16 h-16 mx-auto rounded-2xl bg-[#FFBE0B] border-[3px] border-[#1E1B4B] shadow-[0_4px_0_#1E1B4B] flex items-center justify-center">
              <Pause className="w-8 h-8 text-[#1E1B4B]" />
            </div>
            <div className="space-y-1.5">
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-indigo-50 border-2 border-[#1E1B4B] text-[11px] font-extrabold uppercase tracking-wider text-indigo-950">
                Pantalla de privacidad
              </div>
              <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#1E1B4B]">
                Partida en pausa
              </h2>
              <p className="text-sm font-bold text-slate-600">
                El tiempo está detenido y el dibujo oculto. Pasa el dispositivo
                o tómate un descanso; cuando estén listos, continúa.
              </p>
            </div>
            <div className="px-3 py-2 rounded-2xl bg-slate-100 border-2 border-[#1E1B4B] text-xs font-extrabold text-slate-600">
              {team.name} · {turn.playerName} · Tiempo restante {timerLabel}
            </div>
            <button
              type="button"
              autoFocus
              onClick={handleResume}
              className="arcade-btn w-full min-h-[48px] py-3.5 px-5 rounded-2xl bg-[#06D6A0] text-[#1E1B4B] font-display font-bold text-lg flex items-center justify-center gap-2 cursor-pointer"
            >
              <Play className="w-5 h-5 fill-[#1E1B4B]" />
              Reanudar turno
            </button>
          </div>
        </div>
      )}

      {/* Accidental-tap confirmation */}
      {confirmAction && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="team-battle-confirm-title"
          className="fixed inset-0 z-50 bg-[#1E1B4B]/75 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={handleCancelConfirm}
        >
          <div
            className="arcade-card rounded-3xl p-6 max-w-sm w-full text-center space-y-4 animate-pop-in bg-white"
            onClick={(e) => e.stopPropagation()}
          >
            <div
              className={`w-14 h-14 mx-auto rounded-2xl border-[3px] border-[#1E1B4B] shadow-[0_4px_0_#1E1B4B] flex items-center justify-center ${
                confirmAction === 'correct' ? 'bg-[#06D6A0]' : 'bg-amber-300'
              }`}
            >
              {confirmAction === 'correct' ? (
                <CheckCircle2 className="w-7 h-7 text-[#1E1B4B]" />
              ) : (
                <Flag className="w-7 h-7 text-[#1E1B4B]" />
              )}
            </div>
            <div className="space-y-1.5">
              <h2
                id="team-battle-confirm-title"
                className="font-display text-2xl font-bold text-[#1E1B4B]"
              >
                {confirmAction === 'correct'
                  ? '¿Confirmar acierto?'
                  : '¿Seguro que se rinden?'}
              </h2>
              <p className="text-sm font-bold text-slate-600">
                {confirmAction === 'correct'
                  ? `${team.name} sumará los puntos de "${word.word}" y pasará al marcador.`
                  : `${team.name} ganará 0 puntos en este dibujo y pasará al marcador.`}
              </p>
              <p className="text-[11px] font-extrabold text-slate-500">
                El tiempo está en pausa mientras confirmas.
              </p>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                autoFocus
                onClick={handleCancelConfirm}
                className="arcade-btn min-h-[48px] px-4 py-3 rounded-2xl bg-white text-[#1E1B4B] font-display font-bold text-sm cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleConfirmAction}
                className={`arcade-btn min-h-[48px] px-4 py-3 rounded-2xl text-[#1E1B4B] font-display font-bold text-sm cursor-pointer ${
                  confirmAction === 'correct' ? 'bg-[#06D6A0]' : 'bg-amber-300'
                }`}
              >
                {confirmAction === 'correct'
                  ? 'Sí, ¡acertaron!'
                  : 'Sí, rendirse'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
