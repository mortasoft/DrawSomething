import express from 'express';
import type {
  Language,
  LiveSettings,
  WordDifficulty,
  WordInput,
} from '@drawsomething/shared';
import { AdminAuth, AdminRequest } from './adminAuth.js';
import type { AuthStore } from './authStore.js';
import { WordStore } from './wordStore.js';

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

export interface AdminRouterDeps {
  authStore: AuthStore | null;
  getLiveSettings: () => LiveSettings;
  updateLiveSettings: (patch: unknown) => LiveSettings;
  getDashboard: () => AdminDashboardData;
}

function parseLanguage(raw: unknown): Language | undefined {
  return raw === 'es' || raw === 'en' ? raw : undefined;
}

function parseDifficulty(raw: unknown): WordDifficulty | undefined {
  return raw === 'easy' || raw === 'hard' ? raw : undefined;
}

/**
 * Creates the Express router mounted at `/api/admin` for word bank management.
 */
export function createAdminRouter(
  wordStore: WordStore,
  adminAuth: AdminAuth,
  deps: AdminRouterDeps
): express.Router {
  const router = express.Router();
  const { authStore } = deps;

  router.use(adminAuth.requireAdmin);

  router.get('/session', (req, res) => {
    const adminUser = (req as AdminRequest).adminUser;
    res.json({
      ok: true,
      authenticated: true,
      user: adminUser
        ? {
            id: adminUser.id,
            email: adminUser.email,
            name: adminUser.name,
            picture: adminUser.pictureUrl,
          }
        : null,
    });
  });

  router.get('/dashboard', (_req, res) => {
    res.json({ ok: true, ...deps.getDashboard() });
  });

  router.get('/users', (req, res) => {
    const search =
      typeof req.query.search === 'string' ? req.query.search : '';
    const rawLimit =
      typeof req.query.limit === 'string' ? Number(req.query.limit) : 200;
    const users = authStore ? authStore.listUsers(search, rawLimit) : [];
    res.json({ ok: true, users });
  });

  router.post('/users/:id/block', (req, res) => {
    if (!authStore) {
      res.status(503).json({ ok: false, error: 'Usuarios no disponibles.' });
      return;
    }
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ ok: false, error: 'Usuario inválido.' });
      return;
    }
    const adminUser = (req as AdminRequest).adminUser;
    if (adminUser?.id === id) {
      res.status(400).json({
        ok: false,
        error: 'No puedes bloquear tu propia cuenta de administrador.',
      });
      return;
    }
    const blocked = Boolean(req.body?.blocked);
    const user = authStore.setUserBlocked(id, blocked);
    if (!user) {
      res.status(404).json({ ok: false, error: 'Usuario no encontrado.' });
      return;
    }
    res.json({ ok: true, user });
  });

  router.post('/users/:id/revoke-sessions', (req, res) => {
    if (!authStore) {
      res.status(503).json({ ok: false, error: 'Usuarios no disponibles.' });
      return;
    }
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ ok: false, error: 'Usuario inválido.' });
      return;
    }
    const user = authStore.getUserById(id);
    if (!user) {
      res.status(404).json({ ok: false, error: 'Usuario no encontrado.' });
      return;
    }
    authStore.revokeSessions(id);
    res.json({ ok: true });
  });

  router.get('/settings', (_req, res) => {
    res.json({ ok: true, settings: deps.getLiveSettings() });
  });

  router.put('/settings', (req, res) => {
    const settings = deps.updateLiveSettings(req.body ?? {});
    res.json({ ok: true, settings });
  });

  router.get('/matchmaking-logs', (req, res) => {
    const rawLimit =
      typeof req.query.limit === 'string' ? Number(req.query.limit) : 200;
    const logs = authStore ? authStore.listMatchmakingLogs(rawLimit) : [];
    res.json({ ok: true, logs });
  });

  router.get('/words', (req, res) => {
    const language = parseLanguage(req.query.language);
    const difficulty = parseDifficulty(req.query.difficulty);
    const category =
      typeof req.query.category === 'string' ? req.query.category : undefined;
    const search =
      typeof req.query.search === 'string' ? req.query.search : undefined;

    const words = wordStore.list({ language, difficulty, category, search });
    const stats = wordStore.getStats();
    res.json({ ok: true, words, stats });
  });

  router.post('/words', (req, res) => {
    const result = wordStore.create((req.body ?? {}) as Partial<WordInput>);
    if (!result.ok) {
      res.status(result.status).json({ ok: false, error: result.error });
      return;
    }
    res.status(201).json({
      ok: true,
      word: result.word,
      stats: wordStore.getStats(),
    });
  });

  router.post('/words/bulk', (req, res) => {
    const rawWords = req.body?.words as Partial<WordInput>[];
    const result = wordStore.bulkCreate(rawWords);
    if (!result.ok) {
      res.status(result.status).json({ ok: false, error: result.error });
      return;
    }
    res.json({
      ok: true,
      added: result.added,
      skipped: result.skipped,
      stats: wordStore.getStats(),
    });
  });

  router.post('/words/bulk-delete', (req, res) => {
    const ids = Array.isArray(req.body?.ids)
      ? req.body.ids.filter((id: unknown): id is string => typeof id === 'string')
      : [];
    const result = wordStore.bulkDelete(ids);
    if (!result.ok) {
      res.status(result.status).json({ ok: false, error: result.error });
      return;
    }
    res.json({
      ok: true,
      deleted: result.deleted,
      missing: result.missing,
      stats: wordStore.getStats(),
    });
  });

  router.post('/words/reset', (_req, res) => {
    const words = wordStore.resetToDefaults();
    res.json({
      ok: true,
      words,
      stats: wordStore.getStats(),
    });
  });

  router.put('/words/:id', (req, res) => {
    const result = wordStore.update(
      req.params.id,
      (req.body ?? {}) as Partial<WordInput>
    );
    if (!result.ok) {
      res.status(result.status).json({ ok: false, error: result.error });
      return;
    }
    res.json({
      ok: true,
      word: result.word,
      stats: wordStore.getStats(),
    });
  });

  router.delete('/words/:id', (req, res) => {
    const result = wordStore.delete(req.params.id);
    if (!result.ok) {
      res.status(result.status).json({ ok: false, error: result.error });
      return;
    }
    res.json({
      ok: true,
      deleted: result.deleted,
      stats: wordStore.getStats(),
    });
  });

  return router;
}
