import http from 'node:http';
import crypto from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import { Server, Socket } from 'socket.io';
import {
  AckResult,
  ClearPayload,
  DrawCommitData,
  DrawOperation,
  FillPayload,
  PlayerAvatar,
  RoomMemberRole,
  RoomSettings,
  RoomStatePatch,
  StrokeCommitPayload,
  StrokePointsPayload,
  StrokeStartPayload,
} from '@drawsomething/shared';
import { RoomManager, RoomManagerOptions } from './roomManager.js';
import { AdminAuth } from './adminAuth.js';
import { createAdminRouter } from './adminRoutes.js';
import { WordStore } from './wordStore.js';
import { AuthStore } from './authStore.js';
import { GoogleAuthService } from './googleAuth.js';

interface SocketMeta {
  roomCode: string;
  playerToken: string;
}

export interface CreateDrawServerOptions extends RoomManagerOptions {
  wordsFilePath?: string | null;
  adminEmail?: string;
  databasePath?: string | null;
  authStore?: AuthStore | null;
  googleClientId?: string;
  googleClientSecret?: string;
  googleRedirectUri?: string;
  authSessionSecret?: string;
  googleFetchImpl?: typeof fetch;
}

export function createDrawServer(options: CreateDrawServerOptions = {}) {
  const app = express();
  if (process.env.TRUST_PROXY === 'true' || process.env.TRUST_PROXY === '1') {
    app.set('trust proxy', 1);
  }
  app.use(cors());
  app.use(express.json());

  const wordStore =
    options.wordStore ?? new WordStore({ filePath: options.wordsFilePath });
  const ownedAuthStore =
    options.authStore === undefined && options.databasePath
      ? new AuthStore(options.databasePath)
      : null;
  const authStore =
    options.authStore !== undefined ? options.authStore : ownedAuthStore;
  const adminEmail = options.adminEmail ?? process.env.ADMIN_EMAIL;
  const googleAuth = new GoogleAuthService({
    clientId: options.googleClientId,
    clientSecret: options.googleClientSecret,
    redirectUri: options.googleRedirectUri,
    sessionSecret: options.authSessionSecret,
    adminEmail,
    fetchImpl: options.googleFetchImpl,
  });
  const adminAuth = new AdminAuth({
    adminEmail,
    authStore,
    googleAuth,
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.use('/api/admin', createAdminRouter(wordStore, adminAuth));
  app.use('/api/auth', googleAuth.createRouter(authStore));
  app.use('/api', (_req, res) => {
    res.status(404).json({ ok: false, error: 'Endpoint no encontrado.' });
  });

  const server = http.createServer(app);
  const io = new Server(server, {
    cors: {
      origin: '*',
      methods: ['GET', 'POST'],
    },
    maxHttpBufferSize: 5e6,
    connectionStateRecovery: {
      maxDisconnectionDuration: 2 * 60 * 1000,
      skipMiddlewares: true,
    },
  });

  const socketMetaById = new Map<string, SocketMeta>();
  const socketsByPlayerKey = new Map<string, Set<string>>();
  const playerRoomUserIds = new Map<string, number>();

  // Lightweight relay for local Team Battle broadcasts to spectators / TV.
  interface TeamBattleBroadcastSession {
    code: string;
    hostSocketId: string;
    snapshot: unknown;
    liveStroke: unknown;
    watchers: Set<string>;
  }
  const teamBattleSessions = new Map<string, TeamBattleBroadcastSession>();
  const teamBattleHostBySocket = new Map<string, string>();
  const TB_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const createTeamBattleCode = (): string => {
    for (let attempt = 0; attempt < 30; attempt++) {
      let code = '';
      for (let i = 0; i < 6; i++) {
        code += TB_CODE_CHARS[crypto.randomInt(0, TB_CODE_CHARS.length)];
      }
      if (!teamBattleSessions.has(code)) return code;
    }
    return `TB${Date.now().toString(36).toUpperCase().slice(-4)}`;
  };
  const tbRoom = (code: string) => `teambattle:${code}`;
  const emitTeamBattleWatcherCount = (session: TeamBattleBroadcastSession) => {
    io.to(session.hostSocketId).emit('teambattle:watchers', {
      code: session.code,
      count: session.watchers.size,
    });
  };
  const closeTeamBattleSession = (code: string): void => {
    const session = teamBattleSessions.get(code);
    if (!session) return;
    io.to(tbRoom(code)).emit('teambattle:ended', { code });
    io.in(tbRoom(code)).socketsLeave(tbRoom(code));
    teamBattleSessions.delete(code);
    if (teamBattleHostBySocket.get(session.hostSocketId) === code) {
      teamBattleHostBySocket.delete(session.hostSocketId);
    }
  };

  interface MatchmakingEntry {
    socketId: string;
    playerToken: string;
    nickname: string;
    avatarColor?: string;
    avatar?: PlayerAvatar;
  }
  const matchmakingQueue: MatchmakingEntry[] = [];
  const removeFromMatchmakingQueue = (socketId: string): boolean => {
    const idx = matchmakingQueue.findIndex((entry) => entry.socketId === socketId);
    if (idx === -1) return false;
    matchmakingQueue.splice(idx, 1);
    return true;
  };

  const playerKey = (roomCode: string, token: string) => `${roomCode}:${token}`;

  let roomManager: RoomManager;

  const ROOM_STATE_MIN_INTERVAL_MS = 40;
  const pendingRoomBroadcasts = new Map<
    string,
    {
      timer: ReturnType<typeof setTimeout> | null;
      lastSentAt: number;
    }
  >();

  const emitRoomState = (roomCode: string) => {
    const tokens = roomManager.getRoomMemberTokens(roomCode);
    for (const token of tokens) {
      const view = roomManager.getStateView(roomCode, token);
      if (!view) continue;
      const socketIds = socketsByPlayerKey.get(playerKey(roomCode, token));
      if (!socketIds) continue;
      for (const sid of socketIds) {
        io.to(sid).emit('room:state', view);
      }
    }
  };

  const broadcastRoomState = (roomCode: string) => {
    const now = Date.now();
    let entry = pendingRoomBroadcasts.get(roomCode);
    if (!entry) {
      entry = { timer: null, lastSentAt: 0 };
      pendingRoomBroadcasts.set(roomCode, entry);
    }

    if (!entry.timer && now - entry.lastSentAt >= ROOM_STATE_MIN_INTERVAL_MS) {
      emitRoomState(roomCode);
      entry.lastSentAt = Date.now();
      return;
    }

    // Coalesce rapid bursts (chat, guesses, sequential actions) into one
    // trailing broadcast so every client still receives the latest state.
    if (entry.timer) return;
    const delay = Math.max(0, ROOM_STATE_MIN_INTERVAL_MS - (now - entry.lastSentAt));
    entry.timer = setTimeout(() => {
      const current = pendingRoomBroadcasts.get(roomCode);
      if (!current) return;
      current.timer = null;
      emitRoomState(roomCode);
      current.lastSentAt = Date.now();
      if (roomManager.getRoomMemberTokens(roomCode).length === 0) {
        pendingRoomBroadcasts.delete(roomCode);
      }
    }, delay);
  };

  server.on('close', () => {
    for (const entry of pendingRoomBroadcasts.values()) {
      if (entry.timer) clearTimeout(entry.timer);
    }
    pendingRoomBroadcasts.clear();
    teamBattleSessions.clear();
    teamBattleHostBySocket.clear();
    matchmakingQueue.length = 0;
    playerRoomUserIds.clear();
    if (ownedAuthStore) {
      ownedAuthStore.close();
    }
  });

  roomManager = new RoomManager({
    ...options,
    wordStore,
    onRoomUpdated: (roomCode) => {
      broadcastRoomState(roomCode);
    },
    onGameFinished: (summary) => {
      if (!authStore || summary.players.length === 0) return;
      const maxScore = Math.max(...summary.players.map((p) => p.score));
      const topPlayers = summary.players.filter((p) => p.score === maxScore);
      for (const player of summary.players) {
        const userId = playerRoomUserIds.get(
          playerKey(summary.roomCode, player.token)
        );
        if (!userId) continue;
        const outcome: 'win' | 'draw' | 'loss' =
          topPlayers.length === 1
            ? player.score === maxScore
              ? 'win'
              : 'loss'
            : player.score === maxScore
              ? 'draw'
              : 'loss';
        let correctGuesses = 0;
        let timesDrawing = 0;
        for (const round of summary.rounds) {
          if (
            round.drawerId === player.token ||
            round.coDrawerId === player.token
          ) {
            timesDrawing += 1;
          }
          for (const guess of round.guesses) {
            if (guess.playerId === player.token && guess.guessed) {
              correctGuesses += 1;
            }
          }
        }
        authStore.recordMatchForUser(userId, outcome, {
          points: player.score,
          correctGuesses,
          timesDrawing,
        });
      }
    },
  });

  const bindSocketToRoom = (
    socket: Socket,
    roomCode: string,
    playerToken: string
  ) => {
    const prev = socketMetaById.get(socket.id);
    if (prev) {
      socket.leave(prev.roomCode);
      const prevSet = socketsByPlayerKey.get(
        playerKey(prev.roomCode, prev.playerToken)
      );
      prevSet?.delete(socket.id);
    }

    socketMetaById.set(socket.id, { roomCode, playerToken });
    socket.join(roomCode);
    const key = playerKey(roomCode, playerToken);
    const authUserId = googleAuth.getUserIdFromCookieHeader(
      socket.handshake.headers.cookie
    );
    if (authUserId) {
      playerRoomUserIds.set(key, authUserId);
    } else {
      playerRoomUserIds.delete(key);
    }
    let set = socketsByPlayerKey.get(key);
    if (!set) {
      set = new Set();
      socketsByPlayerKey.set(key, set);
    }
    set.add(socket.id);
  };

  const unbindSocket = (socket: Socket) => {
    const meta = socketMetaById.get(socket.id);
    if (!meta) return null;
    socketMetaById.delete(socket.id);
    socket.leave(meta.roomCode);
    const key = playerKey(meta.roomCode, meta.playerToken);
    const set = socketsByPlayerKey.get(key);
    if (set) {
      set.delete(socket.id);
      if (set.size === 0) {
        socketsByPlayerKey.delete(key);
      }
    }
    return meta;
  };

  io.on('connection', (socket) => {
    // --- Team Battle (local mode) spectator / TV relay ---
    socket.on('teambattle:create', (ack?: (res: AckResult<{ code: string }>) => void) => {
      const previousCode = teamBattleHostBySocket.get(socket.id);
      if (previousCode) closeTeamBattleSession(previousCode);
      const code = createTeamBattleCode();
      const session: TeamBattleBroadcastSession = {
        code,
        hostSocketId: socket.id,
        snapshot: null,
        liveStroke: null,
        watchers: new Set(),
      };
      teamBattleSessions.set(code, session);
      teamBattleHostBySocket.set(socket.id, code);
      ack?.({ ok: true, data: { code } });
    });

    socket.on(
      'teambattle:host_state',
      (payload: { code?: string; snapshot?: unknown }, ack?: (res: AckResult) => void) => {
        const code = (payload?.code ?? '').trim().toUpperCase();
        const session = teamBattleSessions.get(code);
        if (!session || session.hostSocketId !== socket.id) {
          ack?.({ ok: false, error: 'Sesión de transmisión inválida.' });
          return;
        }
        session.snapshot = payload?.snapshot ?? null;
        io.to(tbRoom(code)).emit('teambattle:state', session.snapshot);
        ack?.({ ok: true });
      }
    );

    socket.on(
      'teambattle:host_live',
      (payload: { code?: string; stroke?: unknown }, ack?: (res: AckResult) => void) => {
        const code = (payload?.code ?? '').trim().toUpperCase();
        const session = teamBattleSessions.get(code);
        if (!session || session.hostSocketId !== socket.id) {
          ack?.({ ok: false, error: 'Sesión de transmisión inválida.' });
          return;
        }
        session.liveStroke = payload?.stroke ?? null;
        io.to(tbRoom(code)).emit('teambattle:live', { stroke: session.liveStroke });
        ack?.({ ok: true });
      }
    );

    socket.on(
      'teambattle:host_close',
      (payload: { code?: string }, ack?: (res: AckResult) => void) => {
        const code = (payload?.code ?? '').trim().toUpperCase();
        const session = teamBattleSessions.get(code);
        if (!session || session.hostSocketId !== socket.id) {
          ack?.({ ok: false, error: 'Sesión de transmisión inválida.' });
          return;
        }
        closeTeamBattleSession(code);
        ack?.({ ok: true });
      }
    );

    socket.on(
      'teambattle:lookup',
      (
        payload: { code?: string },
        ack?: (res: AckResult<{ exists: boolean }>) => void
      ) => {
        const code = (payload?.code ?? '').trim().toUpperCase();
        ack?.({ ok: true, data: { exists: teamBattleSessions.has(code) } });
      }
    );

    socket.on(
      'teambattle:watch',
      (payload: { code?: string }, ack?: (res: AckResult) => void) => {
        const code = (payload?.code ?? '').trim().toUpperCase();
        const session = teamBattleSessions.get(code);
        if (!session) {
          ack?.({ ok: false, error: 'Transmisión no encontrada o ya finalizada.' });
          return;
        }
        socket.join(tbRoom(code));
        session.watchers.add(socket.id);
        ack?.({ ok: true });
        if (session.snapshot !== null) {
          socket.emit('teambattle:state', session.snapshot);
        }
        if (session.liveStroke !== null) {
          socket.emit('teambattle:live', { stroke: session.liveStroke });
        }
        emitTeamBattleWatcherCount(session);
      }
    );

    socket.on(
      'teambattle:unwatch',
      (payload: { code?: string }, ack?: (res: AckResult) => void) => {
        const code = (payload?.code ?? '').trim().toUpperCase();
        const session = teamBattleSessions.get(code);
        if (session && session.watchers.delete(socket.id)) {
          socket.leave(tbRoom(code));
          emitTeamBattleWatcherCount(session);
        }
        ack?.({ ok: true });
      }
    );

    socket.on(
      'matchmaking:join',
      (
        payload: {
          playerToken?: string;
          nickname?: string;
          avatarColor?: string;
          avatar?: PlayerAvatar;
        },
        ack?: (
          res: AckResult<{
            status: 'waiting' | 'matched';
            roomCode?: string;
            waitingCount?: number;
          }>
        ) => void
      ) => {
        const playerToken = (payload?.playerToken ?? '').trim();
        if (!playerToken) {
          ack?.({ ok: false, error: 'Token de jugador requerido.' });
          return;
        }
        if (socketMetaById.has(socket.id)) {
          ack?.({ ok: false, error: 'Ya estás en una sala.' });
          return;
        }

        // Remove stale entries, previous searches from this socket/token, and
        // never match a player against themselves.
        for (let i = matchmakingQueue.length - 1; i >= 0; i--) {
          const entry = matchmakingQueue[i];
          if (
            entry.socketId === socket.id ||
            entry.playerToken === playerToken ||
            !io.sockets.sockets.has(entry.socketId)
          ) {
            matchmakingQueue.splice(i, 1);
          }
        }

        let opponent: MatchmakingEntry | undefined;
        while (matchmakingQueue.length > 0) {
          const candidate = matchmakingQueue.shift()!;
          const candidateSocket = io.sockets.sockets.get(candidate.socketId);
          if (!candidateSocket || candidate.playerToken === playerToken) continue;
          opponent = candidate;
          break;
        }

        if (!opponent) {
          matchmakingQueue.push({
            socketId: socket.id,
            playerToken,
            nickname: payload?.nickname ?? 'Jugador',
            avatarColor: payload?.avatarColor,
            avatar: payload?.avatar,
          });
          ack?.({
            ok: true,
            data: { status: 'waiting', waitingCount: matchmakingQueue.length },
          });
          return;
        }

        const opponentSocket = io.sockets.sockets.get(opponent.socketId);
        if (!opponentSocket) {
          matchmakingQueue.push({
            socketId: socket.id,
            playerToken,
            nickname: payload?.nickname ?? 'Jugador',
            avatarColor: payload?.avatarColor,
            avatar: payload?.avatar,
          });
          ack?.({
            ok: true,
            data: { status: 'waiting', waitingCount: matchmakingQueue.length },
          });
          return;
        }

        const { roomCode } = roomManager.createRoom(
          opponent.playerToken,
          opponent.nickname,
          opponent.avatarColor,
          opponent.avatar,
          true
        );
        const joinRes = roomManager.joinRoom(
          roomCode,
          playerToken,
          payload?.nickname ?? 'Jugador',
          payload?.avatarColor,
          { avatar: payload?.avatar, allowPublicMatch: true }
        );
        if (!joinRes.ok) {
          roomManager.leaveRoom(roomCode, opponent.playerToken);
          matchmakingQueue.unshift(opponent);
          ack?.({
            ok: false,
            error: joinRes.error ?? 'No se pudo crear la partida pública.',
          });
          return;
        }

        bindSocketToRoom(opponentSocket, roomCode, opponent.playerToken);
        bindSocketToRoom(socket, roomCode, playerToken);

        const startRes = roomManager.startGame(roomCode, opponent.playerToken);
        if (!startRes.ok) {
          roomManager.leaveRoom(roomCode, opponent.playerToken);
          roomManager.leaveRoom(roomCode, playerToken);
          ack?.({ ok: false, error: startRes.error });
          return;
        }

        opponentSocket.emit('matchmaking:matched', { roomCode });
        ack?.({ ok: true, data: { status: 'matched', roomCode } });
        broadcastRoomState(roomCode);
      }
    );

    socket.on(
      'matchmaking:update',
      (
        payload?: {
          nickname?: string;
          avatarColor?: string;
          avatar?: PlayerAvatar;
        },
        ack?: (res: AckResult) => void
      ) => {
        const entry = matchmakingQueue.find((item) => item.socketId === socket.id);
        if (!entry) {
          ack?.({ ok: false, error: 'Ya no estás en la cola de emparejamiento.' });
          return;
        }
        if (typeof payload?.nickname === 'string') {
          const clean = payload.nickname.trim().slice(0, 18);
          if (clean) entry.nickname = clean;
        }
        if (typeof payload?.avatarColor === 'string') {
          entry.avatarColor = payload.avatarColor;
        }
        if (payload?.avatar !== undefined) {
          entry.avatar = payload.avatar;
        }
        ack?.({ ok: true });
      }
    );

    socket.on('matchmaking:cancel', (ack?: (res: AckResult) => void) => {
      removeFromMatchmakingQueue(socket.id);
      ack?.({ ok: true });
    });

    socket.on(
      'room:create',
      (
        payload: {
          playerToken: string;
          nickname: string;
          avatarColor?: string;
          avatar?: PlayerAvatar;
        },
        ack?: (res: AckResult<{ roomCode: string }>) => void
      ) => {
        try {
          if (!payload?.playerToken) {
            ack?.({ ok: false, error: 'Token de jugador requerido.' });
            return;
          }
          const { roomCode } = roomManager.createRoom(
            payload.playerToken,
            payload.nickname ?? 'Jugador',
            payload.avatarColor,
            payload.avatar
          );
          bindSocketToRoom(socket, roomCode, payload.playerToken);
          broadcastRoomState(roomCode);
          ack?.({ ok: true, data: { roomCode } });
        } catch {
          ack?.({ ok: false, error: 'Error al crear la sala.' });
        }
      }
    );

    socket.on(
      'room:join',
      (
        payload: {
          roomCode: string;
          playerToken: string;
          nickname: string;
          avatarColor?: string;
          asSpectator?: boolean;
          avatar?: PlayerAvatar;
        },
        ack?: (
          res: AckResult<{
            roomCode: string;
            reconnected: boolean;
            role: RoomMemberRole;
          }>
        ) => void
      ) => {
        if (!payload?.roomCode || !payload?.playerToken) {
          ack?.({ ok: false, error: 'Código y token requeridos.' });
          return;
        }
        const res = roomManager.joinRoom(
          payload.roomCode,
          payload.playerToken,
          payload.nickname ?? 'Jugador',
          payload.avatarColor,
          {
            asSpectator: Boolean(payload.asSpectator),
            avatar: payload.avatar,
          }
        );
        if (!res.ok) {
          ack?.({
            ok: false,
            error: res.error,
            canSpectate: res.canSpectate,
          });
          return;
        }
        bindSocketToRoom(socket, res.roomCode, payload.playerToken);
        broadcastRoomState(res.roomCode);
        ack?.({
          ok: true,
          data: {
            roomCode: res.roomCode,
            reconnected: res.reconnected,
            role: res.role,
          },
        });
      }
    );

    socket.on(
      'room:switch_role',
      (
        payload: { targetRole: RoomMemberRole },
        ack?: (res: AckResult) => void
      ) => {
        const meta = socketMetaById.get(socket.id);
        if (!meta) return ack?.({ ok: false, error: 'No estás en una sala.' });
        const targetRole: RoomMemberRole =
          payload?.targetRole === 'spectator' ? 'spectator' : 'player';
        const res = roomManager.switchRole(
          meta.roomCode,
          meta.playerToken,
          targetRole
        );
        if (!res.ok) return ack?.({ ok: false, error: res.error });
        broadcastRoomState(meta.roomCode);
        ack?.({ ok: true });
      }
    );

    socket.on(
      'player:update_avatar',
      (
        payload: { avatarColor?: string; avatar?: PlayerAvatar },
        ack?: (res: AckResult) => void
      ) => {
        const meta = socketMetaById.get(socket.id);
        if (!meta) return ack?.({ ok: false, error: 'No estás en una sala.' });
        const res = roomManager.updateAvatar(meta.roomCode, meta.playerToken, {
          avatarColor: payload?.avatarColor,
          avatar: payload?.avatar,
        });
        if (!res.ok) return ack?.({ ok: false, error: res.error });
        broadcastRoomState(meta.roomCode);
        ack?.({ ok: true });
      }
    );

    socket.on('room:leave', (ack?: (res: AckResult) => void) => {
      const meta = unbindSocket(socket);
      if (!meta) {
        ack?.({ ok: true });
        return;
      }
      const { deleted } = roomManager.leaveRoom(meta.roomCode, meta.playerToken);
      if (!deleted) {
        broadcastRoomState(meta.roomCode);
      }
      ack?.({ ok: true });
    });

    socket.on(
      'room:sync',
      (
        payload?: { roomCode?: string; playerToken?: string; nickname?: string },
        ack?: (res: AckResult) => void
      ) => {
        const existingMeta = socketMetaById.get(socket.id);
        if (existingMeta) {
          const view = roomManager.getStateView(
            existingMeta.roomCode,
            existingMeta.playerToken
          );
          if (view) {
            socket.emit('room:state', view);
            ack?.({ ok: true });
            return;
          }
        }

        if (payload?.roomCode && payload?.playerToken) {
          const res = roomManager.joinRoom(
            payload.roomCode,
            payload.playerToken,
            payload.nickname ?? 'Jugador'
          );
          if (!res.ok) {
            ack?.({ ok: false, error: res.error });
            return;
          }
          bindSocketToRoom(socket, res.roomCode, payload.playerToken);
          broadcastRoomState(res.roomCode);
          ack?.({ ok: true });
          return;
        }

        ack?.({ ok: false, error: 'No estás en una sala.' });
      }
    );

    socket.on(
      'room:update_settings',
      (settings: Partial<RoomSettings>, ack?: (res: AckResult) => void) => {
        const meta = socketMetaById.get(socket.id);
        if (!meta) return ack?.({ ok: false, error: 'No estás en una sala.' });
        const res = roomManager.updateSettings(
          meta.roomCode,
          meta.playerToken,
          settings
        );
        if (!res.ok) return ack?.({ ok: false, error: res.error });
        broadcastRoomState(meta.roomCode);
        ack?.({ ok: true });
      }
    );

    socket.on('game:start', (ack?: (res: AckResult) => void) => {
      const meta = socketMetaById.get(socket.id);
      if (!meta) return ack?.({ ok: false, error: 'No estás en una sala.' });
      const res = roomManager.startGame(meta.roomCode, meta.playerToken);
      if (!res.ok) return ack?.({ ok: false, error: res.error });
      broadcastRoomState(meta.roomCode);
      ack?.({ ok: true });
    });

    socket.on('word:reroll', (ack?: (res: AckResult) => void) => {
      const meta = socketMetaById.get(socket.id);
      if (!meta) return ack?.({ ok: false, error: 'No estás en una sala.' });
      const res = roomManager.rerollWords(meta.roomCode, meta.playerToken);
      if (!res.ok) return ack?.({ ok: false, error: res.error });
      broadcastRoomState(meta.roomCode);
      ack?.({ ok: true });
    });

    socket.on(
      'word:pick',
      (payload: { normalized: string }, ack?: (res: AckResult) => void) => {
        const meta = socketMetaById.get(socket.id);
        if (!meta) return ack?.({ ok: false, error: 'No estás en una sala.' });
        const res = roomManager.pickWord(
          meta.roomCode,
          meta.playerToken,
          payload?.normalized ?? ''
        );
        if (!res.ok) return ack?.({ ok: false, error: res.error });
        broadcastRoomState(meta.roomCode);
        ack?.({ ok: true });
      }
    );

    socket.on('draw:stroke_start', (payload: StrokeStartPayload) => {
      const meta = socketMetaById.get(socket.id);
      if (!meta || !roomManager.isActiveDrawer(meta.roomCode, meta.playerToken)) {
        return;
      }
      const nextPayload = roomManager.sanitizeLiveStrokeStart(
        meta.roomCode,
        meta.playerToken,
        payload
      );
      socket.to(meta.roomCode).emit('draw:stroke_start', nextPayload);
    });

    socket.on('draw:stroke_points', (payload: StrokePointsPayload) => {
      const meta = socketMetaById.get(socket.id);
      if (!meta || !roomManager.isActiveDrawer(meta.roomCode, meta.playerToken)) {
        return;
      }
      socket.to(meta.roomCode).emit('draw:stroke_points', payload);
    });

    socket.on(
      'draw:stroke_commit',
      (
        payload: StrokeCommitPayload,
        ack?: (res: AckResult<DrawCommitData>) => void
      ) => {
        const meta = socketMetaById.get(socket.id);
        if (!meta) return ack?.({ ok: false, error: 'No estás en una sala.' });
        const res = roomManager.commitOperation(
          meta.roomCode,
          meta.playerToken,
          payload.operation
        );
        if (!res.ok) return ack?.({ ok: false, error: res.error });
        socket.to(meta.roomCode).emit('draw:op_committed', res.operation);
        const patch: RoomStatePatch = {
          inkUsed: res.inkUsed,
          strokesUsed: res.strokesUsed,
        };
        socket.to(meta.roomCode).emit('room:state_patch', patch);
        ack?.({
          ok: true,
          data: {
            operation: res.operation,
            inkUsed: res.inkUsed,
            strokesUsed: res.strokesUsed,
          },
        });
      }
    );

    socket.on(
      'draw:fill',
      (
        payload: FillPayload,
        ack?: (res: AckResult<DrawCommitData>) => void
      ) => {
        const meta = socketMetaById.get(socket.id);
        if (!meta) return ack?.({ ok: false, error: 'No estás en una sala.' });
        const res = roomManager.commitOperation(
          meta.roomCode,
          meta.playerToken,
          payload.operation
        );
        if (!res.ok) return ack?.({ ok: false, error: res.error });
        socket.to(meta.roomCode).emit('draw:op_committed', res.operation);
        const patch: RoomStatePatch = {
          inkUsed: res.inkUsed,
          strokesUsed: res.strokesUsed,
        };
        socket.to(meta.roomCode).emit('room:state_patch', patch);
        ack?.({
          ok: true,
          data: {
            operation: res.operation,
            inkUsed: res.inkUsed,
            strokesUsed: res.strokesUsed,
          },
        });
      }
    );

    socket.on(
      'draw:clear',
      (payload: ClearPayload, ack?: (res: AckResult) => void) => {
        const meta = socketMetaById.get(socket.id);
        if (!meta) return ack?.({ ok: false, error: 'No estás en una sala.' });
        const res = roomManager.commitOperation(
          meta.roomCode,
          meta.playerToken,
          payload.operation
        );
        if (!res.ok) return ack?.({ ok: false, error: res.error });
        broadcastRoomState(meta.roomCode);
        ack?.({ ok: true });
      }
    );

    socket.on('draw:undo', (ack?: (res: AckResult) => void) => {
      const meta = socketMetaById.get(socket.id);
      if (!meta) return ack?.({ ok: false, error: 'No estás en una sala.' });
      const res = roomManager.undo(meta.roomCode, meta.playerToken);
      if (!res.ok) return ack?.({ ok: false, error: res.error });
      broadcastRoomState(meta.roomCode);
      ack?.({ ok: true });
    });

    socket.on('draw:redo', (ack?: (res: AckResult) => void) => {
      const meta = socketMetaById.get(socket.id);
      if (!meta) return ack?.({ ok: false, error: 'No estás en una sala.' });
      const res = roomManager.redo(meta.roomCode, meta.playerToken);
      if (!res.ok) return ack?.({ ok: false, error: res.error });
      broadcastRoomState(meta.roomCode);
      ack?.({ ok: true });
    });

    socket.on('guess:use_bomb', (ack?: (res: AckResult) => void) => {
      const meta = socketMetaById.get(socket.id);
      if (!meta) return ack?.({ ok: false, error: 'No estás en una sala.' });
      const res = roomManager.useBomb(meta.roomCode, meta.playerToken);
      if (!res.ok) return ack?.({ ok: false, error: res.error });
      broadcastRoomState(meta.roomCode);
      ack?.({ ok: true });
    });

    socket.on(
      'guess:submit',
      (
        payload: { guess: string },
        ack?: (res: AckResult<{ correct: boolean; guess: string }>) => void
      ) => {
        const meta = socketMetaById.get(socket.id);
        if (!meta) return ack?.({ ok: false, error: 'No estás en una sala.' });
        const res = roomManager.submitGuess(
          meta.roomCode,
          meta.playerToken,
          payload?.guess ?? ''
        );
        if (!res.ok) return ack?.({ ok: false, error: res.error });

        if (!res.correct) {
          io.to(meta.roomCode).emit('guess:wrong', {
            guess: res.normalizedGuess,
            playerId: meta.playerToken,
            nickname: res.nickname,
          });
          ack?.({
            ok: true,
            data: { correct: false, guess: res.normalizedGuess },
          });
          return;
        }
        broadcastRoomState(meta.roomCode);
        ack?.({
          ok: true,
          data: { correct: true, guess: res.normalizedGuess },
        });
      }
    );

    socket.on('guess:give_up', (ack?: (res: AckResult) => void) => {
      const meta = socketMetaById.get(socket.id);
      if (!meta) return ack?.({ ok: false, error: 'No estás en una sala.' });
      const res = roomManager.giveUp(meta.roomCode, meta.playerToken);
      if (!res.ok) return ack?.({ ok: false, error: res.error });
      broadcastRoomState(meta.roomCode);
      ack?.({ ok: true });
    });

    socket.on(
      'chat:send',
      (
        payload: { messageId?: string },
        ack?: (res: AckResult<{ message: unknown }>) => void
      ) => {
        const meta = socketMetaById.get(socket.id);
        if (!meta) return ack?.({ ok: false, error: 'No estás en una sala.' });
        const res = roomManager.sendChatMessage(
          meta.roomCode,
          meta.playerToken,
          payload?.messageId ?? ''
        );
        if (!res.ok) return ack?.({ ok: false, error: res.error });
        io.to(meta.roomCode).emit('chat:received', res.message);
        ack?.({ ok: true, data: { message: res.message } });
      }
    );

    socket.on(
      'reaction:send',
      (
        payload: { emoji?: string },
        ack?: (res: AckResult) => void
      ) => {
        const meta = socketMetaById.get(socket.id);
        if (!meta) return ack?.({ ok: false, error: 'No estás en una sala.' });
        const res = roomManager.sendReaction(
          meta.roomCode,
          meta.playerToken,
          payload?.emoji ?? ''
        );
        if (!res.ok) return ack?.({ ok: false, error: res.error });
        io.to(meta.roomCode).emit('reaction:received', res.reaction);
        ack?.({ ok: true });
      }
    );

    socket.on('round:next', (ack?: (res: AckResult) => void) => {
      const meta = socketMetaById.get(socket.id);
      if (!meta) return ack?.({ ok: false, error: 'No estás en una sala.' });
      const res = roomManager.advanceRound(meta.roomCode, meta.playerToken);
      if (!res.ok) return ack?.({ ok: false, error: res.error });
      broadcastRoomState(meta.roomCode);
      ack?.({ ok: true });
    });

    socket.on('game:rematch', (ack?: (res: AckResult) => void) => {
      const meta = socketMetaById.get(socket.id);
      if (!meta) return ack?.({ ok: false, error: 'No estás en una sala.' });
      const res = roomManager.rematch(meta.roomCode, meta.playerToken);
      if (!res.ok) return ack?.({ ok: false, error: res.error });
      broadcastRoomState(meta.roomCode);
      ack?.({ ok: true });
    });

    socket.on('rematch:request', (ack?: (res: AckResult) => void) => {
      const meta = socketMetaById.get(socket.id);
      if (!meta) return ack?.({ ok: false, error: 'No estás en una sala.' });
      const res = roomManager.requestRematch(meta.roomCode, meta.playerToken);
      if (!res.ok) return ack?.({ ok: false, error: res.error });
      broadcastRoomState(meta.roomCode);
      ack?.({ ok: true });
    });

    socket.on(
      'rematch:respond',
      (
        payload: { accept?: boolean },
        ack?: (res: AckResult<{ accepted: boolean }>) => void
      ) => {
        const meta = socketMetaById.get(socket.id);
        if (!meta) return ack?.({ ok: false, error: 'No estás en una sala.' });
        const res = roomManager.respondRematch(
          meta.roomCode,
          meta.playerToken,
          Boolean(payload?.accept)
        );
        if (!res.ok) return ack?.({ ok: false, error: res.error });
        broadcastRoomState(meta.roomCode);
        ack?.({ ok: true, data: { accepted: res.accepted } });
      }
    );

    socket.on(
      'telephone:random_prompt',
      (ack?: (res: AckResult<{ prompt: string }>) => void) => {
        const meta = socketMetaById.get(socket.id);
        if (!meta) return ack?.({ ok: false, error: 'No estás en una sala.' });
        const res = roomManager.getRandomTelephonePrompt(
          meta.roomCode,
          meta.playerToken
        );
        if (!res.ok) return ack?.({ ok: false, error: res.error });
        ack?.({ ok: true, data: { prompt: res.prompt } });
      }
    );

    socket.on(
      'telephone:submit_text',
      (payload: { text?: string }, ack?: (res: AckResult) => void) => {
        const meta = socketMetaById.get(socket.id);
        if (!meta) return ack?.({ ok: false, error: 'No estás en una sala.' });
        const res = roomManager.submitTelephoneText(
          meta.roomCode,
          meta.playerToken,
          payload?.text ?? ''
        );
        if (!res.ok) return ack?.({ ok: false, error: res.error });
        broadcastRoomState(meta.roomCode);
        ack?.({ ok: true });
      }
    );

    socket.on(
      'telephone:save_draft',
      (
        payload: { operations?: DrawOperation[] },
        ack?: (res: AckResult) => void
      ) => {
        const meta = socketMetaById.get(socket.id);
        if (!meta) return ack?.({ ok: false, error: 'No estás en una sala.' });
        const res = roomManager.saveTelephoneDraft(
          meta.roomCode,
          meta.playerToken,
          payload?.operations ?? []
        );
        if (!res.ok) return ack?.({ ok: false, error: res.error });
        ack?.({ ok: true });
      }
    );

    socket.on(
      'telephone:submit_drawing',
      (
        payload: { operations?: DrawOperation[] },
        ack?: (res: AckResult) => void
      ) => {
        const meta = socketMetaById.get(socket.id);
        if (!meta) return ack?.({ ok: false, error: 'No estás en una sala.' });
        const res = roomManager.submitTelephoneDrawing(
          meta.roomCode,
          meta.playerToken,
          payload?.operations ?? []
        );
        if (!res.ok) return ack?.({ ok: false, error: res.error });
        broadcastRoomState(meta.roomCode);
        ack?.({ ok: true });
      }
    );

    socket.on(
      'telephone:album_navigate',
      (
        payload: { chainIndex?: number; visibleSteps?: number },
        ack?: (res: AckResult) => void
      ) => {
        const meta = socketMetaById.get(socket.id);
        if (!meta) return ack?.({ ok: false, error: 'No estás en una sala.' });
        const res = roomManager.navigateTelephoneAlbum(
          meta.roomCode,
          meta.playerToken,
          {
            chainIndex: payload?.chainIndex ?? 0,
            visibleSteps: payload?.visibleSteps ?? 1,
          }
        );
        if (!res.ok) return ack?.({ ok: false, error: res.error });
        broadcastRoomState(meta.roomCode);
        ack?.({ ok: true });
      }
    );

    socket.on('disconnect', () => {
      removeFromMatchmakingQueue(socket.id);
      for (const session of Array.from(teamBattleSessions.values())) {
        if (session.hostSocketId === socket.id) {
          closeTeamBattleSession(session.code);
        } else if (session.watchers.delete(socket.id)) {
          emitTeamBattleWatcherCount(session);
        }
      }
      const meta = unbindSocket(socket);
      if (!meta) return;
      const stillHasSocket = socketsByPlayerKey.has(
        playerKey(meta.roomCode, meta.playerToken)
      );
      if (!stillHasSocket) {
        roomManager.markDisconnected(meta.roomCode, meta.playerToken);
        broadcastRoomState(meta.roomCode);
      }
    });
  });

  // Serve built client in production when client/dist exists
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const clientDistDir = path.resolve(__dirname, '../../client/dist');
  if (fs.existsSync(clientDistDir)) {
    app.use(express.static(clientDistDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(clientDistDir, 'index.html'));
    });
  }

  return {
    app,
    server,
    io,
    roomManager,
    wordStore,
    adminAuth,
    authStore,
    googleAuth,
  };
}

const isDirectExecution =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectExecution) {
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const envPath = path.resolve(__dirname, '../../.env');
  const loadEnvFile = (
    process as { loadEnvFile?: (filePath?: string) => void }
  ).loadEnvFile;
  if (typeof loadEnvFile === 'function' && fs.existsSync(envPath)) {
    loadEnvFile(envPath);
  }

  const port = Number(process.env.PORT ?? 3001);
  const rawDatabasePath = process.env.AUTH_DB_PATH?.trim() || './data/drawsomething.db';
  const databasePath = path.isAbsolute(rawDatabasePath)
    ? rawDatabasePath
    : path.resolve(path.resolve(__dirname, '../..'), rawDatabasePath);
  const { server, adminAuth, googleAuth } = createDrawServer({
    databasePath,
  });
  if (!googleAuth.isConfigured()) {
    console.warn(
      '[Auth] Google OAuth no configurado. Agrega GOOGLE_CLIENT_ID y GOOGLE_CLIENT_SECRET en .env.'
    );
  }
  if (!adminAuth.isConfigured()) {
    console.warn(
      '[Admin] Panel no configurado. Define ADMIN_EMAIL en .env y configura Google OAuth.'
    );
  }
  server.listen(port, () => {
    console.log(`DrawSomething server listening on http://localhost:${port}`);
  });
}
