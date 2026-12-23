import crypto from 'node:crypto';
import {
  AVATAR_COLORS,
  AVATAR_ICONS,
  AvatarIcon,
  CHAOS_GIANT_BRUSH_SIZE,
  CHAOS_MODIFIERS,
  COLLABORATIVE_RELAY_TURN_SEC,
  CategorySummary,
  ChaosModifierId,
  ChatMessage,
  ClearOperation,
  CollaborativeStyle,
  DrawOperation,
  FillOperation,
  GameMode,
  LimitedInkBudget,
  MAX_PLAYERS,
  MAX_SPECTATORS,
  MIN_PLAYERS,
  MIN_PLAYERS_COLLABORATIVE,
  OneLineMaxStrokes,
  PRESET_PALETTE,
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
  StrokeStartPayload,
  TELEPHONE_TEXT_DURATION_SEC,
  TelephoneAlbumState,
  TelephoneChain,
  TelephoneStep,
  TelephoneStepKind,
  TelephoneTaskView,
  WORD_BANK,
  WORD_PICK_DURATION_SEC,
  WordEntry,
  calculateStrokeLength,
  clipStrokeToInkBudget,
  computeDrawerPoints,
  computeDrawingDetailMetrics,
  computeGuesserScore,
  generateScrabbleTiles,
  getCategorySummariesFromBank,
  normalizeWord,
  formatDisplayWord,
  getPointsForDifficulty,
  MIN_WORD_LENGTH,
  MAX_WORD_LENGTH,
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
  /** Same value as the public `id`. The secret session token stays in index.ts. */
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
  isPublicMatch: boolean;
  phase: RoomPhase;
  settings: RoomSettings;
  players: InternalPlayer[];
  spectators: InternalSpectator[];
  currentRound: number;
  drawerId: string | null;
  drawerIds: string[];
  activeRelayIndex: 0 | 1;
  relayTurnEndsAt: number | null;
  relayTimer: ReturnType<typeof setInterval> | null;
  drawerAssignedColors: Record<string, string>;
  inkUsed: number;
  telephoneStepIndex: number;
  telephoneTotalSteps: number;
  telephoneChains: TelephoneChain[];
  telephoneSubmissions: Map<string, { text?: string; operations?: DrawOperation[] }>;
  telephoneDrafts: Map<string, DrawOperation[]>;
  telephoneAlbum: TelephoneAlbumState | null;
  chaosModifier: ChaosModifierId | null;
  chaosColors: string[];
  chaosQueue: ChaosModifierId[];
  lastChaosModifier: ChaosModifierId | null;
  activeTurnDurationSec: number;
  phaseEndsAt: number | null;
  roundStartedAt: number | null;
  wordChoices: WordEntry[] | null;
  rerollUsed: boolean;
  extraRerollsUsed: Record<string, number>;
  limitedInkRefunds: Record<string, number>;
  currentWord: WordEntry | null;
  baseTiles: ScrabbleTile[];
  guesserStates: Map<string, InternalGuesserRoundState>;
  roundGuesserIds: string[];
  guessCounter: number;
  lastWrongGuess: string | null;
  lastWrongGuessAt: Map<string, number>;
  operations: DrawOperation[];
  redoStack: DrawOperation[];
  wordDeck: RoomWordDeck;
  customQueue: WordEntry[];
  lastRoundResult: RoundRecord | null;
  history: RoundRecord[];
  messages: ChatMessage[];
  chatCooldowns: Map<string, number>;
  reactionCooldowns: Map<string, number>;
  phaseTimer: ReturnType<typeof setTimeout> | null;
  cleanupTimer: ReturnType<typeof setTimeout> | null;
  rematchRequest: { requesterToken: string; requesterId: string } | null;
  publicMatchAbandoned: { playerId: string; nickname: string } | null;
  lastActivityAt: number;
}

export interface FinishedMatchSummary {
  roomCode: string;
  isPublicMatch: boolean;
  players: Array<{ token: string; score: number }>;
  rounds: Array<{
    drawerId: string;
    coDrawerId: string | null;
    guesses: Array<{ playerId: string; guessed: boolean }>;
  }>;
}

export interface RoomManagerOptions {
  wordPickDurationMs?: number;
  roundAutoAdvanceMs?: number;
  rematchDelayMs?: number;
  collaborativeRelayTurnMs?: number;
  telephoneTextDurationMs?: number;
  roomCleanupGraceMs?: number;
  wordStore?: WordStore;
  /** Minimum time between guesses after a wrong one. */
  wrongGuessCooldownMs?: number;
  onRoomUpdated?: (roomCode: string) => void;
  onRoomDeleted?: (roomCode: string) => void;
  onGameFinished?: (summary: FinishedMatchSummary) => void;
  getDefaultRoomSettings?: () => Pick<
    RoomSettings,
    'totalRounds' | 'turnDurationSec'
  >;
  getMaxSpectators?: () => number;
}

const COLLAB_COLORS = ['#3A86FF', '#FF4D6D', '#06D6A0', '#8338EC', '#FF9F1C'] as const;

const ROOM_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CHAT_COOLDOWN_MS = 500;
const REACTION_COOLDOWN_MS = 250;
const WRONG_GUESS_COOLDOWN_MS = 350;
/** Generous for real drawings; bounds memory and broadcast size per room. */
export const MAX_DRAWING_OPERATIONS = 2_000;
export const MAX_DRAWING_POINTS = 100_000;
export const MAX_TELEPHONE_OPERATIONS = 400;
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
// Only Google's profile photo hosts. Any other URL would let a player log the
// IP of everyone who sees the avatar. A `*.googleusercontent.com` wildcard is
// not safe either: it includes hostnames of customers' cloud machines.
const GOOGLE_PHOTO_URL_RE =
  /^https:\/\/lh\d{1,2}\.googleusercontent\.com\/[^\s"'<>\\]+$/;
const MAX_GOOGLE_PHOTO_URL_LEN = 2048;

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
    return {
      mode: 'icon',
      icon: obj.icon as AvatarIcon,
      imageData: null,
      photoUrl: null,
    };
  }
  if (
    obj.mode === 'drawing' &&
    typeof obj.imageData === 'string' &&
    obj.imageData.length <= MAX_AVATAR_IMAGE_DATA_LEN &&
    AVATAR_IMAGE_DATA_RE.test(obj.imageData)
  ) {
    return {
      mode: 'drawing',
      icon: null,
      imageData: obj.imageData,
      photoUrl: null,
    };
  }
  if (
    obj.mode === 'google' &&
    typeof obj.photoUrl === 'string' &&
    obj.photoUrl.length <= MAX_GOOGLE_PHOTO_URL_LEN &&
    GOOGLE_PHOTO_URL_RE.test(obj.photoUrl)
  ) {
    return {
      mode: 'google',
      icon: null,
      imageData: null,
      photoUrl: obj.photoUrl,
    };
  }
  return { mode: 'initial', icon: null, imageData: null };
}

function isAvatarColor(color: unknown): color is string {
  return AVATAR_COLORS.includes(color as (typeof AVATAR_COLORS)[number]);
}

function countPoints(operations: DrawOperation[]): number {
  return operations.reduce(
    (sum, op) => sum + (op.type === 'stroke' ? op.points.length : 0),
    0
  );
}

/** Keeps the leading operations that fit in the drawing limits. */
function limitTelephoneDrawing(operations: DrawOperation[]): DrawOperation[] {
  if (!Array.isArray(operations)) return [];
  const kept: DrawOperation[] = [];
  let points = 0;
  for (const op of operations.slice(0, MAX_TELEPHONE_OPERATIONS)) {
    points += op.type === 'stroke' ? op.points.length : 0;
    if (points > MAX_DRAWING_POINTS) break;
    kept.push({ ...op });
  }
  return kept;
}

const MAX_CUSTOM_WORDS = 100;

export class RoomManager {
  private rooms = new Map<string, InternalRoom>();
  private readonly wordSelector = new WordSelector();
  private readonly wordPickDurationMs: number;
  private readonly roundAutoAdvanceMs: number;
  private readonly rematchDelayMs: number;
  private readonly collaborativeRelayTurnMs: number;
  private readonly telephoneTextDurationMs: number;
  private readonly roomCleanupGraceMs: number;
  private readonly wordStore?: WordStore;
  private readonly wrongGuessCooldownMs: number;
  private readonly onRoomUpdated?: (roomCode: string) => void;
  private readonly onRoomDeleted?: (roomCode: string) => void;
  private readonly onGameFinished?: (summary: FinishedMatchSummary) => void;
  private readonly getDefaultRoomSettings?: () => Pick<
    RoomSettings,
    'totalRounds' | 'turnDurationSec'
  >;
  private readonly getMaxSpectators?: () => number;

  constructor(options: RoomManagerOptions = {}) {
    this.wordPickDurationMs =
      options.wordPickDurationMs ?? WORD_PICK_DURATION_SEC * 1000;
    this.roundAutoAdvanceMs =
      options.roundAutoAdvanceMs ?? ROUND_RESULT_AUTO_ADVANCE_SEC * 1000;
    this.rematchDelayMs =
      options.rematchDelayMs ?? REMATCH_DELAY_SEC * 1000;
    this.collaborativeRelayTurnMs =
      options.collaborativeRelayTurnMs ?? COLLABORATIVE_RELAY_TURN_SEC * 1000;
    this.telephoneTextDurationMs =
      options.telephoneTextDurationMs ?? TELEPHONE_TEXT_DURATION_SEC * 1000;
    this.roomCleanupGraceMs = options.roomCleanupGraceMs ?? 10 * 60 * 1000;
    this.wordStore = options.wordStore;
    this.wrongGuessCooldownMs =
      options.wrongGuessCooldownMs ?? WRONG_GUESS_COOLDOWN_MS;
    this.onRoomUpdated = options.onRoomUpdated;
    this.onRoomDeleted = options.onRoomDeleted;
    this.onGameFinished = options.onGameFinished;
    this.getDefaultRoomSettings = options.getDefaultRoomSettings;
    this.getMaxSpectators = options.getMaxSpectators;
  }

  private maxSpectatorsAllowed(): number {
    const configured = this.getMaxSpectators?.();
    if (typeof configured !== 'number' || !Number.isFinite(configured)) {
      return MAX_SPECTATORS;
    }
    return Math.max(0, Math.min(MAX_SPECTATORS, Math.floor(configured)));
  }

  private notifyGameFinished(room: InternalRoom): void {
    if (!this.onGameFinished) return;
    this.onGameFinished({
      roomCode: room.roomCode,
      isPublicMatch: room.isPublicMatch,
      players: room.players.map((player) => ({
        token: player.token,
        score: player.score,
      })),
      rounds: room.history.map((round) => ({
        drawerId: round.drawerId,
        coDrawerId: round.coDrawerId ?? null,
        guesses: round.guesses.map((guess) => ({
          playerId: guess.playerId,
          guessed: guess.guessed,
        })),
      })),
    });
  }

  private clearPhaseTimer(room: InternalRoom): void {
    if (room.phaseTimer) {
      clearTimeout(room.phaseTimer);
      room.phaseTimer = null;
    }
    if (room.relayTimer) {
      clearInterval(room.relayTimer);
      room.relayTimer = null;
    }
    room.relayTurnEndsAt = null;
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

  public getRoomCount(): number {
    return this.rooms.size;
  }

  private deleteRoom(room: InternalRoom): void {
    this.clearPhaseTimer(room);
    this.clearCleanupTimer(room);
    this.rooms.delete(room.roomCode);
    this.onRoomDeleted?.(room.roomCode);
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
    avatar?: PlayerAvatar,
    isPublicMatch = false
  ): { roomCode: string } {
    const roomCode = this.generateUniqueCode();
    const color =
      isAvatarColor(avatarColor) ? avatarColor : AVATAR_COLORS[0];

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
      isPublicMatch,
      phase: 'lobby',
      settings: {
        totalRounds:
          this.getDefaultRoomSettings?.().totalRounds ?? 6,
        turnDurationSec:
          this.getDefaultRoomSettings?.().turnDurationSec ?? 90,
        language: 'es',
        selectedCategories: [],
        customWords: [],
        customWordsCount: 0,
        gameMode: 'classic',
        collaborativeStyle: 'simultaneous',
        oneLineMaxStrokes: 1,
        limitedInkBudget: 2000,
        roundResultAutoAdvance: true,
        extraWordRerollsPerPlayer: 1,
        detailBonusEnabled: true,
      },
      players: [host],
      spectators: [],
      currentRound: 0,
      drawerId: null,
      drawerIds: [],
      activeRelayIndex: 0,
      relayTurnEndsAt: null,
      relayTimer: null,
      drawerAssignedColors: {},
      inkUsed: 0,
      telephoneStepIndex: 0,
      telephoneTotalSteps: 3,
      telephoneChains: [],
      telephoneSubmissions: new Map(),
      telephoneDrafts: new Map(),
      telephoneAlbum: null,
      chaosModifier: null,
      chaosColors: [],
      chaosQueue: [],
      lastChaosModifier: null,
      activeTurnDurationSec: 90,
      phaseEndsAt: null,
      roundStartedAt: null,
      wordChoices: null,
      rerollUsed: false,
      extraRerollsUsed: {},
      limitedInkRefunds: {},
      currentWord: null,
      baseTiles: [],
      guesserStates: new Map(),
      roundGuesserIds: [],
      guessCounter: 0,
      lastWrongGuess: null,
      lastWrongGuessAt: new Map(),
      operations: [],
      redoStack: [],
      wordDeck: createRoomWordDeck(),
      customQueue: [],
      lastRoundResult: null,
      history: [],
      messages: [],
      chatCooldowns: new Map(),
      reactionCooldowns: new Map(),
      phaseTimer: null,
      cleanupTimer: null,
      rematchRequest: null,
      publicMatchAbandoned: null,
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
    options?: {
      asSpectator?: boolean;
      avatar?: PlayerAvatar;
      allowPublicMatch?: boolean;
    }
  ):
    | { ok: true; roomCode: string; reconnected: boolean; role: RoomMemberRole }
    | { ok: false; error: string; canSpectate?: boolean } {
    const roomCode = rawRoomCode.trim().toUpperCase();
    const room = this.rooms.get(roomCode);
    if (!room) {
      return { ok: false, error: 'Sala no encontrada. Verifica el código.' };
    }

    room.lastActivityAt = Date.now();

    const existingPlayer = this.findPlayer(room, playerToken);
    if (existingPlayer) {
      existingPlayer.connected = true;
      if (room.publicMatchAbandoned?.playerId === existingPlayer.id) {
        room.publicMatchAbandoned = null;
      }
      if (room.phase === 'lobby' && nickname.trim()) {
        existingPlayer.nickname = sanitizeNickname(nickname);
        if (isAvatarColor(avatarColor)) existingPlayer.avatarColor = avatarColor;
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
      if (isAvatarColor(avatarColor)) existingSpectator.avatarColor = avatarColor;
      if (options?.avatar) {
        existingSpectator.avatar = sanitizeAvatar(options.avatar);
      }
      return { ok: true, roomCode, reconnected: true, role: 'spectator' };
    }

    if (room.isPublicMatch && !options?.allowPublicMatch) {
      return {
        ok: false,
        error: 'Esta partida pública solo admite a los jugadores emparejados.',
      };
    }

    if (options?.asSpectator) {
      const maxSpectators = this.maxSpectatorsAllowed();
      if (room.spectators.length >= maxSpectators) {
        return {
          ok: false,
          error:
            maxSpectators === 0
              ? 'Los espectadores están deshabilitados en este momento.'
              : `La sala ya alcanzó el máximo de ${maxSpectators} espectadores.`,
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
      isAvatarColor(avatarColor) && !usedColors.has(avatarColor)
        ? avatarColor
        : fallbackColor;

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
    const maxSpectators = this.maxSpectatorsAllowed();
    if (room.spectators.length >= maxSpectators) {
      return {
        ok: false,
        error:
          maxSpectators === 0
            ? 'Los espectadores están deshabilitados en este momento.'
            : `La sala ya alcanzó el máximo de ${maxSpectators} espectadores.`,
      };
    }

    if (room.rematchRequest?.requesterToken === playerToken) {
      room.rematchRequest = null;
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

    if (
      room.isPublicMatch &&
      !room.publicMatchAbandoned &&
      this.findPlayer(room, playerToken)
    ) {
      room.publicMatchAbandoned = {
        playerId: member.id,
        nickname: member.nickname,
      };
    }

    this.scheduleCleanupIfAbandoned(room);
  }

  /**
   * Deletes the room after a grace period unless someone is connected by then.
   * Joining does not cancel the timer: it re-checks who is connected when it
   * fires, so a rejected join cannot keep an abandoned room alive.
   */
  private scheduleCleanupIfAbandoned(room: InternalRoom): void {
    const isAbandoned = () =>
      !room.players.some((p) => p.connected) &&
      !room.spectators.some((s) => s.connected);
    if (!isAbandoned()) return;
    this.clearCleanupTimer(room);
    room.cleanupTimer = setTimeout(() => {
      room.cleanupTimer = null;
      if (this.rooms.get(room.roomCode) === room && isAbandoned()) {
        this.deleteRoom(room);
      }
    }, this.roomCleanupGraceMs);
  }

  public leaveRoom(roomCode: string, playerToken: string): { deleted: boolean } {
    const room = this.rooms.get(roomCode);
    if (!room) return { deleted: true };
    const result = this.removeMember(room, playerToken);
    if (!result.deleted) this.scheduleCleanupIfAbandoned(room);
    return result;
  }

  private removeMember(
    room: InternalRoom,
    playerToken: string
  ): { deleted: boolean } {

    const specIdx = room.spectators.findIndex((s) => s.token === playerToken);
    if (specIdx !== -1) {
      room.spectators.splice(specIdx, 1);
      if (room.players.length === 0 && room.spectators.length === 0) {
        this.deleteRoom(room);
        return { deleted: true };
      }
      return { deleted: false };
    }

    const idx = room.players.findIndex((p) => p.token === playerToken);
    if (idx === -1) return { deleted: false };

    if (
      room.isPublicMatch &&
      room.players.length > 1 &&
      !room.publicMatchAbandoned
    ) {
      const leavingPlayer = room.players[idx];
      room.publicMatchAbandoned = {
        playerId: leavingPlayer.id,
        nickname: leavingPlayer.nickname,
      };
    }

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
        room.roundGuesserIds = [];
        room.guessCounter = 0;
        room.lastWrongGuess = null;
        room.lastWrongGuessAt.clear();
        room.operations = [];
        room.redoStack = [];
        room.limitedInkRefunds = {};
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

      this.deleteRoom(room);
      return { deleted: true };
    }

    if (!room.players.some((p) => p.isHost)) {
      room.players[0].isHost = true;
    }

    if (room.phase !== 'lobby') {
      const minRequired =
        room.settings.gameMode === 'collaborative'
          ? MIN_PLAYERS_COLLABORATIVE
          : MIN_PLAYERS;

      if (room.players.length < minRequired) {
        this.clearPhaseTimer(room);
        room.phase = 'lobby';
        room.currentRound = 0;
        room.drawerId = null;
        room.drawerIds = [];
        room.drawerAssignedColors = {};
        room.inkUsed = 0;
        room.telephoneChains = [];
        room.telephoneSubmissions.clear();
        room.telephoneDrafts.clear();
        room.telephoneAlbum = null;
        room.chaosModifier = null;
        room.chaosColors = [];
        room.phaseEndsAt = null;
        room.roundStartedAt = null;
        room.wordChoices = null;
        room.currentWord = null;
        room.baseTiles = [];
        room.guesserStates.clear();
        room.roundGuesserIds = [];
        room.guessCounter = 0;
        room.lastWrongGuess = null;
        room.lastWrongGuessAt.clear();
        room.operations = [];
        room.redoStack = [];
        room.limitedInkRefunds = {};
        room.lastRoundResult = null;
        room.messages = [];
        room.chatCooldowns.clear();
        room.reactionCooldowns.clear();
        room.rematchRequest = null;
        for (const p of room.players) p.score = 0;
      } else if (
        room.phase === 'telephone_prompt' ||
        room.phase === 'telephone_draw' ||
        room.phase === 'telephone_guess'
      ) {
        room.telephoneSubmissions.delete(playerToken);
        room.telephoneDrafts.delete(playerToken);
        if (room.players.every((p) => room.telephoneSubmissions.has(p.id))) {
          this.finalizeTelephoneStep(room);
        }
      } else if (room.drawerIds.includes(playerToken)) {
        if (room.phase === 'choosing_word' || room.phase === 'drawing') {
          this.assignRoundDrawers(room, idx % room.players.length);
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

    if (Array.isArray(partial.customWords)) {
      const seen = new Set<string>();
      const clean: string[] = [];
      for (const raw of partial.customWords) {
        if (typeof raw !== 'string') continue;
        const display = formatDisplayWord(raw.replace(/\s+/g, ' ').trim());
        const normalized = normalizeWord(display);
        if (
          normalized.length < MIN_WORD_LENGTH ||
          normalized.length > MAX_WORD_LENGTH ||
          display.length > 30 ||
          seen.has(normalized)
        ) {
          continue;
        }
        seen.add(normalized);
        clean.push(display);
        if (clean.length >= MAX_CUSTOM_WORDS) break;
      }
      room.settings.customWords = clean;
      room.settings.customWordsCount = clean.length;
      room.customQueue = [];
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

    if (
      partial.gameMode &&
      (['classic', 'collaborative', 'telephone', 'one_line', 'limited_ink', 'chaos'] as const).includes(
        partial.gameMode as GameMode
      )
    ) {
      room.settings.gameMode = partial.gameMode as GameMode;
    }

    if (
      partial.collaborativeStyle &&
      (['simultaneous', 'relay'] as const).includes(
        partial.collaborativeStyle as CollaborativeStyle
      )
    ) {
      room.settings.collaborativeStyle =
        partial.collaborativeStyle as CollaborativeStyle;
    }

    if (
      partial.oneLineMaxStrokes &&
      ([1, 3] as const).includes(partial.oneLineMaxStrokes as OneLineMaxStrokes)
    ) {
      room.settings.oneLineMaxStrokes =
        partial.oneLineMaxStrokes as OneLineMaxStrokes;
    }

    if (
      partial.limitedInkBudget &&
      ([1200, 2000, 3200] as const).includes(
        partial.limitedInkBudget as LimitedInkBudget
      )
    ) {
      room.settings.limitedInkBudget =
        partial.limitedInkBudget as LimitedInkBudget;
    }

    if (typeof partial.roundResultAutoAdvance === 'boolean') {
      room.settings.roundResultAutoAdvance = partial.roundResultAutoAdvance;
    }

    if (
      partial.extraWordRerollsPerPlayer !== undefined &&
      ([0, 1, 2, 3] as const).includes(partial.extraWordRerollsPerPlayer)
    ) {
      room.settings.extraWordRerollsPerPlayer =
        partial.extraWordRerollsPerPlayer;
    }

    if (typeof partial.detailBonusEnabled === 'boolean') {
      room.settings.detailBonusEnabled = partial.detailBonusEnabled;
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
    const minRequired =
      room.settings.gameMode === 'collaborative'
        ? MIN_PLAYERS_COLLABORATIVE
        : MIN_PLAYERS;
    if (room.players.length < minRequired) {
      return {
        ok: false,
        error:
          room.settings.gameMode === 'collaborative'
            ? 'El modo Colaborativo requiere al menos 3 jugadores.'
            : 'Se necesitan 2 jugadores para empezar.',
      };
    }
    if (room.phase !== 'lobby') {
      return { ok: false, error: 'La partida ya está en curso.' };
    }

    this.resetMatchState(room);
    if (room.settings.gameMode === 'telephone') {
      this.beginTelephoneGame(room);
    } else {
      this.beginChoosingWord(room);
    }
    return { ok: true };
  }

  private startRematchNow(room: InternalRoom): void {
    this.resetMatchState(room);
    if (room.settings.gameMode === 'telephone') {
      this.beginTelephoneGame(room);
    } else {
      this.beginChoosingWord(room);
    }
  }

  private validateRematchReady(
    room: InternalRoom
  ): { ok: true } | { ok: false; error: string } {
    const minRequired =
      room.settings.gameMode === 'collaborative'
        ? MIN_PLAYERS_COLLABORATIVE
        : MIN_PLAYERS;
    if (room.players.length < minRequired) {
      return {
        ok: false,
        error:
          room.settings.gameMode === 'collaborative'
            ? 'El modo Colaborativo requiere al menos 3 jugadores.'
            : 'Se necesitan 2 jugadores para la revancha.',
      };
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
    if (room.isPublicMatch) {
      return {
        ok: false,
        error:
          'En las partidas públicas la revancha requiere la aceptación del otro jugador.',
      };
    }
    const ready = this.validateRematchReady(room);
    if (!ready.ok) return ready;
    this.startRematchNow(room);
    return { ok: true };
  }

  public requestRematch(
    roomCode: string,
    playerToken: string
  ): { ok: true } | { ok: false; error: string } {
    const room = this.rooms.get(roomCode);
    if (!room) return { ok: false, error: 'Sala no encontrada.' };
    const player = this.findPlayer(room, playerToken);
    if (!player) return { ok: false, error: 'No perteneces a esta sala.' };
    const ready = this.validateRematchReady(room);
    if (!ready.ok) return ready;
    if (room.rematchRequest) {
      if (room.rematchRequest.requesterToken === playerToken) {
        return { ok: true };
      }
      return {
        ok: false,
        error: 'Ya hay una solicitud de revancha pendiente.',
      };
    }
    room.rematchRequest = {
      requesterToken: playerToken,
      requesterId: player.id,
    };
    room.lastActivityAt = Date.now();
    return { ok: true };
  }

  public respondRematch(
    roomCode: string,
    playerToken: string,
    accept: boolean
  ):
    | { ok: true; accepted: boolean }
    | { ok: false; error: string } {
    const room = this.rooms.get(roomCode);
    if (!room) return { ok: false, error: 'Sala no encontrada.' };
    const player = this.findPlayer(room, playerToken);
    if (!player) return { ok: false, error: 'No perteneces a esta sala.' };
    if (room.phase !== 'game_over') {
      return { ok: false, error: 'La partida aún no ha terminado.' };
    }
    const request = room.rematchRequest;
    if (!request) {
      return { ok: false, error: 'No hay una solicitud de revancha pendiente.' };
    }
    if (request.requesterToken === playerToken) {
      return {
        ok: false,
        error: 'No puedes responder tu propia solicitud de revancha.',
      };
    }
    room.rematchRequest = null;
    room.lastActivityAt = Date.now();
    if (!accept) {
      return { ok: true, accepted: false };
    }
    const ready = this.validateRematchReady(room);
    if (!ready.ok) return ready;
    this.startRematchNow(room);
    return { ok: true, accepted: true };
  }

  /**
   * Balanced pair schedule for collaborative mode. For 3 players it cycles
   * through all pairs; for 4 players the order keeps every even-length match
   * (4, 6, 8, 10, 12 rounds) perfectly balanced between drawers/guessers.
   */
  private getCollaborativePairIndices(
    playerCount: number,
    roundNumber: number
  ): [number, number] {
    const safeRound = Math.max(1, roundNumber);
    if (playerCount === 3) {
      const pairs: Array<[number, number]> = [
        [0, 1],
        [1, 2],
        [2, 0],
      ];
      return pairs[(safeRound - 1) % pairs.length];
    }
    if (playerCount === 4) {
      const pairs: Array<[number, number]> = [
        [0, 1],
        [2, 3],
        [0, 2],
        [1, 3],
        [0, 3],
        [1, 2],
      ];
      return pairs[(safeRound - 1) % pairs.length];
    }
    const first = (safeRound - 1) % playerCount;
    return [first, (first + 1) % playerCount];
  }

  private assignRoundDrawers(room: InternalRoom, primaryIdx: number): void {
    if (room.players.length === 0) {
      room.drawerId = null;
      room.drawerIds = [];
      room.drawerAssignedColors = {};
      return;
    }

    const isCollaborative =
      room.settings.gameMode === 'collaborative' &&
      room.players.length >= MIN_PLAYERS_COLLABORATIVE;

    const safeIdx = primaryIdx % room.players.length;
    let resolvedPrimaryIdx = safeIdx;
    let resolvedPartnerIdx: number | null = null;
    if (isCollaborative) {
      const [primaryPairIdx, partnerPairIdx] =
        this.getCollaborativePairIndices(
          room.players.length,
          room.currentRound
        );
      resolvedPrimaryIdx = primaryPairIdx;
      resolvedPartnerIdx = partnerPairIdx;
    }

    const primary = room.players[resolvedPrimaryIdx];
    if (!primary) {
      room.drawerId = null;
      room.drawerIds = [];
      room.drawerAssignedColors = {};
      return;
    }

    if (isCollaborative && resolvedPartnerIdx !== null) {
      const partner = room.players[resolvedPartnerIdx];
      const color1 = primary.avatarColor || COLLAB_COLORS[0];
      const color2 =
        COLLAB_COLORS.find((c) => c.toUpperCase() !== color1.toUpperCase()) ??
        '#3A86FF';
      room.drawerIds = [primary.id, partner.id];
      room.drawerId = primary.id;
      room.drawerAssignedColors = {
        [primary.id]: color1,
        [partner.id]: color2,
      };
    } else {
      room.drawerIds = [primary.id];
      room.drawerId = primary.id;
      room.drawerAssignedColors = {};
    }
  }

  private resetMatchState(room: InternalRoom): void {
    this.clearPhaseTimer(room);
    for (const p of room.players) {
      p.score = 0;
    }
    room.currentRound = 1;
    this.assignRoundDrawers(room, 0);
    room.activeRelayIndex = 0;
    room.inkUsed = 0;
    room.telephoneStepIndex = 0;
    room.telephoneChains = [];
    room.telephoneSubmissions.clear();
    room.telephoneDrafts.clear();
    room.telephoneAlbum = null;
    room.chaosModifier = null;
    room.chaosColors = [];
    room.chaosQueue = [];
    room.lastChaosModifier = null;
    room.activeTurnDurationSec = room.settings.turnDurationSec;
    room.baseTiles = [];
    room.guesserStates.clear();
    room.roundGuesserIds = [];
    room.guessCounter = 0;
    room.lastWrongGuess = null;
    room.lastWrongGuessAt.clear();
    room.extraRerollsUsed = {};
    room.limitedInkRefunds = {};
    room.history = [];
    room.lastRoundResult = null;
    room.messages = [];
    room.chatCooldowns.clear();
    room.reactionCooldowns.clear();
    room.rematchRequest = null;
    room.publicMatchAbandoned = null;
  }

  private rollNextChaosModifier(room: InternalRoom): void {
    if (room.settings.gameMode !== 'chaos') {
      room.chaosModifier = null;
      room.chaosColors = [];
      return;
    }

    if (room.chaosQueue.length === 0) {
      const nextQueue = shuffleArray(
        CHAOS_MODIFIERS.map((m) => m.id),
        cryptoRandom
      );
      if (
        nextQueue.length > 1 &&
        room.lastChaosModifier !== null &&
        nextQueue[0] === room.lastChaosModifier
      ) {
        [nextQueue[0], nextQueue[1]] = [nextQueue[1], nextQueue[0]];
      }
      room.chaosQueue = nextQueue;
    }

    const next = room.chaosQueue.shift()!;
    room.chaosModifier = next;
    room.lastChaosModifier = next;

    if (next === 'two_colors') {
      const candidates = PRESET_PALETTE.filter((c) => c !== '#FFFFFF');
      room.chaosColors = shuffleArray(candidates, cryptoRandom).slice(0, 2);
    } else {
      room.chaosColors = [];
    }
  }

  private drawChoices(
    room: InternalRoom,
    playerTokens: string[],
    exclude?: Set<string>
  ): [WordEntry, WordEntry] {
    const custom = room.settings.customWords;
    if (custom.length >= 2) {
      const points = getPointsForDifficulty('easy');
      const toEntry = (word: string): WordEntry => ({
        word,
        normalized: normalizeWord(word),
        category: 'Personalizada',
        difficulty: 'easy',
        points,
      });
      const picked: WordEntry[] = [];
      const skip = new Set(exclude ?? []);
      const take = (): WordEntry => {
        for (let attempt = 0; attempt < 2; attempt++) {
          const idx = room.customQueue.findIndex((w) => !skip.has(w.normalized));
          if (idx !== -1) {
            const [w] = room.customQueue.splice(idx, 1);
            return w;
          }
          room.customQueue = shuffleArray(custom.map(toEntry), cryptoRandom);
        }
        const fallback = custom.map(toEntry).find((w) => !skip.has(w.normalized));
        return fallback ?? toEntry(custom[0]);
      };
      const first = take();
      skip.add(first.normalized);
      picked.push(first, take());
      if (picked[1].normalized === picked[0].normalized) {
        const other = custom.map(toEntry).find((w) => w.normalized !== first.normalized);
        if (other) picked[1] = other;
      }
      return [picked[0], picked[1]];
    }
    return this.wordSelector.drawPair(
      room.wordDeck,
      room.settings.language,
      playerTokens,
      this.wordStore?.getBank(),
      exclude,
      room.settings.selectedCategories
    );
  }

  private beginChoosingWord(room: InternalRoom): void {
    this.clearPhaseTimer(room);
    room.phase = 'choosing_word';
    this.rollNextChaosModifier(room);
    const pair = this.drawChoices(room, room.players.map((p) => p.token), undefined);
    room.wordChoices = pair;
    room.rerollUsed = false;
    room.currentWord = null;
    room.baseTiles = [];
    room.guesserStates.clear();
    room.roundGuesserIds = [];
    room.guessCounter = 0;
    room.lastWrongGuess = null;
    room.lastWrongGuessAt.clear();
    room.operations = [];
    room.redoStack = [];
    room.limitedInkRefunds = {};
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
    const extraLimit = room.settings.extraWordRerollsPerPlayer ?? 0;
    const extraUsed = room.extraRerollsUsed[playerToken] ?? 0;
    const extraRemaining = Math.max(0, extraLimit - extraUsed);
    if (room.rerollUsed && extraRemaining <= 0) {
      return {
        ok: false,
        error: 'Ya usaste el cambio del turno y no te quedan cambios extra en esta partida.',
      };
    }

    const currentChoices = new Set(
      (room.wordChoices ?? []).map((w) => w.normalized)
    );

    room.wordChoices = this.drawChoices(room, room.players.map((p) => p.token), currentChoices);
    if (room.rerollUsed) {
      room.extraRerollsUsed[playerToken] = extraUsed + 1;
    } else {
      room.rerollUsed = true;
    }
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
    const turnSec =
      room.settings.gameMode === 'chaos' &&
      room.chaosModifier === 'speed_turbo'
        ? Math.max(20, Math.round(room.settings.turnDurationSec / 2))
        : room.settings.turnDurationSec;
    room.activeTurnDurationSec = turnSec;

    room.inkUsed = 0;
    room.activeRelayIndex = 0;
    room.guesserStates.clear();
    room.roundGuesserIds = room.players
      .filter((p) => !room.drawerIds.includes(p.id))
      .map((p) => p.id);
    room.guessCounter = 0;
    room.lastWrongGuess = null;
    room.lastWrongGuessAt.clear();
    for (const p of room.players) {
      if (room.drawerIds.includes(p.id)) continue;
      room.guesserStates.set(p.id, {
        tiles: room.baseTiles.map((t) => ({ ...t })),
        bombUsed: false,
        guessed: false,
        gaveUp: false,
        points: 0,
        speedBonus: 0,
        durationUsedSec: turnSec,
        guessOrder: null,
      });
    }
    room.phase = 'drawing';
    room.roundStartedAt = Date.now();
    const durationMs = turnSec * 1000;
    room.phaseEndsAt = Date.now() + durationMs;
    room.lastActivityAt = Date.now();

    if (
      room.settings.gameMode === 'collaborative' &&
      room.settings.collaborativeStyle === 'relay' &&
      room.drawerIds.length >= 2
    ) {
      room.relayTurnEndsAt = Date.now() + this.collaborativeRelayTurnMs;
      room.relayTimer = setInterval(() => {
        if (room.phase !== 'drawing') return;
        room.activeRelayIndex = room.activeRelayIndex === 0 ? 1 : 0;
        room.relayTurnEndsAt = Date.now() + this.collaborativeRelayTurnMs;
        this.notify(room.roomCode);
      }, this.collaborativeRelayTurnMs);
    }

    room.phaseTimer = setTimeout(() => {
      if (room.phase === 'drawing') {
        this.finishRound(room);
        this.notify(room.roomCode);
      }
    }, durationMs);

    return { ok: true };
  }

  private getActiveDrawerIds(room: InternalRoom): string[] {
    if (room.phase !== 'drawing') return [];
    if (
      room.settings.gameMode === 'collaborative' &&
      room.settings.collaborativeStyle === 'relay' &&
      room.drawerIds.length >= 2
    ) {
      return [room.drawerIds[room.activeRelayIndex]];
    }
    return [...room.drawerIds];
  }

  public getDrawerAssignedColor(
    roomCode: string,
    playerToken: string
  ): string | null {
    const room = this.rooms.get(roomCode.toUpperCase());
    if (!room) return null;
    if (
      room.settings.gameMode !== 'collaborative' ||
      room.settings.collaborativeStyle !== 'simultaneous'
    ) {
      return null;
    }
    return room.drawerAssignedColors[playerToken] ?? null;
  }

  public sanitizeLiveStrokeStart(
    roomCode: string,
    playerToken: string,
    payload: StrokeStartPayload
  ): StrokeStartPayload {
    const room = this.rooms.get(roomCode.toUpperCase());
    if (!room) return payload;
    let next = payload;

    const assignedColor = this.getDrawerAssignedColor(roomCode, playerToken);
    if (assignedColor && next.tool !== 'eraser') {
      next = { ...next, color: assignedColor };
    }

    if (room.settings.gameMode === 'chaos') {
      if (room.chaosModifier === 'giant_brush' && next.tool !== 'eraser') {
        next = { ...next, size: CHAOS_GIANT_BRUSH_SIZE };
      }
      if (
        room.chaosModifier === 'two_colors' &&
        next.tool !== 'eraser' &&
        room.chaosColors.length > 0 &&
        !room.chaosColors.some(
          (c) => c.toUpperCase() === next.color.toUpperCase()
        )
      ) {
        next = { ...next, color: room.chaosColors[0] };
      }
    }

    return next;
  }

  public isActiveDrawer(roomCode: string, playerToken: string): boolean {
    const room = this.rooms.get(roomCode);
    if (!room) return false;
    return this.getActiveDrawerIds(room).includes(playerToken);
  }

  private getStrokesUsed(room: InternalRoom): number {
    return room.settings.gameMode === 'one_line'
      ? room.operations.filter(
          (o) => o.type === 'stroke' && o.tool !== 'eraser'
        ).length
      : 0;
  }

  public commitOperation(
    roomCode: string,
    playerToken: string,
    op: StrokeOperation | FillOperation | ClearOperation
  ):
    | {
        ok: true;
        operation: DrawOperation;
        inkUsed: number;
        strokesUsed: number;
      }
    | { ok: false; error: string } {
    const room = this.rooms.get(roomCode);
    if (!room) return { ok: false, error: 'Sala no encontrada.' };
    if (room.phase !== 'drawing' || !this.getActiveDrawerIds(room).includes(playerToken)) {
      return { ok: false, error: 'No tienes permiso para dibujar ahora.' };
    }

    if (room.operations.some((existing) => existing.id === op.id)) {
      const existing = room.operations.find((e) => e.id === op.id)!;
      return {
        ok: true,
        operation: existing,
        inkUsed: room.inkUsed,
        strokesUsed: this.getStrokesUsed(room),
      };
    }

    if (
      room.operations.length >= MAX_DRAWING_OPERATIONS ||
      countPoints(room.operations) + countPoints([op]) > MAX_DRAWING_POINTS
    ) {
      return { ok: false, error: 'El dibujo alcanzó el tamaño máximo.' };
    }

    let nextOp: DrawOperation = { ...op, authorId: playerToken };

    if (room.settings.gameMode === 'one_line') {
      if (nextOp.type === 'clear' || nextOp.type === 'fill') {
        return {
          ok: false,
          error: 'Esa herramienta no está permitida en Trazo Único.',
        };
      }
      if (nextOp.tool === 'eraser') {
        return {
          ok: false,
          error: 'El borrador está desactivado en Trazo Único.',
        };
      }
      const usedStrokes = room.operations.filter(
        (o) => o.type === 'stroke' && o.tool !== 'eraser'
      ).length;
      if (usedStrokes >= room.settings.oneLineMaxStrokes) {
        return {
          ok: false,
          error: 'Ya agotaste tus trazos en Trazo Único.',
        };
      }
    }

    if (room.settings.gameMode === 'limited_ink') {
      const remaining = Math.max(0, room.settings.limitedInkBudget - room.inkUsed);
      if (nextOp.type === 'fill') {
        if (remaining < 100) {
          return { ok: false, error: '¡No te queda suficiente tinta para rellenar!' };
        }
        room.inkUsed = Math.min(
          room.settings.limitedInkBudget,
          room.inkUsed + Math.min(remaining, 450)
        );
      } else if (nextOp.type === 'stroke' && nextOp.tool !== 'eraser') {
        if (remaining <= 0) {
          return { ok: false, error: '¡Te quedaste sin tinta!' };
        }
        const len = calculateStrokeLength(nextOp.points);
        let finalPoints = nextOp.points;
        if (len > remaining + 20) {
          finalPoints = clipStrokeToInkBudget(nextOp.points, remaining + 20);
          if (finalPoints.length === 0) {
            return { ok: false, error: '¡Te quedaste sin tinta!' };
          }
          nextOp = { ...nextOp, points: finalPoints };
        }
        const actualCost = Math.round(calculateStrokeLength(finalPoints));
        room.inkUsed = Math.min(
          room.settings.limitedInkBudget,
          room.inkUsed + actualCost
        );
      } else if (nextOp.type === 'stroke' && nextOp.tool === 'eraser') {
        // Erasing with the eraser refunds ink proportional to the erased path,
        // never going below 0 or above the budget.
        const erasedLength = Math.round(calculateStrokeLength(nextOp.points));
        const refund = Math.min(room.inkUsed, Math.max(0, erasedLength));
        room.inkUsed = Math.max(0, room.inkUsed - refund);
        room.limitedInkRefunds[nextOp.id] = refund;
      }
    }

    if (
      room.settings.gameMode === 'collaborative' &&
      room.settings.collaborativeStyle === 'simultaneous'
    ) {
      if (nextOp.type === 'clear') {
        return {
          ok: false,
          error: 'Limpiar el lienzo está desactivado en modo Colaborativo.',
        };
      }
      const assigned = room.drawerAssignedColors[playerToken];
      if (assigned) {
        if (nextOp.type === 'fill') {
          nextOp = { ...nextOp, color: assigned };
        } else if (nextOp.type === 'stroke' && nextOp.tool !== 'eraser') {
          nextOp = { ...nextOp, color: assigned };
        }
      }
    }

    if (room.settings.gameMode === 'chaos') {
      if (room.chaosModifier === 'giant_brush') {
        if (nextOp.type === 'fill') {
          return {
            ok: false,
            error: 'El relleno está desactivado en Pincel Gigante.',
          };
        }
        if (nextOp.type === 'stroke' && nextOp.tool !== 'eraser') {
          nextOp = { ...nextOp, size: CHAOS_GIANT_BRUSH_SIZE };
        }
      } else if (room.chaosModifier === 'two_colors' && room.chaosColors.length > 0) {
        if (nextOp.type === 'fill') {
          const fillColor = nextOp.color;
          const allowed = room.chaosColors.some(
            (c) => c.toUpperCase() === fillColor.toUpperCase()
          );
          if (!allowed) {
            nextOp = { ...nextOp, color: room.chaosColors[0] };
          }
        } else if (nextOp.type === 'stroke' && nextOp.tool !== 'eraser') {
          const strokeColor = nextOp.color;
          const allowed = room.chaosColors.some(
            (c) => c.toUpperCase() === strokeColor.toUpperCase()
          );
          if (!allowed) {
            nextOp = { ...nextOp, color: room.chaosColors[0] };
          }
        }
      } else if (room.chaosModifier === 'no_eraser') {
        if (
          nextOp.type === 'clear' ||
          (nextOp.type === 'stroke' && nextOp.tool === 'eraser')
        ) {
          return {
            ok: false,
            error: 'El borrador está desactivado en esta ronda.',
          };
        }
      }
    }

    room.operations.push(nextOp);
    room.redoStack = [];
    room.lastActivityAt = Date.now();
    return {
      ok: true,
      operation: nextOp,
      inkUsed: room.inkUsed,
      strokesUsed: this.getStrokesUsed(room),
    };
  }

  public undo(
    roomCode: string,
    playerToken: string
  ): { ok: true; operations: DrawOperation[]; canRedo: boolean } | { ok: false; error: string } {
    const room = this.rooms.get(roomCode);
    if (!room) return { ok: false, error: 'Sala no encontrada.' };
    if (room.phase !== 'drawing' || !this.getActiveDrawerIds(room).includes(playerToken)) {
      return { ok: false, error: 'Solo el dibujante puede deshacer.' };
    }

    if (
      room.settings.gameMode === 'one_line' ||
      (room.settings.gameMode === 'chaos' && room.chaosModifier === 'no_eraser')
    ) {
      return { ok: false, error: 'Deshacer está desactivado en esta ronda.' };
    }

    if (room.settings.gameMode === 'collaborative') {
      let ownIdx = -1;
      for (let i = room.operations.length - 1; i >= 0; i--) {
        if (room.operations[i].authorId === playerToken) {
          ownIdx = i;
          break;
        }
      }
      if (ownIdx !== -1) {
        room.operations.splice(ownIdx, 1);
      }
      room.lastActivityAt = Date.now();
      return {
        ok: true,
        operations: room.operations,
        canRedo: false,
      };
    }

    const popped = room.operations.pop();
    if (popped) {
      room.redoStack.push(popped);
      if (
        room.settings.gameMode === 'limited_ink' &&
        popped.type === 'stroke' &&
        popped.tool === 'eraser'
      ) {
        const refunded = room.limitedInkRefunds[popped.id] ?? 0;
        if (refunded > 0) {
          room.inkUsed = Math.min(
            room.settings.limitedInkBudget,
            room.inkUsed + refunded
          );
        }
      }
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
    if (room.phase !== 'drawing' || !this.getActiveDrawerIds(room).includes(playerToken)) {
      return { ok: false, error: 'Solo el dibujante puede rehacer.' };
    }

    if (
      room.settings.gameMode === 'one_line' ||
      room.settings.gameMode === 'collaborative' ||
      (room.settings.gameMode === 'chaos' && room.chaosModifier === 'no_eraser')
    ) {
      return { ok: false, error: 'Rehacer está desactivado en este modo.' };
    }

    const restored = room.redoStack.pop();
    if (restored) {
      room.operations.push(restored);
      if (
        room.settings.gameMode === 'limited_ink' &&
        restored.type === 'stroke' &&
        restored.tool === 'eraser'
      ) {
        const refunded = room.limitedInkRefunds[restored.id] ?? 0;
        if (refunded > 0) {
          room.inkUsed = Math.max(0, room.inkUsed - refunded);
        }
      }
    }
    room.lastActivityAt = Date.now();
    return {
      ok: true,
      operations: room.operations,
      canRedo: room.redoStack.length > 0,
    };
  }

  private areAllGuessersDone(room: InternalRoom): boolean {
    const activeGuessers = room.players.filter(
      (p) => !room.drawerIds.includes(p.id)
    );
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
      if (room.phase !== 'drawing' || room.drawerIds.includes(playerToken)) {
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
          if (!player || room.phase !== 'drawing' || room.drawerIds.includes(playerToken)) {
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
          // Checked before comparing: otherwise a script could try the whole word
          // bank at once, since correct guesses would skip the cooldown.
          const lastWrongAt = room.lastWrongGuessAt.get(playerToken) ?? 0;
          if (now - lastWrongAt < this.wrongGuessCooldownMs) {
            return {
              ok: false,
              error: 'Espera un momento antes de intentar otra palabra.',
            };
          }
          room.lastActivityAt = now;

          if (normalizedGuess === room.currentWord.normalized) {
            const turnSec =
              room.activeTurnDurationSec || room.settings.turnDurationSec;
            const totalMs = turnSec * 1000;
            const remainingMs = Math.max(0, (room.phaseEndsAt ?? now) - now);
            const durationUsedSec = room.roundStartedAt
              ? Math.min(
                turnSec,
                Math.max(1, Math.round((now - room.roundStartedAt) / 1000))
              )
              : turnSec;

            const speedTurbo =
              room.settings.gameMode === 'chaos' &&
              room.chaosModifier === 'speed_turbo';
            const { speedBonus, points } = computeGuesserScore({
              basePoints: room.currentWord.points,
              remainingMs,
              totalDurationMs: totalMs,
              bombUsed: gState.bombUsed,
              speedTurbo,
            });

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

          room.lastWrongGuessAt.set(playerToken, now);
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
      if (room.phase !== 'drawing' || room.drawerIds.includes(playerToken)) {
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
    const turnSec = room.activeTurnDurationSec || room.settings.turnDurationSec;
    const roundDurationSec = room.roundStartedAt
      ? Math.min(
        turnSec,
        Math.max(1, Math.round((now - room.roundStartedAt) / 1000))
      )
      : turnSec;

    const guesses: RoundGuessEntry[] = [];
    for (const p of room.players) {
      if (room.drawerIds.includes(p.id)) continue;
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
    const totalGuessers = Math.max(
      room.roundGuesserIds.length,
      guesses.length
    );
    const detailBonusEnabled = room.settings.detailBonusEnabled !== false;
    const detailMetrics = computeDrawingDetailMetrics(room.operations);
    const detailBonus =
      detailBonusEnabled && anyGuessed ? detailMetrics.totalBonus : 0;
    const drawerCount = Math.max(1, room.drawerIds.length);
    const detailBonusPerDrawer =
      detailBonus > 0 ? Math.round(detailBonus / drawerCount) : 0;
    const baseDrawerPoints = anyGuessed
      ? computeDrawerPoints({
          basePoints,
          solvedSpeedBonuses: solved.map((g) => g.speedBonus),
          totalGuessers,
          speedTurbo:
            room.settings.gameMode === 'chaos' &&
            room.chaosModifier === 'speed_turbo',
          drawerCount: room.drawerIds.length,
        })
      : 0;
    const drawerPoints = baseDrawerPoints + detailBonusPerDrawer;

    for (const dId of room.drawerIds) {
      const drawer = room.players.find((p) => p.id === dId);
      if (drawer) drawer.score += drawerPoints;
    }

    const primaryGuess = solved[0] ?? guesses[0] ?? null;

    const record: RoundRecord = {
      roundNumber: room.currentRound,
      drawerId: room.drawerId,
      coDrawerId: room.drawerIds[1] ?? null,
      chaosModifier: room.chaosModifier,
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
      detailMetrics: detailBonusEnabled ? detailMetrics : null,
      detailBonus,
      detailBonusPerDrawer,
      guesses,
      operations: room.operations.map((op) => ({ ...op })),
    };

    room.history.push(record);
    room.lastRoundResult = record;
    room.phase = 'round_end';
    room.lastActivityAt = Date.now();

    const autoAdvance = room.settings.roundResultAutoAdvance !== false;
    room.phaseEndsAt = autoAdvance ? Date.now() + this.roundAutoAdvanceMs : null;
    if (autoAdvance) {
      room.phaseTimer = setTimeout(() => {
        if (room.phase === 'round_end') {
          this.advanceAfterRoundEnd(room);
          this.notify(room.roomCode);
        }
      }, this.roundAutoAdvanceMs);
    }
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
      this.notifyGameFinished(room);
      return;
    }

    room.currentRound += 1;
    const curIdx = room.players.findIndex((p) => p.id === room.drawerId);
    const nextIdx = curIdx === -1 ? 0 : (curIdx + 1) % room.players.length;
    this.assignRoundDrawers(room, nextIdx);
    this.beginChoosingWord(room);
  }

  private beginTelephoneGame(room: InternalRoom): void {
    this.clearPhaseTimer(room);
    room.telephoneTotalSteps = room.players.length >= 4 ? 5 : 3;
    room.telephoneStepIndex = 0;
    room.telephoneChains = room.players.map((p) => ({
      chainId: p.id,
      ownerId: p.id,
      steps: [],
    }));
    room.telephoneSubmissions.clear();
    room.telephoneDrafts.clear();
    room.telephoneAlbum = null;
    this.beginTelephoneStep(room);
  }

  private getTelephoneChainIndexForPlayer(
    room: InternalRoom,
    playerIdx: number,
    stepIndex: number
  ): number {
    const n = Math.max(1, room.players.length);
    return (((playerIdx - stepIndex) % n) + n) % n;
  }

  private getTelephoneStepKind(stepIndex: number): TelephoneStepKind {
    if (stepIndex === 0) return 'prompt';
    return stepIndex % 2 === 1 ? 'draw' : 'guess';
  }

  private beginTelephoneStep(room: InternalRoom): void {
    this.clearPhaseTimer(room);
    room.telephoneSubmissions.clear();
    room.telephoneDrafts.clear();
    const kind = this.getTelephoneStepKind(room.telephoneStepIndex);
    room.phase =
      kind === 'prompt'
        ? 'telephone_prompt'
        : kind === 'draw'
          ? 'telephone_draw'
          : 'telephone_guess';
    const durationMs =
      kind === 'draw'
        ? room.settings.turnDurationSec * 1000
        : this.telephoneTextDurationMs;
    room.phaseEndsAt = Date.now() + durationMs;
    room.lastActivityAt = Date.now();

    room.phaseTimer = setTimeout(() => {
      if (
        room.phase === 'telephone_prompt' ||
        room.phase === 'telephone_draw' ||
        room.phase === 'telephone_guess'
      ) {
        this.finalizeTelephoneStep(room);
        this.notify(room.roomCode);
      }
    }, durationMs);
  }

  public getRandomTelephonePrompt(
    rawRoomCode: string,
    playerToken: string
  ): { ok: true; prompt: string } | { ok: false; error: string } {
    const room = this.rooms.get(rawRoomCode.toUpperCase());
    if (!room) return { ok: false, error: 'Sala no encontrada.' };
    if (!this.findPlayer(room, playerToken)) {
      return { ok: false, error: 'Solo los jugadores pueden pedir una palabra.' };
    }
    const pair = this.drawChoices(room, [playerToken], undefined);
    return { ok: true, prompt: pair[0].word };
  }

  public submitTelephoneText(
    rawRoomCode: string,
    playerToken: string,
    rawText: string
  ): { ok: true } | { ok: false; error: string } {
    const room = this.rooms.get(rawRoomCode.toUpperCase());
    if (!room) return { ok: false, error: 'Sala no encontrada.' };
    if (room.phase !== 'telephone_prompt' && room.phase !== 'telephone_guess') {
      return { ok: false, error: 'No es momento de enviar texto.' };
    }
    if (!this.findPlayer(room, playerToken)) {
      return { ok: false, error: 'Solo los jugadores participan en la cadena.' };
    }
    const clean = rawText.trim().replace(/\s+/g, ' ').slice(0, 60);
    if (!clean) {
      return { ok: false, error: 'Escribe una frase o palabra antes de enviar.' };
    }

    room.telephoneSubmissions.set(playerToken, { text: clean });
    room.lastActivityAt = Date.now();
    if (room.players.every((p) => room.telephoneSubmissions.has(p.id))) {
      this.finalizeTelephoneStep(room);
    }
    return { ok: true };
  }

  public saveTelephoneDraft(
    rawRoomCode: string,
    playerToken: string,
    operations: DrawOperation[]
  ): { ok: true } | { ok: false; error: string } {
    const room = this.rooms.get(rawRoomCode.toUpperCase());
    if (!room) return { ok: false, error: 'Sala no encontrada.' };
    if (room.phase !== 'telephone_draw') {
      return { ok: false, error: 'No estás en fase de dibujo.' };
    }
    if (!this.findPlayer(room, playerToken)) {
      return { ok: false, error: 'Solo los jugadores pueden dibujar.' };
    }
    const safeOps = limitTelephoneDrawing(operations);
    room.telephoneDrafts.set(playerToken, safeOps);
    room.lastActivityAt = Date.now();
    return { ok: true };
  }

  public submitTelephoneDrawing(
    rawRoomCode: string,
    playerToken: string,
    operations: DrawOperation[]
  ): { ok: true } | { ok: false; error: string } {
    const room = this.rooms.get(rawRoomCode.toUpperCase());
    if (!room) return { ok: false, error: 'Sala no encontrada.' };
    if (room.phase !== 'telephone_draw') {
      return { ok: false, error: 'No es momento de enviar dibujos.' };
    }
    if (!this.findPlayer(room, playerToken)) {
      return { ok: false, error: 'Solo los jugadores participan en la cadena.' };
    }
    const safeOps = limitTelephoneDrawing(operations);
    room.telephoneDrafts.set(playerToken, safeOps);
    room.telephoneSubmissions.set(playerToken, { operations: safeOps });
    room.lastActivityAt = Date.now();
    if (room.players.every((p) => room.telephoneSubmissions.has(p.id))) {
      this.finalizeTelephoneStep(room);
    }
    return { ok: true };
  }

  private finalizeTelephoneStep(room: InternalRoom): void {
    this.clearPhaseTimer(room);
    const stepIndex = room.telephoneStepIndex;
    const kind = this.getTelephoneStepKind(stepIndex);

    room.players.forEach((p, pIdx) => {
      const chainIdx = this.getTelephoneChainIndexForPlayer(room, pIdx, stepIndex);
      const chain = room.telephoneChains[chainIdx];
      if (!chain) return;

      const submission = room.telephoneSubmissions.get(p.id);
      const step: TelephoneStep = {
        stepIndex,
        kind,
        authorId: p.id,
      };

      if (kind === 'prompt') {
        const fallback = this.drawChoices(room, [p.token], undefined)[0].word;
        step.text = submission?.text || fallback;
      } else if (kind === 'draw') {
        const ops =
          submission?.operations ?? room.telephoneDrafts.get(p.id) ?? [];
        step.operations = ops.map((op) => ({ ...op }));
      } else {
        step.text = submission?.text || '(Sin respuesta)';
      }

      chain.steps.push(step);
    });

    room.telephoneStepIndex += 1;
    if (room.telephoneStepIndex >= room.telephoneTotalSteps) {
      room.phase = 'game_over';
      room.phaseEndsAt =
        this.rematchDelayMs > 0 ? Date.now() + this.rematchDelayMs : null;
      room.telephoneAlbum = { chainIndex: 0, visibleSteps: 1 };
      room.lastActivityAt = Date.now();
      this.notifyGameFinished(room);
    } else {
      this.beginTelephoneStep(room);
    }
  }

  public navigateTelephoneAlbum(
    rawRoomCode: string,
    playerToken: string,
    payload: { chainIndex: number; visibleSteps: number }
  ): { ok: true } | { ok: false; error: string } {
    const room = this.rooms.get(rawRoomCode.toUpperCase());
    if (!room) return { ok: false, error: 'Sala no encontrada.' };
    if (room.phase !== 'game_over' || room.settings.gameMode !== 'telephone') {
      return { ok: false, error: 'El álbum no está activo.' };
    }
    if (!this.findPlayer(room, playerToken)) {
      return { ok: false, error: 'Solo los jugadores pueden controlar el álbum.' };
    }
    if (room.telephoneChains.length === 0) {
      return { ok: false, error: 'No hay cadenas en el álbum.' };
    }
    const maxChain = room.telephoneChains.length - 1;
    const chainIndex = Math.max(0, Math.min(maxChain, Math.floor(payload.chainIndex)));
    const maxSteps = Math.max(1, room.telephoneChains[chainIndex].steps.length);
    const visibleSteps = Math.max(
      1,
      Math.min(maxSteps, Math.floor(payload.visibleSteps))
    );
    room.telephoneAlbum = { chainIndex, visibleSteps };
    room.lastActivityAt = Date.now();
    return { ok: true };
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
    const isDrawer = Boolean(player && room.drawerIds.includes(player.id));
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
        ? (room.players.find((p) => !room.drawerIds.includes(p.id))?.id ?? null)
        : null;

    const activeDrawerIds = this.getActiveDrawerIds(room);
    const strokesUsed = this.getStrokesUsed(room);

    let telephoneTask: TelephoneTaskView | null = null;
    if (
      room.phase === 'telephone_prompt' ||
      room.phase === 'telephone_draw' ||
      room.phase === 'telephone_guess'
    ) {
      const kind = this.getTelephoneStepKind(room.telephoneStepIndex);
      const submittedPlayerIds = Array.from(room.telephoneSubmissions.keys());
      if (player) {
        const pIdx = room.players.findIndex((p) => p.id === player.id);
        const chainIdx = this.getTelephoneChainIndexForPlayer(
          room,
          pIdx,
          room.telephoneStepIndex
        );
        const chain = room.telephoneChains[chainIdx];
        const prevStep =
          chain && chain.steps.length > 0
            ? chain.steps[chain.steps.length - 1]
            : null;
        const mySub = room.telephoneSubmissions.get(player.id);
        telephoneTask = {
          stepIndex: room.telephoneStepIndex,
          totalSteps: room.telephoneTotalSteps,
          kind,
          chainId: chain?.chainId ?? '',
          submitted: Boolean(mySub),
          submittedPlayerIds,
          promptToDraw: kind === 'draw' ? (prevStep?.text ?? '') : null,
          drawingToGuess:
            kind === 'guess' ? (prevStep?.operations ?? []) : null,
          previousAuthorId: prevStep?.authorId ?? null,
          myText: mySub?.text ?? null,
        };
      } else {
        telephoneTask = {
          stepIndex: room.telephoneStepIndex,
          totalSteps: room.telephoneTotalSteps,
          kind,
          chainId: '',
          submitted: false,
          submittedPlayerIds,
          promptToDraw: null,
          drawingToGuess: null,
          previousAuthorId: null,
          myText: null,
        };
      }
    }

    const showTelephoneAlbum =
      room.phase === 'game_over' && room.settings.gameMode === 'telephone';

    return {
      roomCode: room.roomCode,
      isPublicMatch: room.isPublicMatch,
      phase: room.phase,
      settings: {
        ...room.settings,
        selectedCategories: [...room.settings.selectedCategories],
        customWords: player?.isHost ? [...room.settings.customWords] : [],
      },
      players: room.players.map(({ token: _t, ...pub }) => ({ ...pub })),
      spectators: room.spectators.map(({ token: _t, ...pub }) => ({ ...pub })),
      meId: me.id,
      meRole,
      availableCategories: this.getAvailableCategories(room),
      currentRound: room.currentRound,
      drawerId: room.drawerId,
      drawerIds: [...room.drawerIds],
      activeDrawerIds,
      drawerAssignedColors: { ...room.drawerAssignedColors },
      relayTurnEndsAt: room.relayTurnEndsAt,
      strokesUsed,
      strokesLimit:
        room.settings.gameMode === 'one_line'
          ? room.settings.oneLineMaxStrokes
          : null,
      inkUsed: room.inkUsed,
      inkBudget:
        room.settings.gameMode === 'limited_ink'
          ? room.settings.limitedInkBudget
          : null,
      telephoneTask,
      telephoneChains: showTelephoneAlbum ? room.telephoneChains : [],
      telephoneAlbum: showTelephoneAlbum ? room.telephoneAlbum : null,
      chaosModifier: room.chaosModifier,
      chaosColors: [...room.chaosColors],
      activeTurnDurationSec:
        room.activeTurnDurationSec || room.settings.turnDurationSec,
      guesserId: singleGuesserId,
      guessedPlayerIds,
      gaveUpPlayerIds,
      meGuessed,
      meGaveUp,
      phaseEndsAt: room.phaseEndsAt,
      wordChoices: player && player.id === room.drawerId ? room.wordChoices : null,
      rerollUsed: room.rerollUsed,
      extraWordRerollsRemaining:
        player && player.id === room.drawerId
          ? Math.max(
              0,
              (room.settings.extraWordRerollsPerPlayer ?? 0) -
                (room.extraRerollsUsed[player.id] ?? 0)
            )
          : 0,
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
      rematchRequest: room.rematchRequest
        ? { requesterId: room.rematchRequest.requesterId }
        : null,
      publicMatchAbandoned: room.publicMatchAbandoned
        ? { ...room.publicMatchAbandoned }
        : null,
    };
  }
}
