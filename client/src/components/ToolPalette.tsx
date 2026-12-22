import React, { useEffect } from 'react';
import {
  Brush,
  Eraser,
  Feather,
  Hand,
  Highlighter,
  PaintBucket,
  PenTool,
  Pencil,
  Redo2,
  SprayCan,
  Trash2,
  Undo2,
} from 'lucide-react';
import { PRESET_PALETTE, ToolType } from '@drawsomething/shared';
import { soundFX } from '../utils/sound';

interface ToolPaletteProps {
  tool: ToolType;
  color: string;
  size: number;
  canUndo: boolean;
  canRedo: boolean;
  stylusOnly: boolean;
  stylusDetected: boolean;
  disableEraser?: boolean;
  disableFill?: boolean;
  disableUndo?: boolean;
  disableRedo?: boolean;
  disableClear?: boolean;
  lockedColor?: string | null;
  allowedColors?: string[] | null;
  lockedSize?: number | null;
  onSelectTool: (tool: ToolType) => void;
  onSelectColor: (color: string) => void;
  onSelectSize: (size: number) => void;
  onToggleStylusOnly: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onClear: () => void;
}

const TOOLS: {
  id: ToolType;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: 'pencil', label: 'Lápiz', icon: Pencil },
  { id: 'pen', label: 'Pluma', icon: PenTool },
  { id: 'marker', label: 'Plumón', icon: Highlighter },
  { id: 'spray', label: 'Spray', icon: SprayCan },
  { id: 'calligraphy', label: 'Caligráfico', icon: Feather },
  { id: 'eraser', label: 'Borrador', icon: Eraser },
  { id: 'fill', label: 'Relleno', icon: PaintBucket },
];

const QUICK_SIZES = [4, 10, 18, 28];

export const ToolPalette: React.FC<ToolPaletteProps> = ({
  tool,
  color,
  size,
  canUndo,
  canRedo,
  stylusOnly,
  stylusDetected,
  disableEraser = false,
  disableFill = false,
  disableUndo = false,
  disableRedo = false,
  disableClear = false,
  lockedColor = null,
  allowedColors = null,
  lockedSize = null,
  onSelectTool,
  onSelectColor,
  onSelectSize,
  onToggleStylusOnly,
  onUndo,
  onRedo,
  onClear,
}) => {
  const effectiveCanUndo = canUndo && !disableUndo;
  const effectiveCanRedo = canRedo && !disableRedo;

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      const key = e.key.toLowerCase();
      if (key === 'z' && !e.shiftKey) {
        e.preventDefault();
        if (effectiveCanUndo) onUndo();
      } else if (key === 'y' || (key === 'z' && e.shiftKey)) {
        e.preventDefault();
        if (effectiveCanRedo) onRedo();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [effectiveCanUndo, effectiveCanRedo, onUndo, onRedo]);

  return (
    <div className="arcade-card-sm rounded-2xl sm:rounded-3xl p-2.5 short:p-2 sm:p-4 space-y-2.5 short:space-y-0 sm:space-y-3 short:flex short:flex-wrap short:items-center short:justify-between short:gap-x-2 short:gap-y-1.5">
      {/* Row 1: 7 Tools + History Actions */}
      <div className="flex short:contents flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between lg:flex-col lg:flex-nowrap lg:items-stretch gap-2">
        <div className="grid grid-cols-7 short:w-full sm:flex sm:flex-wrap lg:grid lg:grid-cols-4 items-center gap-1 sm:gap-1.5">
          {TOOLS.map((t) => {
            const Icon = t.icon;
            const active = tool === t.id;
            const isDisabled =
              (t.id === 'eraser' && disableEraser) ||
              (t.id === 'fill' && disableFill);
            return (
              <button
                key={t.id}
                type="button"
                disabled={isDisabled}
                onClick={() => {
                  if (isDisabled) return;
                  soundFX.playOptionSelect();
                  onSelectTool(t.id);
                }}
                title={isDisabled ? `${t.label} (desactivado en este modo)` : t.label}
                aria-label={t.label}
                aria-pressed={active}
                className={`arcade-btn min-h-[44px] short:min-h-10 min-w-[40px] px-1.5 sm:px-2.5 py-2 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 shrink-0 ${
                  isDisabled
                    ? 'bg-slate-100 text-slate-400 opacity-50 cursor-not-allowed'
                    : active
                      ? 'bg-sun text-ink cursor-pointer'
                      : 'bg-slate-50 text-slate-700 cursor-pointer'
                }`}
              >
                <Icon className="w-4 h-4 lg:w-5 lg:h-5" />
                <span className="hidden sm:inline lg:hidden">{t.label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center justify-between sm:justify-end lg:justify-between gap-1.5 short:order-3">
          <button
            type="button"
            onClick={() => {
              soundFX.playToggle(!stylusOnly);
              onToggleStylusOnly();
            }}
            title="Solo lápiz (rechazo de palma para tablet)"
            aria-pressed={stylusOnly}
            className={`arcade-btn min-h-[44px] short:min-h-9 short:px-2 short:py-1 px-2.5 py-2 rounded-xl font-extrabold text-xs flex items-center gap-1 shrink-0 cursor-pointer ${
              stylusOnly || stylusDetected ? '' : 'short:hidden'
            } ${
              stylusOnly
                ? 'bg-mint text-ink'
                : stylusDetected
                  ? 'bg-amber-100 text-ink'
                  : 'bg-slate-50 text-slate-700'
            }`}
          >
            <Hand className="w-4 h-4" />
            <span className="short:sr-only">{stylusOnly ? 'Solo lápiz' : 'Táctil + Lápiz'}</span>
          </button>

          <div className="flex items-center gap-1.5 short:gap-1">
            <button
              type="button"
              disabled={!effectiveCanUndo}
              onClick={() => {
                soundFX.playUndo();
                onUndo();
              }}
              title="Deshacer (Ctrl+Z)"
              aria-label="Deshacer"
              className="arcade-btn min-h-[44px] min-w-[44px] short:min-h-9 short:min-w-9 short:px-1.5 short:py-1 px-2.5 py-2 rounded-xl bg-sky-100 text-ink font-extrabold text-xs flex items-center justify-center gap-1 cursor-pointer"
            >
              <Undo2 className="w-4 h-4" />
              <span className="hidden md:inline lg:hidden">Deshacer</span>
            </button>
            <button
              type="button"
              disabled={!effectiveCanRedo}
              onClick={() => {
                soundFX.playRedo();
                onRedo();
              }}
              title="Rehacer (Ctrl+Y)"
              aria-label="Rehacer"
              className="arcade-btn min-h-[44px] min-w-[44px] short:min-h-9 short:min-w-9 short:px-1.5 short:py-1 px-2.5 py-2 rounded-xl bg-sky-100 text-ink font-extrabold text-xs flex items-center justify-center gap-1 cursor-pointer"
            >
              <Redo2 className="w-4 h-4" />
              <span className="hidden md:inline lg:hidden">Rehacer</span>
            </button>
            <button
              type="button"
              disabled={disableClear}
              onClick={() => {
                if (disableClear) return;
                soundFX.playClear();
                onClear();
              }}
              title="Limpiar lienzo"
              aria-label="Limpiar lienzo"
              className="arcade-btn ml-2 min-h-[44px] min-w-[44px] short:min-h-9 short:min-w-9 short:px-1.5 short:py-1 px-2.5 py-2 rounded-xl bg-rose-100 text-rose-800 font-extrabold text-xs flex items-center justify-center gap-1 cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
              <span className="hidden md:inline lg:hidden">Limpiar</span>
            </button>
          </div>
        </div>
      </div>

      {/* Row 2: Colors (2 full rows of 8 on mobile so nothing is cut off) & Stroke Size */}
      <div className="flex short:contents flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between lg:flex-col lg:flex-nowrap lg:items-stretch gap-2.5 pt-2 border-t-2 border-slate-100">
        {/* Preset Colors (or locked/allowed colors in Collaborative/Chaos) */}
        {lockedColor ? (
          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-indigo-50 border-2 border-ink">
            <span
              className="w-6 h-6 rounded-full border-2 border-ink shrink-0"
              style={{ backgroundColor: lockedColor }}
            />
            <span className="text-xs font-extrabold text-indigo-950">
              Tu color asignado en modo Colaborativo
            </span>
          </div>
        ) : allowedColors && allowedColors.length > 0 ? (
          <div className="flex items-center gap-2 py-0.5">
            <span className="text-xs font-extrabold text-indigo-950">
              🎨 Solo 2 colores:
            </span>
            {allowedColors.map((c) => {
              const active = color.toUpperCase() === c.toUpperCase() && tool !== 'eraser';
              return (
                <button
                  key={c}
                  type="button"
                  aria-label={`Color ${c}`}
                  aria-pressed={active}
                  onClick={() => {
                    soundFX.playOptionSelect();
                    onSelectColor(c);
                    if (tool === 'eraser') onSelectTool('pen');
                  }}
                  className={`w-10 h-10 rounded-full border-[3px] border-ink transition-transform shrink-0 cursor-pointer ${
                    active ? 'scale-110 ring-3 ring-sun' : 'hover:scale-105'
                  }`}
                  style={{ backgroundColor: c }}
                />
              );
            })}
          </div>
        ) : (
        <div className="grid grid-cols-8 short:w-full short:py-0 sm:flex sm:flex-wrap lg:grid lg:grid-cols-7 items-center justify-items-center gap-1 sm:gap-1.5 py-0.5">
          {PRESET_PALETTE.map((c) => {
            const active = color.toUpperCase() === c.toUpperCase() && tool !== 'eraser';
            return (
              <button
                key={c}
                type="button"
                aria-label={`Color ${c}`}
                aria-pressed={active}
                onClick={() => {
                  soundFX.playOptionSelect();
                  onSelectColor(c);
                  if (tool === 'eraser') onSelectTool('pen');
                }}
                className={`w-9 h-9 short:w-8 short:h-8 rounded-full border-[2.5px] border-ink transition-transform shrink-0 cursor-pointer ${
                  active ? 'scale-110 ring-3 ring-sun' : 'hover:scale-105'
                }`}
                style={{ backgroundColor: c }}
              />
            );
          })}

          <label
            title="Color personalizado"
            className="hidden sm:inline-flex ml-1 lg:ml-0 lg:col-span-2 items-center gap-1.5 px-2.5 py-1 rounded-xl border-[2.5px] border-ink bg-slate-50 shrink-0 cursor-pointer text-xs font-extrabold"
          >
            <Brush className="w-3.5 h-3.5 short:hidden" />
            <input
              type="color"
              value={color}
              onChange={(e) => {
                onSelectColor(e.target.value);
                if (tool === 'eraser') onSelectTool('pen');
              }}
              className="w-5 h-5 border-0 bg-transparent p-0 cursor-pointer"
            />
          </label>
        </div>
        )}

        {/* Size Controls (+ mobile custom color picker) */}
        {lockedSize !== null ? (
          <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-50 border-2 border-ink text-xs font-extrabold text-ink">
            🖌️ Grosor fijo: {lockedSize}px
          </div>
        ) : (
        <div className="flex items-center justify-between sm:justify-end gap-2">
          <div className="flex items-center gap-1.5 short:gap-1 shrink-0">
            {QUICK_SIZES.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => {
                  soundFX.playOptionSelect();
                  onSelectSize(s);
                }}
                aria-label={`Grosor ${s}px`}
                aria-pressed={size === s}
                className={`w-9 h-9 short:w-8 short:h-8 rounded-xl border-2 border-ink flex items-center justify-center cursor-pointer ${
                  size === s ? 'bg-sun' : 'bg-slate-50 hover:bg-slate-100'
                }`}
              >
                <span
                  className="rounded-full bg-ink block"
                  style={{
                    width: Math.max(4, Math.min(20, s * 0.7)),
                    height: Math.max(4, Math.min(20, s * 0.7)),
                  }}
                />
              </button>
            ))}
          </div>
          <input
            type="range"
            min={2}
            max={36}
            value={size}
            onChange={(e) => onSelectSize(Number(e.target.value))}
            className="short:hidden flex-1 min-w-[60px] sm:flex-none sm:w-24 lg:flex-1 lg:w-auto accent-coral cursor-pointer"
          />
          <span className="short:hidden font-display font-bold text-xs w-8 text-right shrink-0">
            {size}px
          </span>
          <label
            title="Color personalizado"
            className="sm:hidden inline-flex items-center gap-1 px-2 py-1 rounded-xl border-2 border-ink bg-slate-50 shrink-0 cursor-pointer"
          >
            <Brush className="w-3.5 h-3.5 short:hidden" />
            <input
              type="color"
              value={color}
              onChange={(e) => {
                onSelectColor(e.target.value);
                if (tool === 'eraser') onSelectTool('pen');
              }}
              className="w-5 h-5 border-0 bg-transparent p-0 cursor-pointer"
            />
          </label>
        </div>
        )}
      </div>
    </div>
  );
};
