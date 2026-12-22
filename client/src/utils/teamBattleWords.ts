import { Language, WORD_BANK, WordEntry } from '@drawsomething/shared';

function pickFromPool(
  pool: WordEntry[],
  usedNormalized: Set<string>,
  excludeNormalized?: Set<string>
): WordEntry {
  const freshAndAllowed = pool.filter(
    (entry) =>
      !usedNormalized.has(entry.normalized) &&
      !excludeNormalized?.has(entry.normalized)
  );
  if (freshAndAllowed.length > 0) {
    return freshAndAllowed[Math.floor(Math.random() * freshAndAllowed.length)];
  }

  const fresh = pool.filter((entry) => !usedNormalized.has(entry.normalized));
  if (fresh.length > 0) {
    return fresh[Math.floor(Math.random() * fresh.length)];
  }

  const allowed = pool.filter(
    (entry) => !excludeNormalized?.has(entry.normalized)
  );
  const source = allowed.length > 0 ? allowed : pool;
  return source[Math.floor(Math.random() * source.length)];
}

/**
 * Picks a local word pair (one easy, one hard) from the shared built-in word
 * bank, filtered by the configured language and categories.
 */
export function pickTeamWordChoices(
  language: Language,
  selectedCategories: string[],
  usedNormalized: Set<string>
): [WordEntry, WordEntry] {
  const bank = WORD_BANK[language];
  const selected = new Set(
    selectedCategories.map((category) =>
      category.trim().toLocaleLowerCase(language)
    )
  );

  const filterByCategories = (pool: WordEntry[]) => {
    if (selected.size === 0) return pool;
    const filtered = pool.filter((entry) =>
      selected.has(entry.category.toLocaleLowerCase(language))
    );
    return filtered.length > 0 ? filtered : pool;
  };

  const easyPool = filterByCategories(bank.easy);
  const hardPool = filterByCategories(bank.hard);

  const easy = pickFromPool(easyPool, usedNormalized);
  const excludeForHard = new Set<string>([easy.normalized]);
  const hard = pickFromPool(hardPool, usedNormalized, excludeForHard);

  return [easy, hard];
}
