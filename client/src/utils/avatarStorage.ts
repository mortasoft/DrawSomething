import { AVATAR_ICONS, AvatarIcon, PlayerAvatar } from '@drawsomething/shared';

const AVATAR_STORAGE_KEY = 'drawsomething_avatar';

export function loadSavedAvatar(): PlayerAvatar {
  try {
    const raw =
      sessionStorage.getItem(AVATAR_STORAGE_KEY) ||
      localStorage.getItem(AVATAR_STORAGE_KEY);
    if (!raw) return { mode: 'initial', icon: null, imageData: null };
    const parsed = JSON.parse(raw) as Partial<PlayerAvatar>;
    if (
      parsed.mode === 'icon' &&
      typeof parsed.icon === 'string' &&
      AVATAR_ICONS.includes(parsed.icon as AvatarIcon)
    ) {
      return { mode: 'icon', icon: parsed.icon as AvatarIcon, imageData: null };
    }
    if (
      parsed.mode === 'drawing' &&
      typeof parsed.imageData === 'string' &&
      parsed.imageData.startsWith('data:image/')
    ) {
      return { mode: 'drawing', icon: null, imageData: parsed.imageData };
    }
  } catch {
    // Ignore storage parse errors
  }
  return { mode: 'initial', icon: null, imageData: null };
}

export function saveAvatar(avatar: PlayerAvatar): void {
  try {
    const serialized = JSON.stringify(avatar);
    sessionStorage.setItem(AVATAR_STORAGE_KEY, serialized);
    localStorage.setItem(AVATAR_STORAGE_KEY, serialized);
  } catch {
    // Ignore storage quota errors
  }
}
