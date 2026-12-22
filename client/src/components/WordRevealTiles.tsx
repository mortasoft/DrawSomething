import React from 'react';

interface WordRevealTilesProps {
  word: string;
}

/**
 * Displays the revealed word as Scrabble-style tiles on a single row.
 * Tiles shrink and their font size scales with the container width so long
 * words (up to 12 letters) never wrap or get clipped on small screens.
 */
export const WordRevealTiles: React.FC<WordRevealTilesProps> = ({ word }) => {
  const letters = Array.from(word);
  const count = Math.max(1, letters.length);
  // Font size is derived from the actual container width (cqw) so it works
  // regardless of whether the reveal is shown in a modal or full page.
  const fontSize = `min(1.5rem, calc((100cqw - ${
    (count - 1) * 4
  }px) / ${count} * 0.58))`;

  return (
    <div
      className="w-full"
      style={{ containerType: 'inline-size' } as React.CSSProperties}
    >
      <div
        role="group"
        aria-label={`Palabra revelada: ${word}`}
        className="flex flex-nowrap items-center justify-center gap-1 sm:gap-1.5 w-full"
      >
        {letters.map((ch, idx) => (
          <span
            key={idx}
            aria-hidden="true"
            className="scrabble-tile tile-reveal text-base sm:text-lg flex-1 min-w-0 max-w-[44px] aspect-[4/5] rounded-lg flex items-center justify-center font-bold leading-none select-none"
            style={{ fontSize, animationDelay: `${150 + idx * 60}ms` }}
          >
            {ch}
          </span>
        ))}
      </div>
    </div>
  );
};
