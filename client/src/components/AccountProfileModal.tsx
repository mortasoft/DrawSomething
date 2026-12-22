import React, { useEffect } from 'react';
import {
  Crosshair,
  Flame,
  LogOut,
  Palette,
  Target,
  Trophy,
  Users,
  X,
} from 'lucide-react';
import { PlayerAvatar } from '@drawsomething/shared';
import { AuthUser } from '../api/authApi';
import { soundFX } from '../utils/sound';
import { PlayerAvatarBadge } from './PlayerAvatarBadge';

interface AccountProfileModalProps {
  user: AuthUser;
  avatarColor: string;
  avatar: PlayerAvatar;
  useGooglePhoto: boolean;
  hasGooglePicture: boolean;
  onToggleGooglePhoto: (useGooglePhoto: boolean) => void;
  onLogout: () => void;
  onClose: () => void;
}

export const AccountProfileModal: React.FC<AccountProfileModalProps> = ({
  user,
  avatarColor,
  avatar,
  useGooglePhoto,
  hasGooglePicture,
  onToggleGooglePhoto,
  onLogout,
  onClose,
}) => {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        soundFX.playBack();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const stats = user.stats;
  const statCards = [
    {
      label: 'Partidas',
      value: stats.matchesPlayed,
      icon: <Users className="w-4 h-4 text-[#3A86FF]" />,
    },
    {
      label: 'Victorias',
      value: stats.wins,
      icon: <Trophy className="w-4 h-4 text-amber-600" />,
    },
    {
      label: 'Empates',
      value: stats.draws,
      icon: <Crosshair className="w-4 h-4 text-slate-500" />,
    },
    {
      label: 'Derrotas',
      value: stats.losses,
      icon: <X className="w-4 h-4 text-rose-600" />,
    },
    {
      label: 'Puntos totales',
      value: stats.totalPoints,
      icon: <Flame className="w-4 h-4 text-orange-500" />,
    },
    {
      label: 'Aciertos',
      value: stats.correctGuesses,
      icon: <Target className="w-4 h-4 text-emerald-600" />,
    },
    {
      label: 'Veces dibujando',
      value: stats.timesDrawing,
      icon: <Palette className="w-4 h-4 text-fuchsia-600" />,
    },
    {
      label: 'Racha actual',
      value: stats.currentStreak,
      icon: <Flame className="w-4 h-4 text-rose-500" />,
    },
    {
      label: 'Mejor racha',
      value: stats.maxStreak,
      icon: <Trophy className="w-4 h-4 text-[#FFBE0B]" />,
    },
  ];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="account-profile-title"
      className="fixed inset-0 z-[85] bg-[#1E1B4B]/80 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="arcade-card rounded-3xl p-5 sm:p-6 max-w-lg w-full space-y-4 animate-pop-in bg-white my-auto max-h-[92dvh] overflow-y-auto"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-3 min-w-0">
            <PlayerAvatarBadge
              nickname={user.name}
              avatarColor={avatarColor}
              avatar={avatar}
              size="xl"
            />
            <div className="min-w-0">
              <h2
                id="account-profile-title"
                className="font-display text-2xl font-bold text-[#1E1B4B] truncate"
              >
                {user.name}
              </h2>
              <p className="text-xs font-bold text-slate-500 truncate">
                {user.email}
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Cerrar"
            onClick={onClose}
            className="min-w-[44px] min-h-[44px] rounded-xl bg-slate-100 hover:bg-slate-200 border-2 border-[#1E1B4B] text-slate-700 flex items-center justify-center cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {hasGooglePicture && (
          <div className="flex flex-wrap items-center gap-2 rounded-2xl border-2 border-[#1E1B4B] bg-indigo-50 p-3">
            <span className="text-xs font-extrabold uppercase tracking-wider text-indigo-950 mr-auto">
              Avatar
            </span>
            <button
              type="button"
              onClick={() => onToggleGooglePhoto(true)}
              className={`arcade-btn px-3 py-1.5 rounded-xl text-xs font-extrabold cursor-pointer ${
                useGooglePhoto
                  ? 'bg-[#06D6A0] text-[#1E1B4B]'
                  : 'bg-white text-slate-700'
              }`}
            >
              Foto de Google
            </button>
            <button
              type="button"
              onClick={() => onToggleGooglePhoto(false)}
              className={`arcade-btn px-3 py-1.5 rounded-xl text-xs font-extrabold cursor-pointer ${
                !useGooglePhoto
                  ? 'bg-[#06D6A0] text-[#1E1B4B]'
                  : 'bg-white text-slate-700'
              }`}
            >
              Mi avatar
            </button>
          </div>
        )}

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
          {statCards.map((card) => (
            <div
              key={card.label}
              className="rounded-2xl border-2 border-[#1E1B4B] bg-indigo-50/60 p-3 space-y-1"
            >
              <div className="flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-wider text-slate-600">
                {card.icon}
                <span className="truncate">{card.label}</span>
              </div>
              <div className="font-display text-2xl font-bold text-[#1E1B4B]">
                {card.value}
              </div>
            </div>
          ))}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2.5 pt-1">
          <button
            type="button"
            onClick={() => {
              soundFX.playBack();
              onLogout();
            }}
            className="arcade-btn min-h-[44px] px-4 py-2.5 rounded-2xl bg-rose-100 text-rose-800 font-display font-bold text-sm flex items-center gap-2 cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            Cerrar sesión
          </button>
          <button
            type="button"
            onClick={onClose}
            className="arcade-btn min-h-[44px] px-5 py-2.5 rounded-2xl bg-[#FFBE0B] text-[#1E1B4B] font-display font-bold text-sm cursor-pointer"
          >
            Volver
          </button>
        </div>
      </div>
    </div>
  );
};
