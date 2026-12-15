'use strict';
// AI WORLD COLLAPSE: THE PROMPT WARS — authoritative game server for the 2D platformer.
// Every player runs the same six levels. Checkpoints hold prompt-engineering missions; their security doors stay
// locked (server-enforced) until the mission is passed or skipped. Scores, stomps, pickups, powers and level exits
// are validated here, and important events are announced to every player in the room.
const crypto = require('crypto');
const G = require('./grader');
const P = require('./progression');
const LV = require('./levels');

const MAX_PLAYERS = 12;            // public quick / ranked rooms
const ROOM_MAX_LIMIT = 20;         // highest capacity a host may choose for a private room
const ROOM_DEFAULT_MAX = 10;       // host + 9 players
const GUESTS_PER_IP_HOUR = 30;     // stops one network from flooding the leaderboards with throw-away guests
const QUICK_CHAT = ['Good luck!', 'Nice prompt!', 'Watch the lasers!', 'Heading to the Core!', 'GG', 'Wait for me!', 'Hallucination spotted!', "Let's restore NEXUS!"];
const POWERS = {
  speed: { name: 'SPEED BOOST', kind: 'boost', secs: 8 },
  double: { name: '2X POINTS', kind: 'boost', secs: 20 },
  shield: { name: 'SHIELD', kind: 'boost', secs: 30 },
  freeze: { name: 'FREEZE', kind: 'attack', range: 12, secs: 4 },
  glitch: { name: 'GLITCH', kind: 'attack', range: 20, secs: 7 },
  drain: { name: 'DRAIN', kind: 'attack', range: 16, amount: 60 },
};
const ATTACKS = ['freeze', 'glitch', 'drain'];
const BOOSTS = ['speed', 'double', 'shield'];
const MAX_POWERS = 2;
const LEVEL_DIFF = [1, 1, 2, 2, 3, 3];
const MODE_ALIAS = { operation: 'room', private: 'room' };
const SINGLE = (room) => room.mode === 'solo' || room.mode === 'timed'; // one-player modes (timed = 11-minute solo run)

class Hub {
  constructor(db, _layout, opts = {}) {
    this.db = db;
    this.opt = {
      duration: opts.duration ?? (Number(process.env.MATCH_SECONDS) || 660), // 11-minute online/timed match; the server owns this clock
      lobbyCountdown: opts.lobbyCountdown ?? 15,
      startCountdown: opts.startCountdown ?? 3,
      minPlayers: opts.minPlayers ?? (Number(process.env.MIN_PLAYERS) || 5),
      maxPlayers: opts.maxPlayers ?? MAX_PLAYERS,
      introLength: opts.introLength ?? 40,
      launchCountdown: opts.launchCountdown ?? 5,
      finalPhase: opts.finalPhase ?? 60,
      grace: opts.grace ?? 1.5,
      forcePower: opts.forcePower || null,
      lobbyGrace: opts.lobbyGrace ?? 120, // seconds a player (or the host) may be disconnected from a private lobby before losing the slot
      autoCountdown: opts.autoCountdown ?? 15,
    };
    this.conns = new Map();
    this.rooms = new Map();
    this.guestLog = new Map(); // ip -> timestamps of new guest accounts
    this.ticker = setInterval(() => this.tick(), 1000);
    this.posTicker = setInterval(() => this.relayPositions(), 100);
  }

  stop() { clearInterval(this.ticker); clearInterval(this.posTicker); }

  // ---------- connections ----------
  attach(ws, req) {
    const fwd = req && req.headers && String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
    const conn = { ws, userId: null, room: null, bucket: 60, last: Date.now(), alive: true, ip: fwd || (req && req.socket && req.socket.remoteAddress) || 'local' };
    conn.send = (o) => { if (ws.readyState === 1) ws.send(JSON.stringify(o)); };
    ws.on('message', (data) => {
      const now = Date.now();
      conn.bucket = Math.min(60, conn.bucket + ((now - conn.last) / 1000) * 40);
      conn.last = now;
      if (conn.bucket < 1) return;
      conn.bucket -= 1;
      let m;
      try { m = JSON.parse(data.toString().slice(0, 8000)); } catch { return conn.send({ t: 'error', msg: 'Bad message' }); }
      try { this.handle(conn, m); } catch (e) { conn.send({ t: 'error', msg: e.message || 'Server error' }); }
    });
    ws.on('close', () => this.disconnect(conn));
    ws.on('pong', () => { conn.alive = true; });
    conn.send({ t: 'hello', version: 2, quickChat: QUICK_CHAT, maxPlayers: this.opt.maxPlayers });
  }

  handle(conn, m) {
    const t = m && m.t;
    if (t === 'ping') return conn.send({ t: 'pong', at: m.at });
    if (t === 'guest') return this.guestLogin(conn, m);
    if (t === 'register' || t === 'login') {
      const id = t === 'register' ? this.db.register(String(m.username || ''), m.password) : this.db.login(String(m.username || ''), m.password);
      return this.authenticate(conn, id, this.db.newSession(id));
    }
    if (t === 'resume') {
      const id = this.db.sessionUser(m.token);
      if (!id) return conn.send({ t: 'auth_fail', msg: 'Session expired, please log in again' });
      return this.authenticate(conn, id, m.token);
    }
    if (!conn.userId) return conn.send({ t: 'error', msg: 'Not logged in' });
    switch (t) {
      case 'profile_get': return conn.send({ t: 'profile', profile: this.db.profile(conn.userId), history: this.db.history(conn.userId) });
      case 'avatar_save': return this.saveAvatar(conn, m.avatar);
      case 'achievements_get': return this.sendAchievements(conn);
      case 'leaderboard': return conn.send({ t: 'leaderboard', scope: m.scope, list: this.db.leaderboard(['global', 'daily', 'weekly', 'ranked'].includes(m.scope) ? m.scope : 'global') });
      case 'queue': return this.queue(conn, m.mode, !!m.expert);
      case 'room_create': return this.createRoom(conn, !!m.expert);
      case 'room_join': return this.joinRoom(conn, String(m.code || '').toUpperCase());
      case 'launch': return this.launch(conn);
      case 'room_settings': return this.roomSettings(conn, m.settings || {});
      case 'kick': return this.kick(conn, Number(m.id));
      case 'remove_all': return this.removeAll(conn);
      case 'close_room': return this.closeRoom(conn);
      case 'end_round': return this.endRound(conn);
      case 'stats_get': return conn.send({ t: 'stats', stats: this.db.stats(conn.userId), profile: this.db.profile(conn.userId) });
      case 'intro_skip': return this.skipIntro(conn);
      case 'leave': return this.leave(conn);
      case 'restart': return this.restart(conn);
      case 'chat': return this.chat(conn, m.id);
      case 'move': return this.move(conn, m);
      case 'cp_open': return this.openCheckpoint(conn);
      case 'answer': return this.answer(conn, m.cid, m.answer);
      case 'skip': return this.skip(conn, m.cid);
      case 'exit': return this.exitLevel(conn);
      case 'stomp': return this.stomp(conn, Number(m.id));
      case 'hurt': return this.hurt(conn);
      case 'chip': return this.chip(conn, Number(m.id));
      case 'crate': return this.crate(conn, Number(m.id));
      case 'power_use': return this.usePower(conn, Number(m.slot) || 0);
      default: return conn.send({ t: 'error', msg: 'Unknown message' });
    }
  }

  // No-signup play: the browser keeps a random device id; the server maps it to a guest account.
  guestLogin(conn, m) {
    const now = Date.now(), log = (this.guestLog.get(conn.ip) || []).filter((t) => now - t < 3600e3);
    const r = this.db.guest(String(m.device || ''), String(m.name || ''), log.length < GUESTS_PER_IP_HOUR);
    if (r.created) { log.push(now); }
    this.guestLog.set(conn.ip, log);
    // a fresh connection with this identity replaces the old one (e.g. after a refresh)
    this.authenticate(conn, r.id, this.db.newSession(r.id));
  }

  authenticate(conn, userId, token) {
    const old = this.conns.get(userId);
    if (old && old !== conn) {
      old.send({ t: 'kicked', msg: 'Logged in from another device' });
      old.userId = null; old.room = null;
      try { old.ws.close(); } catch {}
    }
    conn.userId = userId;
    this.conns.set(userId, conn);
    conn.send({ t: 'auth_ok', token, profile: this.db.profile(userId) });
    for (const room of this.rooms.values()) {
      const p = room.players.get(userId);
      if (!p || p.left || room.state === 'ended') continue;
      p.connected = true; p.awayAt = 0; room.emptySince = 0; conn.room = room;
      if (room.host === userId) room.hostAwayAt = 0;
      this.broadcast(room, { t: 'player_status', id: userId, name: p.name, connected: true });
      if (room.state === 'intro') { this.broadcastLobby(room); conn.send({ t: 'intro', duration: this.opt.introLength, remaining: Math.max(0, (room.introEnd - Date.now()) / 1000) }); }
      else if (room.state === 'playing') {
        conn.send(this.matchStartMsg(room, userId, true));
        if (p.active && Date.now() < p.active.deadline) conn.send({ t: 'challenge', cid: p.active.cid, ...p.active.ch.pub, cp: this.cpInfo(p.active.cp), remaining: (p.active.deadline - Date.now()) / 1000 });
        this.broadcastScores(room);
      } else this.broadcastLobby(room);
      break;
    }
  }

  disconnect(conn) {
    if (!conn.userId) return;
    if (this.conns.get(conn.userId) === conn) this.conns.delete(conn.userId);
    const room = conn.room;
    if (!room) return;
    const p = room.players.get(conn.userId);
    if (!p) return;
    if (room.mode === 'room' && (room.state === 'waiting' || room.state === 'autocount')) {
      p.connected = false; p.awayAt = Date.now(); // phones lock their screens; keep the slot (and the host role) for a while
      if (room.host === p.userId) room.hostAwayAt = Date.now();
      this.updateLobbyState(room);
    } else if (room.state === 'waiting' || room.state === 'countdown') this.removeFromLobby(room, conn.userId);
    else if (room.state === 'playing' || room.state === 'intro') {
      p.connected = false;
      this.broadcast(room, { t: 'player_status', id: p.userId, name: p.name, connected: false });
      if ([...room.players.values()].every((x) => !x.connected)) room.emptySince = Date.now();
    }
  }

  // ---------- rooms & lobby ----------
  newRoom(mode, isPrivate, hostId = null) {
    let code;
    do { code = crypto.randomBytes(3).toString('hex').toUpperCase(); } while (this.rooms.has(code));
    const room = { code, mode, isPrivate, host: hostId, state: 'waiting', players: new Map(), countdownEnd: 0, introEnd: 0, startAt: 0, endAt: 0, id: crypto.randomUUID(), halfDone: false, expert: false,
      round: 1, kicked: new Set(), hostAwayAt: 0,
      settings: mode === 'room' ? { max: ROOM_DEFAULT_MAX, min: Math.min(this.opt.minPlayers, ROOM_DEFAULT_MAX), expert: false, lateJoin: false, autoStart: false } : null };
    this.rooms.set(code, room);
    return room;
  }

  queue(conn, mode, expert = false) {
    mode = MODE_ALIAS[mode] || mode;
    if (!['battle', 'ranked', 'solo', 'timed'].includes(mode)) throw new Error('Unknown mode');
    if (conn.room) this.leave(conn);
    let room;
    if (mode === 'solo' || mode === 'timed') { room = this.newRoom(mode, true, conn.userId); room.expert = expert; }
    else {
      room = [...this.rooms.values()].find((r) => !r.isPrivate && r.mode === mode && !!r.expert === expert && (r.state === 'waiting' || r.state === 'countdown') && r.players.size < this.opt.maxPlayers);
      if (!room) { room = this.newRoom(mode, false); room.expert = expert; }
    }
    this.addToLobby(room, conn);
  }

  createRoom(conn, expert = false) {
    if (conn.room) this.leave(conn);
    const room = this.newRoom('room', true, conn.userId);
    room.expert = expert; room.settings.expert = expert;
    this.addToLobby(room, conn);
  }

  joinRoom(conn, code) {
    const room = this.rooms.get(code);
    if (!room || room.mode !== 'room') throw new Error('Room not found — check the code');
    if (conn.room === room) return this.broadcastLobby(room);
    if (room.kicked.has(conn.userId)) throw new Error('The host removed you from this room');
    const started = room.state === 'intro' || room.state === 'countdown' || room.state === 'playing';
    if (room.state === 'ended' || (started && !room.settings.lateJoin)) throw new Error('That match already started — wait for the next round');
    if (room.players.size >= room.settings.max) throw new Error(`Room is full (${room.settings.max} players)`);
    if (conn.room && conn.room !== room) this.leave(conn);
    this.addToLobby(room, conn);
    if (started) this.lateJoin(room, conn);
  }

  // A player who joins a match that is already running (only when the host allows late joining).
  lateJoin(room, conn) {
    const p = room.players.get(conn.userId);
    if (room.state === 'intro') return conn.send({ t: 'intro', duration: this.opt.introLength, remaining: Math.max(0, (room.introEnd - Date.now()) / 1000) });
    if (room.state === 'countdown') return;
    this.freshState(p);
    this.broadcast(room, { t: 'player_joined', player: { id: p.userId, name: p.name, avatar: p.avatar, lvl: 0, x: p.x, y: p.y, connected: true } });
    conn.send(this.matchStartMsg(room, conn.userId));
    this.broadcastScores(room);
  }

  // ---------- host controls (private rooms) ----------
  hostRoom(conn) {
    const room = conn.room;
    if (!room || room.mode !== 'room') throw new Error('You are not in a private room');
    if (room.host !== conn.userId) throw new Error('Only the host can do that');
    return room;
  }
  roomSettings(conn, s) {
    const room = this.hostRoom(conn);
    if (room.state !== 'waiting' && room.state !== 'autocount') throw new Error('Change settings between rounds');
    const cur = room.settings, int = (v, d) => (Number.isInteger(Number(v)) && v !== null && v !== '' ? Number(v) : d);
    const max = Math.max(2, Math.min(ROOM_MAX_LIMIT, int(s.max, cur.max)));
    if (max < room.players.size) throw new Error(`${room.players.size} players are already in the room — remove some first`);
    const min = Math.max(1, Math.min(max, int(s.min, cur.min)));
    room.settings = { max, min, expert: s.expert === undefined ? cur.expert : !!s.expert, lateJoin: s.lateJoin === undefined ? cur.lateJoin : !!s.lateJoin, autoStart: s.autoStart === undefined ? cur.autoStart : !!s.autoStart };
    room.expert = room.settings.expert;
    if (!room.settings.autoStart && room.state === 'autocount') { room.state = 'waiting'; room.countdownEnd = 0; }
    this.updateLobbyState(room);
  }
  kick(conn, id) {
    const room = this.hostRoom(conn);
    if (id === room.host) throw new Error('The host cannot remove themselves — use CLOSE ROOM or LEAVE');
    const p = room.players.get(id);
    if (!p || p.left) throw new Error('That player is not in the room');
    room.kicked.add(id);
    this.evict(room, p, 'kicked');
    if (room.state === 'playing' && [...room.players.values()].every((x) => x.left)) this.endMatch(room);
    else if (room.players.has(id)) this.broadcastScores(room); else this.updateLobbyState(room);
  }
  // REMOVE ALL PLAYERS: everyone except the host leaves; same room, same code, fresh round.
  removeAll(conn) {
    const room = this.hostRoom(conn);
    if (room.state === 'playing' || room.state === 'intro' || room.state === 'countdown') throw new Error('End the round first, then remove the players');
    for (const p of [...room.players.values()]) if (p.userId !== room.host) this.evict(room, p, 'new_group');
    room.kicked.clear();
    room.round++; room.id = crypto.randomUUID(); room.state = 'waiting'; room.countdownEnd = 0; room.startAt = 0; room.endAt = 0; room.halfDone = false;
    const h = room.players.get(room.host);
    if (h) this.freshState(h);
    this.updateLobbyState(room);
  }
  closeRoom(conn) {
    const room = this.hostRoom(conn);
    for (const p of [...room.players.values()]) if (p.userId !== room.host) this.evict(room, p, 'closed');
    room.state = 'ended';
    this.rooms.delete(room.code);
    conn.room = null;
    conn.send({ t: 'left', closed: true });
  }
  endRound(conn) {
    const room = this.hostRoom(conn);
    if (room.state !== 'playing') throw new Error('No round is running');
    this.endMatch(room);
  }
  // Take a player out of a room (by the host). In a running match they are marked as left so the results stay honest.
  evict(room, p, reason) {
    const c = this.conns.get(p.userId);
    if (room.state === 'playing' || room.state === 'intro') {
      p.left = true; p.connected = false; p.active = null;
      this.broadcast(room, { t: 'player_left', id: p.userId, name: p.name });
    } else room.players.delete(p.userId);
    if (c && c.room === room) {
      c.room = null;
      c.send({ t: 'room_removed', reason, code: room.code, msg: reason === 'kicked' ? 'The host removed you from the room' : reason === 'closed' ? 'The host closed the room' : 'The host started a new group — thanks for playing!' });
    }
  }

  addToLobby(room, conn) {
    const prof = this.db.profile(conn.userId);
    room.players.set(conn.userId, {
      userId: conn.userId, name: prof.username, avatar: prof.avatar, level: prof.level, rank: prof.rank,
      connected: true, left: false, chatAt: 0,
    });
    conn.room = room;
    if (!room.host) room.host = conn.userId;
    this.updateLobbyState(room);
  }

  freshState(p) {
    Object.assign(p, {
      lvl: 0, x: 2, y: 0, f: 1, anim: 'idle', lastMove: Date.now(), budget: 6,
      cpi: 0, cleared: [], skipped: 0, robots: new Set(), crates: new Set(), chips: new Set(), chipXp: 0,
      lives: 3, deaths: 0, maxX: LV.LEVELS.map(() => 0), finished: false, finishAt: 0,
      score: 0, correct: 0, wrong: 0, partial: 0, timeouts: 0, excellent: 0, halluc: 0, streak: 0, speed: 0, coreExcellent: false, stomps: 0,
      active: null, answered: new Set(), used: new Set(), halfPlace: -1, cooldownUntil: 0,
      inv: [], speedUntil: 0, doubleUntil: 0, shieldUntil: 0, frozenUntil: 0, glitchUntil: 0, attacks: 0, hits: 0,
    });
  }

  removeFromLobby(room, userId) {
    room.players.delete(userId);
    if (!room.players.size) { this.rooms.delete(room.code); return; }
    if (room.host === userId) { // the host left on purpose: hand over to the next connected player
      const next = [...room.players.values()].find((p) => p.connected) || room.players.values().next().value;
      room.host = next.userId; room.hostAwayAt = next.connected ? 0 : next.awayAt || Date.now();
      this.broadcast(room, { t: 'host_changed', host: next.userId, name: next.name });
    }
    this.updateLobbyState(room);
  }

  minFor(room) { return room.mode === 'room' ? room.settings.min : SINGLE(room) ? 1 : 2; }
  maxFor(room) { return room.mode === 'room' ? room.settings.max : this.opt.maxPlayers; }
  liveCount(room) { return [...room.players.values()].filter((p) => p.connected && !p.left).length; }

  updateLobbyState(room) {
    const n = room.players.size, now = Date.now();
    if (SINGLE(room)) {
      if (room.state === 'waiting') { room.state = 'countdown'; room.countdownEnd = now + this.opt.startCountdown * 1000; }
    } else if (room.mode === 'room') { // private: host starts, or optional auto-start once the minimum is in
      const ready = this.liveCount(room) >= this.minFor(room) && this.hostHere(room);
      if (room.settings.autoStart && ready && room.state === 'waiting') { room.state = 'autocount'; room.countdownEnd = now + this.opt.autoCountdown * 1000; }
      else if (room.state === 'autocount' && !ready) { room.state = 'waiting'; room.countdownEnd = 0; }
    } else { // public: automatic countdown
      if (n >= 2 && room.state === 'waiting') { room.state = 'countdown'; room.countdownEnd = now + this.opt.lobbyCountdown * 1000; }
      else if (n < 2 && room.state === 'countdown') { room.state = 'waiting'; room.countdownEnd = 0; }
      if (n >= this.opt.maxPlayers && room.state === 'countdown') room.countdownEnd = Math.min(room.countdownEnd, now + this.opt.startCountdown * 1000);
    }
    this.broadcastLobby(room);
  }

  lobbyMsg(room) {
    return {
      t: 'lobby', code: room.code, mode: room.mode, isPrivate: room.isPrivate, host: room.host, state: room.state, expert: !!room.expert,
      max: this.maxFor(room), minPlayers: this.minFor(room), live: this.liveCount(room), settings: room.settings, round: room.round, hostConnected: this.hostHere(room),
      canLaunch: room.mode === 'room' && (room.state === 'waiting' || room.state === 'autocount') && this.liveCount(room) >= this.minFor(room) && this.hostHere(room),
      countdown: room.state === 'countdown' || room.state === 'autocount' ? Math.max(0, (room.countdownEnd - Date.now()) / 1000) : null,
      players: [...room.players.values()].map((p) => ({ id: p.userId, name: p.name, avatar: p.avatar, level: p.level, rank: p.rank, connected: p.connected })),
    };
  }
  broadcastLobby(room) { this.broadcast(room, this.lobbyMsg(room)); }
  hostHere(room) { const h = room.players.get(room.host); return !!(h && h.connected && !h.left); }

  launch(conn) {
    const room = conn.room;
    if (!room || room.mode !== 'room') throw new Error('Only private rooms are launched by a host');
    if (room.host !== conn.userId) throw new Error('Only the host can start the match');
    if (room.state !== 'waiting' && room.state !== 'autocount') throw new Error('Already launching');
    if (this.liveCount(room) < this.minFor(room)) throw new Error(`Need ${this.minFor(room)} players to start (${this.liveCount(room)} connected)`);
    this.beginIntro(room);
  }

  beginIntro(room) {
    room.state = 'intro';
    room.introEnd = Date.now() + this.opt.introLength * 1000;
    this.broadcast(room, { t: 'intro', duration: this.opt.introLength, remaining: this.opt.introLength });
    this.broadcastLobby(room);
  }

  skipIntro(conn) {
    const room = conn.room;
    if (!room || room.state !== 'intro') return;
    if (room.host !== conn.userId) throw new Error('Only the host can skip the story for everyone');
    room.introEnd = Date.now();
    this.broadcast(room, { t: 'intro_skip' });
  }

  leave(conn) {
    const room = conn.room;
    if (!room) return conn.send({ t: 'left' });
    const p = room.players.get(conn.userId);
    if (room.state === 'waiting' || room.state === 'countdown' || room.state === 'autocount') { conn.room = null; this.removeFromLobby(room, conn.userId); }
    else if ((room.state === 'playing' || room.state === 'intro') && p) {
      if (SINGLE(room)) return this.endMatch(room);
      p.left = true; p.connected = false; p.active = null;
      conn.room = null;
      this.broadcast(room, { t: 'player_left', id: p.userId, name: p.name });
      if (room.host === p.userId) { const next = [...room.players.values()].find((x) => !x.left && x.connected) || [...room.players.values()].find((x) => !x.left); if (next) { room.host = next.userId; this.broadcast(room, { t: 'host_changed', host: next.userId, name: next.name }); } }
      if ([...room.players.values()].every((x) => x.left)) this.endMatch(room);
    }
    conn.room = null;
    conn.send({ t: 'left' });
  }

  restart(conn) {
    const room = conn.room;
    const mode = room ? room.mode : 'solo';
    if (room && room.state === 'playing' && SINGLE(room)) { this.endMatch(room, true); return this.queue(conn, mode, !!room.expert); }
    if (room) this.leave(conn);
    if (mode !== 'room') this.queue(conn, mode);
  }

  chat(conn, id) {
    const room = conn.room, i = Number(id);
    if (!room || !Number.isInteger(i) || i < 0 || i >= QUICK_CHAT.length) return;
    const p = room.players.get(conn.userId);
    if (!p || Date.now() < p.chatAt) return;
    p.chatAt = Date.now() + 1500;
    this.broadcast(room, { t: 'chat', from: p.name, id: p.userId, text: QUICK_CHAT[i] });
  }

  // ---------- match ----------
  elapsed(room) { return (Date.now() - room.startAt) / 1000; }
  remaining(room) { return room.mode === 'solo' ? Infinity : Math.max(0, (room.endAt - Date.now()) / 1000); }
  progress(p) { return p.finished ? 100 : Math.round((p.cleared.length / LV.COURSE.length) * 100); }
  cpInfo(cp) { return cp ? { gi: cp.gi, level: cp.level, id: cp.id, name: cp.name, msg: cp.msg, kind: cp.kind } : null; }

  matchStartMsg(room, userId, resumed = false) {
    const me = room.players.get(userId);
    return {
      t: 'match_start', matchId: room.id, mode: room.mode, code: room.code, resumed, expert: !!room.expert,
      duration: room.mode === 'solo' ? 0 : this.opt.duration, finalPhase: this.opt.finalPhase,
      remaining: room.mode === 'solo' ? 0 : this.remaining(room), elapsed: this.elapsed(room), you: userId, host: room.host,
      state: me ? { lvl: me.lvl, x: me.x, y: me.y, cpi: me.cpi, lives: me.lives, robots: [...me.robots], crates: [...me.crates], chips: [...me.chips], inv: me.inv, score: me.score, finished: me.finished } : null,
      players: [...room.players.values()].map((p) => ({ id: p.userId, name: p.name, avatar: p.avatar, level: p.level, rank: p.rank, lvl: p.lvl, x: p.x, y: p.y, connected: p.connected })),
      powers: POWERS, totalCheckpoints: LV.COURSE.length,
    };
  }

  startMatch(room) {
    room.state = 'playing';
    room.startAt = Date.now();
    room.endAt = room.mode === 'solo' ? Infinity : room.startAt + this.opt.duration * 1000;
    for (const p of room.players.values()) this.freshState(p);
    for (const id of room.players.keys()) { const c = this.conns.get(id); if (c && c.room === room) c.send(this.matchStartMsg(room, id)); }
    this.broadcastScores(room);
  }

  tick() {
    const now = Date.now();
    for (const room of [...this.rooms.values()]) {
      if (room.mode === 'room' && (room.state === 'waiting' || room.state === 'autocount')) {
        this.lobbyHousekeeping(room, now);
        if (!this.rooms.has(room.code)) continue;
        if (room.state === 'autocount') { if (now >= room.countdownEnd) this.beginIntro(room); else this.broadcastLobby(room); }
        continue;
      }
      if (room.state === 'intro') {
        if (now >= room.introEnd) {
          room.state = 'countdown';
          room.countdownEnd = now + this.opt.launchCountdown * 1000;
          this.broadcast(room, { t: 'launch_countdown', seconds: this.opt.launchCountdown });
          this.broadcastLobby(room);
        }
        continue;
      }
      if (room.state === 'countdown') {
        if (now >= room.countdownEnd) this.startMatch(room); else this.broadcastLobby(room);
        continue;
      }
      if (room.state !== 'playing') continue;
      for (const p of room.players.values()) {
        if (p.active && now > p.active.deadline + this.opt.grace * 1000) this.applyResult(room, p, p.active, { verdict: 'timeout', met: [], missing: [], feedback: 'Time ran out — no points. Try the terminal again.' }, now);
      }
      if (room.mode === 'solo') {
        if (room.emptySince && now - room.emptySince > 60000) this.endMatch(room);
        continue;
      }
      const rem = this.remaining(room);
      if (!room.halfDone && rem <= this.opt.duration / 2) { room.halfDone = true; this.standings(room).forEach((p, i) => { p.halfPlace = i; }); }
      this.broadcast(room, { t: 'state', remaining: rem, phase: rem <= 10 ? 'final10' : rem <= this.opt.finalPhase ? 'final' : 'normal' });
      const active = [...room.players.values()].filter((x) => !x.left);
      if (rem <= 0) this.endMatch(room);
      else if (active.length && active.every((x) => x.finished) && now - Math.max(...active.map((x) => x.finishAt)) > 3000) this.endMatch(room);
      else if (room.emptySince && now - room.emptySince > 45000) this.endMatch(room);
    }
  }

  // Private lobby: drop players who have been gone longer than the grace period. The host keeps the room
  // through short disconnects; only after the grace period does hosting pass to the next connected player.
  lobbyHousekeeping(room, now) {
    const grace = this.opt.lobbyGrace * 1000;
    let changed = false;
    for (const p of [...room.players.values()]) {
      if (p.connected || p.userId === room.host || !p.awayAt || now - p.awayAt < grace) continue;
      room.players.delete(p.userId); changed = true;
    }
    if (room.hostAwayAt && now - room.hostAwayAt >= grace) {
      const next = [...room.players.values()].find((p) => p.connected && p.userId !== room.host);
      if (!next) { this.rooms.delete(room.code); return; }
      room.players.delete(room.host); room.host = next.userId; room.hostAwayAt = 0; changed = true;
      this.broadcast(room, { t: 'host_changed', host: next.userId, name: next.name });
    }
    if (!room.players.size) { this.rooms.delete(room.code); return; }
    if (changed) this.updateLobbyState(room);
  }

  move(conn, m) {
    const room = conn.room;
    if (!room || room.state !== 'playing') return;
    const p = room.players.get(conn.userId);
    if (!p || !Number.isFinite(m.x) || !Number.isFinite(m.y)) return;
    const now = Date.now(), L = LV.LEVELS[p.lvl];
    if (Number(m.l) !== p.lvl) return; // level changes only through 'exit'
    const boost = now < p.speedUntil ? 1.7 : 1;
    p.budget = Math.min(LV.PHYS.maxSpeed * boost * 2.5, p.budget + LV.PHYS.maxSpeed * boost * Math.max(0, (now - p.lastMove) / 1000));
    p.lastMove = now;
    const dx = Math.max(0, m.x - p.x); // only forward motion is budgeted: respawning backwards is always allowed
    if ((now < p.frozenUntil && m.x !== p.x) || dx > p.budget + 0.5) return conn.send({ t: 'pos_fix', l: p.lvl, x: p.x, y: p.y });
    p.budget -= dx;
    let x = Math.max(0, Math.min(L.len, m.x));
    const cp = LV.COURSE[p.cpi];
    if (cp && cp.level === p.lvl && x > cp.door - 0.4) { // locked security door
      x = cp.door - 0.4;
      conn.send({ t: 'pos_fix', l: p.lvl, x, y: Math.max(0, m.y) });
    }
    p.x = x; p.y = Math.max(-20, Math.min(30, m.y)); p.f = m.f < 0 ? -1 : 1;
    p.anim = ['idle', 'walk', 'run', 'jump', 'fall', 'hurt', 'victory'].includes(m.a) ? m.a : 'idle';
    p.maxX[p.lvl] = Math.max(p.maxX[p.lvl], p.x);
  }

  relayPositions() {
    for (const room of this.rooms.values()) {
      if (room.state !== 'playing' || room.players.size < 2) continue;
      const list = [...room.players.values()].filter((p) => p.connected).map((p) => ({ id: p.userId, l: p.lvl, x: Math.round(p.x * 100) / 100, y: Math.round(p.y * 100) / 100, f: p.f, a: p.anim }));
      this.broadcast(room, { t: 'players_pos', list });
    }
  }

  difficulty(room, p) {
    const byLevel = LEVEL_DIFF[p.lvl] || 3;
    if (room.mode === 'solo') return byLevel;
    const frac = this.elapsed(room) / this.opt.duration;
    return Math.max(byLevel, frac < 0.33 ? 1 : frac < 0.66 ? 2 : 3); // difficulty rises as the match goes on
  }

  openCheckpoint(conn) {
    const room = conn.room;
    if (!room || room.state !== 'playing') throw new Error('No match in progress');
    const p = room.players.get(conn.userId), now = Date.now(), cp = LV.COURSE[p.cpi];
    if (p.active && now <= p.active.deadline + this.opt.grace * 1000) return conn.send({ t: 'challenge', cid: p.active.cid, ...p.active.ch.pub, cp: this.cpInfo(p.active.cp), remaining: (p.active.deadline - now) / 1000 });
    if (!cp || cp.level !== p.lvl) throw new Error('No locked terminal here — keep moving');
    if (Math.abs(p.x - cp.x) > LV.PHYS.cpRange) throw new Error('Get closer to the terminal');
    if (now < p.frozenUntil) throw new Error('You are FROZEN — wait it out!');
    if (now < p.cooldownUntil) throw new Error('Terminal rebooting…');
    const rem = this.remaining(room), finalPhase = room.mode !== 'solo' && rem <= this.opt.finalPhase;
    const build = room.expert ? G.buildChallenge : G.buildQuick;
    const ch = build(cp.kind, cp.kind === 'core' ? 3 : this.difficulty(room, p), p.used, Math.random, finalPhase ? 0.8 : 1);
    if (rem !== Infinity) ch.pub.timeLimit = Math.max(8, Math.min(ch.pub.timeLimit, Math.floor(rem)));
    const cid = crypto.randomBytes(6).toString('hex');
    p.active = { cid, ch, cp, issuedAt: now, deadline: now + ch.pub.timeLimit * 1000 };
    conn.send({ t: 'challenge', cid, ...ch.pub, cp: this.cpInfo(cp), remaining: ch.pub.timeLimit });
  }

  answer(conn, cid, answer) {
    const room = conn.room;
    if (!room || room.state !== 'playing') throw new Error('No match in progress');
    const p = room.players.get(conn.userId);
    if (p.answered.has(cid)) return conn.send({ t: 'error', msg: 'Answer already submitted' });
    if (!p.active || p.active.cid !== cid) return conn.send({ t: 'error', msg: 'No active mission with that id' });
    const now = Date.now();
    const graded = now > p.active.deadline + this.opt.grace * 1000
      ? { verdict: 'timeout', met: [], missing: [], feedback: 'Too late — time ran out.' }
      : G.grade(p.active.ch, typeof answer === 'string' ? answer.slice(0, 2000) : answer);
    this.applyResult(room, p, p.active, graded, now);
  }

  skip(conn, cid) {
    const room = conn.room;
    if (!room || room.state !== 'playing') return;
    const p = room.players.get(conn.userId);
    if (!p.active || p.active.cid !== cid || p.answered.has(cid)) return conn.send({ t: 'error', msg: 'No active mission to skip' });
    p.skipped++;
    this.applyResult(room, p, p.active, { verdict: 'skip', met: [], missing: [], feedback: 'Skipped — the door opens, but no points.' }, Date.now());
  }

  applyResult(room, p, active, graded, now) {
    p.answered.add(active.cid);
    p.active = null;
    p.cooldownUntil = now + 800;
    const S = G.SCORE, v = graded.verdict, breakdown = [];
    if (v === 'excellent') breakdown.push(['Excellent prompt', S.excellent]);
    else if (v === 'correct') breakdown.push(['Correct', S.correct]);
    else if (v === 'partial') breakdown.push(['Partially correct', graded.pts || 50]);
    else if (v === 'wrong') breakdown.push(['Incorrect', S.wrong]);
    else if (v === 'irrelevant') breakdown.push(['Irrelevant answer', S.irrelevant]);
    else if (v === 'skip') breakdown.push(['Skipped', S.skip]);
    else breakdown.push(['Timeout', S.timeout]);
    const good = v === 'excellent' || v === 'correct';
    const passed = good || v === 'partial' || v === 'skip';
    if (good && (now - active.issuedAt) / 1000 <= active.ch.pub.timeLimit * 0.4) { breakdown.push(['Speed bonus', S.speed]); p.speed++; }
    if (good) {
      p.streak++; p.correct++;
      if (p.streak % 3 === 0) { breakdown.push([`Streak x${p.streak}`, S.streak]); this.grantPower(room, p, null, 'streak'); }
      if (v === 'excellent') p.excellent++;
      if (active.ch.kind === 'halluc') p.halluc++;
      if (active.ch.kind === 'core' && v === 'excellent') p.coreExcellent = true;
    } else if (v === 'partial') p.partial++;
    else if (v !== 'skip') { p.streak = 0; if (v === 'timeout') p.timeouts++; else p.wrong++; }
    if ((good || v === 'partial') && now < p.doubleUntil) breakdown.push(['2X POINTS power', breakdown.reduce((a, b) => a + Math.max(0, b[1]), 0)]);
    const delta = breakdown.reduce((s, b) => s + b[1], 0), before = p.score;
    p.score = Math.max(0, p.score + delta);
    const cp = active.cp;
    if (passed && LV.COURSE[p.cpi] === cp) { p.cleared.push(cp.gi); p.cpi++; }
    const c = this.conns.get(p.userId);
    if (c && c.room === room) {
      c.send({
        t: 'result', cid: active.cid, verdict: v, delta: p.score - before, rawDelta: delta, cleared: passed, cp: this.cpInfo(cp),
        breakdown: breakdown.map(([label, pts]) => ({ label, pts })), feedback: graded.feedback, met: graded.met, missing: graded.missing,
        score: p.score, stats: this.stats(p),
      });
    }
    if (passed && v !== 'skip') this.announce(room, p, 'cp', `${p.name.toUpperCase()} RESTORED THE ${cp.name.toUpperCase()}!`, p.score - before);
    this.broadcastScores(room);
  }

  exitLevel(conn) {
    const room = conn.room;
    if (!room || room.state !== 'playing') return;
    const p = room.players.get(conn.userId), L = LV.LEVELS[p.lvl];
    if (!L || p.finished) return;
    const open = L.cps.every((cp) => p.cleared.includes(cp.gi));
    if (!open) throw new Error('Restore every terminal in this zone first');
    if (p.x < L.exit - 2.5) throw new Error('Reach the exit gate first');
    if (p.lvl === LV.LEVELS.length - 1) {
      p.finished = true; p.finishAt = Date.now();
      this.announce(room, p, 'final', `${p.name.toUpperCase()} DEFEATED NEXUS AND RESTORED THE WORLD!`, 0);
      conn.send({ t: 'finished', place: [...room.players.values()].filter((x) => x.finished).length });
      if (SINGLE(room)) setTimeout(() => this.endMatch(room), 3500);
    } else {
      p.lvl++; p.x = 2; p.y = 0; p.budget = 6;
      const T = LV.LEVELS[p.lvl].theme;
      conn.send({ t: 'level_ok', lvl: p.lvl, x: 2 });
      this.announce(room, p, p.lvl === LV.LEVELS.length - 1 ? 'core' : 'level', p.lvl === LV.LEVELS.length - 1 ? `${p.name.toUpperCase()} REACHED THE NEXUS CORE!` : `${p.name.toUpperCase()} UNLOCKED LEVEL ${p.lvl + 1}: ${T.name.toUpperCase()}`, 0);
    }
    this.broadcastScores(room);
  }

  stomp(conn, id) {
    const room = conn.room;
    if (!room || room.state !== 'playing') return;
    const p = room.players.get(conn.userId), r = LV.LEVELS[p.lvl].robots.find((x) => x.id === id);
    if (!r || p.robots.has(id)) return conn.send({ t: 'stomp_fail', id });
    if (Math.abs(p.x - LV.robotX(r, this.elapsed(room))) > 3) return conn.send({ t: 'stomp_fail', id });
    p.robots.add(id); p.stomps++;
    const before = p.score; p.score += 25;
    conn.send({ t: 'stomp_ok', id, points: 25 });
    this.announce(room, p, 'robot', `${p.name.toUpperCase()} DEFEATED A ROGUE ROBOT!`, p.score - before);
    this.broadcastScores(room);
  }

  hurt(conn) {
    const room = conn.room;
    if (!room || room.state !== 'playing') return;
    const p = room.players.get(conn.userId);
    p.lives--;
    if (p.lives <= 0) { p.lives = 3; p.deaths++; conn.send({ t: 'reboot', deaths: p.deaths }); }
    this.broadcastScores(room);
  }

  chip(conn, id) {
    const room = conn.room;
    if (!room || room.state !== 'playing') return;
    const p = room.players.get(conn.userId), c = LV.LEVELS[p.lvl].chips.find((x) => x.id === id);
    if (!c || p.chips.has(id) || Math.abs(p.x - c.x) > 3) return conn.send({ t: 'chip_fail', id });
    p.chips.add(id); p.chipXp += 10;
    conn.send({ t: 'chip_ok', id, xp: 10, total: p.chips.size });
  }

  // ---------- power-ups ----------
  randomPower(room) {
    if (this.opt.forcePower) return this.opt.forcePower;
    const pool = SINGLE(room) ? ['speed', 'double'] : Math.random() < 0.55 ? ATTACKS : BOOSTS;
    return pool[Math.floor(Math.random() * pool.length)];
  }

  grantPower(room, p, power, reason) {
    if (p.inv.length >= MAX_POWERS) return false;
    const pw = power || this.randomPower(room);
    p.inv.push(pw);
    const c = this.conns.get(p.userId);
    if (c && c.room === room) c.send({ t: 'power_got', power: pw, name: POWERS[pw].name, reason, inv: p.inv });
    return true;
  }

  crate(conn, id) {
    const room = conn.room;
    if (!room || room.state !== 'playing') return;
    const p = room.players.get(conn.userId), c = LV.LEVELS[p.lvl].crates.find((x) => x.id === id);
    if (!c || p.crates.has(id) || Math.abs(p.x - c.x) > 3) return conn.send({ t: 'crate_fail', id });
    if (p.inv.length >= MAX_POWERS) { conn.send({ t: 'crate_fail', id }); throw new Error('Power slots full — use one first (Q / R)'); }
    p.crates.add(id);
    conn.send({ t: 'crate_ok', id });
    this.grantPower(room, p, null, 'crate');
  }

  usePower(conn, slot) {
    const room = conn.room;
    if (!room || room.state !== 'playing') throw new Error('No match in progress');
    const p = room.players.get(conn.userId), pw = p.inv[slot];
    if (!pw) throw new Error('No power in that slot');
    const def = POWERS[pw], now = Date.now();
    const fx = { t: 'power_fx', type: pw, name: def.name, from: p.userId, fromName: p.name };
    if (def.kind === 'boost') {
      p.inv.splice(slot, 1);
      p[pw === 'speed' ? 'speedUntil' : pw === 'double' ? 'doubleUntil' : 'shieldUntil'] = now + def.secs * 1000;
      this.broadcast(room, { ...fx, secs: def.secs });
    } else {
      let target = null, best = def.range;
      for (const o of room.players.values()) {
        if (o === p || !o.connected || o.left || o.lvl !== p.lvl || o.finished) continue;
        const d = Math.abs(o.x - p.x);
        if (d <= best) { best = d; target = o; }
      }
      if (!target) throw new Error(`No rival within ${def.range} tiles on this level — get closer to use ${def.name}`);
      p.inv.splice(slot, 1);
      p.attacks++;
      if (now < target.shieldUntil) {
        target.shieldUntil = 0;
        this.broadcast(room, { ...fx, to: target.userId, toName: target.name, blocked: true });
      } else {
        target.hits++;
        let amount = 0;
        if (pw === 'freeze') target.frozenUntil = now + def.secs * 1000;
        if (pw === 'glitch') target.glitchUntil = now + def.secs * 1000;
        if (pw === 'drain') { amount = Math.min(def.amount, target.score); target.score -= amount; p.score += amount; }
        this.broadcast(room, { ...fx, to: target.userId, toName: target.name, blocked: false, secs: def.secs || 0, amount });
        if (amount) this.broadcastScores(room);
      }
    }
    conn.send({ t: 'power_inv', inv: p.inv });
  }

  // ---------- scoring & results ----------
  announce(room, p, kind, text, points) {
    this.broadcast(room, { t: 'announce', kind, id: p.userId, name: p.name, avatar: p.avatar, text, points, progress: this.progress(p), lvl: p.lvl });
  }

  stats(p) {
    const n = p.correct + p.partial + p.wrong;
    return { score: p.score, correct: p.correct, partial: p.partial, wrong: p.wrong, timeouts: p.timeouts, skipped: p.skipped, accuracy: n ? Math.round(((p.correct + p.partial * 0.5) / n) * 100) : 0, streak: p.streak, lives: p.lives, lvl: p.lvl, cpi: p.cpi, progress: this.progress(p), finished: p.finished };
  }

  obstaclesCleared(p) {
    let n = 0;
    LV.LEVELS.forEach((L, i) => { if (i < p.lvl || p.finished) n += L.obstacles.length; else if (i === p.lvl) n += L.obstacles.filter((o) => o.x < p.maxX[i]).length; });
    return n;
  }

  standings(room) {
    return [...room.players.values()].sort((a, b) => b.score - a.score || this.progress(b) - this.progress(a) || a.wrong - b.wrong || a.userId - b.userId);
  }

  broadcastScores(room) {
    const list = this.standings(room).map((p, i) => ({ id: p.userId, name: p.name, avatar: p.avatar, rank: p.rank, place: i + 1, connected: p.connected, left: p.left, ...this.stats(p) }));
    this.broadcast(room, { t: 'scoreboard', list });
  }

  endMatch(room, silent = false) {
    if (room.state === 'ended') return;
    room.state = 'ended';
    const keep = room.mode === 'room'; // private rooms persist between rounds with the same code and host
    if (!keep) this.rooms.delete(room.code);
    if (!room.startAt) { if (keep) this.nextRound(room); return; }
    const order = this.standings(room), n = order.length;
    const multi = !SINGLE(room) && n >= 2;
    const winner = multi && order[0].score > 0 ? order[0] : null;
    const results = [], personal = new Map();
    order.forEach((p, place) => {
      const prof = this.db.profile(p.userId), life = this.db.lifetime(p.userId), have = new Set(prof.achievements), earned = [];
      const won = !!winner && winner === p;
      const check = (id, cond) => { if (cond && !have.has(id)) earned.push(id); };
      check('first_mission', p.correct >= 1);
      check('prompt_master', life.excellent + p.excellent >= 10);
      check('ai_debugger', life.halluc + p.halluc >= 5);
      check('speed_thinker', p.speed >= 3);
      check('perfect_accuracy', p.correct >= 5 && p.wrong === 0);
      check('comeback', multi && won && p.halfPlace === n - 1);
      check('multiplayer_champion', multi && won);
      check('ultimate', p.coreExcellent || p.finished);
      const obstacles = this.obstaclesCleared(p);
      const achXp = earned.reduce((s, a) => s + (P.ACH_XP[a] || 0), 0);
      const xp = Math.floor(p.score / 5) + p.correct * 10 + (won ? 100 : 0) + p.chipXp + obstacles * 2 + achXp;
      const rp = room.mode === 'ranked' && multi ? P.rpDelta(place, n) : 0;
      results.push({ userId: p.userId, score: p.score, correct: p.correct, wrong: p.wrong, place: place + 1, won, xp, rp, excellent: p.excellent, halluc: p.halluc, newAchs: earned });
      personal.set(p.userId, { before: prof, xp, rp, earned, won, place: place + 1, obstacles });
    });
    this.db.saveMatch(room.id, room.mode, winner ? winner.userId : null, results);
    const standings = order.map((p, i) => ({ id: p.userId, name: p.name, avatar: p.avatar, place: i + 1, left: p.left, obstacles: personal.get(p.userId).obstacles, ...this.stats(p) }));
    for (const p of order) {
      const c = this.conns.get(p.userId);
      if (!c || c.room !== room) continue;
      if (!keep) c.room = null;
      if (silent) continue;
      const me = personal.get(p.userId), after = this.db.profile(p.userId);
      c.send({
        t: 'match_end', matchId: room.id, mode: room.mode, winner: winner ? { id: winner.userId, name: winner.name, avatar: winner.avatar } : null, standings,
        you: {
          place: me.place, won: me.won, xp: me.xp, rp: me.rp, levelBefore: me.before.level, levelAfter: after.level, rankBefore: me.before.rank, rankAfter: after.rank,
          chipXp: p.chipXp, obstacles: me.obstacles, stomps: p.stomps, deaths: p.deaths, finished: p.finished, progress: this.progress(p),
          achievements: me.earned.map((id) => P.ACHIEVEMENTS.find((a) => a.id === id)),
          unlocks: after.unlocked.filter((u) => !me.before.unlocked.includes(u)).map((u) => ({ key: u, rule: P.UNLOCK_RULES[u] || '' })),
        },
        profile: after, roomCode: keep ? room.code : null,
      });
    }
    if (keep) this.nextRound(room);
  }

  // After a round: same room, same code, same host. Players who left or dropped are cleared; the others wait in the lobby.
  nextRound(room) {
    for (const p of [...room.players.values()]) {
      const c = this.conns.get(p.userId), here = !p.left && c && c.room === room;
      if (here) { p.connected = true; p.awayAt = 0; continue; }
      if (p.userId === room.host && !p.left) { p.connected = false; p.awayAt = Date.now(); room.hostAwayAt = Date.now(); continue; }
      room.players.delete(p.userId);
    }
    if (!room.players.size) { this.rooms.delete(room.code); return; }
    if (!room.players.has(room.host)) { const next = room.players.values().next().value; room.host = next.userId; this.broadcast(room, { t: 'host_changed', host: next.userId, name: next.name }); }
    room.state = 'waiting'; room.id = crypto.randomUUID(); room.startAt = 0; room.endAt = 0; room.halfDone = false; room.countdownEnd = 0; room.emptySince = 0;
    this.updateLobbyState(room);
  }

  // ---------- misc ----------
  saveAvatar(conn, av) {
    const prof = this.db.profile(conn.userId), clean = P.validateAvatar(av, prof.unlocked);
    if (!clean) throw new Error('That avatar item is locked or invalid');
    this.db.setAvatar(conn.userId, clean);
    conn.send({ t: 'profile', profile: this.db.profile(conn.userId) });
  }

  sendAchievements(conn) {
    const have = new Set(this.db.achievements(conn.userId));
    conn.send({ t: 'achievements', list: P.ACHIEVEMENTS.map((a) => ({ ...a, unlocked: have.has(a.id) })), unlockRules: P.UNLOCK_RULES });
  }

  broadcast(room, msg) {
    const s = JSON.stringify(msg);
    for (const id of room.players.keys()) {
      const c = this.conns.get(id);
      if (c && c.room === room && c.ws.readyState === 1) c.ws.send(s);
    }
  }
}

module.exports = { Hub, QUICK_CHAT, POWERS, MAX_PLAYERS };
