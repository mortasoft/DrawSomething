export interface AccountStats {
  matchesPlayed: number;
  wins: number;
  draws: number;
  losses: number;
  totalPoints: number;
  correctGuesses: number;
  timesDrawing: number;
  currentStreak: number;
  maxStreak: number;
}

export interface AuthUser {
  id: number;
  email: string;
  name: string;
  picture: string | null;
  isAdmin: boolean;
  stats: AccountStats;
}

export interface AuthSessionResponse {
  googleConfigured: boolean;
  user: AuthUser | null;
}

export async function fetchAuthSession(): Promise<AuthSessionResponse> {
  try {
    const response = await fetch('/api/auth/me', {
      credentials: 'same-origin',
      cache: 'no-store',
    });
    if (!response.ok) {
      return { googleConfigured: false, user: null };
    }
    const data = (await response.json()) as {
      ok?: boolean;
      googleConfigured?: boolean;
      user?: AuthUser | null;
    };
    const user = data.user
      ? {
          ...data.user,
          isAdmin: Boolean((data.user as { isAdmin?: boolean }).isAdmin),
        }
      : null;
    return {
      googleConfigured: Boolean(data.googleConfigured),
      user,
    };
  } catch {
    return { googleConfigured: false, user: null };
  }
}

export async function logoutAccount(): Promise<void> {
  try {
    await fetch('/api/auth/logout', {
      method: 'POST',
      credentials: 'same-origin',
    });
  } catch {
    // Ignore network errors during logout
  }
}
