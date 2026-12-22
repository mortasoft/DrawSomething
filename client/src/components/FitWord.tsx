import React from 'react';

interface FitWordProps {
  word: string;
}

/** Widest average letter (in em, tracking included) across the word bank. */
const EM_PER_LETTER = 0.82;

/** A word on a single line that shrinks when it is too long for its container. */
export const FitWord: React.FC<FitWordProps> = ({ word }) => {
  const letters = Math.max(1, Array.from(word).length);
  return (
    <div className="@container w-full">
      <div
        className="font-display font-bold tracking-wide leading-tight text-ink [overflow-wrap:anywhere]"
        style={{
          fontSize: `min(2.25rem, calc(100cqw / ${(letters * EM_PER_LETTER).toFixed(2)}))`,
        }}
      >
        {word}
      </div>
    </div>
  );
};
