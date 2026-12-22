import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import type { AckResult, RoomStateView } from '@drawsomething/shared';
import { io as ioClient, Socket } from 'socket.io-client';
import { createDrawServer, CreateDrawServerOptions } from './index.js';
import {
  MAX_DRAWING_OPERATIONS,
  RoomManager,
  sanitizeAvatar,
} from './roomManager.js';
import {
  MAX_POINTS_PER_STROKE,
  TokenBucket,
  sanitizeOperation,
  sanitizeStrokePoints,
} from './socketGuard.js';

type TestSocket = Socket & { view?: RoomStateView };

async function withServer(
  options: CreateDrawServerOptions,
  run: (ctx: {
    connect: () => Promise<TestSocket>;
    roomManager: RoomManager;
  }) => Promise<void>
): Promise<void> {
  const { server, io, roomManager } = createDrawServer({
    wordsFilePath: null,
    wordPickDurationMs: 60_000,
    ...options,
  });
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const url = `http://localhost:${(server.address() as AddressInfo).port}`;
  const sockets: Socket[] = [];
  try {
    await run({
      roomManager,
      connect: async () => {
        const socket: TestSocket = ioClient(url, {
          transports: ['websocket'],
          forceNew: true,
          reconnection: false,
        });
        sockets.push(socket);
        socket.on('room:state', (view: RoomStateView) => {
          socket.view = view;
        });
        await new Promise<void>((r) => socket.once('connect', () => r()));
        return socket;
      },
    });
  } finally {
    sockets.forEach((s) => s.disconnect());
    roomManager.dispose();
    await new Promise<void>((resolve) => io.close(() => resolve()));
  }
}

function ask<T = unknown>(
  socket: Socket,
  event: string,
  ...args: unknown[]
): Promise<AckResult<T>> {
  return socket.timeout(2000).emitWithAck(event, ...args);
}

async function waitFor(predicate: () => boolean): Promise<void> {
  const start = Date.now();
  while (!predicate()) {
    if (Date.now() - start > 2000) throw new Error('Timed out waiting');
    await new Promise((r) => setTimeout(r, 10));
  }
}

test('Malformed socket messages never take the server down', async () => {
  // Payload-less events included: an uncaught error would fail this test run.
  const events = [
    'teambattle:create', 'teambattle:host_state', 'teambattle:host_live',
    'teambattle:host_close', 'teambattle:lookup', 'teambattle:watch',
    'teambattle:unwatch', 'matchmaking:join', 'matchmaking:update',
    'matchmaking:cancel', 'room:create', 'room:join', 'room:switch_role',
    'player:update_avatar', 'room:sync', 'room:update_settings', 'game:start',
    'word:reroll', 'word:pick', 'draw:stroke_start', 'draw:stroke_points',
    'draw:stroke_commit', 'draw:fill', 'draw:clear', 'draw:undo', 'draw:redo',
    'guess:use_bomb', 'guess:submit', 'guess:give_up', 'chat:send',
    'reaction:send', 'round:next', 'game:rematch', 'rematch:request',
    'rematch:respond', 'telephone:random_prompt', 'telephone:submit_text',
    'telephone:save_draft', 'telephone:submit_drawing',
    'telephone:album_navigate', 'room:leave',
  ];
  const bad = {
    code: 5, roomCode: {}, playerToken: 5, nickname: 7, avatarColor: {},
    avatar: 'x', normalized: [], guess: {}, messageId: 1, emoji: {}, text: 9,
    operation: { id: 'a', type: 'stroke', points: 'no' }, operations: [null, 3],
    chainIndex: 'x', visibleSteps: null, customWords: [1], points: [null],
  };
  await withServer({}, async ({ connect }) => {
    for (const inRoom of [false, true]) {
      for (const args of [[], [1], [null], [[]], [bad], [bad, 'not-an-ack']]) {
        const socket = await connect();
        if (inRoom) {
          await ask(socket, 'room:create', { playerToken: 't', nickname: 'n' });
        }
        for (const event of events) socket.emit(event, ...args);
        const alive = await ask(socket, 'teambattle:lookup', { code: 'X' });
        assert.equal(alive.ok, true);
      }
    }
  });
});

test('A public player id cannot be used to act as that player', async () => {
  await withServer({}, async ({ connect }) => {
    const [host, guest, eve] = [await connect(), await connect(), await connect()];
    const created = await ask<{ roomCode: string }>(host, 'room:create', {
      playerToken: 'secret-host-token',
      nickname: 'Ana',
    });
    const roomCode = created.data!.roomCode;
    await ask(guest, 'room:join', { roomCode, playerToken: 'secret-guest', nickname: 'Luis' });
    await ask(host, 'game:start');
    await ask(eve, 'room:join', { roomCode, playerToken: 'eve', nickname: 'Eve', asSpectator: true });
    await waitFor(() => eve.view?.phase === 'choosing_word');

    assert.equal(JSON.stringify(eve.view).includes('secret-'), false);
    const hostId = eve.view!.players.find((p) => p.isHost)!.id;
    const hijack = await ask<{ reconnected: boolean }>(eve, 'room:join', {
      roomCode,
      playerToken: hostId,
      nickname: 'Eve',
    });
    assert.equal(hijack.ok, false);
    assert.equal(eve.view!.wordChoices, null);

    // The real owner of the token still reconnects as the same player.
    const again = await connect();
    const back = await ask<{ reconnected: boolean }>(again, 'room:join', {
      roomCode,
      playerToken: 'secret-host-token',
      nickname: 'Ana',
    });
    assert.equal(back.data?.reconnected, true);
    await waitFor(() => again.view?.meId === hostId);
    assert.equal(again.view!.wordChoices?.length, 2);
  });
});

test('Creating rooms in a loop leaves one room and hits the per-IP limit', async () => {
  await withServer({ maxRoomsPerIpPerMinute: 5 }, async ({ connect, roomManager }) => {
    const socket = await connect();
    const results: boolean[] = [];
    for (let i = 0; i < 7; i++) {
      const res = await ask(socket, 'room:create', { playerToken: 't', nickname: 'n' });
      results.push(res.ok);
    }
    assert.deepEqual(results, [true, true, true, true, true, false, false]);
    assert.equal(roomManager.getRoomCount(), 1);
  });
});

test('Excess connections and excess events are rejected', async () => {
  await withServer({ maxConnectionsPerIp: 2 }, async ({ connect }) => {
    const first = await connect();
    await connect();
    const third = await connect();
    await waitFor(() => !third.connected);
    assert.equal(first.connected, true);

    const burst = await Promise.all(
      Array.from({ length: 400 }, () => ask(first, 'teambattle:lookup', { code: 'X' }))
    );
    assert.ok(burst.some((r) => r.ok));
    assert.ok(burst.some((r) => !r.ok));
  });
});

test('Abandoned rooms are always cleaned up', async () => {
  const rm = new RoomManager({ roomCleanupGraceMs: 40 });
  try {
    // The last connected member leaves while another one is offline.
    const a = rm.createRoom('a1', 'Ana').roomCode;
    rm.joinRoom(a, 'a2', 'Luis');
    rm.markDisconnected(a, 'a2');
    rm.leaveRoom(a, 'a1');
    // A rejected join must not cancel the cleanup.
    const b = rm.createRoom('b1', 'Ana', undefined, undefined, true).roomCode;
    rm.markDisconnected(b, 'b1');
    assert.equal(rm.joinRoom(b, 'eve', 'Eve').ok, false);
    // A player who comes back in time keeps the room.
    const c = rm.createRoom('c1', 'Ana').roomCode;
    rm.markDisconnected(c, 'c1');
    rm.joinRoom(c, 'c1', 'Ana');

    await new Promise((r) => setTimeout(r, 120));
    assert.deepEqual(
      [a, b, c].map((code) => rm.getRoomMemberTokens(code).length),
      [0, 0, 1]
    );
  } finally {
    rm.dispose();
  }
});

test('Drawings are validated and bounded', () => {
  const stroke = {
    id: 's', type: 'stroke', tool: 'pen', color: '#111827', size: 6, seed: 1,
    points: [{ x: 1, y: 2 }],
  };
  assert.deepEqual(sanitizeOperation({ ...stroke, extra: 'x' }), stroke);
  assert.equal(sanitizeOperation({ ...stroke, color: 'url(x)' }), null);
  assert.equal(sanitizeOperation({ ...stroke, points: [{ x: 'a', y: 1 }] }), null);
  assert.equal(
    sanitizeOperation({
      ...stroke,
      points: Array(MAX_POINTS_PER_STROKE + 1).fill({ x: 1, y: 1 }),
    }),
    null
  );
  assert.equal(sanitizeStrokePoints({ id: 's', points: [null] }), null);

  const rm = new RoomManager({});
  try {
    const { roomCode } = rm.createRoom('p1', 'Ana', 'Z'.repeat(1000));
    rm.joinRoom(roomCode, 'p2', 'Luis', 'Z'.repeat(1000));
    rm.startGame(roomCode, 'p1');
    const view = rm.getStateView(roomCode, 'p1')!;
    assert.ok(view.players.every((p) => p.avatarColor.length === 7));
    rm.pickWord(roomCode, 'p1', view.wordChoices![0].normalized);
    for (let i = 0; i < MAX_DRAWING_OPERATIONS; i++) {
      rm.commitOperation(roomCode, 'p1', { id: `c${i}`, type: 'clear' });
    }
    assert.equal(
      rm.commitOperation(roomCode, 'p1', { id: 'extra', type: 'clear' }).ok,
      false
    );
  } finally {
    rm.dispose();
  }
});

test('TokenBucket rejects once its burst is spent', () => {
  const bucket = new TokenBucket(3, 0);
  assert.deepEqual([1, 2, 3, 4].map(() => bucket.take()), [true, true, true, false]);
});

test('Avatar photos are only accepted from Google profile hosts', () => {
  const mode = (photoUrl: string) => sanitizeAvatar({ mode: 'google', photoUrl }).mode;
  assert.equal(mode('https://lh3.googleusercontent.com/a/photo=s96-c'), 'google');
  for (const url of [
    'https://attacker.example/track.png',
    'https://lh3.googleusercontent.com.attacker.example/a',
    'https://lh3.googleusercontent.com@attacker.example/a',
    'https://1.2.3.4.bc.googleusercontent.com/a',
    'http://lh3.googleusercontent.com/a',
  ]) {
    assert.equal(mode(url), 'initial', url);
  }
});

test('Google login requires a verified email, even for the admin address', async () => {
  const clientId = 'client-id';
  const encode = (value: object) =>
    Buffer.from(JSON.stringify(value)).toString('base64url');
  let emailVerified: unknown;
  const { server, io, roomManager } = createDrawServer({
    wordsFilePath: null,
    databasePath: ':memory:',
    adminEmail: 'admin@example.com',
    googleClientId: clientId,
    googleClientSecret: 'secret',
    googleRedirectUri: 'http://localhost/api/auth/google/callback',
    authSessionSecret: 'session-secret',
    googleFetchImpl: async () =>
      new Response(
        JSON.stringify({
          id_token: `${encode({})}.${encode({
            iss: 'accounts.google.com',
            aud: clientId,
            exp: Math.floor(Date.now() / 1000) + 3600,
            sub: 'sub-1',
            email: 'admin@example.com',
            email_verified: emailVerified,
          })}.sig`,
        })
      ),
  });
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const { port } = server.address() as AddressInfo;
  const login = () =>
    fetch(`http://localhost:${port}/api/auth/google/callback?code=c&state=s`, {
      redirect: 'manual',
      headers: { Cookie: 'drawsomething_oauth_state=s' },
    });
  const hasSession = (res: Response) =>
    res.headers.getSetCookie().some((c) => c.startsWith('drawsomething_auth='));
  try {
    for (const value of [false, undefined, 'false']) {
      emailVerified = value;
      const res = await login();
      assert.equal(res.headers.get('location'), '/?auth_error=callback');
      assert.equal(hasSession(res), false);
    }
    emailVerified = true;
    assert.equal(hasSession(await login()), true);
  } finally {
    roomManager.dispose();
    await new Promise<void>((resolve) => io.close(() => resolve()));
  }
});
