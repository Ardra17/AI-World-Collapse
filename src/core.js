// ===================== core: helpers, data, saves, audio =====================
const $ = (id) => document.getElementById(id);
const E = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const now = () => performance.now() / 1000;
const fmt = (s) => { s = Math.max(0, Math.ceil(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
const store = {
  get(k, d) { try { const v = localStorage.getItem('pw2_' + k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('pw2_' + k, JSON.stringify(v)); } catch (e) {} },
};
function rng(seed) { return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

const { PHYS, LEVELS, COURSE, robotX, hazardOn, platX } = LVL;
const TILE = 16;

// Palette indices match server/progression.js
const COLORS = ['#2ee6ff', '#ff2bd6', '#a855f7', '#ff3b30', '#ff8a1f', '#39ff88', '#e8ecf5', '#3a3f4a', '#ffc83d', '#b8c4d6'];
const COLOR_N = ['Cyan', 'Magenta', 'Violet', 'Crimson', 'Ember', 'Lime', 'Frost', 'Graphite', 'Gold', 'Chrome'];
const HAIR = ['#1a1418', '#5a321c', '#e0b866', '#eef2f6', '#2ee6ff', '#ff4fd8'];
const HAIR_N = ['Black', 'Brown', 'Blonde', 'White', 'Neon blue', 'Neon pink'];
const OUTFITS = ['Standard', 'Armoured', 'Long coat', 'Stealth'];
const HELMETS = ['None', 'Visor', 'Combat helmet', 'Crown'];
const ACCS = ['None', 'Backpack', 'Shoulder pads', 'Halo', 'Cape'];
const CHARS = [
  { name: 'NOVA', role: 'Cyber Engineer', bio: 'Rewires broken grids with a grin. Goggles on, tools out.', skin: '#f1c9a5', primary: 0, accent: 4, hair: 4 },
  { name: 'KADE', role: 'Robot Hacker', bio: 'Half chrome, all attitude. Talks to machines in their own language.', skin: '#c99a73', primary: 7, accent: 3, hair: 0 },
  { name: 'RIYA', role: 'Resistance Soldier', bio: 'First into the ruins, last to leave. Never misses a jump.', skin: '#9c6644', primary: 5, accent: 8, hair: 0 },
  { name: 'JAX', role: 'Data Scientist', bio: 'Spots a fake statistic from fifty metres away.', skin: '#5c3a24', primary: 6, accent: 0, hair: 0 },
  { name: 'MEI', role: 'Neon Warrior', bio: 'Neon hair, sharper prompts. Fast and fearless.', skin: '#f3d6be', primary: 1, accent: 0, hair: 5 },
  { name: 'ORION', role: 'Tech Mechanic', bio: 'Can fix anything with a wrench and the right instruction.', skin: '#b07d57', primary: 4, accent: 8, hair: 1 },
  { name: 'ZARA', role: 'Digital Specialist', bio: 'Reads code like poetry. Her visor sees the hidden data.', skin: '#4a2a18', primary: 2, accent: 5, hair: 0 },
  { name: 'VEX', role: 'Shadow Programmer', bio: 'Nobody has seen his face. Everybody has seen his commits.', skin: '#cfd8e6', primary: 7, accent: 3, hair: 3 },
];
const KC = { fix: '#2ee6ff', halluc: '#b36bff', pressure: '#ff8a1f', robot: '#39ff88', creative: '#ff2bd6', core: '#ff3b30' };
const KT = { fix: 'FIX THE BROKEN PROMPT', halluc: 'HALLUCINATION DETECTOR', pressure: 'PROMPT UNDER PRESSURE', robot: 'ROBOT COMMAND', creative: 'CREATIVE GENERATION', core: 'FINAL NEXUS CORE' };
const PW = {
  speed: { n: 'SPEED', c: '#39ff88', atk: false }, double: { n: '2X PTS', c: '#ffc83d', atk: false }, shield: { n: 'SHIELD', c: '#2ee6ff', atk: false },
  freeze: { n: 'FREEZE', c: '#9fe6ff', atk: true }, glitch: { n: 'GLITCH', c: '#ff2bd6', atk: true }, drain: { n: 'DRAIN', c: '#ff3b30', atk: true },
};
const PW_VERB = { freeze: 'FROZE', glitch: 'GLITCHED', drain: 'DRAINED' };
const VERDICT = { excellent: ['EXCELLENT PROMPT!', '#ffc83d'], correct: ['CORRECT!', '#39ff88'], partial: ['PARTIALLY CORRECT', '#2ee6ff'], wrong: ['INCORRECT', '#ff3b30'], irrelevant: ['IRRELEVANT', '#ff3b30'], timeout: ['TIME OUT', '#9a8f86'], skip: ['SKIPPED', '#9a8f86'] };
const QUICK_DEFAULT = ['Good luck!', 'Nice prompt!', 'Watch the lasers!', 'Heading to the Core!', 'GG', 'Wait for me!', 'Hallucination spotted!', "Let's restore NEXUS!"];

const DEF_AV = { preset: 0, helmet: 0, accessory: 0, primary: 0, accent: 4, hair_color: 4, outfit: 0 };
const save = Object.assign({ name: '', avatar: { ...DEF_AV }, xp: 0, matches: 0, total: 0, excellent: 0, halluc: 0, achievements: [], best: [] }, store.get('save', {}));
const settings = Object.assign({ master: 0.8, music: 0.5, sfx: 0.8, muted: false, shake: true, expert: false }, store.get('settings', {}));
const persist = () => { store.set('save', save); store.set('settings', settings); };
let online = null; // { ws, profile, quick, token }
function prof() {
  if (online && online.profile) return online.profile;
  const level = PROG.levelFor(save.xp);
  return { id: 1, username: save.name || 'ENGINEER', avatar: save.avatar, level, xp: save.xp, xp_into_level: save.xp % PROG.XP_PER_LEVEL, xp_per_level: PROG.XP_PER_LEVEL, rank: 'Offline', rp: 0, matches: save.matches, wins: 0, achievements: save.achievements, unlocked: PROG.unlocksFor(level, save.achievements) };
}
const isUnlocked = (k) => prof().unlocked.includes(k);

// ===================== audio: synthesised chiptune =====================
const AU = {
  ctx: null,
  init() {
    if (this.ctx) return;
    try {
      const C = window.AudioContext || window.webkitAudioContext;
      this.ctx = new C();
      this.master = this.ctx.createGain(); this.master.connect(this.ctx.destination);
      this.mus = this.ctx.createGain(); this.mus.connect(this.master);
      this.fx = this.ctx.createGain(); this.fx.connect(this.master);
      this.apply(); this.music();
    } catch (e) { this.ctx = null; }
  },
  apply() { if (!this.ctx) return; this.master.gain.value = settings.muted ? 0 : settings.master; this.mus.gain.value = settings.music * 0.35; this.fx.gain.value = settings.sfx * 0.9; },
  tone(f, d, type = 'square', v = 0.2, f2 = 0, when = 0, out) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + when, o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(f, t); if (f2) o.frequency.exponentialRampToValueAtTime(Math.max(20, f2), t + d);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v, t + 0.005); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    o.connect(g); g.connect(out || this.fx); o.start(t); o.stop(t + d + 0.05);
  },
  noise(d, v = 0.2, freq = 1200, when = 0) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + when, n = Math.floor(this.ctx.sampleRate * d), b = this.ctx.createBuffer(1, n, this.ctx.sampleRate), a = b.getChannelData(0);
    for (let i = 0; i < n; i++) a[i] = (Math.random() * 2 - 1) * (1 - i / n);
    const s = this.ctx.createBufferSource(), f = this.ctx.createBiquadFilter(), g = this.ctx.createGain();
    s.buffer = b; f.type = 'lowpass'; f.frequency.value = freq; g.gain.value = v;
    s.connect(f); f.connect(g); g.connect(this.fx); s.start(t);
  },
  play(n) {
    const T = this.tone.bind(this), hz = (m) => 440 * 2 ** ((m - 69) / 12);
    switch (n) {
      case 'click': T(1200, 0.04, 'square', 0.08); break;
      case 'jump': T(280, 0.16, 'square', 0.12, 620); break;
      case 'land': this.noise(0.07, 0.18, 400); break;
      case 'step': this.noise(0.03, 0.05, 900); break;
      case 'hurt': T(400, 0.3, 'sawtooth', 0.15, 80); this.noise(0.2, 0.2, 800); break;
      case 'stomp': T(180, 0.12, 'square', 0.2, 60); this.noise(0.15, 0.25, 1500); T(880, 0.1, 'square', 0.1, 0, 0.08); break;
      case 'chip': T(hz(84), 0.07, 'square', 0.1); T(hz(91), 0.12, 'square', 0.1, 0, 0.06); break;
      case 'power': [72, 76, 79, 84, 88].forEach((m, i) => T(hz(m), 0.08, 'square', 0.1, 0, i * 0.05)); break;
      case 'cp': T(hz(60), 0.1, 'square', 0.12); T(hz(67), 0.1, 'square', 0.12, 0, 0.1); T(hz(72), 0.25, 'square', 0.12, 0, 0.2); break;
      case 'good': [72, 76, 79, 84].forEach((m, i) => T(hz(m), 0.12, 'square', 0.12, 0, i * 0.08)); break;
      case 'bad': T(200, 0.18, 'sawtooth', 0.14, 120); T(150, 0.3, 'sawtooth', 0.14, 90, 0.18); break;
      case 'door': this.noise(0.6, 0.2, 300); T(90, 0.5, 'square', 0.12, 180); break;
      case 'level': [60, 64, 67, 72, 76, 79, 84].forEach((m, i) => T(hz(m), 0.12, 'square', 0.12, 0, i * 0.07)); break;
      case 'win': [72, 72, 72, 76, 79, 76, 79, 84].forEach((m, i) => T(hz(m), 0.16, 'square', 0.13, 0, i * 0.12)); break;
      case 'lose': [67, 63, 60, 55].forEach((m, i) => T(hz(m), 0.3, 'triangle', 0.2, 0, i * 0.22)); break;
      case 'tick': T(1000, 0.06, 'square', 0.12); break;
      case 'warn': for (let i = 0; i < 3; i++) T(i % 2 ? 660 : 440, 0.12, 'square', 0.1, 0, i * 0.14); break;
      case 'zap': T(1400, 0.25, 'sawtooth', 0.1, 200); break;
      case 'announce': T(hz(79), 0.08, 'square', 0.08); T(hz(84), 0.14, 'square', 0.08, 0, 0.08); break;
    }
  },
  music() {
    // Dark minor-key chiptune loop: bass, arpeggio, noise hats. Scheduled ahead in small batches.
    const prog = [[45, 48, 52], [41, 45, 48], [43, 47, 50], [40, 43, 47]];
    const hz = (m) => 440 * 2 ** ((m - 69) / 12);
    let step = 0, next = this.ctx.currentTime + 0.1;
    setInterval(() => {
      if (!this.ctx || this.ctx.state !== 'running') return;
      while (next < this.ctx.currentTime + 0.35) {
        const ch = prog[Math.floor(step / 16) % 4], w = next - this.ctx.currentTime, s = step % 16;
        if (s % 4 === 0) this.tone(hz(ch[0] - 12), 0.22, 'triangle', 0.35, 0, w, this.mus);
        if (s % 4 === 2) this.tone(hz(ch[0] - 12), 0.12, 'triangle', 0.25, 0, w, this.mus);
        this.tone(hz([...ch, ch[0] + 12][s % 4] + 12), 0.09, 'square', 0.045, 0, w, this.mus);
        if (s % 2 === 1) { const t = this.ctx.currentTime + w, n = 600, b = this.ctx.createBuffer(1, n, this.ctx.sampleRate), a = b.getChannelData(0); for (let i = 0; i < n; i++) a[i] = (Math.random() * 2 - 1) * (1 - i / n); const src = this.ctx.createBufferSource(), g = this.ctx.createGain(); src.buffer = b; g.gain.value = 0.05; src.connect(g); g.connect(this.mus); src.start(t); }
        step++; next += 0.13;
      }
    }, 90);
  },
};
document.addEventListener('pointerdown', () => { AU.init(); if (AU.ctx && AU.ctx.state === 'suspended') AU.ctx.resume(); }, { capture: true });
document.addEventListener('keydown', () => { AU.init(); }, { capture: true, once: true });
