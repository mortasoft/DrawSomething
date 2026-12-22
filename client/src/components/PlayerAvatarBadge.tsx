import React from 'react';
import { PlayerAvatar } from '@drawsomething/shared';
import { readableTextColor } from '../utils/color';

export type AvatarBadgeSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl';

interface PlayerAvatarBadgeProps {
  nickname: string;
  avatarColor: string;
  avatar?: PlayerAvatar | null;
  size?: AvatarBadgeSize;
  className?: string;
}

const SIZE_CLASSES: Record<AvatarBadgeSize, string> = {
  xs: 'w-5 h-5 rounded-md border-2 text-[10px]',
  sm: 'w-6 h-6 sm:w-7 sm:h-7 rounded-lg border-2 text-xs',
  md: 'w-10 h-10 rounded-xl border-2 text-base',
  lg: 'w-12 h-12 rounded-2xl border-[3px] shadow-hard-3 text-xl',
  xl: 'w-14 h-14 rounded-2xl border-[3px] shadow-hard-3 text-2xl',
};

const ICON_SCALE: Record<AvatarBadgeSize, string> = {
  xs: 'text-[11px]',
  sm: 'text-sm',
  md: 'text-xl',
  lg: 'text-2xl',
  xl: 'text-3xl',
};

export const PlayerAvatarBadge: React.FC<PlayerAvatarBadgeProps> = ({
  nickname,
  avatarColor,
  avatar,
  size = 'md',
  className = '',
}) => {
  const initial = (nickname.trim()[0] || '?').toUpperCase();
  const isDrawing =
    avatar?.mode === 'drawing' && Boolean(avatar.imageData);
  const isGooglePhoto =
    avatar?.mode === 'google' && Boolean(avatar.photoUrl);
  const isIcon = avatar?.mode === 'icon' && Boolean(avatar.icon);

  return (
    <div
      className={`${SIZE_CLASSES[size]} border-ink flex items-center justify-center font-display font-bold shrink-0 overflow-hidden select-none ${className}`}
      style={{
        backgroundColor: isDrawing || isGooglePhoto ? '#FFFFFF' : avatarColor,
        color: readableTextColor(avatarColor),
      }}
    >
      {isDrawing ? (
        <img
          src={avatar!.imageData!}
          alt={nickname}
          className="w-full h-full object-cover block"
          draggable={false}
        />
      ) : isGooglePhoto ? (
        <img
          src={avatar!.photoUrl!}
          alt={nickname}
          className="w-full h-full object-cover block"
          draggable={false}
          referrerPolicy="no-referrer"
        />
      ) : isIcon ? (
        <span className={`${ICON_SCALE[size]} leading-none`}>{avatar!.icon}</span>
      ) : (
        <span>{initial}</span>
      )}
    </div>
  );
};
