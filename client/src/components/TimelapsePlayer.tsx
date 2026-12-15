import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Download, Pause, Play, RotateCcw } from 'lucide-react';
import {
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  DrawOperation,
  clearCanvasWhite,
  drawOperation,
  drawStrokeOperation,
  renderOperations,
} from '@drawsomething/shared';
import { soundFX } from '../utils/sound';

interface TimelapsePlayerProps {
  operations: DrawOperation[];
  autoPlay?: boolean;
  loop?: boolean;
  compact?: boolean;
  startAtEnd?: boolean;
  downloadFilename?: string;
}

interface OpSpan {
  op: DrawOperation;
  startUnit: number;
  endUnit: number;
  units: number;
}

const SPEEDS = [1, 2, 4] as const;

export const TimelapsePlayer: React.FC<TimelapsePlayerProps> = ({
  operations,
  autoPlay = true,
  loop = false,
  compact = false,
  startAtEnd = false,
  downloadFilename,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const baseCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const scratchCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const timeline = useMemo(() => {
    const spans: OpSpan[] = [];
    let cursor = 0;
    for (const op of operations) {
      const units =
        op.type === 'stroke' ? Math.max(1, op.points.length) : 12;
      spans.push({
        op,
        startUnit: cursor,
        endUnit: cursor + units,
        units,
      });
      cursor += units;
    }
    return { spans, totalUnits: cursor };
  }, [operations]);

  const [playing, setPlaying] = useState(
    autoPlay && timeline.totalUnits > 0
  );
  const [speed, setSpeed] = useState<(typeof SPEEDS)[number]>(1);
  const [progress, setProgress] = useState(
    startAtEnd && timeline.totalUnits > 0 ? 1 : 0
  );

  const unitCursorRef = useRef(
    startAtEnd && timeline.totalUnits > 0 ? timeline.totalUnits : 0
  );
  const committedOpCountRef = useRef(
    startAtEnd && timeline.totalUnits > 0 ? operations.length : 0
  );
  const playingRef = useRef(playing);
  const speedRef = useRef(speed);
  const loopRef = useRef(loop);

  playingRef.current = playing;
  speedRef.current = speed;
  loopRef.current = loop;

  const ensureOffscreenCanvases = () => {
    if (!baseCanvasRef.current) {
      const c = document.createElement('canvas');
      c.width = CANVAS_WIDTH;
      c.height = CANVAS_HEIGHT;
      baseCanvasRef.current = c;
    }
    if (!scratchCanvasRef.current) {
      const c = document.createElement('canvas');
      c.width = CANVAS_WIDTH;
      c.height = CANVAS_HEIGHT;
      scratchCanvasRef.current = c;
    }
    return {
      base: baseCanvasRef.current,
      scratch: scratchCanvasRef.current,
    };
  };

  const renderAtUnit = (targetUnit: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const { base, scratch } = ensureOffscreenCanvases();
    const baseCtx = base.getContext('2d');
    if (!baseCtx) return;

    if (timeline.totalUnits === 0) {
      clearCanvasWhite(baseCtx);
      clearCanvasWhite(ctx);
      committedOpCountRef.current = 0;
      return;
    }

    const clamped = Math.max(0, Math.min(timeline.totalUnits, targetUnit));

    // Count how many full operations are completed at clamped
    let fullOps = 0;
    while (
      fullOps < timeline.spans.length &&
      timeline.spans[fullOps].endUnit <= clamped
    ) {
      fullOps++;
    }

    if (fullOps < committedOpCountRef.current) {
      renderOperations(
        baseCtx,
        operations.slice(0, fullOps),
        scratch
      );
      committedOpCountRef.current = fullOps;
    } else if (fullOps > committedOpCountRef.current) {
      if (committedOpCountRef.current === 0) {
        clearCanvasWhite(baseCtx);
      }
      for (let i = committedOpCountRef.current; i < fullOps; i++) {
        drawOperation(baseCtx, operations[i], scratch);
      }
      committedOpCountRef.current = fullOps;
    } else if (committedOpCountRef.current === 0) {
      clearCanvasWhite(baseCtx);
    }

    // Blit base canvas to visible canvas
    ctx.drawImage(base, 0, 0);

    // Draw partial active stroke if any
    if (fullOps < timeline.spans.length) {
      const activeSpan = timeline.spans[fullOps];
      if (activeSpan.op.type === 'stroke' && clamped > activeSpan.startUnit) {
        const ptCount = Math.max(
          1,
          Math.min(
            activeSpan.op.points.length,
            Math.ceil(clamped - activeSpan.startUnit)
          )
        );
        drawStrokeOperation(
          ctx,
          {
            ...activeSpan.op,
            points: activeSpan.op.points.slice(0, ptCount),
          },
          scratch
        );
      }
    }
  };

  // Reset when operations change
  useEffect(() => {
    const initialAtEnd = startAtEnd && timeline.totalUnits > 0;
    unitCursorRef.current = initialAtEnd ? timeline.totalUnits : 0;
    committedOpCountRef.current = initialAtEnd ? operations.length : 0;
    const { base, scratch } = ensureOffscreenCanvases();
    const baseCtx = base.getContext('2d');
    if (baseCtx) {
      if (initialAtEnd) {
        renderOperations(baseCtx, operations, scratch);
      } else {
        clearCanvasWhite(baseCtx);
      }
    }
    renderAtUnit(unitCursorRef.current);
    setProgress(initialAtEnd ? 1 : 0);
    setPlaying(autoPlay && timeline.totalUnits > 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timeline, autoPlay, startAtEnd]);

  useEffect(() => {
    if (!playing || timeline.totalUnits === 0) return;

    const baseDurationSec = Math.min(
      10,
      Math.max(2.5, timeline.totalUnits / 45)
    );
    const unitsPerSec = timeline.totalUnits / baseDurationSec;

    let rafId = 0;
    let lastTs = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(0.1, Math.max(0, (now - lastTs) / 1000));
      lastTs = now;

      if (!playingRef.current) return;

      const nextUnit =
        unitCursorRef.current + dt * unitsPerSec * speedRef.current;

      if (nextUnit >= timeline.totalUnits) {
        unitCursorRef.current = timeline.totalUnits;
        renderAtUnit(timeline.totalUnits);
        setProgress(1);
        if (loopRef.current) {
          unitCursorRef.current = 0;
          committedOpCountRef.current = 0;
          setProgress(0);
        } else {
          setPlaying(false);
          return;
        }
      } else {
        unitCursorRef.current = nextUnit;
        renderAtUnit(nextUnit);
        setProgress(nextUnit / timeline.totalUnits);
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, timeline]);

  const handleTogglePlay = () => {
    if (timeline.totalUnits === 0) return;
    soundFX.playButtonClick();
    if (!playing && unitCursorRef.current >= timeline.totalUnits) {
      unitCursorRef.current = 0;
      committedOpCountRef.current = 0;
      renderAtUnit(0);
      setProgress(0);
    }
    setPlaying((p) => !p);
  };

  const handleRestart = () => {
    if (timeline.totalUnits === 0) return;
    soundFX.playOptionSelect();
    unitCursorRef.current = 0;
    committedOpCountRef.current = 0;
    renderAtUnit(0);
    setProgress(0);
    setPlaying(true);
  };

  const handleScrub = (pct: number) => {
    if (timeline.totalUnits === 0) return;
    const clampedPct = Math.max(0, Math.min(1, pct));
    const target = clampedPct * timeline.totalUnits;
    unitCursorRef.current = target;
    renderAtUnit(target);
    setProgress(clampedPct);
  };

  const handleDownload = () => {
    if (!downloadFilename) return;
    const canvas = document.createElement('canvas');
    canvas.width = CANVAS_WIDTH;
    canvas.height = CANVAS_HEIGHT;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    renderOperations(ctx, operations);
    soundFX.playCopy();
    const link = document.createElement('a');
    link.download = downloadFilename;
    link.href = canvas.toDataURL('image/png');
    link.click();
  };

  return (
    <div className="space-y-2.5">
      <div className="relative rounded-2xl border-[3px] border-[#1E1B4B] overflow-hidden bg-white aspect-[3/2]">
        <canvas
          ref={canvasRef}
          width={CANVAS_WIDTH}
          height={CANVAS_HEIGHT}
          className="w-full h-full block"
        />
        {timeline.totalUnits === 0 && (
          <div className="absolute inset-0 flex items-center justify-center text-xs font-extrabold text-slate-400">
            Sin trazos en esta ronda
          </div>
        )}
        {compact && timeline.totalUnits > 0 && (
          <div className="absolute left-0 right-0 bottom-0 h-1.5 bg-slate-200/70 pointer-events-none">
            <div
              className="h-full bg-[#FFBE0B] transition-[width] duration-75"
              style={{ width: `${Math.round(progress * 100)}%` }}
            />
          </div>
        )}
        {compact && timeline.totalUnits > 0 && !playing && (
          <button
            type="button"
            onClick={handleRestart}
            title="Repetir timelapse"
            className="absolute bottom-2 right-2 px-2.5 py-1 rounded-xl bg-[#FFBE0B] border-2 border-[#1E1B4B] text-[#1E1B4B] font-display font-bold text-xs flex items-center gap-1 shadow-[0_2px_0_#1E1B4B] cursor-pointer hover:brightness-105"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Replay
          </button>
        )}
      </div>

      {!compact && timeline.totalUnits > 0 && (
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <button
            type="button"
            onClick={handleTogglePlay}
            className="arcade-btn px-3 py-2 rounded-xl bg-[#06D6A0] text-[#1E1B4B] font-display font-bold text-xs flex items-center gap-1.5 cursor-pointer"
          >
            {playing ? (
              <>
                <Pause className="w-4 h-4" /> Pausar
              </>
            ) : (
              <>
                <Play className="w-4 h-4 fill-current" />{' '}
                {progress >= 1 ? 'Repetir' : 'Reproducir'}
              </>
            )}
          </button>

          <button
            type="button"
            onClick={handleRestart}
            title="Reiniciar"
            className="arcade-btn p-2 rounded-xl bg-slate-100 text-[#1E1B4B] cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
          </button>

          <input
            type="range"
            min={0}
            max={1000}
            value={Math.round(progress * 1000)}
            onChange={(e) => handleScrub(Number(e.target.value) / 1000)}
            aria-label="Progreso del timelapse"
            className="flex-1 min-w-[100px] accent-[#FF4D6D] cursor-pointer"
          />

          <div className="flex items-center gap-1">
            {SPEEDS.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => {
                  soundFX.playOptionSelect();
                  setSpeed(s);
                }}
                className={`px-2 py-1.5 rounded-xl border-2 border-[#1E1B4B] font-display font-bold text-xs cursor-pointer ${
                  speed === s
                    ? 'bg-[#FFBE0B] text-[#1E1B4B]'
                    : 'bg-slate-50 text-slate-700'
                }`}
              >
                {s}x
              </button>
            ))}
          </div>

          {downloadFilename && (
            <button
              type="button"
              onClick={handleDownload}
              className="arcade-btn px-3 py-2 rounded-xl bg-sky-100 text-[#1E1B4B] font-extrabold text-xs flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-4 h-4" />
              PNG
            </button>
          )}
        </div>
      )}
    </div>
  );
};
