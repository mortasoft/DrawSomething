import express from 'express';
import type { Language, WordDifficulty, WordInput } from '@drawsomething/shared';
import { AdminAuth, AdminRequest } from './adminAuth.js';
import type { AuthStore } from './authStore.js';
import { WordStore } from './wordStore.js';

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
  authStore: AuthStore | null = null
): express.Router {
  const router = express.Router();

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
