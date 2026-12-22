import React from 'react';
import { Home, Search, UserX } from 'lucide-react';
import { soundFX } from '../utils/sound';

interface PublicMatchAbandonedScreenProps {
  nickname: string;
  onSearchAnother: () => void;
  onLeave: () => void;
}

export const PublicMatchAbandonedScreen: React.FC<
  PublicMatchAbandonedScreenProps
> = ({ nickname, onSearchAnother, onLeave }) => (
  <div className="min-h-screen flex items-center justify-center p-4 py-8">
    <div className="arcade-card rounded-3xl p-6 sm:p-8 max-w-md w-full text-center space-y-5 bg-gradient-to-b from-rose-50 via-white to-amber-50 animate-pop-in">
      <div className="w-20 h-20 mx-auto rounded-3xl bg-rose-100 border-[3px] border-[#1E1B4B] shadow-[0_4px_0_#1E1B4B] flex items-center justify-center">
        <UserX className="w-10 h-10 text-rose-700" />
      </div>
      <div className="space-y-2">
        <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-rose-100 text-rose-800 border-2 border-[#1E1B4B] text-[11px] font-extrabold uppercase tracking-wider">
          Partida pública 1v1
        </div>
        <h1 className="font-display text-3xl font-bold text-[#1E1B4B]">
          El jugador abandonó la partida
        </h1>
        <p className="text-sm font-bold text-slate-600">
          <strong className="text-[#1E1B4B]">{nickname}</strong> se desconectó o
          salió de la partida. Puedes buscar otro rival o volver al inicio.
        </p>
      </div>
      <div className="space-y-2.5">
        <button
          type="button"
          onClick={() => {
            soundFX.playConfirm();
            onSearchAnother();
          }}
          className="arcade-btn w-full min-h-[48px] px-4 py-3 rounded-2xl bg-[#3A86FF] text-white font-display font-bold text-base flex items-center justify-center gap-2 cursor-pointer"
        >
          <Search className="w-5 h-5" />
          Buscar otra partida pública
        </button>
        <button
          type="button"
          onClick={() => {
            soundFX.playBack();
            onLeave();
          }}
          className="arcade-btn w-full min-h-[48px] px-4 py-3 rounded-2xl bg-white text-[#1E1B4B] font-display font-bold text-base flex items-center justify-center gap-2 cursor-pointer"
        >
          <Home className="w-5 h-5" />
          Volver al inicio
        </button>
      </div>
    </div>
  </div>
);
