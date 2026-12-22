import React from 'react';
import { Star } from 'lucide-react';
import { WordEntry } from '@drawsomething/shared';
import { FitWord } from './FitWord';

interface WordChoiceCardProps {
  entry: WordEntry;
  onPick: () => void;
}

/** One of the two words the drawer can pick. The whole card is the button. */
export const WordChoiceCard: React.FC<WordChoiceCardProps> = ({
  entry,
  onPick,
}) => {
  const isEasy = entry.difficulty === 'easy';
  return (
    <button
      type="button"
      onClick={onPick}
      className={`arcade-btn w-full rounded-2xl roomy:rounded-3xl px-3 py-2.5 short:py-1.5 roomy:p-5 text-left flex flex-col justify-between gap-1 short:gap-0 roomy:gap-4 cursor-pointer ${
        isEasy
          ? 'bg-gradient-to-b from-emerald-50 to-white'
          : 'bg-gradient-to-b from-amber-50 to-white'
      }`}
    >
      <div className="flex items-center justify-between w-full">
        <span
          className={`px-3 py-1 short:py-0.5 rounded-full border-2 border-ink font-display font-bold text-xs uppercase ${
            isEasy ? 'bg-mint text-ink' : 'bg-grape text-white'
          }`}
        >
          {isEasy ? 'Fácil' : 'Difícil'}
        </span>
        <span className="inline-flex items-center gap-1 font-display font-bold text-base text-amber-700">
          <Star className="w-4 h-4 fill-amber-400 text-ink" />+{entry.points}{' '}
          pts
        </span>
      </div>

      <div className="w-full roomy:py-2 text-center">
        <FitWord word={entry.word} />
        <div className="text-xs font-extrabold text-slate-600 roomy:mt-1 uppercase tracking-wider">
          {entry.category} · {entry.normalized.length} letras
        </div>
      </div>

      <div className="hidden roomy:block w-full py-2 rounded-xl bg-ink text-white font-display font-bold text-center text-sm">
        Dibujar esta palabra
      </div>
    </button>
  );
};
