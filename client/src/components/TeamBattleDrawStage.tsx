import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  Flag,
  Pencil,
  Swords,
  Timer,
} from 'lucide-react';
import {
  DrawOperation,
  ToolType,
  WordEntry,
} from '@drawsomething/shared';
import { soundFX } from '../utils/sound';
import { musicEngine } from '../utils/music';
import {
  TEAM_UI,
  TeamBattleConfig,
  TeamBattleOutcome,
  TeamBattleTurn,
} from '../utils/teamBattle';
import { DrawingCanvas, createClearOp } from './DrawingCanvas';
import { ToolPalette } from './ToolPalette';

interface TeamBattleDrawStageProps {
  config: TeamBattleConfig;
  turn: TeamBattleTurn;
  word: WordEntry;
  turnNumber: number;
  totalTurns: number;
  onComplete: (payload: {
    outcome: TeamBattleOutcome;
    elapsedMs: number;
  }) => void;
  onExit: () => void;
  audioControls?: React.ReactNode;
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

export const TeamBattleDrawStage: React.FC<TeamBattleDrawStageProps> = ({
  config,
  turn,
  word,
  turnNumber,
  totalTurns,
  onComplete,
  onExit,
  audioControls,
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

  const [operations, setOperations] = useState<DrawOperation[]>([]);
  const [redoStack, setRedoStack] = useState<DrawOperation[]>([]);
  const [peekWord, setPeekWord] = useState(false);

  const durationMs = config.turnDurationSec * 1000;
  const startedAtRef = useRef<number>(Date.now());
  const endsAtRef = useRef<number>(startedAtRef.current + durationMs);
  const finishedRef = useRef<boolean>(false);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;
  const lastTickSecondRef = useRef<number | null>(null);
  const urgentRef = useRef<boolean>(false);
  const finishRef = useRef<(outcome: TeamBattleOutcome) => void>(() => {});
  const [now, setNow] = useState<number>(() => Date.now());

  finishRef.current = (outcome: TeamBattleOutcome) => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    musicEngine.setUrgent(false);
    const elapsedMs =
      outcome === 'timeout'
        ? durationMs
        : Math.min(
            durationMs,
            Math.max(0, Date.now() - startedAtRef.current)
          );
    onCompleteRef.current({ outcome, elapsedMs });
  };

  useEffect(() => {
    const tick = () => {
      const t = Date.now();
      setNow(t);
      const remaining = endsAtRef.current - t;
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

  const remainingMs = Math.max(0, endsAtRef.current - now);
  const remainingSec = Math.ceil(remainingMs / 1000);
  const minutes = Math.floor(remainingSec / 60);
  const seconds = remainingSec % 60;
  const timerLabel = `${minutes}:${String(seconds).padStart(2, '0')}`;
  const timerPct = Math.max(
    0,
    Math.min(100, (remainingMs / Math.max(1, durationMs)) * 100)
  );
  const isLowTime = remainingMs <= 10000;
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

  return (
    <div className="h-[100dvh] sm:h-auto sm:min-h-[100dvh] w-full max-w-6xl mx-auto p-1.5 sm:p-4 flex flex-col gap-2 sm:gap-3">
      {/* Top bar */}
      <div className="flex items-center justify-between gap-2 flex-wrap shrink-0">
        <button
          type="button"
          onClick={() => {
            soundFX.playBack();
            onExit();
          }}
          className="arcade-btn px-3 py-1.5 rounded-xl bg-white text-[#1E1B4B] font-display font-bold text-xs sm:text-sm cursor-pointer"
        >
          Salir
        </button>
        <div className="flex flex-wrap items-center gap-2 justify-center">
          <span className="px-3 py-1.5 rounded-full bg-white border-2 border-[#1E1B4B] text-xs font-extrabold text-[#1E1B4B]">
            Ronda {turn.round}/{config.totalRounds} · Dibujo {turnNumber}/
            {totalTurns}
          </span>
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
                className={`font-display font-bold text-xl sm:text-2xl leading-none tabular-nums inline-flex items-center gap-1 ${
                  isLowTime ? 'text-[#FF4D6D] animate-pulse' : 'text-[#1E1B4B]'
                }`}
              >
                <Timer className="w-4 h-4" />
                {timerLabel}
              </span>
            </div>
            <div className="h-2.5 rounded-full bg-white border-2 border-[#1E1B4B] overflow-hidden">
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
              onClick={() => finishRef.current('correct')}
              className="arcade-btn flex-1 sm:flex-none px-4 py-2.5 rounded-2xl bg-[#06D6A0] text-[#1E1B4B] font-display font-bold text-sm sm:text-base flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <CheckCircle2 className="w-5 h-5" />
              ¡Acertó!
            </button>
            <button
              type="button"
              onClick={() => finishRef.current('gaveUp')}
              className="arcade-btn flex-1 sm:flex-none px-4 py-2.5 rounded-2xl bg-amber-300 text-[#1E1B4B] font-display font-bold text-sm sm:text-base flex items-center justify-center gap-1.5 cursor-pointer"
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
            onPointerDown={(e) => {
              e.preventDefault();
              setPeekWord(true);
            }}
            onPointerUp={() => setPeekWord(false)}
            onPointerLeave={() => setPeekWord(false)}
            onPointerCancel={() => setPeekWord(false)}
            onContextMenu={(e) => e.preventDefault()}
            style={{ touchAction: 'none' }}
            className={`select-none px-3 py-1.5 rounded-xl border-2 border-[#1E1B4B] text-xs font-extrabold cursor-pointer transition-colors ${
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
      <div className="relative flex-1 min-h-[160px] sm:flex-none w-full max-w-[880px] mx-auto flex">
        <DrawingCanvas
          roundKey={`team-battle-${turn.index}-${turn.playerName}`}
          isDrawer
          localOnly
          tool={tool}
          color={color}
          size={size}
          stylusOnly={stylusOnly}
          onStylusDetected={onStylusDetected}
          operations={operations}
          onStrokeCommit={commitLocalOp}
          onFill={commitLocalOp}
        />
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
  );
};
