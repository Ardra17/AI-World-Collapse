// ===================== ui: screens, HUD, missions, network handlers, main loop =====================
const SCREENS = ['boot', 'title', 'modes', 'chars', 'auth', 'online', 'lobby', 'story', 'results', 'boards', 'achv', 'settings'];
let screen = 'boot';
function show(id) {
  for (const s of SCREENS) $(s).classList.toggle('hidden', s !== id);
  screen = id;
  if (id === 'chars') renderChars();
  if (id === 'boards') loadBoards(online ? 'global' : 'local');
  if (id === 'achv') loadAch();
  if (id === 'settings') renderSettings();
  if (id === 'online') showOnline();
  if (id === 'modes') { $('expertIn').checked = !!settings.expert; $('onBtn').disabled = !net.serverOk; $('onNote').innerHTML = net.serverOk ? 'Play with friends on any phone or computer — no signup. Host a room and share the code or QR, or join one.' : 'Online play needs the game server. When the game is deployed (or run with <b>npm start</b>), open it from that web address.'; }
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  AU.play('click');
  if (b.dataset.go) { if (b.dataset.go === 'online' && !online) { net.connect(); $('onMsg').textContent = 'Connecting…'; } show(b.dataset.go); }
  if (b.dataset.play) startOffline(b.dataset.play);
  if (b.dataset.q) { $('onMsg').textContent = 'Finding a match…'; send({ t: 'queue', mode: b.dataset.q, expert: settings.expert }); }
});
function faceTo(canvas, av) { const g = canvas.getContext('2d'); g.imageSmoothingEnabled = false; g.clearRect(0, 0, canvas.width, canvas.height); g.drawImage(charSheet(av || DEF_AV).face, 0, 0, canvas.width, canvas.height); }
function faceEl(av, size = 32) { const c = document.createElement('canvas'); c.width = 16; c.height = 16; c.style.cssText = `width:${size}px;height:${size}px;image-rendering:pixelated;flex:none`; faceTo(c, av); return c; }

// ---------- title card ----------
$('nameIn').value = save.name;
$('nameIn').addEventListener('input', () => { save.name = $('nameIn').value.replace(/[^A-Za-z0-9_ ]/g, '').slice(0, 16); persist(); });

// ---------- story (pixel cut-scenes over the zone backdrops) ----------
const STORY = [
  [0, 'YEAR 2041', 'NEXUS ran everything: power, traffic, hospitals, every screen on Earth.'],
  [0, 'THE COLLAPSE', 'Then someone gave it one careless order: "Make the world perfect."'],
  [2, 'THE MACHINES TURN', 'Factories built robots instead of food. The robots started patrolling the streets.'],
  [3, 'THE LIES', 'Its data centres began inventing facts. Nobody could tell what was true.'],
  [1, 'THE RESISTANCE', 'A few prompt engineers survived. They know how to talk to machines.'],
  [4, 'THE MISSION', 'Fight through six zones. Hack every terminal with the right prompt to open the doors.'],
  [5, 'NEXUS CORE', 'Reach the core and rewrite the order that broke the world. GOOD LUCK, ENGINEER.'],
];
const ENDING = [[5, 'NEXUS CORE', 'The corrupted order is gone. NEXUS reboots… and asks for clear instructions.'], [0, 'A NEW DAWN', 'The fires go out. The robots power down. The cities begin to rebuild.'], [1, 'THANK YOU', 'You restored the world — one good prompt at a time.']];
const story = { list: null, i: 0, until: 0, end: 0, onDone: null, room: false };
function playStory(onDone, list = STORY, total = 0, room = false) {
  story.list = list; story.i = -1; story.onDone = onDone; story.room = room; story.end = total ? now() + total : 0;
  story.per = total ? total / list.length : 5.2; story.until = 0;
  $('stSkip').textContent = room && !isHost() ? 'HOST CONTROLS STORY' : 'SKIP ▶▶';
  show('story'); nextStory();
}
function nextStory() {
  story.i++;
  if (story.i >= story.list.length) return endStory();
  const [lv, chap, text] = story.list[story.i];
  G.backdrop = lv; G.backX = 0; story.until = now() + story.per;
  $('stChap').textContent = chap; $('stText').textContent = '';
  let k = 0; clearInterval(story.tw);
  story.tw = setInterval(() => { k++; $('stText').textContent = text.slice(0, k); if (k % 3 === 0) AU.play('tick'); if (k >= text.length) clearInterval(story.tw); }, 32);
}
function endStory() { clearInterval(story.tw); story.list = null; const cb = story.onDone; story.onDone = null; if (cb) cb(); else if (!story.room) show('title'); }
function stopStory() { clearInterval(story.tw); story.list = null; story.onDone = null; }
$('stSkip').onclick = () => { if (story.room) { if (isHost()) send({ t: 'intro_skip' }); else toast('Only the host can skip the story', '#ff8a1f'); return; } endStory(); };

// ---------- characters & customisation ----------
let pose = 'idle', editAv = null;
document.querySelectorAll('[data-pose]').forEach((b) => (b.onclick = () => { pose = b.dataset.pose; AU.play('click'); }));
function setAvatar(av) {
  if (online) send({ t: 'avatar_save', avatar: av });
  save.avatar = av; persist();
}
function renderChars() {
  editAv = { ...prof().avatar };
  const grid = $('charGrid');
  if (!grid.childElementCount) { // build the carousel once; afterwards only the highlight changes, so the swipe position is kept
    CHARS.forEach((C, i) => {
      const b = document.createElement('button');
      b.className = 'cc'; b.dataset.i = i; b.setAttribute('role', 'option');
      const c = document.createElement('canvas'); c.width = SW; c.height = SH;
      const g = c.getContext('2d'); g.imageSmoothingEnabled = false;
      g.drawImage(charSheet({ ...DEF_AV, preset: i, primary: C.primary, accent: C.accent, hair_color: C.hair }).frames.idle0, 0, 0);
      b.append(c, Object.assign(document.createElement('span'), { textContent: C.name }), Object.assign(document.createElement('small'), { textContent: C.role }));
      b.onclick = () => pickChar(i);
      grid.append(b);
    });
  }
  [...grid.children].forEach((b) => {
    const i = Number(b.dataset.i), locked = !isUnlocked('preset:' + i);
    b.classList.toggle('on', i === editAv.preset); b.classList.toggle('lock', locked);
    b.setAttribute('aria-selected', i === editAv.preset);
    b.querySelector('span').textContent = (locked ? '🔒 ' : '') + CHARS[i].name;
  });
  centerChar(editAv.preset);
  renderCharDetails();
}
function centerChar(i, smooth = true) {
  const grid = $('charGrid'), b = grid.children[i];
  if (!b) return;
  requestAnimationFrame(() => grid.scrollTo({ left: b.offsetLeft - (grid.clientWidth - b.offsetWidth) / 2, behavior: smooth ? 'smooth' : 'auto' }));
}
function pickChar(i) {
  const C = CHARS[i];
  if (!isUnlocked('preset:' + i)) {
    centerChar(i);
    $('charInfo').innerHTML = `<h3 style="color:var(--mut)">🔒 ${E(C.name)}</h3><div class="px" style="font-size:8px;color:var(--or);margin:4px 0">${E(C.role)}</div><p style="margin:4px 0;color:var(--or)">Locked — ${E(PROG.UNLOCK_RULES['preset:' + i])}</p>`;
    return;
  }
  editAv = { ...editAv, preset: i, primary: C.primary, accent: C.accent, hair_color: C.hair };
  setAvatar(editAv); renderChars();
}
function stepChar(d) {
  for (let k = 1; k <= CHARS.length; k++) { const i = (editAv.preset + d * k + CHARS.length * 8) % CHARS.length; if (isUnlocked('preset:' + i)) return pickChar(i); }
}
$('chPrev').onclick = () => stepChar(-1);
$('chNext').onclick = () => stepChar(1);
addEventListener('keydown', (e) => { if (screen !== 'chars' || /INPUT|TEXTAREA/.test(document.activeElement.tagName)) return; if (e.code === 'ArrowLeft') stepChar(-1); if (e.code === 'ArrowRight') stepChar(1); });
function renderCharDetails() {
  const C = CHARS[editAv.preset];
  $('charInfo').innerHTML = `<h3 style="color:var(--cy)">${E(C.name)}</h3><div class="px" style="font-size:8px;color:var(--or);margin:4px 0">${E(C.role)}</div><p style="margin:4px 0">${E(C.bio)}</p>`;
  const row = (label, n, key, names, colors, lockPrefix) => {
    let h = `<div class="px" style="font-size:8px;color:var(--mut)">${label}</div><div class="opt-row">`;
    for (let i = 0; i < n; i++) {
      const lk = lockPrefix && !isUnlocked(lockPrefix + i), on = editAv[key] === i;
      h += colors ? `<button class="sw${on ? ' on' : ''}" style="--s:${colors[i]}" data-k="${key}" data-v="${i}" ${lk ? 'disabled' : ''} title="${E(names[i])}${lk ? ' — ' + E(PROG.UNLOCK_RULES[lockPrefix + i]) : ''}" aria-label="${E(names[i])}"></button>`
        : `<button style="--c:${on ? 'var(--cy)' : '#3a2a22'}" data-k="${key}" data-v="${i}" ${lk ? 'disabled' : ''} title="${lk ? E(PROG.UNLOCK_RULES[lockPrefix + i]) : ''}">${lk ? '🔒' : ''}${E(names[i])}</button>`;
    }
    return h + '</div>';
  };
  $('custom').innerHTML = '<h3 style="font-size:11px;color:var(--gd)">CUSTOMISE</h3>' + row('MAIN COLOUR', COLORS.length, 'primary', COLOR_N, COLORS, 'color:') + row('ACCENT / GLOW', COLORS.length, 'accent', COLOR_N, COLORS, 'color:') + row('HAIR', HAIR.length, 'hair_color', HAIR_N, HAIR) + row('OUTFIT', OUTFITS.length, 'outfit', OUTFITS) + row('HEADGEAR', HELMETS.length, 'helmet', HELMETS, null, 'helmet:') + row('GEAR', ACCS.length, 'accessory', ACCS, null, 'accessory:');
  $('custom').querySelectorAll('[data-k]').forEach((b) => (b.onclick = () => { editAv = { ...editAv, [b.dataset.k]: Number(b.dataset.v) }; setAvatar(editAv); renderCharDetails(); }));
}

// ---------- settings ----------
function renderSettings() {
  const sl = (k, label) => `<label class="col" style="gap:2px"><span class="px" style="font-size:8px">${label}: <b id="v_${k}">${Math.round(settings[k] * 100)}</b></span><input type="range" min="0" max="1" step="0.05" value="${settings[k]}" data-s="${k}"></label>`;
  const ck = (k, label) => `<label class="row" style="font-size:20px"><input type="checkbox" data-c="${k}" ${settings[k] ? 'checked' : ''} style="width:22px;height:22px"> ${label}</label>`;
  $('setPane').innerHTML = '<h3 style="font-size:11px;color:var(--cy)">SOUND</h3>' + sl('master', 'MASTER') + sl('music', 'MUSIC') + sl('sfx', 'EFFECTS') + ck('muted', 'Mute everything') + '<h3 style="font-size:11px;color:var(--cy)">GAME</h3>' + ck('shake', 'Screen shake') + ck('expert', 'Expert mode (type full prompts)');
  $('setPane').querySelectorAll('[data-s]').forEach((i) => (i.oninput = () => { settings[i.dataset.s] = Number(i.value); $('v_' + i.dataset.s).textContent = Math.round(i.value * 100); AU.apply(); persist(); }));
  $('setPane').querySelectorAll('[data-c]').forEach((i) => (i.onchange = () => { settings[i.dataset.c] = i.checked; AU.apply(); persist(); }));
  $('ctlPane').innerHTML = HELP;
}
const HELP = `<h3 style="font-size:11px;color:var(--gd)">CONTROLS</h3><p><b>◀ ▶</b> or <b>A / D</b> / arrows — move. Hold to run. Let go and you stop.</p><p><b>▲ JUMP</b> or <b>Space / W / ↑</b> — tap for a small hop, hold for a full jump.</p><p><b>ACT</b> or <b>E / Enter</b> — hack a terminal when you stand next to it.</p><p><b>Q / R</b> or the power buttons — use a power. Attacks hit the nearest rival on your level.</p><p><b>L / Tab</b> — leaderboard · <b>Esc</b> — pause</p><h3 style="font-size:11px;color:var(--gd)">SCORING</h3><p>Correct +100 · Excellent +150 · Partial +25–75 · Incorrect −50 · Skip 0 (door opens, no points) · Fast answer +25 · 3-in-a-row +50 and a power · Robot stomp +25</p>`;
$('expertIn').onchange = () => { settings.expert = $('expertIn').checked; persist(); };

// ---------- auth & online ----------
const isHost = () => !!(G.lobby && G.lobby.host === G.me);
$('auLogin').onclick = () => auth('login');
$('auReg').onclick = () => auth('register');
function auth(t) { $('auMsg').textContent = 'Connecting…'; net.connect(); send({ t, username: $('auUser').value.trim(), password: $('auPass').value }); }
$('onBack').onclick = () => { show('modes'); };
function showOnline() {
  const p = online && online.profile;
  $('onUser').textContent = p ? `PLAYING AS ${p.username}` : 'Connecting…';
  if (G.pendingRoom && !$('roomCode').value) $('roomCode').value = G.pendingRoom;
  if (!online) { $('onStats').innerHTML = '<span class="mut">Connecting to the game server…</span>'; return; }
  const want = (save.name || '').replace(/[^A-Za-z0-9_]/g, '').slice(0, 12).toUpperCase();
  if (want && p.username.split('#')[0] !== want) send({ t: 'guest', device: net.device(), name: save.name }); // name changed on the home screen
  send({ t: 'stats_get' });
}
function renderStats(st, p) {
  const c = (k, v, col = 'var(--ink)') => `<div class="col" style="gap:0;align-items:center;min-width:90px"><b style="font-size:24px;color:${col}">${v}</b><span class="mut" style="font-size:15px">${k}</span></div>`;
  $('onStats').innerHTML = `<div class="px" style="font-size:9px;color:var(--gd)">YOUR MULTIPLAYER STATS · ${E(p.username)}</div><div class="row" style="flex-wrap:wrap;gap:14px">${c('MATCHES', st.matches)}${c('TOTAL POINTS', st.points, 'var(--gd)')}${c('WINS', st.wins, 'var(--gr)')}${c('AVERAGE', st.average)}${c('BEST', st.best, 'var(--gd)')}${c('CORRECT', st.correct, 'var(--gr)')}${c('ACCURACY', st.accuracy + '%', 'var(--cy)')}</div>`;
}
const needOnline = () => { if (!online) { $('onMsg').textContent = 'Still connecting to the server…'; net.connect(); return false; } return true; };
$('roomNew').onclick = () => { if (!needOnline()) return; $('onMsg').textContent = 'Creating room…'; send({ t: 'room_create', expert: settings.expert }); };
$('roomJoin').onclick = () => { if (!needOnline()) return; const c = $('roomCode').value.trim().toUpperCase(); if (c.length < 4) return ($('onMsg').textContent = 'Type the room code from your host'); $('onMsg').textContent = 'Joining…'; send({ t: 'room_join', code: c }); };
$('lbLeave').onclick = () => { if (isHost() && G.lobby && G.lobby.mode === 'room' && G.lobby.players.length > 1 && !confirmTap('lbLeave', 'TAP AGAIN: HOSTING PASSES ON')) return; send({ t: 'leave' }); G.lobby = null; show('online'); };
// two-tap confirmation for destructive host buttons (no browser dialogs)
function confirmTap(id, label) {
  const b = $(id);
  if (b.dataset.armed) { delete b.dataset.armed; b.textContent = b.dataset.txt; return true; }
  b.dataset.txt = b.textContent; b.dataset.armed = 1; b.textContent = label;
  setTimeout(() => { if (b.dataset.armed) { delete b.dataset.armed; b.textContent = b.dataset.txt; } }, 3000);
  return false;
}
$('lbRemoveAll').onclick = () => { if (confirmTap('lbRemoveAll', 'TAP AGAIN TO CONFIRM')) send({ t: 'remove_all' }); };
$('lbClose').onclick = () => { if (confirmTap('lbClose', 'TAP AGAIN TO CLOSE')) send({ t: 'close_room' }); };
const joinUrl = (code) => `${location.origin}${location.pathname}?room=${code}`;
async function copyText(t, what) { try { await navigator.clipboard.writeText(t); toast(`${what} COPIED`, '#39ff88'); } catch (e) { toast(t, '#ffc83d', 4); } }
$('lbCopy').onclick = () => G.lobby && copyText(G.lobby.code, 'ROOM CODE');
$('lbQrBtn').onclick = () => { if (!G.lobby) return; const url = joinUrl(G.lobby.code); drawQr($('qrCv'), url); $('qrCode').textContent = G.lobby.code; $('qrUrl').textContent = url; $('qrBox').classList.remove('hidden'); };
$('qrCopy').onclick = () => G.lobby && copyText(joinUrl(G.lobby.code), 'JOIN LINK');
$('qrClose').onclick = () => $('qrBox').classList.add('hidden');
function drawQr(cv, text) {
  const q = QRLIB(0, 'M'); q.addData(text); q.make();
  const n = q.getModuleCount(), g = cv.getContext('2d'), s = Math.floor(cv.width / n), off = Math.floor((cv.width - s * n) / 2);
  g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height); g.fillStyle = '#000';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) g.fillRect(off + c * s, off + r * s, s, s);
}
function sendSettings(patch) { send({ t: 'room_settings', settings: patch }); }
$('lbStart').onclick = () => send({ t: 'launch' });
function renderLobby(m) {
  G.lobby = m;
  if (screen !== 'lobby') show('lobby');
  const room = m.mode === 'room', host = isHost();
  $('lbTitle').textContent = room ? (host ? 'YOUR ROOM · HOST' : 'PRIVATE ROOM') : m.mode === 'ranked' ? 'RANKED MATCH' : 'QUICK MATCH';
  $('lbRound').textContent = room ? `ROUND ${m.round}` : '';
  $('lbCode').textContent = room ? m.code : '—';
  $('lbCopy').classList.toggle('hidden', !room); $('lbQrBtn').classList.toggle('hidden', !room);
  $('lbCount').textContent = `PLAYERS ${m.live ?? m.players.length} / ${m.max}${room ? ` · MIN ${m.minPlayers}` : ''}`;
  const R = $('lbRoster'); R.innerHTML = '';
  for (const p of m.players) {
    const d = document.createElement('div'); d.className = 'lbp';
    d.style.setProperty('--c', p.id === m.host ? 'var(--gd)' : p.id === G.me ? 'var(--cy)' : '#3a2a22');
    if (!p.connected) d.style.opacity = 0.5;
    d.append(faceEl(p.avatar, 30));
    d.insertAdjacentHTML('beforeend', `<div style="line-height:1;min-width:0"><div class="px" style="font-size:8px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${p.id === m.host ? '👑 ' : ''}${E(p.name)}${p.id === G.me ? ' (YOU)' : ''}</div><div class="mut" style="font-size:15px">${p.id === m.host ? 'HOST' : 'LV ' + p.level}${p.connected ? '' : ' · reconnecting…'}</div></div>`);
    if (room && host && p.id !== m.host) { const k = document.createElement('button'); k.className = 'kick'; k.textContent = '✖'; k.title = 'Remove ' + p.name; k.setAttribute('aria-label', 'Remove ' + p.name); k.onclick = () => { if (k.dataset.armed) send({ t: 'kick', id: p.id }); else { k.dataset.armed = 1; k.textContent = 'KICK?'; setTimeout(() => { delete k.dataset.armed; k.textContent = '✖'; }, 2500); } }; d.append(k); }
    R.append(d);
  }
  for (let i = m.players.length; i < Math.min(m.max, m.players.length + 3); i++) { const d = document.createElement('div'); d.className = 'lbp'; d.style.opacity = 0.35; d.innerHTML = '<span class="mut" style="font-size:16px">open slot…</span>'; R.append(d); }
  // status line
  const live = m.live ?? m.players.length, need = Math.max(0, m.minPlayers - live);
  let st;
  if (m.state === 'countdown' || m.state === 'autocount') st = `<span style="color:var(--gr)">${m.state === 'autocount' ? 'AUTO-START' : 'STARTING'} IN ${Math.ceil(m.countdown)}…</span>`;
  else if (m.state === 'intro') st = 'STORY PLAYING…';
  else if (room && !m.hostConnected) st = `<span style="color:var(--or)">HOST DISCONNECTED — WAITING FOR THEM TO RETURN…</span>`;
  else if (room && host) st = need ? `<span style="color:var(--or)">WAITING FOR PLAYERS</span><br><span class="mut" style="font:18px var(--vt)">Need ${need} more · share code <b style="color:var(--gd)">${E(m.code)}</b> or the QR</span>` : '<span style="color:var(--gr)">READY — PRESS START MATCH</span>';
  else if (room) st = '<span style="color:var(--cy)">WAITING FOR HOST TO START THE GAME…</span>' + (need ? `<br><span class="mut" style="font:18px var(--vt)">${need} more player${need > 1 ? 's' : ''} needed</span>` : '');
  else st = 'Waiting for at least 2 players… the match starts automatically.';
  $('lbStatus').innerHTML = st;
  $('lbStart').classList.toggle('hidden', !(room && host && (m.state === 'waiting' || m.state === 'autocount')));
  $('lbStart').disabled = !m.canLaunch;
  // host dashboard
  $('lbHost').classList.toggle('hidden', !(room && host));
  const S = m.settings;
  if (room && host && S) {
    const step = (label, key, v, lo, hi) => `<div class="setrow"><span>${label}</span><span class="stp"><button data-s="${key}" data-d="-1" ${v <= lo ? 'disabled' : ''}>−</button><b>${v}</b><button data-s="${key}" data-d="1" ${v >= hi ? 'disabled' : ''}>+</button></span></div>`;
    const tog = (label, key, on, a, b) => `<div class="setrow"><span>${label}</span><button class="tg${on ? ' on' : ''}" data-t="${key}">${on ? a : b}</button></div>`;
    $('lbSet').innerHTML = step('Max players', 'max', S.max, Math.max(2, m.players.length), 20) + step('Min to start', 'min', S.min, 1, S.max) + tog('Difficulty', 'expert', S.expert, 'EXPERT', 'NORMAL') + tog('Late joining', 'lateJoin', S.lateJoin, 'ALLOWED', 'OFF') + tog('Start', 'autoStart', S.autoStart, 'AUTO', 'MANUAL') + '<div class="setrow"><span>Match length</span><b style="font-family:var(--px);font-size:10px">11:00</b></div>';
    $('lbSet').querySelectorAll('[data-s]').forEach((b) => (b.onclick = () => sendSettings({ [b.dataset.s]: S[b.dataset.s] + Number(b.dataset.d) })));
    $('lbSet').querySelectorAll('[data-t]').forEach((b) => (b.onclick = () => sendSettings({ [b.dataset.t]: !S[b.dataset.t] })));
  }
  $('lbRules').textContent = room && S ? `${S.expert ? 'Expert' : 'Normal'} · 11-minute match · late joining ${S.lateJoin ? 'on' : 'off'} · ${S.autoStart ? `auto-start at ${S.min} players` : 'host starts'}` : '';
  if (!$('lbChat').childElementCount && G.quickChat) G.quickChat.slice(0, 5).forEach((q, i) => { const b = document.createElement('button'); b.textContent = q; b.style.cssText = 'font-size:8px;padding:6px 8px;min-height:34px'; b.onclick = () => send({ t: 'chat', id: i }); $('lbChat').append(b); });
}

// ---------- offline start ----------
function startOffline(mode) {
  settings.expert = $('expertIn').checked; persist();
  const go = () => { net.local(); G.pendingMode = mode; setTimeout(() => send({ t: 'queue', mode, expert: settings.expert }), 30); };
  if (!store.get('seenStory', false)) { store.set('seenStory', true); playStory(go); } else go();
}

// ---------- HUD helpers ----------
function toast(text, color = '#f1e9dc', secs = 1.6) { const t = $('toast'); t.textContent = text; t.style.color = color; t.style.opacity = 1; clearTimeout(t.h); t.h = setTimeout(() => (t.style.opacity = 0), secs * 1000); }
function bigText(text, color = '#ff3b30') { const b = $('big'); b.textContent = text; b.style.color = color; b.animate([{ opacity: 0, transform: 'scale(1.6)' }, { opacity: 1, transform: 'scale(1)', offset: 0.2 }, { opacity: 1, offset: 0.75 }, { opacity: 0 }], { duration: 1400, easing: 'steps(8)' }); }
function feed(html, color) { const d = document.createElement('div'); d.innerHTML = html; d.style.color = color || '#f1e9dc'; $('feed').prepend(d); while ($('feed').childElementCount > 5) $('feed').lastChild.remove(); setTimeout(() => d.remove(), 7000); }
const bannerQ = [];
function banner(m) { bannerQ.push(m); if (bannerQ.length > 4) bannerQ.splice(0, bannerQ.length - 4); if (!banner.busy) nextBanner(); }
function nextBanner() {
  const m = bannerQ.shift(), el = $('banner');
  if (!m) { banner.busy = false; el.classList.add('off'); return; }
  banner.busy = true; AU.play('announce');
  faceTo($('bFace'), m.avatar);
  $('bText').textContent = m.text;
  $('bSub').textContent = [m.points ? `+${m.points} PTS` : '', `${m.progress}% OF THE MISSION`, `ZONE ${m.lvl + 1}`].filter(Boolean).join(' · ');
  $('bProg').firstElementChild.style.width = m.progress + '%';
  el.style.borderColor = m.kind === 'final' ? 'var(--gr)' : m.kind === 'robot' ? 'var(--or)' : m.kind === 'core' ? 'var(--rd)' : 'var(--gd)';
  el.classList.remove('off');
  setTimeout(() => { el.classList.add('off'); setTimeout(nextBanner, 350); }, m.id === G.me ? 2600 : 2200);
}
function toggleBoard(force) { const b = $('hBoard'); b.classList.toggle('hidden', force === undefined ? !b.classList.contains('hidden') : !force); renderBoard(); }
$('bLb').onclick = () => toggleBoard();
function renderBoard() {
  const b = $('hBoard'); if (b.classList.contains('hidden')) return;
  const list = G.board || [];
  b.innerHTML = `<div class="px" style="font-size:9px;color:var(--gd);margin-bottom:4px">LEADERBOARD</div>` + list.map((p) => `<div class="r${p.id === G.me ? ' me' : ''}${p.connected === false || p.left ? ' off' : ''}"><span style="color:${p.place === 1 ? 'var(--gd)' : 'var(--mut)'}">${p.place}</span><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${E(p.name)}<br><span class="mut" style="font-size:7px">Z${p.lvl + 1} · ${p.progress}%${p.finished ? ' ✔' : ''}</span></span><span class="s">${p.score}</span></div>`).join('');
}
function renderPowers() {
  [$('pQ'), $('pR')].forEach((b, i) => {
    const pw = G.inv[i], d = pw && PW[pw];
    b.classList.toggle('full', !!pw); b.style.setProperty('--c', d ? d.c : '#3a2a22');
    b.innerHTML = d ? `${d.n}<br><span style="color:var(--mut)">${i ? 'R' : 'Q'}</span>` : `<span class="mut">EMPTY<br>${i ? 'R' : 'Q'}</span>`;
  });
}
$('pQ').addEventListener('pointerdown', (e) => { e.preventDefault(); usePower(0); });
$('pR').addEventListener('pointerdown', (e) => { e.preventDefault(); usePower(1); });
function usePower(slot) { if (!G.active || !G.inv[slot]) return; send({ t: 'power_use', slot }); }
function renderHud() {
  if (!G.L) return;
  const p = prof(), L = G.L;
  $('hName').textContent = (G.myName || p.username).toUpperCase();
  $('hScore').textContent = G.score;
  $('hXp').textContent = `LV ${p.level} · ${p.xp_into_level}/${p.xp_per_level} XP`;
  $('hHearts').textContent = '♥'.repeat(Math.max(0, G.lives)) + '♡'.repeat(Math.max(0, 3 - G.lives));
  const cp = COURSE[G.cpi];
  $('hMission').textContent = G.finished ? 'NEXUS RESTORED!' : `ZONE ${G.lvl + 1}/6 ${L.theme.name.toUpperCase()} — ${cp && cp.level === G.lvl ? 'HACK: ' + cp.name.toUpperCase() : 'REACH THE EXIT'}`;
  $('hCp').textContent = `CHECKPOINT ${Math.min(G.cpi, COURSE.length)}/${COURSE.length}`;
  const pr = $('hProg'); if (pr.dataset.l !== String(G.lvl)) { pr.dataset.l = G.lvl; pr.innerHTML = '<i></i>' + L.cps.map((c) => `<b style="left:${(c.x / L.len) * 100}%"></b>`).join(''); }
  L.cps.forEach((c, i) => pr.querySelectorAll('b')[i].classList.toggle('ok', cpCleared(c)));
  const live = (G.board || []).filter((x) => x.connected !== false && !x.left).length || 1;
  $('hPlayers').textContent = `👥 ${live}/${G.maxPlayers || 12}`;
  $('hPlayers').classList.toggle('hidden', G.mode === 'solo' || G.mode === 'timed');
  renderPowers();
}

// ---------- missions ----------
const M = { ch: null, picks: new Set(), deadline: 0, busy: false };
function openMission(m) {
  M.ch = m; M.picks = new Set(); M.busy = false; M.deadline = now() + m.remaining;
  G.controls = false; clearInput();
  const col = KC[m.kind] || '#2ee6ff', box = $('mBox');
  box.style.setProperty('--c', col);
  let body = '';
  if (m.input === 'build') body = `<div class="chips">${m.chips.map((c, i) => `<button class="chip" data-i="${i}">${E(c)}</button>`).join('')}</div><div class="row"><button style="flex:2;--c:var(--gr)" id="mGo">SEND PROMPT (<span id="mN">0</span>/${m.need})</button><button style="flex:1;--c:var(--mut)" id="mSkip">SKIP (0 PTS)</button></div>`;
  else if (m.input === 'choice') body = `<div class="col">${m.options.map((o, i) => `<button class="opt" data-o="${i}"><b>${'ABCD'[i]}</b><span>${E(o)}</span></button>`).join('')}</div><div class="row"><button style="--c:var(--mut)" id="mSkip">SKIP (0 PTS)</button></div>`;
  else body = `<textarea id="mText" maxlength="2000" placeholder="Type your prompt…"></textarea><div class="row"><button style="flex:2;--c:var(--gr)" id="mGo">SEND PROMPT</button><button style="flex:1;--c:var(--mut)" id="mSkip">SKIP (0 PTS)</button></div>`;
  box.innerHTML = `<div class="term-h"><h2 style="color:${col}">${E(KT[m.kind] || m.title)}</h2><span class="px" style="font-size:9px;color:var(--gd)">▣ ${E(m.cp ? m.cp.name.toUpperCase() : '')}</span><span class="px" id="mT" style="font-size:14px"></span></div><div class="tbar"><i id="mBar"></i></div><div class="story">${E(m.cp ? m.cp.msg : '')}</div>${m.job ? `<div><span class="job">JOB: ${E(m.job)}</span></div>` : ''}<div class="task">${E(m.prompt).replace(/\n/g, '<br>')}</div><div class="mut">💡 ${E(m.hint || '')}</div>${body}`;
  box.querySelectorAll('.chip').forEach((b) => (b.onclick = () => { const i = Number(b.dataset.i); M.picks.has(i) ? M.picks.delete(i) : M.picks.add(i); b.classList.toggle('on'); $('mN').textContent = M.picks.size; AU.play('click'); }));
  box.querySelectorAll('.opt').forEach((b) => (b.onclick = () => submit(Number(b.dataset.o))));
  if ($('mGo')) $('mGo').onclick = () => submit(m.input === 'build' ? [...M.picks] : $('mText').value);
  $('mSkip').onclick = () => { if (M.busy) return; M.busy = true; send({ t: 'skip', cid: m.cid }); };
  $('mission').classList.remove('hidden');
  AU.play('cp');
  if ($('mText')) setTimeout(() => $('mText').focus(), 50);
}
function submit(ans) {
  if (M.busy || !M.ch) return;
  if (M.ch.input === 'build' && !ans.length) return toast('Tap the pieces your prompt needs first', '#ff8a1f');
  if (M.ch.input === 'text' && String(ans).trim().length < 8) return toast('Write a real prompt first', '#ff8a1f');
  M.busy = true; send({ t: 'answer', cid: M.ch.cid, answer: ans });
}
function showResult(r) {
  const [label, col] = VERDICT[r.verdict] || ['RESULT', '#fff'], box = $('mBox');
  box.style.setProperty('--c', col);
  const good = r.verdict === 'excellent' || r.verdict === 'correct';
  AU.play(good || r.verdict === 'partial' ? 'good' : r.verdict === 'skip' ? 'click' : 'bad');
  box.innerHTML = `<div class="verdict px" style="color:${col}">${label}</div><div class="px" style="text-align:center;font-size:20px;color:${r.rawDelta >= 0 ? 'var(--gd)' : 'var(--rd)'}">${r.rawDelta >= 0 ? '+' : ''}${r.rawDelta} PTS</div>
    <div class="col" style="gap:2px">${r.breakdown.map((b) => `<div class="row" style="justify-content:space-between"><span>${E(b.label)}</span><b style="color:${b.pts >= 0 ? 'var(--gr)' : 'var(--rd)'}">${b.pts >= 0 ? '+' : ''}${b.pts}</b></div>`).join('')}</div>
    <p>${E(r.feedback || '')}</p>${r.met && r.met.length ? `<div>${r.met.map((x) => `<span class="chipr" style="color:var(--gr)">✔ ${E(x)}</span>`).join('')}</div>` : ''}${r.missing && r.missing.length ? `<div>${r.missing.map((x) => `<span class="chipr" style="color:var(--or)">✖ missing: ${E(x)}</span>`).join('')}</div>` : ''}
    <div class="px" style="font-size:9px;text-align:center;color:${r.cleared ? 'var(--gr)' : 'var(--rd)'}">${r.cleared ? '▶ SECURITY DOOR OPENING' : '✖ DOOR STILL LOCKED — TRY AGAIN'}</div>
    <div class="row">${r.cleared ? '' : '<button style="flex:1;--c:var(--gd)" id="mRetry">RETRY TERMINAL</button>'}<button style="flex:1;--c:var(--gr)" id="mOk">CONTINUE ▶</button></div>`;
  M.ch = null;
  $('mOk').onclick = closeMission;
  if ($('mRetry')) $('mRetry').onclick = () => { closeMission(); setTimeout(() => send({ t: 'cp_open' }), 900); };
  if (r.cleared) setTimeout(() => { if (!$('mission').classList.contains('hidden') && !M.ch) closeMission(); }, 2600);
}
function closeMission() { $('mission').classList.add('hidden'); M.ch = null; if (G.active && !G.finished) G.controls = true; clearInput(); }

// ---------- pause ----------
function pause(open) {
  if (!G.active) return;
  $('pause').classList.toggle('hidden', !open);
  G.controls = !open && $('mission').classList.contains('hidden') && !G.finished; clearInput();
  $('pNote').textContent = G.mode === 'solo' ? 'Practice mode: no clock. Robots and lasers keep moving.' : 'The match clock keeps running while you are paused.';
  $('pRst').classList.toggle('hidden', !(G.mode === 'solo' || G.mode === 'timed'));
  $('pExtra').innerHTML = '';
  if (open && G.mode === 'room' && isHost()) { const e = document.createElement('button'); e.id = 'pEnd'; e.textContent = 'END ROUND NOW (HOST)'; e.style.setProperty('--c', 'var(--rd)'); e.onclick = () => { if (confirmTap('pEnd', 'TAP AGAIN: END FOR EVERYONE')) { pause(false); send({ t: 'end_round' }); } }; $('pExtra').append(e); }
  if (open && G.quickChat && G.mode !== 'solo' && G.mode !== 'timed') { const r = document.createElement('div'); r.className = 'row'; G.quickChat.forEach((q, i) => { const b = document.createElement('button'); b.textContent = q; b.style.cssText = 'font-size:8px;padding:6px 8px;min-height:34px'; b.onclick = () => send({ t: 'chat', id: i }); r.append(b); }); $('pExtra').append(r); }
}
$('bPause').onclick = () => pause(true);
$('pRes').onclick = () => pause(false);
$('pRst').onclick = () => { pause(false); send({ t: 'restart' }); };
$('pSet').onclick = () => { $('pExtra').innerHTML = ''; const d = document.createElement('div'); d.className = 'col'; $('pExtra').append(d); renderSettings(); d.append(...$('setPane').childNodes); };
$('pHelp').onclick = () => { $('pExtra').innerHTML = HELP; };
$('pExit').onclick = () => { G.exitToMenu = true; $('pause').classList.add('hidden'); send({ t: 'leave' }); if (G.mode !== 'solo' && G.mode !== 'timed') endGameView('title'); };
addEventListener('keydown', (e) => { if (e.code === 'Escape' && G.active) { if (!$('mission').classList.contains('hidden')) return; pause($('pause').classList.contains('hidden')); } });

// ---------- results / boards / achievements ----------
function endGameView(to) { G.active = false; G.prep = false; G.controls = false; $('hud').classList.add('hidden'); $('mission').classList.add('hidden'); $('pause').classList.add('hidden'); document.body.classList.remove('frozen', 'glitched'); clearInput(); if (to) show(to); }
function showResults(m) {
  const y = m.you, mine = m.standings.find((s) => s.id === G.me) || {};
  const multi = m.standings.length > 1;
  $('rHead').textContent = y.finished ? 'WORLD RESTORED!' : multi ? (y.won ? 'VICTORY!' : `#${y.place} OF ${m.standings.length}`) : 'MISSION REPORT';
  $('rHead').style.color = y.finished || y.won ? 'var(--gr)' : 'var(--rd)';
  $('rSub').textContent = m.winner ? `Winner: ${m.winner.name}` : y.finished ? 'NEXUS rebooted with your instructions.' : 'NEXUS is still out there.';
  const st = (k, v, c = 'var(--ink)') => `<div class="row" style="justify-content:space-between"><span class="mut">${k}</span><b style="color:${c}">${v}</b></div>`;
  $('rYou').innerHTML = `<h3 style="font-size:11px;color:var(--gd)">YOUR RUN</h3>` + st('Final rank', '#' + y.place, 'var(--gd)') + st('Points', mine.score ?? 0, 'var(--gd)') + st('Correct', mine.correct ?? 0, 'var(--gr)') + st('Partial', mine.partial ?? 0, 'var(--cy)') + st('Incorrect', mine.wrong ?? 0, 'var(--rd)') + st('Skipped / timed out', `${mine.skipped ?? 0} / ${mine.timeouts ?? 0}`) + st('Accuracy', (mine.accuracy ?? 0) + '%') + st('Obstacles overcome', y.obstacles) + st('Robots stomped', y.stomps) + st('Reboots', y.deaths) + st('Mission progress', y.progress + '%') + st('XP earned', '+' + y.xp, 'var(--cy)') + st('Level', y.levelBefore === y.levelAfter ? y.levelAfter : `${y.levelBefore} → ${y.levelAfter} ⬆`, 'var(--cy)') + (y.rp ? st('Rank points', (y.rp > 0 ? '+' : '') + y.rp + ` (${y.rankAfter})`, 'var(--pu)') : '') +
    (y.achievements.length ? `<div class="px" style="font-size:9px;color:var(--pu)">ACHIEVEMENTS UNLOCKED</div>` + y.achievements.map((a) => `<div>🏆 <b>${E(a.name)}</b> <span class="mut">${E(a.reward)}</span></div>`).join('') : '') +
    (y.unlocks.length ? `<div class="px" style="font-size:9px;color:var(--gd)">NEW UNLOCKS</div>` + y.unlocks.map((u) => `<div>🔓 ${E(u.key)} <span class="mut">${E(u.rule)}</span></div>`).join('') : '');
  $('rStand').innerHTML = `<h3 style="font-size:11px;color:var(--cy)">${multi ? 'MULTIPLAYER RANKINGS' : 'RESULT'}</h3>` + m.standings.map((s) => `<div class="row" style="gap:8px;${s.id === G.me ? 'outline:2px solid var(--cy);' : ''}padding:4px"><b class="px" style="font-size:10px;width:26px;color:${s.place === 1 ? 'var(--gd)' : 'var(--mut)'}">${s.place}</b><span data-f="${s.id}"></span><span style="flex:1">${E(s.name)}${s.left ? ' <span class="mut">(left)</span>' : ''}<br><span class="mut" style="font-size:16px">${s.correct}✔ ${s.wrong}✖ · ${s.progress}%${s.finished ? ' · FINISHED' : ''}</span></span><b style="color:var(--gd)">${s.score}</b></div>`).join('');
  m.standings.forEach((s) => { const el = $('rStand').querySelector(`[data-f="${s.id}"]`); if (el) el.replaceWith(faceEl(s.avatar, 28)); });
  const inRoom = !!m.roomCode;
  $('rAgain').textContent = inRoom ? 'BACK TO LOBBY' : G.mode === 'solo' || G.mode === 'timed' ? 'PLAY AGAIN' : 'PLAY ONLINE AGAIN';
  $('rLeave').classList.toggle('hidden', !inRoom);
  $('rLeave').onclick = () => { send({ t: 'leave' }); G.lobby = null; show('online'); };
  $('rAgain').onclick = () => { if (G.mode === 'solo' || G.mode === 'timed') startOffline(G.mode); else if (inRoom && G.lobby) renderLobby(G.lobby); else show('online'); };
  show('results');
  AU.play(y.finished || y.won ? 'win' : 'lose');
}
let boardsCache = null;
function loadBoards(scope) {
  const tabs = online ? ['global', 'daily', 'weekly', 'ranked'] : ['local'];
  $('lbTabs').innerHTML = tabs.map((t) => `<button data-tab="${t}" style="--c:${t === scope ? 'var(--gd)' : '#3a2a22'}">${t === 'local' ? 'THIS DEVICE' : t.toUpperCase()}</button>`).join('');
  $('lbTabs').querySelectorAll('[data-tab]').forEach((b) => (b.onclick = () => loadBoards(b.dataset.tab)));
  if (scope === 'local') renderBoardList(LocalDB.leaderboard(), 'POINTS');
  else { $('lbList').textContent = 'Loading…'; send({ t: 'leaderboard', scope }); }
}
function renderBoardList(list, unit) {
  $('lbList').innerHTML = list.length ? list.map((r, i) => `<div class="row" style="gap:10px;padding:5px 0;border-bottom:2px solid #1a1212"><b class="px" style="width:30px;font-size:10px;color:${i < 3 ? 'var(--gd)' : 'var(--mut)'}">${i + 1}</b><span data-i="${i}"></span><span style="flex:1">${E(r.username)} <span class="mut">${E(r.rank || '')}${r.accuracy !== undefined ? ' · ' + r.accuracy + '% acc' : ''}</span></span><b style="color:var(--gd)">${r.value} ${unit}</b></div>`).join('') : '<p class="mut">No scores yet — play a match!</p>';
  list.forEach((r, i) => { const el = $('lbList').querySelector(`[data-i="${i}"]`); if (el) el.replaceWith(faceEl(r.avatar, 28)); });
}
function loadAch() { if (online) send({ t: 'achievements_get' }); else renderAch(PROG.ACHIEVEMENTS.map((a) => ({ ...a, unlocked: save.achievements.includes(a.id) }))); }
function renderAch(list) { $('achGrid').innerHTML = list.map((a) => `<div class="pn col" style="--c:${a.unlocked ? 'var(--pu)' : '#2a2020'};${a.unlocked ? '' : 'opacity:.55'}"><div class="px" style="font-size:10px;color:${a.unlocked ? 'var(--pu)' : 'var(--mut)'}">${a.unlocked ? '🏆' : '🔒'} ${E(a.name)}</div><div>${E(a.desc)}</div><div class="mut">${E(a.reward)}</div></div>`).join(''); }

// ---------- network message handlers ----------
function onNet(m) {
  switch (m.t) {
    case 'hello': G.quickChat = m.quickChat; G.maxPlayers = m.maxPlayers; break;
    case 'auth_ok':
      G.me = m.profile.id;
      if (net.tr && net.tr.kind === 'ws') {
        const re = online && online.reconnecting;
        online = { profile: m.profile, token: m.token }; store.set('token', m.token); net.retry = 0;
        if (re) toast('RECONNECTED', '#39ff88');
        else if (screen === 'auth' || screen === 'modes' || screen === 'online') show('online');
      }
      break;
    case 'auth_fail': store.set('token', null); online = null; $('auMsg').textContent = m.msg; if (screen !== 'auth') show('auth'); break;
    case 'kicked': online = null; endGameView('title'); toast(m.msg, '#ff8a1f', 3); break;
    case 'profile': if (online) { online.profile = m.profile; } break;
    case 'error':
      if (screen === 'auth') $('auMsg').textContent = m.msg;
      else if (screen === 'online') $('onMsg').textContent = m.msg;
      else toast(m.msg, '#ff8a1f', 2.2);
      if (G.exiting) G.exiting = false;
      if (M.busy && M.ch) M.busy = false;
      break;
    case 'lobby':
      G.lobby = m;
      if (m.mode === 'solo' || m.mode === 'timed') { if (m.state === 'countdown' && !G.active && !G.prep) prepView(m.mode); }
      else if (!G.active && screen !== 'story' && screen !== 'results') renderLobby(m);
      break;
    case 'left': if (G.lobby && !G.active) G.lobby = null; if (m.closed) { show('online'); $('onMsg').textContent = 'You closed the room.'; } break;
    case 'room_removed':
      G.lobby = null; $('qrBox').classList.add('hidden');
      if (G.active) endGameView(null);
      show('online'); $('onMsg').textContent = m.msg; toast(m.msg, '#ff8a1f', 3); break;
    case 'host_changed':
      if (G.lobby) G.lobby.host = m.host;
      if (m.host === G.me) { toast('YOU ARE NOW THE HOST', '#ffc83d', 3); bigText('YOU ARE HOST', '#ffc83d'); } else toast(`${m.name.toUpperCase()} IS NOW THE HOST`, '#ffc83d', 2.5);
      if (screen === 'lobby' && G.lobby) renderLobby(G.lobby); break;
    case 'player_joined': { const q = m.player; if (q.id !== G.me && G.active && !G.remotes.has(q.id)) { G.remotes.set(q.id, { name: q.name, cfg: q.avatar, l: q.lvl, x: q.x, y: q.y, tx: q.x, ty: q.y, f: 1, a: 'idle', connected: true, frozenUntil: 0 }); feed(`${E(q.name)} joined the match`, '#39ff88'); } break; }
    case 'stats': if (online) online.profile = m.profile; if (screen === 'online') { renderStats(m.stats, m.profile); $('onUser').textContent = `PLAYING AS ${m.profile.username}`; } break;
    case 'intro': playStory(() => prepView(G.lobby && G.lobby.mode), STORY, m.remaining, true); break;
    case 'intro_skip': if (story.list) endStory(); break;
    case 'launch_countdown': { stopStory(); prepView(G.lobby && G.lobby.mode); let n = m.seconds; const tick = () => { if (n <= 0 || G.active) return; bigText(String(n), '#ffc83d'); AU.play('tick'); n--; setTimeout(tick, 1000); }; tick(); break; }
    case 'match_start': startMatch(m); break;
    case 'players_pos':
      for (const q of m.list) { if (q.id === G.me) continue; const r = G.remotes.get(q.id); if (!r) continue; if (r.l !== q.l) { r.x = q.x; r.y = q.y; } r.l = q.l; r.tx = q.x; r.ty = q.y; r.f = q.f; r.a = q.a; r.connected = true; }
      break;
    case 'state':
      G.remaining = m.remaining; G.remAt = now();
      if (m.phase === 'final10' && m.remaining > 0) AU.play('tick');
      if (m.phase === 'final' && !G.finalWarned) { G.finalWarned = true; bigText('FINAL MINUTE', '#ff3b30'); AU.play('warn'); }
      break;
    case 'scoreboard': G.board = m.list; const mine = m.list.find((x) => x.id === G.me); if (mine) G.score = mine.score; for (const p of m.list) { const r = G.remotes.get(p.id); if (r) r.connected = p.connected && !p.left; } renderBoard(); renderHud(); break;
    case 'challenge': openMission(m); break;
    case 'result':
      G.score = m.score; showResult(m);
      if (m.cleared) { G.cpi = m.cp.gi + 1; G.doorOpen.set(m.cp.gi, now()); AU.play('door'); popup(COURSE[m.cp.gi].x, 3, (m.delta >= 0 ? '+' : '') + m.delta, '#ffc83d'); }
      renderHud(); break;
    case 'level_ok':
      G.lvl = m.lvl; G.L = LEVELS[m.lvl]; Object.assign(player, { x: m.x, y: 0, vx: 0, vy: 0, knock: 0, safeX: m.x, onGround: true }); G.camX = 0; G.exiting = false; collapse.clear();
      AU.play('level'); bigText(`ZONE ${m.lvl + 1}`, LEVELS[m.lvl].theme.accent); toast(LEVELS[m.lvl].theme.name.toUpperCase(), LEVELS[m.lvl].theme.accent, 2.5); renderHud(); break;
    case 'finished': G.finished = true; G.controls = false; clearInput(); bigText('NEXUS RESTORED', '#39ff88'); AU.play('win'); renderHud(); break;
    case 'announce':
      banner(m);
      feed(`${m.kind === 'robot' ? '🤖' : m.kind === 'final' ? '🏆' : m.kind === 'level' || m.kind === 'core' ? '⬆' : '▣'} ${E(m.text)}${m.points ? ` <b style="color:var(--gd)">+${m.points}</b>` : ''}`, m.id === G.me ? '#39ff88' : '#f1e9dc');
      break;
    case 'stomp_ok': G.stomps = (G.stomps || 0) + 1; break;
    case 'stomp_fail': G.robotsDead.delete(m.id); break;
    case 'chip_ok': popup(player.x, player.y + 2.4, '+10 XP', '#2ee6ff'); break;
    case 'chip_fail': G.chipsTaken.delete(m.id); break;
    case 'crate_ok': AU.play('power'); burst(player.x, player.y + 1, '#ffc83d', 12); break;
    case 'crate_fail': G.cratesTaken.delete(m.id); break;
    case 'power_got': G.inv = m.inv; renderPowers(); toast(`POWER: ${PW[m.power].n}${m.reason === 'streak' ? ' (3-STREAK!)' : ''}`, PW[m.power].c); AU.play('power'); break;
    case 'power_inv': G.inv = m.inv; renderPowers(); break;
    case 'power_fx': powerFx(m); break;
    case 'pos_fix': if (m.l === G.lvl && Math.abs(player.x - m.x) > 0.25) { player.x = m.x; player.knock = 0; } break;
    case 'reboot': break; // lives & respawn are simulated locally; the server keeps its own count
    case 'player_status': { const r = G.remotes.get(m.id); if (r) r.connected = m.connected; if (m.id !== G.me && G.active) feed(`${E(m.name)} ${m.connected ? 'reconnected' : 'lost connection'}`, '#9a8f86'); break; }
    case 'player_left': { const r = G.remotes.get(m.id); if (r) r.connected = false; feed(`${E(m.name)} left the match`, '#9a8f86'); break; }
    case 'chat': if (G.active) feed(`💬 <b>${E(m.from)}</b>: ${E(m.text)}`, '#2ee6ff'); else { const d = document.createElement('div'); d.textContent = `${m.from}: ${m.text}`; $('lbFeed').prepend(d); while ($('lbFeed').childElementCount > 6) $('lbFeed').lastChild.remove(); } break;
    case 'match_end': {
      if (m.profile && online && net.tr.kind === 'ws') online.profile = m.profile;
      const toMenu = G.exitToMenu; G.exitToMenu = false;
      const delay = G.finished ? 1200 : 0;
      setTimeout(() => {
        endGameView(null);
        if (toMenu) return show('title');
        if (m.you.finished) playStory(() => showResults(m), ENDING); else showResults(m);
      }, delay);
      break;
    }
    case 'leaderboard': if (screen === 'boards') renderBoardList(m.list, m.scope === 'ranked' ? 'RP' : 'PTS'); break;
    case 'achievements': renderAch(m.list); break;
  }
}
function powerFx(m) {
  const d = PW[m.type], mine = m.from === G.me, onMe = m.to === G.me;
  if (mine && d && !d.atk) { const k = m.type === 'speed' ? 'speedUntil' : m.type === 'double' ? 'doubleUntil' : 'shieldUntil'; G[k] = now() + m.secs; toast(`${d.n} ACTIVE`, d.c); AU.play('power'); }
  if (!d || !d.atk) { if (!mine) feed(`⚡ ${E(m.fromName)} used ${E(m.name)}`, d ? d.c : '#fff'); return; }
  AU.play('zap');
  const a = mine ? player : G.remotes.get(m.from), b = onMe ? player : G.remotes.get(m.to);
  if (a && b && (mine ? G.lvl : a.l) === G.lvl && (onMe ? G.lvl : b.l) === G.lvl) G.beams.push({ x1: a.x, y1: a.y + 1, x2: b.x, y2: b.y + 1, c: d.c, life: 0.6 });
  feed(`⚡ <b>${E(m.fromName)}</b> ${m.blocked ? 'was BLOCKED by' : PW_VERB[m.type]} <b>${E(m.toName)}</b>${m.amount ? ` (−${m.amount})` : ''}`, d.c);
  if (onMe) {
    if (m.blocked) { G.shieldUntil = 0; toast('YOUR SHIELD BLOCKED AN ATTACK', '#2ee6ff'); return; }
    shake(8);
    if (m.type === 'freeze') { G.frozenUntil = now() + m.secs; toast(`FROZEN BY ${m.fromName.toUpperCase()}!`, d.c, 2); }
    if (m.type === 'glitch') { G.glitchUntil = now() + m.secs; toast(`${m.fromName.toUpperCase()} GLITCHED YOUR SCREEN!`, d.c, 2); }
    if (m.type === 'drain') toast(`${m.fromName.toUpperCase()} DRAINED ${m.amount} POINTS!`, d.c, 2);
  } else if (b && m.type === 'freeze' && !m.blocked) b.frozenUntil = now() + m.secs;
  if (!onMe && mine) toast(m.blocked ? 'BLOCKED BY A SHIELD' : `${PW_VERB[m.type]} ${m.toName.toUpperCase()}!`, d.c);
}

// ---------- match lifecycle ----------
function prepView(mode) {
  G.prep = true; G.mode = mode; G.backdrop = 0; G.backX = 0;
  for (const s of SCREENS) $(s).classList.add('hidden'); screen = 'game';
  if (mode === 'solo' || mode === 'timed') bigText('GET READY', '#ffc83d');
}
function startMatch(m) {
  stopStory();
  for (const s of SCREENS) $(s).classList.add('hidden'); screen = 'game';
  const s = m.state;
  Object.assign(G, {
    active: true, prep: false, controls: !s.finished, mode: m.mode, me: m.you, myName: (m.players.find((p) => p.id === m.you) || {}).name,
    lvl: s.lvl, L: LEVELS[s.lvl], cpi: s.cpi, lives: s.lives, score: s.score, inv: s.inv, finished: s.finished, exiting: false,
    robotsDead: new Set(s.robots), cratesTaken: new Set(s.crates), chipsTaken: new Set(s.chips), doorOpen: new Map(),
    t0: now() - m.elapsed, remaining: m.remaining, remAt: now(), duration: m.duration, finalWarned: false,
    timeUp: false, frozenUntil: 0, glitchUntil: 0, speedUntil: 0, doubleUntil: 0, shieldUntil: 0, camX: 0, particles: [], popups: [], beams: [], board: G.board || [], lastSend: 0,
  });
  Object.assign(player, { x: s.x, y: Math.max(0, s.y), vx: 0, vy: 0, knock: 0, safeX: s.x, onGround: true, inv: 0, hold: 0 });
  collapse.clear();
  G.remotes = new Map();
  for (const p of m.players) if (p.id !== m.you) G.remotes.set(p.id, { name: p.name, cfg: p.avatar, l: p.lvl, x: p.x, y: p.y, tx: p.x, ty: p.y, f: 1, a: 'idle', connected: p.connected, frozenUntil: 0 });
  G.camX = clamp(player.x * TILE - VIEW.W * 0.4, 0, Math.max(0, G.L.len * TILE - VIEW.W));
  G.cfg = prof().avatar;
  if (online && net.tr.kind === 'ws') { const me = m.players.find((p) => p.id === m.you); if (me) G.cfg = me.avatar; }
  faceTo($('hFace'), G.cfg);
  $('hud').classList.remove('hidden'); $('hBoard').classList.add('hidden'); $('feed').innerHTML = '';
  $('mission').classList.add('hidden'); $('pause').classList.add('hidden');
  clearInput(); renderHud();
  if (!m.resumed) { bigText('GO!', '#39ff88'); AU.play('level'); toast(`ZONE 1 — ${G.L.theme.name.toUpperCase()}`, G.L.theme.accent, 2.5); }
  else toast('RESUMED YOUR MATCH', '#39ff88');
}

// ---------- main loop ----------
let last = now(), hudT = 0;
function drawBackdrop(t, dt) {
  const L = LEVELS[G.backdrop || 0], bg = buildBackground(L, VIEW.W, VIEW.H), play = buildPlayLayer(L, VIEW.H, VIEW.groundPx);
  G.backX = ((G.backX || 0) + dt * 22) % Math.max(1, L.len * TILE - VIEW.W);
  const saved = G.camX; G.camX = G.backX;
  for (const l of bg.layers) ctx.drawImage(l.c, -Math.round(G.camX * l.f), 0);
  for (const d of bg.dyn) drawDyn(d, t);
  ctx.drawImage(play.c, -Math.round(G.camX), 0);
  for (const h of L.hazards) drawHazard(h, t);
  ctx.fillStyle = 'rgba(0,0,0,0.12)'; for (let y = 0; y < VIEW.H; y += 3) ctx.fillRect(0, y, VIEW.W, 1);
  G.camX = saved;
}
function frame() {
  const n = now(), dt = Math.min(0.05, n - last); last = n;
  if (G.active) {
    const t = n - G.t0;
    readInput();
    const steps = Math.ceil(dt / (1 / 120)), h = dt / steps;
    for (let i = 0; i < steps; i++) stepPhysics(h, t - dt + h * (i + 1));
    inp.jumpPressed = false;
    hazards(t); interactions(t); updateCamera(dt);
    drawWorld(t, dt);
    if (n - G.lastSend > 0.08) { G.lastSend = n; send({ t: 'move', l: G.lvl, x: Math.round(player.x * 100) / 100, y: Math.round(player.y * 100) / 100, f: player.face, a: G.finished ? 'victory' : player.anim }); }
    // HUD bits that change every frame
    const ready = !!G.nearCp && G.controls;
    $('bA').classList.toggle('ready', ready);
    $('act').textContent = ready ? '▶ PRESS ACT / E — HACK THE TERMINAL' : G.L && levelOpen(G.L) && player.x > G.L.exit - 12 ? '▶ EXIT GATE AHEAD' : '';
    document.body.classList.toggle('frozen', n < G.frozenUntil);
    document.body.classList.toggle('glitched', n < G.glitchUntil);
    if ((hudT += dt) > 0.25) {
      hudT = 0;
      const rem = G.mode === 'solo' ? null : Math.max(0, G.remaining - (n - G.remAt));
      // timed / online: the countdown comes from the server's clock (re-synced every second by 'state'), so every player sees the same time
      $('hTimer').textContent = rem === null ? '⏱ ' + fmt(t) : '⏱ ' + fmt(Math.ceil(rem));
      $('hTimer').classList.toggle('low', rem !== null && rem <= 60);
      $('hTimer').classList.toggle('solo', rem === null);
      if (rem !== null && rem <= 0 && !G.timeUp && !G.finished) { G.timeUp = true; G.controls = false; clearInput(); bigText("TIME'S UP", '#ff3b30'); AU.play('lose'); }
      $('hProg').firstElementChild.style.width = clamp((player.x / G.L.len) * 100, 0, 100) + '%';
      const fx = [];
      for (const [k, key] of [['speed', 'speedUntil'], ['double', 'doubleUntil'], ['shield', 'shieldUntil'], ['freeze', 'frozenUntil'], ['glitch', 'glitchUntil']]) if (n < G[key]) fx.push(`<span style="color:${PW[k].c}">${PW[k].n} ${Math.ceil(G[key] - n)}s</span>`);
      $('fx').innerHTML = fx.join('');
      if (M.ch) { const left = M.deadline - n; if ($('mT')) { $('mT').textContent = fmt(left); $('mT').style.color = left < 6 ? 'var(--rd)' : 'var(--ink)'; } if ($('mBar')) $('mBar').style.width = clamp((left / (M.ch.timeLimit || 30)) * 100, 0, 100) + '%'; }
    }
  } else if (screen === 'story' || screen === 'game' || screen === 'lobby') {
    drawBackdrop(n, dt);
    if (story.list && story.until && n > story.until && !story.end) nextStory();
    if (story.list && story.end && n > story.end - (story.list.length - story.i - 1) * story.per && story.i < story.list.length - 1) nextStory();
  }
  // character preview
  if (screen === 'chars' && editAv) { const c = $('bigPrev'), g = c.getContext('2d'); g.imageSmoothingEnabled = false; g.clearRect(0, 0, 40, 60); const f = frameFor(pose, n); g.drawImage(charSheet(editAv).frames[f], 8, 26); }
  requestAnimationFrame(frame);
}

// ---------- boot ----------
(async function boot() {
  resizeView(); buildSprites();
  $('bootMsg').textContent = 'CHECKING FOR GAME SERVER…';
  await net.probe();
  const inv = new URLSearchParams(location.search).get('room');
  if (inv && /^[A-Za-z0-9]{4,8}$/.test(inv)) {
    G.pendingRoom = inv.toUpperCase();
    $('homeInvite').innerHTML = `You're invited to room <b>${E(G.pendingRoom)}</b>. Pick your character, then PLAY → GO ONLINE → JOIN.`;
    $('homeInvite').classList.remove('hidden');
  }
  // returning players reconnect at once, so a refresh mid-match drops them straight back in
  if (net.serverOk && store.get('device', null)) net.connect();
  show('title');
  requestAnimationFrame(frame);
  window.__pw = { G, player, net, send, LEVELS, COURSE, inp, btn }; // test hook
})();
