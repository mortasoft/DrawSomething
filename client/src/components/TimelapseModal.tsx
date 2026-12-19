import React, { useEffect } from 'react';
import { Film, X } from 'lucide-react';
import { RoundRecord } from '@drawsomething/shared';
import { soundFX } from '../utils/sound';
import { TimelapsePlayer } from './TimelapsePlayer';

interface TimelapseModalProps {
  record: RoundRecord;
  drawerName: string;
  onClose: () => void;
}

export const TimelapseModal: React.FC<TimelapseModalProps> = ({
  record,
  drawerName,
  onClose,
}) => {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Timelapse de ${record.word}`}
      className="fixed inset-0 z-50 bg-[#1E1B4B]/80 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="arcade-card rounded-3xl p-5 sm:p-6 max-w-2xl w-full space-y-4 animate-pop-in bg-white relative"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          aria-label="Cerrar timelapse"
          onClick={() => {
            soundFX.playBack();
            onClose();
          }}
          className="absolute top-4 right-4 min-w-[44px] min-h-[44px] p-2 rounded-xl bg-slate-100 hover:bg-slate-200 border-2 border-[#1E1B4B] text-slate-700 flex items-center justify-center cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="flex flex-wrap items-center gap-2 pr-10">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#FFBE0B] border-2 border-[#1E1B4B] font-display font-bold text-xs uppercase">
            <Film className="w-3.5 h-3.5" />
            Timelapse · Ronda {record.roundNumber}
          </span>
          <span className="font-display font-bold text-xl text-[#1E1B4B]">
            {record.word}
          </span>
          <span className="text-xs font-extrabold text-slate-500">
            ({record.category}) · Dibujó: {drawerName}
          </span>
        </div>

        <TimelapsePlayer
          operations={record.operations}
          autoPlay
          loop={false}
          downloadFilename={`dibujaya-ronda-${record.roundNumber}-${record.normalizedWord.toLowerCase()}.png`}
        />
      </div>
    </div>
  );
};
