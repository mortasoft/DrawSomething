import React, { useEffect, useRef, useState } from 'react';
import {
  Brush,
  Check,
  Eraser,
  Pencil,
  Smile,
  Trash2,
  Type,
  Undo2,
  X,
} from 'lucide-react';
import {
  AVATAR_COLORS,
  AVATAR_ICONS,
  AvatarIcon,
  AvatarMode,
  PlayerAvatar,
} from '@drawsomething/shared';
import { colorName } from '../utils/colorNames';
import { soundFX } from '../utils/sound';
import { PlayerAvatarBadge } from './PlayerAvatarBadge';

interface AvatarEditorModalProps {
  nickname: string;
  initialColor: string;
  initialAvatar?: PlayerAvatar;
  onSave: (result: { avatarColor: string; avatar: PlayerAvatar }) => void;
  onClose: () => void;
}

const AVATAR_CANVAS_SIZE = 128;
const DRAW_INKS = [
  '#111827',
  '#EF4444',
  '#F97316',
  '#FACC15',
  '#22C55E',
  '#06B6D4',
  '#3B82F6',
  '#8338EC',
  '#EC4899',
  '#FFFFFF',
] as const;

const BRUSH_SIZES = [4, 8, 14] as const;

export const AvatarEditorModal: React.FC<AvatarEditorModalProps> = ({
  nickname,
  initialColor,
  initialAvatar,
  onSave,
  onClose,
}) => {
  const [mode, setMode] = useState<AvatarMode>(initialAvatar?.mode ?? 'initial');
  const [avatarColor, setAvatarColor] = useState<string>(initialColor);
  const [selectedIcon, setSelectedIcon] = useState<AvatarIcon>(
    initialAvatar?.icon ?? AVATAR_ICONS[0]
  );

  // Drawing state
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const undoStackRef = useRef<ImageData[]>([]);
  const isDrawingRef = useRef(false);
  const lastPointRef = useRef<{ x: number; y: number } | null>(null);
  const [inkColor, setInkColor] = useState<string>('#111827');
  const [brushSize, setBrushSize] = useState<number>(8);
  const [eraser, setEraser] = useState(false);
  const [canUndo, setCanUndo] = useState(false);
  const [hasDrawn, setHasDrawn] = useState(
    Boolean(initialAvatar?.mode === 'drawing' && initialAvatar.imageData)
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  useEffect(() => {
    if (mode !== 'drawing') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, AVATAR_CANVAS_SIZE, AVATAR_CANVAS_SIZE);

    if (initialAvatar?.imageData) {
      const img = new Image();
      img.onload = () => {
        ctx.drawImage(img, 0, 0, AVATAR_CANVAS_SIZE, AVATAR_CANVAS_SIZE);
      };
      img.src = initialAvatar.imageData;
    }
  }, [mode, initialAvatar?.imageData]);

  const getCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    const scaleX = AVATAR_CANVAS_SIZE / Math.max(1, rect.width);
    const scaleY = AVATAR_CANVAS_SIZE / Math.max(1, rect.height);
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    };
  };

  const pushUndoSnapshot = () => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!ctx) return;
    const snap = ctx.getImageData(0, 0, AVATAR_CANVAS_SIZE, AVATAR_CANVAS_SIZE);
    undoStackRef.current.push(snap);
    if (undoStackRef.current.length > 20) {
      undoStackRef.current.shift();
    }
    setCanUndo(true);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;

    canvas.setPointerCapture(e.pointerId);
    pushUndoSnapshot();
    const pt = getCanvasPoint(e);
    isDrawingRef.current = true;
    lastPointRef.current = pt;

    ctx.save();
    ctx.fillStyle = eraser ? '#FFFFFF' : inkColor;
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, brushSize / 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    setHasDrawn(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingRef.current) return;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    const prev = lastPointRef.current;
    if (!canvas || !ctx || !prev) return;

    const pt = getCanvasPoint(e);
    ctx.save();
    ctx.strokeStyle = eraser ? '#FFFFFF' : inkColor;
    ctx.lineWidth = brushSize;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(prev.x, prev.y);
    ctx.lineTo(pt.x, pt.y);
    ctx.stroke();
    ctx.restore();
    lastPointRef.current = pt;
  };

  const handlePointerUp = () => {
    isDrawingRef.current = false;
    lastPointRef.current = null;
  };

  const handleUndo = () => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    const snap = undoStackRef.current.pop();
    if (!ctx || !snap) return;
    ctx.putImageData(snap, 0, 0);
    setCanUndo(undoStackRef.current.length > 0);
    soundFX.playUndo();
  };

  const handleClear = () => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!ctx) return;
    pushUndoSnapshot();
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, AVATAR_CANVAS_SIZE, AVATAR_CANVAS_SIZE);
    setHasDrawn(false);
    soundFX.playClear();
  };

  const handleSave = () => {
    soundFX.playConfirm();
    if (mode === 'initial') {
      onSave({
        avatarColor,
        avatar: { mode: 'initial', icon: null, imageData: null },
      });
      onClose();
      return;
    }
    if (mode === 'icon') {
      onSave({
        avatarColor,
        avatar: { mode: 'icon', icon: selectedIcon, imageData: null },
      });
      onClose();
      return;
    }
    const canvas = canvasRef.current;
    const dataUrl = canvas ? canvas.toDataURL('image/png') : null;
    if (!dataUrl || !hasDrawn) {
      onSave({
        avatarColor,
        avatar: { mode: 'initial', icon: null, imageData: null },
      });
    } else {
      onSave({
        avatarColor,
        avatar: { mode: 'drawing', icon: null, imageData: dataUrl },
      });
    }
    onClose();
  };

  const previewAvatar: PlayerAvatar =
    mode === 'icon'
      ? { mode: 'icon', icon: selectedIcon }
      : { mode: 'initial' };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="avatar-editor-title"
      className="fixed inset-0 z-50 bg-ink/75 backdrop-blur-xs flex items-center justify-center p-4 short:p-2"
      onClick={onClose}
    >
      <div
        className="arcade-card rounded-3xl p-5 sm:p-6 short:p-3 max-w-md flat:max-w-2xl w-full max-h-[calc(100dvh-1rem)] overflow-y-auto space-y-4 short:space-y-2.5 flat:space-y-0 flat:grid flat:grid-cols-2 flat:content-center flat:gap-x-4 flat:gap-y-2.5 animate-pop-in bg-white relative"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          aria-label="Cerrar editor de avatar"
          onClick={() => {
            soundFX.playBack();
            onClose();
          }}
          className="absolute z-10 top-4 right-4 short:top-2 short:right-2 p-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 border-2 border-ink text-slate-700 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="flex items-center gap-3 pr-8 flat:pr-0">
          <PlayerAvatarBadge
            nickname={nickname}
            avatarColor={avatarColor}
            avatar={mode === 'drawing' ? { mode: 'initial' } : previewAvatar}
            size="lg"
          />
          <div>
            <h2
              id="avatar-editor-title"
              className="font-display text-xl font-bold text-ink"
            >
              Personaliza tu Avatar
            </h2>
            <p className="text-xs font-bold text-slate-600 short:hidden">
              Elige inicial, ícono o dibuja tu propio avatar (128×128)
            </p>
          </div>
        </div>

        {/* Mode Tabs */}
        <div className="grid grid-cols-3 gap-1.5 bg-indigo-50 p-1 rounded-2xl border-2 border-ink">
          {(
            [
              { id: 'initial', label: 'Inicial', icon: Type },
              { id: 'icon', label: 'Ícono', icon: Smile },
              { id: 'drawing', label: 'Dibujar', icon: Brush },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = mode === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  soundFX.playOptionSelect();
                  setMode(tab.id);
                }}
                className={`py-2 px-2 rounded-xl font-display font-bold text-xs sm:text-sm flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                  active
                    ? 'bg-sun text-ink border-2 border-ink'
                    : 'text-slate-700 hover:bg-white/70'
                }`}
              >
                <Icon className="w-4 h-4" />
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Shared Color Picker */}
        <div className="space-y-1.5">
          <div className="text-xs font-extrabold uppercase tracking-wider text-slate-600">
            Color de fondo / marco
          </div>
          <div className="flex items-center justify-center gap-2">
            {AVATAR_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                aria-label={`Color ${colorName(c)}`}
                aria-pressed={avatarColor === c}
                onClick={() => {
                  soundFX.playOptionSelect();
                  setAvatarColor(c);
                }}
                className={`w-8 h-8 rounded-full border-[2.5px] border-ink transition-transform cursor-pointer ${
                  avatarColor === c
                    ? 'scale-115 ring-3 ring-sun'
                    : 'opacity-80 hover:scale-105'
                }`}
                style={{ backgroundColor: c }}
              />
            ))}
          </div>
        </div>

        {/* Mode Content */}
        {mode === 'initial' && (
          <div className="flat:col-start-2 flat:row-start-1 flat:row-span-4 flat:self-center py-5 rounded-2xl bg-indigo-50/70 border-2 border-ink flex flex-col items-center gap-2">
            <PlayerAvatarBadge
              nickname={nickname}
              avatarColor={avatarColor}
              avatar={{ mode: 'initial' }}
              size="xl"
            />
            <span className="text-xs font-extrabold text-slate-600">
              Se mostrará la inicial de tu apodo
            </span>
          </div>
        )}

        {mode === 'icon' && (
          <div className="flat:col-start-2 flat:row-start-1 flat:row-span-4 flat:self-center flat:mt-8 p-3 flat:p-2 rounded-2xl bg-indigo-50/70 border-2 border-ink grid grid-cols-5 gap-2">
            {AVATAR_ICONS.map((icon) => {
              const active = selectedIcon === icon;
              return (
                <button
                  key={icon}
                  type="button"
                  onClick={() => {
                    soundFX.playOptionSelect();
                    setSelectedIcon(icon);
                  }}
                  className={`h-11 rounded-xl border-2 text-2xl flex items-center justify-center transition-transform cursor-pointer ${
                    active
                      ? 'bg-sun border-ink scale-105'
                      : 'bg-white border-slate-300 hover:border-ink'
                  }`}
                >
                  {icon}
                </button>
              );
            })}
          </div>
        )}

        {mode === 'drawing' && (
          <div className="flat:col-start-2 flat:row-start-1 flat:row-span-4 flat:self-center space-y-3 short:space-y-2">
            <div className="flex justify-center">
              <canvas
                ref={canvasRef}
                width={AVATAR_CANVAS_SIZE}
                height={AVATAR_CANVAS_SIZE}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerUp}
                className="w-52 h-52 short:w-40 short:h-40 short:max-[22rem]:w-32 short:max-[22rem]:h-32 flat:w-32 flat:h-32 rounded-2xl border-[3px] border-ink shadow-hard-4 bg-white touch-none cursor-crosshair"
              />
            </div>

            {/* Drawing Tools */}
            <div className="flex items-center justify-between gap-1.5 flex-wrap">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => {
                    soundFX.playOptionSelect();
                    setEraser(false);
                  }}
                  className={`px-2.5 py-1.5 rounded-xl border-2 border-ink text-xs font-extrabold flex items-center gap-1 cursor-pointer ${
                    !eraser ? 'bg-sun' : 'bg-slate-50'
                  }`}
                >
                  <Pencil className="w-3.5 h-3.5" /> Lápiz
                </button>
                <button
                  type="button"
                  onClick={() => {
                    soundFX.playOptionSelect();
                    setEraser(true);
                  }}
                  className={`px-2.5 py-1.5 rounded-xl border-2 border-ink text-xs font-extrabold flex items-center gap-1 cursor-pointer ${
                    eraser ? 'bg-sun' : 'bg-slate-50'
                  }`}
                >
                  <Eraser className="w-3.5 h-3.5" /> Borrar
                </button>
              </div>

              <div className="flex items-center gap-1">
                {BRUSH_SIZES.map((s) => (
                  <button
                    key={s}
                    type="button"
                    aria-label={`Grosor ${s}`}
                    onClick={() => {
                      soundFX.playOptionSelect();
                      setBrushSize(s);
                    }}
                    className={`w-7 h-7 rounded-lg border-2 border-ink flex items-center justify-center cursor-pointer ${
                      brushSize === s ? 'bg-mint' : 'bg-slate-50'
                    }`}
                  >
                    <span
                      className="rounded-full bg-ink block"
                      style={{ width: s * 0.9, height: s * 0.9 }}
                    />
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={!canUndo}
                  onClick={handleUndo}
                  title="Deshacer"
                  className="p-1.5 rounded-xl border-2 border-ink bg-sky-100 disabled:opacity-40 cursor-pointer"
                >
                  <Undo2 className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={handleClear}
                  title="Limpiar"
                  className="p-1.5 rounded-xl border-2 border-ink bg-rose-100 text-rose-800 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Ink Colors */}
            <div className="flex items-center justify-center gap-1.5 flex-wrap">
              {DRAW_INKS.map((c) => {
                const active = !eraser && inkColor === c;
                return (
                  <button
                    key={c}
                    type="button"
                    aria-label={`Tinta ${colorName(c)}`}
                    aria-pressed={active}
                    onClick={() => {
                      soundFX.playOptionSelect();
                      setInkColor(c);
                      setEraser(false);
                    }}
                    className={`w-6 h-6 rounded-full border-2 border-ink cursor-pointer ${
                      active ? 'scale-115 ring-2 ring-sun' : ''
                    }`}
                    style={{ backgroundColor: c }}
                  />
                );
              })}
            </div>
          </div>
        )}

        <button
          type="button"
          onClick={handleSave}
          className="flat:col-start-1 arcade-btn w-full py-3 short:py-2 rounded-2xl bg-mint text-ink font-display font-bold text-lg flex items-center justify-center gap-2 cursor-pointer"
        >
          <Check className="w-5 h-5" />
          Guardar Avatar
        </button>
      </div>
    </div>
  );
};
