import React, { useEffect, useRef } from 'react';
import {
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  ClearOperation,
  DrawOperation,
  FillOperation,
  Point,
  StrokeCommitPayload,
  StrokeOperation,
  StrokePointsPayload,
  StrokeStartPayload,
  ToolType,
  clearCanvasWhite,
  drawOperation,
  drawStrokeOperation,
  renderOperations,
} from '@drawsomething/shared';
import { socket } from '../socket';
import { soundFX } from '../utils/sound';

interface DrawingCanvasProps {
  roundKey: string;
  isDrawer: boolean;
  tool: ToolType;
  color: string;
  size: number;
  stylusOnly?: boolean;
  localOnly?: boolean;
  locked?: boolean;
  lockMessage?: string;
  forcedColor?: string | null;
  forcedSize?: number | null;
  mirrorHorizontal?: boolean;
  rotateView180?: boolean;
  hideCommitted?: boolean;
  maxInkRemaining?: number | null;
  /** Ink already spent this round (used to cap live eraser refund preview). */
  maxInkRefund?: number | null;
  /** Optional live stroke rendered on top (spectator / TV mode). */
  externalLiveOperation?: StrokeOperation | null;
  /** Called with the in-progress local stroke for live broadcasting. */
  onLocalLiveStroke?: (stroke: StrokeOperation | null) => void;
  onLiveInkChange?: (liveStrokeInk: number) => void;
  onStylusDetected?: () => void;
  operations: DrawOperation[];
  onStrokeCommit: (op: StrokeOperation) => void;
  onFill: (op: FillOperation) => void;
}

function createId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function createClearOp(): ClearOperation {
  return { id: createId('clear'), type: 'clear' };
}

export const DrawingCanvas: React.FC<DrawingCanvasProps> = ({
  roundKey,
  isDrawer,
  tool,
  color,
  size,
  stylusOnly = false,
  localOnly = false,
  locked = false,
  lockMessage,
  forcedColor = null,
  forcedSize = null,
  mirrorHorizontal = false,
  rotateView180 = false,
  hideCommitted = false,
  maxInkRemaining = null,
  maxInkRefund = null,
  externalLiveOperation = null,
  onLocalLiveStroke,
  onLiveInkChange,
  onStylusDetected,
  operations,
  onStrokeCommit,
  onFill,
}) => {
  const visibleCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const baseCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const scratchCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const renderedOpsRef = useRef<DrawOperation[]>([]);
  const localLiveOpRef = useRef<StrokeOperation | null>(null);
  const remoteLiveOpsRef = useRef<Map<string, StrokeOperation>>(new Map());
  const onLocalLiveStrokeRef = useRef(onLocalLiveStroke);
  onLocalLiveStrokeRef.current = onLocalLiveStroke;
  const pendingPointsRef = useRef<Point[]>([]);
  const flushTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const rafPendingRef = useRef<boolean>(false);
  const liveInkUsedRef = useRef<number>(0);

  const activePointerIdRef = useRef<number | null>(null);
  const activePointerTypeRef = useRef<string | null>(null);
  const strokeStartedAtRef = useRef<number>(0);
  const lastPenUpAtRef = useRef<number>(0);
  const stylusNotifiedRef = useRef<boolean>(false);

  const getOffscreen = () => {
    if (!baseCanvasRef.current) {
      const c = document.createElement('canvas');
      c.width = CANVAS_WIDTH;
      c.height = CANVAS_HEIGHT;
      baseCanvasRef.current = c;
      const ctx = c.getContext('2d');
      if (ctx) clearCanvasWhite(ctx);
    }
    if (!scratchCanvasRef.current) {
      const c = document.createElement('canvas');
      c.width = CANVAS_WIDTH;
      c.height = CANVAS_HEIGHT;
      scratchCanvasRef.current = c;
    }
    return {
      baseCanvas: baseCanvasRef.current,
      baseCtx: baseCanvasRef.current.getContext('2d'),
      scratchCanvas: scratchCanvasRef.current,
    };
  };

  const compositeVisible = () => {
    const visible = visibleCanvasRef.current;
    if (!visible) return;
    const vctx = visible.getContext('2d');
    if (!vctx) return;
    const { baseCanvas, scratchCanvas } = getOffscreen();

    vctx.clearRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
    if (hideCommitted) {
      clearCanvasWhite(vctx);
    } else {
      vctx.drawImage(baseCanvas, 0, 0);
    }

    for (const remoteOp of remoteLiveOpsRef.current.values()) {
      drawStrokeOperation(vctx, remoteOp, scratchCanvas);
    }
    if (localLiveOpRef.current) {
      drawStrokeOperation(vctx, localLiveOpRef.current, scratchCanvas);
    }
    if (externalLiveOperation) {
      drawStrokeOperation(vctx, externalLiveOperation, scratchCanvas);
    }
  };

  const scheduleComposite = () => {
    if (rafPendingRef.current) return;
    rafPendingRef.current = true;
    requestAnimationFrame(() => {
      rafPendingRef.current = false;
      compositeVisible();
    });
  };

  useEffect(() => {
    scheduleComposite();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [externalLiveOperation]);

  useEffect(() => {
    return () => {
      onLocalLiveStrokeRef.current?.(null);
    };
  }, []);

  // Reset live strokes and offscreen buffer on round change
  useEffect(() => {
    soundFX.stopDrawStroke();
    onLocalLiveStrokeRef.current?.(null);
    localLiveOpRef.current = null;
    remoteLiveOpsRef.current.clear();
    pendingPointsRef.current = [];
    liveInkUsedRef.current = 0;
    onLiveInkChange?.(0);
    activePointerIdRef.current = null;
    activePointerTypeRef.current = null;
    if (flushTimerRef.current) {
      clearInterval(flushTimerRef.current);
      flushTimerRef.current = null;
    }
    const { baseCtx } = getOffscreen();
    if (baseCtx) {
      clearCanvasWhite(baseCtx);
    }
    renderedOpsRef.current = [];
    compositeVisible();

    return () => {
      soundFX.stopDrawStroke();
    };
  }, [roundKey]);

  // Sync authoritative operations from RoomStateView
  useEffect(() => {
    const { baseCtx, scratchCanvas } = getOffscreen();
    if (!baseCtx) return;

    const prev = renderedOpsRef.current;
    const isPrefix =
      prev.length <= operations.length &&
      prev.every((op, idx) => op.id === operations[idx]?.id);

    if (isPrefix) {
      for (let i = prev.length; i < operations.length; i++) {
        if (operations[i].type === 'clear') {
          remoteLiveOpsRef.current.clear();
        } else {
          remoteLiveOpsRef.current.delete(operations[i].id);
        }
        drawOperation(baseCtx, operations[i], scratchCanvas);
      }
    } else {
      remoteLiveOpsRef.current.clear();
      renderOperations(baseCtx, operations, scratchCanvas);
    }

    renderedOpsRef.current = operations.map((op) => ({ ...op }));
    compositeVisible();
  }, [operations, hideCommitted]);

  // Listen to live remote drawing events (supports co-drawers and viewers)
  useEffect(() => {
    if (localOnly) return;

    const handleStrokeStart = (payload: StrokeStartPayload) => {
      if (localLiveOpRef.current?.id === payload.id) return;
      remoteLiveOpsRef.current.set(payload.id, {
        id: payload.id,
        type: 'stroke',
        tool: payload.tool,
        color: payload.color,
        size: payload.size,
        points: [payload.point],
        seed: payload.seed,
      });
      scheduleComposite();
    };

    const handleStrokePoints = (payload: StrokePointsPayload) => {
      const live = remoteLiveOpsRef.current.get(payload.id);
      if (!live) return;
      live.points.push(...payload.points);
      scheduleComposite();
    };

    const handleOpCommitted = (op: DrawOperation) => {
      const { baseCtx, scratchCanvas } = getOffscreen();
      if (!baseCtx) return;

      if (op.type === 'clear') {
        remoteLiveOpsRef.current.clear();
      } else {
        remoteLiveOpsRef.current.delete(op.id);
      }

      if (!renderedOpsRef.current.some((existing) => existing.id === op.id)) {
        drawOperation(baseCtx, op, scratchCanvas);
        renderedOpsRef.current.push(op);
      }
      compositeVisible();
    };

    socket.on('draw:stroke_start', handleStrokeStart);
    socket.on('draw:stroke_points', handleStrokePoints);
    socket.on('draw:op_committed', handleOpCommitted);

    return () => {
      socket.off('draw:stroke_start', handleStrokeStart);
      socket.off('draw:stroke_points', handleStrokePoints);
      socket.off('draw:op_committed', handleOpCommitted);
    };
  }, [localOnly]);

  const toLogicalPoint = (
    ev: Pick<PointerEvent, 'clientX' | 'clientY' | 'pointerType' | 'pressure'>
  ): Point => {
    const canvas = visibleCanvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    const rawX = ((ev.clientX - rect.left) / rect.width) * CANVAS_WIDTH;
    const x = mirrorHorizontal ? CANVAS_WIDTH - rawX : rawX;
    const y = ((ev.clientY - rect.top) / rect.height) * CANVAS_HEIGHT;
    const pt: Point = {
      x: Math.max(0, Math.min(CANVAS_WIDTH, Math.round(x * 10) / 10)),
      y: Math.max(0, Math.min(CANVAS_HEIGHT, Math.round(y * 10) / 10)),
    };
    if (ev.pointerType === 'pen' && ev.pressure > 0) {
      pt.p = Math.round(Math.max(0.12, Math.min(1, ev.pressure)) * 100) / 100;
    }
    return pt;
  };

  const flushPendingPoints = () => {
    if (localOnly) {
      pendingPointsRef.current = [];
      return;
    }
    const live = localLiveOpRef.current;
    if (!live || pendingPointsRef.current.length === 0) return;
    const batch = pendingPointsRef.current.splice(0);
    const payload: StrokePointsPayload = { id: live.id, points: batch };
    socket.emit('draw:stroke_points', payload);
  };

  const cancelLocalStroke = () => {
    soundFX.stopDrawStroke();
    if (flushTimerRef.current) {
      clearInterval(flushTimerRef.current);
      flushTimerRef.current = null;
    }
    localLiveOpRef.current = null;
    onLocalLiveStrokeRef.current?.(null);
    pendingPointsRef.current = [];
    liveInkUsedRef.current = 0;
    onLiveInkChange?.(0);
    activePointerIdRef.current = null;
    activePointerTypeRef.current = null;
    compositeVisible();
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawer || locked || e.button > 0) return;
    if (
      maxInkRemaining !== null &&
      tool !== 'eraser' &&
      maxInkRemaining <= 0
    ) {
      return;
    }

    if (e.pointerType === 'pen' && !stylusNotifiedRef.current) {
      stylusNotifiedRef.current = true;
      onStylusDetected?.();
    }

    // Palm rejection: ignore touch when stylus-only is enabled or right after pen lift
    if (stylusOnly && e.pointerType === 'touch') return;
    if (
      e.pointerType === 'touch' &&
      Date.now() - lastPenUpAtRef.current < 400
    ) {
      return;
    }

    // Active pointer lock (or cancel accidental palm touch right before pen tip)
    if (activePointerIdRef.current !== null) {
      if (
        e.pointerType === 'pen' &&
        activePointerTypeRef.current === 'touch' &&
        Date.now() - strokeStartedAtRef.current < 150
      ) {
        cancelLocalStroke();
      } else {
        return;
      }
    }

    e.preventDefault();
    const pt = toLogicalPoint(e.nativeEvent);
    const effectiveColor =
      forcedColor && tool !== 'eraser' ? forcedColor : color;

    if (tool === 'fill') {
      if (maxInkRemaining !== null && maxInkRemaining < 100) return;
      const op: FillOperation = {
        id: createId('fill'),
        type: 'fill',
        x: Math.floor(pt.x),
        y: Math.floor(pt.y),
        color: effectiveColor,
      };
      const { baseCtx, scratchCanvas } = getOffscreen();
      if (baseCtx) {
        drawOperation(baseCtx, op, scratchCanvas);
        renderedOpsRef.current.push(op);
        compositeVisible();
      }
      soundFX.playFill();
      onFill(op);
      return;
    }

    activePointerIdRef.current = e.pointerId;
    activePointerTypeRef.current = e.pointerType;
    strokeStartedAtRef.current = Date.now();
    liveInkUsedRef.current = tool === 'eraser' ? 0 : 6;
    if (tool !== 'eraser') {
      onLiveInkChange?.(liveInkUsedRef.current);
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    soundFX.startDrawStroke(tool);
    soundFX.updateDrawStroke(6);

    const effectiveSize =
      forcedSize !== null && tool !== 'eraser' ? forcedSize : size;

    const op: StrokeOperation = {
      id: createId('stroke'),
      type: 'stroke',
      tool,
      color: effectiveColor,
      size: effectiveSize,
      points: [pt],
      seed: (Math.random() * 0xffffffff) >>> 0,
    };

    localLiveOpRef.current = op;
    pendingPointsRef.current = [];
    if (localOnly) {
      onLocalLiveStrokeRef.current?.(op);
    }
    scheduleComposite();

    if (!localOnly) {
      const startPayload: StrokeStartPayload = {
        id: op.id,
        tool: op.tool,
        color: op.color,
        size: op.size,
        point: pt,
        seed: op.seed,
      };
      socket.emit('draw:stroke_start', startPayload);

      if (flushTimerRef.current) clearInterval(flushTimerRef.current);
      flushTimerRef.current = setInterval(flushPendingPoints, 20);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (
      !isDrawer ||
      locked ||
      !localLiveOpRef.current ||
      e.pointerId !== activePointerIdRef.current
    ) {
      return;
    }

    const nativeEv = e.nativeEvent as PointerEvent & {
      getCoalescedEvents?: () => PointerEvent[];
    };
    const coalesced =
      typeof nativeEv.getCoalescedEvents === 'function'
        ? nativeEv.getCoalescedEvents()
        : [];
    const events = coalesced.length > 0 ? coalesced : [nativeEv];

    const pts = localLiveOpRef.current.points;
    const isInkLimited = maxInkRemaining !== null;
    const isErasing = localLiveOpRef.current.tool === 'eraser';
    let added = false;
    let totalDist = 0;
    let inkExhausted = false;

    for (const ev of events) {
      const pt = toLogicalPoint(ev);
      const last = pts[pts.length - 1];
      const dist = last ? Math.hypot(pt.x - last.x, pt.y - last.y) : 0;
      if (last && dist < 1.5) {
        continue;
      }
      if (isInkLimited) {
        if (isErasing) {
          // Negative live ink previews the refund while erasing.
          const refundLimit =
            maxInkRefund === null
              ? Number.POSITIVE_INFINITY
              : Math.max(0, maxInkRefund);
          if (liveInkUsedRef.current > -refundLimit) {
            liveInkUsedRef.current = Math.max(
              -refundLimit,
              liveInkUsedRef.current - dist
            );
          }
        } else if (maxInkRemaining !== null) {
          if (liveInkUsedRef.current + dist >= maxInkRemaining) {
            inkExhausted = true;
            break;
          }
          liveInkUsedRef.current += dist;
        }
      }
      totalDist += dist;
      pts.push(pt);
      pendingPointsRef.current.push(pt);
      added = true;
    }

    if (added) {
      if (isInkLimited) {
        onLiveInkChange?.(Math.round(liveInkUsedRef.current));
      }
      if (localOnly && localLiveOpRef.current) {
        onLocalLiveStrokeRef.current?.(localLiveOpRef.current);
      }
      soundFX.updateDrawStroke(totalDist);
      scheduleComposite();
    }

    if (inkExhausted) {
      finishStroke();
    }
  };

  const finishStroke = () => {
    soundFX.stopDrawStroke();
    if (!localLiveOpRef.current) return;
    if (flushTimerRef.current) {
      clearInterval(flushTimerRef.current);
      flushTimerRef.current = null;
    }
    flushPendingPoints();

    const finished = localLiveOpRef.current;
    localLiveOpRef.current = null;
    if (localOnly) {
      onLocalLiveStrokeRef.current?.(null);
    }
    liveInkUsedRef.current = 0;
    onLiveInkChange?.(0);
    activePointerIdRef.current = null;
    activePointerTypeRef.current = null;

    const { baseCtx, scratchCanvas } = getOffscreen();
    if (baseCtx) {
      drawOperation(baseCtx, finished, scratchCanvas);
      renderedOpsRef.current.push(finished);
      compositeVisible();
    }

    const payload: StrokeCommitPayload = { operation: finished };
    onStrokeCommit(payload.operation);
  };

  // Auto-commit active stroke if drawer loses turn or canvas locks (e.g. 5s relay handoff)
  useEffect(() => {
    if ((!isDrawer || locked) && localLiveOpRef.current) {
      finishStroke();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isDrawer, locked]);

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.pointerId !== activePointerIdRef.current) return;
    if (e.pointerType === 'pen') {
      lastPenUpAtRef.current = Date.now();
    }
    finishStroke();
  };

  const handlePointerCancel = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.pointerId !== activePointerIdRef.current) return;
    if (e.pointerType === 'pen') {
      lastPenUpAtRef.current = Date.now();
    }
    if (
      e.pointerType === 'touch' &&
      Date.now() - strokeStartedAtRef.current < 150
    ) {
      cancelLocalStroke();
      return;
    }
    finishStroke();
  };

  return (
    <div className="relative w-full h-full sm:h-auto sm:aspect-[3/2] bg-white rounded-2xl sm:rounded-3xl border-[3px] border-[#1E1B4B] shadow-[0_6px_0_#1E1B4B] overflow-hidden select-none touch-none">
      <canvas
        ref={visibleCanvasRef}
        width={CANVAS_WIDTH}
        height={CANVAS_HEIGHT}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
        onContextMenu={(e) => e.preventDefault()}
        style={{ touchAction: 'none' }}
        className={`w-full h-full block bg-white touch-none select-none ${
          rotateView180 ? 'rotate-180' : ''
        } ${
          isDrawer && !locked
            ? tool === 'fill'
              ? 'cursor-cell'
              : 'cursor-crosshair'
            : 'cursor-default'
        }`}
      />
      {locked && lockMessage && (
        <div className="absolute inset-0 bg-[#1E1B4B]/20 backdrop-blur-[1px] flex items-center justify-center p-4 pointer-events-none">
          <div className="px-4 py-2.5 rounded-2xl bg-white/95 border-[3px] border-[#1E1B4B] shadow-[0_4px_0_#1E1B4B] font-display font-bold text-sm sm:text-base text-[#1E1B4B] animate-pop-in">
            {lockMessage}
          </div>
        </div>
      )}
    </div>
  );
};
