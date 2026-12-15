// ===================== art: procedural pixel art =====================
function shade(hex, k) { const c = parseInt(hex.slice(1), 16); let r = (c >> 16) & 255, g = (c >> 8) & 255, b = c & 255; const f = (v) => clamp(Math.round(k < 0 ? v * (1 + k) : v + (255 - v) * k), 0, 255); return '#' + [f(r), f(g), f(b)].map((v) => v.toString(16).padStart(2, '0')).join(''); }
function cvs(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); g.imageSmoothingEnabled = false; return [c, g]; }
// Black 1-px arcade outline around every opaque pixel.
function outline(src) {
  const [c, g] = cvs(src.width, src.height), [s, sg] = cvs(src.width, src.height);
  sg.drawImage(src, 0, 0); sg.globalCompositeOperation = 'source-in'; sg.fillStyle = '#000'; sg.fillRect(0, 0, s.width, s.height);
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) g.drawImage(s, dx, dy);
  g.drawImage(src, 0, 0);
  return c;
}

// ---------- player characters (24×32 px frames, feet at y=31, facing right) ----------
const SW = 24, SH = 32;
const FRAMES = ['idle0', 'idle1', 'walk0', 'walk1', 'walk2', 'walk3', 'run0', 'run1', 'run2', 'run3', 'jump', 'fall', 'hurt', 'win0', 'win1'];
const POSE = {
  idle0: { l: 0, r: 0, al: 0, ar: 0, bob: 0 }, idle1: { l: 0, r: 0, al: 0, ar: 0, bob: 1 },
  walk0: { l: 2, r: -2, al: -2, ar: 2, bob: 0 }, walk1: { l: 0, r: 0, al: 0, ar: 0, bob: 1 }, walk2: { l: -2, r: 2, al: 2, ar: -2, bob: 0 }, walk3: { l: 0, r: 0, al: 0, ar: 0, bob: 1 },
  run0: { l: 4, r: -3, al: -3, ar: 3, bob: 0, lean: 1 }, run1: { l: 1, r: 1, al: 0, ar: 0, bob: 1, lean: 1, lift: 'r' }, run2: { l: -3, r: 4, al: 3, ar: -3, bob: 0, lean: 1 }, run3: { l: 1, r: 1, al: 0, ar: 0, bob: 1, lean: 1, lift: 'l' },
  jump: { l: 3, r: -1, al: -3, ar: -3, bob: -1, up: true, lift: 'l' }, fall: { l: -2, r: 3, al: 2, ar: 2, bob: 0, armsUp: true },
  hurt: { l: -1, r: 1, al: 3, ar: 3, bob: 0, armsUp: true }, win0: { l: -1, r: 1, al: 0, ar: 0, bob: 0, victory: true }, win1: { l: -1, r: 1, al: 0, ar: 0, bob: -2, victory: true },
};
function drawChar(g, cfg, poseName, flash) {
  const C = CHARS[cfg.preset] || CHARS[0], p = POSE[poseName];
  const prim = COLORS[cfg.primary] || COLORS[0], acc = COLORS[cfg.accent] || COLORS[4], hair = HAIR[cfg.hair_color] || HAIR[0];
  const stealth = cfg.outfit === 3;
  const body = stealth ? shade(prim, -0.55) : prim, bodyD = shade(body, -0.35), bodyL = shade(body, 0.25);
  const pants = shade(prim, -0.65), pantsD = shade(pants, -0.3), skin = C.skin, skinD = shade(skin, -0.25), boot = '#15121a';
  const P = (x, y, w, h, c) => { g.fillStyle = flash ? '#ffffff' : c; g.fillRect(x, y, w, h); };
  const by = p.bob, lx = p.lean || 0;
  // legs: slanted pixel rows from hip (y=21) to ankle (y=29)
  const leg = (hipX, swing, col, lifted) => { for (let i = 0; i < 8; i++) { const yy = 21 + i - (lifted && i > 4 ? (i - 4) : 0); P(hipX + Math.round((swing * i) / 7), yy + by * 0, 3, 1, col); } const fx = hipX + swing; P(fx - (swing < 0 ? 1 : 0), 29 - (lifted ? 3 : 0), 4, 2, boot); };
  const tuck = p.up;
  leg(10 + lx, tuck ? p.r - 1 : p.r, pantsD, p.lift === 'r' || tuck);
  // back arm
  const arm = (sx, swing, col, up) => { if (up) { for (let i = 0; i < 6; i++) P(sx + Math.round((swing * i) / 6), 14 + by - i, 2, 1, col); P(sx + swing, 7 + by, 2, 2, skin); return; } for (let i = 0; i < 6; i++) P(sx + Math.round((swing * i) / 6), 14 + by + i, 2, 1, col); P(sx + swing, 20 + by, 2, 2, skin); };
  // cape / long coat behind body
  if (cfg.accessory === 4) { const flap = poseName.startsWith('run') ? 3 : poseName.startsWith('walk') ? 2 : 1; for (let i = 0; i < 12; i++) P(6 - Math.round((flap * i) / 11) + lx, 13 + i + by, 3, 1, shade(prim, -0.5)); }
  if (C.name === 'VEX') for (let i = 0; i < 10; i++) P(6 - Math.round(i / 4) + lx, 15 + i + by, 3, 1, '#14101c');
  arm(8 + lx, p.victory ? -2 : p.al, bodyD, p.armsUp || p.victory);
  leg(12 + lx, tuck ? p.l + 1 : p.l, pants, p.lift === 'l');
  // torso
  P(8 + lx, 13 + by, 8, 9, body); P(8 + lx, 13 + by, 8, 1, bodyL); P(15 + lx, 14 + by, 1, 8, bodyD);
  if (cfg.outfit === 1) { P(9 + lx, 14 + by, 6, 4, shade(prim, 0.45)); P(9 + lx, 18 + by, 6, 1, '#000'); }
  if (cfg.outfit === 2 || C.name === 'JAX') { const coat = C.name === 'JAX' ? '#e8ecf5' : shade(prim, -0.2); P(7 + lx, 13 + by, 2, 13, coat); P(15 + lx, 13 + by, 2, 11, coat); P(8 + lx, 13 + by, 1, 9, coat); }
  P(8 + lx, 21 + by, 8, 1, '#0a0a0a'); // belt
  P(11 + lx, 21 + by, 2, 1, acc);
  // character-specific torso details
  if (C.name === 'NOVA') { P(8 + lx, 21 + by, 8, 1, '#c8962e'); P(9 + lx, 22 + by, 2, 2, '#8a8f99'); }
  if (C.name === 'RIYA') { P(9 + lx, 15 + by, 2, 2, shade(prim, -0.4)); P(13 + lx, 15 + by, 2, 2, shade(prim, -0.4)); P(8 + lx, 13 + by, 3, 2, shade(prim, -0.5)); }
  if (C.name === 'ORION') { P(9 + lx, 13 + by, 1, 8, '#c8962e'); P(14 + lx, 13 + by, 1, 8, '#c8962e'); }
  if (C.name === 'MEI') { P(8 + lx, 13 + by, 8, 2, acc); for (let i = 0; i < 5; i++) P(7 - i + lx, 14 + by + (i >> 1), 1, 1, acc); for (let i = 0; i < 9; i++) P(9 - (i >> 1) + lx, 11 + i + by, 1, 1, '#c9d3e3'); }
  if (stealth || C.name === 'ZARA') { P(10 + lx, 14 + by, 1, 7, acc); }
  if (cfg.accessory === 1) { P(5 + lx, 14 + by, 3, 6, shade(prim, -0.55)); P(5 + lx, 15 + by, 3, 1, acc); }
  if (C.name === 'KADE') { P(5 + lx, 14 + by, 3, 6, '#4a5260'); P(4 + lx, 16 + by, 1, 6, acc); }
  // head
  const hx = 8 + lx, hy = 4 + by;
  const robot = C.name === 'KADE';
  P(hx, hy, 8, 9, robot ? '#9aa6b6' : skin); P(hx, hy + 8, 8, 1, robot ? '#5a6474' : skinD);
  if (!robot) { P(hx + 5, hy + 4, 2, 2, '#ffffff'); P(hx + 6, hy + 4, 1, 2, '#101018'); P(hx + 5, hy + 7, 2, 1, skinD); P(hx + 8, hy + 5, 1, 2, skin); }
  else { P(hx + 3, hy + 3, 5, 2, acc); P(hx + 2, hy - 3, 1, 3, '#5a6474'); P(hx + 1, hy - 4, 3, 1, acc); P(hx, hy + 6, 8, 1, '#5a6474'); }
  // hair / headgear per character
  const H = (x, y, w, h) => P(hx + x, hy + y, w, h, hair);
  switch (C.name) {
    case 'NOVA': H(-1, -1, 9, 3); H(-1, 0, 3, 8); H(0, 2, 2, 5); P(hx, hy + 2, 8, 2, '#2a2a32'); P(hx + 5, hy + 2, 3, 2, acc); break;
    case 'RIYA': P(hx - 1, hy - 1, 10, 3, shade(prim, -0.45)); P(hx - 1, hy + 1, 2, 4, shade(prim, -0.45)); H(-3, 3, 3, 2); H(-4, 4, 2, 5); P(hx, hy + 8, 8, 1, '#2a2a20'); break;
    case 'JAX': H(0, -1, 8, 2); H(0, 0, 2, 3); P(hx + 4, hy + 4, 4, 1, '#e8ecf5'); P(hx + 5, hy + 4, 2, 2, '#8ff3ff'); break;
    case 'MEI': for (let i = 0; i < 5; i++) { H(-1 + i * 2, -3 + (i % 2), 2, 4); } H(-1, 0, 3, 6); H(0, 0, 8, 2); break;
    case 'ORION': H(0, 0, 2, 4); P(hx - 1, hy - 1, 9, 3, shade(prim, -0.2)); P(hx + 5, hy + 1, 5, 1, shade(prim, -0.45)); break;
    case 'ZARA': H(-3, -5, 13, 6); H(-2, -6, 11, 1); H(-2, 0, 3, 5); P(hx + 4, hy + 3, 4, 2, acc); P(hx - 1, hy + 3, 2, 3, '#2a2a32'); P(hx + 6, hy + 7, 3, 1, '#2a2a32'); break;
    case 'VEX': P(hx - 2, hy - 2, 11, 4, '#14101c'); P(hx - 2, hy, 3, 10, '#14101c'); P(hx + 1, hy + 2, 7, 6, '#0c0a12'); P(hx + 4, hy + 4, 2, 1, acc); P(hx + 7, hy + 4, 1, 1, acc); break;
  }
  // customisation headgear
  if (cfg.helmet === 1) P(hx + 2, hy + 3, 7, 2, acc);
  if (cfg.helmet === 2) { P(hx - 1, hy - 2, 10, 4, shade(prim, -0.35)); P(hx - 1, hy + 2, 2, 3, shade(prim, -0.35)); P(hx + 3, hy + 1, 6, 1, acc); }
  if (cfg.helmet === 3) { P(hx, hy - 2, 8, 2, '#ffc83d'); for (let i = 0; i < 4; i++) P(hx + i * 2, hy - 4, 1, 2, '#ffc83d'); }
  if (cfg.accessory === 3) { P(hx - 1, hy - 5, 10, 1, acc); }
  if (cfg.accessory === 2) { P(7 + lx, 12 + by, 4, 3, shade(prim, 0.35)); P(13 + lx, 12 + by, 4, 3, shade(prim, 0.35)); }
  // front arm (+ held items)
  arm(13 + lx, p.victory ? 2 : p.ar, body, p.armsUp || p.victory);
  if (C.name === 'ORION' && !p.armsUp && !p.victory) { P(15 + lx + p.ar, 20 + by, 1, 4, '#9aa0aa'); P(14 + lx + p.ar, 23 + by, 3, 1, '#9aa0aa'); }
  if (C.name === 'JAX' && !p.armsUp && !p.victory) { P(14 + lx + p.ar, 17 + by, 3, 4, '#1a2a34'); P(15 + lx + p.ar, 18 + by, 1, 2, acc); }
}
const spriteCache = new Map();
function charSheet(cfg) {
  const key = JSON.stringify(cfg);
  if (spriteCache.has(key)) return spriteCache.get(key);
  const frames = {}, flash = {};
  for (const f of FRAMES) {
    const [c, g] = cvs(SW, SH); drawChar(g, cfg, f, false); frames[f] = outline(c);
    if (f === 'hurt' || f === 'idle0') { const [c2, g2] = cvs(SW, SH); drawChar(g2, cfg, f, true); flash[f] = c2; }
  }
  const [face, fg] = cvs(16, 16); fg.drawImage(frames.idle0, 4, 1, 16, 16, 0, 0, 16, 16);
  const sheet = { frames, flash, face };
  spriteCache.set(key, sheet);
  return sheet;
}
function frameFor(anim, t) {
  if (anim === 'walk') return 'walk' + (Math.floor(t * 8) % 4);
  if (anim === 'run') return 'run' + (Math.floor(t * 12) % 4);
  if (anim === 'jump') return 'jump';
  if (anim === 'fall') return 'fall';
  if (anim === 'hurt') return 'hurt';
  if (anim === 'victory') return 'win' + (Math.floor(t * 4) % 2);
  return 'idle' + (Math.floor(t * 1.6) % 2);
}

// ---------- sprites for world objects ----------
const SPR = {};
function buildSprites() {
  let c, g;
  // hostile robot: 2 walk frames + wrecked
  for (let f = 0; f < 3; f++) {
    [c, g] = cvs(22, 24);
    const P = (x, y, w, h, col) => { g.fillStyle = col; g.fillRect(x, y, w, h); };
    if (f === 2) { P(2, 18, 18, 6, '#3a3f4a'); P(4, 16, 6, 3, '#5a6474'); P(13, 19, 4, 2, '#ff3b30'); P(8, 15, 2, 2, '#ffc83d'); }
    else {
      P(4, 4, 14, 12, '#5a6474'); P(4, 4, 14, 2, '#8a96a6'); P(5, 8, 12, 3, '#14121a'); P(7 + (f ? 1 : 0), 9, 6, 1, '#ff3b30'); P(10, 0, 2, 4, '#5a6474'); P(9, 0, 4, 1, '#ff3b30');
      P(2, 8, 2, 6, '#3a3f4a'); P(18, 8, 2, 6, '#3a3f4a'); P(3, 16, 16, 3, '#2a2e36');
      P(5 + (f ? 1 : -1), 19, 4, 5, '#3a3f4a'); P(13 - (f ? 1 : -1), 19, 4, 5, '#3a3f4a');
    }
    SPR['robot' + f] = outline(c);
  }
  // checkpoint terminal: locked / restored
  for (const ok of [0, 1]) {
    [c, g] = cvs(18, 34);
    const P = (x, y, w, h, col) => { g.fillStyle = col; g.fillRect(x, y, w, h); };
    P(3, 10, 12, 24, '#2a2e36'); P(3, 10, 12, 2, '#4a5260'); P(1, 2, 16, 12, '#1a1d24'); P(2, 3, 14, 10, ok ? '#0d3a22' : '#3a0a0a');
    if (ok) { P(5, 8, 2, 2, '#39ff88'); P(7, 9, 2, 2, '#39ff88'); P(9, 7, 2, 2, '#39ff88'); P(11, 5, 2, 2, '#39ff88'); } else { P(8, 5, 2, 5, '#ff3b30'); P(8, 11, 2, 1, '#ff3b30'); }
    P(5, 18, 8, 3, '#14121a'); P(6, 19, 2, 1, ok ? '#39ff88' : '#ff8a1f'); P(9, 19, 2, 1, '#2ee6ff'); P(2, 31, 14, 3, '#14121a');
    SPR['term' + ok] = outline(c);
  }
  // power crate
  [c, g] = cvs(16, 16);
  g.fillStyle = '#8a5a10'; g.fillRect(1, 1, 14, 14); g.fillStyle = '#ffc83d'; g.fillRect(1, 1, 14, 2); g.fillRect(1, 1, 2, 14); g.fillStyle = '#5a3a08'; g.fillRect(13, 3, 2, 12); g.fillRect(3, 13, 12, 2);
  g.fillStyle = '#fff4c0'; [[6, 4], [7, 4], [8, 4], [9, 5], [9, 6], [8, 7], [7, 8], [7, 10]].forEach(([x, y]) => g.fillRect(x, y, 1, 1));
  SPR.crate = outline(c);
  // data chip
  [c, g] = cvs(10, 10);
  g.fillStyle = '#0d4a5a'; g.fillRect(2, 2, 6, 6); g.fillStyle = '#2ee6ff'; g.fillRect(3, 3, 4, 4); g.fillStyle = '#b8fbff'; g.fillRect(3, 3, 1, 1);
  g.fillStyle = '#7a8a90'; for (let i = 0; i < 3; i++) { g.fillRect(0, 3 + i * 2 - 1, 2, 1); g.fillRect(8, 3 + i * 2 - 1, 2, 1); }
  SPR.chip = outline(c);
  // burnt-out car
  [c, g] = cvs(44, 24);
  { const P = (x, y, w, h, col) => { g.fillStyle = col; g.fillRect(x, y, w, h); };
    P(2, 10, 40, 9, '#3a2a24'); P(8, 3, 24, 8, '#2a1e1a'); P(10, 5, 8, 5, '#0a0808'); P(20, 5, 9, 5, '#0a0808'); P(2, 10, 40, 1, '#5a3a2a'); P(30, 12, 6, 3, '#6a3010');
    P(6, 17, 9, 7, '#111'); P(29, 17, 9, 7, '#111'); P(8, 19, 5, 3, '#3a3a3a'); P(31, 19, 5, 3, '#3a3a3a'); P(38, 12, 4, 2, '#ff6a2a'); }
  SPR.car = outline(c);
}

// ---------- backgrounds: one parallax set per zone ----------
const BG = new Map();
function buildBackground(L, viewW, viewH) {
  if (BG.has(L.index)) return BG.get(L.index);
  const T = L.theme, r = rng(1000 + L.index * 77), lenPx = L.len * TILE, layers = [], dyn = [], vh = VIEW.groundPx + 40;
  // sky
  const [sky, sg] = cvs(viewW, viewH);
  const gr = sg.createLinearGradient(0, 0, 0, viewH); gr.addColorStop(0, T.sky[0]); gr.addColorStop(0.55, T.sky[1]); gr.addColorStop(1, T.sky[2]);
  sg.fillStyle = gr; sg.fillRect(0, 0, viewW, viewH);
  for (let y = 0; y < viewH; y += 4) { sg.fillStyle = 'rgba(0,0,0,0.12)'; sg.fillRect(0, y, viewW, 1); } // dithered banding
  for (let i = 0; i < 18; i++) { const cx = r() * viewW, cy = r() * viewH * 0.45, w = 30 + r() * 80; sg.fillStyle = `rgba(0,0,0,${0.18 + r() * 0.2})`; for (let k = 0; k < 6; k++) sg.fillRect(Math.round(cx + (r() - 0.5) * w), Math.round(cy + (r() - 0.5) * 10), Math.round(w * (0.3 + r() * 0.5)), 4 + Math.round(r() * 4)); }
  if (L.theme.key === 'core') { sg.fillStyle = 'rgba(255,34,68,0.18)'; sg.beginPath(); sg.arc(viewW * 0.65, viewH * 0.35, 70, 0, 7); sg.fill(); }
  else { sg.fillStyle = shade(T.accent, -0.35); sg.globalAlpha = 0.35; sg.beginPath(); sg.arc(Math.round(viewW * 0.72), 44, 14, 0, 7); sg.fill(); sg.globalAlpha = 0.12; sg.beginPath(); sg.arc(Math.round(viewW * 0.72), 44, 24, 0, 7); sg.fill(); sg.globalAlpha = 1; }
  layers.push({ c: sky, f: 0 });
  // generic skyline layer builder
  const layer = (f, col, hMin, hMax, wMin, wMax, opts = {}) => {
    const W = Math.ceil(viewW + lenPx * f) + 64, [c, g] = cvs(W, viewH);
    let x = -10;
    while (x < W) {
      const w = wMin + Math.floor(r() * (wMax - wMin)), h = hMin + Math.floor(r() * (hMax - hMin)), top = vh - 40 - h;
      g.fillStyle = col; g.fillRect(x, top, w, h + 40);
      if (r() < 0.6) { for (let k = 0; k < w; k += 3) { const cut = Math.floor(r() * (opts.ruin ? 10 : 3)); g.clearRect(x + k, top, 3, cut); } } // broken tops
      if (opts.windows) for (let wy = top + 6; wy < vh - 44; wy += 6) for (let wx = x + 3; wx < x + w - 3; wx += 5) if (r() < opts.windows) { g.fillStyle = r() < 0.7 ? opts.win : shade(opts.win, -0.4); g.fillRect(wx, wy, 2, 3); }
      if (opts.antenna && r() < 0.35) { g.fillStyle = col; g.fillRect(x + (w >> 1), top - 14, 1, 14); dyn.push({ k: 'blink', f, x: x + (w >> 1), y: top - 15, c: '#ff3b30', ph: r() * 3 }); }
      if (opts.fire && r() < opts.fire) dyn.push({ k: 'fire', f, x: x + 2 + r() * (w - 6), y: top + 2, w: 6 + r() * 10, ph: r() * 9 });
      if (opts.smoke && r() < opts.smoke) dyn.push({ k: 'smoke', f, x: x + w / 2, y: top, ph: r() * 9 });
      x += w + (opts.gap ? Math.floor(r() * opts.gap) : 0);
    }
    layers.push({ c, f }); return g;
  };
  const K = T.key;
  // far skyline
  layer(0.15, shade(T.sky[0], 0.06), 60, 140, 14, 40, { windows: 0.04, win: T.accent, antenna: true, ruin: true });
  // mid layer: zone identity
  if (K === 'city') { layer(0.35, '#1c1214', 50, 120, 22, 50, { windows: 0.12, win: '#ff8a3a', fire: 0.55, smoke: 0.4, ruin: true, gap: 10 }); }
  if (K === 'lab') {
    const g = layer(0.35, '#0f1a20', 40, 90, 30, 60, { windows: 0.1, win: '#39ff88', gap: 16 });
    for (let i = 0; i < 14; i++) { const x = r() * (lenPx * 0.35 + viewW), y = vh - 90 - r() * 40; g.fillStyle = '#16262e'; g.beginPath(); g.arc(x, y, 18 + r() * 14, Math.PI, 0); g.fill(); g.fillStyle = 'rgba(57,255,136,0.25)'; g.fillRect(x - 6, y - 8, 12, 8); dyn.push({ k: 'holo', f: 0.35, x: x - 10, y: y - 40, c: '#2ee6ff', ph: r() * 5 }); }
  }
  if (K === 'factory') {
    const g = layer(0.35, '#22160f', 50, 110, 26, 54, { windows: 0.05, win: '#ffc83d', smoke: 0.8, gap: 12 });
    for (let i = 0; i < 10; i++) { const x = r() * (lenPx * 0.35 + viewW); g.fillStyle = '#1a110c'; g.fillRect(x, vh - 190, 10, 160); g.fillRect(x - 40, vh - 190, 90, 4); g.fillRect(x + 46, vh - 190, 2, 30); }
  }
  if (K === 'data') { layer(0.35, '#120c22', 60, 130, 16, 26, { windows: 0.3, win: '#a855f7', gap: 4 }); for (let i = 0; i < 40; i++) dyn.push({ k: 'blink', f: 0.35, x: r() * (lenPx * 0.35 + viewW), y: vh - 60 - r() * 110, c: r() < 0.5 ? '#ff2bd6' : '#2ee6ff', ph: r() * 4 }); }
  if (K === 'hq') { const g = layer(0.35, '#1e0f14', 70, 110, 40, 80, { windows: 0.08, win: '#ff3b30', gap: 6, antenna: true }); for (let i = 0; i < 8; i++) dyn.push({ k: 'search', f: 0.35, x: r() * (lenPx * 0.35 + viewW), y: vh - 150, ph: r() * 6 }); }
  if (K === 'core') { layer(0.3, '#16060c', 40, 100, 10, 30, { windows: 0.05, win: '#ff2244', gap: 20, ruin: true }); dyn.push({ k: 'core', f: 0.1, x: viewW * 0.65, y: viewH * 0.35, ph: 0 }); }
  // near props layer
  const W = Math.ceil(viewW + lenPx * 0.7) + 64, [nc, ng] = cvs(W, viewH);
  for (let x = 20; x < W; x += 60 + r() * 120) {
    const pick = r(), base = vh - 40;
    ng.fillStyle = shade(T.ground, -0.3);
    if (pick < 0.3) { ng.fillRect(x, base - 70, 3, 70); ng.fillRect(x - 12, base - 66, 27, 2); ng.fillRect(x - 8, base - 56, 19, 2); dyn.push({ k: 'spark', f: 0.7, x: x - 10, y: base - 64, ph: r() * 6 }); }
    else if (pick < 0.55) { ng.fillStyle = '#3a302c'; ng.fillRect(x + 4, base - 46, 3, 46); ng.fillRect(x + 37, base - 46, 3, 46); ng.fillStyle = '#4a3a34'; ng.fillRect(x - 3, base - 67, 52, 26); ng.fillStyle = '#0a0a10'; ng.fillRect(x - 2, base - 66, 50, 24); dyn.push({ k: 'billboard', f: 0.7, x, y: base - 64, ph: r() * 9, c: T.neon, txt: ['NEXUS', 'ERROR', 'OBEY', 'SYS FAIL', 'DANGER', '404'][Math.floor(r() * 6)] }); }
    else if (pick < 0.75) { ng.fillRect(x, base - 14, 30, 14); ng.fillRect(x + 4, base - 22, 12, 8); ng.fillStyle = '#ff3b30'; ng.fillRect(x + 8, base - 19, 3, 1); } // wrecked robot heap
    else { ng.fillRect(x, base - 30, 16, 30); ng.fillStyle = T.accent; ng.fillRect(x + 3, base - 26, 2, 2); ng.fillRect(x + 9, base - 20, 2, 2); }
  }
  layers.push({ c: nc, f: 0.7 });
  const bg = { layers, dyn };
  BG.set(L.index, bg);
  return bg;
}

// ---------- static play layer (ground, platforms, solids, decor) per level ----------
const PLAY = new Map();
function buildPlayLayer(L, viewH, groundPx) {
  if (PLAY.has(L.index)) return PLAY.get(L.index);
  const T = L.theme, W = L.len * TILE + 64, [c, g] = cvs(W, viewH), r = rng(55 + L.index);
  const P = (x, y, w, h, col) => { g.fillStyle = col; g.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h)); };
  for (const [a, b] of L.ground) {
    const x0 = a * TILE, x1 = b * TILE;
    P(x0, groundPx, x1 - x0, viewH - groundPx, T.ground);
    P(x0, groundPx, x1 - x0, 3, T.groundTop); P(x0, groundPx + 3, x1 - x0, 1, shade(T.groundTop, -0.4));
    for (let x = x0; x < x1; x += 4) { if (r() < 0.35) P(x, groundPx + 6 + Math.floor(r() * 20), 2 + Math.floor(r() * 4), 1, shade(T.ground, 0.12)); if (r() < 0.15) P(x, groundPx + 4 + Math.floor(r() * 30), 1, 1, shade(T.ground, -0.4)); }
    for (let x = x0; x < x1; x += TILE) P(x, groundPx + 4, 1, viewH, shade(T.ground, -0.18)); // tile seams
    // broken-bridge edges: jagged ends + hanging rebar
    for (const [ex, dir] of [[x0, 1], [x1, -1]]) {
      if (ex <= 1 || ex >= L.len * TILE - 1) continue;
      for (let i = 0; i < 6; i++) g.clearRect(ex + (dir > 0 ? -1 : -4) + dir * 0, groundPx + 6 + i * 6, dir > 0 ? Math.floor(r() * 4) : 4, 6);
      for (let i = 0; i < 3; i++) P(ex - (dir < 0 ? 1 : 0) + dir * (2 + i * 4), groundPx + 6, 1, 8 + Math.floor(r() * 14), '#8a5a3a');
    }
  }
  for (const s of L.solids) { const img = SPR.car; g.drawImage(img, Math.round(s.x * TILE), Math.round(groundPx - img.height + 2)); }
  for (const p of L.plats) if (!p.mx && !p.fall) drawPlat(g, p.x * TILE, groundPx - p.y * TILE, p.w * TILE, T, false);
  const bg = { c, W };
  PLAY.set(L.index, bg);
  return bg;
}
function drawPlat(g, x, y, w, T, cracked) {
  g.fillStyle = '#2a2e36'; g.fillRect(Math.round(x), Math.round(y), Math.round(w), 6);
  g.fillStyle = cracked ? '#7a4a2a' : '#5a6474'; g.fillRect(Math.round(x), Math.round(y), Math.round(w), 2);
  g.fillStyle = T.accent; for (let i = 4; i < w - 2; i += 10) g.fillRect(Math.round(x + i), Math.round(y + 3), 2, 1);
  g.fillStyle = '#14121a'; g.fillRect(Math.round(x), Math.round(y + 6), Math.round(w), 1);
  if (cracked) { g.fillStyle = '#000'; for (let i = 6; i < w; i += 9) g.fillRect(Math.round(x + i), Math.round(y), 1, 5); }
}
