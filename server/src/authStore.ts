import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export interface AccountStats {
  matchesPlayed: number;
  wins: number;
  draws: number;
  losses: number;
  totalPoints: number;
  correctGuesses: number;
  timesDrawing: number;
  currentStreak: number;
  maxStreak: number;
}

export interface AuthUserRecord {
  id: number;
  googleSub: string;
  email: string;
  name: string;
  pictureUrl: string | null;
  createdAt: number;
  updatedAt: number;
  blocked: boolean;
  stats: AccountStats;
}

export interface GoogleProfileInput {
  sub: string;
  email: string;
  name: string;
  picture?: string | null;
}

interface UserRow {
  id: number;
  google_sub: string;
  email: string;
  name: string;
  picture_url: string | null;
  created_at: number;
  updated_at: number;
  matches_played: number;
  wins: number;
  draws: number;
  losses: number;
  total_points: number;
  correct_guesses: number;
  times_drawing: number;
  current_streak: number;
  max_streak: number;
  is_blocked: number;
}

export interface MatchmakingStatsSummary {
  totalSearches: number;
  matchedSearches: number;
  unmatchedSearches: number;
  averageWaitMs: number;
}

export interface MatchStatDelta {
  points: number;
  correctGuesses: number;
  timesDrawing: number;
}

export interface MatchmakingLogEntry {
  id: number;
  timestamp: number;
  nickname: string;
  matched: boolean;
}

export class AuthStore {
  private readonly db: DatabaseSync;
  private readonly databasePath: string;

  constructor(databasePath: string) {
    this.databasePath = databasePath;
    if (databasePath !== ':memory:') {
      fs.mkdirSync(path.dirname(databasePath), { recursive: true });
    }
    this.db = new DatabaseSync(databasePath);
    if (databasePath !== ':memory:') {
      this.db.exec('PRAGMA journal_mode = WAL;');
    }
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        google_sub TEXT NOT NULL UNIQUE,
        email TEXT NOT NULL,
        name TEXT NOT NULL,
        picture_url TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        matches_played INTEGER NOT NULL DEFAULT 0,
        wins INTEGER NOT NULL DEFAULT 0,
        draws INTEGER NOT NULL DEFAULT 0,
        losses INTEGER NOT NULL DEFAULT 0,
        total_points INTEGER NOT NULL DEFAULT 0,
        correct_guesses INTEGER NOT NULL DEFAULT 0,
        times_drawing INTEGER NOT NULL DEFAULT 0,
        current_streak INTEGER NOT NULL DEFAULT 0,
        max_streak INTEGER NOT NULL DEFAULT 0,
        session_version INTEGER NOT NULL DEFAULT 0,
        is_blocked INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE IF NOT EXISTS matchmaking_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        created_at INTEGER NOT NULL,
        nickname TEXT NOT NULL,
        matched INTEGER NOT NULL DEFAULT 0,
        matched_at INTEGER
      );
      CREATE INDEX IF NOT EXISTS idx_matchmaking_logs_created_at
        ON matchmaking_logs (created_at DESC, id DESC);
      CREATE TABLE IF NOT EXISTS app_settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );
    `);
    this.addSessionVersionColumn();
    this.addBlockedColumn();
  }

  /** Upgrades databases created before sessions could be revoked. */
  private addSessionVersionColumn(): void {
    const columns = this.db.prepare('PRAGMA table_info(users)').all() as Array<{
      name: string;
    }>;
    if (columns.some((column) => column.name === 'session_version')) return;
    this.db.exec(
      'ALTER TABLE users ADD COLUMN session_version INTEGER NOT NULL DEFAULT 0'
    );
  }

  /** Upgrades databases created before admin user blocking existed. */
  private addBlockedColumn(): void {
    const columns = this.db.prepare('PRAGMA table_info(users)').all() as Array<{
      name: string;
    }>;
    if (columns.some((column) => column.name === 'is_blocked')) return;
    this.db.exec(
      'ALTER TABLE users ADD COLUMN is_blocked INTEGER NOT NULL DEFAULT 0'
    );
  }

  public getSessionVersion(userId: number): number | null {
    const row = this.db
      .prepare('SELECT session_version FROM users WHERE id = ?')
      .get(userId) as { session_version: number } | undefined;
    return row ? Number(row.session_version) : null;
  }

  /** Invalidates every session issued to the user so far, on all devices. */
  public revokeSessions(userId: number): void {
    this.db
      .prepare(
        'UPDATE users SET session_version = session_version + 1 WHERE id = ?'
      )
      .run(userId);
  }

  private rowToUser(row: UserRow): AuthUserRecord {
    return {
      id: Number(row.id),
      googleSub: row.google_sub,
      email: row.email,
      name: row.name,
      pictureUrl: row.picture_url,
      createdAt: Number(row.created_at),
      updatedAt: Number(row.updated_at),
      blocked: Boolean(row.is_blocked),
      stats: {
        matchesPlayed: Number(row.matches_played),
        wins: Number(row.wins),
        draws: Number(row.draws),
        losses: Number(row.losses),
        totalPoints: Number(row.total_points),
        correctGuesses: Number(row.correct_guesses),
        timesDrawing: Number(row.times_drawing),
        currentStreak: Number(row.current_streak),
        maxStreak: Number(row.max_streak),
      },
    };
  }

  public upsertGoogleUser(profile: GoogleProfileInput): AuthUserRecord {
    const now = Date.now();
    const existing = this.db
      .prepare('SELECT id FROM users WHERE google_sub = ?')
      .get(profile.sub) as { id: number } | undefined;

    if (existing) {
      this.db
        .prepare(
          `UPDATE users
           SET email = ?, name = ?, picture_url = ?, updated_at = ?
           WHERE id = ?`
        )
        .run(
          profile.email,
          profile.name,
          profile.picture ?? null,
          now,
          existing.id
        );
      return this.getUserById(Number(existing.id))!;
    }

    const result = this.db
      .prepare(
        `INSERT INTO users (
          google_sub, email, name, picture_url, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(
        profile.sub,
        profile.email,
        profile.name,
        profile.picture ?? null,
        now,
        now
      );
    return this.getUserById(Number(result.lastInsertRowid))!;
  }

  public getUserById(id: number): AuthUserRecord | null {
    const row = this.db
      .prepare('SELECT * FROM users WHERE id = ?')
      .get(id) as UserRow | undefined;
    return row ? this.rowToUser(row) : null;
  }

  public recordMatchForUser(
    userId: number,
    outcome: 'win' | 'draw' | 'loss',
    delta: MatchStatDelta
  ): void {
    const user = this.getUserById(userId);
    if (!user) return;

    const stats = user.stats;
    const nextCurrentStreak = outcome === 'win' ? stats.currentStreak + 1 : 0;
    const nextMaxStreak = Math.max(stats.maxStreak, nextCurrentStreak);

    this.db
      .prepare(
        `UPDATE users
         SET matches_played = ?,
             wins = ?,
             draws = ?,
             losses = ?,
             total_points = ?,
             correct_guesses = ?,
             times_drawing = ?,
             current_streak = ?,
             max_streak = ?,
             updated_at = ?
         WHERE id = ?`
      )
      .run(
        stats.matchesPlayed + 1,
        stats.wins + (outcome === 'win' ? 1 : 0),
        stats.draws + (outcome === 'draw' ? 1 : 0),
        stats.losses + (outcome === 'loss' ? 1 : 0),
        stats.totalPoints + Math.max(0, Math.round(delta.points)),
        stats.correctGuesses + Math.max(0, Math.round(delta.correctGuesses)),
        stats.timesDrawing + Math.max(0, Math.round(delta.timesDrawing)),
        nextCurrentStreak,
        nextMaxStreak,
        Date.now(),
        userId
      );
  }

  public createMatchmakingLog(
    nickname: string,
    timestamp = Date.now()
  ): number {
    const result = this.db
      .prepare(
        `INSERT INTO matchmaking_logs (created_at, nickname, matched)
         VALUES (?, ?, 0)`
      )
      .run(timestamp, nickname);
    return Number(result.lastInsertRowid);
  }

  public markMatchmakingLogMatched(id: number): void {
    this.db
      .prepare(
        `UPDATE matchmaking_logs
         SET matched = 1, matched_at = ?
         WHERE id = ? AND matched = 0`
      )
      .run(Date.now(), id);
  }

  public getMatchmakingStats(): MatchmakingStatsSummary {
    const row = this.db
      .prepare(
        `SELECT
           COUNT(*) AS total,
           COALESCE(SUM(CASE WHEN matched = 1 THEN 1 ELSE 0 END), 0) AS matched,
           COALESCE(
             AVG(
               CASE
                 WHEN matched = 1 AND matched_at IS NOT NULL
                 THEN CASE WHEN matched_at >= created_at THEN matched_at - created_at ELSE 0 END
               END
             ),
             0
           ) AS avg_wait
         FROM matchmaking_logs`
      )
      .get() as {
      total: number;
      matched: number;
      avg_wait: number;
    };
    const totalSearches = Number(row?.total ?? 0);
    const matchedSearches = Number(row?.matched ?? 0);
    return {
      totalSearches,
      matchedSearches,
      unmatchedSearches: Math.max(0, totalSearches - matchedSearches),
      averageWaitMs: Math.round(Number(row?.avg_wait ?? 0)),
    };
  }

  public listUsers(
    search = '',
    limit = 200
  ): Array<Omit<AuthUserRecord, 'googleSub'>> {
    const safeLimit = Math.max(
      1,
      Math.min(1000, Number.isFinite(limit) ? Math.floor(limit) : 200)
    );
    const term = `%${search.trim()}%`;
    const rows = search.trim()
      ? (this.db
          .prepare(
            `SELECT * FROM users
             WHERE name LIKE ? COLLATE NOCASE OR email LIKE ? COLLATE NOCASE
             ORDER BY updated_at DESC, id DESC
             LIMIT ?`
          )
          .all(term, term, safeLimit) as unknown as UserRow[])
      : (this.db
          .prepare(
            `SELECT * FROM users
             ORDER BY updated_at DESC, id DESC
             LIMIT ?`
          )
          .all(safeLimit) as unknown as UserRow[]);
    return rows.map((row) => {
      const { googleSub: _sub, ...rest } = this.rowToUser(row);
      return rest;
    });
  }

  public getUserCounts(): { total: number; blocked: number } {
    const row = this.db
      .prepare(
        `SELECT COUNT(*) AS total,
                COALESCE(SUM(CASE WHEN is_blocked = 1 THEN 1 ELSE 0 END), 0) AS blocked
         FROM users`
      )
      .get() as { total: number; blocked: number };
    return {
      total: Number(row?.total ?? 0),
      blocked: Number(row?.blocked ?? 0),
    };
  }

  public setUserBlocked(
    userId: number,
    blocked: boolean
  ): Omit<AuthUserRecord, 'googleSub'> | null {
    this.db
      .prepare(
        `UPDATE users
         SET is_blocked = ?, updated_at = ?,
             session_version = session_version + ?
         WHERE id = ?`
      )
      .run(blocked ? 1 : 0, Date.now(), blocked ? 1 : 0, userId);
    const user = this.getUserById(userId);
    if (!user) return null;
    const { googleSub: _sub, ...rest } = user;
    return rest;
  }

  public getAppSetting(key: string): string | null {
    const row = this.db
      .prepare('SELECT value FROM app_settings WHERE key = ?')
      .get(key) as { value: string } | undefined;
    return row ? row.value : null;
  }

  public setAppSetting(key: string, value: string): void {
    this.db
      .prepare(
        `INSERT INTO app_settings (key, value, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
      )
      .run(key, value, Date.now());
  }

  public getDatabaseSizeBytes(): number {
    if (this.databasePath === ':memory:') return 0;
    try {
      let total = 0;
      for (const file of [this.databasePath, `${this.databasePath}-wal`]) {
        if (fs.existsSync(file)) total += fs.statSync(file).size;
      }
      return total;
    } catch {
      return 0;
    }
  }

  public listMatchmakingLogs(limit = 200): MatchmakingLogEntry[] {
    const safeLimit = Math.max(
      1,
      Math.min(1000, Number.isFinite(limit) ? Math.floor(limit) : 200)
    );
    const rows = this.db
      .prepare(
        `SELECT id, created_at, nickname, matched
         FROM matchmaking_logs
         ORDER BY created_at DESC, id DESC
         LIMIT ?`
      )
      .all(safeLimit) as Array<{
      id: number;
      created_at: number;
      nickname: string;
      matched: number;
    }>;
    return rows.map((row) => ({
      id: Number(row.id),
      timestamp: Number(row.created_at),
      nickname: row.nickname,
      matched: Boolean(row.matched),
    }));
  }

  public close(): void {
    this.db.close();
  }
}
