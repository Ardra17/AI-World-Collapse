// ===================== net: one message protocol, two transports =====================
// Offline (solo / timed) runs the REAL server hub inside the page against a localStorage profile,
// so the rules, scoring and validation are identical to online play. Online uses a WebSocket to the Node server.
const LocalDB = {
  profile() {
    const level = PROG.levelFor(save.xp);
    return { id: 1, username: save.name || 'ENGINEER', avatar: save.avatar, level, xp: save.xp, xp_into_level: save.xp % PROG.XP_PER_LEVEL, xp_per_level: PROG.XP_PER_LEVEL, rp: 0, rank: 'Offline', total_score: save.total, matches: save.matches, wins: 0, achievements: save.achievements.slice(), unlocked: PROG.unlocksFor(level, save.achievements) };
  },
  achievements() { return save.achievements.slice(); },
  lifetime() { return { excellent: save.excellent, halluc: save.halluc }; },
  setAvatar(_, av) { save.avatar = av; persist(); },
  saveMatch(id, mode, winner, results) {
    const r = results[0]; if (!r) return;
    save.xp += r.xp; save.matches++; save.total += r.score; save.excellent += r.excellent; save.halluc += r.halluc;
    for (const a of r.newAchs) if (!save.achievements.includes(a)) save.achievements.push(a);
    save.best.push({ name: save.name || 'ENGINEER', mode, score: r.score, correct: r.correct, wrong: r.wrong, at: Date.now() });
    save.best.sort((a, b) => b.score - a.score); save.best = save.best.slice(0, 20);
    persist();
  },
  history() { return []; },
  leaderboard() { return save.best.map((b, i) => ({ id: i, username: b.name + ' · ' + b.mode, avatar: save.avatar, value: b.score, wins: 0, matches: 1, rank: 'Offline', accuracy: b.correct + b.wrong ? Math.round((b.correct / (b.correct + b.wrong)) * 100) : 0 })); },
  newSession() { return 'local'; }, sessionUser() { return 1; }, login() { return 1; }, register() { return 1; },
};
let localHub = null;
function makeLocal() {
  if (!localHub) localHub = new HUB.Hub(LocalDB, null, { startCountdown: 2, duration: 660 });
  const handlers = {}, ws = { readyState: 1, on(ev, fn) { handlers[ev] = fn; }, send(s) { setTimeout(() => net.onMessage(JSON.parse(s)), 0); }, close() {} };
  localHub.attach(ws);
  return { kind: 'local', send(o) { setTimeout(() => handlers.message && handlers.message(JSON.stringify(o)), 0); }, close() { ws.readyState = 3; handlers.close && handlers.close(); } };
}
function makeWs(url) {
  const ws = new WebSocket(url), out = [];
  const t = { kind: 'ws', ws, send(o) { if (ws.readyState === 1) ws.send(JSON.stringify(o)); else out.push(o); }, close() { t.closing = true; ws.close(); } };
  ws.onopen = () => { while (out.length) ws.send(JSON.stringify(out.shift())); net.onOpen(); };
  ws.onmessage = (e) => { try { net.onMessage(JSON.parse(e.data)); } catch (err) { console.error(err); } };
  ws.onclose = () => { if (!t.closing) net.onDrop(); };
  return t;
}
const net = {
  tr: null, serverOk: false, retry: 0,
  wsUrl() { return location.origin.replace(/^http/, 'ws') + '/ws'; },
  async probe() {
    if (!/^https?:/.test(location.protocol)) return false;
    try { const c = new AbortController(); setTimeout(() => c.abort(), 2500); const r = await fetch('/health', { signal: c.signal }); const j = await r.json(); this.serverOk = !!(j && j.ok); } catch (e) { this.serverOk = false; }
    return this.serverOk;
  },
  local() { if (this.tr) this.tr.close(); online = null; this.tr = makeLocal(); this.tr.send({ t: 'resume', token: 'local' }); },
  connect() { if (this.tr && this.tr.kind === 'ws' && this.tr.ws.readyState <= 1) return; if (this.tr) this.tr.close(); this.tr = makeWs(this.wsUrl()); },
  // No signup: every browser keeps one random device id; the server turns it into a guest player.
  device() { let d = store.get('device', null); if (!d) { const a = new Uint8Array(16); crypto.getRandomValues(a); d = [...a].map((b) => b.toString(16).padStart(2, '0')).join(''); store.set('device', d); } return d; },
  onOpen() { this.tr.send({ t: 'guest', device: this.device(), name: save.name || '' }); },
  onDrop() {
    if (!online) return;
    toast('CONNECTION LOST — reconnecting…', '#ff8a1f', 2.5);
    const wait = Math.min(8000, 800 * 2 ** this.retry++);
    setTimeout(() => { if (!online) return; online.reconnecting = true; this.tr = makeWs(this.wsUrl()); }, wait);
  },
  onMessage(m) { try { onNet(m); } catch (e) { console.error('handler', m.t, e); } },
};
function send(o) { if (net.tr) net.tr.send(o); }
