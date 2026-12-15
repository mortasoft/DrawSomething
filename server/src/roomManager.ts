import crypto from 'node:crypto';
import {
  AVATAR_COLORS,
  AVATAR_ICONS,
  AvatarIcon,
  CategorySummary,
  ChatMessage,
  ClearOperation,
  DrawOperation,
  FillOperation,
  MAX_PLAYERS,
  MAX_SPECTATORS,
  MIN_PLAYERS,
  PlayerAvatar,
  PlayerInfo,
  QUICK_MESSAGES,
  QUICK_REACTION_EMOJIS,
  QuickMessageContext,
  QuickReactionEmoji,
  REMATCH_DELAY_SEC,
  ROUND_RESULT_AUTO_ADVANCE_SEC,
  ReactionBroadcast,
  RoomMemberRole,
  RoomPhase,
  RoomSettings,
  RoomStateView,
  RoundGuessEntry,
  RoundRecord,
  ScrabbleTile,
  SpectatorInfo,
  StrokeOperation,
  WORD_BANK,
  WORD_PICK_DURATION_SEC,
  WordEntry,
  generateScrabbleTiles,
  getCategorySummariesFromBank,
  normalizeWord,
  shuffleArray,
} from '@drawsomething/shared';
import type { WordStore } from './wordStore.js';
import {
  RoomWordDeck,
  WordSelector,
  createRoomWordDeck,
  cryptoRandom,
} from './wordSelector.js';

interface InternalPlayer extends PlayerInfo {
  token: string;
}

interface InternalSpectator extends SpectatorInfo {
  token: string;
}

interface InternalGuesserRoundState {
  tiles: ScrabbleTile[];
  bombUsed: boolean;
  guessed: boolean;
  gaveUp: boolean;
  points: number;
  speedBonus: number;
  durationUsedSec: number;
  guessOrder: number | null;
}

interface InternalRoom {
  roomCode: string;
  phase: RoomPhase;
  settings: RoomSettings;
  players: InternalPlayer[];
  spectators: InternalSpectator[];
  currentRound: number;
  drawerId: string | null;
  phaseEndsAt: number | null;
  roundStartedAt: number | null;
  wordChoices: WordEntry[] | null;
  rerollUsed: boolean;
  currentWord: WordEntry | null;
  baseTiles: ScrabbleTile[];
  guesserStates: Map<string, InternalGuesserRoundState>;
  guessCounter: number;
  lastWrongGuess: string | null;
  operations: DrawOperation[];
  redoStack: DrawOperation[];
  wordDeck: RoomWordDeck;
  lastRoundResult: RoundRecord | null;
  history: RoundRecord[];
  messages: ChatMessage[];
  chatCooldowns: Map<string, number>;
  reactionCooldowns: Map<string, number>;
  phaseTimer: ReturnType<typeof setTimeout> | null;
  cleanupTimer: ReturnType<typeof setTimeout> | null;
  lastActivityAt: number;
}

export interface RoomManagerOptions {
  wordPickDurationMs?: number;
  roundAutoAdvanceMs?: number;
  rematchDelayMs?: number;
  roomCleanupGraceMs?: number;
  wordStore?: WordStore;
  onRoomUpdated?: (roomCode: string) => void;
}

const ROOM_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CHAT_COOLDOWN_MS = 500;
const REACTION_COOLDOWN_MS = 250;
const MAX_STORED_MESSAGES = 40;
const MAX_VISIBLE_MESSAGES = 30;

function createRoomCode(): string {
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += ROOM_CODE_CHARS[Math.floor(cryptoRandom() * ROOM_CODE_CHARS.length)];
  }
  return code;
}

export function sanitizeNickname(raw: string): string {
  const trimmed = raw.trim().replace(/\s+/g, ' ');
  return trimmed.slice(0, 18) || 'Jugador';
}

const AVATAR_IMAGE_DATA_RE = /^data:image\/(png|webp);base64,[A-Za-z0-9+/=]+$/;
const MAX_AVATAR_IMAGE_DATA_LEN = 60_000;

export function sanitizeAvatar(raw: unknown): PlayerAvatar {
  if (!raw || typeof raw !== 'object') {
    return { mode: 'initial', icon: null, imageData: null };
  }
  const obj = raw as Partial<PlayerAvatar>;
  if (
    obj.mode === 'icon' &&
    typeof obj.icon === 'string' &&
    AVATAR_ICONS.includes(obj.icon as AvatarIcon)
  ) {
    return { mode: 'icon', icon: obj.icon as AvatarIcon, imageData: null };
  }
  if (
    obj.mode === 'drawing' &&
    typeof obj.imageData === 'string' &&
    obj.imageData.length <= MAX_AVATAR_IMAGE_DATA_LEN &&
    AVATAR_IMAGE_DATA_RE.test(obj.imageData)
  ) {
    return { mode: 'drawing', icon: null, imageData: obj.imageData };
  }
  return { mode: 'initial', icon: null, imageData: null };
}

export class RoomManager {
  private rooms = new Map<string, InternalRoom>();
  private readonly wordSelector = new WordSelector();
  private readonly wordPickDurationMs: number;
  private readonly roundAutoAdvanceMs: number;
  private readonly rematchDelayMs: number;
  private readonly roomCleanupGraceMs: number;
  private readonly wordStore?: WordStore;
  private readonly onRoomUpdated?: (roomCode: string) => void;

  constructor(options: RoomManagerOptions = {}) {
    this.wordPickDurationMs =
      options.wordPickDurationMs ?? WORD_PICK_DURATION_SEC * 1000;
    this.roundAutoAdvanceMs =
      options.roundAutoAdvanceMs ?? ROUND_RESULT_AUTO_ADVANCE_SEC * 1000;
    this.rematchDelayMs =
      options.rematchDelayMs ?? REMATCH_DELAY_SEC * 1000;
    this.roomCleanupGraceMs = options.roomCleanupGraceMs ?? 10 * 60 * 1000;
    this.wordStore = options.wordStore;
    this.onRoomUpdated = options.onRoomUpdated;
  }

  private clearPhaseTimer(room: InternalRoom): void {
    if (room.phaseTimer) {
      clearTimeout(room.phaseTimer);
      room.phaseTimer = null;
    }
  }

  private clearCleanupTimer(room: InternalRoom): void {
    if (room.cleanupTimer) {
      clearTimeout(room.cleanupTimer);
      room.cleanupTimer = null;
    }
  }

  private generateUniqueCode(): string {
    for (let attempt = 0; attempt < 20; attempt++) {
      const code = createRoomCode();
      if (!this.rooms.has(code)) return code;
    }
    return createRoomCode() + String(Date.now()).slice(-2);
  }

  private findPlayer(
    room: InternalRoom,
    playerToken: string
  ): InternalPlayer | undefined {
    return room.players.find((p) => p.token === playerToken);
  }

  private findSpectator(
    room: InternalRoom,
    playerToken: string
  ): InternalSpectator | undefined {
    return room.spectators.find((s) => s.token === playerToken);
  }

  private findMember(
    room: InternalRoom,
    playerToken: string
  ): InternalPlayer | InternalSpectator | undefined {
    return this.findPlayer(room, playerToken) ?? this.findSpectator(room, playerToken);
  }

  private getAvailableCategories(room: InternalRoom): CategorySummary[] {
    if (this.wordStore) {
      return this.wordStore.getCategorySummaries(room.settings.language);
    }
    return getCategorySummariesFromBank(WORD_BANK, room.settings.language);
  }

  private notify(roomCode: string): void {
    this.onRoomUpdated?.(roomCode);
  }

  public dispose(): void {
    for (const room of this.rooms.values()) {
      this.clearPhaseTimer(room);
      this.clearCleanupTimer(room);
    }
    this.rooms.clear();
  }

  public getRoomPlayerTokens(roomCode: string): string[] {
    const room = this.rooms.get(roomCode.toUpperCase());
    if (!room) return [];
    return room.players.map((p) => p.token);
  }

  public getRoomMemberTokens(roomCode: string): string[] {
    const room = this.rooms.get(roomCode.toUpperCase());
    if (!room) return [];
    return [
      ...room.players.map((p) => p.token),
      ...room.spectators.map((s) => s.token),
    ];
  }

  public createRoom(
    playerToken: string,
    nickname: string,
    avatarColor?: string,
    avatar?: PlayerAvatar
  ): { roomCode: string } {
    const roomCode = this.generateUniqueCode();
    const color =
      avatarColor && AVATAR_COLORS.includes(avatarColor as (typeof AVATAR_COLORS)[number])
        ? avatarColor
        : AVATAR_COLORS[0];

    const host: InternalPlayer = {
      id: playerToken,
      token: playerToken,
      nickname: sanitizeNickname(nickname),
      avatarColor: color,
      avatar: sanitizeAvatar(avatar),
      score: 0,
      connected: true,
      isHost: true,
    };

    const room: InternalRoom = {
      roomCode,
      phase: 'lobby',
      settings: {
        totalRounds: 6,
        turnDurationSec: 90,
        language: 'es',
        selectedCategories: [],
      },
      players: [host],
      spectators: [],
      currentRound: 0,
      drawerId: null,
      phaseEndsAt: null,
      roundStartedAt: null,
      wordChoices: null,
      rerollUsed: false,
      currentWord: null,
      baseTiles: [],
      guesserStates: new Map(),
      guessCounter: 0,
      lastWrongGuess: null,
      operations: [],
      redoStack: [],
      wordDeck: createRoomWordDeck(),
      lastRoundResult: null,
      history: [],
      messages: [],
      chatCooldowns: new Map(),
      reactionCooldowns: new Map(),
      phaseTimer: null,
      cleanupTimer: null,
      lastActivityAt: Date.now(),
    };

    this.rooms.set(roomCode, room);
    return { roomCode };
  }

  public joinRoom(
    rawRoomCode: string,
    playerToken: string,
    nickname: string,
    avatarColor?: string,
    options?: { asSpectator?: boolean; avatar?: PlayerAvatar }
  ):
    | { ok: true; roomCode: string; reconnected: boolean; role: RoomMemberRole }
    | { ok: false; error: string; canSpectate?: boolean } {
    const roomCode = rawRoomCode.trim().toUpperCase();
    const room = this.rooms.get(roomCode);
    if (!room) {
      return { ok: false, error: 'Sala no encontrada. Verifica el código.' };
    }

    room.lastActivityAt = Date.now();
    this.clearCleanupTimer(room);

    const existingPlayer = this.findPlayer(room, playerToken);
    if (existingPlayer) {
      existingPlayer.connected = true;
      if (room.phase === 'lobby' && nickname.trim()) {
        existingPlayer.nickname = sanitizeNickname(nickname);
        if (avatarColor) existingPlayer.avatarColor = avatarColor;
        if (options?.avatar) existingPlayer.avatar = sanitizeAvatar(options.avatar);
      }
      return { ok: true, roomCode, reconnected: true, role: 'player' };
    }

    const existingSpectator = this.findSpectator(room, playerToken);
    if (existingSpectator) {
      existingSpectator.connected = true;
      if (nickname.trim()) {
        existingSpectator.nickname = sanitizeNickname(nickname);
      }
      if (avatarColor) existingSpectator.avatarColor = avatarColor;
      if (options?.avatar) {
        existingSpectator.avatar = sanitizeAvatar(options.avatar);
      }
      return { ok: true, roomCode, reconnected: true, role: 'spectator' };
    }

    if (options?.asSpectator) {
      if (room.spectators.length >= MAX_SPECTATORS) {
        return {
          ok: false,
          error: `La sala ya alcanzó el máximo de ${MAX_SPECTATORS} espectadores.`,
        };
      }
      const chosenColor =
        avatarColor &&
        AVATAR_COLORS.includes(avatarColor as (typeof AVATAR_COLORS)[number])
          ? avatarColor
          : AVATAR_COLORS[(room.players.length + room.spectators.length) % AVATAR_COLORS.length];

      room.spectators.push({
        id: playerToken,
        token: playerToken,
        nickname: sanitizeNickname(nickname),
        avatarColor: chosenColor,
        avatar: sanitizeAvatar(options?.avatar),
        connected: true,
      });
      return { ok: true, roomCode, reconnected: false, role: 'spectator' };
    }

    if (room.phase !== 'lobby') {
      return {
        ok: false,
        error: 'La partida ya comenzó. Puedes entrar como espectador.',
        canSpectate: true,
      };
    }

    if (room.players.length >= MAX_PLAYERS) {
      return {
        ok: false,
        error: `La sala ya está llena (máximo ${MAX_PLAYERS} jugadores). Puedes entrar como espectador.`,
        canSpectate: true,
      };
    }

    const usedColors = new Set(room.players.map((p) => p.avatarColor));
    const fallbackColor =
      AVATAR_COLORS.find((c) => !usedColors.has(c)) ??
      AVATAR_COLORS[room.players.length % AVATAR_COLORS.length];
    const chosenColor =
      avatarColor && !usedColors.has(avatarColor) ? avatarColor : fallbackColor;

    room.players.push({
      id: playerToken,
      token: playerToken,
      nickname: sanitizeNickname(nickname),
      avatarColor: chosenColor,
      avatar: sanitizeAvatar(options?.avatar),
      score: 0,
      connected: true,
      isHost: false,
    });

    return { ok: true, roomCode, reconnected: false, role: 'player' };
  }

  public switchRole(
    rawRoomCode: string,
    playerToken: string,
    targetRole: RoomMemberRole
  ): { ok: true } | { ok: false; error: string } {
    const room = this.rooms.get(rawRoomCode.toUpperCase());
    if (!room) return { ok: false, error: 'Sala no encontrada.' };

    if (targetRole === 'player') {
      if (room.phase !== 'lobby' && room.phase !== 'game_over') {
        return {
          ok: false,
          error: 'Solo puedes unirte como jugador en el lobby o al terminar la partida.',
        };
      }
      if (this.findPlayer(room, playerToken)) {
        return { ok: true };
      }
      const specIdx = room.spectators.findIndex((s) => s.token === playerToken);
      if (specIdx === -1) {
        return { ok: false, error: 'No perteneces a esta sala.' };
      }
      if (room.players.length >= MAX_PLAYERS) {
        return {
          ok: false,
          error: `La sala ya está llena (máximo ${MAX_PLAYERS} jugadores).`,
        };
      }
      const [spec] = room.spectators.splice(specIdx, 1);
      room.players.push({
        id: spec.id,
        token: spec.token,
        nickname: spec.nickname,
        avatarColor: spec.avatarColor,
        avatar: spec.avatar,
        score: 0,
        connected: spec.connected,
        isHost: room.players.length === 0,
      });
      room.lastActivityAt = Date.now();
      return { ok: true };
    }

    if (room.phase !== 'lobby') {
      return {
        ok: false,
        error: 'Solo puedes cambiar a espectador desde el lobby.',
      };
    }
    if (this.findSpectator(room, playerToken)) {
      return { ok: true };
    }
    const pIdx = room.players.findIndex((p) => p.token === playerToken);
    if (pIdx === -1) {
      return { ok: false, error: 'No perteneces a esta sala.' };
    }
    if (room.players.length < 2) {
      return {
        ok: false,
        error: 'Debe quedar al menos 1 jugador en la sala.',
      };
    }
    if (room.spectators.length >= MAX_SPECTATORS) {
      return {
        ok: false,
        error: `La sala ya alcanzó el máximo de ${MAX_SPECTATORS} espectadores.`,
      };
    }

    const [player] = room.players.splice(pIdx, 1);
    if (!room.players.some((p) => p.isHost) && room.players.length > 0) {
      room.players[0].isHost = true;
    }
    room.spectators.push({
      id: player.id,
      token: player.token,
      nickname: player.nickname,
      avatarColor: player.avatarColor,
      avatar: player.avatar,
      connected: player.connected,
    });
    room.lastActivityAt = Date.now();
    return { ok: true };
  }

  public updateAvatar(
    rawRoomCode: string,
    playerToken: string,
    payload: { avatarColor?: string; avatar?: PlayerAvatar }
  ): { ok: true } | { ok: false; error: string } {
    const room = this.rooms.get(rawRoomCode.toUpperCase());
    if (!room) return { ok: false, error: 'Sala no encontrada.' };

    const player = this.findPlayer(room, playerToken);
    const spectator = !player ? this.findSpectator(room, playerToken) : undefined;
    const member = player ?? spectator;
    if (!member) {
      return { ok: false, error: 'No perteneces a esta sala.' };
    }

    if (player && room.phase !== 'lobby' && room.phase !== 'game_over') {
      return {
        ok: false,
        error: 'Solo puedes cambiar tu avatar en el lobby o al terminar la partida.',
      };
    }

    if (
      payload.avatarColor &&
      AVATAR_COLORS.includes(payload.avatarColor as (typeof AVATAR_COLORS)[number])
    ) {
      member.avatarColor = payload.avatarColor;
    }
    if (payload.avatar !== undefined) {
      member.avatar = sanitizeAvatar(payload.avatar);
    }

    room.lastActivityAt = Date.now();
    return { ok: true };
  }

  public markDisconnected(roomCode: string, playerToken: string): void {
    const room = this.rooms.get(roomCode);
    if (!room) return;
    const member = this.findMember(room, playerToken);
    if (!member) return;
    member.connected = false;

    const anyoneConnected =
      room.players.some((p) => p.connected) ||
      room.spectators.some((s) => s.connected);
    if (!anyoneConnected) {
      this.clearCleanupTimer(room);
      room.cleanupTimer = setTimeout(() => {
        const latest = this.rooms.get(roomCode);
        if (
          latest &&
          !latest.players.some((p) => p.connected) &&
          !latest.spectators.some((s) => s.connected)
        ) {
          this.clearPhaseTimer(latest);
          this.rooms.delete(roomCode);
        }
      }, this.roomCleanupGraceMs);
    }
  }

  public leaveRoom(roomCode: string, playerToken: string): { deleted: boolean } {
    const room = this.rooms.get(roomCode);
    if (!room) return { deleted: true };

    const specIdx = room.spectators.findIndex((s) => s.token === playerToken);
    if (specIdx !== -1) {
      room.spectators.splice(specIdx, 1);
      if (room.players.length === 0 && room.spectators.length === 0) {
        this.clearPhaseTimer(room);
        this.clearCleanupTimer(room);
        this.rooms.delete(roomCode);
        return { deleted: true };
      }
      return { deleted: false };
    }

    const idx = room.players.findIndex((p) => p.token === playerToken);
    if (idx === -1) return { deleted: false };

    room.players.splice(idx, 1);

    if (room.players.length === 0) {
      if (room.spectators.length > 0) {
        const [promoted] = room.spectators.splice(0, 1);
        this.clearPhaseTimer(room);
        room.phase = 'lobby';
        room.currentRound = 0;
        room.drawerId = null;
        room.phaseEndsAt = null;
        room.roundStartedAt = null;
        room.wordChoices = null;
        room.currentWord = null;
        room.baseTiles = [];
        room.guesserStates.clear();
        room.guessCounter = 0;
        room.operations = [];
        room.redoStack = [];
        room.lastRoundResult = null;
        room.history = [];
        room.players.push({
          id: promoted.id,
          token: promoted.token,
          nickname: promoted.nickname,
          avatarColor: promoted.avatarColor,
          avatar: promoted.avatar,
          score: 0,
          connected: promoted.connected,
          isHost: true,
        });
        return { deleted: false };
      }

      this.clearPhaseTimer(room);
      this.clearCleanupTimer(room);
      this.rooms.delete(roomCode);
      return { deleted: true };
    }

    if (!room.players.some((p) => p.isHost)) {
      room.players[0].isHost = true;
    }

    if (room.phase !== 'lobby') {
      if (room.players.length < MIN_PLAYERS) {
        this.clearPhaseTimer(room);
        room.phase = 'lobby';
        room.currentRound = 0;
        room.drawerId = null;
        room.phaseEndsAt = null;
        room.roundStartedAt = null;
        room.wordChoices = null;
        room.currentWord = null;
        room.baseTiles = [];
        room.guesserStates.clear();
        room.guessCounter = 0;
        room.operations = [];
        room.redoStack = [];
        room.lastRoundResult = null;
        room.messages = [];
        room.chatCooldowns.clear();
        room.reactionCooldowns.clear();
        room.players[0].score = 0;
      } else if (room.drawerId === playerToken) {
        if (room.phase === 'choosing_word' || room.phase === 'drawing') {
          const nextDrawer = room.players[idx % room.players.length];
          room.drawerId = nextDrawer.id;
          this.beginChoosingWord(room);
        }
      } else if (room.phase === 'drawing') {
        room.guesserStates.delete(playerToken);
        if (this.areAllGuessersDone(room)) {
          this.finishRound(room);
        }
      }
    }

    return { deleted: false };
  }

  public updateSettings(
    roomCode: string,
    playerToken: string,
    partial: Partial<RoomSettings>
  ): { ok: true } | { ok: false; error: string } {
    const room = this.rooms.get(roomCode);
    if (!room) return { ok: false, error: 'Sala no encontrada.' };

    const player = this.findPlayer(room, playerToken);
    if (!player?.isHost) {
      return { ok: false, error: 'Solo el anfitrión puede cambiar los ajustes.' };
    }
    if (room.phase !== 'lobby') {
      return { ok: false, error: 'No puedes cambiar ajustes durante la partida.' };
    }

    if (
      partial.totalRounds &&
        ([4, 6, 8, 10, 12] as const).includes(partial.totalRounds)
    ) {
      room.settings.totalRounds = partial.totalRounds;
    }
    if (
      partial.turnDurationSec &&
      ([60, 90, 120] as const).includes(partial.turnDurationSec)
    ) {
      room.settings.turnDurationSec = partial.turnDurationSec;
    }
    if (
      partial.language &&
      (partial.language === 'es' || partial.language === 'en') &&
      partial.language !== room.settings.language
    ) {
      room.settings.language = partial.language;
      room.settings.selectedCategories = [];
      room.wordDeck = createRoomWordDeck();
    }

    if (Array.isArray(partial.selectedCategories)) {
      const available = this.getAvailableCategories(room);
      const canonicalMap = new Map(
        available.map((c) => [c.name.toLocaleLowerCase(room.settings.language), c.name])
      );
      const validSet = new Set<string>();
      for (const rawCat of partial.selectedCategories) {
        if (typeof rawCat !== 'string') continue;
        const match = canonicalMap.get(
          rawCat.trim().toLocaleLowerCase(room.settings.language)
        );
        if (match) validSet.add(match);
      }
      const nextCategories = Array.from(validSet);
      room.settings.selectedCategories =
        nextCategories.length >= available.length ? [] : nextCategories;
      room.wordDeck = createRoomWordDeck();
    }

    room.lastActivityAt = Date.now();
    return { ok: true };
  }

  public startGame(
    roomCode: string,
    playerToken: string
  ): { ok: true } | { ok: false; error: string } {
    const room = this.rooms.get(roomCode);
    if (!room) return { ok: false, error: 'Sala no encontrada.' };

    const player = this.findPlayer(room, playerToken);
    if (!player?.isHost) {
      return { ok: false, error: 'Solo el anfitrión puede iniciar la partida.' };
    }
    if (room.players.length < 2) {
      return { ok: false, error: 'Se necesitan 2 jugadores para empezar.' };
    }
    if (room.phase !== 'lobby') {
      return { ok: false, error: 'La partida ya está en curso.' };
    }

    this.resetMatchState(room);
    this.beginChoosingWord(room);
    return { ok: true };
  }

  public rematch(
    roomCode: string,
    playerToken: string
  ): { ok: true } | { ok: false; error: string } {
    const room = this.rooms.get(roomCode);
    if (!room) return { ok: false, error: 'Sala no encontrada.' };
    if (!this.findPlayer(room, playerToken)) {
      return { ok: false, error: 'No perteneces a esta sala.' };
    }
    if (room.players.length < 2) {
      return { ok: false, error: 'Se necesitan 2 jugadores para la revancha.' };
    }
    if (room.phase !== 'game_over') {
      return { ok: false, error: 'La partida aún no ha terminado.' };
    }

    const now = Date.now();
    if (room.phaseEndsAt && now < room.phaseEndsAt) {
      const remainingSec = Math.max(
        1,
        Math.ceil((room.phaseEndsAt - now) / 1000)
      );
      return {
        ok: false,
        error: `Espera ${remainingSec}s para iniciar la revancha y poder ver todos los dibujos.`,
      };
    }

    this.resetMatchState(room);
    this.beginChoosingWord(room);
    return { ok: true };
  }

  private resetMatchState(room: InternalRoom): void {
    this.clearPhaseTimer(room);
    for (const p of room.players) {
      p.score = 0;
    }
    room.currentRound = 1;
    room.drawerId = room.players[0].id;
    room.baseTiles = [];
    room.guesserStates.clear();
    room.guessCounter = 0;
    room.history = [];
    room.lastRoundResult = null;
    room.messages = [];
    room.chatCooldowns.clear();
    room.reactionCooldowns.clear();
  }

  private beginChoosingWord(room: InternalRoom): void {
    this.clearPhaseTimer(room);
    room.phase = 'choosing_word';
    const pair = this.wordSelector.drawPair(
      room.wordDeck,
      room.settings.language,
      room.players.map((p) => p.token),
      this.wordStore?.getBank(),
      undefined,
      room.settings.selectedCategories
    );
    room.wordChoices = pair;
    room.rerollUsed = false;
    room.currentWord = null;
    room.baseTiles = [];
    room.guesserStates.clear();
    room.guessCounter = 0;
    room.lastWrongGuess = null;
    room.operations = [];
    room.redoStack = [];
    room.lastRoundResult = null;
    room.roundStartedAt = null;
    room.phaseEndsAt = Date.now() + this.wordPickDurationMs;
    room.lastActivityAt = Date.now();

    room.phaseTimer = setTimeout(() => {
      if (room.phase === 'choosing_word' && room.wordChoices?.[0] && room.drawerId) {
        this.pickWord(room.roomCode, room.drawerId, room.wordChoices[0].normalized);
        this.notify(room.roomCode);
      }
    }, this.wordPickDurationMs);
  }

  public rerollWords(
    roomCode: string,
    playerToken: string
  ): { ok: true } | { ok: false; error: string } {
    const room = this.rooms.get(roomCode);
    if (!room) return { ok: false, error: 'Sala no encontrada.' };
    if (room.phase !== 'choosing_word') {
      return { ok: false, error: 'No estás eligiendo palabra.' };
    }
    if (room.drawerId !== playerToken) {
      return { ok: false, error: 'Solo el dibujante puede cambiar palabras.' };
    }
    if (room.rerollUsed) {
      return { ok: false, error: 'Ya usaste el cambio de palabras en este turno.' };
    }

    const currentChoices = new Set(
      (room.wordChoices ?? []).map((w) => w.normalized)
    );

    room.wordChoices = this.wordSelector.drawPair(
      room.wordDeck,
      room.settings.language,
      room.players.map((p) => p.token),
      this.wordStore?.getBank(),
      currentChoices,
      room.settings.selectedCategories
    );
    room.rerollUsed = true;
    room.lastActivityAt = Date.now();
    return { ok: true };
  }

  public pickWord(
    roomCode: string,
    playerToken: string,
    normalizedChoice: string
  ): { ok: true } | { ok: false; error: string } {
    const room = this.rooms.get(roomCode);
    if (!room) return { ok: false, error: 'Sala no encontrada.' };
    if (room.phase !== 'choosing_word') {
      return { ok: false, error: 'El turno ya comenzó.' };
    }
    if (room.drawerId !== playerToken) {
      return { ok: false, error: 'Solo el dibujante puede elegir la palabra.' };
    }

    const target = normalizeWord(normalizedChoice);
    const selected = room.wordChoices?.find((w) => w.normalized === target);
    if (!selected) {
      return { ok: false, error: 'Palabra inválida.' };
    }

    this.clearPhaseTimer(room);
    room.currentWord = selected;
    room.wordChoices = null;
      room.baseTiles = generateScrabbleTiles(
        selected.normalized,
        room.settings.language,
        cryptoRandom
      );
    room.guesserStates.clear();
    room.guessCounter = 0;
    for (const p of room.players) {
      if (p.id === room.drawerId) continue;
      room.guesserStates.set(p.id, {
        tiles: room.baseTiles.map((t) => ({ ...t })),
        bombUsed: false,
        guessed: false,
        gaveUp: false,
        points: 0,
        speedBonus: 0,
        durationUsedSec: room.settings.turnDurationSec,
        guessOrder: null,
      });
    }
    room.phase = 'drawing';
    room.roundStartedAt = Date.now();
    const durationMs = room.settings.turnDurationSec * 1000;
    room.phaseEndsAt = Date.now() + durationMs;
    room.lastActivityAt = Date.now();

    room.phaseTimer = setTimeout(() => {
      if (room.phase === 'drawing') {
        this.finishRound(room);
        this.notify(room.roomCode);
      }
    }, durationMs);

    return { ok: true };
  }

  public isActiveDrawer(roomCode: string, playerToken: string): boolean {
    const room = this.rooms.get(roomCode);
    return Boolean(
      room && room.phase === 'drawing' && room.drawerId === playerToken
    );
  }

  public commitOperation(
    roomCode: string,
    playerToken: string,
    op: StrokeOperation | FillOperation | ClearOperation
  ): { ok: true } | { ok: false; error: string } {
    const room = this.rooms.get(roomCode);
    if (!room) return { ok: false, error: 'Sala no encontrada.' };
    if (room.phase !== 'drawing' || room.drawerId !== playerToken) {
      return { ok: false, error: 'No tienes permiso para dibujar ahora.' };
    }

    if (!room.operations.some((existing) => existing.id === op.id)) {
      room.operations.push(op);
      room.redoStack = [];
    }
    room.lastActivityAt = Date.now();
    return { ok: true };
  }

  public undo(
    roomCode: string,
    playerToken: string
  ): { ok: true; operations: DrawOperation[]; canRedo: boolean } | { ok: false; error: string } {
    const room = this.rooms.get(roomCode);
    if (!room) return { ok: false, error: 'Sala no encontrada.' };
    if (room.phase !== 'drawing' || room.drawerId !== playerToken) {
      return { ok: false, error: 'Solo el dibujante puede deshacer.' };
    }

    const popped = room.operations.pop();
    if (popped) {
      room.redoStack.push(popped);
    }
    room.lastActivityAt = Date.now();
    return {
      ok: true,
      operations: room.operations,
      canRedo: room.redoStack.length > 0,
    };
  }

  public redo(
    roomCode: string,
    playerToken: string
  ): { ok: true; operations: DrawOperation[]; canRedo: boolean } | { ok: false; error: string } {
    const room = this.rooms.get(roomCode);
    if (!room) return { ok: false, error: 'Sala no encontrada.' };
    if (room.phase !== 'drawing' || room.drawerId !== playerToken) {
      return { ok: false, error: 'Solo el dibujante puede rehacer.' };
    }

    const restored = room.redoStack.pop();
    if (restored) {
      room.operations.push(restored);
    }
    room.lastActivityAt = Date.now();
    return {
      ok: true,
      operations: room.operations,
      canRedo: room.redoStack.length > 0,
    };
  }

  private areAllGuessersDone(room: InternalRoom): boolean {
    const activeGuessers = room.players.filter((p) => p.id !== room.drawerId);
    if (activeGuessers.length === 0) return true;
    return activeGuessers.every((p) => {
      const g = room.guesserStates.get(p.id);
      return !g || g.guessed || g.gaveUp;
    });
  }

  public useBomb(
    roomCode: string,
    playerToken: string
  ): { ok: true; tiles: ScrabbleTile[] } | { ok: false; error: string } {
    const room = this.rooms.get(roomCode);
    if (!room) return { ok: false, error: 'Sala no encontrada.' };
      if (room.phase !== 'drawing' || room.drawerId === playerToken) {
        return { ok: false, error: 'Solo quien adivina puede usar la bomba.' };
      }
        const gState = room.guesserStates.get(playerToken);
        if (!gState || !room.currentWord) {
          return { ok: false, error: 'Solo quien adivina puede usar la bomba.' };
        }
        if (gState.guessed || gState.gaveUp) {
          return { ok: false, error: 'Ya terminaste tu turno en esta ronda.' };
        }
        if (gState.bombUsed) {
          return { ok: false, error: 'La bomba ya fue usada en este turno.' };
        }

        const requiredCounts = new Map<string, number>();
        for (const ch of room.currentWord.normalized) {
          requiredCounts.set(ch, (requiredCounts.get(ch) ?? 0) + 1);
        }

        const distractorIndices: number[] = [];
          gState.tiles.forEach((tile, idx) => {
            const rem = requiredCounts.get(tile.letter) ?? 0;
            if (rem > 0) {
              requiredCounts.set(tile.letter, rem - 1);
            } else {
              distractorIndices.push(idx);
            }
          });

          const toEliminate = shuffleArray(distractorIndices, cryptoRandom).slice(0, 4);
          for (const idx of toEliminate) {
            gState.tiles[idx] = { ...gState.tiles[idx], eliminated: true };
          }

          gState.bombUsed = true;
          room.lastActivityAt = Date.now();
          return { ok: true, tiles: gState.tiles.map((t) => ({ ...t })) };
        }

  public submitGuess(
          roomCode: string,
          playerToken: string,
          rawGuess: string
        ):
          | { ok: true; correct: boolean; normalizedGuess: string; nickname: string }
          | { ok: false; error: string } {
          const room = this.rooms.get(roomCode);
          if(!room) return { ok: false, error: 'Sala no encontrada.' };
          const player = this.findPlayer(room, playerToken);
          if (!player || room.phase !== 'drawing' || room.drawerId === playerToken) {
            return { ok: false, error: 'No puedes adivinar en este momento.' };
          }
          if (!room.currentWord) {
            return { ok: false, error: 'No hay palabra activa.' };
          }
          const gState = room.guesserStates.get(playerToken);
          if (!gState) {
            return { ok: false, error: 'No puedes adivinar en este momento.' };
          }
          if (gState.guessed) {
            return { ok: false, error: 'Ya adivinaste la palabra en esta ronda.' };
          }
          if (gState.gaveUp) {
            return { ok: false, error: 'Ya te rendiste en esta ronda.' };
          }

          const normalizedGuess = normalizeWord(rawGuess);
          if (!normalizedGuess) {
            return { ok: false, error: 'Ingresa una palabra válida.' };
          }

          const now = Date.now();
          room.lastActivityAt = now;

          if (normalizedGuess === room.currentWord.normalized) {
            const totalMs = room.settings.turnDurationSec * 1000;
            const remainingMs = Math.max(0, (room.phaseEndsAt ?? now) - now);
            const durationUsedSec = room.roundStartedAt
              ? Math.min(
                room.settings.turnDurationSec,
                Math.max(1, Math.round((now - room.roundStartedAt) / 1000))
              )
              : room.settings.turnDurationSec;

            const basePoints = room.currentWord.points;
            const speedBonus = Math.round((remainingMs / totalMs) * 100);
            const points = Math.round(
              (basePoints + speedBonus) * (gState.bombUsed ? 0.75 : 1)
            );

            room.guessCounter += 1;
            gState.guessed = true;
            gState.points = points;
            gState.speedBonus = speedBonus;
            gState.durationUsedSec = durationUsedSec;
            gState.guessOrder = room.guessCounter;

            player.score += points;

            if (this.areAllGuessersDone(room)) {
              this.finishRound(room);
            }

            return {
              ok: true,
              correct: true,
              normalizedGuess,
              nickname: player.nickname,
            };
          }

          room.lastWrongGuess = normalizedGuess;
          return {
            ok: true,
            correct: false,
            normalizedGuess,
            nickname: player.nickname,
          };
        }

  public giveUp(
          roomCode: string,
          playerToken: string
        ): { ok: true } | { ok: false; error: string } {
    const room = this.rooms.get(roomCode);
    if (!room) return { ok: false, error: 'Sala no encontrada.' };
      if (room.phase !== 'drawing' || room.drawerId === playerToken) {
        return { ok: false, error: 'Solo quien adivina puede rendirse.' };
      }
      const gState = room.guesserStates.get(playerToken);
      if (!gState || gState.guessed || gState.gaveUp) {
        return { ok: false, error: 'Ya terminaste tu turno en esta ronda.' };
      }

      gState.gaveUp = true;
      room.lastActivityAt = Date.now();

      if (this.areAllGuessersDone(room)) {
        this.finishRound(room);
      }

      return { ok: true };
    }

  private finishRound(room: InternalRoom): void {
    this.clearPhaseTimer(room);
    if (!room.currentWord || !room.drawerId) return;

    const now = Date.now();
    const roundDurationSec = room.roundStartedAt
      ? Math.min(
        room.settings.turnDurationSec,
        Math.max(1, Math.round((now - room.roundStartedAt) / 1000))
      )
      : room.settings.turnDurationSec;

    const guesses: RoundGuessEntry[] = [];
    for (const p of room.players) {
      if (p.id === room.drawerId) continue;
      const g = room.guesserStates.get(p.id);
      if (!g) continue;
      guesses.push({
        playerId: p.id,
        guessed: g.guessed,
        gaveUp: g.gaveUp,
        bombUsed: g.bombUsed,
        points: g.points,
        speedBonus: g.speedBonus,
        durationUsedSec: g.guessed ? g.durationUsedSec : roundDurationSec,
        guessOrder: g.guessOrder,
      });
    }

    guesses.sort((a, b) => {
      if (a.guessed !== b.guessed) return a.guessed ? -1 : 1;
      if (a.guessOrder !== null && b.guessOrder !== null) {
        return a.guessOrder - b.guessOrder;
      }
      if (a.gaveUp !== b.gaveUp) return a.gaveUp ? 1 : -1;
      return 0;
    });

    const solved = guesses.filter((g) => g.guessed);
    const anyGuessed = solved.length > 0;
    const allGaveUp =
      !anyGuessed && guesses.length > 0 && guesses.every((g) => g.gaveUp);

    const basePoints = anyGuessed ? room.currentWord.points : 0;
    let drawerPoints = 0;
    if (anyGuessed) {
      const avgSpeedBonus =
        solved.reduce((acc, g) => acc + g.speedBonus, 0) / solved.length;
      const solveRatio = solved.length / Math.max(1, guesses.length);
      drawerPoints = Math.round(
        (basePoints * 0.75 + avgSpeedBonus * 0.5) * (0.6 + 0.4 * solveRatio)
      );
    }

    const drawer = room.players.find((p) => p.id === room.drawerId);
    if (drawer) drawer.score += drawerPoints;

    const primaryGuess = solved[0] ?? guesses[0] ?? null;

    const record: RoundRecord = {
      roundNumber: room.currentRound,
      drawerId: room.drawerId,
      guesserId: primaryGuess?.playerId ?? null,
      word: room.currentWord.word,
      normalizedWord: room.currentWord.normalized,
      category: room.currentWord.category,
      difficulty: room.currentWord.difficulty,
      guessed: anyGuessed,
      gaveUp: allGaveUp,
      bombUsed: solved.some((g) => g.bombUsed),
      guesserPoints: primaryGuess?.points ?? 0,
      drawerPoints,
      basePoints,
      speedBonus: primaryGuess?.speedBonus ?? 0,
      durationUsedSec: primaryGuess?.guessed
        ? primaryGuess.durationUsedSec
        : roundDurationSec,
      guesses,
      operations: room.operations.map((op) => ({ ...op })),
    };

    room.history.push(record);
    room.lastRoundResult = record;
    room.phase = 'round_end';
    room.phaseEndsAt = Date.now() + this.roundAutoAdvanceMs;
    room.lastActivityAt = Date.now();

    room.phaseTimer = setTimeout(() => {
      if (room.phase === 'round_end') {
        this.advanceAfterRoundEnd(room);
        this.notify(room.roomCode);
      }
    }, this.roundAutoAdvanceMs);
  }

  public advanceRound(
    roomCode: string,
    playerToken: string
  ): { ok: true } | { ok: false; error: string } {
    const room = this.rooms.get(roomCode);
    if (!room) return { ok: false, error: 'Sala no encontrada.' };
    if (!this.findPlayer(room, playerToken)) {
      return { ok: false, error: 'No perteneces a esta sala.' };
    }
    if (room.phase !== 'round_end') {
      return { ok: false, error: 'No estás en resumen de ronda.' };
    }

    this.advanceAfterRoundEnd(room);
    return { ok: true };
  }

  private advanceAfterRoundEnd(room: InternalRoom): void {
    this.clearPhaseTimer(room);
    if (room.currentRound >= room.settings.totalRounds) {
      room.phase = 'game_over';
      room.phaseEndsAt =
        this.rematchDelayMs > 0 ? Date.now() + this.rematchDelayMs : null;
      room.lastActivityAt = Date.now();
      return;
    }

    room.currentRound += 1;
    const curIdx = room.players.findIndex((p) => p.id === room.drawerId);
    const nextIdx = curIdx === -1 ? 0 : (curIdx + 1) % room.players.length;
    room.drawerId = room.players[nextIdx].id;
    this.beginChoosingWord(room);
  }

  public sendChatMessage(
    rawRoomCode: string,
    playerToken: string,
    messageId: string
  ): { ok: true; message: ChatMessage } | { ok: false; error: string } {
    const room = this.rooms.get(rawRoomCode.toUpperCase());
    if (!room) return { ok: false, error: 'Sala no encontrada.' };
    const member = this.findMember(room, playerToken);
    if (!member) {
      return { ok: false, error: 'No perteneces a esta sala.' };
    }

    const context: QuickMessageContext =
      room.phase === 'lobby' ? 'lobby' : 'game';
    const definition = QUICK_MESSAGES.find(
      (entry) =>
        entry.id === messageId && entry.contexts.includes(context)
    );
    if (!definition) {
      return { ok: false, error: 'Mensaje rápido no válido.' };
    }

    const now = Date.now();
    const lastSentAt = room.chatCooldowns.get(playerToken) ?? 0;
    if (now - lastSentAt < CHAT_COOLDOWN_MS) {
      return {
        ok: false,
        error: 'Espera un momento antes de enviar otro mensaje.',
      };
    }
    room.chatCooldowns.set(playerToken, now);

    const message: ChatMessage = {
      id: crypto.randomUUID(),
      playerId: member.id,
      nickname: member.nickname,
      avatarColor: member.avatarColor,
      avatar: member.avatar,
      text: definition.text,
      context,
      createdAt: now,
    };
    room.messages.push(message);
    if (room.messages.length > MAX_STORED_MESSAGES) {
      room.messages = room.messages.slice(-MAX_STORED_MESSAGES);
    }
    room.lastActivityAt = now;
    return { ok: true, message };
  }

  public sendReaction(
    rawRoomCode: string,
    playerToken: string,
    rawEmoji: string
  ): { ok: true; reaction: ReactionBroadcast } | { ok: false; error: string } {
    const room = this.rooms.get(rawRoomCode.toUpperCase());
    if (!room) return { ok: false, error: 'Sala no encontrada.' };
    const member = this.findMember(room, playerToken);
    if (!member) {
      return { ok: false, error: 'No perteneces a esta sala.' };
    }

    if (
      typeof rawEmoji !== 'string' ||
      !QUICK_REACTION_EMOJIS.includes(rawEmoji as QuickReactionEmoji)
    ) {
      return { ok: false, error: 'Reacción no válida.' };
    }

    const now = Date.now();
    const lastSentAt = room.reactionCooldowns.get(playerToken) ?? 0;
    if (now - lastSentAt < REACTION_COOLDOWN_MS) {
      return { ok: false, error: 'Demasiadas reacciones seguidas.' };
    }
    room.reactionCooldowns.set(playerToken, now);

    const reaction: ReactionBroadcast = {
      id: crypto.randomUUID(),
      emoji: rawEmoji as QuickReactionEmoji,
      playerId: member.id,
      nickname: member.nickname,
      avatarColor: member.avatarColor,
      avatar: member.avatar,
      createdAt: now,
    };
    room.lastActivityAt = now;
    return { ok: true, reaction };
  }

  public getStateView(
    rawRoomCode: string,
    playerToken: string
  ): RoomStateView | null {
    const room = this.rooms.get(rawRoomCode.toUpperCase());
    if (!room) return null;

    const player = this.findPlayer(room, playerToken);
    const spectator = !player ? this.findSpectator(room, playerToken) : undefined;
    const me = player ?? spectator;
    if (!me) return null;

    const meRole: RoomMemberRole = player ? 'player' : 'spectator';
    const isDrawer = Boolean(player && player.id === room.drawerId);
    const myGuessState =
      player && !isDrawer ? room.guesserStates.get(player.id) : undefined;
    const meGuessed = Boolean(myGuessState?.guessed);
    const meGaveUp = Boolean(myGuessState?.gaveUp);

    const hideSecret =
      !isDrawer &&
      !meGuessed &&
      (room.phase === 'choosing_word' || room.phase === 'drawing');

    const guessedPlayerIds: string[] = [];
    const gaveUpPlayerIds: string[] = [];
    for (const p of room.players) {
      const g = room.guesserStates.get(p.id);
      if (g?.guessed) guessedPlayerIds.push(p.id);
      if (g?.gaveUp) gaveUpPlayerIds.push(p.id);
    }

    const singleGuesserId =
      room.players.length === 2
        ? (room.players.find((p) => p.id !== room.drawerId)?.id ?? null)
        : null;

    return {
      roomCode: room.roomCode,
      phase: room.phase,
      settings: {
        ...room.settings,
        selectedCategories: [...room.settings.selectedCategories],
      },
      players: room.players.map(({ token: _t, ...pub }) => ({ ...pub })),
      spectators: room.spectators.map(({ token: _t, ...pub }) => ({ ...pub })),
      meId: me.id,
      meRole,
      availableCategories: this.getAvailableCategories(room),
      currentRound: room.currentRound,
      drawerId: room.drawerId,
      guesserId: singleGuesserId,
      guessedPlayerIds,
      gaveUpPlayerIds,
      meGuessed,
      meGaveUp,
      phaseEndsAt: room.phaseEndsAt,
      wordChoices: isDrawer ? room.wordChoices : null,
      rerollUsed: room.rerollUsed,
      currentWord: hideSecret ? null : room.currentWord,
      wordLength: room.currentWord ? room.currentWord.normalized.length : 0,
      wordCategory: room.currentWord ? room.currentWord.category : null,
      wordDifficulty: room.currentWord ? room.currentWord.difficulty : null,
      wordPoints: room.currentWord ? room.currentWord.points : null,
      tiles: isDrawer
        ? room.baseTiles
        : (myGuessState?.tiles ?? room.baseTiles),
      bombUsed: Boolean(myGuessState?.bombUsed),
      lastWrongGuess: room.lastWrongGuess,
      operations: room.operations,
      canRedo: isDrawer && room.redoStack.length > 0,
      lastRoundResult: room.lastRoundResult,
      history: room.phase === 'game_over' ? room.history : [],
      messages: room.messages.slice(-MAX_VISIBLE_MESSAGES),
    };
  }
}
