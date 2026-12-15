'use strict';
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const Database = require('better-sqlite3');
const P = require('./progression');

function open(file) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new Database(file);
  db.pragma('journal_mode = WAL');
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT UNIQUE NOT NULL COLLATE NOCASE,
      pass_hash TEXT NOT NULL,
      salt TEXT NOT NULL,
      avatar TEXT NOT NULL,
      xp INTEGER NOT NULL DEFAULT 0,
      rp INTEGER NOT NULL DEFAULT 0,
      total_score INTEGER NOT NULL DEFAULT 0,
      matches INTEGER NOT NULL DEFAULT 0,
      wins INTEGER NOT NULL DEFAULT 0,
      excellent_count INTEGER NOT NULL DEFAULT 0,
      halluc_caught INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, user_id INTEGER NOT NULL, created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS achievements (user_id INTEGER NOT NULL, ach_id TEXT NOT NULL, unlocked_at INTEGER NOT NULL, PRIMARY KEY (user_id, ach_id));
    CREATE TABLE IF NOT EXISTS matches (id TEXT PRIMARY KEY, mode TEXT NOT NULL, players INTEGER NOT NULL, winner_id INTEGER, created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS match_results (
      match_id TEXT NOT NULL, user_id INTEGER NOT NULL, mode TEXT NOT NULL, score INTEGER NOT NULL,
      correct INTEGER NOT NULL, wrong INTEGER NOT NULL, place INTEGER NOT NULL, won INTEGER NOT NULL,
      xp_gained INTEGER NOT NULL, rp_delta INTEGER NOT NULL, created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_results_time ON match_results(created_at);
    CREATE INDEX IF NOT EXISTS idx_results_user ON match_results(user_id);
    -- Guest players (no signup): one row per device. Only a SHA-256 of the random device id is stored.
    CREATE TABLE IF NOT EXISTS guests (device_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL, created_at INTEGER NOT NULL);
  `);

  const hash = (pw, salt) => crypto.scryptSync(pw, salt, 32).toString('hex');
  const q = {
    insertUser: db.prepare('INSERT INTO users (username, pass_hash, salt, avatar, created_at) VALUES (?, ?, ?, ?, ?)'),
    byName: db.prepare('SELECT * FROM users WHERE username = ?'),
    byId: db.prepare('SELECT * FROM users WHERE id = ?'),
    insertSession: db.prepare('INSERT INTO sessions (token, user_id, created_at) VALUES (?, ?, ?)'),
    session: db.prepare('SELECT user_id FROM sessions WHERE token = ? AND created_at > ?'),
    achs: db.prepare('SELECT ach_id FROM achievements WHERE user_id = ?'),
    addAch: db.prepare('INSERT OR IGNORE INTO achievements (user_id, ach_id, unlocked_at) VALUES (?, ?, ?)'),
    setAvatar: db.prepare('UPDATE users SET avatar = ? WHERE id = ?'),
  };

  const api = {
    raw: db,
    register(username, password) {
      if (!/^[A-Za-z0-9_]{3,16}$/.test(username || '')) throw new Error('Username: 3-16 letters, numbers or _');
      if (typeof password !== 'string' || password.length < 6) throw new Error('Password must be at least 6 characters');
      if (q.byName.get(username)) throw new Error('Username already taken');
      const salt = crypto.randomBytes(16).toString('hex');
      const info = q.insertUser.run(username, hash(password, salt), salt, JSON.stringify(P.DEFAULT_AVATAR), Date.now());
      return info.lastInsertRowid;
    },
    login(username, password) {
      const u = q.byName.get(username || '');
      if (!u) throw new Error('Unknown username');
      const h = hash(String(password || ''), u.salt);
      if (!crypto.timingSafeEqual(Buffer.from(h, 'hex'), Buffer.from(u.pass_hash, 'hex'))) throw new Error('Wrong password');
      return u.id;
    },
    newSession(userId) {
      const token = crypto.randomBytes(24).toString('hex');
      q.insertSession.run(token, userId, Date.now());
      return token;
    },
    sessionUser(token) {
      const r = q.session.get(String(token || ''), Date.now() - 30 * 24 * 3600 * 1000);
      return r ? r.user_id : null;
    },
    // Find or create the guest account for a device. Display names may repeat between people, so a short #tag is added only on a clash.
    guest(deviceId, displayName, allowCreate = true) {
      if (!/^[A-Za-z0-9_-]{16,64}$/.test(String(deviceId || ''))) throw new Error('Bad device id');
      const dh = crypto.createHash('sha256').update(String(deviceId)).digest('hex');
      const base = (String(displayName || '').replace(/[^A-Za-z0-9_]/g, '').slice(0, 12) || 'ENGINEER' + (1000 + crypto.randomInt(9000))).toUpperCase();
      const free = (name, selfId) => { const u = q.byName.get(name); return !u || u.id === selfId; };
      const pick = (selfId) => { if (free(base, selfId)) return base; for (let i = 0; i < 50; i++) { const n = `${base}#${10 + crypto.randomInt(90)}`; if (free(n, selfId)) return n; } return `${base}#${crypto.randomBytes(2).toString('hex')}`; };
      const row = db.prepare('SELECT user_id FROM guests WHERE device_hash = ?').get(dh);
      if (row && q.byId.get(row.user_id)) {
        const u = q.byId.get(row.user_id);
        if (displayName && u.username.split('#')[0] !== base) db.prepare('UPDATE users SET username = ? WHERE id = ?').run(pick(u.id), u.id);
        return { id: u.id, created: false };
      }
      if (!allowCreate) throw new Error('Too many new players from this network right now — try again later');
      const salt = crypto.randomBytes(16).toString('hex');
      const id = q.insertUser.run(pick(-1), crypto.randomBytes(32).toString('hex'), salt, JSON.stringify(P.DEFAULT_AVATAR), Date.now()).lastInsertRowid;
      db.prepare('INSERT OR REPLACE INTO guests (device_hash, user_id, created_at) VALUES (?, ?, ?)').run(dh, id, Date.now());
      return { id, created: true };
    },
    // Personal statistics, computed from the stored match results (multiplayer matches only).
    stats(userId) {
      const r = db.prepare(`SELECT COUNT(*) AS matches, COALESCE(SUM(score),0) AS points, COALESCE(SUM(won),0) AS wins, COALESCE(MAX(score),0) AS best,
          COALESCE(SUM(correct),0) AS correct, COALESCE(SUM(wrong),0) AS wrong FROM match_results WHERE user_id = ? AND mode NOT IN ('solo','timed')`).get(userId);
      return { ...r, average: r.matches ? Math.round(r.points / r.matches) : 0, accuracy: acc(r.correct, r.wrong) };
    },
    achievements(userId) { return q.achs.all(userId).map((r) => r.ach_id); },
    profile(userId) {
      const u = q.byId.get(userId);
      if (!u) return null;
      const achievements = api.achievements(userId);
      const level = P.levelFor(u.xp);
      return {
        id: u.id, username: u.username, avatar: JSON.parse(u.avatar), level, xp: u.xp,
        xp_into_level: u.xp % P.XP_PER_LEVEL, xp_per_level: P.XP_PER_LEVEL,
        rp: u.rp, rank: P.rankFor(u.rp), total_score: u.total_score, matches: u.matches, wins: u.wins,
        win_pct: u.matches ? Math.round((u.wins / u.matches) * 100) : 0,
        achievements, unlocked: P.unlocksFor(level, achievements),
      };
    },
    setAvatar(userId, avatar) { q.setAvatar.run(JSON.stringify(avatar), userId); },
    // Persist a finished match atomically. results: [{userId, score, correct, wrong, place, won, xp, rp, excellent, halluc, newAchs}]
    saveMatch: db.transaction((matchId, mode, winnerId, results) => {
      const now = Date.now();
      db.prepare('INSERT INTO matches (id, mode, players, winner_id, created_at) VALUES (?, ?, ?, ?, ?)').run(matchId, mode, results.length, winnerId, now);
      const ins = db.prepare('INSERT INTO match_results VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
      const upd = db.prepare(`UPDATE users SET xp = xp + ?, rp = MAX(0, rp + ?), total_score = total_score + ?, matches = matches + ?,
        wins = wins + ?, excellent_count = excellent_count + ?, halluc_caught = halluc_caught + ? WHERE id = ?`);
      for (const r of results) {
        ins.run(matchId, r.userId, mode, r.score, r.correct, r.wrong, r.place, r.won ? 1 : 0, r.xp, r.rp, now);
        const counts = mode === 'solo' || mode === 'timed' ? 0 : 1;
        upd.run(r.xp, r.rp, counts ? r.score : 0, counts, r.won && counts ? 1 : 0, r.excellent, r.halluc, r.userId);
        for (const a of r.newAchs) q.addAch.run(r.userId, a, now);
      }
    }),
    lifetime(userId) { const u = q.byId.get(userId); return { excellent: u.excellent_count, halluc: u.halluc_caught }; },
    leaderboard(scope, limit = 20) {
      if (scope === 'ranked') {
        return db.prepare(`SELECT id, username, avatar, rp AS value, wins, matches FROM users WHERE matches > 0 ORDER BY rp DESC, wins DESC LIMIT ?`).all(limit)
          .map((r) => ({ ...r, avatar: JSON.parse(r.avatar), rank: P.rankFor(r.value) }));
      }
      if (scope === 'daily' || scope === 'weekly') {
        const since = Date.now() - (scope === 'daily' ? 1 : 7) * 24 * 3600 * 1000;
        return db.prepare(`SELECT u.id, u.username, u.avatar, u.rp, SUM(r.score) AS value, SUM(r.won) AS wins, COUNT(*) AS matches,
            SUM(r.correct) AS correct, SUM(r.wrong) AS wrong
          FROM match_results r JOIN users u ON u.id = r.user_id WHERE r.created_at >= ? AND r.mode NOT IN ('solo','timed')
          GROUP BY u.id ORDER BY value DESC LIMIT ?`).all(since, limit)
          .map((r) => ({ ...r, avatar: JSON.parse(r.avatar), rank: P.rankFor(r.rp), accuracy: acc(r.correct, r.wrong) }));
      }
      return db.prepare(`SELECT u.id, u.username, u.avatar, u.rp, u.total_score AS value, u.wins, u.matches,
          (SELECT SUM(correct) FROM match_results WHERE user_id = u.id AND mode NOT IN ('solo','timed')) AS correct,
          (SELECT SUM(wrong) FROM match_results WHERE user_id = u.id AND mode NOT IN ('solo','timed')) AS wrong
        FROM users u WHERE u.matches > 0 ORDER BY value DESC LIMIT ?`).all(limit)
        .map((r) => ({ ...r, avatar: JSON.parse(r.avatar), rank: P.rankFor(r.rp), accuracy: acc(r.correct, r.wrong) }));
    },
    history(userId, limit = 10) {
      return db.prepare('SELECT match_id, mode, score, correct, wrong, place, won, xp_gained, rp_delta, created_at FROM match_results WHERE user_id = ? ORDER BY created_at DESC LIMIT ?').all(userId, limit);
    },
  };
  return api;
}

function acc(c, w) { c = c || 0; w = w || 0; return c + w ? Math.round((c / (c + w)) * 100) : 0; }

module.exports = { open };
