import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AddressInfo } from 'node:net';
import { ManagedWord, WORD_BANK, WordBankStats } from '@drawsomething/shared';
import { WordStore } from './wordStore.js';
import { createDrawServer } from './index.js';

function makeTempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'drawsomething-words-'));
}

test('WordStore persists words, normalizes accents/Ñ, enforces uniqueness and bucket integrity', () => {
  const tmpDir = makeTempDir();
  const filePath = path.join(tmpDir, 'words.json');

  try {
    const store = new WordStore({ filePath });
    const expectedTotal =
      WORD_BANK.es.easy.length +
      WORD_BANK.es.hard.length +
      WORD_BANK.en.easy.length +
      WORD_BANK.en.hard.length;
    assert.equal(store.getStats().total, expectedTotal);
    assert.equal(fs.existsSync(filePath), false, 'Does not write before first mutation');

    // Create word with Ñ
    const created = store.create({
      word: 'piñatero',
      category: 'Lugares',
      language: 'es',
      difficulty: 'easy',
    });
    assert.equal(created.ok, true);
    if (!created.ok) return;
    assert.equal(created.word.word, 'PIÑATERO');
    assert.equal(created.word.normalized, 'PIÑATERO');
    assert.equal(fs.existsSync(filePath), true);

    // Reload from disk in a fresh WordStore instance
    const reloaded = new WordStore({ filePath });
    assert.equal(reloaded.getStats().total, expectedTotal + 1);
    const found = reloaded.getById(created.word.id);
    assert.ok(found);
    assert.equal(found.word, 'PIÑATERO');

    // PINATERO is distinct from PIÑATERO because Ñ is preserved
    const cabanaRes = reloaded.create({
      word: 'pinatero',
      category: 'Lugares',
      language: 'es',
      difficulty: 'easy',
    });
    assert.equal(cabanaRes.ok, true);

    // Duplicate ignoring accents (arbol vs ÁRBOL already in WORD_BANK.es.easy)
    const dupAccent = reloaded.create({
      word: 'arbol',
      category: 'Naturaleza',
      language: 'es',
      difficulty: 'easy',
    });
    assert.equal(dupAccent.ok, false);
    if (!dupAccent.ok) {
      assert.equal(dupAccent.status, 409);
    }

    // Invalid inputs: 1 letter, >12 letters, spaces, numbers
    for (const invalid of ['A', 'SUPERPALABRAS', 'DOS PALABRAS', 'CASA1']) {
      const res = reloaded.create({
        word: invalid,
        category: 'Test',
        language: 'es',
        difficulty: 'easy',
      });
      assert.equal(res.ok, false, `Expected ${invalid} to fail validation`);
      if (!res.ok) assert.equal(res.status, 400);
    }

    // Update word
    const updated = reloaded.update(created.word.id, {
      word: 'piñatita',
      category: 'Hogar',
      difficulty: 'hard',
    });
    assert.equal(updated.ok, true);
    if (updated.ok) {
      assert.equal(updated.word.word, 'PIÑATITA');
      assert.equal(updated.word.normalized, 'PIÑATITA');
      assert.equal(updated.word.points, 200);
      assert.equal(updated.word.category, 'Hogar');
    }

    // Delete word
    const deleted = reloaded.delete(created.word.id);
    assert.equal(deleted.ok, true);
    assert.equal(reloaded.getById(created.word.id), undefined);

    // Bulk create with mix of valid, duplicate, and invalid entries
    const bulk = reloaded.bulkCreate([
      { word: 'wombat', category: 'Animales', language: 'es', difficulty: 'easy' },
      { word: 'wombat', category: 'Animales', language: 'es', difficulty: 'easy' }, // dup in batch
      { word: 'ÁRBOL', category: 'Naturaleza', language: 'es', difficulty: 'easy' }, // existing dup
      { word: '123', category: 'Bad', language: 'es', difficulty: 'easy' }, // invalid
    ]);
    assert.equal(bulk.ok, true);
    if (bulk.ok) {
      assert.equal(bulk.added.length, 1);
      assert.equal(bulk.added[0].word, 'WOMBAT');
      assert.equal(bulk.skipped.length, 3);
    }

    // Reset to defaults
    const resetWords = reloaded.resetToDefaults();
    assert.equal(resetWords.length, expectedTotal);

    // Bucket integrity guard: cannot delete or move the last word in a bucket
    const minimalFile = path.join(tmpDir, 'minimal.json');
    fs.writeFileSync(
      minimalFile,
      JSON.stringify({
        version: 1,
        words: [
          {
            id: 'es-e',
            language: 'es',
            word: 'SOL',
            normalized: 'SOL',
            category: 'Naturaleza',
            difficulty: 'easy',
            points: 100,
          },
          {
            id: 'es-h',
            language: 'es',
            word: 'VOLCÁN',
            normalized: 'VOLCAN',
            category: 'Naturaleza',
            difficulty: 'hard',
            points: 200,
          },
          {
            id: 'en-e',
            language: 'en',
            word: 'SUN',
            normalized: 'SUN',
            category: 'Nature',
            difficulty: 'easy',
            points: 100,
          },
          {
            id: 'en-h',
            language: 'en',
            word: 'VOLCANO',
            normalized: 'VOLCANO',
            category: 'Nature',
            difficulty: 'hard',
            points: 200,
          },
        ],
      }),
      'utf8'
    );
    const minStore = new WordStore({ filePath: minimalFile });
    const delLast = minStore.delete('es-e');
    assert.equal(delLast.ok, false);
    if (!delLast.ok) assert.equal(delLast.status, 400);

    const moveLast = minStore.update('es-e', { difficulty: 'hard' });
    assert.equal(moveLast.ok, false);
    if (!moveLast.ok) assert.equal(moveLast.status, 400);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Admin REST API enforces auth, executes full CRUD, and RoomManager uses live updates', async () => {
  const tmpDir = makeTempDir();
  const filePath = path.join(tmpDir, 'api-words.json');

  // Seed a minimal word bank so we can verify RoomManager picks newly added words deterministically
  fs.writeFileSync(
    filePath,
    JSON.stringify({
      version: 1,
      words: [
        {
          id: 'seed-es-easy',
          language: 'es',
          word: 'SOL',
          normalized: 'SOL',
          category: 'Naturaleza',
          difficulty: 'easy',
          points: 100,
        },
        {
          id: 'seed-es-hard',
          language: 'es',
          word: 'PINGÜINO',
          normalized: 'PINGUINO',
          category: 'Animales',
          difficulty: 'hard',
          points: 200,
        },
        {
          id: 'seed-en-easy',
          language: 'en',
          word: 'SUN',
          normalized: 'SUN',
          category: 'Nature',
          difficulty: 'easy',
          points: 100,
        },
        {
          id: 'seed-en-hard',
          language: 'en',
          word: 'VOLCANO',
          normalized: 'VOLCANO',
          category: 'Nature',
          difficulty: 'hard',
          points: 200,
        },
      ],
    }),
    'utf8'
  );

  const googleClientId = 'test-google-client-id';
  let currentGoogleEmail = 'admin@example.com';
  const makeIdToken = (email: string) => {
    const encode = (value: object) =>
      Buffer.from(JSON.stringify(value)).toString('base64url');
    return [
      encode({ alg: 'none', typ: 'JWT' }),
      encode({
        iss: 'accounts.google.com',
        aud: googleClientId,
        exp: Math.floor(Date.now() / 1000) + 3600,
        sub: `sub-${email}`,
        email,
        email_verified: true,
        name: 'Admin User',
        picture: 'https://example.com/avatar.png',
      }),
      'signature',
    ].join('.');
  };

  const { server, io, roomManager, authStore } = createDrawServer({
    wordsFilePath: filePath,
    databasePath: ':memory:',
    adminEmail: 'admin@example.com',
    googleClientId,
    googleClientSecret: 'test-google-secret',
    googleRedirectUri: 'http://localhost:8088/api/auth/google/callback',
    authSessionSecret: 'test-auth-session-secret',
    googleFetchImpl: async () =>
      new Response(JSON.stringify({ id_token: makeIdToken(currentGoogleEmail) }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    wordPickDurationMs: 60_000,
    roundAutoAdvanceMs: 60_000,
  });

  await new Promise<void>((resolve) => server.listen(0, resolve));
  const port = (server.address() as AddressInfo).port;
  const baseUrl = `http://localhost:${port}`;

  const loginWithGoogle = async (email: string, redirect = '/') => {
    currentGoogleEmail = email;
    const startRes = await fetch(
      `${baseUrl}/api/auth/google?redirect=${encodeURIComponent(redirect)}`,
      { redirect: 'manual' }
    );
    assert.equal(startRes.status, 302);
    const location = startRes.headers.get('location') ?? '';
    const state = new URL(location).searchParams.get('state') ?? '';
    assert.ok(state);
    const startCookies = startRes.headers.getSetCookie();
    const stateCookieHeader = startCookies
      .map((cookie) => cookie.split(';')[0])
      .join('; ');
    const callbackRes = await fetch(
      `${baseUrl}/api/auth/google/callback?code=fake-code&state=${encodeURIComponent(state)}`,
      {
        redirect: 'manual',
        headers: { Cookie: stateCookieHeader },
      }
    );
    assert.equal(callbackRes.status, 302);
    const callbackCookies = callbackRes.headers.getSetCookie();
    const authCookie =
      callbackCookies
        .map((cookie) => cookie.split(';')[0])
        .find((cookie) => cookie.startsWith('drawsomething_auth=')) ?? '';
    assert.ok(authCookie);
    return {
      Cookie: authCookie,
      location: callbackRes.headers.get('location'),
    };
  };

  try {
    // 1. Unauthenticated requests rejected with 401
    const unauthWords = await fetch(`${baseUrl}/api/admin/words`);
    assert.equal(unauthWords.status, 401);

    const unauthSession = await fetch(`${baseUrl}/api/admin/session`);
    assert.equal(unauthSession.status, 401);

    // 2. Non-existent API endpoint returns JSON 404
    const notFound = await fetch(`${baseUrl}/api/no-existe`);
    assert.equal(notFound.status, 404);
    const notFoundJson = (await notFound.json()) as { ok: boolean };
    assert.equal(notFoundJson.ok, false);

    const oldPasswordLogin = await fetch(`${baseUrl}/api/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: 'admin123' }),
    });
    assert.equal(oldPasswordLogin.status, 401);

    // 3. Logged-in non-admin Google user is rejected with 403
    const nonAdmin = await loginWithGoogle('player@example.com');
    const nonAdminRes = await fetch(`${baseUrl}/api/admin/session`, {
      headers: { Cookie: nonAdmin.Cookie },
    });
    assert.equal(nonAdminRes.status, 403);
    const nonAdminMe = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Cookie: nonAdmin.Cookie },
    });
    const nonAdminMeData = (await nonAdminMe.json()) as {
      user?: { isAdmin?: boolean };
    };
    assert.equal(nonAdminMeData.user?.isAdmin, false);

    // 4. Admin Google user logs in and gets redirected back to /admin
    const adminLogin = await loginWithGoogle('admin@example.com', '/admin');
    assert.equal(adminLogin.location, '/admin');
    assert.ok(authStore);
    const meRes = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Cookie: adminLogin.Cookie },
    });
    const meData = (await meRes.json()) as {
      user?: { email?: string; isAdmin?: boolean };
    };
    assert.equal(meData.user?.email, 'admin@example.com');
    assert.equal(meData.user?.isAdmin, true);

    const authHeaders = {
      'Content-Type': 'application/json',
      Cookie: adminLogin.Cookie,
    };

    // 5. Session check succeeds for the admin Google account
    const sessionRes = await fetch(`${baseUrl}/api/admin/session`, {
      headers: { Cookie: adminLogin.Cookie },
    });
    assert.equal(sessionRes.status, 200);

    // 5b. Matchmaking log endpoint returns entries for the admin panel
    const logId = authStore.createMatchmakingLog('Ana', 123456789);
    authStore.markMatchmakingLogMatched(logId);
    const logsRes = await fetch(`${baseUrl}/api/admin/matchmaking-logs`, {
      headers: { Cookie: adminLogin.Cookie },
    });
    assert.equal(logsRes.status, 200);
    const logsData = (await logsRes.json()) as {
      ok: boolean;
      logs: Array<{
        timestamp: number;
        nickname: string;
        matched: boolean;
      }>;
    };
    assert.equal(logsData.ok, true);
    assert.equal(logsData.logs[0].nickname, 'Ana');
    assert.equal(logsData.logs[0].timestamp, 123456789);
    assert.equal(logsData.logs[0].matched, true);

    // 6. Create word via HTTP
    const createRes = await fetch(`${baseUrl}/api/admin/words`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        word: 'cometa',
        category: 'Espacio',
        language: 'es',
        difficulty: 'easy',
      }),
    });
    assert.equal(createRes.status, 201);
    const createdPayload = (await createRes.json()) as {
      ok: boolean;
      word: ManagedWord;
      stats: WordBankStats;
    };
    assert.equal(createdPayload.word.word, 'COMETA');
    assert.equal(createdPayload.stats.total, 5);

    // 7. List with filters (language, difficulty, search)
    const filteredRes = await fetch(
      `${baseUrl}/api/admin/words?language=es&difficulty=easy&search=com`,
      { headers: authHeaders }
    );
    assert.equal(filteredRes.status, 200);
    const filteredData = (await filteredRes.json()) as {
      ok: boolean;
      words: ManagedWord[];
    };
    assert.equal(filteredData.words.length, 1);
    assert.equal(filteredData.words[0].id, createdPayload.word.id);

    // 8. Update word via HTTP
    const updateRes = await fetch(
      `${baseUrl}/api/admin/words/${createdPayload.word.id}`,
      {
        method: 'PUT',
        headers: authHeaders,
        body: JSON.stringify({
          word: 'asteroide',
          difficulty: 'hard',
        }),
      }
    );
    assert.equal(updateRes.status, 200);
    const updatedData = (await updateRes.json()) as {
      ok: boolean;
      word: ManagedWord;
    };
    assert.equal(updatedData.word.word, 'ASTEROIDE');
    assert.equal(updatedData.word.points, 200);

    // 9. Delete original seed-es-hard so ONLY ASTEROIDE remains in es/hard,
    //    then confirm RoomManager picks ASTEROIDE live without restart!
    const delSeedRes = await fetch(`${baseUrl}/api/admin/words/seed-es-hard`, {
      method: 'DELETE',
      headers: authHeaders,
    });
    assert.equal(delSeedRes.status, 200);

    const { roomCode } = roomManager.createRoom('p1', 'Ana');
    roomManager.joinRoom(roomCode, 'p2', 'Luis');
    assert.equal(roomManager.startGame(roomCode, 'p1').ok, true);
    const state = roomManager.getStateView(roomCode, 'p1')!;
    assert.equal(state.wordChoices?.[0].normalized, 'SOL');
    assert.equal(state.wordChoices?.[1].normalized, 'ASTEROIDE');

    // 10. Bulk import via HTTP
    const bulkRes = await fetch(`${baseUrl}/api/admin/words/bulk`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        words: [
          { word: 'planeta', category: 'Espacio', language: 'es', difficulty: 'easy' },
          { word: 'SOL', category: 'Naturaleza', language: 'es', difficulty: 'easy' },
        ],
      }),
    });
    assert.equal(bulkRes.status, 200);
    const bulkData = (await bulkRes.json()) as {
      ok: boolean;
      added: ManagedWord[];
      skipped: Array<{ word: string; reason: string }>;
    };
    assert.equal(bulkData.added.length, 1);
    assert.equal(bulkData.skipped.length, 1);

    // 11. Reset to defaults via HTTP
    const resetRes = await fetch(`${baseUrl}/api/admin/words/reset`, {
      method: 'POST',
      headers: authHeaders,
    });
    assert.equal(resetRes.status, 200);
    const resetData = (await resetRes.json()) as {
      ok: boolean;
      stats: WordBankStats;
    };
    assert.equal(
      resetData.stats.total,
      WORD_BANK.es.easy.length +
        WORD_BANK.es.hard.length +
        WORD_BANK.en.easy.length +
        WORD_BANK.en.hard.length
    );
  } finally {
    roomManager.dispose();
    await new Promise<void>((resolve) => io.close(() => resolve()));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
