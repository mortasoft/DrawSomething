import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { io as ioClient } from 'socket.io-client';
import { AuthStore } from './authStore.js';
import { createDrawServer, type CreateDrawServerOptions } from './index.js';

const encode = (value: object) =>
  Buffer.from(JSON.stringify(value)).toString('base64url');

async function withServer(
  run: (ctx: {
    url: string;
    login: (redirect?: string) => Promise<{ cookie: string; location: string }>;
    request: (
      method: string,
      urlPath: string,
      headers?: Record<string, string>,
      body?: string
    ) => Promise<{ status: number; body: string }>;
  }) => Promise<void>,
  serverOptions: Partial<CreateDrawServerOptions> = {}
): Promise<void> {
  const { server, io, roomManager } = createDrawServer({
    wordsFilePath: null,
    databasePath: ':memory:',
    adminEmail: 'admin@example.com',
    googleClientId: 'client-id',
    googleClientSecret: 'secret',
    googleRedirectUri: 'http://localhost/api/auth/google/callback',
    authSessionSecret: 'session-secret',
    googleFetchImpl: async () =>
      new Response(
        JSON.stringify({
          id_token: `${encode({})}.${encode({
            iss: 'accounts.google.com',
            aud: 'client-id',
            exp: Math.floor(Date.now() / 1000) + 3600,
            sub: 'sub-1',
            email: 'admin@example.com',
            email_verified: true,
          })}.sig`,
        })
      ),
    ...serverOptions,
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  const url = `http://127.0.0.1:${port}`;
  const cookiesOf = (res: Response) =>
    res.headers.getSetCookie().map((c) => c.split(';')[0]);
  try {
    await run({
      url,
      login: async (redirect = '/') => {
        const start = await fetch(
          `${url}/api/auth/google?redirect=${encodeURIComponent(redirect)}`,
          { redirect: 'manual' }
        );
        const state = new URL(start.headers.get('location')!).searchParams.get('state');
        const done = await fetch(
          `${url}/api/auth/google/callback?code=c&state=${state}`,
          { redirect: 'manual', headers: { Cookie: cookiesOf(start).join('; ') } }
        );
        return {
          cookie: cookiesOf(done).find((c) => c.startsWith('drawsomething_auth='))!,
          location: done.headers.get('location')!,
        };
      },
      // Raw http: fetch() does not allow setting Sec-Fetch-* or Host.
      request: (method, urlPath, headers = {}, body) =>
        new Promise((resolve, reject) => {
          const req = http.request(
            { host: '127.0.0.1', port, method, path: urlPath, headers },
            (res) => {
              let text = '';
              res.on('data', (chunk) => (text += chunk));
              res.on('end', () => resolve({ status: res.statusCode!, body: text }));
            }
          );
          req.on('error', reject);
          req.end(body);
        }),
    });
  } finally {
    roomManager.dispose();
    await new Promise<void>((resolve) => io.close(() => resolve()));
  }
}

test('Login only redirects to known local pages', async () => {
  await withServer(async ({ login }) => {
    assert.equal((await login('/')).location, '/');
    assert.equal((await login('/admin')).location, '/admin');
    for (const target of ['/\\evil.com', '//evil.com', 'https://evil.com', '/admin/../\\evil.com']) {
      assert.equal((await login(target)).location, '/', target);
    }
  });
});

test('Logging out revokes copies of the session, and a new login works', async () => {
  await withServer(async ({ login, request }) => {
    const { cookie } = await login();
    const session = (c: string) => request('GET', '/api/admin/session', { Cookie: c });
    assert.equal((await session(cookie)).status, 200);
    assert.equal((await request('POST', '/api/auth/logout', { Cookie: cookie })).status, 200);
    assert.equal((await session(cookie)).status, 401);

    const fresh = (await login()).cookie;
    assert.equal((await session(fresh)).status, 200);
    // A stale cookie cannot be used to log the user out again.
    await request('POST', '/api/auth/logout', { Cookie: cookie });
    assert.equal((await session(fresh)).status, 200);
  });
});

test('AuthStore upgrades older databases without losing users', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'draw-auth-'));
  const file = path.join(dir, 'old.db');
  try {
    const current = new AuthStore(file);
    const user = current.upsertGoogleUser({ sub: 's', email: 'a@b.c', name: 'Ana' });
    current.close();
    const raw = new DatabaseSync(file);
    raw.exec('ALTER TABLE users DROP COLUMN session_version');
    raw.close();

    const upgraded = new AuthStore(file);
    assert.equal(upgraded.getUserById(user.id)?.name, 'Ana');
    assert.equal(upgraded.getSessionVersion(user.id), 0);
    upgraded.revokeSessions(user.id);
    assert.equal(upgraded.getSessionVersion(user.id), 1);
    upgraded.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('State-changing requests from other origins are rejected', async () => {
  await withServer(async ({ url, login, request }) => {
    const { cookie } = await login();
    const reset = async (headers: Record<string, string>) =>
      (await request('POST', '/api/admin/words/reset', { Cookie: cookie, ...headers })).status;

    assert.equal(await reset({ Origin: 'https://evil.example' }), 403);
    assert.equal(await reset({ Origin: 'http://127.0.0.1:1' }), 403);
    assert.equal(await reset({ Origin: 'null' }), 403);
    assert.equal(await reset({ Origin: url, 'Sec-Fetch-Site': 'same-site' }), 403);

    assert.equal(await reset({ Origin: url }), 200);
    // Behind a proxy that rewrites Host, the browser's own verdict decides.
    assert.equal(
      await reset({ Origin: 'https://app.example', 'Sec-Fetch-Site': 'same-origin' }),
      200
    );
    assert.equal(
      (await request('GET', '/api/health', { Origin: 'https://evil.example' })).status,
      200
    );
  });
});

test('HTTP errors do not expose internal details', async () => {
  await withServer(async ({ request }) => {
    const json = { 'Content-Type': 'application/json' };
    const malformed = await request('POST', '/api/auth/logout', json, '{mal');
    assert.equal(malformed.status, 400);
    assert.deepEqual(JSON.parse(malformed.body), { ok: false, error: 'Solicitud inválida.' });

    const huge = await request('POST', '/api/auth/logout', json, JSON.stringify('x'.repeat(200_000)));
    assert.equal(huge.status, 413);
    assert.equal(huge.body.includes('node_modules'), false);
  });
});

test('Responses carry security headers and no longer allow other origins', async () => {
  await withServer(async ({ url }) => {
    for (const urlPath of ['/api/health', '/api/no-existe']) {
      const { headers } = await fetch(url + urlPath, {
        headers: { Origin: 'https://evil.example' },
      });
      const csp = headers.get('content-security-policy') ?? '';
      assert.match(csp, /script-src 'self';/);
      assert.match(csp, /frame-ancestors 'none'/);
      assert.equal(headers.get('x-content-type-options'), 'nosniff');
      assert.equal(headers.get('x-frame-options'), 'DENY');
      assert.equal(headers.get('access-control-allow-origin'), null);
      assert.equal(headers.get('x-powered-by'), null);
    }
  });
});

test('Sockets are only accepted from the same origin', async () => {
  await withServer(async ({ url }) => {
    const connects = (transport: string, extraHeaders: Record<string, string>) =>
      new Promise<boolean>((resolve) => {
        const socket = ioClient(url, {
          transports: [transport],
          forceNew: true,
          reconnection: false,
          extraHeaders,
        });
        const finish = (ok: boolean) => {
          socket.disconnect();
          resolve(ok);
        };
        socket.once('connect', () => finish(true));
        socket.once('connect_error', () => finish(false));
      });
    for (const transport of ['websocket', 'polling']) {
      assert.equal(await connects(transport, { Origin: 'https://evil.example' }), false);
      assert.equal(await connects(transport, { Origin: url }), true);
    }
  });
});

test('Runtime /api/config exposes normalized GA4 ID and updates CSP only when valid', async () => {
  await withServer(async ({ url }) => {
    const res = await fetch(`${url}/api/config`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await res.json(), {
      ok: true,
      gaMeasurementId: null,
      publicMatchmakingEnabled: true,
      maintenanceMessage: '',
      activeSeasonLabel: '',
    });
    const csp = res.headers.get('content-security-policy') ?? '';
    assert.match(csp, /script-src 'self';/);
  });

  await withServer(
    async ({ url }) => {
      const res = await fetch(`${url}/api/config`);
      assert.equal(res.status, 200);
      assert.deepEqual(await res.json(), {
        ok: true,
        gaMeasurementId: 'G-ABC1234567',
        publicMatchmakingEnabled: true,
        maintenanceMessage: '',
        activeSeasonLabel: '',
      });
      const csp = res.headers.get('content-security-policy') ?? '';
      assert.match(
        csp,
        /script-src 'self' https:\/\/www\.googletagmanager\.com;/
      );
      assert.match(
        csp,
        /connect-src 'self' https:\/\/www\.googletagmanager\.com https:\/\/\*\.google-analytics\.com https:\/\/\*\.google\.com/
      );
      const scriptDirective = csp
        .split(';')
        .find((d) => d.trim().startsWith('script-src'));
      assert.ok(scriptDirective && !scriptDirective.includes('unsafe-inline'));
    },
    { gaMeasurementId: 'g-abc1234567' }
  );

  await withServer(
    async ({ url }) => {
      const res = await fetch(`${url}/api/config`);
      assert.equal(res.status, 200);
      assert.deepEqual(await res.json(), {
        ok: true,
        gaMeasurementId: null,
        publicMatchmakingEnabled: true,
        maintenanceMessage: '',
        activeSeasonLabel: '',
      });
      const csp = res.headers.get('content-security-policy') ?? '';
      assert.match(csp, /script-src 'self';/);
    },
    { gaMeasurementId: 'G-BAD; evil.com' }
  );
});
