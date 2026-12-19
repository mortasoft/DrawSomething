import React, { useMemo } from 'react';

const CONFETTI_COLORS = [
  '#FFBE0B',
  '#FF4D6D',
  '#3A86FF',
  '#06D6A0',
  '#8338EC',
  '#FF9F1C',
];

interface CelebrationConfettiProps {
  count?: number;
}

export const CelebrationConfetti: React.FC<CelebrationConfettiProps> = ({
  count = 40,
}) => {
  const pieces = useMemo(
    () =>
      Array.from({ length: count }, (_, index) => ({
        id: index,
        left: Math.random() * 100,
        delay: Math.random() * 0.5,
        duration: 2.2 + Math.random() * 1.5,
        color: CONFETTI_COLORS[index % CONFETTI_COLORS.length],
        width: 8 + Math.round(Math.random() * 6),
        height: 10 + Math.round(Math.random() * 8),
        drift: Math.round((Math.random() - 0.5) * 180),
        rotation: 360 + Math.round(Math.random() * 720),
        rounded: index % 3 === 0,
      })),
    [count]
  );

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-[60] overflow-hidden"
    >
      {pieces.map((piece) => (
        <span
          key={piece.id}
          className="confetti-piece"
          style={
            {
              left: `${piece.left}%`,
              width: piece.width,
              height: piece.height,
              backgroundColor: piece.color,
              borderRadius: piece.rounded ? '9999px' : '2px',
              '--confetti-x': `${piece.drift}px`,
              '--confetti-dur': `${piece.duration}s`,
              '--confetti-delay': `${piece.delay}s`,
              '--confetti-r': `${piece.rotation}deg`,
            } as React.CSSProperties
          }
        />
      ))}
    </div>
  );
};
