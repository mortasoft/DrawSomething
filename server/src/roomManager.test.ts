import test from 'node:test';
import assert from 'node:assert/strict';
import { AddressInfo } from 'node:net';
import { io as ioClient, Socket } from 'socket.io-client';
import {
  AckResult,
  ChatMessage,
  DrawCommitData,
  ReactionBroadcast,
  RoomStatePatch,
  RoomStateView,
  SCORING,
  SCRABBLE_RACK_SIZE,
  StrokeOperation,
  WORD_BANK,
  computeDrawerPoints,
  computeDrawingDetailMetrics,
  computeGuesserScore,
  generateScrabbleTiles,
  normalizeWord,
  validateWordInput,
} from '@drawsomething/shared';
import { RoomManager, sanitizeAvatar } from './roomManager.js';
import { AuthStore } from './authStore.js';
import { GoogleAuthService, parseCookieHeader } from './googleAuth.js';
import { createDrawServer } from './index.js';
import { WordSelector, createRoomWordDeck } from './wordSelector.js';

test('normalizeWord preserves Ñ and strips accents across word bank', () => {
  assert.equal(normalizeWord('piña'), 'PIÑA');
  assert.equal(normalizeWord('León'), 'LEÓN'.replace('Ó', 'O'));
  assert.equal(normalizeWord('pingüino'), 'PINGUINO');
  assert.equal(normalizeWord('  árbol '), 'ARBOL');

  assert.ok(WORD_BANK.es.easy.length >= 150, 'Spanish easy bank >= 150');
  assert.ok(WORD_BANK.es.hard.length >= 150, 'Spanish hard bank >= 150');
  assert.ok(WORD_BANK.en.easy.length >= 150, 'English easy bank >= 150');
  assert.ok(WORD_BANK.en.hard.length >= 150, 'English hard bank >= 150');

  for (const lang of ['es', 'en'] as const) {
    const seen = new Set<string>();
    const categories = new Set<string>();
    for (const diff of ['easy', 'hard'] as const) {
      for (const entry of WORD_BANK[lang][diff]) {
        assert.ok(
          entry.normalized.length >= 3 && entry.normalized.length <= SCRABBLE_RACK_SIZE,
          `Invalid word length: ${entry.word} -> ${entry.normalized}`
        );
        assert.match(entry.normalized, /^[A-ZÑ]+$/);
        assert.equal(
          seen.has(entry.normalized),
          false,
          `Duplicate word in ${lang}: ${entry.word} (${entry.normalized})`
        );
        seen.add(entry.normalized);
        categories.add(entry.category);
      }
    }
    assert.ok(
      categories.has(lang === 'es' ? 'Personajes' : 'Characters'),
      `Missing characters category in ${lang}`
    );
  }
});

test('generateScrabbleTiles creates 12 tiles covering all letters with duplicates', () => {
  const tiles = generateScrabbleTiles('PIÑA', 'es');
  assert.equal(tiles.length, SCRABBLE_RACK_SIZE);

  const counts = new Map<string, number>();
  for (const t of tiles) {
    counts.set(t.letter, (counts.get(t.letter) ?? 0) + 1);
    assert.equal(t.eliminated, false);
  }
  assert.ok((counts.get('P') ?? 0) >= 1);
  assert.ok((counts.get('I') ?? 0) >= 1);
  assert.ok((counts.get('Ñ') ?? 0) >= 1);
  assert.ok((counts.get('A') ?? 0) >= 1);

  const dupTiles = generateScrabbleTiles('COCO', 'es');
  const cCount = dupTiles.filter((t) => t.letter === 'C').length;
  const oCount = dupTiles.filter((t) => t.letter === 'O').length;
  assert.ok(cCount >= 2);
  assert.ok(oCount >= 2);
});

test('RoomManager bomb logic preserves required duplicate letters and hides secret from guesser', () => {
  const rm = new RoomManager({
    wordPickDurationMs: 60_000,
    roundAutoAdvanceMs: 60_000,
    wrongGuessCooldownMs: 0,
  });

  try {
    const { roomCode } = rm.createRoom('p1', 'Ana');
    const joinRes = rm.joinRoom(roomCode, 'p2', 'Luis');
    assert.equal(joinRes.ok, true);

    assert.equal(rm.startGame(roomCode, 'p1').ok, true);

    const drawerChoosing = rm.getStateView(roomCode, 'p1')!;
    const guesserChoosing = rm.getStateView(roomCode, 'p2')!;
    assert.equal(drawerChoosing.phase, 'choosing_word');
    assert.equal(drawerChoosing.wordChoices?.length, 2);
    assert.equal(guesserChoosing.wordChoices, null);
    assert.equal(guesserChoosing.currentWord, null);

    // Free reroll works, then the player has 1 extra reroll for the match
    assert.equal(drawerChoosing.extraWordRerollsRemaining, 1);
    assert.equal(rm.rerollWords(roomCode, 'p1').ok, true);
    assert.equal(rm.rerollWords(roomCode, 'p1').ok, true);
    assert.equal(rm.getStateView(roomCode, 'p1')!.extraWordRerollsRemaining, 0);
    assert.equal(rm.rerollWords(roomCode, 'p1').ok, false);

    const choicesAfterReroll = rm.getStateView(roomCode, 'p1')!.wordChoices!;
    const picked = choicesAfterReroll[1]; // hard word
    assert.equal(rm.pickWord(roomCode, 'p1', picked.normalized).ok, true);

    const guesserDrawing = rm.getStateView(roomCode, 'p2')!;
    assert.equal(guesserDrawing.phase, 'drawing');
    assert.equal(guesserDrawing.currentWord, null);
    assert.equal(guesserDrawing.wordLength, picked.normalized.length);
    assert.equal(guesserDrawing.tiles.length, 12);

    // Use bomb once
    const bombRes = rm.useBomb(roomCode, 'p2');
    assert.equal(bombRes.ok, true);
    if (bombRes.ok) {
      const eliminatedCount = bombRes.tiles.filter((t) => t.eliminated).length;
      const maxDistractors = 12 - picked.normalized.length;
      assert.equal(eliminatedCount, Math.min(4, maxDistractors));

      // Verify remaining non-eliminated tiles still form the word
      const remainingCounts = new Map<string, number>();
      for (const t of bombRes.tiles.filter((t) => !t.eliminated)) {
        remainingCounts.set(t.letter, (remainingCounts.get(t.letter) ?? 0) + 1);
      }
      for (const ch of picked.normalized) {
        const cur = remainingCounts.get(ch) ?? 0;
        assert.ok(cur > 0, `Missing required letter ${ch} after bomb`);
        remainingCounts.set(ch, cur - 1);
      }
    }

    // Cannot use bomb twice
    assert.equal(rm.useBomb(roomCode, 'p2').ok, false);

    // Wrong guess then right guess
    const wrong = rm.submitGuess(roomCode, 'p2', 'ZZZZZZ');
    assert.equal(wrong.ok, true);
    if (wrong.ok) assert.equal(wrong.correct, false);

    const right = rm.submitGuess(roomCode, 'p2', picked.word);
    assert.equal(right.ok, true);
    if (right.ok) assert.equal(right.correct, true);

    const endView = rm.getStateView(roomCode, 'p2')!;
    assert.equal(endView.phase, 'round_end');
    assert.equal(endView.lastRoundResult?.guessed, true);
    assert.equal(endView.lastRoundResult?.bombUsed, true);
    assert.ok(endView.players.find((p) => p.id === 'p2')!.score > 0);
    assert.ok(endView.players.find((p) => p.id === 'p1')!.score > 0);
  } finally {
    rm.dispose();
  }
});

test('computeDrawingDetailMetrics rewards colors, strokes and fills with caps and ignores eraser/clear/white', () => {
  const metrics = computeDrawingDetailMetrics([
    {
      id: 'old',
      type: 'stroke',
      tool: 'pen',
      color: '#8338EC',
      size: 4,
      points: [{ x: 0, y: 0 }],
      seed: 1,
    },
    { id: 'clear', type: 'clear' },
    {
      id: 's1',
      type: 'stroke',
      tool: 'pen',
      color: '#111827',
      size: 4,
      points: [{ x: 0, y: 0 }],
      seed: 2,
    },
    {
      id: 's2',
      type: 'stroke',
      tool: 'pencil',
      color: '#EF4444',
      size: 4,
      points: [{ x: 1, y: 0 }],
      seed: 3,
    },
    {
      id: 's3',
      type: 'stroke',
      tool: 'marker',
      color: '#111827',
      size: 4,
      points: [{ x: 2, y: 0 }],
      seed: 4,
    },
    {
      id: 'erase',
      type: 'stroke',
      tool: 'eraser',
      color: '#000000',
      size: 12,
      points: [{ x: 3, y: 0 }],
      seed: 5,
    },
    {
      id: 'white',
      type: 'stroke',
      tool: 'pen',
      color: '#FFFFFF',
      size: 4,
      points: [{ x: 4, y: 0 }],
      seed: 6,
    },
    { id: 'fill', type: 'fill', x: 10, y: 10, color: '#FF4D6D' },
  ]);
  assert.deepEqual(metrics, {
    colorsUsed: 3,
    strokeCount: 4,
    fillCount: 1,
    colorsBonus: 24,
    strokesBonus: 8,
    fillsBonus: 10,
    totalBonus: 42,
  });

  const manyColors = ['#111827', '#EF4444', '#22C55E', '#3B82F6', '#FACC15', '#EC4899'];
  const capped = computeDrawingDetailMetrics([
    ...Array.from({ length: 25 }, (_, idx) => ({
      id: `st-${idx}`,
      type: 'stroke' as const,
      tool: 'pen' as const,
      color: manyColors[idx % manyColors.length],
      size: 4,
      points: [{ x: idx, y: idx }],
      seed: idx + 1,
    })),
    ...Array.from({ length: 4 }, (_, idx) => ({
      id: `fl-${idx}`,
      type: 'fill' as const,
      x: idx,
      y: idx,
      color: manyColors[idx % manyColors.length],
    })),
  ]);
  assert.equal(capped.colorsUsed, 6);
  assert.equal(capped.colorsBonus, 40);
  assert.equal(capped.strokesBonus, 40);
  assert.equal(capped.fillsBonus, 20);
  assert.equal(capped.totalBonus, 80);
});

test('RoomManager awards detail bonus to the drawer, splits it for co-drawers, and can be disabled', () => {
  const rm = new RoomManager({
    wordPickDurationMs: 60_000,
    roundAutoAdvanceMs: 60_000,
    rematchDelayMs: 0,
  });

  try {
    const { roomCode } = rm.createRoom('p1', 'Ana');
    assert.equal(rm.joinRoom(roomCode, 'p2', 'Luis').ok, true);
    assert.equal(rm.getStateView(roomCode, 'p1')!.settings.detailBonusEnabled, true);
    assert.equal(rm.startGame(roomCode, 'p1').ok, true);
    const word = rm.getStateView(roomCode, 'p1')!.wordChoices![0];
    assert.equal(rm.pickWord(roomCode, 'p1', word.normalized).ok, true);

    // Old stroke before clear must not count
    rm.commitOperation(roomCode, 'p1', {
      id: 'd-old',
      type: 'stroke',
      tool: 'pen',
      color: '#8338EC',
      size: 6,
      points: [{ x: 1, y: 1 }],
      seed: 1,
    });
    rm.commitOperation(roomCode, 'p1', { id: 'd-clear', type: 'clear' });

    const strokes = [
      { id: 'd-1', color: '#111827' },
      { id: 'd-2', color: '#EF4444' },
      { id: 'd-3', color: '#22C55E' },
      { id: 'd-4', color: '#111827' },
    ];
    for (const stroke of strokes) {
      assert.equal(
        rm.commitOperation(roomCode, 'p1', {
          id: stroke.id,
          type: 'stroke',
          tool: 'pen',
          color: stroke.color,
          size: 6,
          points: [{ x: 10, y: 10 }, { x: 30, y: 30 }],
          seed: 2,
        }).ok,
        true
      );
    }
    assert.equal(
      rm.commitOperation(roomCode, 'p1', {
        id: 'd-eraser',
        type: 'stroke',
        tool: 'eraser',
        color: '#000000',
        size: 10,
        points: [{ x: 20, y: 20 }],
        seed: 3,
      }).ok,
      true
    );
    assert.equal(
      rm.commitOperation(roomCode, 'p1', {
        id: 'd-fill',
        type: 'fill',
        x: 50,
        y: 50,
        color: '#FACC15',
      }).ok,
      true
    );

    assert.equal(rm.submitGuess(roomCode, 'p2', word.normalized).ok, true);
    const endView = rm.getStateView(roomCode, 'p2')!;
    const record = endView.lastRoundResult!;
    assert.deepEqual(record.detailMetrics, {
      colorsUsed: 4,
      strokeCount: 4,
      fillCount: 1,
      colorsBonus: 32,
      strokesBonus: 8,
      fillsBonus: 10,
      totalBonus: 50,
    });
    assert.equal(record.detailBonus, 50);
    assert.equal(record.detailBonusPerDrawer, 50);
    assert.equal(record.detailBonus, 50);
    const base = computeDrawerPoints({
      basePoints: record.basePoints,
      solvedSpeedBonuses: record.guesses
        .filter((g) => g.guessed)
        .map((g) => g.speedBonus),
      totalGuessers: record.guesses.length,
      speedTurbo: false,
      drawerCount: 1,
    });
    assert.equal(record.drawerPoints, base + 50);
    assert.equal(
      endView.players.find((p) => p.id === 'p1')!.score,
      base + 50
    );
    assert.equal(
      endView.players.find((p) => p.id === 'p2')!.score,
      record.guesses.find((g) => g.guessed)!.points
    );

    // Room with bonus disabled keeps the old scoring exactly
    const { roomCode: roomCode2 } = rm.createRoom('q1', 'Ana');
    assert.equal(rm.joinRoom(roomCode2, 'q2', 'Luis').ok, true);
    assert.equal(
      rm.updateSettings(roomCode2, 'q1', { detailBonusEnabled: false }).ok,
      true
    );
    assert.equal(rm.getStateView(roomCode2, 'q1')!.settings.detailBonusEnabled, false);
    assert.equal(rm.startGame(roomCode2, 'q1').ok, true);
    const word2 = rm.getStateView(roomCode2, 'q1')!.wordChoices![0];
    assert.equal(rm.pickWord(roomCode2, 'q1', word2.normalized).ok, true);
    assert.equal(
      rm.commitOperation(roomCode2, 'q1', {
        id: 'no-bonus-stroke',
        type: 'stroke',
        tool: 'pen',
        color: '#111827',
        size: 6,
        points: [{ x: 5, y: 5 }],
        seed: 9,
      }).ok,
      true
    );
    assert.equal(rm.submitGuess(roomCode2, 'q2', word2.normalized).ok, true);
    const endView2 = rm.getStateView(roomCode2, 'q2')!;
    const record2 = endView2.lastRoundResult!;
    assert.equal(record2.detailMetrics, null);
    assert.equal(record2.detailBonus, 0);
    assert.equal(record2.detailBonusPerDrawer, 0);
    const base2 = computeDrawerPoints({
      basePoints: record2.basePoints,
      solvedSpeedBonuses: record2.guesses
        .filter((g) => g.guessed)
        .map((g) => g.speedBonus),
      totalGuessers: record2.guesses.length,
      speedTurbo: false,
      drawerCount: 1,
    });
    assert.equal(record2.drawerPoints, base2);
  } finally {
    rm.dispose();
  }
});

test('RoomManager supports per-player extra rerolls and manual round result advance', async () => {
  const rm = new RoomManager({
    wordPickDurationMs: 60_000,
    roundAutoAdvanceMs: 40,
  });

  try {
    const { roomCode } = rm.createRoom('p1', 'Ana');
    assert.equal(rm.joinRoom(roomCode, 'p2', 'Luis').ok, true);
    assert.equal(
      rm.updateSettings(roomCode, 'p1', {
        roundResultAutoAdvance: false,
        extraWordRerollsPerPlayer: 2,
      }).ok,
      true
    );
    assert.equal(
      rm.updateSettings(roomCode, 'p1', {
        extraWordRerollsPerPlayer: 9 as unknown as 0 | 1 | 2 | 3,
      }).ok,
      true
    );
    assert.equal(rm.getStateView(roomCode, 'p1')!.settings.extraWordRerollsPerPlayer, 2);

    assert.equal(rm.startGame(roomCode, 'p1').ok, true);
    const startView = rm.getStateView(roomCode, 'p1')!;
    assert.equal(startView.settings.roundResultAutoAdvance, false);
    assert.equal(startView.extraWordRerollsRemaining, 2);

    // 1 free reroll per turn + 2 extra for the whole match
    assert.equal(rm.rerollWords(roomCode, 'p1').ok, true);
    assert.equal(rm.getStateView(roomCode, 'p1')!.extraWordRerollsRemaining, 2);
    assert.equal(rm.rerollWords(roomCode, 'p1').ok, true);
    assert.equal(rm.getStateView(roomCode, 'p1')!.extraWordRerollsRemaining, 1);
    assert.equal(rm.rerollWords(roomCode, 'p1').ok, true);
    assert.equal(rm.getStateView(roomCode, 'p1')!.extraWordRerollsRemaining, 0);
    assert.equal(rm.rerollWords(roomCode, 'p1').ok, false);

    const chosen = rm.getStateView(roomCode, 'p1')!.wordChoices![0];
    assert.equal(rm.pickWord(roomCode, 'p1', chosen.normalized).ok, true);
    assert.equal(rm.submitGuess(roomCode, 'p2', chosen.word).ok, true);

    const endView = rm.getStateView(roomCode, 'p1')!;
    assert.equal(endView.phase, 'round_end');
    assert.equal(endView.phaseEndsAt, null);

    // Wait past the auto-advance window: manual mode must stay in round_end
    await new Promise((resolve) => setTimeout(resolve, 120));
    assert.equal(rm.getStateView(roomCode, 'p1')!.phase, 'round_end');

    // Any player can advance manually
    assert.equal(rm.advanceRound(roomCode, 'p2').ok, true);
    const nextView = rm.getStateView(roomCode, 'p1')!;
    assert.equal(nextView.phase, 'choosing_word');
    assert.equal(nextView.currentRound, 2);

    // Round 2 drawer (p2) still has their full extra tokens
    assert.equal(
      rm.getStateView(roomCode, 'p2')!.extraWordRerollsRemaining,
      2
    );

    // Finish round 2 and return to p1 in round 3: spent tokens stay spent
    const round2Choice = rm.getStateView(roomCode, 'p2')!.wordChoices![0];
    assert.equal(rm.pickWord(roomCode, 'p2', round2Choice.normalized).ok, true);
    assert.equal(rm.submitGuess(roomCode, 'p1', round2Choice.word).ok, true);
    assert.equal(rm.advanceRound(roomCode, 'p1').ok, true);
    assert.equal(rm.getStateView(roomCode, 'p1')!.currentRound, 3);
    assert.equal(rm.getStateView(roomCode, 'p1')!.extraWordRerollsRemaining, 0);
  } finally {
    rm.dispose();
  }
});

test('Full 2-player Socket.IO game flow from lobby through game_over gallery and rematch', async () => {
  const { server, io, roomManager } = createDrawServer({
    wordPickDurationMs: 60_000,
    roundAutoAdvanceMs: 60_000,
    rematchDelayMs: 60,
    wrongGuessCooldownMs: 0,
  });

  await new Promise<void>((resolve) => server.listen(0, resolve));
  const port = (server.address() as AddressInfo).port;
  const url = `http://localhost:${port}`;

  const c1: Socket = ioClient(url, { transports: ['websocket'] });
  const c2: Socket = ioClient(url, { transports: ['websocket'] });

  let latest1: RoomStateView | null = null;
  let latest2: RoomStateView | null = null;
  let chatReceivedOn2: ChatMessage | null = null;
  let reactionReceivedOn2: ReactionBroadcast | null = null;
  let drawPatchOn2: RoomStatePatch | null = null;
  c1.on('room:state', (s: RoomStateView) => {
    latest1 = s;
  });
  c2.on('room:state', (s: RoomStateView) => {
    latest2 = s;
  });
  c2.on('chat:received', (message: ChatMessage) => {
    chatReceivedOn2 = message;
  });
  c2.on('reaction:received', (reaction: ReactionBroadcast) => {
    reactionReceivedOn2 = reaction;
  });
  c2.on('room:state_patch', (patch: RoomStatePatch) => {
    drawPatchOn2 = patch;
  });

  const emitAck = <T = undefined>(
    socket: Socket,
    event: string,
    payload?: unknown
  ): Promise<AckResult<T>> =>
    new Promise((resolve) => {
      if (payload === undefined) {
        socket.emit(event, resolve);
      } else {
        socket.emit(event, payload, resolve);
      }
    });

  const waitFor = async (predicate: () => boolean) => {
    const start = Date.now();
    while (!predicate()) {
      if (Date.now() - start > 3000) {
        throw new Error('Timed out waiting for state');
      }
      await new Promise((r) => setTimeout(r, 15));
    }
  };

  try {
    await Promise.all([
      new Promise<void>((r) => c1.once('connect', r)),
      new Promise<void>((r) => c2.once('connect', r)),
    ]);

    const created = await emitAck<{ roomCode: string }>(c1, 'room:create', {
      playerToken: 'tok-1',
      nickname: 'Sofi',
      avatarColor: '#FF4D6D',
    });
    assert.equal(created.ok, true);
    const roomCode = created.data!.roomCode;

    const joined = await emitAck(c2, 'room:join', {
      roomCode,
      playerToken: 'tok-2',
      nickname: 'Mateo',
    });
    assert.equal(joined.ok, true);

    // Quick lobby chat + reactions are validated and broadcast incrementally
    const lobbyChat = await emitAck(c1, 'chat:send', { messageId: 'hello' });
    assert.equal(lobbyChat.ok, true);
    await waitFor(() => chatReceivedOn2 !== null);
    assert.equal(chatReceivedOn2!.text, '¡Hola! 👋');
    assert.equal(chatReceivedOn2!.nickname, 'Sofi');
    assert.equal(chatReceivedOn2!.context, 'lobby');
    assert.equal(chatReceivedOn2!.playerId, latest1!.meId);

    // Chat history is still present when a client resynchronizes
    assert.equal(
      (
        await emitAck(c2, 'room:sync', {
          roomCode,
          playerToken: 'tok-2',
          nickname: 'Mateo',
        })
      ).ok,
      true
    );
    await waitFor(() => (latest2?.messages.length ?? 0) === 1);
    assert.equal(latest2!.messages[0].playerId, latest1!.meId);

    const invalidChat = await emitAck(c2, 'chat:send', {
      messageId: 'not-a-message',
    });
    assert.equal(invalidChat.ok, false);

    const gameChatInLobby = await emitAck(c2, 'chat:send', {
      messageId: 'hurry',
    });
    assert.equal(gameChatInLobby.ok, false);

    const reaction = await emitAck(c1, 'reaction:send', { emoji: '🔥' });
    assert.equal(reaction.ok, true);
    await waitFor(() => reactionReceivedOn2 !== null);
    assert.equal(reactionReceivedOn2!.emoji, '🔥');
    assert.equal(reactionReceivedOn2!.playerId, latest1!.meId);
    assert.equal(reactionReceivedOn2!.nickname, 'Sofi');

    const invalidReaction = await emitAck(c2, 'reaction:send', {
      emoji: '💩',
    });
    assert.equal(invalidReaction.ok, false);

    // Update rounds to 4 for faster full-match test
    const upd = await emitAck(c1, 'room:update_settings', {
      totalRounds: 4,
      turnDurationSec: 60,
      language: 'es',
    });
    assert.equal(upd.ok, true);

    const started = await emitAck(c1, 'game:start');
    assert.equal(started.ok, true);

    for (let round = 1; round <= 4; round++) {
      await waitFor(
        () =>
          latest1?.phase === 'choosing_word' &&
          latest2?.phase === 'choosing_word' &&
          latest1?.currentRound === round
      );

      const drawerSocket = latest1!.drawerId === latest1!.meId ? c1 : c2;
      const guesserSocket = latest1!.drawerId === latest1!.meId ? c2 : c1;
      const drawerState = latest1!.drawerId === latest1!.meId ? latest1! : latest2!;
      const guesserState = latest1!.drawerId === latest1!.meId ? latest2! : latest1!;

      assert.equal(guesserState.wordChoices, null);
      if (round === 1) {
        assert.equal(latest1!.messages.length, 0);
      }
      const chosen = drawerState.wordChoices![0];

      const picked = await emitAck(drawerSocket, 'word:pick', {
        normalized: chosen.normalized,
      });
      assert.equal(picked.ok, true);

      await waitFor(
        () =>
          latest1?.phase === 'drawing' &&
          latest2?.phase === 'drawing' &&
          latest1?.currentRound === round
      );

      // Verify guesser never sees secret word during drawing
      const gView = latest1!.drawerId === latest1!.meId ? latest2! : latest1!;
      assert.equal(gView.currentWord, null);
      assert.equal(gView.wordLength, chosen.normalized.length);

      if (round === 1) {
        // Lobby quick messages are rejected mid-game; game messages work
        const lobbyMsgInGame = await emitAck(drawerSocket, 'chat:send', {
          messageId: 'hello',
        });
        assert.equal(lobbyMsgInGame.ok, false);
        chatReceivedOn2 = null;
        const gameChat = await emitAck(drawerSocket, 'chat:send', {
          messageId: 'hurry',
        });
        assert.equal(gameChat.ok, true);
        await waitFor(() => chatReceivedOn2 !== null);
        assert.equal(chatReceivedOn2!.text, '¡Rápido! ⏱️');
        assert.equal(chatReceivedOn2!.context, 'game');
      }

      // Drawer commits a stroke (with stylus pressure) + undo + redo
      const op: StrokeOperation = {
        id: `op-${round}`,
        type: 'stroke',
        tool: 'pencil',
        color: '#111827',
        size: 6,
        points: [
          { x: 100, y: 100, p: 0.35 },
          { x: 200, y: 150, p: 0.92 },
        ],
        seed: 42,
      };
      const committed = await emitAck<DrawCommitData>(
        drawerSocket,
        'draw:stroke_commit',
        {
          operation: op,
        }
      );
      assert.equal(committed.ok, true);
      assert.equal(committed.data?.operation.id, op.id);
      assert.equal(typeof committed.data?.inkUsed, 'number');
      assert.equal(typeof committed.data?.strokesUsed, 'number');
      await waitFor(() => drawPatchOn2 !== null);

      if (round === 1) {
        assert.equal((await emitAck(drawerSocket, 'draw:undo')).ok, true);
        await waitFor(() => (latest1?.operations.length ?? -1) === 0);
        assert.equal((await emitAck(drawerSocket, 'draw:redo')).ok, true);
        await waitFor(() => (latest1?.operations.length ?? 0) === 1);

        // Clear updates BOTH drawer and guesser states, and undo restores it
        const clearOp = { id: 'clear-1', type: 'clear' as const };
        assert.equal(
          (await emitAck(drawerSocket, 'draw:clear', { operation: clearOp })).ok,
          true
        );
        await waitFor(
          () =>
            latest1?.operations.length === 2 &&
            latest2?.operations.length === 2 &&
            latest1.operations[1].type === 'clear' &&
            latest2.operations[1].type === 'clear'
        );
        assert.equal((await emitAck(drawerSocket, 'draw:undo')).ok, true);
        await waitFor(
          () =>
            latest1?.operations.length === 1 &&
            latest2?.operations.length === 1
        );
      }

      // Guesser submits wrong guess then correct guess
      const wrong = await emitAck<{ correct: boolean }>(
        guesserSocket,
        'guess:submit',
        { guess: 'XXXX' }
      );
      assert.equal(wrong.ok, true);
      assert.equal(wrong.data?.correct, false);

      const right = await emitAck<{ correct: boolean }>(
        guesserSocket,
        'guess:submit',
        { guess: chosen.normalized }
      );
      assert.equal(right.ok, true);
      assert.equal(right.data?.correct, true);

      await waitFor(() => latest1?.phase === 'round_end');
      const next = await emitAck(drawerSocket, 'round:next');
      assert.equal(next.ok, true);
    }

    await waitFor(
      () => latest1?.phase === 'game_over' && latest2?.phase === 'game_over'
    );
    assert.equal(latest1!.history.length, 4);
    assert.equal(latest1!.history[0].operations.length, 1);
    const savedStroke = latest1!.history[0].operations[0] as StrokeOperation;
    assert.equal(savedStroke.points[0].p, 0.35);
    assert.equal(savedStroke.points[1].p, 0.92);

    // Rematch is blocked during the post-game gallery delay
    assert.ok(latest1!.phaseEndsAt !== null);
    const earlyRematch = await emitAck(c2, 'game:rematch');
    assert.equal(earlyRematch.ok, false);
    await waitFor(
      () => (latest1?.phaseEndsAt ?? Infinity) <= Date.now()
    );

    // Rematch then resets to round 1 choosing_word
    const rematch = await emitAck(c2, 'game:rematch');
    assert.equal(rematch.ok, true);
    await waitFor(
      () =>
        latest1?.phase === 'choosing_word' &&
        latest1?.currentRound === 1 &&
        latest1.messages.length === 0
    );
  } finally {
    c1.disconnect();
    c2.disconnect();
    roomManager.dispose();
    await new Promise<void>((resolve) => io.close(() => resolve()));
  }
});

test('WordSelector exhausts full bank without repeats and avoids boundary repeats', () => {
  const selector = new WordSelector();
  const deck = createRoomWordDeck();
  const easySeen = new Set<string>();
  const hardSeen = new Set<string>();

  const easyTotal = WORD_BANK.es.easy.length;
  const hardTotal = WORD_BANK.es.hard.length;
  const maxTotal = Math.max(easyTotal, hardTotal);

  for (let i = 0; i < maxTotal; i++) {
    const [easy, hard] = selector.drawPair(deck, 'es', ['p1', 'p2'], WORD_BANK);
    if (i < easyTotal) {
      assert.equal(
        easySeen.has(easy.normalized),
        false,
        `Easy word repeated before exhausting bank at draw ${i}: ${easy.normalized}`
      );
      easySeen.add(easy.normalized);
    }
    if (i < hardTotal) {
      assert.equal(
        hardSeen.has(hard.normalized),
        false,
        `Hard word repeated before exhausting bank at draw ${i}: ${hard.normalized}`
      );
      hardSeen.add(hard.normalized);
    }
  }

  assert.equal(easySeen.size, easyTotal);
  assert.equal(hardSeen.size, hardTotal);

  // Small bank test: boundary repeat avoidance, live deletion, live addition, single-word fallback
  const smallBank = {
    es: {
      easy: [
        { word: 'UNO', normalized: 'UNO', category: 'Test', difficulty: 'easy' as const, points: 100 },
        { word: 'DOS', normalized: 'DOS', category: 'Test', difficulty: 'easy' as const, points: 100 },
        { word: 'TRES', normalized: 'TRES', category: 'Test', difficulty: 'easy' as const, points: 100 },
      ],
      hard: [
        { word: 'ALFA', normalized: 'ALFA', category: 'Test', difficulty: 'hard' as const, points: 200 },
        { word: 'BETA', normalized: 'BETA', category: 'Test', difficulty: 'hard' as const, points: 200 },
        { word: 'GAMA', normalized: 'GAMA', category: 'Test', difficulty: 'hard' as const, points: 200 },
      ],
    },
    en: {
      easy: [
        { word: 'ONE', normalized: 'ONE', category: 'Test', difficulty: 'easy' as const, points: 100 },
      ],
      hard: [
        { word: 'ALPHA', normalized: 'ALPHA', category: 'Test', difficulty: 'hard' as const, points: 200 },
      ],
    },
  };

  const smallSelector = new WordSelector();
  const smallDeck = createRoomWordDeck();
  const cycle1Easy: string[] = [];
  for (let i = 0; i < 3; i++) {
    const [e] = smallSelector.drawPair(smallDeck, 'es', ['a', 'b'], smallBank);
    cycle1Easy.push(e.normalized);
  }
  assert.equal(new Set(cycle1Easy).size, 3);

  // First draw of cycle 2 must not equal last draw of cycle 1
  const [nextEasy] = smallSelector.drawPair(smallDeck, 'es', ['a', 'b'], smallBank);
  assert.notEqual(nextEasy.normalized, cycle1Easy[2]);

  // Single-word bucket handles exclusion gracefully without throwing
  const [enEasy, enHard] = smallSelector.drawPair(
    smallDeck,
    'en',
    ['a', 'b'],
    smallBank,
    new Set(['ONE', 'ALPHA'])
  );
  assert.equal(enEasy.normalized, 'ONE');
  assert.equal(enHard.normalized, 'ALPHA');
});

test('RoomManager avoids repeating shown, rerolled, and played words across rematches and new rooms', () => {
  const rm = new RoomManager({
    wordPickDurationMs: 60_000,
    roundAutoAdvanceMs: 60_000,
    rematchDelayMs: 0,
  });

  try {
    const { roomCode } = rm.createRoom('player-a', 'Ana');
    assert.equal(rm.joinRoom(roomCode, 'player-b', 'Luis').ok, true);
    assert.equal(rm.startGame(roomCode, 'player-a').ok, true);

    const allShownWords = new Set<string>();
    const totalGames = 10; // 10 games * 6 rounds = 60 rounds (+ 30 rerolls = 90 pairs = 180 words shown)

    for (let game = 0; game < totalGames; game++) {
      if (game > 0) {
        assert.equal(rm.rematch(roomCode, 'player-a').ok, true);
      }

      for (let round = 1; round <= 6; round++) {
        const viewA = rm.getStateView(roomCode, 'player-a')!;
        const drawerId = viewA.drawerId!;
        const guesserId = viewA.guesserId!;
        const drawerView = rm.getStateView(roomCode, drawerId)!;
        assert.equal(drawerView.phase, 'choosing_word');

        for (const w of drawerView.wordChoices!) {
          assert.equal(
            allShownWords.has(w.normalized),
            false,
            `Repeated word "${w.normalized}" in game ${game + 1}, round ${round}`
          );
          allShownWords.add(w.normalized);
        }

        // Use reroll on every odd round
        if (round % 2 === 1) {
          assert.equal(rm.rerollWords(roomCode, drawerId).ok, true);
          const afterReroll = rm.getStateView(roomCode, drawerId)!;
          for (const w of afterReroll.wordChoices!) {
            assert.equal(
              allShownWords.has(w.normalized),
              false,
              `Repeated rerolled word "${w.normalized}" in game ${game + 1}, round ${round}`
            );
            allShownWords.add(w.normalized);
          }
        }

        const finalChoices = rm.getStateView(roomCode, drawerId)!.wordChoices!;
        const chosen = finalChoices[round % 2];
        assert.equal(rm.pickWord(roomCode, drawerId, chosen.normalized).ok, true);
        assert.equal(rm.giveUp(roomCode, guesserId).ok, true);
        assert.equal(rm.advanceRound(roomCode, drawerId).ok, true);
      }
    }

    assert.equal(allShownWords.size, 180);

    // Brand-new room with the same players must NOT repeat words from the previous 10 games
    const { roomCode: roomCode2 } = rm.createRoom('player-a', 'Ana');
    assert.equal(rm.joinRoom(roomCode2, 'player-b', 'Luis').ok, true);
    assert.equal(rm.startGame(roomCode2, 'player-a').ok, true);

    for (let round = 1; round <= 6; round++) {
      const viewA = rm.getStateView(roomCode2, 'player-a')!;
      const drawerId = viewA.drawerId!;
      const guesserId = viewA.guesserId!;
      const drawerView = rm.getStateView(roomCode2, drawerId)!;

      for (const w of drawerView.wordChoices!) {
        assert.equal(
          allShownWords.has(w.normalized),
          false,
          `New room repeated recent word "${w.normalized}" on round ${round}`
        );
        allShownWords.add(w.normalized);
      }

      const chosen = drawerView.wordChoices![0];
      assert.equal(rm.pickWord(roomCode2, drawerId, chosen.normalized).ok, true);
      assert.equal(rm.giveUp(roomCode2, guesserId).ok, true);
      assert.equal(rm.advanceRound(roomCode2, drawerId).ok, true);
    }
  } finally {
    rm.dispose();
  }
});

test('RoomManager supports up to 4 players with Option A round flow, individual bomb/give-up, and circular drawer rotation', () => {
  const rm = new RoomManager({
    wordPickDurationMs: 60_000,
    roundAutoAdvanceMs: 60_000,
  });

  try {
    const { roomCode } = rm.createRoom('p1', 'Ana');
    assert.equal(rm.joinRoom(roomCode, 'p2', 'Luis').ok, true);
    assert.equal(rm.joinRoom(roomCode, 'p3', 'Sofi').ok, true);
    assert.equal(rm.joinRoom(roomCode, 'p4', 'Mateo').ok, true);

    // 5th player is rejected
    const fifth = rm.joinRoom(roomCode, 'p5', 'Extra');
    assert.equal(fifth.ok, false);

    // 12 rounds setting is accepted
    assert.equal(rm.updateSettings(roomCode, 'p1', { totalRounds: 4 }).ok, true);
    assert.equal(rm.startGame(roomCode, 'p1').ok, true);

    // Round 1: p1 draws, p2/p3/p4 guess
    const p1Choosing = rm.getStateView(roomCode, 'p1')!;
    assert.equal(p1Choosing.drawerId, 'p1');
    const chosenWord = p1Choosing.wordChoices![0];
    assert.equal(rm.pickWord(roomCode, 'p1', chosenWord.normalized).ok, true);

    // Individual bomb: p2 uses bomb, p3 and p4 must NOT have tiles eliminated
    const bombP2 = rm.useBomb(roomCode, 'p2');
    assert.equal(bombP2.ok, true);
    const p2View = rm.getStateView(roomCode, 'p2')!;
    const p3View = rm.getStateView(roomCode, 'p3')!;
    const p4View = rm.getStateView(roomCode, 'p4')!;
    assert.equal(p2View.bombUsed, true);
    assert.equal(p3View.bombUsed, false);
    assert.equal(p4View.bombUsed, false);
    assert.ok(p2View.tiles.some((t) => t.eliminated));
    assert.equal(p3View.tiles.some((t) => t.eliminated), false);
    assert.equal(p4View.tiles.some((t) => t.eliminated), false);

    // p3 guesses correctly first -> round stays in 'drawing' while p2 and p4 are still guessing
    const guessP3 = rm.submitGuess(roomCode, 'p3', chosenWord.word);
    assert.equal(guessP3.ok, true);
    if (guessP3.ok) assert.equal(guessP3.correct, true);

    const p3AfterGuess = rm.getStateView(roomCode, 'p3')!;
    assert.equal(p3AfterGuess.phase, 'drawing');
    assert.equal(p3AfterGuess.meGuessed, true);
    assert.equal(p3AfterGuess.currentWord?.normalized, chosenWord.normalized);
    assert.deepEqual(p3AfterGuess.guessedPlayerIds, ['p3']);

    // p4 still cannot see the secret word
    const p4MidRound = rm.getStateView(roomCode, 'p4')!;
    assert.equal(p4MidRound.currentWord, null);

    // p4 gives up individually -> round STILL stays in 'drawing' for p2
    assert.equal(rm.giveUp(roomCode, 'p4').ok, true);
    const p4AfterGiveUp = rm.getStateView(roomCode, 'p4')!;
    assert.equal(p4AfterGiveUp.phase, 'drawing');
    assert.equal(p4AfterGiveUp.meGaveUp, true);
    assert.equal(p4AfterGiveUp.currentWord, null); // no spoiler while p2 is still guessing

    // p2 guesses correctly -> now all 3 guessers are done -> round transitions to 'round_end'
    const guessP2 = rm.submitGuess(roomCode, 'p2', chosenWord.word);
    assert.equal(guessP2.ok, true);
    const roundEndView = rm.getStateView(roomCode, 'p1')!;
    assert.equal(roundEndView.phase, 'round_end');
    assert.equal(roundEndView.lastRoundResult?.guessed, true);
    assert.equal(roundEndView.lastRoundResult?.guesses.length, 3);
    assert.equal(roundEndView.lastRoundResult?.guesses[0].playerId, 'p3');
    assert.equal(roundEndView.lastRoundResult?.guesses[0].guessOrder, 1);
    assert.equal(roundEndView.lastRoundResult?.guesses[1].playerId, 'p2');
    assert.equal(roundEndView.lastRoundResult?.guesses[1].guessOrder, 2);
    assert.equal(roundEndView.lastRoundResult?.guesses[1].bombUsed, true);
    assert.equal(roundEndView.lastRoundResult?.guesses[2].playerId, 'p4');
    assert.equal(roundEndView.lastRoundResult?.guesses[2].gaveUp, true);
    assert.ok((roundEndView.lastRoundResult?.drawerPoints ?? 0) > 0);

    // Verify circular drawer rotation: p1 -> p2 -> p3 -> p4
    assert.equal(rm.advanceRound(roomCode, 'p1').ok, true);
    assert.equal(rm.getStateView(roomCode, 'p2')!.drawerId, 'p2');

    // If a non-drawer leaves mid-game while >= 2 players remain, match continues cleanly
    const p2Word = rm.getStateView(roomCode, 'p2')!.wordChoices![0];
    assert.equal(rm.pickWord(roomCode, 'p2', p2Word.normalized).ok, true);
    assert.equal(rm.leaveRoom(roomCode, 'p4').deleted, false);
    assert.equal(rm.getStateView(roomCode, 'p2')!.phase, 'drawing');

    // Remaining guessers (p1, p3) finish the round
    assert.equal(rm.giveUp(roomCode, 'p1').ok, true);
    assert.equal(rm.getStateView(roomCode, 'p2')!.phase, 'drawing');
    assert.equal(rm.giveUp(roomCode, 'p3').ok, true);
    assert.equal(rm.getStateView(roomCode, 'p2')!.phase, 'round_end');

    // Next drawer is p3
    assert.equal(rm.advanceRound(roomCode, 'p2').ok, true);
    assert.equal(rm.getStateView(roomCode, 'p3')!.drawerId, 'p3');
  } finally {
    rm.dispose();
  }
});

test('Socket.IO room:sync resynchronizes strokes after disconnect/reconnect and deduplicates retried commits', async () => {
  const { server, io, roomManager } = createDrawServer({
    wordPickDurationMs: 60_000,
    roundAutoAdvanceMs: 60_000,
  });

  await new Promise<void>((resolve) => server.listen(0, resolve));
  const port = (server.address() as AddressInfo).port;
  const url = `http://localhost:${port}`;

  const c1: Socket = ioClient(url, { transports: ['websocket'] });
  const c2: Socket = ioClient(url, { transports: ['websocket'] });
  let c2Reconnected: Socket | null = null;

  let latest1: RoomStateView | null = null;
  let latest2: RoomStateView | null = null;
  c1.on('room:state', (s: RoomStateView) => {
    latest1 = s;
  });
  c2.on('room:state', (s: RoomStateView) => {
    latest2 = s;
  });

  const emitAck = <T = undefined>(
    socket: Socket,
    event: string,
    payload?: unknown
  ): Promise<AckResult<T>> =>
    new Promise((resolve) => {
      if (payload === undefined) {
        socket.emit(event, resolve);
      } else {
        socket.emit(event, payload, resolve);
      }
    });

  const waitFor = async (predicate: () => boolean) => {
    const start = Date.now();
    while (!predicate()) {
      if (Date.now() - start > 3000) {
        throw new Error('Timed out waiting for state');
      }
      await new Promise((r) => setTimeout(r, 15));
    }
  };

  try {
    await Promise.all([
      new Promise<void>((r) => c1.once('connect', r)),
      new Promise<void>((r) => c2.once('connect', r)),
    ]);

    const created = await emitAck<{ roomCode: string }>(c1, 'room:create', {
      playerToken: 'sync-p1',
      nickname: 'Ana',
    });
    assert.equal(created.ok, true);
    const roomCode = created.data!.roomCode;

    assert.equal(
      (
        await emitAck(c2, 'room:join', {
          roomCode,
          playerToken: 'sync-p2',
          nickname: 'Luis',
        })
      ).ok,
      true
    );
    assert.equal((await emitAck(c1, 'game:start')).ok, true);

    await waitFor(() => latest1?.phase === 'choosing_word');
    const chosen = latest1!.wordChoices![0];
    assert.equal(
      (await emitAck(c1, 'word:pick', { normalized: chosen.normalized })).ok,
      true
    );
    await waitFor(() => latest2?.phase === 'drawing');

    // Simulate guesser network drop
    c2.disconnect();
    await waitFor(() => latest1?.players.find((p) => p.id === latest2!.meId)?.connected === false);

    // Drawer commits a stroke while guesser is offline, and retries the same op.id
    const op1: StrokeOperation = {
      id: 'stroke-while-offline',
      type: 'stroke',
      tool: 'pencil',
      color: '#111827',
      size: 6,
      points: [
        { x: 50, y: 50 },
        { x: 150, y: 150 },
      ],
      seed: 1,
    };
    assert.equal((await emitAck(c1, 'draw:stroke_commit', { operation: op1 })).ok, true);
    assert.equal((await emitAck(c1, 'draw:stroke_commit', { operation: op1 })).ok, true);

    // Guesser reconnects on a brand-new socket and calls room:sync
    c2Reconnected = ioClient(url, { transports: ['websocket'] });
    let syncedState: RoomStateView | null = null;
    const receivedLiveOps: StrokeOperation[] = [];
    c2Reconnected.on('room:state', (s: RoomStateView) => {
      syncedState = s;
    });
    c2Reconnected.on('draw:op_committed', (op: StrokeOperation) => {
      receivedLiveOps.push(op);
    });

    await new Promise<void>((r) => c2Reconnected!.once('connect', r));

    const syncRes = await emitAck(c2Reconnected, 'room:sync', {
      roomCode,
      playerToken: 'sync-p2',
      nickname: 'Luis',
    });
    assert.equal(syncRes.ok, true);

    // Guesser receives the stroke drawn while offline (and deduplicated to length 1)
    await waitFor(() => syncedState?.operations.length === 1);
    assert.equal(syncedState!.operations[0].id, 'stroke-while-offline');

    // Subsequent live strokes are immediately received again
    const op2: StrokeOperation = {
      id: 'stroke-after-resync',
      type: 'stroke',
      tool: 'pen',
      color: '#FF4D6D',
      size: 4,
      points: [
        { x: 200, y: 200 },
        { x: 260, y: 240 },
      ],
      seed: 2,
    };
    assert.equal((await emitAck(c1, 'draw:stroke_commit', { operation: op2 })).ok, true);
    await waitFor(() => receivedLiveOps.some((o) => o.id === 'stroke-after-resync'));
  } finally {
    c1.disconnect();
    c2.disconnect();
    c2Reconnected?.disconnect();
    roomManager.dispose();
    await new Promise<void>((resolve) => io.close(() => resolve()));
  }
});

test('RoomManager filters words by selectedCategories, handles single-difficulty buckets, and resets on language change', () => {
  const rm = new RoomManager({
    wordPickDurationMs: 60_000,
    roundAutoAdvanceMs: 60_000,
  });

  try {
    const { roomCode } = rm.createRoom('p1', 'Ana');
    assert.equal(rm.joinRoom(roomCode, 'p2', 'Luis').ok, true);

    const lobbyView = rm.getStateView(roomCode, 'p1')!;
    assert.ok(lobbyView.availableCategories.length > 5);
    assert.deepEqual(lobbyView.settings.selectedCategories, []);

    // Filter to a single category with both easy & hard words
    assert.equal(
      rm.updateSettings(roomCode, 'p1', { selectedCategories: ['Animales'] }).ok,
      true
    );
    assert.deepEqual(
      rm.getStateView(roomCode, 'p1')!.settings.selectedCategories,
      ['Animales']
    );

    assert.equal(rm.startGame(roomCode, 'p1').ok, true);
    const choosing1 = rm.getStateView(roomCode, 'p1')!;
    assert.equal(choosing1.wordChoices!.length, 2);
    for (const w of choosing1.wordChoices!) {
      assert.equal(w.category, 'Animales');
    }

    // Also test a category with 0 easy words ('Ciencia' only has hard words in ES)
    const { roomCode: room2 } = rm.createRoom('p3', 'Sofi');
    assert.equal(rm.joinRoom(room2, 'p4', 'Mateo').ok, true);
    assert.equal(
      rm.updateSettings(room2, 'p3', { selectedCategories: ['Ciencia'] }).ok,
      true
    );
    assert.equal(rm.startGame(room2, 'p3').ok, true);
    const choosing2 = rm.getStateView(room2, 'p3')!;
    assert.equal(choosing2.wordChoices!.length, 2);
    assert.notEqual(
      choosing2.wordChoices![0].normalized,
      choosing2.wordChoices![1].normalized
    );
    for (const w of choosing2.wordChoices!) {
      assert.equal(w.category, 'Ciencia');
    }

    // Switching language resets selectedCategories
    const { roomCode: room3 } = rm.createRoom('p5', 'Leo');
    assert.equal(
      rm.updateSettings(room3, 'p5', { selectedCategories: ['Comida'] }).ok,
      true
    );
    assert.equal(rm.updateSettings(room3, 'p5', { language: 'en' }).ok, true);
    const view3 = rm.getStateView(room3, 'p5')!;
    assert.equal(view3.settings.language, 'en');
    assert.deepEqual(view3.settings.selectedCategories, []);
    assert.ok(view3.availableCategories.some((c) => c.name === 'Animals'));
  } finally {
    rm.dispose();
  }
});

test('RoomManager supports spectators joining mid-game, hides secrets, allows chat/reactions, and supports role switching', () => {
  const rm = new RoomManager({
    wordPickDurationMs: 60_000,
    roundAutoAdvanceMs: 60_000,
    rematchDelayMs: 0,
  });

  try {
    const { roomCode } = rm.createRoom('p1', 'Ana');
    assert.equal(rm.joinRoom(roomCode, 'p2', 'Luis').ok, true);
    assert.equal(
      rm.updateSettings(roomCode, 'p1', { totalRounds: 4 }).ok,
      true
    );
    assert.equal(rm.startGame(roomCode, 'p1').ok, true);

    // Late joiner as normal player gets canSpectate: true
    const latePlayerAttempt = rm.joinRoom(roomCode, 'spec-1', 'TV Sala');
    assert.equal(latePlayerAttempt.ok, false);
    if (!latePlayerAttempt.ok) {
      assert.equal(latePlayerAttempt.canSpectate, true);
    }

    // Joining as spectator succeeds mid-game
    const specJoin = rm.joinRoom(roomCode, 'spec-1', 'TV Sala', undefined, {
      asSpectator: true,
    });
    assert.equal(specJoin.ok, true);

    const specViewChoosing = rm.getStateView(roomCode, 'spec-1')!;
    assert.equal(specViewChoosing.meRole, 'spectator');
    assert.equal(specViewChoosing.wordChoices, null);
    assert.equal(specViewChoosing.currentWord, null);
    assert.equal(specViewChoosing.spectators.length, 1);

    // Drawer picks word -> enter drawing phase
    const word = rm.getStateView(roomCode, 'p1')!.wordChoices![0];
    assert.equal(rm.pickWord(roomCode, 'p1', word.normalized).ok, true);

    const specViewDrawing = rm.getStateView(roomCode, 'spec-1')!;
    assert.equal(specViewDrawing.currentWord, null);
    assert.equal(specViewDrawing.wordLength, word.normalized.length);
    assert.equal(specViewDrawing.wordCategory, word.category);

    // Spectator cannot draw, guess, use bomb, or give up
    assert.equal(
      rm.submitGuess(roomCode, 'spec-1', word.normalized).ok,
      false
    );
    assert.equal(rm.useBomb(roomCode, 'spec-1').ok, false);
    assert.equal(rm.giveUp(roomCode, 'spec-1').ok, false);
    assert.equal(
      rm.commitOperation(roomCode, 'spec-1', {
        id: 'spec-op',
        type: 'clear',
      }).ok,
      false
    );

    // Spectator CAN send quick chat and reactions
    assert.equal(rm.sendChatMessage(roomCode, 'spec-1', 'wow').ok, true);
    assert.equal(rm.sendReaction(roomCode, 'spec-1', '🔥').ok, true);

    // Finish 4 rounds to reach game_over
    for (let r = 1; r <= 4; r++) {
      if (r > 1) {
        const dId = rm.getStateView(roomCode, 'p1')!.drawerId!;
        const w = rm.getStateView(roomCode, dId)!.wordChoices![0];
        assert.equal(rm.pickWord(roomCode, dId, w.normalized).ok, true);
      }
      const view = rm.getStateView(roomCode, 'p1')!;
      const guesserId = view.drawerId === 'p1' ? 'p2' : 'p1';
      assert.equal(rm.giveUp(roomCode, guesserId).ok, true);
      assert.equal(rm.advanceRound(roomCode, 'p1').ok, true);
    }

    assert.equal(rm.getStateView(roomCode, 'spec-1')!.phase, 'game_over');

    // Spectator switches to player at game_over
    assert.equal(rm.switchRole(roomCode, 'spec-1', 'player').ok, true);
    const afterSwitch = rm.getStateView(roomCode, 'spec-1')!;
    assert.equal(afterSwitch.meRole, 'player');
    assert.equal(afterSwitch.players.length, 3);
    assert.equal(afterSwitch.spectators.length, 0);

    // Rematch and switch back to spectator in lobby after leaving
    assert.equal(rm.rematch(roomCode, 'p1').ok, true);
    assert.equal(rm.leaveRoom(roomCode, 'p1').deleted, false);
    assert.equal(rm.leaveRoom(roomCode, 'p2').deleted, false);
    // Only spec-1 remains (< MIN_PLAYERS) -> resets to lobby
    assert.equal(rm.getStateView(roomCode, 'spec-1')!.phase, 'lobby');
  } finally {
    rm.dispose();
  }
});

test('RoomManager sanitizes and updates custom player avatars (icon, drawing, initial)', () => {
  const rm = new RoomManager();
  try {
    const validPng =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

    const { roomCode } = rm.createRoom('p1', 'Ana', '#FF4D6D', {
      mode: 'icon',
      icon: '🦊',
    });
    assert.equal(
      rm.joinRoom(roomCode, 'p2', 'Luis', '#3A86FF', {
        avatar: { mode: 'drawing', imageData: validPng },
      }).ok,
      true
    );

    const view = rm.getStateView(roomCode, 'p1')!;
    assert.equal(view.players[0].avatar?.mode, 'icon');
    assert.equal(view.players[0].avatar?.icon, '🦊');
    assert.equal(view.players[1].avatar?.mode, 'drawing');
    assert.equal(view.players[1].avatar?.imageData, validPng);

    // Invalid SVG/script data URL is sanitized back to 'initial'
    assert.equal(
      rm.updateAvatar(roomCode, 'p1', {
        avatarColor: '#06D6A0',
        avatar: {
          mode: 'drawing',
          imageData: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=',
        },
      }).ok,
      true
    );
    const updated = rm.getStateView(roomCode, 'p1')!;
    assert.equal(updated.players[0].avatarColor, '#06D6A0');
    assert.equal(updated.players[0].avatar?.mode, 'initial');
    assert.equal(updated.players[0].avatar?.imageData, null);
  } finally {
    rm.dispose();
  }
});

test('RoomManager enforces One-Line Challenge stroke limits and disables eraser/fill/undo/clear', () => {
  const rm = new RoomManager({
    wordPickDurationMs: 60_000,
    roundAutoAdvanceMs: 60_000,
  });

  try {
    const { roomCode } = rm.createRoom('p1', 'Ana');
    assert.equal(rm.joinRoom(roomCode, 'p2', 'Luis').ok, true);
    assert.equal(
      rm.updateSettings(roomCode, 'p1', {
        gameMode: 'one_line',
        oneLineMaxStrokes: 1,
      }).ok,
      true
    );
    assert.equal(rm.startGame(roomCode, 'p1').ok, true);
    const word = rm.getStateView(roomCode, 'p1')!.wordChoices![0];
    assert.equal(rm.pickWord(roomCode, 'p1', word.normalized).ok, true);

    assert.equal(
      rm.commitOperation(roomCode, 'p1', {
        id: 'ol-eraser',
        type: 'stroke',
        tool: 'eraser',
        color: '#FFFFFF',
        size: 10,
        points: [{ x: 10, y: 10 }],
        seed: 1,
      }).ok,
      false
    );
    assert.equal(
      rm.commitOperation(roomCode, 'p1', {
        id: 'ol-fill',
        type: 'fill',
        x: 10,
        y: 10,
        color: '#FF4D6D',
      }).ok,
      false
    );
    assert.equal(
      rm.commitOperation(roomCode, 'p1', { id: 'ol-clear', type: 'clear' }).ok,
      false
    );

    // 1st stroke succeeds
    assert.equal(
      rm.commitOperation(roomCode, 'p1', {
        id: 'ol-1',
        type: 'stroke',
        tool: 'pen',
        color: '#111827',
        size: 6,
        points: [
          { x: 10, y: 10 },
          { x: 100, y: 10 },
        ],
        seed: 2,
      }).ok,
      true
    );

    const viewAfter = rm.getStateView(roomCode, 'p1')!;
    assert.equal(viewAfter.strokesUsed, 1);
    assert.equal(viewAfter.strokesLimit, 1);

    // Undo is blocked
    assert.equal(rm.undo(roomCode, 'p1').ok, false);

    // 2nd stroke is blocked
    assert.equal(
      rm.commitOperation(roomCode, 'p1', {
        id: 'ol-2',
        type: 'stroke',
        tool: 'pen',
        color: '#111827',
        size: 6,
        points: [
          { x: 20, y: 20 },
          { x: 50, y: 50 },
        ],
        seed: 3,
      }).ok,
      false
    );
  } finally {
    rm.dispose();
  }
});

test('RoomManager tracks Limited Ink budget, clips overflow strokes, and does not refund on undo', () => {
  const rm = new RoomManager({
    wordPickDurationMs: 60_000,
    roundAutoAdvanceMs: 60_000,
  });

  try {
    const { roomCode } = rm.createRoom('p1', 'Ana');
    assert.equal(rm.joinRoom(roomCode, 'p2', 'Luis').ok, true);
    assert.equal(
      rm.updateSettings(roomCode, 'p1', {
        gameMode: 'limited_ink',
        limitedInkBudget: 1200,
      }).ok,
      true
    );
    assert.equal(rm.startGame(roomCode, 'p1').ok, true);
    const word = rm.getStateView(roomCode, 'p1')!.wordChoices![0];
    assert.equal(rm.pickWord(roomCode, 'p1', word.normalized).ok, true);

    const res1 = rm.commitOperation(roomCode, 'p1', {
      id: 'ink-1',
      type: 'stroke',
      tool: 'pen',
      color: '#111827',
      size: 6,
      points: [
        { x: 0, y: 0 },
        { x: 900, y: 0 },
      ],
      seed: 1,
    });
    assert.equal(res1.ok, true);
    assert.equal(rm.getStateView(roomCode, 'p1')!.inkUsed, 900);

    // Undo does NOT refund ink
    assert.equal(rm.undo(roomCode, 'p1').ok, true);
    assert.equal(rm.getStateView(roomCode, 'p1')!.inkUsed, 900);

    // Next stroke of 500px gets clipped to ~320px and caps inkUsed at 1200
    const res2 = rm.commitOperation(roomCode, 'p1', {
      id: 'ink-2',
      type: 'stroke',
      tool: 'pen',
      color: '#111827',
      size: 6,
      points: [
        { x: 0, y: 10 },
        { x: 500, y: 10 },
      ],
      seed: 2,
    });
    assert.equal(res2.ok, true);
    assert.equal(rm.getStateView(roomCode, 'p1')!.inkUsed, 1200);

    // Further strokes are rejected
    assert.equal(
      rm.commitOperation(roomCode, 'p1', {
        id: 'ink-3',
        type: 'stroke',
        tool: 'pen',
        color: '#111827',
        size: 6,
        points: [
          { x: 0, y: 20 },
          { x: 50, y: 20 },
        ],
        seed: 3,
      }).ok,
      false
    );

    // Erasing with the eraser refunds ink proportional to the stroke length
    const erase1 = rm.commitOperation(roomCode, 'p1', {
      id: 'ink-erase-1',
      type: 'stroke',
      tool: 'eraser',
      color: '#FFFFFF',
      size: 16,
      points: [
        { x: 0, y: 0 },
        { x: 250, y: 0 },
      ],
      seed: 4,
    });
    assert.equal(erase1.ok, true);
    assert.equal(rm.getStateView(roomCode, 'p1')!.inkUsed, 950);

    // Refund is capped at the ink already spent (never negative)
    const erase2 = rm.commitOperation(roomCode, 'p1', {
      id: 'ink-erase-2',
      type: 'stroke',
      tool: 'eraser',
      color: '#FFFFFF',
      size: 16,
      points: [
        { x: 0, y: 10 },
        { x: 1200, y: 10 },
      ],
      seed: 5,
    });
    assert.equal(erase2.ok, true);
    assert.equal(rm.getStateView(roomCode, 'p1')!.inkUsed, 0);

    // Erasing at zero ink stays at zero and drawing becomes possible again
    const erase3 = rm.commitOperation(roomCode, 'p1', {
      id: 'ink-erase-3',
      type: 'stroke',
      tool: 'eraser',
      color: '#FFFFFF',
      size: 16,
      points: [
        { x: 0, y: 20 },
        { x: 300, y: 20 },
      ],
      seed: 6,
    });
    assert.equal(erase3.ok, true);
    assert.equal(rm.getStateView(roomCode, 'p1')!.inkUsed, 0);

    const drawAgain = rm.commitOperation(roomCode, 'p1', {
      id: 'ink-4',
      type: 'stroke',
      tool: 'pen',
      color: '#111827',
      size: 6,
      points: [
        { x: 0, y: 30 },
        { x: 100, y: 30 },
      ],
      seed: 7,
    });
    assert.equal(drawAgain.ok, true);
    assert.equal(rm.getStateView(roomCode, 'p1')!.inkUsed, 100);

    // Undoing an eraser reverses its refund so ink cannot be restored for free
    const erase4 = rm.commitOperation(roomCode, 'p1', {
      id: 'ink-erase-4',
      type: 'stroke',
      tool: 'eraser',
      color: '#FFFFFF',
      size: 16,
      points: [
        { x: 0, y: 40 },
        { x: 100, y: 40 },
      ],
      seed: 8,
    });
    assert.equal(erase4.ok, true);
    assert.equal(rm.getStateView(roomCode, 'p1')!.inkUsed, 0);
    assert.equal(rm.undo(roomCode, 'p1').ok, true);
    assert.equal(rm.getStateView(roomCode, 'p1')!.inkUsed, 100);
    assert.equal(rm.redo(roomCode, 'p1').ok, true);
    assert.equal(rm.getStateView(roomCode, 'p1')!.inkUsed, 0);
  } finally {
    rm.dispose();
  }
});

test('RoomManager supports Collaborative mode (simultaneous colors, per-author undo, relay handoff, and shared points)', async () => {
  const rm = new RoomManager({
    wordPickDurationMs: 60_000,
    roundAutoAdvanceMs: 60_000,
    collaborativeRelayTurnMs: 40,
  });

  try {
    const { roomCode } = rm.createRoom('p1', 'Ana', '#FF4D6D');
    assert.equal(rm.joinRoom(roomCode, 'p2', 'Luis', '#3A86FF').ok, true);
    assert.equal(
      rm.updateSettings(roomCode, 'p1', {
        gameMode: 'collaborative',
        collaborativeStyle: 'simultaneous',
      }).ok,
      true
    );
    // Requires at least 3 players
    assert.equal(rm.startGame(roomCode, 'p1').ok, false);

    assert.equal(rm.joinRoom(roomCode, 'p3', 'Sofi', '#06D6A0').ok, true);
    assert.equal(rm.startGame(roomCode, 'p1').ok, true);

    const p1Choosing = rm.getStateView(roomCode, 'p1')!;
    assert.deepEqual(p1Choosing.drawerIds, ['p1', 'p2']);
    const word = p1Choosing.wordChoices![0];
    assert.equal(rm.pickWord(roomCode, 'p1', word.normalized).ok, true);

    // Both co-drawers see the word and can draw simultaneously with enforced distinct colors
    const p2View = rm.getStateView(roomCode, 'p2')!;
    assert.equal(p2View.currentWord?.normalized, word.normalized);
    assert.notEqual(
      p2View.drawerAssignedColors['p1'],
      p2View.drawerAssignedColors['p2']
    );

    const c1 = rm.commitOperation(roomCode, 'p1', {
      id: 'col-1',
      type: 'stroke',
      tool: 'pen',
      color: '#111827',
      size: 6,
      points: [{ x: 10, y: 10 }],
      seed: 1,
    });
    assert.equal(c1.ok, true);
    if (c1.ok && c1.operation.type === 'stroke') {
      assert.equal(c1.operation.color, p2View.drawerAssignedColors['p1']);
    }

    const c2 = rm.commitOperation(roomCode, 'p2', {
      id: 'col-2',
      type: 'stroke',
      tool: 'pen',
      color: '#111827',
      size: 6,
      points: [{ x: 40, y: 40 }],
      seed: 2,
    });
    assert.equal(c2.ok, true);

    // Per-author undo only removes p1's stroke, keeping p2's stroke
    assert.equal(rm.undo(roomCode, 'p1').ok, true);
    const opsAfterUndo = rm.getStateView(roomCode, 'p3')!.operations;
    assert.equal(opsAfterUndo.length, 1);
    assert.equal(opsAfterUndo[0].id, 'col-2');

    // p3 guesses -> both p1 and p2 split the drawer points equally
    assert.equal(rm.submitGuess(roomCode, 'p3', word.normalized).ok, true);
    const endView = rm.getStateView(roomCode, 'p3')!;
    assert.equal(endView.phase, 'round_end');
    assert.equal(endView.lastRoundResult?.coDrawerId, 'p2');
    const collabRecord = endView.lastRoundResult!;
    const expectedBasePerDrawer = computeDrawerPoints({
      basePoints: collabRecord.basePoints,
      solvedSpeedBonuses: collabRecord.guesses
        .filter((g) => g.guessed)
        .map((g) => g.speedBonus),
      totalGuessers: collabRecord.guesses.length,
      speedTurbo: false,
      drawerCount: 2,
    });
    const expectedDetailPerDrawer = Math.round(
      computeDrawingDetailMetrics(opsAfterUndo).totalBonus / 2
    );
    assert.equal(collabRecord.detailMetrics?.colorsUsed, 1);
    assert.equal(collabRecord.detailMetrics?.strokeCount, 1);
    assert.equal(collabRecord.detailMetrics?.fillCount, 0);
    assert.equal(collabRecord.detailBonusPerDrawer, expectedDetailPerDrawer);
    assert.equal(
      collabRecord.drawerPoints,
      expectedBasePerDrawer + expectedDetailPerDrawer
    );
    assert.equal(
      endView.players[0].score,
      expectedBasePerDrawer + expectedDetailPerDrawer
    );
    assert.equal(
      endView.players[1].score,
      expectedBasePerDrawer + expectedDetailPerDrawer
    );
    assert.ok(expectedBasePerDrawer > 0);

    // Test relay mode alternating activeDrawerIds
    const { roomCode: relayCode } = rm.createRoom('r1', 'Ana');
    assert.equal(rm.joinRoom(relayCode, 'r2', 'Luis').ok, true);
    assert.equal(rm.joinRoom(relayCode, 'r3', 'Sofi').ok, true);
    assert.equal(
      rm.updateSettings(relayCode, 'r1', {
        gameMode: 'collaborative',
        collaborativeStyle: 'relay',
      }).ok,
      true
    );
    assert.equal(rm.startGame(relayCode, 'r1').ok, true);
    const rw = rm.getStateView(relayCode, 'r1')!.wordChoices![0];
    assert.equal(rm.pickWord(relayCode, 'r1', rw.normalized).ok, true);
    assert.deepEqual(rm.getStateView(relayCode, 'r1')!.activeDrawerIds, ['r1']);

    await new Promise((r) => setTimeout(r, 65));
    assert.deepEqual(rm.getStateView(relayCode, 'r1')!.activeDrawerIds, ['r2']);
  } finally {
    rm.dispose();
  }
});

test('Scoring formulas match the documented spec and round correctly', () => {
  assert.equal(SCORING.easyWordPoints, 100);
  assert.equal(SCORING.hardWordPoints, 200);

  assert.deepEqual(
    computeGuesserScore({
      basePoints: 100,
      remainingMs: 60_000,
      totalDurationMs: 60_000,
      bombUsed: false,
      speedTurbo: false,
    }),
    { speedBonus: 100, points: 200 }
  );
  assert.deepEqual(
    computeGuesserScore({
      basePoints: 100,
      remainingMs: 0,
      totalDurationMs: 60_000,
      bombUsed: false,
      speedTurbo: false,
    }),
    { speedBonus: 0, points: 100 }
  );
  assert.deepEqual(
    computeGuesserScore({
      basePoints: 200,
      remainingMs: 60_000,
      totalDurationMs: 60_000,
      bombUsed: false,
      speedTurbo: false,
    }),
    { speedBonus: 100, points: 300 }
  );
  assert.deepEqual(
    computeGuesserScore({
      basePoints: 200,
      remainingMs: 60_000,
      totalDurationMs: 60_000,
      bombUsed: true,
      speedTurbo: false,
    }),
    { speedBonus: 100, points: 225 }
  );
  assert.deepEqual(
    computeGuesserScore({
      basePoints: 200,
      remainingMs: 60_000,
      totalDurationMs: 60_000,
      bombUsed: false,
      speedTurbo: true,
    }),
    { speedBonus: 100, points: 450 }
  );

  assert.equal(
    computeDrawerPoints({
      basePoints: 100,
      solvedSpeedBonuses: [100],
      totalGuessers: 1,
      speedTurbo: false,
    }),
    125
  );
  assert.equal(
    computeDrawerPoints({
      basePoints: 200,
      solvedSpeedBonuses: [100],
      totalGuessers: 1,
      speedTurbo: false,
    }),
    200
  );
  assert.equal(
    computeDrawerPoints({
      basePoints: 200,
      solvedSpeedBonuses: [100],
      totalGuessers: 1,
      speedTurbo: true,
    }),
    300
  );
  assert.equal(
    computeDrawerPoints({
      basePoints: 200,
      solvedSpeedBonuses: [50],
      totalGuessers: 3,
      speedTurbo: false,
    }),
    128
  );
  assert.equal(
    computeDrawerPoints({
      basePoints: 200,
      solvedSpeedBonuses: [100],
      totalGuessers: 1,
      speedTurbo: false,
      drawerCount: 2,
    }),
    100
  );
  assert.equal(
    computeDrawerPoints({
      basePoints: 200,
      solvedSpeedBonuses: [],
      totalGuessers: 2,
      speedTurbo: true,
    }),
    0
  );
});

test('Collaborative mode with 4 players rotates drawer pairs fairly across even rounds', () => {
  const rm = new RoomManager({
    wordPickDurationMs: 60_000,
    roundAutoAdvanceMs: 60_000,
    rematchDelayMs: 0,
  });

  try {
    const { roomCode } = rm.createRoom('p1', 'Ana');
    assert.equal(rm.joinRoom(roomCode, 'p2', 'Luis').ok, true);
    assert.equal(rm.joinRoom(roomCode, 'p3', 'Sofi').ok, true);
    assert.equal(rm.joinRoom(roomCode, 'p4', 'Mateo').ok, true);
    assert.equal(
      rm.updateSettings(roomCode, 'p1', {
        gameMode: 'collaborative',
        totalRounds: 6,
      }).ok,
      true
    );
    assert.equal(rm.startGame(roomCode, 'p1').ok, true);

    const drawerCounts = new Map<string, number>();
    for (let round = 1; round <= 6; round++) {
      const view = rm.getStateView(roomCode, 'p1')!;
      assert.equal(view.currentRound, round);
      assert.equal(view.drawerIds.length, 2);
      for (const id of view.drawerIds) {
        drawerCounts.set(id, (drawerCounts.get(id) ?? 0) + 1);
      }
      const drawerId = view.drawerId!;
      const chosen = rm.getStateView(roomCode, drawerId)!.wordChoices![0];
      assert.equal(rm.pickWord(roomCode, drawerId, chosen.normalized).ok, true);
      for (const p of view.players) {
        if (view.drawerIds.includes(p.id)) continue;
        assert.equal(rm.giveUp(roomCode, p.id).ok, true);
      }
      const endView = rm.getStateView(roomCode, 'p1')!;
      assert.equal(endView.phase, 'round_end');
      assert.equal(endView.lastRoundResult?.drawerPoints, 0);
      assert.equal(rm.advanceRound(roomCode, 'p1').ok, true);
    }

    for (const id of ['p1', 'p2', 'p3', 'p4']) {
      assert.equal(
        drawerCounts.get(id),
        3,
        `Player ${id} should draw 3 of 6 rounds`
      );
    }
  } finally {
    rm.dispose();
  }
});

test('Scoring ignores guessers who leave mid-round in solve ratio and limits wrong guess spam', async () => {
  const rm = new RoomManager({
    wordPickDurationMs: 60_000,
    roundAutoAdvanceMs: 60_000,
    rematchDelayMs: 0,
  });

  try {
    const { roomCode } = rm.createRoom('p1', 'Ana');
    assert.equal(rm.joinRoom(roomCode, 'p2', 'Luis').ok, true);
    assert.equal(rm.joinRoom(roomCode, 'p3', 'Sofi').ok, true);
    assert.equal(rm.joinRoom(roomCode, 'p4', 'Mateo').ok, true);
    assert.equal(rm.startGame(roomCode, 'p1').ok, true);

    const word = rm.getStateView(roomCode, 'p1')!.wordChoices![0];
    assert.equal(rm.pickWord(roomCode, 'p1', word.normalized).ok, true);

    // After a wrong guess every guess waits, even a correct one: otherwise the
    // whole word bank could be tried at once.
    const wrong1 = rm.submitGuess(roomCode, 'p2', 'ZZZZZZ');
    assert.equal(wrong1.ok, true);
    if (wrong1.ok) assert.equal(wrong1.correct, false);
    const wrong2 = rm.submitGuess(roomCode, 'p2', 'QQQQQQ');
    assert.equal(wrong2.ok, false);
    assert.equal(rm.submitGuess(roomCode, 'p2', word.normalized).ok, false);
    await new Promise((r) => setTimeout(r, 380));

    // p2 solves, p4 leaves without guessing, p3 gives up -> round ends
    const right = rm.submitGuess(roomCode, 'p2', word.normalized);
    assert.equal(right.ok, true);
    assert.equal(rm.leaveRoom(roomCode, 'p4').deleted, false);
    assert.equal(rm.giveUp(roomCode, 'p3').ok, true);

    const endView = rm.getStateView(roomCode, 'p2')!;
    assert.equal(endView.phase, 'round_end');
    const record = endView.lastRoundResult!;
    const solved = record.guesses.filter((g) => g.guessed);
    const expected = computeDrawerPoints({
      basePoints: record.basePoints,
      solvedSpeedBonuses: solved.map((g) => g.speedBonus),
      totalGuessers: 3, // original guesser snapshot despite p4 leaving
      speedTurbo: false,
      drawerCount: 1,
    });
    assert.equal(record.drawerPoints, expected);
    assert.equal(
      endView.players.find((p) => p.id === 'p1')!.score,
      expected
    );
  } finally {
    rm.dispose();
  }
});

test('RoomManager runs Telephone mode chains (3-step and 5-step) and syncs animated album navigation', () => {
  const rm = new RoomManager({
    telephoneTextDurationMs: 60_000,
    rematchDelayMs: 0,
  });

  try {
    const { roomCode } = rm.createRoom('t1', 'Ana');
    assert.equal(rm.joinRoom(roomCode, 't2', 'Luis').ok, true);
    assert.equal(rm.joinRoom(roomCode, 't3', 'Sofi').ok, true);
    assert.equal(
      rm.joinRoom(roomCode, 'spec', 'TV', undefined, { asSpectator: true }).ok,
      true
    );
    assert.equal(
      rm.updateSettings(roomCode, 't1', { gameMode: 'telephone' }).ok,
      true
    );
    assert.equal(rm.startGame(roomCode, 't1').ok, true);

    // Step 0: prompt
    const s0 = rm.getStateView(roomCode, 't1')!;
    assert.equal(s0.phase, 'telephone_prompt');
    assert.equal(s0.telephoneTask?.totalSteps, 3);
    assert.equal(rm.getRandomTelephonePrompt(roomCode, 't1').ok, true);
    assert.equal(rm.submitTelephoneText(roomCode, 't1', 'Gato espacial').ok, true);
    assert.equal(rm.submitTelephoneText(roomCode, 't2', 'Pizza voladora').ok, true);
    assert.equal(rm.submitTelephoneText(roomCode, 't3', 'Perro ninja').ok, true);

    // Step 1: draw (each player draws the previous player's prompt)
    const d1 = rm.getStateView(roomCode, 't1')!;
    const d2 = rm.getStateView(roomCode, 't2')!;
    const d3 = rm.getStateView(roomCode, 't3')!;
    assert.equal(d1.phase, 'telephone_draw');
    assert.equal(d1.telephoneTask?.promptToDraw, 'Perro ninja');
    assert.equal(d2.telephoneTask?.promptToDraw, 'Gato espacial');
    assert.equal(d3.telephoneTask?.promptToDraw, 'Pizza voladora');

    // Spectator sees no secret prompt
    assert.equal(
      rm.getStateView(roomCode, 'spec')!.telephoneTask?.promptToDraw,
      null
    );

    const sampleOp: StrokeOperation = {
      id: 'tel-stroke',
      type: 'stroke',
      tool: 'pen',
      color: '#111827',
      size: 6,
      points: [{ x: 10, y: 10 }],
      seed: 1,
    };
    assert.equal(rm.submitTelephoneDrawing(roomCode, 't1', [sampleOp]).ok, true);
    assert.equal(rm.submitTelephoneDrawing(roomCode, 't2', [sampleOp]).ok, true);
    assert.equal(rm.submitTelephoneDrawing(roomCode, 't3', [sampleOp]).ok, true);

    // Step 2: guess
    const g1 = rm.getStateView(roomCode, 't1')!;
    assert.equal(g1.phase, 'telephone_guess');
    assert.equal(g1.telephoneTask?.drawingToGuess?.length, 1);
    assert.equal(rm.submitTelephoneText(roomCode, 't1', 'Taco').ok, true);
    assert.equal(rm.submitTelephoneText(roomCode, 't2', 'Perro').ok, true);
    assert.equal(rm.submitTelephoneText(roomCode, 't3', 'Gato').ok, true);

    // Album at game_over
    const over = rm.getStateView(roomCode, 'spec')!;
    assert.equal(over.phase, 'game_over');
    assert.equal(over.telephoneChains.length, 3);
    assert.deepEqual(over.telephoneAlbum, { chainIndex: 0, visibleSteps: 1 });

    // Navigate album as player -> spectator sees update
    assert.equal(
      rm.navigateTelephoneAlbum(roomCode, 't1', {
        chainIndex: 1,
        visibleSteps: 3,
      }).ok,
      true
    );
    assert.deepEqual(
      rm.getStateView(roomCode, 'spec')!.telephoneAlbum,
      { chainIndex: 1, visibleSteps: 3 }
    );
  } finally {
    rm.dispose();
  }
});

test('RoomManager runs Chaos Mode without immediate modifier repeats and enforces modifier rules', () => {
  const rm = new RoomManager({
    wordPickDurationMs: 60_000,
    roundAutoAdvanceMs: 60_000,
  });

  try {
    const { roomCode } = rm.createRoom('c1', 'Ana');
    assert.equal(rm.joinRoom(roomCode, 'c2', 'Luis').ok, true);
    assert.equal(
      rm.updateSettings(roomCode, 'c1', {
        gameMode: 'chaos',
        totalRounds: 8,
        turnDurationSec: 60,
      }).ok,
      true
    );
    assert.equal(rm.startGame(roomCode, 'c1').ok, true);

    const seenModifiers: string[] = [];
    for (let r = 1; r <= 8; r++) {
      const view = rm.getStateView(roomCode, 'c1')!;
      const drawerId = view.drawerId!;
      const guesserId = view.guesserId!;
      const mod = view.chaosModifier!;
      assert.ok(mod);
      if (r > 1) {
        assert.notEqual(
          mod,
          seenModifiers[seenModifiers.length - 1],
          'Chaos modifier should not repeat immediately'
        );
      }
      seenModifiers.push(mod);

      const word = rm.getStateView(roomCode, drawerId)!.wordChoices![0];
      assert.equal(rm.pickWord(roomCode, drawerId, word.normalized).ok, true);

      const drawingView = rm.getStateView(roomCode, drawerId)!;
      if (mod === 'speed_turbo') {
        assert.equal(drawingView.activeTurnDurationSec, 30);
      } else {
        assert.equal(drawingView.activeTurnDurationSec, 60);
      }

      if (mod === 'giant_brush') {
        assert.equal(
          rm.commitOperation(roomCode, drawerId, {
            id: `g-fill-${r}`,
            type: 'fill',
            x: 10,
            y: 10,
            color: '#FF4D6D',
          }).ok,
          false
        );
        const strokeRes = rm.commitOperation(roomCode, drawerId, {
          id: `g-stroke-${r}`,
          type: 'stroke',
          tool: 'pen',
          color: '#111827',
          size: 4,
          points: [{ x: 10, y: 10 }],
          seed: 1,
        });
        assert.equal(strokeRes.ok, true);
        if (strokeRes.ok && strokeRes.operation.type === 'stroke') {
          assert.equal(strokeRes.operation.size, 32);
        }
      } else if (mod === 'two_colors') {
        assert.equal(drawingView.chaosColors.length, 2);
        assert.equal(drawingView.chaosColors.includes('#FFFFFF'), false);
        const twoRes = rm.commitOperation(roomCode, drawerId, {
          id: `tc-stroke-${r}`,
          type: 'stroke',
          tool: 'pen',
          color: '#FFFFFF',
          size: 6,
          points: [{ x: 10, y: 10 }],
          seed: 1,
        });
        assert.equal(twoRes.ok, true);
        if (twoRes.ok && twoRes.operation.type === 'stroke') {
          assert.equal(twoRes.operation.color, drawingView.chaosColors[0]);
        }
      } else if (mod === 'no_eraser') {
        assert.equal(
          rm.commitOperation(roomCode, drawerId, {
            id: `ne-eraser-${r}`,
            type: 'stroke',
            tool: 'eraser',
            color: '#FFFFFF',
            size: 10,
            points: [{ x: 10, y: 10 }],
            seed: 1,
          }).ok,
          false
        );
        assert.equal(rm.undo(roomCode, drawerId).ok, false);
      }

      assert.equal(rm.submitGuess(roomCode, guesserId, word.normalized).ok, true);
      const endView = rm.getStateView(roomCode, drawerId)!;
      assert.equal(endView.lastRoundResult?.chaosModifier, mod);

      if (r < 8) {
        assert.equal(rm.advanceRound(roomCode, drawerId).ok, true);
      }
    }

    // All 7 modifiers appeared at least once across 8 rounds
    assert.equal(new Set(seenModifiers).size, 7);
  } finally {
    rm.dispose();
  }
});

test('WORD_BANK has zero duplicates, valid words, long 10-12 letter words, and populated themes', () => {
  for (const lang of ['es', 'en'] as const) {
    const seen = new Set<string>();
    const catCounts = new Map<string, { easy: number; hard: number }>();
    let len10Plus = 0;
    let len11Plus = 0;

    for (const difficulty of ['easy', 'hard'] as const) {
      for (const entry of WORD_BANK[lang][difficulty]) {
        const validation = validateWordInput({
          word: entry.word,
          category: entry.category,
          language: lang,
          difficulty,
        });
        assert.equal(
          validation.ok,
          true,
          `Invalid word ${entry.word} (${lang}/${difficulty})`
        );
        assert.equal(
          seen.has(entry.normalized),
          false,
          `Duplicate word ${entry.normalized} in ${lang}`
        );
        seen.add(entry.normalized);
        if (entry.normalized.length >= 10) len10Plus += 1;
        if (entry.normalized.length >= 11) len11Plus += 1;

        const c = catCounts.get(entry.category) ?? { easy: 0, hard: 0 };
        c[difficulty] += 1;
        catCounts.set(entry.category, c);
      }
    }

    assert.ok(len10Plus >= 100, `Expected >= 100 words of 10+ letters in ${lang}, got ${len10Plus}`);
    assert.ok(len11Plus >= 30, `Expected >= 30 words of 11+ letters in ${lang}, got ${len11Plus}`);

    for (const [cat, counts] of catCounts.entries()) {
      assert.ok(
        counts.easy + counts.hard >= 28,
        `Category ${cat} in ${lang} has only ${counts.easy + counts.hard} words`
      );
      assert.ok(counts.easy >= 6, `Category ${cat} easy count too low in ${lang}`);
      assert.ok(counts.hard >= 10, `Category ${cat} hard count too low in ${lang}`);
    }

    const requiredCats =
      lang === 'es'
        ? ['Anime', 'Cine', 'Series', 'Ciberseguridad']
        : ['Anime', 'Movies', 'Series', 'Cybersecurity'];
    for (const cat of requiredCats) {
      assert.ok(catCounts.has(cat), `Missing category ${cat} in ${lang}`);
    }
  }
});

test('Team Battle relay broadcasts state, live strokes, watcher counts and ends cleanly', async () => {
  const { server, io, roomManager } = createDrawServer({});
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const port = (server.address() as AddressInfo).port;
  const url = `http://localhost:${port}`;
  const host: Socket = ioClient(url, { transports: ['websocket'] });
  const viewer: Socket = ioClient(url, { transports: ['websocket'] });
  const connect = (sock: Socket) =>
    new Promise<void>((resolve) => sock.once('connect', () => resolve()));
  const emitAck = <T = undefined>(
    sock: Socket,
    event: string,
    payload?: unknown
  ) =>
    new Promise<AckResult<T>>((resolve) => {
      if (payload === undefined) {
        sock.emit(event, (res: AckResult<T>) => resolve(res));
      } else {
        sock.emit(event, payload, (res: AckResult<T>) => resolve(res));
      }
    });
  const waitFor = async (predicate: () => boolean) => {
    const start = Date.now();
    while (!predicate()) {
      if (Date.now() - start > 2000) throw new Error('waitFor timeout');
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  };

  try {
    await Promise.all([connect(host), connect(viewer)]);
    const created = await emitAck<{ code: string }>(host, 'teambattle:create');
    assert.equal(created.ok, true);
    const code = created.data!.code;
    assert.equal(code.length, 6);

    let watcherCount = -1;
    let lastState: unknown = null;
    let lastLive: { stroke?: { id?: string } } | null = null;
    let ended = false;
    host.on('teambattle:watchers', (payload: { code: string; count: number }) => {
      if (payload.code === code) watcherCount = payload.count;
    });
    viewer.on('teambattle:state', (snapshot: unknown) => {
      lastState = snapshot;
    });
    viewer.on('teambattle:live', (payload: { stroke?: { id?: string } }) => {
      lastLive = payload;
    });
    viewer.on('teambattle:ended', () => {
      ended = true;
    });

    const lookup = await emitAck<{ exists: boolean }>(viewer, 'teambattle:lookup', {
      code,
    });
    assert.equal(lookup.ok, true);
    assert.equal(lookup.data?.exists, true);
    const missingLookup = await emitAck<{ exists: boolean }>(
      viewer,
      'teambattle:lookup',
      { code: 'ZZZZZZ' }
    );
    assert.equal(missingLookup.ok, true);
    assert.equal(missingLookup.data?.exists, false);

    const snapshot = { phase: 'drawing', marker: 'safe' };
    assert.equal(
      (await emitAck(host, 'teambattle:host_state', { code, snapshot })).ok,
      true
    );
    assert.equal((await emitAck(viewer, 'teambattle:watch', { code })).ok, true);
    await waitFor(() => lastState !== null && watcherCount === 1);
    assert.deepEqual(lastState, snapshot);

    assert.equal(
      (
        await emitAck(host, 'teambattle:host_live', {
          code,
          stroke: { id: 's1' },
        })
      ).ok,
      true
    );
    await waitFor(() => lastLive?.stroke?.id === 's1');

    assert.equal(
      (await emitAck(host, 'teambattle:host_close', { code })).ok,
      true
    );
    await waitFor(() => ended);

    const lateViewer: Socket = ioClient(url, { transports: ['websocket'] });
    await connect(lateViewer);
    const lateWatch = await emitAck(lateViewer, 'teambattle:watch', { code });
    assert.equal(lateWatch.ok, false);
    lateViewer.disconnect();
  } finally {
    host.disconnect();
    viewer.disconnect();
    roomManager.dispose();
    await new Promise<void>((resolve) => io.close(() => resolve()));
  }
});

test('Public matchmaking pairs two random players into a classic match with no spectators', async () => {
  const logStore = new AuthStore(':memory:');
  const { server, io, roomManager } = createDrawServer({ authStore: logStore });
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const port = (server.address() as AddressInfo).port;
  const url = `http://localhost:${port}`;
  const p1: Socket = ioClient(url, { transports: ['websocket'] });
  const p2: Socket = ioClient(url, { transports: ['websocket'] });
  const p3: Socket = ioClient(url, { transports: ['websocket'] });
  const connect = (sock: Socket) =>
    new Promise<void>((resolve) => sock.once('connect', () => resolve()));
  const emitAck = <T = undefined>(sock: Socket, event: string, payload?: unknown) =>
    new Promise<AckResult<T>>((resolve) => {
      if (payload === undefined) {
        sock.emit(event, (res: AckResult<T>) => resolve(res));
      } else {
        sock.emit(event, payload, (res: AckResult<T>) => resolve(res));
      }
    });
  const waitFor = async (predicate: () => boolean) => {
    const start = Date.now();
    while (!predicate()) {
      if (Date.now() - start > 2000) throw new Error('waitFor timeout');
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  };

  try {
    await Promise.all([connect(p1), connect(p2), connect(p3)]);

    let p1MatchedCode = '';
    let p1State: RoomStateView | null = null;
    let p2State: RoomStateView | null = null;
    p1.on('matchmaking:matched', (payload: { roomCode?: string }) => {
      p1MatchedCode = payload.roomCode ?? '';
    });
    p1.on('room:state', (state: RoomStateView) => {
      p1State = state;
    });
    p2.on('room:state', (state: RoomStateView) => {
      p2State = state;
    });

    const first = await emitAck<{
      status: 'waiting' | 'matched';
      roomCode?: string;
    }>(p1, 'matchmaking:join', {
      playerToken: 'public-a',
      nickname: 'Ana',
      avatarColor: '#FF4D6D',
    });
    assert.equal(first.ok, true);
    assert.equal(first.data?.status, 'waiting');
    const firstLogs = logStore.listMatchmakingLogs();
    assert.equal(firstLogs.length, 1);
    assert.equal(firstLogs[0].nickname, 'Ana');
    assert.equal(firstLogs[0].matched, false);

    const updated = await emitAck(p1, 'matchmaking:update', {
      nickname: 'Ana Actualizada',
    });
    assert.equal(updated.ok, true);

    const second = await emitAck<{
      status: 'waiting' | 'matched';
      roomCode?: string;
    }>(p2, 'matchmaking:join', {
      playerToken: 'public-b',
      nickname: 'Luis',
      avatarColor: '#3A86FF',
    });
    assert.equal(second.ok, true);
    assert.equal(second.data?.status, 'matched');
    const roomCode = second.data!.roomCode!;
    assert.ok(roomCode);
    const matchedLogs = logStore.listMatchmakingLogs();
    assert.equal(matchedLogs.length, 2);
    assert.equal(matchedLogs.every((entry) => entry.matched), true);
    assert.deepEqual(
      matchedLogs.map((entry) => entry.nickname).sort(),
      ['Ana', 'Luis']
    );

    await waitFor(
      () =>
        p1MatchedCode === roomCode &&
        p1State?.roomCode === roomCode &&
        p2State?.roomCode === roomCode
    );
    assert.equal(p1State!.isPublicMatch, true);
    assert.equal(p2State!.isPublicMatch, true);
    assert.equal(p1State!.phase, 'choosing_word');
    assert.equal(p1State!.players.length, 2);
    assert.equal(p1State!.settings.gameMode, 'classic');
    assert.equal(
      p1State!.players.some((player) => player.nickname === 'Ana Actualizada'),
      true
    );

    const spectateAttempt = await emitAck(p3, 'room:join', {
      roomCode,
      playerToken: 'public-intruder',
      nickname: 'Intruso',
      asSpectator: true,
    });
    assert.equal(spectateAttempt.ok, false);
    const joinAttempt = await emitAck(p3, 'room:join', {
      roomCode,
      playerToken: 'public-intruder',
      nickname: 'Intruso',
      asSpectator: false,
    });
    assert.equal(joinAttempt.ok, false);

    const waiting3 = await emitAck<{ status: 'waiting' | 'matched' }>(
      p3,
      'matchmaking:join',
      { playerToken: 'public-c', nickname: 'Sofi', avatarColor: '#06D6A0' }
    );
    assert.equal(waiting3.ok, true);
    assert.equal(waiting3.data?.status, 'waiting');
    assert.equal((await emitAck(p3, 'matchmaking:cancel')).ok, true);
    const cancelledLogs = logStore.listMatchmakingLogs();
    assert.equal(cancelledLogs.length, 3);
    const sofiLog = cancelledLogs.find((entry) => entry.nickname === 'Sofi');
    assert.equal(sofiLog?.matched, false);
  } finally {
    p1.disconnect();
    p2.disconnect();
    p3.disconnect();
    roomManager.dispose();
    logStore.close();
    await new Promise<void>((resolve) => io.close(() => resolve()));
  }
});

test('Public match rematch requires explicit opponent acceptance', () => {
  const rm = new RoomManager({
    wordPickDurationMs: 60_000,
    roundAutoAdvanceMs: 60_000,
    rematchDelayMs: 0,
  });

  try {
    const { roomCode } = rm.createRoom(
      'public-a',
      'Ana',
      '#FF4D6D',
      undefined,
      true
    );
    assert.equal(
      rm.joinRoom(roomCode, 'public-b', 'Luis', '#3A86FF', {
        allowPublicMatch: true,
      }).ok,
      true
    );
    assert.equal(
      rm.updateSettings(roomCode, 'public-a', { totalRounds: 4 }).ok,
      true
    );
    assert.equal(rm.startGame(roomCode, 'public-a').ok, true);

    for (let round = 1; round <= 4; round++) {
      const view = rm.getStateView(roomCode, 'public-a')!;
      const drawerId = view.drawerId!;
      const guesserId = view.guesserId!;
      const drawerView = rm.getStateView(roomCode, drawerId)!;
      const chosen = drawerView.wordChoices![0];
      assert.equal(rm.pickWord(roomCode, drawerId, chosen.normalized).ok, true);
      assert.equal(rm.giveUp(roomCode, guesserId).ok, true);
      assert.equal(rm.advanceRound(roomCode, drawerId).ok, true);
    }

    assert.equal(rm.getStateView(roomCode, 'public-a')!.phase, 'game_over');
    // Public rooms cannot start a rematch instantly
    assert.equal(rm.rematch(roomCode, 'public-a').ok, false);

    assert.equal(rm.requestRematch(roomCode, 'public-a').ok, true);
    assert.equal(
      rm.getStateView(roomCode, 'public-b')!.rematchRequest?.requesterId,
      'public-a'
    );
    assert.equal(rm.rematch(roomCode, 'public-b').ok, false);
    assert.equal(rm.respondRematch(roomCode, 'public-a', true).ok, false);

    const rejected = rm.respondRematch(roomCode, 'public-b', false);
    assert.equal(rejected.ok, true);
    if (rejected.ok) assert.equal(rejected.accepted, false);
    assert.equal(rm.getStateView(roomCode, 'public-a')!.phase, 'game_over');
    assert.equal(rm.getStateView(roomCode, 'public-a')!.rematchRequest, null);

    assert.equal(rm.requestRematch(roomCode, 'public-b').ok, true);
    const accepted = rm.respondRematch(roomCode, 'public-a', true);
    assert.equal(accepted.ok, true);
    if (accepted.ok) assert.equal(accepted.accepted, true);
    const restarted = rm.getStateView(roomCode, 'public-a')!;
    assert.equal(restarted.phase, 'choosing_word');
    assert.equal(restarted.rematchRequest, null);
  } finally {
    rm.dispose();
  }
});

test('Public match notifies abandonment on disconnect or leave and clears on reconnect', () => {
  const rm = new RoomManager({
    wordPickDurationMs: 60_000,
    roundAutoAdvanceMs: 60_000,
    rematchDelayMs: 0,
  });

  try {
    const { roomCode } = rm.createRoom(
      'public-a',
      'Ana',
      '#FF4D6D',
      undefined,
      true
    );
    assert.equal(
      rm.joinRoom(roomCode, 'public-b', 'Luis', '#3A86FF', {
        allowPublicMatch: true,
      }).ok,
      true
    );
    assert.equal(rm.startGame(roomCode, 'public-a').ok, true);

    rm.markDisconnected(roomCode, 'public-b');
    const afterDisconnect = rm.getStateView(roomCode, 'public-a')!;
    assert.equal(afterDisconnect.publicMatchAbandoned?.playerId, 'public-b');
    assert.equal(afterDisconnect.publicMatchAbandoned?.nickname, 'Luis');

    const reconnected = rm.joinRoom(roomCode, 'public-b', 'Luis');
    assert.equal(reconnected.ok, true);
    assert.equal(
      rm.getStateView(roomCode, 'public-a')!.publicMatchAbandoned,
      null
    );

    rm.leaveRoom(roomCode, 'public-b');
    const afterLeave = rm.getStateView(roomCode, 'public-a')!;
    assert.equal(afterLeave.publicMatchAbandoned?.playerId, 'public-b');
    assert.equal(afterLeave.publicMatchAbandoned?.nickname, 'Luis');
  } finally {
    rm.dispose();
  }
});

test('AuthStore persists Google users and accumulates match statistics', () => {
  const store = new AuthStore(':memory:');
  try {
    const created = store.upsertGoogleUser({
      sub: 'google-sub-1',
      email: 'ana@example.com',
      name: 'Ana',
      picture: 'https://lh3.googleusercontent.com/a/photo',
    });
    assert.equal(created.email, 'ana@example.com');
    assert.equal(created.stats.matchesPlayed, 0);

    const updated = store.upsertGoogleUser({
      sub: 'google-sub-1',
      email: 'ana2@example.com',
      name: 'Ana Actualizada',
      picture: null,
    });
    assert.equal(updated.id, created.id);
    assert.equal(updated.name, 'Ana Actualizada');
    assert.equal(updated.pictureUrl, null);

    store.recordMatchForUser(created.id, 'win', {
      points: 420,
      correctGuesses: 3,
      timesDrawing: 2,
    });
    store.recordMatchForUser(created.id, 'win', {
      points: 300,
      correctGuesses: 1,
      timesDrawing: 1,
    });
    store.recordMatchForUser(created.id, 'loss', {
      points: 100,
      correctGuesses: 0,
      timesDrawing: 2,
    });

    const stats = store.getUserById(created.id)!.stats;
    assert.equal(stats.matchesPlayed, 3);
    assert.equal(stats.wins, 2);
    assert.equal(stats.losses, 1);
    assert.equal(stats.draws, 0);
    assert.equal(stats.totalPoints, 820);
    assert.equal(stats.correctGuesses, 4);
    assert.equal(stats.timesDrawing, 5);
    assert.equal(stats.currentStreak, 0);
    assert.equal(stats.maxStreak, 2);

    const logA = store.createMatchmakingLog('Ana', 1000);
    const logB = store.createMatchmakingLog('Luis', 2000);
    store.markMatchmakingLogMatched(logB);
    const logs = store.listMatchmakingLogs();
    assert.equal(logs.length, 2);
    assert.equal(logs[0].nickname, 'Luis');
    assert.equal(logs[0].matched, true);
    assert.equal(logs[1].nickname, 'Ana');
    assert.equal(logs[1].matched, false);
    assert.equal(store.listMatchmakingLogs(1).length, 1);
    assert.ok(logA > 0);
  } finally {
    store.close();
  }
});

test('GoogleAuthService validates signed session cookies and Google avatars', () => {
  const service = new GoogleAuthService({
    clientId: 'client-id',
    clientSecret: 'client-secret',
    redirectUri: 'http://localhost:8088/api/auth/google/callback',
    sessionSecret: 'test-session-secret',
  });
  assert.equal(service.isConfigured(), true);
  assert.equal(service.getUserIdFromCookieHeader(undefined), null);
  assert.deepEqual(parseCookieHeader('a=1; b=hola%20mundo'), {
    a: '1',
    b: 'hola mundo',
  });

  const googleAvatar = sanitizeAvatar({
    mode: 'google',
    photoUrl: 'https://lh3.googleusercontent.com/a/photo',
  });
  assert.equal(googleAvatar.mode, 'google');
  assert.equal(
    googleAvatar.photoUrl,
    'https://lh3.googleusercontent.com/a/photo'
  );
  const badAvatar = sanitizeAvatar({
    mode: 'google',
    photoUrl: 'javascript:alert(1)',
  });
  assert.equal(badAvatar.mode, 'initial');
});

test('RoomManager uses host custom words, hides list from non-hosts, and sanitizes input', () => {
  const rm = new RoomManager({
    wordPickDurationMs: 60_000,
    roundAutoAdvanceMs: 60_000,
  });

  try {
    const { roomCode } = rm.createRoom('p1', 'Ana');
    assert.equal(rm.joinRoom(roomCode, 'p2', 'Luis').ok, true);

    assert.equal(rm.updateSettings(roomCode, 'p2', { customWords: ['Jefe', 'Café'] }).ok, false);

    assert.equal(
      rm.updateSettings(roomCode, 'p1', {
        customWords: ['Jefe', 'jefe', 'Café', 'x', 'Impresora', '123', 'Reunión de equipo largo muy'],
      }).ok,
      true
    );
    const host = rm.getStateView(roomCode, 'p1')!;
    assert.deepEqual(host.settings.customWords, ['JEFE', 'CAFÉ', 'IMPRESORA']);
    assert.equal(host.settings.customWordsCount, 3);
    const guest = rm.getStateView(roomCode, 'p2')!;
    assert.deepEqual(guest.settings.customWords, []);
    assert.equal(guest.settings.customWordsCount, 3);

    assert.equal(rm.startGame(roomCode, 'p1').ok, true);
    const choices = rm.getStateView(roomCode, rm.getStateView(roomCode, 'p1')!.drawerId ? 'p1' : 'p1')!.wordChoices;
    const drawerView = [rm.getStateView(roomCode, 'p1')!, rm.getStateView(roomCode, 'p2')!].find(
      (v) => v.wordChoices && v.wordChoices.length === 2
    )!;
    assert.ok(choices !== undefined);
    for (const w of drawerView.wordChoices!) {
      assert.equal(w.category, 'Personalizada');
      assert.ok(['JEFE', 'CAFÉ', 'IMPRESORA'].includes(w.word));
    }
    assert.notEqual(drawerView.wordChoices![0].normalized, drawerView.wordChoices![1].normalized);
  } finally {
    rm.dispose?.();
  }
});
