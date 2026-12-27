import http from 'node:http';
import crypto from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { Server, Socket } from 'socket.io';
import {
  AckResult,
  DrawCommitData,
  PlayerAvatar,
  RoomMemberRole,
  RoomSettings,
  RoomStatePatch,
} from '@drawsomething/shared';
import {
  MAX_TELEPHONE_OPERATIONS,
  RoomManager,
  RoomManagerOptions,
  sanitizeAvatar,
} from './roomManager.js';
import { AdminAuth } from './adminAuth.js';
import { AdminDashboardData, createAdminRouter } from './adminRoutes.js';
import { LiveSettingsStore } from './liveSettings.js';
import { WordStore } from './wordStore.js';
import { AuthStore } from './authStore.js';
import { GoogleAuthService } from './googleAuth.js';
import {
  createSecurityHeaders,
  handleHttpError,
  isSameOrigin,
  normalizeGaMeasurementId,
  requireSameOrigin,
} from './httpGuard.js';
import {
  TokenBucket,
  WindowLimiter,
  asFiniteNumber,
  asText,
  asToken,
  isPlainObject,
  sanitizeOperation,
  sanitizeOperations,
  sanitizeStrokePoints,
  sanitizeStrokeStart,
} from './socketGuard.js';

// Limits sit well above real play: the client flushes live points every 20ms.
const EVENT_BURST = 240;
const EVENTS_PER_SEC = 120;
// For events that make the server send back a whole room or snapshot.
const HEAVY_EVENT_COST = 20;
const BYTES_BURST = 16_000_000;
const BYTES_PER_SEC = 4_000_000;
const MAX_MESSAGE_BYTES = 3_000_000;
const ROOM_WINDOW_MS = 60_000;

type Ack = (res: AckResult<any>) => void;

interface SocketMeta {
  roomCode: string;
  /** Public member id. The secret session token is never stored or sent. */
  playerId: string;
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
  gaMeasurementId?: string;
  maxRooms?: number;
  maxRoomsPerIpPerMinute?: number;
  maxConnectionsPerIp?: number;
}

export function createDrawServer(options: CreateDrawServerOptions = {}) {
  const app = express();
  const trustProxy =
    process.env.TRUST_PROXY === 'true' || process.env.TRUST_PROXY === '1';
  if (trustProxy) {
    app.set('trust proxy', 1);
  }
  const rawGaId = options.gaMeasurementId ?? process.env.GA_MEASUREMENT_ID;
  const gaMeasurementId = normalizeGaMeasurementId(rawGaId);
  if (rawGaId && rawGaId.trim() && !gaMeasurementId) {
    console.warn('[Analytics] GA_MEASUREMENT_ID inválido; seguimiento desactivado.');
  }

  app.disable('x-powered-by');
  app.use(createSecurityHeaders({ analyticsEnabled: gaMeasurementId !== null }));
  app.use('/api', requireSameOrigin);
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
    authStore,
    fetchImpl: options.googleFetchImpl,
  });
  const adminAuth = new AdminAuth({
    adminEmail,
    authStore,
    googleAuth,
  });
  const liveSettingsStore = new LiveSettingsStore(authStore);

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.get('/api/config', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const settings = liveSettingsStore.get();
    res.json({
      ok: true,
      gaMeasurementId,
      publicMatchmakingEnabled: settings.publicMatchmakingEnabled,
      maintenanceMessage: settings.maintenanceMessage,
      activeSeasonLabel: settings.activeSeasonLabel,
    });
  });

  app.use('/api/auth', googleAuth.createRouter());

  const server = http.createServer(app);
  const io = new Server(server, {
    // CORS does not apply to WebSockets, so the origin is checked explicitly.
    allowRequest: (req, callback) => callback(null, isSameOrigin(req)),
    maxHttpBufferSize: MAX_MESSAGE_BYTES,
    connectionStateRecovery: {
      maxDisconnectionDuration: 2 * 60 * 1000,
      skipMiddlewares: true,
    },
  });

  // Members are shown to the room by this id. It is derived one-way from the
  // secret session token, so knowing an id never lets anyone act as that player.
  const playerIdSecret = crypto.randomBytes(32);
  const toPlayerId = (playerToken: string): string =>
    crypto
      .createHmac('sha256', playerIdSecret)
      .update(playerToken, 'utf8')
      .digest('base64url')
      .slice(0, 22);

  const maxRooms = options.maxRooms ?? 2000;
  const maxConnectionsPerIp = options.maxConnectionsPerIp ?? 100;
  const roomCreationLimiter = new WindowLimiter(
    options.maxRoomsPerIpPerMinute ?? 30,
    ROOM_WINDOW_MS
  );
  const connectionsByIp = new Map<string, number>();
  const clientIpOf = (socket: Socket): string => {
    // Same rule as Express' `trust proxy = 1`: only the last hop is trusted.
    const forwarded = trustProxy
      ? String(socket.handshake.headers['x-forwarded-for'] ?? '')
          .split(',')
          .pop()
          ?.trim()
      : '';
    return forwarded || socket.handshake.address || 'unknown';
  };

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
    playerId: string;
    nickname: string;
    avatarColor?: string;
    avatar?: PlayerAvatar;
    logId?: number | null;
  }
  const matchmakingQueue: MatchmakingEntry[] = [];
  const publicMatchCounters = { started: 0, finished: 0 };
  const removeFromMatchmakingQueue = (socketId: string): boolean => {
    const idx = matchmakingQueue.findIndex((entry) => entry.socketId === socketId);
    if (idx === -1) return false;
    matchmakingQueue.splice(idx, 1);
    return true;
  };

  const playerKey = (roomCode: string, playerId: string) =>
    `${roomCode}:${playerId}`;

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
    getDefaultRoomSettings: () => ({
      totalRounds: liveSettingsStore.get().defaultTotalRounds,
      turnDurationSec: liveSettingsStore.get().defaultTurnDurationSec,
    }),
    getMaxSpectators: () => liveSettingsStore.get().maxSpectators,
    onRoomUpdated: (roomCode) => {
      broadcastRoomState(roomCode);
    },
    onRoomDeleted: (roomCode) => {
      const pending = pendingRoomBroadcasts.get(roomCode);
      if (pending?.timer) clearTimeout(pending.timer);
      pendingRoomBroadcasts.delete(roomCode);
      for (const key of playerRoomUserIds.keys()) {
        if (key.startsWith(`${roomCode}:`)) playerRoomUserIds.delete(key);
      }
    },
    onGameFinished: (summary) => {
      if (summary.isPublicMatch) publicMatchCounters.finished += 1;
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

  const getDashboard = (): AdminDashboardData => {
    const matchmaking = authStore?.getMatchmakingStats() ?? {
      totalSearches: 0,
      matchedSearches: 0,
      unmatchedSearches: 0,
      averageWaitMs: 0,
    };
    const users = authStore?.getUserCounts() ?? { total: 0, blocked: 0 };
    const settings = liveSettingsStore.get();
    return {
      stats: {
        matchmaking: {
          ...matchmaking,
          matchRate:
            matchmaking.totalSearches > 0
              ? Math.round(
                  (matchmaking.matchedSearches / matchmaking.totalSearches) *
                    1000
                ) / 10
              : 0,
          waitingNow: matchmakingQueue.length,
          publicMatchesStarted: publicMatchCounters.started,
          publicMatchesFinished: publicMatchCounters.finished,
        },
        users,
        words: { total: wordStore.getStats().total },
      },
      health: {
        uptimeMs: Math.round(process.uptime() * 1000),
        connectedSockets: io.engine.clientsCount ?? 0,
        activeRooms: roomManager.getRoomCount(),
        waitingInQueue: matchmakingQueue.length,
        databaseSizeBytes: authStore?.getDatabaseSizeBytes() ?? 0,
        memoryUsageBytes: process.memoryUsage().rss,
        nodeVersion: process.version,
        googleConfigured: googleAuth.isConfigured(),
        adminConfigured: adminAuth.isConfigured(),
        publicMatchmakingEnabled: settings.publicMatchmakingEnabled,
      },
    };
  };

  app.use(
    '/api/admin',
    createAdminRouter(wordStore, adminAuth, {
      authStore,
      getLiveSettings: () => liveSettingsStore.get(),
      updateLiveSettings: (patch) => liveSettingsStore.update(patch),
      getDashboard,
    })
  );
  app.use('/api', (_req, res) => {
    res.status(404).json({ ok: false, error: 'Endpoint no encontrado.' });
  });

  const unbindSocket = (socket: Socket) => {
    const meta = socketMetaById.get(socket.id);
    if (!meta) return null;
    socketMetaById.delete(socket.id);
    socket.leave(meta.roomCode);
    const key = playerKey(meta.roomCode, meta.playerId);
    const set = socketsByPlayerKey.get(key);
    if (set) {
      set.delete(socket.id);
      if (set.size === 0) {
        socketsByPlayerKey.delete(key);
      }
    }
    return meta;
  };

  // A socket is in one room at a time. Moving on without leaving the previous
  // room would keep it in memory forever.
  const leaveCurrentRoom = (socket: Socket) => {
    const meta = unbindSocket(socket);
    if (!meta) return;
    if (socketsByPlayerKey.has(playerKey(meta.roomCode, meta.playerId))) return;
    const { deleted } = roomManager.leaveRoom(meta.roomCode, meta.playerId);
    if (!deleted) broadcastRoomState(meta.roomCode);
  };

  const roomCreationError = (socket: Socket): string | null => {
    if (roomManager.getRoomCount() >= maxRooms) {
      return 'El servidor está lleno. Inténtalo más tarde.';
    }
    if (!roomCreationLimiter.take(clientIpOf(socket))) {
      return 'Has creado demasiadas salas. Espera un minuto.';
    }
    return null;
  };

  const bindSocketToRoom = (
    socket: Socket,
    roomCode: string,
    playerId: string
  ) => {
    const prev = socketMetaById.get(socket.id);
    if (prev && (prev.roomCode !== roomCode || prev.playerId !== playerId)) {
      leaveCurrentRoom(socket);
    }
    removeFromMatchmakingQueue(socket.id);

    socketMetaById.set(socket.id, { roomCode, playerId });
    socket.join(roomCode);
    const key = playerKey(roomCode, playerId);
    const authUserId = googleAuth.getUserIdFromCookieHeader(
      socket.handshake.headers.cookie
    );
    const authUser =
      authUserId && authStore ? authStore.getUserById(authUserId) : null;
    if (authUser && !authUser.blocked && authUserId) {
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

  io.on('connection', (socket) => {
    const clientIp = clientIpOf(socket);
    console.log(`[Socket] Conectado ${socket.id} (${clientIp})`);
    const openConnections = (connectionsByIp.get(clientIp) ?? 0) + 1;
    connectionsByIp.set(clientIp, openConnections);
    socket.once('disconnect', (reason) => {
      console.log(`[Socket] Desconectado ${socket.id} (${reason})`);
      const remaining = (connectionsByIp.get(clientIp) ?? 1) - 1;
      if (remaining > 0) connectionsByIp.set(clientIp, remaining);
      else connectionsByIp.delete(clientIp);
    });
    if (openConnections > maxConnectionsPerIp) {
      socket.disconnect(true);
      return;
    }

    const eventBudget = new TokenBucket(EVENT_BURST, EVENTS_PER_SEC);
    const byteBudget = new TokenBucket(BYTES_BURST, BYTES_PER_SEC);
    const onPacket = (packet: { data?: unknown }) => {
      const data = packet.data;
      const size =
        typeof data === 'string' || Buffer.isBuffer(data) ? data.length : 0;
      if (!byteBudget.take(size)) socket.disconnect(true);
    };
    socket.conn.on('packet', onPacket);

    // Every client event goes through here. Handlers always receive a plain
    // object (individual fields remain untrusted) and an ack that is a function
    // or undefined. An exception fails that one event, never the process.
    const on = (
      event: string,
      handler: (payload: Record<string, unknown>, ack?: Ack) => void,
      cost = 1
    ) => {
      socket.on(event, (...args: unknown[]) => {
        const last = args[args.length - 1];
        const ack = typeof last === 'function' ? (last as Ack) : undefined;
        if (!eventBudget.take(cost)) {
          ack?.({ ok: false, error: 'Demasiadas solicitudes. Espera un momento.' });
          return;
        }
        try {
          if (
            event !== 'draw:move' &&
            event !== 'draw:stroke_start' &&
            event !== 'draw:stroke_end' &&
            event !== 'teambattle:sync'
          ) {
            const roomTag =
              typeof args[0] === 'object' && args[0] !== null && 'roomCode' in args[0]
                ? ` room=${String((args[0] as Record<string, unknown>).roomCode)}`
                : '';
            console.log(`[Socket] ${socket.id} -> ${event}${roomTag}`);
          }
          handler(isPlainObject(args[0]) ? args[0] : {}, ack);
        } catch (error) {
          console.error(`[Socket] Error al procesar "${event}":`, error);
          ack?.({ ok: false, error: 'Solicitud inválida.' });
        }
      });
    };
    const onAction = (event: string, handler: (ack?: Ack) => void) =>
      on(event, (_payload, ack) => handler(ack));

    // --- Team Battle (local mode) spectator / TV relay ---
    onAction('teambattle:create', (ack) => {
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

    on(
      'teambattle:host_state',
      (payload, ack) => {
        const code = asText(payload.code).trim().toUpperCase();
        const session = teamBattleSessions.get(code);
        if (!session || session.hostSocketId !== socket.id) {
          ack?.({ ok: false, error: 'Sesión de transmisión inválida.' });
          return;
        }
        session.snapshot = payload.snapshot ?? null;
        io.to(tbRoom(code)).emit('teambattle:state', session.snapshot);
        ack?.({ ok: true });
      }
    );

    on(
      'teambattle:host_live',
      (payload, ack) => {
        const code = asText(payload.code).trim().toUpperCase();
        const session = teamBattleSessions.get(code);
        if (!session || session.hostSocketId !== socket.id) {
          ack?.({ ok: false, error: 'Sesión de transmisión inválida.' });
          return;
        }
        session.liveStroke = payload.stroke ?? null;
        io.to(tbRoom(code)).emit('teambattle:live', { stroke: session.liveStroke });
        ack?.({ ok: true });
      }
    );

    on(
      'teambattle:host_close',
      (payload, ack) => {
        const code = asText(payload.code).trim().toUpperCase();
        const session = teamBattleSessions.get(code);
        if (!session || session.hostSocketId !== socket.id) {
          ack?.({ ok: false, error: 'Sesión de transmisión inválida.' });
          return;
        }
        closeTeamBattleSession(code);
        ack?.({ ok: true });
      }
    );

    on(
      'teambattle:lookup',
      (payload, ack) => {
        const code = asText(payload.code).trim().toUpperCase();
        ack?.({ ok: true, data: { exists: teamBattleSessions.has(code) } });
      }
    );

    on(
      'teambattle:watch',
      (payload, ack) => {
        const code = asText(payload.code).trim().toUpperCase();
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
      },
      HEAVY_EVENT_COST
    );

    on(
      'teambattle:unwatch',
      (payload, ack) => {
        const code = asText(payload.code).trim().toUpperCase();
        const session = teamBattleSessions.get(code);
        if (session && session.watchers.delete(socket.id)) {
          socket.leave(tbRoom(code));
          emitTeamBattleWatcherCount(session);
        }
        ack?.({ ok: true });
      }
    );

    on(
      'matchmaking:join',
      (payload, ack) => {
        const playerToken = asToken(payload.playerToken);
        if (!playerToken) {
          ack?.({ ok: false, error: 'Token de jugador requerido.' });
          return;
        }
        const playerId = toPlayerId(playerToken);
        if (socketMetaById.has(socket.id)) {
          ack?.({ ok: false, error: 'Ya estás en una sala.' });
          return;
        }
        if (!liveSettingsStore.get().publicMatchmakingEnabled) {
          ack?.({
            ok: false,
            error: 'Las partidas públicas están deshabilitadas temporalmente.',
          });
          return;
        }

        const nickname =
          asText(payload.nickname, 'Jugador').trim().slice(0, 18) || 'Jugador';
        const logId = authStore
          ? authStore.createMatchmakingLog(nickname)
          : null;

        // Remove stale entries, previous searches from this socket/token, and
        // never match a player against themselves.
        for (let i = matchmakingQueue.length - 1; i >= 0; i--) {
          const entry = matchmakingQueue[i];
          if (
            entry.socketId === socket.id ||
            entry.playerId === playerId ||
            !io.sockets.sockets.has(entry.socketId)
          ) {
            matchmakingQueue.splice(i, 1);
          }
        }

        let opponent: MatchmakingEntry | undefined;
        while (matchmakingQueue.length > 0) {
          const candidate = matchmakingQueue.shift()!;
          const candidateSocket = io.sockets.sockets.get(candidate.socketId);
          if (!candidateSocket || candidate.playerId === playerId) continue;
          opponent = candidate;
          break;
        }

        if (!opponent) {
          matchmakingQueue.push({
            socketId: socket.id,
            playerId,
            nickname,
            avatarColor: asText(payload.avatarColor),
            avatar: sanitizeAvatar(payload.avatar),
            logId,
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
            playerId,
            nickname,
            avatarColor: asText(payload.avatarColor),
            avatar: sanitizeAvatar(payload.avatar),
            logId,
          });
          ack?.({
            ok: true,
            data: { status: 'waiting', waitingCount: matchmakingQueue.length },
          });
          return;
        }

        const limitError = roomCreationError(socket);
        if (limitError) {
          matchmakingQueue.unshift(opponent);
          ack?.({ ok: false, error: limitError });
          return;
        }

        const { roomCode } = roomManager.createRoom(
          opponent.playerId,
          opponent.nickname,
          opponent.avatarColor,
          opponent.avatar,
          true
        );
        const joinRes = roomManager.joinRoom(
          roomCode,
          playerId,
          nickname,
          asText(payload.avatarColor),
          { avatar: sanitizeAvatar(payload.avatar), allowPublicMatch: true }
        );
        if (!joinRes.ok) {
          roomManager.leaveRoom(roomCode, opponent.playerId);
          matchmakingQueue.unshift(opponent);
          ack?.({
            ok: false,
            error: joinRes.error ?? 'No se pudo crear la partida pública.',
          });
          return;
        }

        bindSocketToRoom(opponentSocket, roomCode, opponent.playerId);
        bindSocketToRoom(socket, roomCode, playerId);

        const startRes = roomManager.startGame(roomCode, opponent.playerId);
        if (!startRes.ok) {
          roomManager.leaveRoom(roomCode, opponent.playerId);
          roomManager.leaveRoom(roomCode, playerId);
          ack?.({ ok: false, error: startRes.error });
          return;
        }

        publicMatchCounters.started += 1;
        if (authStore) {
          if (logId !== null) authStore.markMatchmakingLogMatched(logId);
          if (opponent.logId !== null && opponent.logId !== undefined) {
            authStore.markMatchmakingLogMatched(opponent.logId);
          }
        }

        opponentSocket.emit('matchmaking:matched', { roomCode });
        ack?.({ ok: true, data: { status: 'matched', roomCode } });
        broadcastRoomState(roomCode);
      }
    );

    on(
      'matchmaking:update',
      (payload, ack) => {
        const entry = matchmakingQueue.find((item) => item.socketId === socket.id);
        if (!entry) {
          ack?.({ ok: false, error: 'Ya no estás en la cola de emparejamiento.' });
          return;
        }
        if (typeof payload.nickname === 'string') {
          const clean = payload.nickname.trim().slice(0, 18);
          if (clean) entry.nickname = clean;
        }
        if (typeof payload.avatarColor === 'string') {
          entry.avatarColor = asText(payload.avatarColor);
        }
        if (payload.avatar !== undefined) {
          entry.avatar = sanitizeAvatar(payload.avatar);
        }
        ack?.({ ok: true });
      }
    );

    onAction('matchmaking:cancel', (ack) => {
      removeFromMatchmakingQueue(socket.id);
      ack?.({ ok: true });
    });

    on(
      'room:create',
      (payload, ack) => {
        const playerToken = asToken(payload.playerToken);
        if (!playerToken) {
          ack?.({ ok: false, error: 'Token de jugador requerido.' });
          return;
        }
        const limitError = roomCreationError(socket);
        if (limitError) {
          ack?.({ ok: false, error: limitError });
          return;
        }
        const playerId = toPlayerId(playerToken);
        const { roomCode } = roomManager.createRoom(
          playerId,
          asText(payload.nickname, 'Jugador'),
          asText(payload.avatarColor),
          sanitizeAvatar(payload.avatar)
        );
        bindSocketToRoom(socket, roomCode, playerId);
        broadcastRoomState(roomCode);
        ack?.({ ok: true, data: { roomCode } });
      }
    );

    on(
      'room:join',
      (payload, ack) => {
        const requestedCode = asText(payload.roomCode);
        const playerToken = asToken(payload.playerToken);
        if (!requestedCode || !playerToken) {
          ack?.({ ok: false, error: 'Código y token requeridos.' });
          return;
        }
        const playerId = toPlayerId(playerToken);
        const res = roomManager.joinRoom(
          requestedCode,
          playerId,
          asText(payload.nickname, 'Jugador'),
          asText(payload.avatarColor),
          {
            asSpectator: Boolean(payload.asSpectator),
            avatar:
              payload.avatar === undefined
                ? undefined
                : sanitizeAvatar(payload.avatar),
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
        bindSocketToRoom(socket, res.roomCode, playerId);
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

    on(
      'room:switch_role',
      (payload, ack) => {
        const meta = socketMetaById.get(socket.id);
        if (!meta) return ack?.({ ok: false, error: 'No estás en una sala.' });
        const targetRole: RoomMemberRole =
          payload.targetRole === 'spectator' ? 'spectator' : 'player';
        const res = roomManager.switchRole(
          meta.roomCode,
          meta.playerId,
          targetRole
        );
        if (!res.ok) return ack?.({ ok: false, error: res.error });
        broadcastRoomState(meta.roomCode);
        ack?.({ ok: true });
      }
    );

    on(
      'player:update_avatar',
      (payload, ack) => {
        const meta = socketMetaById.get(socket.id);
        if (!meta) return ack?.({ ok: false, error: 'No estás en una sala.' });
        const res = roomManager.updateAvatar(meta.roomCode, meta.playerId, {
          avatarColor: asText(payload.avatarColor),
          avatar:
            payload.avatar === undefined
              ? undefined
              : sanitizeAvatar(payload.avatar),
        });
        if (!res.ok) return ack?.({ ok: false, error: res.error });
        broadcastRoomState(meta.roomCode);
        ack?.({ ok: true });
      }
    );

    onAction('room:leave', (ack) => {
      const meta = unbindSocket(socket);
      if (!meta) {
        ack?.({ ok: true });
        return;
      }
      const { deleted } = roomManager.leaveRoom(meta.roomCode, meta.playerId);
      if (!deleted) {
        broadcastRoomState(meta.roomCode);
      }
      ack?.({ ok: true });
    });

    on(
      'room:sync',
      (payload, ack) => {
        const existingMeta = socketMetaById.get(socket.id);
        if (existingMeta) {
          const view = roomManager.getStateView(
            existingMeta.roomCode,
            existingMeta.playerId
          );
          if (view) {
            socket.emit('room:state', view);
            ack?.({ ok: true });
            return;
          }
        }

        const requestedCode = asText(payload.roomCode);
        const playerToken = asToken(payload.playerToken);
        if (requestedCode && playerToken) {
          const playerId = toPlayerId(playerToken);
          const res = roomManager.joinRoom(
            requestedCode,
            playerId,
            asText(payload.nickname, 'Jugador')
          );
          if (!res.ok) {
            ack?.({ ok: false, error: res.error });
            return;
          }
          bindSocketToRoom(socket, res.roomCode, playerId);
          broadcastRoomState(res.roomCode);
          ack?.({ ok: true });
          return;
        }

        ack?.({ ok: false, error: 'No estás en una sala.' });
      },
      HEAVY_EVENT_COST
    );

    on(
      'room:update_settings',
      (settings, ack) => {
        const meta = socketMetaById.get(socket.id);
        if (!meta) return ack?.({ ok: false, error: 'No estás en una sala.' });
        const res = roomManager.updateSettings(
          meta.roomCode,
          meta.playerId,
          settings as Partial<RoomSettings>
        );
        if (!res.ok) return ack?.({ ok: false, error: res.error });
        broadcastRoomState(meta.roomCode);
        ack?.({ ok: true });
      }
    );

    onAction('game:start', (ack) => {
      const meta = socketMetaById.get(socket.id);
      if (!meta) return ack?.({ ok: false, error: 'No estás en una sala.' });
      const res = roomManager.startGame(meta.roomCode, meta.playerId);
      if (!res.ok) return ack?.({ ok: false, error: res.error });
      broadcastRoomState(meta.roomCode);
      ack?.({ ok: true });
    });

    onAction('word:reroll', (ack) => {
      const meta = socketMetaById.get(socket.id);
      if (!meta) return ack?.({ ok: false, error: 'No estás en una sala.' });
      const res = roomManager.rerollWords(meta.roomCode, meta.playerId);
      if (!res.ok) return ack?.({ ok: false, error: res.error });
      broadcastRoomState(meta.roomCode);
      ack?.({ ok: true });
    });

    on(
      'word:pick',
      (payload, ack) => {
        const meta = socketMetaById.get(socket.id);
        if (!meta) return ack?.({ ok: false, error: 'No estás en una sala.' });
        const res = roomManager.pickWord(
          meta.roomCode,
          meta.playerId,
          asText(payload.normalized)
        );
        if (!res.ok) return ack?.({ ok: false, error: res.error });
        broadcastRoomState(meta.roomCode);
        ack?.({ ok: true });
      }
    );

    on('draw:stroke_start', (payload) => {
      const meta = socketMetaById.get(socket.id);
      if (!meta || !roomManager.isActiveDrawer(meta.roomCode, meta.playerId)) {
        return;
      }
      const stroke = sanitizeStrokeStart(payload);
      if (!stroke) return;
      const nextPayload = roomManager.sanitizeLiveStrokeStart(
        meta.roomCode,
        meta.playerId,
        stroke
      );
      socket.to(meta.roomCode).emit('draw:stroke_start', nextPayload);
    });

    on('draw:stroke_points', (payload) => {
      const meta = socketMetaById.get(socket.id);
      if (!meta || !roomManager.isActiveDrawer(meta.roomCode, meta.playerId)) {
        return;
      }
      const points = sanitizeStrokePoints(payload);
      if (!points) return;
      socket.to(meta.roomCode).emit('draw:stroke_points', points);
    });

    on(
      'draw:stroke_commit',
      (payload, ack) => {
        const meta = socketMetaById.get(socket.id);
        if (!meta) return ack?.({ ok: false, error: 'No estás en una sala.' });
        const operation = sanitizeOperation(payload.operation);
        if (!operation) return ack?.({ ok: false, error: 'Dibujo inválido.' });
        const res = roomManager.commitOperation(
          meta.roomCode,
          meta.playerId,
          operation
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

    on(
      'draw:fill',
      (payload, ack) => {
        const meta = socketMetaById.get(socket.id);
        if (!meta) return ack?.({ ok: false, error: 'No estás en una sala.' });
        const operation = sanitizeOperation(payload.operation);
        if (!operation) return ack?.({ ok: false, error: 'Dibujo inválido.' });
        const res = roomManager.commitOperation(
          meta.roomCode,
          meta.playerId,
          operation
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

    on(
      'draw:clear',
      (payload, ack) => {
        const meta = socketMetaById.get(socket.id);
        if (!meta) return ack?.({ ok: false, error: 'No estás en una sala.' });
        const operation = sanitizeOperation(payload.operation);
        if (!operation) return ack?.({ ok: false, error: 'Dibujo inválido.' });
        const res = roomManager.commitOperation(
          meta.roomCode,
          meta.playerId,
          operation
        );
        if (!res.ok) return ack?.({ ok: false, error: res.error });
        broadcastRoomState(meta.roomCode);
        ack?.({ ok: true });
      }
    );

    onAction('draw:undo', (ack) => {
      const meta = socketMetaById.get(socket.id);
      if (!meta) return ack?.({ ok: false, error: 'No estás en una sala.' });
      const res = roomManager.undo(meta.roomCode, meta.playerId);
      if (!res.ok) return ack?.({ ok: false, error: res.error });
      broadcastRoomState(meta.roomCode);
      ack?.({ ok: true });
    });

    onAction('draw:redo', (ack) => {
      const meta = socketMetaById.get(socket.id);
      if (!meta) return ack?.({ ok: false, error: 'No estás en una sala.' });
      const res = roomManager.redo(meta.roomCode, meta.playerId);
      if (!res.ok) return ack?.({ ok: false, error: res.error });
      broadcastRoomState(meta.roomCode);
      ack?.({ ok: true });
    });

    onAction('guess:use_bomb', (ack) => {
      const meta = socketMetaById.get(socket.id);
      if (!meta) return ack?.({ ok: false, error: 'No estás en una sala.' });
      const res = roomManager.useBomb(meta.roomCode, meta.playerId);
      if (!res.ok) return ack?.({ ok: false, error: res.error });
      broadcastRoomState(meta.roomCode);
      ack?.({ ok: true });
    });

    on(
      'guess:submit',
      (payload, ack) => {
        const meta = socketMetaById.get(socket.id);
        if (!meta) return ack?.({ ok: false, error: 'No estás en una sala.' });
        const res = roomManager.submitGuess(
          meta.roomCode,
          meta.playerId,
          asText(payload.guess)
        );
        if (!res.ok) return ack?.({ ok: false, error: res.error });

        if (!res.correct) {
          io.to(meta.roomCode).emit('guess:wrong', {
            guess: res.normalizedGuess,
            playerId: meta.playerId,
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

    onAction('guess:give_up', (ack) => {
      const meta = socketMetaById.get(socket.id);
      if (!meta) return ack?.({ ok: false, error: 'No estás en una sala.' });
      const res = roomManager.giveUp(meta.roomCode, meta.playerId);
      if (!res.ok) return ack?.({ ok: false, error: res.error });
      broadcastRoomState(meta.roomCode);
      ack?.({ ok: true });
    });

    on(
      'chat:send',
      (payload, ack) => {
        const meta = socketMetaById.get(socket.id);
        if (!meta) return ack?.({ ok: false, error: 'No estás en una sala.' });
        const res = roomManager.sendChatMessage(
          meta.roomCode,
          meta.playerId,
          asText(payload.messageId)
        );
        if (!res.ok) return ack?.({ ok: false, error: res.error });
        io.to(meta.roomCode).emit('chat:received', res.message);
        ack?.({ ok: true, data: { message: res.message } });
      }
    );

    on(
      'reaction:send',
      (payload, ack) => {
        const meta = socketMetaById.get(socket.id);
        if (!meta) return ack?.({ ok: false, error: 'No estás en una sala.' });
        const res = roomManager.sendReaction(
          meta.roomCode,
          meta.playerId,
          asText(payload.emoji)
        );
        if (!res.ok) return ack?.({ ok: false, error: res.error });
        io.to(meta.roomCode).emit('reaction:received', res.reaction);
        ack?.({ ok: true });
      }
    );

    onAction('round:next', (ack) => {
      const meta = socketMetaById.get(socket.id);
      if (!meta) return ack?.({ ok: false, error: 'No estás en una sala.' });
      const res = roomManager.advanceRound(meta.roomCode, meta.playerId);
      if (!res.ok) return ack?.({ ok: false, error: res.error });
      broadcastRoomState(meta.roomCode);
      ack?.({ ok: true });
    });

    onAction('game:rematch', (ack) => {
      const meta = socketMetaById.get(socket.id);
      if (!meta) return ack?.({ ok: false, error: 'No estás en una sala.' });
      const res = roomManager.rematch(meta.roomCode, meta.playerId);
      if (!res.ok) return ack?.({ ok: false, error: res.error });
      broadcastRoomState(meta.roomCode);
      ack?.({ ok: true });
    });

    onAction('rematch:request', (ack) => {
      const meta = socketMetaById.get(socket.id);
      if (!meta) return ack?.({ ok: false, error: 'No estás en una sala.' });
      const res = roomManager.requestRematch(meta.roomCode, meta.playerId);
      if (!res.ok) return ack?.({ ok: false, error: res.error });
      broadcastRoomState(meta.roomCode);
      ack?.({ ok: true });
    });

    on(
      'rematch:respond',
      (payload, ack) => {
        const meta = socketMetaById.get(socket.id);
        if (!meta) return ack?.({ ok: false, error: 'No estás en una sala.' });
        const res = roomManager.respondRematch(
          meta.roomCode,
          meta.playerId,
          Boolean(payload.accept)
        );
        if (!res.ok) return ack?.({ ok: false, error: res.error });
        broadcastRoomState(meta.roomCode);
        ack?.({ ok: true, data: { accepted: res.accepted } });
      }
    );

    onAction(
      'telephone:random_prompt',
      (ack) => {
        const meta = socketMetaById.get(socket.id);
        if (!meta) return ack?.({ ok: false, error: 'No estás en una sala.' });
        const res = roomManager.getRandomTelephonePrompt(
          meta.roomCode,
          meta.playerId
        );
        if (!res.ok) return ack?.({ ok: false, error: res.error });
        ack?.({ ok: true, data: { prompt: res.prompt } });
      }
    );

    on(
      'telephone:submit_text',
      (payload, ack) => {
        const meta = socketMetaById.get(socket.id);
        if (!meta) return ack?.({ ok: false, error: 'No estás en una sala.' });
        const res = roomManager.submitTelephoneText(
          meta.roomCode,
          meta.playerId,
          asText(payload.text)
        );
        if (!res.ok) return ack?.({ ok: false, error: res.error });
        broadcastRoomState(meta.roomCode);
        ack?.({ ok: true });
      }
    );

    on(
      'telephone:save_draft',
      (payload, ack) => {
        const meta = socketMetaById.get(socket.id);
        if (!meta) return ack?.({ ok: false, error: 'No estás en una sala.' });
        const res = roomManager.saveTelephoneDraft(
          meta.roomCode,
          meta.playerId,
          sanitizeOperations(payload.operations, MAX_TELEPHONE_OPERATIONS)
        );
        if (!res.ok) return ack?.({ ok: false, error: res.error });
        ack?.({ ok: true });
      }
    );

    on(
      'telephone:submit_drawing',
      (payload, ack) => {
        const meta = socketMetaById.get(socket.id);
        if (!meta) return ack?.({ ok: false, error: 'No estás en una sala.' });
        const res = roomManager.submitTelephoneDrawing(
          meta.roomCode,
          meta.playerId,
          sanitizeOperations(payload.operations, MAX_TELEPHONE_OPERATIONS)
        );
        if (!res.ok) return ack?.({ ok: false, error: res.error });
        broadcastRoomState(meta.roomCode);
        ack?.({ ok: true });
      }
    );

    on(
      'telephone:album_navigate',
      (payload, ack) => {
        const meta = socketMetaById.get(socket.id);
        if (!meta) return ack?.({ ok: false, error: 'No estás en una sala.' });
        const res = roomManager.navigateTelephoneAlbum(
          meta.roomCode,
          meta.playerId,
          {
            chainIndex: asFiniteNumber(payload.chainIndex, 0),
            visibleSteps: asFiniteNumber(payload.visibleSteps, 1),
          }
        );
        if (!res.ok) return ack?.({ ok: false, error: res.error });
        broadcastRoomState(meta.roomCode);
        ack?.({ ok: true });
      }
    );

    socket.on('disconnect', () => {
      socket.conn.off('packet', onPacket);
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
        playerKey(meta.roomCode, meta.playerId)
      );
      if (!stillHasSocket) {
        roomManager.markDisconnected(meta.roomCode, meta.playerId);
        broadcastRoomState(meta.roomCode);
      }
    });
  });

  // Serve built client in production when client/dist exists
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const clientDistDir = path.resolve(__dirname, '../../client/dist');
  if (fs.existsSync(clientDistDir)) {
    app.use(express.static(clientDistDir));
    // A file from an older version must fail, not come back as the page's HTML
    app.use('/assets', (_req, res) => {
      res.status(404).end();
    });
    app.get('*', (_req, res) => {
      res.sendFile(path.join(clientDistDir, 'index.html'));
    });
  }
  app.use(handleHttpError);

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
