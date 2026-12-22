import React, { useEffect, useRef, useState } from 'react';
import { ReactionBroadcast } from '@drawsomething/shared';
import { socket } from '../socket';
import { soundFX } from '../utils/sound';
import { readableTextColor } from '../utils/color';

interface FloatingReaction extends ReactionBroadcast {
  leftPct: number;
  driftPx: number;
  durationMs: number;
}

export const FloatingReactions: React.FC = () => {
  const [reactions, setReactions] = useState<FloatingReaction[]>([]);
  const timersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(
    new Map()
  );

  useEffect(() => {
    const handleReaction = (payload: ReactionBroadcast) => {
      if (!payload?.id || !payload.emoji) return;

      const durationMs = 2200 + Math.random() * 500;
      const item: FloatingReaction = {
        ...payload,
        leftPct: 8 + Math.random() * 70,
        driftPx: (Math.random() - 0.5) * 110,
        durationMs,
      };

      setReactions((prev) => [...prev.slice(-11), item]);
      soundFX.playReaction();

      const timer = setTimeout(() => {
        setReactions((prev) => prev.filter((r) => r.id !== item.id));
        timersRef.current.delete(item.id);
      }, durationMs + 120);
      timersRef.current.set(item.id, timer);
    };

    socket.on('reaction:received', handleReaction);
    const timers = timersRef.current;
    return () => {
      socket.off('reaction:received', handleReaction);
      for (const timer of timers.values()) clearTimeout(timer);
      timers.clear();
    };
  }, []);

  if (reactions.length === 0) return null;

  return (
    <div
      className="absolute inset-0 overflow-hidden pointer-events-none z-20"
      aria-hidden="true"
    >
      {reactions.map((item) => (
        <div
          key={item.id}
          className="reaction-float absolute bottom-3 flex flex-col items-center gap-0.5"
          style={
            {
              left: `${item.leftPct}%`,
              animationDuration: `${item.durationMs}ms`,
              '--reaction-drift': `${item.driftPx}px`,
            } as React.CSSProperties
          }
        >
          <span className="text-4xl sm:text-5xl leading-none drop-shadow-[0_3px_0_rgba(30,27,75,0.35)] select-none">
            {item.emoji}
          </span>
          <span
            className="px-1.5 py-0.5 rounded-full text-xs font-extrabold border-2 border-ink whitespace-nowrap max-w-[84px] overflow-hidden text-ellipsis"
            style={{
              backgroundColor: item.avatarColor,
              color: readableTextColor(item.avatarColor),
            }}
          >
            {item.nickname}
          </span>
        </div>
      ))}
    </div>
  );
};
