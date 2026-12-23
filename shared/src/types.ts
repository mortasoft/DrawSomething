// 6:5 on every device: tall enough to fill phones, still wide on desktop.
// Keep in sync with the aspect-[6/5] boxes and .canvas-fit in the client.
export const CANVAS_WIDTH = 960;
export const CANVAS_HEIGHT = 800;
export const SCRABBLE_RACK_SIZE = 12;
export const WORD_PICK_DURATION_SEC = 15;
export const ROUND_RESULT_AUTO_ADVANCE_SEC = 6;
export const REMATCH_DELAY_SEC = 15;

export const LIVE_TOTAL_ROUNDS_OPTIONS = [4, 6, 8, 10, 12] as const;
export const LIVE_TURN_DURATION_OPTIONS = [60, 90, 120] as const;

export interface LiveSettings {
  defaultTotalRounds: (typeof LIVE_TOTAL_ROUNDS_OPTIONS)[number];
  defaultTurnDurationSec: (typeof LIVE_TURN_DURATION_OPTIONS)[number];
  maxSpectators: number;
  publicMatchmakingEnabled: boolean;
  maintenanceMessage: string;
  activeSeasonLabel: string;
}
export const COLLABORATIVE_RELAY_TURN_SEC = 5;
export const TELEPHONE_TEXT_DURATION_SEC = 35;
export const CHAOS_GIANT_BRUSH_SIZE = 32;
export const MIN_PLAYERS = 2;
export const MIN_PLAYERS_COLLABORATIVE = 3;
export const MAX_PLAYERS = 4;
export const MAX_SPECTATORS = 12;

export type GameMode =
  | 'classic'
  | 'collaborative'
  | 'telephone'
  | 'one_line'
  | 'limited_ink'
  | 'chaos';

export type ChaosModifierId =
  | 'mirror_x'
  | 'upside_down'
  | 'giant_brush'
  | 'two_colors'
  | 'no_eraser'
  | 'blind_ink'
  | 'speed_turbo';

export interface ChaosModifierDefinition {
  id: ChaosModifierId;
  emoji: string;
  label: string;
  shortRule: string;
}

export const CHAOS_MODIFIERS: readonly ChaosModifierDefinition[] = [
  {
    id: 'mirror_x',
    emoji: '🪞',
    label: 'Espejo Horizontal',
    shortRule: 'Tus trazos se reflejan de izquierda a derecha',
  },
  {
    id: 'upside_down',
    emoji: '🙃',
    label: 'Lienzo al Revés',
    shortRule: 'Quienes adivinan ven el lienzo girado 180°',
  },
  {
    id: 'giant_brush',
    emoji: '🖌️',
    label: 'Pincel Gigante',
    shortRule: 'Grosor fijo gigante (32px) y sin relleno',
  },
  {
    id: 'two_colors',
    emoji: '🎨',
    label: 'Solo 2 Colores',
    shortRule: 'Solo puedes usar los 2 colores sorteados',
  },
  {
    id: 'no_eraser',
    emoji: '🚫',
    label: 'Sin Borrador',
    shortRule: 'Sin borrador, sin deshacer y sin limpiar',
  },
  {
    id: 'blind_ink',
    emoji: '👻',
    label: 'Tinta Invisible',
    shortRule: 'Cada trazo desaparece para el dibujante al soltar',
  },
  {
    id: 'speed_turbo',
    emoji: '⚡',
    label: 'Ronda Turbo',
    shortRule: 'Mitad de tiempo · +50% puntos extra',
  },
] as const;

export type CollaborativeStyle = 'simultaneous' | 'relay';
export type OneLineMaxStrokes = 1 | 3;
export type LimitedInkBudget = 1200 | 2000 | 3200;

export const AVATAR_ICONS = [
  '🎨',
  '🦊',
  '🐱',
  '🐶',
  '🐸',
  '🦁',
  '🐼',
  '🦄',
  '🐙',
  '🦖',
  '🤖',
  '👽',
  '👻',
  '🧙',
  '👑',
  '⚡',
  '🔥',
  '🌟',
  '🍕',
  '🎮',
] as const;

export type AvatarIcon = (typeof AVATAR_ICONS)[number];
export type AvatarMode = 'initial' | 'icon' | 'drawing' | 'google';

export interface PlayerAvatar {
  mode: AvatarMode;
  icon?: AvatarIcon | null;
  imageData?: string | null;
  photoUrl?: string | null;
}

export interface CategorySummary {
  name: string;
  easy: number;
  hard: number;
  total: number;
}

export interface ThemePack {
  id: string;
  label: string;
  emoji: string;
  categories: readonly string[];
}

export type Language = 'es' | 'en';
export type WordDifficulty = 'easy' | 'hard';

export type ToolType =
  | 'pencil'
  | 'pen'
  | 'marker'
  | 'spray'
  | 'calligraphy'
  | 'eraser'
  | 'fill';

export type StrokeToolType = Exclude<ToolType, 'fill'>;

export interface Point {
  x: number;
  y: number;
  p?: number;
}

export interface StrokeOperation {
  id: string;
  type: 'stroke';
  tool: StrokeToolType;
  color: string;
  size: number;
  points: Point[];
  seed: number;
  authorId?: string;
}

export interface FillOperation {
  id: string;
  type: 'fill';
  x: number;
  y: number;
  color: string;
  authorId?: string;
}

export interface ClearOperation {
  id: string;
  type: 'clear';
  authorId?: string;
}

export type DrawOperation = StrokeOperation | FillOperation | ClearOperation;

export interface DrawingDetailMetrics {
  colorsUsed: number;
  strokeCount: number;
  fillCount: number;
  colorsBonus: number;
  strokesBonus: number;
  fillsBonus: number;
  totalBonus: number;
}

export interface WordEntry {
  word: string;
  normalized: string;
  category: string;
  difficulty: WordDifficulty;
  points: number;
}

export interface ManagedWord extends WordEntry {
  id: string;
  language: Language;
}

export interface WordInput {
  word: string;
  category: string;
  language: Language;
  difficulty: WordDifficulty;
}

export interface WordBankStats {
  total: number;
  byLanguage: Record<Language, { easy: number; hard: number; total: number }>;
  categories: Record<Language, string[]>;
}

export type WordBankMap = Record<Language, { easy: WordEntry[]; hard: WordEntry[] }>;

export interface ScrabbleTile {
  id: string;
  letter: string;
  eliminated: boolean;
}

export interface RoomSettings {
  totalRounds: 4 | 6 | 8 | 10 | 12;
  turnDurationSec: 60 | 90 | 120;
  language: Language;
  selectedCategories: string[];
  /** Host-defined words for this room only. Empty for non-host viewers. */
  customWords: string[];
  /** Number of valid custom words (visible to everyone). */
  customWordsCount: number;
  gameMode: GameMode;
  collaborativeStyle: CollaborativeStyle;
  oneLineMaxStrokes: OneLineMaxStrokes;
  limitedInkBudget: LimitedInkBudget;
  /** Whether round_end advances automatically after the countdown. */
  roundResultAutoAdvance: boolean;
  /** Extra word rerolls each player can spend across the whole match. */
  extraWordRerollsPerPlayer: 0 | 1 | 2 | 3;
  /** Whether drawers get bonus points for colorful/detailed drawings. */
  detailBonusEnabled: boolean;
}

export interface PlayerInfo {
  id: string;
  nickname: string;
  avatarColor: string;
  avatar?: PlayerAvatar;
  score: number;
  connected: boolean;
  isHost: boolean;
}

export interface SpectatorInfo {
  id: string;
  nickname: string;
  avatarColor: string;
  avatar?: PlayerAvatar;
  connected: boolean;
}

export type RoomMemberRole = 'player' | 'spectator';

export type RoomPhase =
  | 'lobby'
  | 'choosing_word'
  | 'drawing'
  | 'round_end'
  | 'telephone_prompt'
  | 'telephone_draw'
  | 'telephone_guess'
  | 'game_over';

export type TelephoneStepKind = 'prompt' | 'draw' | 'guess';

export interface TelephoneStep {
  stepIndex: number;
  kind: TelephoneStepKind;
  authorId: string;
  text?: string;
  operations?: DrawOperation[];
}

export interface TelephoneChain {
  chainId: string;
  ownerId: string;
  steps: TelephoneStep[];
}

export interface TelephoneTaskView {
  stepIndex: number;
  totalSteps: number;
  kind: TelephoneStepKind;
  chainId: string;
  submitted: boolean;
  submittedPlayerIds: string[];
  promptToDraw?: string | null;
  drawingToGuess?: DrawOperation[] | null;
  previousAuthorId?: string | null;
  myText?: string | null;
}

export interface TelephoneAlbumState {
  chainIndex: number;
  visibleSteps: number;
}

export interface RoundGuessEntry {
  playerId: string;
  guessed: boolean;
  gaveUp: boolean;
  bombUsed: boolean;
  points: number;
  speedBonus: number;
  durationUsedSec: number;
  guessOrder: number | null;
}

export interface RoundRecord {
  roundNumber: number;
  drawerId: string;
  coDrawerId?: string | null;
  chaosModifier?: ChaosModifierId | null;
  guesserId: string | null;
  word: string;
  normalizedWord: string;
  category: string;
  difficulty: WordDifficulty;
  guessed: boolean;
  gaveUp: boolean;
  bombUsed: boolean;
  guesserPoints: number;
  /** Points awarded to EACH drawer, including their detail bonus share. */
  drawerPoints: number;
  basePoints: number;
  speedBonus: number;
  durationUsedSec: number;
  detailMetrics: DrawingDetailMetrics | null;
  /** Total detail bonus pool awarded to the drawer(s) this round. */
  detailBonus: number;
  /** Detail bonus added to each drawer's points (split for co-drawers). */
  detailBonusPerDrawer: number;
  guesses: RoundGuessEntry[];
  operations: DrawOperation[];
}

export const QUICK_REACTION_EMOJIS = [
  '👏',
  '😂',
  '🔥',
  '😱',
  '❤️',
  '🎉',
] as const;

export type QuickReactionEmoji = (typeof QUICK_REACTION_EMOJIS)[number];

export type QuickMessageContext = 'lobby' | 'game';

export interface QuickMessageDefinition {
  id: string;
  text: string;
  contexts: readonly QuickMessageContext[];
}

export const QUICK_MESSAGES: readonly QuickMessageDefinition[] = [
  { id: 'hello', text: '¡Hola! 👋', contexts: ['lobby'] },
  { id: 'ready', text: '¡Estoy listo!', contexts: ['lobby'] },
  { id: 'start', text: '¡Empecemos ya! 🚀', contexts: ['lobby'] },
  { id: 'wait', text: 'Espera un momento...', contexts: ['lobby'] },
  { id: 'hurry', text: '¡Rápido! ⏱️', contexts: ['game'] },
  { id: 'laugh', text: 'Jajaja 😂', contexts: ['game'] },
  { id: 'nice', text: '¡Qué bueno! 🔥', contexts: ['game'] },
  { id: 'close', text: '¡Casi! 😮', contexts: ['game'] },
  { id: 'noidea', text: 'Ni idea 🤔', contexts: ['game'] },
  { id: 'wow', text: '¡Increíble! 🤩', contexts: ['game'] },
  { id: 'gg', text: 'GG 👏', contexts: ['game'] },
];

export interface ChatMessage {
  id: string;
  playerId: string;
  nickname: string;
  avatarColor: string;
  avatar?: PlayerAvatar;
  text: string;
  context: QuickMessageContext;
  createdAt: number;
}

export interface ReactionBroadcast {
  id: string;
  emoji: QuickReactionEmoji;
  playerId: string;
  nickname: string;
  avatarColor: string;
  avatar?: PlayerAvatar;
  createdAt: number;
}

export interface RoomStateView {
  roomCode: string;
  /** True when the room was created by random public matchmaking. */
  isPublicMatch: boolean;
  phase: RoomPhase;
  settings: RoomSettings;
  players: PlayerInfo[];
  spectators: SpectatorInfo[];
  meId: string;
  meRole: RoomMemberRole;
  availableCategories: CategorySummary[];
  currentRound: number;
  drawerId: string | null;
  drawerIds: string[];
  activeDrawerIds: string[];
  drawerAssignedColors: Record<string, string>;
  relayTurnEndsAt: number | null;
  strokesUsed: number;
  strokesLimit: number | null;
  inkUsed: number;
  inkBudget: number | null;
  telephoneTask: TelephoneTaskView | null;
  telephoneChains: TelephoneChain[];
  telephoneAlbum: TelephoneAlbumState | null;
  chaosModifier: ChaosModifierId | null;
  chaosColors: string[];
  activeTurnDurationSec: number;
  guesserId: string | null;
  guessedPlayerIds: string[];
  gaveUpPlayerIds: string[];
  meGuessed: boolean;
  meGaveUp: boolean;
  phaseEndsAt: number | null;
  wordChoices: WordEntry[] | null;
  rerollUsed: boolean;
  extraWordRerollsRemaining: number;
  currentWord: WordEntry | null;
  wordLength: number;
  wordCategory: string | null;
  wordDifficulty: WordDifficulty | null;
  wordPoints: number | null;
  tiles: ScrabbleTile[];
  bombUsed: boolean;
  lastWrongGuess: string | null;
  operations: DrawOperation[];
  canRedo: boolean;
  lastRoundResult: RoundRecord | null;
  history: RoundRecord[];
  messages: ChatMessage[];
  rematchRequest: { requesterId: string } | null;
  publicMatchAbandoned: { playerId: string; nickname: string } | null;
}

export interface StrokeStartPayload {
  id: string;
  tool: StrokeToolType;
  color: string;
  size: number;
  point: Point;
  seed: number;
}

export interface StrokePointsPayload {
  id: string;
  points: Point[];
}

export interface StrokeCommitPayload {
  operation: StrokeOperation;
}

export interface FillPayload {
  operation: FillOperation;
}

export interface ClearPayload {
  operation: ClearOperation;
}

export interface GuessResultPayload {
  correct: boolean;
  guess: string;
}

export interface AckResult<T = undefined> {
  ok: boolean;
  error?: string;
  canSpectate?: boolean;
  data?: T;
}

export interface DrawCommitData {
  operation: DrawOperation;
  inkUsed: number;
  strokesUsed: number;
}

export interface RoomStatePatch {
  inkUsed?: number;
  strokesUsed?: number;
}

export const AVATAR_COLORS = [
  '#FF4D6D',
  '#FF9F1C',
  '#2EC4B6',
  '#3A86FF',
  '#8338EC',
  '#06D6A0',
] as const;

export const PRESET_PALETTE = [
  '#111827', // Ink Black
  '#FFFFFF', // White
  '#9CA3AF', // Gray
  '#7C2D12', // Brown
  '#EF4444', // Red
  '#F97316', // Orange
  '#FACC15', // Yellow
  '#22C55E', // Green
  '#14B8A6', // Teal
  '#06B6D4', // Cyan
  '#3B82F6', // Blue
  '#6366F1', // Indigo
  '#A855F7', // Purple
  '#EC4899', // Pink
  '#FDBA74', // Peach / Skin
  '#A3E635', // Lime
] as const;
