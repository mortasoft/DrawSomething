import React from 'react';

export interface TurnSplashContent {
  title: string;
  detail: string;
}

interface TurnSplashProps extends TurnSplashContent {
  onDone: () => void;
}

/**
 * Short "your turn" notice when a drawing starts. Purely visual: the header has
 * the same information, and touches go through to the canvas.
 */
export const TurnSplash: React.FC<TurnSplashProps> = ({
  title,
  detail,
  onDone,
}) => (
  <div
    aria-hidden="true"
    className="fixed inset-0 z-40 flex items-center justify-center p-6 pointer-events-none"
  >
    <div
      className="turn-splash arcade-card rounded-3xl bg-sun px-6 py-4 sm:px-10 sm:py-6 text-center"
      onAnimationEnd={onDone}
    >
      <div className="font-display text-3xl sm:text-5xl font-bold text-ink">
        {title}
      </div>
      <div className="mt-1 text-base sm:text-xl font-extrabold text-ink">
        {detail}
      </div>
    </div>
  </div>
);
