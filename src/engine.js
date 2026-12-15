// ===================== engine: input, physics, camera, rendering =====================
const cv = $('game'), ctx = cv.getContext('2d');
const VIEW = { W: 480, H: 270, groundPx: 206 };
cv.style.objectFit = 'contain';
function resizeView() {
  VIEW.W = Math.round(clamp(VIEW.H * (innerWidth / Math.max(1, innerHeight)), 400, 620));
  cv.width = VIEW.W; cv.height = VIEW.H; ctx.imageSmoothingEnabled = false;
  BG.clear();
}
addEventListener('resize', resizeView);

const G = { active: false, inv: [], lives: 3, stats: { score: 0 }, remotes: new Map(), roster: new Map(), particles: [], popups: [], beams: [], doorOpen: new Map() };
const player = { x: 2, y: 0, vx: 0, vy: 0, onGround: true, coyote: 0, buf: 0, hold: 0, face: 1, knock: 0, anim: 'idle', inv: 0, safeX: 2, plat: null, landT: 0, stepT: 0 };

// ---------- input: keyboard + on-screen buttons (pointerdown / pointerup, multi-touch) ----------
const inp = { left: false, right: false, jump: false, jumpPressed: false, act: false };
const keys = new Set();
const btn = { L: false, R: false, J: false };
function bindHold(el, k) {
  const ids = new Set();
  const down = (e) => { e.preventDefault(); ids.add(e.pointerId); try { el.setPointerCapture(e.pointerId); } catch (x) {} btn[k] = true; el.classList.add('down'); if (k === 'J') inp.jumpPressed = true; };
  const up = (e) => { ids.delete(e.pointerId); if (!ids.size) { btn[k] = false; el.classList.remove('down'); } };
  el.addEventListener('pointerdown', down);
  for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) el.addEventListener(ev, up);
  el.addEventListener('contextmenu', (e) => e.preventDefault());
}
bindHold($('bL'), 'L'); bindHold($('bR'), 'R'); bindHold($('bJ'), 'J');
$('bA').addEventListener('pointerdown', (e) => { e.preventDefault(); inp.act = true; });
function clearInput() { keys.clear(); btn.L = btn.R = btn.J = false; inp.left = inp.right = inp.jump = inp.jumpPressed = inp.act = false; document.querySelectorAll('.cb.down').forEach((b) => b.classList.remove('down')); }
addEventListener('blur', clearInput);
document.addEventListener('visibilitychange', () => { if (document.hidden) clearInput(); });
addEventListener('keydown', (e) => {
  if (/INPUT|TEXTAREA/.test(document.activeElement && document.activeElement.tagName)) return;
  if (!G.active) return;
  if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space'].includes(e.code)) e.preventDefault();
  if (e.repeat) return;
  keys.add(e.code);
  if (['Space', 'ArrowUp', 'KeyW'].includes(e.code)) inp.jumpPressed = true;
  if (['KeyE', 'Enter'].includes(e.code)) inp.act = true;
  if (e.code === 'KeyQ') usePower(0);
  if (e.code === 'KeyR') usePower(1);
  if (e.code === 'KeyL' || e.code === 'Tab') { e.preventDefault(); toggleBoard(); }
});
addEventListener('keyup', (e) => keys.delete(e.code));
// Stop the page from scrolling / zooming while playing.
document.addEventListener('touchmove', (e) => { if (G.active && !e.target.closest('.modal,.scr')) e.preventDefault(); }, { passive: false });
function readInput() {
  inp.left = keys.has('ArrowLeft') || keys.has('KeyA') || btn.L;
  inp.right = keys.has('ArrowRight') || keys.has('KeyD') || btn.R;
  inp.jump = keys.has('Space') || keys.has('ArrowUp') || keys.has('KeyW') || btn.J;
}

// ---------- level runtime ----------
function solids(L) {
  const out = L.ground.map(([a, b]) => ({ x0: a, x1: b, y0: -60, y1: 0 }));
  for (const s of L.solids) out.push({ x0: s.x + 0.15, x1: s.x + s.w - 0.15, y0: 0, y1: s.h });
  for (const cp of L.cps) if (!cpCleared(cp)) out.push({ x0: cp.door - 0.05, x1: cp.door + 0.6, y0: 0, y1: PHYS.doorH, door: cp.gi });
  out.push({ x0: -5, x1: 0.3, y0: -60, y1: 60 });
  return out;
}
const cpCleared = (cp) => G.cpi > cp.gi;
const levelOpen = (L) => L.cps.every(cpCleared);
const collapse = new Map(); // plat index -> {t0, fallAt}
function platState(L, i, t) {
  const p = L.plats[i];
  if (!p.fall) return { x: platX(p, t), y: p.y, solid: true, drop: 0 };
  const s = collapse.get(i);
  if (!s) return { x: p.x, y: p.y, solid: true, drop: 0, shake: 0 };
  const k = t - s.t0;
  if (k < 0.55) return { x: p.x + (Math.random() - 0.5) * 0.08, y: p.y, solid: true, drop: 0, shake: 1 };
  if (k < 3.2) return { x: p.x, y: p.y - (k - 0.55) * (k - 0.55) * 18, solid: false, drop: 1 };
  collapse.delete(i);
  return { x: p.x, y: p.y, solid: true, drop: 0 };
}

function stepPhysics(dt, t) {
  const P = player, L = G.L, frozen = now() < G.frozenUntil, ctl = G.controls && !frozen;
  let dir = ctl ? (inp.right ? 1 : 0) - (inp.left ? 1 : 0) : 0;
  if (dir) { P.hold += dt; P.face = dir; } else P.hold = 0;
  const boost = now() < G.speedUntil ? 1.7 : 1;
  const spd = (P.hold > PHYS.runAfter ? PHYS.run : PHYS.walk) * boost;
  P.vx = dir * spd + P.knock; // no input = no movement: the player stops the instant buttons are released
  P.knock *= Math.exp(-dt * 9); if (Math.abs(P.knock) < 0.05) P.knock = 0;
  if (P.onGround && P.plat !== null && L.plats[P.plat].mx) { const p = L.plats[P.plat]; P.x += platX(p, t) - platX(p, t - dt); }
  if (inp.jumpPressed && ctl) P.buf = PHYS.buffer; else P.buf -= dt;
  P.coyote = P.onGround ? PHYS.coyote : P.coyote - dt;
  if (P.buf > 0 && P.coyote > 0) { P.vy = PHYS.jumpV; P.buf = 0; P.coyote = 0; P.onGround = false; AU.play('jump'); dust(P.x, P.y, 4); }
  const g = PHYS.gravity * (P.vy > 0 && !(inp.jump && ctl) ? 2.1 : 1); // release jump early = shorter hop
  P.vy = Math.max(-28, P.vy - g * dt);
  const S = solids(L), hw = PHYS.pw / 2;
  // X
  P.x += P.vx * dt;
  for (const b of S) {
    if (P.y >= b.y1 - 0.01 || P.y + PHYS.ph <= b.y0 + 0.01) continue;
    if (P.x + hw > b.x0 && P.x - hw < b.x1) {
      if (b.door !== undefined) doorBump();
      if (P.x < (b.x0 + b.x1) / 2) P.x = b.x0 - hw; else P.x = b.x1 + hw;
      P.knock = 0;
    }
  }
  P.x = clamp(P.x, 0.4, L.len - 0.4);
  // Y
  const prevY = P.y, wasGround = P.onGround;
  P.y += P.vy * dt; P.onGround = false; P.plat = null;
  if (P.vy <= 0) {
    for (const b of S) if (P.x + hw > b.x0 + 0.02 && P.x - hw < b.x1 - 0.02 && prevY >= b.y1 - 0.001 && P.y < b.y1) { P.y = b.y1; P.vy = 0; P.onGround = true; }
    L.plats.forEach((p, i) => {
      const s = platState(L, i, t);
      if (!s.solid) return;
      if (P.x + hw > s.x + 0.05 && P.x - hw < s.x + p.w - 0.05 && prevY >= s.y - 0.001 && P.y < s.y) { P.y = s.y; P.vy = 0; P.onGround = true; P.plat = i; if (p.fall && !collapse.has(i)) collapse.set(i, { t0: t }); }
    });
  } else {
    for (const b of S) if (P.x + hw > b.x0 && P.x - hw < b.x1 && prevY + PHYS.ph <= b.y0 + 0.001 && P.y + PHYS.ph > b.y0) { P.y = b.y0 - PHYS.ph; P.vy = 0; }
  }
  if (P.onGround && !wasGround) { AU.play('land'); dust(P.x, P.y, 6); P.landT = 0.12; }
  P.landT -= dt;
  // remember a safe respawn spot (solid ground, away from edges and hazards)
  if (P.onGround && P.plat === null && P.y === 0) {
    const seg = L.ground.find(([a, b]) => P.x > a + 0.8 && P.x < b - 0.8);
    if (seg && !L.hazards.some((h) => P.x > h.x - 1.5 && P.x < h.x + h.w + 1.5)) P.safeX = P.x;
  }
  if (P.y < -5) hurt('fall');
  P.anim = now() < P.inv - 1.0 ? 'hurt' : !P.onGround ? (P.vy > 0 ? 'jump' : 'fall') : Math.abs(P.vx) > 0.1 ? (P.hold > PHYS.runAfter ? 'run' : 'walk') : 'idle';
  if (P.anim === 'walk' || P.anim === 'run') { P.stepT -= dt; if (P.stepT <= 0) { P.stepT = P.anim === 'run' ? 0.22 : 0.32; AU.play('step'); } }
}
let doorT = 0;
function doorBump() { if (now() - doorT > 2.5) { doorT = now(); toast('SECURITY DOOR LOCKED — hack the terminal first', '#ff8a1f', 1.8); AU.play('warn'); } }

function hazards(t) {
  const P = player, L = G.L, hw = PHYS.pw / 2;
  if (now() < P.inv) return;
  const ox = (a, b) => P.x + hw > a && P.x - hw < b;
  for (const h of L.hazards) {
    if (h.t === 'fire' && ox(h.x + 0.1, h.x + h.w - 0.1) && P.y < 0.8) return hurt('fire');
    if (h.t === 'laser' && hazardOn(h, t) && ox(h.x - 0.05, h.x + h.w + 0.05) && P.y < 7) return hurt('laser');
    if (h.t === 'spark' && hazardOn(h, t) && ox(h.x + 0.1, h.x + h.w - 0.1) && P.y < 0.5) return hurt('spark');
    if (h.t === 'debris') { const d = debrisY(h, t); if (d !== null && ox(h.x, h.x + h.w) && d < P.y + PHYS.ph && d + 0.9 > P.y) return hurt('debris'); }
  }
  for (const r of L.robots) {
    if (G.robotsDead.has(r.id)) continue;
    const rx = robotX(r, t);
    if (!ox(rx - 0.55, rx + 0.55) || P.y > 1.35) continue;
    if (P.vy < 0 && P.y > 0.6) { // landed on its head
      G.robotsDead.add(r.id); P.vy = 13; AU.play('stomp'); burst(rx, 1, '#ffc83d', 14); popup(rx, 2.2, '+25', '#ffc83d');
      send({ t: 'stomp', id: r.id }); shake(4);
    } else return hurt('robot', rx);
  }
}
function debrisY(h, t) { const k = (((t + h.phase * h.period) % h.period) + h.period) % h.period / h.period; if (k < 0.3) return 11 - (k / 0.3) * 11; if (k < 0.45) return 0; return null; }
function hurt(why, fromX) {
  const P = player;
  if (now() < P.inv && why !== 'fall') return;
  P.inv = now() + 1.4; G.lives--; AU.play('hurt'); shake(6); burst(P.x, P.y + 1, '#ff3b30', 10);
  send({ t: 'hurt' });
  if (why === 'fall') { P.x = P.safeX; P.y = 0; P.vy = 0; P.knock = 0; }
  else { P.knock = (fromX !== undefined ? Math.sign(P.x - fromX) || -P.face : -P.face) * 7; P.vy = 8; }
  if (G.lives <= 0) {
    G.lives = 3; const cp = [...G.L.cps].reverse().find(cpCleared);
    P.x = cp ? cp.door + 1.5 : 2; P.y = 0; P.vy = 0; P.knock = 0; P.safeX = P.x;
    bigText('SYSTEM REBOOT', '#ff3b30'); toast('All lives lost — rebooted at your last checkpoint', '#ff8a1f', 2.2);
  }
  renderHud();
}

function interactions(t) {
  const P = player, L = G.L;
  for (const c of L.chips) if (!G.chipsTaken.has(c.id) && Math.abs(P.x - c.x) < 0.8 && Math.abs(P.y + 0.9 - c.y) < 1.4) { G.chipsTaken.add(c.id); AU.play('chip'); burst(c.x, c.y, '#2ee6ff', 8); send({ t: 'chip', id: c.id }); }
  for (const c of L.crates) if (!G.cratesTaken.has(c.id) && G.inv.length < 2 && Math.abs(P.x - c.x) < 0.9 && Math.abs(P.y + 0.9 - c.y) < 1.5) { G.cratesTaken.add(c.id); send({ t: 'crate', id: c.id }); }
  const cp = COURSE[G.cpi], near = cp && cp.level === G.lvl && Math.abs(P.x - cp.x) <= PHYS.cpRange - 0.4;
  G.nearCp = near ? cp : null;
  if (inp.act) { inp.act = false; if (near && G.controls) { send({ t: 'cp_open' }); AU.play('click'); } }
  if (!G.exiting && levelOpen(L) && P.x >= L.exit - 0.6) { G.exiting = true; send({ t: 'exit' }); }
}

// ---------- particles & effects ----------
function dust(x, y, n) { for (let i = 0; i < n; i++) G.particles.push({ x, y: y + 0.1, vx: (Math.random() - 0.5) * 3, vy: Math.random() * 1.5, life: 0.4, c: '#8a7a6a', s: 1 }); }
function burst(x, y, c, n) { for (let i = 0; i < n; i++) G.particles.push({ x, y, vx: (Math.random() - 0.5) * 9, vy: Math.random() * 7, life: 0.6, c, s: 2, g: 1 }); }
function popup(x, y, text, c) { G.popups.push({ x, y, text, c, t: 0 }); }
function shake(n) { if (settings.shake) G.shake = Math.max(G.shake || 0, n); }

// ---------- camera ----------
function updateCamera(dt) {
  const px = player.x * TILE, W = VIEW.W, maxX = Math.max(0, G.L.len * TILE - W);
  const lo = G.camX + W * 0.36, hi = G.camX + W * 0.52; // dead zone: idle player = static camera
  if (px < lo) G.camX -= (lo - px); else if (px > hi) G.camX += (px - hi);
  G.camX = clamp(G.camX, 0, maxX);
}

// ---------- rendering ----------
function sx(x) { return Math.round(x * TILE - G.camX); }
function sy(y) { return Math.round(VIEW.groundPx - y * TILE); }
function drawWorld(t, dt) {
  const W = VIEW.W, H = VIEW.H, L = G.L, T = L.theme, bg = buildBackground(L, W, H), play = buildPlayLayer(L, H, VIEW.groundPx);
  ctx.save();
  if (G.shake > 0.2) { ctx.translate(Math.round((Math.random() - 0.5) * G.shake), Math.round((Math.random() - 0.5) * G.shake)); G.shake *= Math.exp(-dt * 10); }
  for (const l of bg.layers) ctx.drawImage(l.c, -Math.round(G.camX * l.f), 0);
  for (const d of bg.dyn) drawDyn(d, t);
  ctx.drawImage(play.c, -Math.round(G.camX), 0);
  // moving + collapsing platforms
  L.plats.forEach((p, i) => { if (!p.mx && !p.fall) return; const s = platState(L, i, t); drawPlat(ctx, s.x * TILE - G.camX, sy(s.y), p.w * TILE, T, !!p.fall); });
  // hazards
  for (const h of L.hazards) drawHazard(h, t);
  // checkpoints, doors, exit
  for (const cp of L.cps) {
    const ok = cpCleared(cp), cur = COURSE[G.cpi] === cp, x = sx(cp.x) - 9;
    ctx.drawImage(SPR['term' + (ok ? 1 : 0)], x, VIEW.groundPx - 34);
    if (!ok) { ctx.fillStyle = `rgba(255,59,48,${0.18 + 0.12 * Math.sin(t * 6)})`; ctx.fillRect(x - 3, VIEW.groundPx - 37, 24, 37); }
    if (cur && !ok) { ctx.fillStyle = '#ffc83d'; const b = Math.round(Math.sin(t * 5) * 2); ctx.fillRect(x + 7, VIEW.groundPx - 50 + b, 4, 7); ctx.fillRect(x + 7, VIEW.groundPx - 41 + b, 4, 3); }
    text8(cp.name.toUpperCase(), sx(cp.x), VIEW.groundPx - 56, ok ? '#39ff88' : '#ff8a1f', true);
    // blast door
    let open = ok ? clamp((now() - (G.doorOpen.get(cp.gi) || 0)) / 0.7, 0, 1) : 0;
    const dx = sx(cp.door), dh = 64, dy = VIEW.groundPx - dh - Math.round(open * 60);
    ctx.fillStyle = '#2a2e36'; ctx.fillRect(dx - 2, VIEW.groundPx - dh - 6, 14, 6);
    ctx.save(); ctx.beginPath(); ctx.rect(dx - 2, VIEW.groundPx - dh, 14, dh); ctx.clip();
    for (let y = 0; y < dh; y += 8) { ctx.fillStyle = (y / 8) % 2 ? '#1a1a1a' : '#ffc83d'; ctx.fillRect(dx, dy + y, 10, 8); }
    ctx.fillStyle = '#3a3f4a'; ctx.fillRect(dx, dy, 10, 3); ctx.restore();
    ctx.fillStyle = ok ? '#39ff88' : (Math.sin(t * 8) > 0 ? '#ff3b30' : '#5a0a0a'); ctx.fillRect(dx + 3, VIEW.groundPx - dh - 5, 4, 3);
  }
  drawExit(L, t);
  // pickups
  for (const c of L.crates) if (!G.cratesTaken.has(c.id)) { const b = Math.round(Math.sin(t * 3 + c.id) * 2); ctx.drawImage(SPR.crate, sx(c.x) - 8, sy(c.y) - 8 + b); }
  for (const c of L.chips) if (!G.chipsTaken.has(c.id)) { const b = Math.round(Math.sin(t * 4 + c.id) * 2); ctx.drawImage(SPR.chip, sx(c.x) - 5, sy(c.y) - 5 + b); }
  // robots
  for (const r of L.robots) {
    const dead = G.robotsDead.has(r.id), rx = robotX(r, t), dirR = robotX(r, t + 0.05) > rx;
    const img = SPR['robot' + (dead ? 2 : Math.floor(t * 6) % 2)];
    ctx.save(); ctx.translate(sx(rx), VIEW.groundPx - 24); if (!dirR) ctx.scale(-1, 1); ctx.drawImage(img, -11, 0); ctx.restore();
    if (dead && Math.random() < 0.2) G.particles.push({ x: rx, y: 0.5, vx: (Math.random() - 0.5), vy: 2, life: 0.4, c: '#ff8a1f', s: 1 });
  }
  // other players on this level
  const tags = [];
  for (const [id, r] of G.remotes) {
    if (r.l !== G.lvl || !r.connected) continue;
    r.x += (r.tx - r.x) * Math.min(1, dt * 12); r.y += (r.ty - r.y) * Math.min(1, dt * 12);
    drawPlayerSprite(r.cfg, r.x, r.y, r.f, r.a, t + id, 0.8, false, null, r.frozenUntil > now());
    tags.push(r);
  }
  // name tags: stack them when players overlap so names never print on top of each other
  tags.sort((a, b) => a.x - b.x || a.y - b.y);
  const placed = [];
  for (const r of tags) {
    const px = sx(r.x); let py = sy(r.y) - 36;
    while (placed.some((p) => Math.abs(p.x - px) < r.name.length * 8 && Math.abs(p.y - py) < 9)) py -= 9;
    placed.push({ x: px, y: py });
    if (px > -60 && px < VIEW.W + 60) text8(r.name, px, py, '#ffd2f6', true);
  }
  const blink = now() < player.inv && Math.floor(now() * 14) % 2 === 0;
  if (!blink) drawPlayerSprite(G.cfg, player.x, player.y, player.face, G.finished ? 'victory' : player.anim, t, 1, now() < player.inv - 1.1, null, now() < G.frozenUntil);
  if (now() < G.shieldUntil) { ctx.strokeStyle = 'rgba(46,230,255,0.8)'; ctx.beginPath(); ctx.arc(sx(player.x), sy(player.y + 0.9), 17, 0, 7); ctx.stroke(); }
  // attack beams
  G.beams = G.beams.filter((b) => (b.life -= dt) > 0);
  for (const b of G.beams) { ctx.strokeStyle = b.c; ctx.globalAlpha = Math.min(1, b.life * 3); ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(sx(b.x1), sy(b.y1)); ctx.lineTo(sx(b.x2), sy(b.y2)); ctx.stroke(); ctx.lineWidth = 1; ctx.globalAlpha = 1; }
  // ambient + effect particles
  ambient(T, t, dt);
  G.particles = G.particles.filter((p) => (p.life -= dt) > 0);
  for (const p of G.particles) { p.x += p.vx * dt; p.y += p.vy * dt; if (p.g) p.vy -= 20 * dt; ctx.fillStyle = p.c; ctx.fillRect(sx(p.x), sy(p.y), p.s, p.s); }
  G.popups = G.popups.filter((p) => (p.t += dt) < 1.2);
  for (const p of G.popups) text8(p.text, sx(p.x), sy(p.y) - p.t * 22, p.c, true, 1 - p.t / 1.2);
  ctx.restore();
  // CRT scanlines + vignette
  ctx.fillStyle = 'rgba(0,0,0,0.12)'; for (let y = 0; y < H; y += 3) ctx.fillRect(0, y, W, 1);
}
function drawPlayerSprite(cfg, x, y, face, anim, t, alpha, flash, name, frozen) {
  const sh = charSheet(cfg), f = frameFor(anim, t), img = flash && sh.flash[f] ? sh.flash[f] : sh.frames[f] || sh.frames.idle0;
  ctx.save(); ctx.globalAlpha = alpha; ctx.translate(sx(x), sy(y) - SH + 1); if (face < 0) ctx.scale(-1, 1);
  ctx.drawImage(img, -SW / 2, 0); ctx.restore();
  if (frozen) { ctx.fillStyle = 'rgba(160,230,255,0.45)'; ctx.fillRect(sx(x) - 9, sy(y) - 30, 18, 30); }
  if (name) text8(name, sx(x), sy(y) - 36, '#ffd2f6', true);
}
function text8(s, x, y, c, center, a = 1) {
  ctx.globalAlpha = a; ctx.font = '8px "Press Start 2P", monospace'; ctx.textAlign = center ? 'center' : 'left'; ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#000'; ctx.fillText(s, Math.round(x) + 1, Math.round(y) + 1); ctx.fillStyle = c; ctx.fillText(s, Math.round(x), Math.round(y)); ctx.globalAlpha = 1;
}
function drawHazard(h, t) {
  const x = sx(h.x), w = Math.round(h.w * TILE), gy = VIEW.groundPx;
  if (x + w < -20 || x > VIEW.W + 20) return;
  if (h.t === 'fire') {
    ctx.fillStyle = 'rgba(255,90,20,0.18)'; ctx.fillRect(x - 6, gy - 26, w + 12, 26);
    for (let i = 0; i < w; i += 3) {
      const hgt = 8 + Math.abs(Math.sin(t * 9 + i * 0.7)) * 9 + Math.abs(Math.sin(t * 13 + i)) * 4;
      ctx.fillStyle = '#b81e0a'; ctx.fillRect(x + i, gy - hgt, 3, hgt); ctx.fillStyle = '#ff6a1a'; ctx.fillRect(x + i, gy - hgt * 0.7, 3, hgt * 0.7); ctx.fillStyle = '#ffd23a'; ctx.fillRect(x + i, gy - hgt * 0.35, 3, hgt * 0.35);
    }
    if (Math.random() < 0.3) G.particles.push({ x: h.x + Math.random() * h.w, y: 1, vx: (Math.random() - 0.5), vy: 3 + Math.random() * 2, life: 0.8, c: '#ffb03a', s: 1 });
  } else if (h.t === 'laser') {
    const on = hazardOn(h, t), c = h.on + h.off, k = (((t + h.phase * c) % c) + c) % c, warn = !on && k > c - 0.35, top = gy - 112;
    ctx.fillStyle = '#2a2e36'; ctx.fillRect(x - 4, top - 8, 13, 8); ctx.fillRect(x - 4, gy - 4, 13, 4);
    ctx.fillStyle = on ? '#ff3b30' : warn ? '#ffc83d' : '#5a1010'; ctx.fillRect(x - 1, top - 4, 7, 3);
    if (on) { ctx.fillStyle = 'rgba(255,59,48,0.35)'; ctx.fillRect(x - 3, top, 11, gy - top); ctx.fillStyle = '#ff3b30'; ctx.fillRect(x, top, 5, gy - top); ctx.fillStyle = '#fff'; ctx.fillRect(x + 2, top, 1, gy - top); }
    else for (let y = top; y < gy; y += 8) { ctx.fillStyle = warn ? 'rgba(255,200,61,0.6)' : 'rgba(255,59,48,0.25)'; ctx.fillRect(x + 2, y, 1, 3); }
  } else if (h.t === 'spark') {
    const on = hazardOn(h, t);
    ctx.fillStyle = '#3a3f4a'; ctx.fillRect(x, gy - 2, w, 3); ctx.fillStyle = on ? '#2ee6ff' : '#14303a'; for (let i = 2; i < w; i += 8) ctx.fillRect(x + i, gy - 2, 3, 1);
    if (on) { ctx.strokeStyle = '#bff8ff'; ctx.beginPath(); for (let i = 0; i <= w; i += 4) ctx.lineTo(x + i, gy - 3 - Math.random() * 7); ctx.stroke(); ctx.fillStyle = 'rgba(46,230,255,0.2)'; ctx.fillRect(x, gy - 12, w, 12); }
  } else if (h.t === 'debris') {
    const d = debrisY(h, t), k = (((t + h.phase * h.period) % h.period) + h.period) % h.period / h.period;
    if (k > 0.8 || k < 0.3) { const a = k > 0.8 ? (k - 0.8) / 0.2 : 1; ctx.fillStyle = `rgba(255,59,48,${0.5 * a})`; ctx.fillRect(x - 2, gy - 1, w + 4, 2); }
    if (d !== null) { const yy = sy(d) - 14; ctx.fillStyle = '#5a5048'; ctx.fillRect(x, yy, w, 14); ctx.fillStyle = '#7a6e64'; ctx.fillRect(x, yy, w, 3); ctx.fillStyle = '#2a2420'; ctx.fillRect(x + 4, yy + 6, 4, 3); if (d === 0 && Math.random() < 0.3) dust(h.x + h.w / 2, 0, 2); }
  }
}
function drawExit(L, t) {
  const x = sx(L.exit), gy = VIEW.groundPx, open = levelOpen(L), c = open ? '#2ee6ff' : '#ff3b30', last = L.index === LEVELS.length - 1;
  ctx.fillStyle = '#2a2e36'; ctx.fillRect(x - 14, gy - 52, 5, 52); ctx.fillRect(x + 9, gy - 52, 5, 52); ctx.fillRect(x - 14, gy - 56, 28, 6);
  for (let i = 0; i < 8; i++) { const yy = gy - 4 - ((t * 30 + i * 6) % 48); ctx.fillStyle = c; ctx.globalAlpha = open ? 0.7 : 0.25; ctx.fillRect(x - 8 + Math.round(Math.sin(t * 4 + i) * 3), Math.round(yy), 16, 2); }
  ctx.globalAlpha = 1;
  text8(last ? 'NEXUS' : 'EXIT', x, gy - 62, c, true);
}
function drawDyn(d, t) {
  const x = Math.round(d.x - G.camX * d.f), y = d.y;
  if (x < -60 || x > VIEW.W + 60) return;
  if (d.k === 'blink') { if (Math.sin(t * 3 + d.ph) > 0.2) { ctx.fillStyle = d.c; ctx.fillRect(x, y, 2, 2); } }
  else if (d.k === 'fire') { for (let i = 0; i < d.w; i += 2) { const h = 3 + Math.abs(Math.sin(t * 8 + i + d.ph)) * 6; ctx.fillStyle = i % 4 ? '#ff6a1a' : '#ffb03a'; ctx.fillRect(x + i, y - h, 2, h); } ctx.fillStyle = 'rgba(255,100,30,0.12)'; ctx.fillRect(x - 4, y - 14, d.w + 8, 16); }
  else if (d.k === 'smoke') { for (let i = 0; i < 4; i++) { const k = ((t * 0.25 + i / 4 + d.ph) % 1); ctx.fillStyle = `rgba(30,25,25,${0.35 * (1 - k)})`; const s = 6 + k * 16; ctx.fillRect(x - s / 2 + k * 14, y - k * 60, s, s * 0.7); } }
  else if (d.k === 'holo') { if (Math.sin(t * 17 + d.ph) > -0.6) { ctx.fillStyle = 'rgba(46,230,255,0.25)'; ctx.fillRect(x, y, 20, 12); ctx.fillStyle = '#2ee6ff'; ctx.fillRect(x, y, 20, 1); ctx.fillRect(x + 3, y + 4, 10, 1); } }
  else if (d.k === 'search') { const a = Math.sin(t * 0.8 + d.ph) * 0.5; ctx.fillStyle = 'rgba(255,240,200,0.07)'; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.sin(a) * 200 - 30, y - 200); ctx.lineTo(x + Math.sin(a) * 200 + 30, y - 200); ctx.fill(); }
  else if (d.k === 'core') { const p = 1 + Math.sin(t * 2.4) * 0.08; for (let i = 3; i > 0; i--) { ctx.fillStyle = `rgba(255,34,68,${0.12 * i})`; ctx.beginPath(); ctx.arc(x, y, (18 + i * 14) * p, 0, 7); ctx.fill(); } ctx.fillStyle = '#000'; ctx.fillRect(x - 3, y - 10, 6, 20); ctx.fillStyle = '#ff2244'; ctx.fillRect(x - 1, y - 6, 2, 12); }
  else if (d.k === 'spark') { if (Math.random() < 0.06) for (let i = 0; i < 4; i++) G.particles.push({ x: (x + G.camX) / TILE + Math.random(), y: (VIEW.groundPx - y) / TILE, vx: (Math.random() - 0.5) * 4, vy: Math.random() * 3, life: 0.3, c: '#bff8ff', s: 1, g: 1 }); }
  else if (d.k === 'billboard') { const gl = Math.sin(t * 9 + d.ph) > 0.85; ctx.fillStyle = gl ? '#fff' : d.c; ctx.globalAlpha = gl ? 0.9 : 0.55 + 0.2 * Math.sin(t * 3 + d.ph); ctx.font = '8px "Press Start 2P", monospace'; ctx.textAlign = 'left'; ctx.fillText(gl ? d.txt.split('').reverse().join('') : d.txt, x + 2 + (gl ? 2 : 0), y + 14); ctx.globalAlpha = 1; }
}
function ambient(T, t, dt) {
  const k = T.key, rate = k === 'city' || k === 'factory' || k === 'core' ? 0.5 : 0.25;
  if (Math.random() < rate) {
    const x = (G.camX + Math.random() * VIEW.W) / TILE;
    if (k === 'data' || k === 'lab') G.particles.push({ x, y: 14, vx: -0.5, vy: -4 - Math.random() * 3, life: 3, c: k === 'data' ? 'rgba(168,85,247,0.6)' : 'rgba(180,200,210,0.4)', s: 1 });
    else G.particles.push({ x, y: Math.random() * 2, vx: 0.5 + Math.random(), vy: 1 + Math.random() * 2, life: 3, c: k === 'core' ? '#ff2244' : '#ff8a3a', s: 1 });
  }
}
