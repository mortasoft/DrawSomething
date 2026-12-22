import React, { useEffect, useState } from 'react';
import {
  Loader2,
  Pencil,
  Search,
  Trophy,
  Users,
  X,
} from 'lucide-react';
import { PlayerAvatar } from '@drawsomething/shared';
import { soundFX } from '../utils/sound';
import { AvatarEditorModal } from './AvatarEditorModal';
import { PlayerAvatarBadge } from './PlayerAvatarBadge';

interface PublicMatchmakingScreenProps {
  startedAt: number;
  nickname: string;
  avatarColor: string;
  avatar?: PlayerAvatar;
  publicWins: number;
  onUpdateProfile: (update: {
    nickname?: string;
    avatarColor?: string;
    avatar?: PlayerAvatar;
  }) => void;
  onCancel: () => void;
}

const GHOSTS: Array<{
  icon: string;
  color: string;
  className: string;
}> = [
  { icon: '🎨', color: '#FF4D6D', className: 'left-[5%] top-[12%] animate-match-drift-a' },
  { icon: '🦊', color: '#FF9F1C', className: 'right-[7%] top-[18%] animate-match-drift-b' },
  { icon: '🐱', color: '#06D6A0', className: 'left-[11%] bottom-[16%] animate-match-drift-c' },
  { icon: '🐸', color: '#2EC4B6', className: 'right-[10%] bottom-[12%] animate-match-drift-a' },
  { icon: '🦄', color: '#8338EC', className: 'left-[24%] top-[5%] animate-match-drift-b hidden sm:flex' },
  { icon: '🤖', color: '#3A86FF', className: 'right-[23%] bottom-[6%] animate-match-drift-c hidden sm:flex' },
  { icon: '👽', color: '#06D6A0', className: 'left-[4%] top-[48%] animate-match-drift-b hidden md:flex' },
  { icon: '🐙', color: '#FF4D6D', className: 'right-[4%] top-[48%] animate-match-drift-a hidden md:flex' },
];

export const PublicMatchmakingScreen: React.FC<PublicMatchmakingScreenProps> = ({
  startedAt,
  nickname,
  avatarColor,
  avatar,
  publicWins,
  onUpdateProfile,
  onCancel,
}) => {
  const [elapsedSec, setElapsedSec] = useState(0);
  const [nicknameDraft, setNicknameDraft] = useState(nickname);
  const [showAvatarEditor, setShowAvatarEditor] = useState(false);

  useEffect(() => {
    setNicknameDraft(nickname);
  }, [nickname]);

  useEffect(() => {
    const update = () => {
      setElapsedSec(Math.max(0, Math.floor((Date.now() - startedAt) / 1000)));
    };
    update();
    const timer = setInterval(update, 250);
    return () => clearInterval(timer);
  }, [startedAt]);

  const mm = Math.floor(elapsedSec / 60);
  const ss = String(elapsedSec % 60).padStart(2, '0');

  const commitNickname = () => {
    const clean = nicknameDraft.trim();
    if (clean.length >= 2 && clean !== nickname) {
      onUpdateProfile({ nickname: clean });
    } else {
      setNicknameDraft(nickname);
    }
  };

  return (
    <div className="relative min-h-screen flex items-center justify-center p-4 py-8 overflow-hidden">
      {/* Decorative background: search radar + drifting players */}
      <div className="pointer-events-none absolute inset-0" aria-hidden="true">
        <div className="absolute -left-24 -top-24 w-72 h-72 rounded-full bg-sky-300/20 blur-3xl animate-match-pulse-slow" />
        <div className="absolute -right-20 bottom-0 w-80 h-80 rounded-full bg-emerald-300/20 blur-3xl animate-match-pulse-slow [animation-delay:1.2s]" />
        <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[420px] h-[420px] rounded-full border-2 border-white/15 animate-match-ring-soft" />
        <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[620px] h-[620px] rounded-full border-2 border-white/10 animate-match-ring-soft [animation-delay:1.6s]" />
        {GHOSTS.map((ghost) => (
          <div
            key={`${ghost.icon}-${ghost.className}`}
            className={`absolute w-10 h-10 sm:w-12 sm:h-12 rounded-2xl border-[3px] border-[#1E1B4B] shadow-[0_3px_0_#1E1B4B] flex items-center justify-center text-lg sm:text-xl ${ghost.className}`}
            style={{ backgroundColor: ghost.color }}
          >
            <span>{ghost.icon}</span>
          </div>
        ))}
      </div>

      <div className="arcade-card relative z-10 rounded-3xl p-6 sm:p-8 max-w-md w-full text-center space-y-5 bg-gradient-to-b from-sky-50 via-white to-emerald-50 animate-pop-in">
        <div className="relative w-32 h-32 mx-auto flex items-center justify-center">
          <span className="absolute inset-0 rounded-full border-[3px] border-[#3A86FF]/50 animate-match-ring" />
          <span className="absolute inset-0 rounded-full border-[3px] border-[#06D6A0]/45 animate-match-ring [animation-delay:0.8s]" />
          <span className="absolute inset-0 rounded-full border-[3px] border-[#FFBE0B]/50 animate-match-ring [animation-delay:1.6s]" />
          <div
            className="absolute inset-0 rounded-full animate-match-sweep"
            style={{
              background:
                'conic-gradient(from 0deg, rgba(58,134,255,0) 0deg, rgba(58,134,255,0.34) 65deg, rgba(58,134,255,0) 130deg)',
            }}
          />
          <div className="relative z-10 w-20 h-20 rounded-3xl bg-[#3A86FF] border-[3px] border-[#1E1B4B] shadow-[0_4px_0_#1E1B4B] flex items-center justify-center animate-float-slow">
            <Users className="w-10 h-10 text-white" />
            <span className="absolute -bottom-2 -right-2 w-8 h-8 rounded-full bg-[#FFBE0B] border-2 border-[#1E1B4B] flex items-center justify-center">
              <Search className="w-4 h-4 text-[#1E1B4B] animate-match-wiggle" />
            </span>
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#3A86FF] text-white border-2 border-[#1E1B4B] text-[11px] font-extrabold uppercase tracking-wider">
            Partida pública 1v1
          </div>
          <h1 className="font-display text-3xl font-bold text-[#1E1B4B]">
            Buscando rival...
          </h1>
          <p className="text-sm font-bold text-slate-600">
            Te emparejaremos al azar con otro jugador que también esté
            buscando partida.
          </p>
        </div>

        <div className="rounded-2xl border-2 border-[#1E1B4B] bg-white p-4 space-y-2">
          <div className="flex items-center justify-center gap-2 font-display font-bold text-[#1E1B4B]">
            <Loader2 className="w-5 h-5 animate-spin text-[#3A86FF]" />
            Emparejando jugadores
          </div>
          <div className="font-display text-2xl font-bold tabular-nums text-[#1E1B4B]">
            {mm}:{ss}
          </div>
          <div className="h-2 w-full rounded-full bg-indigo-100 border border-[#1E1B4B]/20 overflow-hidden">
            <div className="h-full w-1/3 rounded-full bg-[#3A86FF] animate-match-bar" />
          </div>
          <div className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
            Clásico · 6 rondas · 90s · Español
          </div>
        </div>

        {/* Edit nickname / avatar while waiting */}
        <div className="rounded-2xl border-2 border-[#1E1B4B] bg-white p-3 flex items-center gap-3 text-left">
          <button
            type="button"
            onClick={() => {
              soundFX.playButtonClick();
              setShowAvatarEditor(true);
            }}
            title="Editar avatar"
            aria-label="Editar avatar"
            className="relative shrink-0 cursor-pointer"
          >
            <PlayerAvatarBadge
              nickname={nicknameDraft.trim() || nickname}
              avatarColor={avatarColor}
              avatar={avatar}
              size="md"
            />
            <span className="absolute -bottom-1 -right-1 w-5 h-5 rounded-full bg-[#FFBE0B] border-2 border-[#1E1B4B] flex items-center justify-center">
              <Pencil className="w-2.5 h-2.5 text-[#1E1B4B]" />
            </span>
          </button>
          <input
            type="text"
            maxLength={18}
            value={nicknameDraft}
            onChange={(event) => setNicknameDraft(event.target.value)}
            onBlur={commitNickname}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                event.currentTarget.blur();
              }
            }}
            aria-label="Tu apodo"
            className="min-w-0 flex-1 px-3 py-2 rounded-xl border-2 border-[#1E1B4B] bg-indigo-50/70 font-bold text-sm focus:outline-none focus:bg-white focus:ring-3 focus:ring-[#FFBE0B]/60"
          />
        </div>

        {publicWins > 0 && (
          <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-amber-100 border-2 border-[#1E1B4B] text-xs font-extrabold text-[#1E1B4B]">
            <Trophy className="w-3.5 h-3.5 text-amber-600" />
            Victorias públicas de la sesión: {publicWins}
          </div>
        )}

        <button
          type="button"
          onClick={() => {
            soundFX.playBack();
            onCancel();
          }}
          className="arcade-btn w-full min-h-[48px] px-4 py-3 rounded-2xl bg-rose-100 text-rose-800 font-display font-bold text-sm flex items-center justify-center gap-2 cursor-pointer"
        >
          <X className="w-4 h-4" />
          Cancelar búsqueda
        </button>
      </div>

      {showAvatarEditor && (
        <AvatarEditorModal
          nickname={nickname}
          initialColor={avatarColor}
          initialAvatar={avatar?.mode === 'google' ? undefined : avatar}
          onSave={(result) => {
            onUpdateProfile({
              avatarColor: result.avatarColor,
              avatar: result.avatar,
            });
          }}
          onClose={() => setShowAvatarEditor(false)}
        />
      )}
    </div>
  );
};
