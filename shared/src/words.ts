import {
  CategorySummary,
  Language,
  SCRABBLE_RACK_SIZE,
  ScrabbleTile,
  ThemePack,
  WordBankMap,
  WordDifficulty,
  WordEntry,
  WordInput,
} from './types.js';
import { getWordBasePoints } from './scoring.js';

const ENYE_SENTINEL = '\uE000';
export const MIN_WORD_LENGTH = 2;
export const MAX_WORD_LENGTH = SCRABBLE_RACK_SIZE;
const DISPLAY_WORD_REGEX = /^[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]+$/;

/**
 * Normalizes a word for Scrabble tiles and guess comparison while preserving Ñ.
 */
export function normalizeWord(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/Ñ/g, ENYE_SENTINEL)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(new RegExp(ENYE_SENTINEL, 'g'), 'Ñ')
    .replace(/[^A-ZÑ]/g, '');
}

/**
 * Returns the base point value for a word difficulty.
 */
export function getPointsForDifficulty(difficulty: WordDifficulty): number {
  return getWordBasePoints(difficulty);
}

/**
 * Formats a display word in uppercase while preserving Spanish accents and Ñ.
 */
export function formatDisplayWord(raw: string): string {
  return raw.trim().toLocaleUpperCase('es-ES');
}

export interface ValidatedWordValue {
  word: string;
  normalized: string;
  category: string;
  language: Language;
  difficulty: WordDifficulty;
  points: number;
}

/**
 * Validates and normalizes word creation/update input.
 */
export function validateWordInput(
  input: Partial<WordInput>
): { ok: true; value: ValidatedWordValue } | { ok: false; error: string } {
  const language = input.language;
  if (language !== 'es' && language !== 'en') {
    return { ok: false, error: 'Idioma inválido. Usa "es" o "en".' };
  }

  const difficulty = input.difficulty;
  if (difficulty !== 'easy' && difficulty !== 'hard') {
    return { ok: false, error: 'Dificultad inválida. Usa "easy" o "hard".' };
  }

  const rawWord = typeof input.word === 'string' ? input.word.trim() : '';
  if (!rawWord) {
    return { ok: false, error: 'La palabra es obligatoria.' };
  }

  if (!DISPLAY_WORD_REGEX.test(rawWord)) {
    return {
      ok: false,
      error:
        'La palabra solo puede contener letras (sin espacios, números ni símbolos).',
    };
  }

  const displayWord = formatDisplayWord(rawWord);
  const normalized = normalizeWord(displayWord);
  if (normalized.length < MIN_WORD_LENGTH || normalized.length > MAX_WORD_LENGTH) {
    return {
      ok: false,
      error: `La palabra debe tener entre ${MIN_WORD_LENGTH} y ${MAX_WORD_LENGTH} letras.`,
    };
  }

  const category =
    typeof input.category === 'string'
      ? input.category.trim().replace(/\s+/g, ' ')
      : '';
  if (!category || category.length > 40) {
    return {
      ok: false,
      error: 'La categoría es obligatoria (máximo 40 caracteres).',
    };
  }

  return {
    ok: true,
    value: {
      word: displayWord,
      normalized,
      category,
      language,
      difficulty,
      points: getPointsForDifficulty(difficulty),
    },
  };
}

const ES_DISTRACTOR_POOL =
  'EEEEEEEEAAAAAAAAOOOOOOOSSSSSSNNNNNNRRRRRIIIIIILLLLLDDDDTTTTCCCCUUUUMPBGVYQHFZJÑX';
const EN_DISTRACTOR_POOL =
  'EEEEEEEEETTTTTTTTAAAAAAAOOOOOOOIIIIIIINNNNNNNSSSSSSRRRRRRHHHHDDDLLLUUUCMFYWGPBVKXQJ';

export function shuffleArray<T>(items: T[], rng: () => number = Math.random): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function generateScrabbleTiles(
  normalizedWord: string,
  language: Language,
  rng: () => number = Math.random
): ScrabbleTile[] {
  const letters = normalizedWord.split('');
  const pool = language === 'es' ? ES_DISTRACTOR_POOL : EN_DISTRACTOR_POOL;
  const distractorCount = Math.max(0, SCRABBLE_RACK_SIZE - letters.length);

  for (let i = 0; i < distractorCount; i++) {
    const ch = pool[Math.floor(rng() * pool.length)];
    letters.push(ch);
  }

  const shuffled = shuffleArray(letters, rng);
  return shuffled.map((letter, idx) => ({
    id: `tile-${idx}-${letter}`,
    letter,
    eliminated: false,
  }));
}

export const THEME_PACKS: Record<Language, readonly ThemePack[]> = {
  es: [
    { id: 'all', label: 'Todas', emoji: '🎲', categories: [] },
    { id: 'anime', label: 'Anime', emoji: '🎌', categories: ['Anime'] },
    {
      id: 'cinema_series',
      label: 'Cine y Series',
      emoji: '🎬',
      categories: ['Cine', 'Series'],
    },
    {
      id: 'cyber',
      label: 'Ciberseguridad y Tech',
      emoji: '🛡️',
      categories: ['Ciberseguridad', 'Tecnología'],
    },
    {
      id: 'nature',
      label: 'Animales y Naturaleza',
      emoji: '🦁',
      categories: ['Animales', 'Naturaleza', 'Lugares', 'Ciudad'],
    },
    {
      id: 'pop',
      label: 'Cultura Pop y Fantasía',
      emoji: '✨',
      categories: [
        'Personajes',
        'Videojuegos',
        'Anime',
        'Cine',
        'Series',
        'Fantasía',
        'Mitología',
        'Superhéroes y Villanos',
        'Terror y Misterio',
      ],
    },
    {
      id: 'everyday',
      label: 'Comida y Cotidiano',
      emoji: '🍕',
      categories: ['Comida', 'Objetos', 'Ropa', 'Cuerpo', 'Transporte'],
    },
    {
      id: 'holidays',
      label: 'Festividades',
      emoji: '🎉',
      categories: ['Festividades'],
    },
    {
      id: 'costarica',
      label: 'Costa Rica',
      emoji: '🇨🇷',
      categories: ['Cultura Local de Costa Rica'],
    },
    {
      id: 'brainy',
      label: 'Ciencia, Arte y Acción',
      emoji: '🚀',
      categories: [
        'Ciencia',
        'Tecnología',
        'Ciberseguridad',
        'Espacio',
        'Deportes',
        'Profesiones',
        'Música',
        'Juegos',
        'Símbolos',
      ],
    },
  ],
  en: [
    { id: 'all', label: 'All Words', emoji: '🎲', categories: [] },
    { id: 'anime', label: 'Anime', emoji: '🎌', categories: ['Anime'] },
    {
      id: 'cinema_series',
      label: 'Movies & Series',
      emoji: '🎬',
      categories: ['Movies', 'Series'],
    },
    {
      id: 'cyber',
      label: 'Cybersecurity & Tech',
      emoji: '🛡️',
      categories: ['Cybersecurity', 'Tech'],
    },
    {
      id: 'nature',
      label: 'Animals & Nature',
      emoji: '🦁',
      categories: ['Animals', 'Nature', 'Places', 'City'],
    },
    {
      id: 'pop',
      label: 'Pop Culture & Fantasy',
      emoji: '✨',
      categories: [
        'Characters',
        'Video Games',
        'Anime',
        'Movies',
        'Series',
        'Fantasy',
        'Mythology',
      ],
    },
    {
      id: 'everyday',
      label: 'Food & Everyday',
      emoji: '🍕',
      categories: ['Food', 'Objects', 'Clothes', 'Body', 'Transport'],
    },
    {
      id: 'brainy',
      label: 'Science, Arts & Action',
      emoji: '🚀',
      categories: [
        'Science',
        'Tech',
        'Cybersecurity',
        'Space',
        'Sports',
        'Jobs',
        'Music',
        'Games',
        'Symbols',
      ],
    },
  ],
};

export function getCategorySummariesFromBank(
  bank: WordBankMap,
  language: Language
): CategorySummary[] {
  const counts = new Map<string, { easy: number; hard: number }>();
  for (const entry of bank[language].easy) {
    const cur = counts.get(entry.category) ?? { easy: 0, hard: 0 };
    cur.easy += 1;
    counts.set(entry.category, cur);
  }
  for (const entry of bank[language].hard) {
    const cur = counts.get(entry.category) ?? { easy: 0, hard: 0 };
    cur.hard += 1;
    counts.set(entry.category, cur);
  }

  return Array.from(counts.entries())
    .map(([name, c]) => ({
      name,
      easy: c.easy,
      hard: c.hard,
      total: c.easy + c.hard,
    }))
    .sort((a, b) => a.name.localeCompare(b.name, language));
}
