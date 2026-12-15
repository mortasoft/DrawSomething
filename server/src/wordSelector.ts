import crypto from 'node:crypto';
import {
  Language,
  WORD_BANK,
  WordBankMap,
  WordDifficulty,
  WordEntry,
  shuffleArray,
} from '@drawsomething/shared';

const MAX_UINT48 = 0x1000000000000; // 2^48
const DEFAULT_MAX_HISTORY_PER_BUCKET = 300;
const DEFAULT_MAX_TRACKED_BUCKETS = 5000;

/**
 * Cryptographically strong uniform RNG in [0, 1) with 48-bit resolution.
 */
export function cryptoRandom(): number {
  return crypto.randomBytes(6).readUIntBE(0, 6) / MAX_UINT48;
}

export interface RoomWordDeck {
  queues: Record<Language, Record<WordDifficulty, string[]>>;
  seenInCycle: Record<Language, Record<WordDifficulty, Set<string>>>;
  lastDrawn: Record<Language, Record<WordDifficulty, string | null>>;
}

export function createRoomWordDeck(): RoomWordDeck {
  return {
    queues: {
      es: { easy: [], hard: [] },
      en: { easy: [], hard: [] },
    },
    seenInCycle: {
      es: { easy: new Set(), hard: new Set() },
      en: { easy: new Set(), hard: new Set() },
    },
    lastDrawn: {
      es: { easy: null, hard: null },
      en: { easy: null, hard: null },
    },
  };
}

export interface WordSelectorOptions {
  rng?: () => number;
  maxHistoryPerBucket?: number;
  maxTrackedBuckets?: number;
}

/**
 * Shuffle-bag word selector with per-room non-repeating decks and bounded
 * per-player recent word history across rooms and rematches.
 */
export class WordSelector {
  private readonly rng: () => number;
  private readonly maxHistoryPerBucket: number;
  private readonly maxTrackedBuckets: number;
  /**
   * Keyed by `${playerToken}:${language}:${difficulty}`.
   * Ordered oldest -> most recently seen.
   */
  private readonly recentByPlayer = new Map<string, string[]>();

  constructor(options: WordSelectorOptions = {}) {
    this.rng = options.rng ?? cryptoRandom;
    this.maxHistoryPerBucket =
      options.maxHistoryPerBucket ?? DEFAULT_MAX_HISTORY_PER_BUCKET;
    this.maxTrackedBuckets =
      options.maxTrackedBuckets ?? DEFAULT_MAX_TRACKED_BUCKETS;
  }

  private historyKey(
    playerToken: string,
    language: Language,
    difficulty: WordDifficulty
  ): string {
    return `${playerToken}:${language}:${difficulty}`;
  }

  private recordPlayerWord(
    playerToken: string,
    language: Language,
    difficulty: WordDifficulty,
    normalized: string
  ): void {
    const key = this.historyKey(playerToken, language, difficulty);
    const existing = this.recentByPlayer.get(key);
    let list: string[];

    if (existing) {
      // Refresh LRU position
      this.recentByPlayer.delete(key);
      list = existing;
    } else {
      list = [];
      if (this.recentByPlayer.size >= this.maxTrackedBuckets) {
        const oldestKey = this.recentByPlayer.keys().next().value;
        if (oldestKey !== undefined) {
          this.recentByPlayer.delete(oldestKey);
        }
      }
    }

    const prevIdx = list.indexOf(normalized);
    if (prevIdx !== -1) {
      list.splice(prevIdx, 1);
    }
    list.push(normalized);

    if (list.length > this.maxHistoryPerBucket) {
      list.splice(0, list.length - this.maxHistoryPerBucket);
    }

    this.recentByPlayer.set(key, list);
  }

  /**
   * Computes a recency score per normalized word across the given players.
   * Higher score = seen more recently by at least one player in the room.
   */
  private buildRecencyScores(
    playerTokens: string[],
    language: Language,
    difficulty: WordDifficulty
  ): Map<string, number> {
    const scores = new Map<string, number>();

    for (const token of playerTokens) {
      const list = this.recentByPlayer.get(
        this.historyKey(token, language, difficulty)
      );
      if (!list || list.length === 0) continue;

      const len = list.length;
      for (let i = 0; i < len; i++) {
        // Normalize recency to (0, 1] so different history lengths compare fairly
        const recency = (i + 1) / len;
        const word = list[i];
        const prev = scores.get(word);
        if (prev === undefined || recency > prev) {
          scores.set(word, recency);
        }
      }
    }

    return scores;
  }

  private refillBucketQueue(
    deck: RoomWordDeck,
    language: Language,
    difficulty: WordDifficulty,
    liveEntries: WordEntry[],
    playerTokens: string[],
    avoidFirst?: Set<string>
  ): void {
    const recencyScores = this.buildRecencyScores(
      playerTokens,
      language,
      difficulty
    );

    const unseen: string[] = [];
    const seen: Array<{ word: string; score: number; tie: number }> = [];

    for (const entry of liveEntries) {
      const score = recencyScores.get(entry.normalized);
      if (score === undefined) {
        unseen.push(entry.normalized);
      } else {
        seen.push({ word: entry.normalized, score, tie: this.rng() });
      }
    }

    const shuffledUnseen = shuffleArray(unseen, this.rng);
    // Least recently seen first, most recently seen last
    seen.sort((a, b) => a.score - b.score || a.tie - b.tie);
    const ordered = [...shuffledUnseen, ...seen.map((item) => item.word)];

    // Avoid immediate boundary repeat after reshuffle when possible
    const last = deck.lastDrawn[language][difficulty];
    const shouldAvoid = (w: string) =>
      w === last || (avoidFirst !== undefined && avoidFirst.has(w));

    if (ordered.length > 1 && shouldAvoid(ordered[0])) {
      const swapIdx = ordered.findIndex((w, idx) => idx > 0 && !shouldAvoid(w));
      if (swapIdx !== -1) {
        [ordered[0], ordered[swapIdx]] = [ordered[swapIdx], ordered[0]];
      }
    }

    deck.queues[language][difficulty] = ordered;
    deck.seenInCycle[language][difficulty] = new Set();
  }

  private drawFromBucket(
    deck: RoomWordDeck,
    language: Language,
    difficulty: WordDifficulty,
    liveEntries: WordEntry[],
    playerTokens: string[],
    excludeNormalized?: Set<string>
  ): WordEntry {
    if (liveEntries.length === 0) {
      throw new Error(`No words available for ${language}/${difficulty}`);
    }

    const liveMap = new Map<string, WordEntry>();
    for (const entry of liveEntries) {
      liveMap.set(entry.normalized, entry);
    }

    const queue = deck.queues[language][difficulty];
    const seen = deck.seenInCycle[language][difficulty];

    // If queue already has items, inject any newly added live words randomly
    if (queue.length > 0) {
      const queuedSet = new Set(queue);
      for (const entry of liveEntries) {
        if (!seen.has(entry.normalized) && !queuedSet.has(entry.normalized)) {
          const insertIdx = Math.floor(this.rng() * (queue.length + 1));
          queue.splice(insertIdx, 0, entry.normalized);
          queuedSet.add(entry.normalized);
        }
      }
    }

    const tryPop = (respectExclude: boolean): WordEntry | null => {
      const currentQueue = deck.queues[language][difficulty];
      while (currentQueue.length > 0) {
        const candidate = currentQueue.shift()!;
        const entry = liveMap.get(candidate);
        if (!entry) continue; // Word was deleted via admin API
        if (respectExclude && excludeNormalized?.has(candidate)) {
          continue;
        }
        return entry;
      }
      return null;
    };

    let chosen = tryPop(true);

    if (!chosen) {
      this.refillBucketQueue(
        deck,
        language,
        difficulty,
        liveEntries,
        playerTokens,
        excludeNormalized
      );
      chosen = tryPop(true) ?? tryPop(false);
    }

    if (!chosen) {
      // Fallback for single-word bucket when that word was in excludeNormalized
      this.refillBucketQueue(
        deck,
        language,
        difficulty,
        liveEntries,
        playerTokens
      );
      chosen = tryPop(false) ?? liveEntries[0];
    }

    deck.seenInCycle[language][difficulty].add(chosen.normalized);
    deck.lastDrawn[language][difficulty] = chosen.normalized;

    for (const token of playerTokens) {
      this.recordPlayerWord(token, language, difficulty, chosen.normalized);
    }

    return chosen;
  }

  public drawPair(
    deck: RoomWordDeck,
    language: Language,
    playerTokens: string[],
    wordBank: WordBankMap = WORD_BANK,
    excludeNormalized?: Set<string>,
    selectedCategories?: string[]
  ): [WordEntry, WordEntry] {
    const bank = wordBank[language];
    let easyPool = bank.easy;
    let hardPool = bank.hard;

    if (selectedCategories && selectedCategories.length > 0) {
      const selectedSet = new Set(
        selectedCategories.map((c) => c.trim().toLocaleLowerCase(language))
      );
      easyPool = bank.easy.filter((w) =>
        selectedSet.has(w.category.toLocaleLowerCase(language))
      );
      hardPool = bank.hard.filter((w) =>
        selectedSet.has(w.category.toLocaleLowerCase(language))
      );
    }

    if (easyPool.length > 0 && hardPool.length > 0) {
      const easy = this.drawFromBucket(
        deck,
        language,
        'easy',
        easyPool,
        playerTokens,
        excludeNormalized
      );
      const hard = this.drawFromBucket(
        deck,
        language,
        'hard',
        hardPool,
        playerTokens,
        excludeNormalized
      );
      return [easy, hard];
    }

    if (easyPool.length === 0 && hardPool.length >= 2) {
      const first = this.drawFromBucket(
        deck,
        language,
        'hard',
        hardPool,
        playerTokens,
        excludeNormalized
      );
      const secondExclude = new Set(excludeNormalized ?? []);
      secondExclude.add(first.normalized);
      const second = this.drawFromBucket(
        deck,
        language,
        'hard',
        hardPool,
        playerTokens,
        secondExclude
      );
      return [first, second];
    }

    if (hardPool.length === 0 && easyPool.length >= 2) {
      const first = this.drawFromBucket(
        deck,
        language,
        'easy',
        easyPool,
        playerTokens,
        excludeNormalized
      );
      const secondExclude = new Set(excludeNormalized ?? []);
      secondExclude.add(first.normalized);
      const second = this.drawFromBucket(
        deck,
        language,
        'easy',
        easyPool,
        playerTokens,
        secondExclude
      );
      return [first, second];
    }

    // Fallback when filtered pool has < 2 total words: draw from filtered if 1 exists,
    // and fill the remaining slot(s) from the full language bank.
    const fallbackEasyPool = easyPool.length > 0 ? easyPool : bank.easy;
    const easy = this.drawFromBucket(
      deck,
      language,
      'easy',
      fallbackEasyPool,
      playerTokens,
      excludeNormalized
    );
    const hardExclude = new Set(excludeNormalized ?? []);
    hardExclude.add(easy.normalized);
    const fallbackHardPool = hardPool.length > 0 ? hardPool : bank.hard;
    const hard = this.drawFromBucket(
      deck,
      language,
      'hard',
      fallbackHardPool,
      playerTokens,
      hardExclude
    );
    return [easy, hard];
  }
}
