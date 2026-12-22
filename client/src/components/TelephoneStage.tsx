import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Dices,
  Eye,
  MessageSquare,
  Pencil,
  Send,
  Sparkles,
} from 'lucide-react';
import {
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  DrawOperation,
  RoomStateView,
  ToolType,
  renderOperations,
} from '@drawsomething/shared';
import { soundFX } from '../utils/sound';
import { DrawingCanvas, createClearOp } from './DrawingCanvas';
import { PlayerAvatarBadge } from './PlayerAvatarBadge';
import { ToolPalette } from './ToolPalette';

interface TelephoneStageProps {
  state: RoomStateView;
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
  onRequestRandomPrompt: () => Promise<string | null>;
  onSubmitText: (text: string) => Promise<boolean>;
  onSaveDraft: (operations: DrawOperation[]) => void;
  onSubmitDrawing: (operations: DrawOperation[]) => Promise<boolean>;
}

export const TelephoneStage: React.FC<TelephoneStageProps> = ({
  state,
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
  onRequestRandomPrompt,
  onSubmitText,
  onSaveDraft,
  onSubmitDrawing,
}) => {
  const task = state.telephoneTask;
  const isSpectator = state.meRole === 'spectator';

  const [textInput, setTextInput] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [localOps, setLocalOps] = useState<DrawOperation[]>([]);
  const [redoStack, setRedoStack] = useState<DrawOperation[]>([]);
  const guessCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const stepKey = `${state.roomCode}-${task?.stepIndex ?? 0}-${task?.kind ?? ''}`;

  useEffect(() => {
    setTextInput('');
    setSubmitting(false);
    setLocalOps([]);
    setRedoStack([]);
  }, [stepKey]);

  useEffect(() => {
    if (task?.kind !== 'guess' || !guessCanvasRef.current) return;
    const ctx = guessCanvasRef.current.getContext('2d');
    if (!ctx) return;
    renderOperations(ctx, task.drawingToGuess ?? []);
  }, [task?.kind, task?.drawingToGuess, stepKey]);

  if (!task) return null;

  const stepLabel =
    task.kind === 'prompt'
      ? 'Escribe una frase o palabra secreta'
      : task.kind === 'draw'
        ? '¡Dibuja lo que te tocó!'
        : '¿Qué es este dibujo?';

  const handleTextSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || !textInput.trim()) return;
    setSubmitting(true);
    const ok = await onSubmitText(textInput.trim());
    if (ok) {
      soundFX.playConfirm();
    } else {
      soundFX.playError();
    }
    setSubmitting(false);
  };

  const handleRandomPrompt = async () => {
    soundFX.playReroll();
    const word = await onRequestRandomPrompt();
    if (word) setTextInput(word);
  };

  const commitLocalOp = (op: DrawOperation) => {
    setLocalOps((prev) => {
      const next = [...prev, op];
      onSaveDraft(next);
      return next;
    });
    setRedoStack([]);
  };

  const handleLocalUndo = () => {
    setLocalOps((prev) => {
      if (prev.length === 0) return prev;
      const popped = prev[prev.length - 1];
      const next = prev.slice(0, -1);
      setRedoStack((r) => [...r, popped]);
      onSaveDraft(next);
      return next;
    });
  };

  const handleLocalRedo = () => {
    setRedoStack((prev) => {
      if (prev.length === 0) return prev;
      const restored = prev[prev.length - 1];
      setLocalOps((ops) => {
        const next = [...ops, restored];
        onSaveDraft(next);
        return next;
      });
      return prev.slice(0, -1);
    });
  };

  const handleDrawingSubmit = async () => {
    if (submitting) return;
    setSubmitting(true);
    const ok = await onSubmitDrawing(localOps);
    if (ok) {
      soundFX.playConfirm();
    } else {
      soundFX.playError();
    }
    setSubmitting(false);
  };

  const submittedCount = task.submittedPlayerIds.length;
  const totalPlayers = state.players.length;

  return (
    <div className={`flex-1 min-h-0 flex flex-col gap-3 w-full mx-auto ${
        !isSpectator && !task.submitted && task.kind === 'draw'
          ? 'max-w-4xl lg:max-w-none'
          : 'max-w-4xl'
      }`}>
      {/* Step Header + Player Readiness */}
      <div
        className={`arcade-card-sm rounded-2xl p-3 sm:p-4 flex-wrap items-center justify-between gap-2 bg-white/95 ${
          // On mobile the header already shows the step; leave the room to the canvas
          !isSpectator && !task.submitted && task.kind === 'draw'
            ? 'hidden sm:flex'
            : 'flex'
        }`}
      >
        <div className="flex items-center gap-2 flex-wrap">
          <span className="px-3 py-1 rounded-full bg-[#8338EC] text-white border-2 border-[#1E1B4B] font-display font-bold text-xs uppercase">
            📞 Paso {task.stepIndex + 1} de {task.totalSteps}
          </span>
          <span className="font-display font-bold text-base sm:text-lg text-[#1E1B4B]">
            {stepLabel}
          </span>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          {state.players.map((p) => {
            const done = task.submittedPlayerIds.includes(p.id);
            return (
              <span
                key={p.id}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-xl border-2 border-[#1E1B4B] text-xs font-extrabold ${
                  done ? 'bg-emerald-100 text-emerald-900' : 'bg-slate-50 text-slate-600'
                }`}
              >
                <PlayerAvatarBadge
                  nickname={p.nickname}
                  avatarColor={p.avatarColor}
                  avatar={p.avatar}
                  size="xs"
                />
                <span className="max-w-[70px] truncate">{p.nickname}</span>
                {done && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />}
              </span>
            );
          })}
        </div>
      </div>

      {/* Spectator View */}
      {isSpectator ? (
        <div className="arcade-card rounded-3xl p-8 text-center space-y-4 my-auto animate-pop-in">
          <div className="w-16 h-16 mx-auto rounded-2xl bg-[#3A86FF] text-white border-[3px] border-[#1E1B4B] shadow-[0_4px_0_#1E1B4B] flex items-center justify-center">
            <Eye className="w-8 h-8" />
          </div>
          <h2 className="font-display text-2xl sm:text-3xl font-bold">
            {stepLabel}
          </h2>
          <p className="text-sm font-bold text-slate-600">
            {submittedCount}/{totalPlayers} jugadores han terminado este paso. Al final verán el álbum animado completo.
          </p>
        </div>
      ) : task.submitted ? (
        <div className="arcade-card rounded-3xl p-8 text-center space-y-4 my-auto animate-pop-in bg-emerald-50">
          <div className="w-16 h-16 mx-auto rounded-2xl bg-[#06D6A0] border-[3px] border-[#1E1B4B] shadow-[0_4px_0_#1E1B4B] flex items-center justify-center">
            <CheckCircle2 className="w-8 h-8 text-[#1E1B4B]" />
          </div>
          <h2 className="font-display text-2xl sm:text-3xl font-bold text-emerald-900">
            ¡Enviado!
          </h2>
          <p className="text-sm font-extrabold text-emerald-800">
            Esperando a los demás ({submittedCount}/{totalPlayers} listos)...
          </p>
        </div>
      ) : task.kind === 'prompt' ? (
        <form
          onSubmit={handleTextSubmit}
          className="arcade-card rounded-3xl p-6 sm:p-8 max-w-xl w-full mx-auto my-auto space-y-5 animate-pop-in bg-white"
        >
          <div className="text-center space-y-1.5">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#FFBE0B] border-2 border-[#1E1B4B] text-xs font-extrabold uppercase">
              <Sparkles className="w-3.5 h-3.5" /> Inicio de tu cadena
            </div>
            <h2 className="font-display text-2xl sm:text-3xl font-bold">
              Inventa una frase divertida
            </h2>
            <p className="text-xs sm:text-sm font-bold text-slate-600">
              El siguiente jugador tendrá que dibujarla (ej. &quot;Un gato astronauta comiendo taco&quot;).
            </p>
          </div>

          <input
            type="text"
            autoFocus
            maxLength={60}
            value={textInput}
            onChange={(e) => setTextInput(e.target.value)}
            placeholder="Escribe una palabra o frase..."
            className="w-full px-4 py-3.5 rounded-2xl border-[3px] border-[#1E1B4B] bg-indigo-50/70 font-bold text-lg focus:outline-none focus:bg-white focus:ring-4 focus:ring-[#FFBE0B]/60"
          />

          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              onClick={handleRandomPrompt}
              className="arcade-btn px-4 py-3 rounded-2xl bg-indigo-100 text-[#1E1B4B] font-extrabold text-sm flex items-center gap-2 cursor-pointer"
            >
              <Dices className="w-4 h-4" />
              Palabra aleatoria
            </button>
            <button
              type="submit"
              disabled={submitting || !textInput.trim()}
              className="arcade-btn flex-1 py-3 px-5 rounded-2xl bg-[#06D6A0] text-[#1E1B4B] font-display font-bold text-lg flex items-center justify-center gap-2 cursor-pointer"
            >
              <Send className="w-5 h-5" />
              Enviar Frase
            </button>
          </div>
        </form>
      ) : task.kind === 'draw' ? (
        <div className="flex-1 min-h-0 flex flex-col gap-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 px-1">
            <div className="inline-flex items-center gap-2 px-4 py-2 rounded-2xl bg-[#FFBE0B] border-[3px] border-[#1E1B4B] shadow-[0_3px_0_#1E1B4B]">
              <Pencil className="w-4 h-4 shrink-0" />
              <span className="text-xs font-extrabold uppercase">Dibuja:</span>
              <span className="font-display text-lg sm:text-xl font-bold">
                {task.promptToDraw}
              </span>
            </div>

            <button
              type="button"
              disabled={submitting}
              onClick={handleDrawingSubmit}
              className="arcade-btn px-4 py-2 rounded-2xl bg-[#06D6A0] text-[#1E1B4B] font-display font-bold text-sm sm:text-base flex items-center gap-2 cursor-pointer"
            >
              <CheckCircle2 className="w-5 h-5" />
              ¡Terminé de Dibujar!
            </button>
          </div>

          <div className="play-area play-area--side">
          <div className="canvas-stage flex-1 min-h-[200px] sm:flex-none w-full max-w-[880px] lg:max-w-none mx-auto">
            <div className="canvas-fit">
              <DrawingCanvas
                roundKey={stepKey}
                isDrawer
                localOnly
                tool={tool}
                color={color}
                size={size}
                stylusOnly={stylusOnly}
                onStylusDetected={onStylusDetected}
                operations={localOps}
                onStrokeCommit={commitLocalOp}
                onFill={commitLocalOp}
              />
            </div>
          </div>

          <div className="w-full max-w-[880px] mx-auto shrink-0">
            <ToolPalette
              tool={tool}
              color={color}
              size={size}
              canUndo={localOps.length > 0}
              canRedo={redoStack.length > 0}
              stylusOnly={stylusOnly}
              stylusDetected={stylusDetected}
              onSelectTool={onSelectTool}
              onSelectColor={onSelectColor}
              onSelectSize={onSelectSize}
              onToggleStylusOnly={onToggleStylusOnly}
              onUndo={handleLocalUndo}
              onRedo={handleLocalRedo}
              onClear={() => commitLocalOp(createClearOp())}
            />
          </div>
          </div>
        </div>
      ) : (
        <div className="flex-1 min-h-0 flex flex-col gap-3 max-w-3xl lg:max-w-[min(48rem,calc((100dvh-20rem)*1.5))] w-full mx-auto">
          <div className="rounded-3xl border-[3px] border-[#1E1B4B] shadow-[0_6px_0_#1E1B4B] overflow-hidden bg-white aspect-[3/2]">
            <canvas
              ref={guessCanvasRef}
              width={CANVAS_WIDTH}
              height={CANVAS_HEIGHT}
              className="w-full h-full block"
            />
          </div>

          <form
            onSubmit={handleTextSubmit}
            className="arcade-card-sm rounded-2xl p-3 sm:p-4 flex flex-col sm:flex-row gap-2.5 bg-white"
          >
            <div className="flex items-center gap-2 flex-1">
              <MessageSquare className="w-5 h-5 text-[#3A86FF] shrink-0" />
              <input
                type="text"
                autoFocus
                maxLength={60}
                value={textInput}
                onChange={(e) => setTextInput(e.target.value)}
                placeholder="¿Qué crees que dibujaron?"
                className="w-full px-3.5 py-2.5 rounded-xl border-2 border-[#1E1B4B] bg-indigo-50/70 font-bold text-base focus:outline-none focus:bg-white focus:ring-3 focus:ring-[#3A86FF]/40"
              />
            </div>
            <button
              type="submit"
              disabled={submitting || !textInput.trim()}
              className="arcade-btn px-5 py-2.5 rounded-xl bg-[#06D6A0] text-[#1E1B4B] font-display font-bold text-base flex items-center justify-center gap-2 cursor-pointer shrink-0"
            >
              <Send className="w-4 h-4" />
              Enviar Adivinanza
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
