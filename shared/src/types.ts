export const CANVAS_WIDTH = 960;
export const CANVAS_HEIGHT = 640;
export const SCRABBLE_RACK_SIZE = 12;
export const WORD_PICK_DURATION_SEC = 15;
export const ROUND_RESULT_AUTO_ADVANCE_SEC = 6;
export const REMATCH_DELAY_SEC = 10;
export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 4;
export const MAX_SPECTATORS = 12;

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
export type AvatarMode = 'initial' | 'icon' | 'drawing';

export interface PlayerAvatar {
  mode: AvatarMode;
  icon?: AvatarIcon | null;
  imageData?: string | null;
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
}

export interface FillOperation {
  id: string;
  type: 'fill';
  x: number;
  y: number;
  color: string;
}

export interface ClearOperation {
  id: string;
  type: 'clear';
}

export type DrawOperation = StrokeOperation | FillOperation | ClearOperation;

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
  | 'game_over';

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
  guesserId: string | null;
  word: string;
  normalizedWord: string;
  category: string;
  difficulty: WordDifficulty;
  guessed: boolean;
  gaveUp: boolean;
  bombUsed: boolean;
  guesserPoints: number;
  drawerPoints: number;
  basePoints: number;
  speedBonus: number;
  durationUsedSec: number;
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
  phase: RoomPhase;
  settings: RoomSettings;
  players: PlayerInfo[];
  spectators: SpectatorInfo[];
  meId: string;
  meRole: RoomMemberRole;
  availableCategories: CategorySummary[];
  currentRound: number;
  drawerId: string | null;
  guesserId: string | null;
  guessedPlayerIds: string[];
  gaveUpPlayerIds: string[];
  meGuessed: boolean;
  meGaveUp: boolean;
  phaseEndsAt: number | null;
  wordChoices: WordEntry[] | null;
  rerollUsed: boolean;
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
