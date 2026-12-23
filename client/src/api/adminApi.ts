import type {
  Language,
  LiveSettings,
  ManagedWord,
  WordBankStats,
  WordDifficulty,
  WordInput,
} from '@drawsomething/shared';

export class AdminUnauthorizedError extends Error {
  constructor(message = 'Inicia sesión con Google con la cuenta de administrador.') {
    super(message);
    this.name = 'AdminUnauthorizedError';
  }
}

async function parseJsonSafe(res: Response): Promise<Record<string, unknown>> {
  try {
    return (await res.json()) as Record<string, unknown>;
  } catch {
    return {};
  }
}

async function adminFetch<T>(
  path: string,
  init: RequestInit = {}
): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(`/api/admin${path}`, {
    ...init,
    headers,
    credentials: 'same-origin',
  });

  const data = await parseJsonSafe(res);

  if (res.status === 401 || res.status === 403) {
    throw new AdminUnauthorizedError(
      typeof data.error === 'string' ? data.error : undefined
    );
  }

  if (!res.ok || data.ok === false) {
    const message =
      typeof data.error === 'string'
        ? data.error
        : `Error de servidor (${res.status})`;
    throw new Error(message);
  }

  return data as T;
}

export interface AdminSessionResponse {
  ok: true;
  authenticated: true;
  user: {
    id: number;
    email: string;
    name: string;
    picture: string | null;
  } | null;
}

export async function adminCheckSession(): Promise<AdminSessionResponse> {
  return adminFetch('/session', { method: 'GET' });
}

export interface MatchmakingLogEntry {
  id: number;
  timestamp: number;
  nickname: string;
  matched: boolean;
}

export async function adminListMatchmakingLogs(
  limit = 200
): Promise<{ logs: MatchmakingLogEntry[] }> {
  const safeLimit = Math.max(1, Math.min(1000, Math.floor(limit)));
  return adminFetch(`/matchmaking-logs?limit=${safeLimit}`, { method: 'GET' });
}

export interface AdminDashboardData {
  stats: {
    matchmaking: {
      totalSearches: number;
      matchedSearches: number;
      unmatchedSearches: number;
      matchRate: number;
      averageWaitMs: number;
      waitingNow: number;
      publicMatchesStarted: number;
      publicMatchesFinished: number;
    };
    users: {
      total: number;
      blocked: number;
    };
    words: {
      total: number;
    };
  };
  health: {
    uptimeMs: number;
    connectedSockets: number;
    activeRooms: number;
    waitingInQueue: number;
    databaseSizeBytes: number;
    memoryUsageBytes: number;
    nodeVersion: string;
    googleConfigured: boolean;
    adminConfigured: boolean;
    publicMatchmakingEnabled: boolean;
  };
}

export async function adminGetDashboard(): Promise<AdminDashboardData> {
  return adminFetch('/dashboard', { method: 'GET' });
}

export interface AdminUserRow {
  id: number;
  email: string;
  name: string;
  pictureUrl: string | null;
  createdAt: number;
  updatedAt: number;
  blocked: boolean;
  stats: {
    matchesPlayed: number;
    wins: number;
    draws: number;
    losses: number;
    totalPoints: number;
    correctGuesses: number;
    timesDrawing: number;
    currentStreak: number;
    maxStreak: number;
  };
}

export async function adminListUsers(
  search = ''
): Promise<{ users: AdminUserRow[] }> {
  const params = new URLSearchParams();
  if (search.trim()) params.set('search', search.trim());
  const qs = params.toString();
  return adminFetch(`/users${qs ? `?${qs}` : ''}`, { method: 'GET' });
}

export async function adminSetUserBlocked(
  userId: number,
  blocked: boolean
): Promise<{ user: AdminUserRow }> {
  return adminFetch(`/users/${userId}/block`, {
    method: 'POST',
    body: JSON.stringify({ blocked }),
  });
}

export async function adminRevokeUserSessions(userId: number): Promise<void> {
  await adminFetch(`/users/${userId}/revoke-sessions`, { method: 'POST' });
}

export async function adminGetLiveSettings(): Promise<{
  settings: LiveSettings;
}> {
  return adminFetch('/settings', { method: 'GET' });
}

export async function adminUpdateLiveSettings(
  patch: Partial<LiveSettings>
): Promise<{ settings: LiveSettings }> {
  return adminFetch('/settings', {
    method: 'PUT',
    body: JSON.stringify(patch),
  });
}

export async function adminBulkDeleteWords(
  ids: string[]
): Promise<{ deleted: ManagedWord[]; stats: WordBankStats }> {
  return adminFetch('/words/bulk-delete', {
    method: 'POST',
    body: JSON.stringify({ ids }),
  });
}

export interface WordFiltersQuery {
  language?: Language | '';
  difficulty?: WordDifficulty | '';
  category?: string;
  search?: string;
}

export async function adminListWords(
  filters: WordFiltersQuery = {}
): Promise<{ words: ManagedWord[]; stats: WordBankStats }> {
  const params = new URLSearchParams();
  if (filters.language) params.set('language', filters.language);
  if (filters.difficulty) params.set('difficulty', filters.difficulty);
  if (filters.category) params.set('category', filters.category);
  if (filters.search?.trim()) params.set('search', filters.search.trim());
  const qs = params.toString();
  return adminFetch(`/words${qs ? `?${qs}` : ''}`, { method: 'GET' });
}

export async function adminCreateWord(
  input: WordInput
): Promise<{ word: ManagedWord; stats: WordBankStats }> {
  return adminFetch('/words', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function adminUpdateWord(
  id: string,
  input: Partial<WordInput>
): Promise<{ word: ManagedWord; stats: WordBankStats }> {
  return adminFetch(`/words/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: JSON.stringify(input),
  });
}

export async function adminDeleteWord(
  id: string
): Promise<{ deleted: ManagedWord; stats: WordBankStats }> {
  return adminFetch(`/words/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export interface BulkCreateResult {
  added: ManagedWord[];
  skipped: Array<{ word: string; reason: string }>;
  stats: WordBankStats;
}

export async function adminBulkCreateWords(
  words: WordInput[]
): Promise<BulkCreateResult> {
  return adminFetch('/words/bulk', {
    method: 'POST',
    body: JSON.stringify({ words }),
  });
}

export async function adminResetWords(): Promise<{
  words: ManagedWord[];
  stats: WordBankStats;
}> {
  return adminFetch('/words/reset', {
    method: 'POST',
  });
}
