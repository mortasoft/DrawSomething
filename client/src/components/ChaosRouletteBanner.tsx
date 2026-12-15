import React, { useEffect, useState } from 'react';
import {
  CHAOS_MODIFIERS,
  ChaosModifierId,
} from '@drawsomething/shared';
import { soundFX } from '../utils/sound';

interface ChaosRouletteBannerProps {
  roundKey: string;
  modifierId: ChaosModifierId;
  chaosColors?: string[];
  compact?: boolean;
}

export const ChaosRouletteBanner: React.FC<ChaosRouletteBannerProps> = ({
  roundKey,
  modifierId,
  chaosColors = [],
  compact = false,
}) => {
  const targetIdx = Math.max(
    0,
    CHAOS_MODIFIERS.findIndex((m) => m.id === modifierId)
  );

  const [displayIdx, setDisplayIdx] = useState(targetIdx);
  const [settled, setSettled] = useState(compact);

  useEffect(() => {
    if (compact) {
      setDisplayIdx(targetIdx);
      setSettled(true);
      return;
    }

    setSettled(false);
    let step = 0;
    const totalSteps = 10;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const tick = () => {
      step += 1;
      if (step >= totalSteps) {
        setDisplayIdx(targetIdx);
        setSettled(true);
        soundFX.playConfirm();
        return;
      }
      setDisplayIdx((prev) => (prev + 1) % CHAOS_MODIFIERS.length);
      soundFX.playOptionSelect();
      const delay = 55 + step * 12;
      timer = setTimeout(tick, delay);
    };

    timer = setTimeout(tick, 60);
    return () => {
      if (timer) clearTimeout(timer);
    };
  }, [roundKey, modifierId, targetIdx, compact]);

  const current = CHAOS_MODIFIERS[displayIdx] ?? CHAOS_MODIFIERS[0];

  if (compact) {
    return (
      <div className="w-full max-w-[880px] mx-auto px-3 py-1.5 rounded-2xl bg-gradient-to-r from-fuchsia-50 via-amber-50 to-sky-50 border-2 border-[#1E1B4B] flex flex-wrap items-center justify-between gap-2 text-xs font-extrabold shrink-0">
        <div className="flex items-center gap-2">
          <span className="px-2 py-0.5 rounded-full bg-[#8338EC] text-white border border-[#1E1B4B] font-display text-[11px] uppercase">
            🎲 Caos
          </span>
          <span className="text-base leading-none">{current.emoji}</span>
          <span className="font-display font-bold text-sm text-[#1E1B4B]">
            {current.label}:
          </span>
          <span className="text-slate-700">{current.shortRule}</span>
        </div>

        {modifierId === 'two_colors' && chaosColors.length > 0 && (
          <div className="flex items-center gap-1.5">
            {chaosColors.map((c) => (
              <span
                key={c}
                className="w-5 h-5 rounded-full border-2 border-[#1E1B4B]"
                style={{ backgroundColor: c }}
              />
            ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      className={`rounded-2xl border-[3px] border-[#1E1B4B] p-4 text-center space-y-2 transition-colors ${
        settled
          ? 'bg-gradient-to-r from-amber-100 via-fuchsia-50 to-sky-100 animate-pop-in'
          : 'bg-indigo-50'
      }`}
    >
      <div className="text-[11px] font-extrabold uppercase tracking-widest text-[#8338EC]">
        {settled ? '🎲 Modificador Caótico de la Ronda' : '🎲 Girando ruleta del Caos...'}
      </div>
      <div className="flex items-center justify-center gap-2.5">
        <span className="text-3xl leading-none">{current.emoji}</span>
        <span className="font-display font-bold text-xl sm:text-2xl text-[#1E1B4B]">
          {current.label}
        </span>
      </div>
      <p className="text-xs sm:text-sm font-bold text-slate-700">
        {settled ? current.shortRule : 'Preparando regla sorpresa...'}
      </p>
      {settled && modifierId === 'two_colors' && chaosColors.length > 0 && (
        <div className="flex items-center justify-center gap-2 pt-1">
          {chaosColors.map((c) => (
            <span
              key={c}
              className="w-7 h-7 rounded-full border-2 border-[#1E1B4B] shadow-[0_2px_0_#1E1B4B]"
              style={{ backgroundColor: c }}
            />
          ))}
        </div>
      )}
    </div>
  );
};
