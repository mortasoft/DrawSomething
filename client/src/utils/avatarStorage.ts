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
    if (
      parsed.mode === 'google' &&
      typeof parsed.photoUrl === 'string' &&
      parsed.photoUrl.startsWith('https://')
    ) {
      return { mode: 'google', icon: null, imageData: null, photoUrl: parsed.photoUrl };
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

const USE_GOOGLE_PHOTO_KEY = 'drawsomething_use_google_photo';

export function loadUseGooglePhotoPreference(): boolean {
  try {
    return localStorage.getItem(USE_GOOGLE_PHOTO_KEY) !== '0';
  } catch {
    return true;
  }
}

export function saveUseGooglePhotoPreference(useGooglePhoto: boolean): void {
  try {
    localStorage.setItem(USE_GOOGLE_PHOTO_KEY, useGooglePhoto ? '1' : '0');
  } catch {
    // Ignore storage errors
  }
}

export function makeGoogleAvatar(photoUrl: string): PlayerAvatar {
  return {
    mode: 'google',
    icon: null,
    imageData: null,
    photoUrl,
  };
}
