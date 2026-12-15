'use strict';
// End-to-end tests: real WebSocket clients against the real server + SQLite (in memory).
const test = require('node:test');
const assert = require('node:assert');
const WebSocket = require('ws');
const { createServer } = require('../server.js');
const LV = require('../server/levels');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function client(port) {
  const ws = new WebSocket(`ws://localhost:${port}/ws`);
  const inbox = [], waiters = [];
  ws.on('message', (d) => {
    const m = JSON.parse(d.toString());
    inbox.push(m);
    for (const w of [...waiters]) if (w.match(m)) { waiters.splice(waiters.indexOf(w), 1); w.resolve(m); }
  });
  return {
    ws, inbox,
    send: (o) => ws.send(JSON.stringify(o)),
    open: () => new Promise((r) => ws.once('open', r)),
    wait(t, pred = () => true, ms = 10000) {
      const match = (m) => m.t === t && pred(m);
      const i = inbox.findIndex(match);
      if (i >= 0) return Promise.resolve(inbox.splice(i, 1)[0]);
      return new Promise((resolve, reject) => {
        const w = { match: (m) => { if (match(m)) { inbox.splice(inbox.indexOf(m), 1); return true; } return false; }, resolve };
        waiters.push(w);
        setTimeout(() => reject(new Error(`timeout waiting for ${t}`)), ms);
      });
    },
    close() { ws.close(); },
  };
}

async function user(port, name) {
  const c = client(port);
  await c.open();
  c.send({ t: 'register', username: name, password: 'secret123' });
  const ok = await c.wait('auth_ok');
  c.token = ok.token; c.id = ok.profile.id;
  return c;
}

// Run right at a legal speed (≤ server budget), sending the level index like the real client.
async function runTo(c, from, toX, lvl = 0) {
  let x = from;
  while (Math.abs(toX - x) > 0.05) { x += Math.sign(toX - x) * Math.min(0.8, Math.abs(toX - x)); c.send({ t: 'move', l: lvl, x, y: 0, f: 1, a: 'run' }); await sleep(100); }
  return x;
}

let srv, port;
test.before(async () => {
  srv = createServer({ dbPath: ':memory:', hub: { minPlayers: 10, introLength: 30, launchCountdown: 0.5, lobbyCountdown: 1, startCountdown: 0.3 } });
  port = await srv.listen(0);
});
test.after(() => srv.close());

test('accounts: register, duplicate, bad password, login, resume', async () => {
  const a = await user(port, 'alice');
  const b = client(port); await b.open();
  b.send({ t: 'register', username: 'alice', password: 'secret123' });
  assert.match((await b.wait('error')).msg, /taken/);
  b.send({ t: 'login', username: 'alice', password: 'nope' });
  assert.match((await b.wait('error')).msg, /Wrong password/);
  b.send({ t: 'login', username: 'ALICE', password: 'secret123' });
  const ok = await b.wait('auth_ok');
  await a.wait('kicked');
  const c = client(port); await c.open();
  c.send({ t: 'resume', token: ok.token });
  assert.equal((await c.wait('auth_ok')).profile.id, ok.profile.id);
  [a, b, c].forEach((x) => x.close());
});

test('avatar: locked items rejected, unlocked items saved', async () => {
  const c = await user(port, 'stylist');
  c.send({ t: 'avatar_save', avatar: { preset: 7, helmet: 0, accessory: 0, primary: 0, accent: 1, hair_color: 0, outfit: 0 } });
  assert.match((await c.wait('error')).msg, /locked/);
  c.send({ t: 'avatar_save', avatar: { preset: 3, helmet: 1, accessory: 1, primary: 4, accent: 2, hair_color: 3, outfit: 2 } });
  assert.equal((await c.wait('profile')).profile.avatar.preset, 3);
  c.close();
});

test('12-player private room: join by code, host launch, doors, checkpoints, negative marking, announcements to everyone', async () => {
  const players = [];
  for (let i = 0; i < 12; i++) players.push(await user(port, 'eng' + String(i).padStart(2, '0')));
  const [host, A, B, C] = players;
  host.send({ t: 'room_create' });
  const l0 = await host.wait('lobby');
  assert.equal(l0.mode, 'room'); assert.equal(l0.host, host.id); assert.equal(l0.max, 10); assert.equal(l0.minPlayers, 10);
  host.send({ t: 'room_settings', settings: { max: 12 } }); // host raises capacity from the default host + 9
  assert.equal((await host.wait('lobby', (m) => m.max === 12)).settings.max, 12);
  for (const p of players.slice(1, 9)) p.send({ t: 'room_join', code: l0.code });
  await host.wait('lobby', (m) => m.players.length === 9);
  host.send({ t: 'launch' });
  assert.match((await host.wait('error')).msg, /Need 10/);
  for (const p of players.slice(9)) p.send({ t: 'room_join', code: l0.code });
  const full = await host.wait('lobby', (m) => m.players.length === 12);
  assert.equal(full.canLaunch, true);
  const extra = await user(port, 'latecomer');
  extra.send({ t: 'room_join', code: l0.code });
  assert.match((await extra.wait('error')).msg, /full/);
  A.send({ t: 'launch' });
  assert.match((await A.wait('error')).msg, /Only the host/);
  host.send({ t: 'launch' });
  await Promise.all(players.map((p) => p.wait('intro')));
  host.send({ t: 'intro_skip' });
  const starts = await Promise.all(players.map((p) => p.wait('match_start', () => true, 10000)));
  assert.equal(starts[0].players.length, 12);
  assert.equal(starts[0].totalCheckpoints, LV.COURSE.length);
  const room = [...srv.hub.rooms.values()].find((r) => r.code === l0.code), S = (c) => room.players.get(c.id);

  // A runs to the first checkpoint; the security door behind it blocks further progress.
  const cp = LV.COURSE[0];
  let x = await runTo(A, 2, cp.x - 6);
  A.send({ t: 'cp_open' });
  assert.match((await A.wait('error')).msg, /closer/);
  x = await runTo(A, x, cp.x);
  await runTo(A, x, cp.door + 2);
  const fix = await A.wait('pos_fix');
  assert.ok(fix.x <= cp.door - 0.39);
  assert.ok(S(A).x < cp.door);
  A.send({ t: 'move', l: 0, x: cp.x, y: 0, f: 1, a: 'idle' }); await sleep(150);

  // Wrong answer: −50 (floored at 0), door stays shut. New question on retry. Correct answer opens it.
  A.send({ t: 'cp_open' });
  const ch = await A.wait('challenge');
  assert.equal(ch.cp.name, cp.name); assert.equal(ch.kind, cp.kind);
  const q = S(A).active.ch.q;
  const wrongAns = ch.input === 'build' ? ch.chips.map((_, i) => i).filter((i) => !q.goodIdx.includes(i)) : (q.answer + 1) % ch.options.length;
  A.send({ t: 'answer', cid: ch.cid, answer: wrongAns });
  const r1 = await A.wait('result');
  assert.ok(['wrong', 'irrelevant'].includes(r1.verdict)); assert.equal(r1.rawDelta, -50); assert.equal(r1.score, 0); assert.equal(r1.cleared, false);
  A.send({ t: 'answer', cid: ch.cid, answer: wrongAns });
  assert.match((await A.wait('error')).msg, /already submitted/);
  await sleep(900);
  A.send({ t: 'cp_open' });
  const ch2 = await A.wait('challenge');
  assert.notEqual(ch2.cid, ch.cid);
  const q2 = S(A).active.ch.q;
  A.send({ t: 'answer', cid: ch2.cid, answer: ch2.input === 'build' ? q2.goodIdx : q2.answer });
  const r2 = await A.wait('result');
  assert.ok(['excellent', 'correct'].includes(r2.verdict)); assert.equal(r2.cleared, true); assert.ok(r2.score >= 100);
  // Every one of the 12 players gets the announcement, with name, avatar, points and progress.
  const anns = await Promise.all(players.map((p) => p.wait('announce', (m) => m.kind === 'cp' && m.id === A.id)));
  assert.equal(anns.length, 12);
  assert.match(anns[11].text, /ENG01 RESTORED THE STREET COMMS RELAY/);
  assert.ok(anns[11].points >= 100); assert.ok(anns[11].avatar); assert.equal(anns[11].progress, Math.round(100 / LV.COURSE.length));
  // Door is open now.
  await runTo(A, cp.x, cp.door + 2);
  assert.ok(S(A).x > cp.door);

  // Positions are relayed with level index.
  const pos = await C.wait('players_pos', (m) => m.list.some((e) => e.id === A.id && e.x > cp.door));
  assert.equal(pos.list.find((e) => e.id === A.id).l, 0);

  // B skips: 0 points, door opens.
  S(B).x = cp.x;
  B.send({ t: 'cp_open' });
  const chB = await B.wait('challenge');
  B.send({ t: 'skip', cid: chB.cid });
  const rB = await B.wait('result');
  assert.equal(rB.verdict, 'skip'); assert.equal(rB.rawDelta, 0); assert.equal(rB.cleared, true);

  // Robot stomp is validated against the robot's real patrol position.
  const robot = LV.LEVELS[0].robots[0];
  C.send({ t: 'stomp', id: robot.id });
  await C.wait('stomp_fail');
  S(C).x = LV.robotX(robot, (Date.now() - room.startAt) / 1000);
  C.send({ t: 'stomp', id: robot.id });
  assert.equal((await C.wait('stomp_ok')).points, 25);
  await host.wait('announce', (m) => m.kind === 'robot' && m.id === C.id);

  // Level exit only after every terminal in the zone is restored.
  const L0 = LV.LEVELS[0];
  S(A).x = L0.exit;
  A.send({ t: 'exit' });
  assert.match((await A.wait('error')).msg, /Restore every terminal/);
  S(A).cleared.push(L0.cps[1].gi); S(A).cpi = 2;
  A.send({ t: 'exit' });
  assert.equal((await A.wait('level_ok')).lvl, 1);
  const lvlAnn = await B.wait('announce', (m) => m.kind === 'level' && m.id === A.id);
  assert.match(lvlAnn.text, /UNLOCKED LEVEL 2: ABANDONED AI RESEARCH FACILITY/);

  // Lives: three hits reboot the player.
  for (let i = 0; i < 3; i++) C.send({ t: 'hurt' });
  assert.equal((await C.wait('reboot')).deaths, 1);

  // Disconnect + reconnect mid-match.
  C.close();
  await host.wait('player_status', (m) => m.id === C.id && m.connected === false);
  const C2 = client(port); await C2.open();
  C2.send({ t: 'resume', token: C.token });
  const resumed = await C2.wait('match_start');
  assert.equal(resumed.resumed, true); assert.deepEqual(resumed.state.robots, [robot.id]);
  await host.wait('player_status', (m) => m.id === C.id && m.connected === true);

  // Scoreboard covers all 12 with progress, and results include obstacles + rankings.
  const sb = await host.wait('scoreboard', (m) => m.list.length === 12 && m.list.some((e) => e.id === A.id && e.lvl === 1));
  assert.equal(sb.list[0].id, A.id); assert.ok(sb.list[0].progress > 0);
  srv.hub.endMatch(room);
  const end = await A.wait('match_end');
  assert.equal(end.standings.length, 12); assert.equal(end.winner.id, A.id);
  assert.ok(end.you.obstacles >= L0.obstacles.length); assert.ok(end.you.xp > 0);
  assert.ok(end.you.achievements.some((a) => a.id === 'multiplayer_champion'));
  [...players, C2, extra].forEach((p) => p.close());
});

test('solo practice: reach the NEXUS Core exit and finish', async () => {
  const s = await user(port, 'solo_dev');
  s.send({ t: 'queue', mode: 'solo' });
  const st = await s.wait('match_start');
  assert.equal(st.duration, 0);
  const room = [...srv.hub.rooms.values()].find((r) => r.players.has(s.id)), p = room.players.get(s.id);
  const last = LV.LEVELS.length - 1, L = LV.LEVELS[last];
  p.lvl = last; p.cleared = LV.COURSE.map((c) => c.gi); p.cpi = LV.COURSE.length; p.x = L.exit;
  s.send({ t: 'exit' });
  assert.equal((await s.wait('finished')).place, 1);
  await s.wait('announce', (m) => m.kind === 'final');
  const end = await s.wait('match_end', () => true, 8000);
  assert.equal(end.you.finished, true); assert.equal(end.you.progress, 100);
  s.close();
});

test('public quick match starts automatically', async () => {
  const a = await user(port, 'quick_a'), b = await user(port, 'quick_b');
  a.send({ t: 'queue', mode: 'battle' }); b.send({ t: 'queue', mode: 'battle' });
  await a.wait('lobby', (m) => m.players.length === 2);
  await Promise.all([a.wait('match_start', () => true, 8000), b.wait('match_start', () => true, 8000)]);
  a.send({ t: 'leave' }); b.send({ t: 'leave' });
  [a, b].forEach((c) => c.close());
});

test('power-ups: crate pickup, freeze attack, shield block, double points', async () => {
  const srv2 = createServer({ dbPath: ':memory:', hub: { minPlayers: 2, introLength: 30, launchCountdown: 0.3, forcePower: 'freeze' } });
  const port2 = await srv2.listen(0);
  try {
    const host = await user(port2, 'pw_host'), foe = await user(port2, 'pw_foe');
    host.send({ t: 'room_create' });
    const l0 = await host.wait('lobby');
    foe.send({ t: 'room_join', code: l0.code });
    await host.wait('lobby', (m) => m.players.length === 2);
    host.send({ t: 'launch' }); await host.wait('intro'); host.send({ t: 'intro_skip' });
    await Promise.all([host.wait('match_start', () => true, 10000), foe.wait('match_start', () => true, 10000)]);
    const room = [...srv2.hub.rooms.values()][0], S = (c) => room.players.get(c.id);
    const crate = LV.LEVELS[0].crates[0];
    host.send({ t: 'crate', id: crate.id });
    await host.wait('crate_fail');
    S(host).x = crate.x;
    host.send({ t: 'crate', id: crate.id });
    assert.deepEqual((await host.wait('power_got')).inv, ['freeze']);
    host.send({ t: 'power_use', slot: 0 });
    assert.match((await host.wait('error')).msg, /No rival within/);
    S(foe).x = crate.x + 4;
    host.send({ t: 'power_use', slot: 0 });
    const fx = await foe.wait('power_fx', (m) => m.type === 'freeze');
    assert.equal(fx.to, foe.id); assert.equal(fx.blocked, false);
    foe.send({ t: 'move', l: 0, x: crate.x + 4.5, y: 0, f: 1, a: 'run' });
    await foe.wait('pos_fix');
    S(foe).shieldUntil = Date.now() + 10000; S(foe).frozenUntil = 0;
    S(host).inv.push('freeze');
    host.send({ t: 'power_use', slot: 0 });
    assert.equal((await foe.wait('power_fx', (m) => m.blocked === true)).to, foe.id);
    // Double points on a checkpoint result
    const cp = LV.COURSE[0];
    S(foe).x = cp.x; S(foe).doubleUntil = Date.now() + 20000;
    foe.send({ t: 'cp_open' });
    const ch = await foe.wait('challenge');
    const q = S(foe).active.ch.q;
    foe.send({ t: 'answer', cid: ch.cid, answer: ch.input === 'build' ? q.goodIdx : q.answer });
    const r = await foe.wait('result');
    assert.ok(r.breakdown.some((b) => b.label === '2X POINTS power' && b.pts >= 100));
    [host, foe].forEach((c) => c.close());
  } finally { srv2.close(); }
});

test('HTTP health and leaderboard endpoints', async () => {
  const h = await (await fetch(`http://localhost:${port}/health`)).json();
  assert.equal(h.ok, true);
  assert.ok(Array.isArray(await (await fetch(`http://localhost:${port}/api/leaderboard/global`)).json()));
});

async function guest(port, name, device) {
  const c = client(port);
  await c.open();
  c.device = device || ('dev' + Math.random().toString(36).slice(2) + Date.now().toString(36)).padEnd(20, 'x');
  c.send({ t: 'guest', device: c.device, name });
  const ok = await c.wait('auth_ok');
  c.token = ok.token; c.id = ok.profile.id; c.name = ok.profile.username;
  return c;
}

test('guest players + host-admin room: kick, settings, reconnect, rounds, REMOVE ALL PLAYERS keeps host and code, close room', async () => {
  const srv3 = createServer({ dbPath: ':memory:', hub: { minPlayers: 2, introLength: 30, launchCountdown: 0.3, lobbyGrace: 0.8 } });
  const port3 = await srv3.listen(0);
  const open = [];
  try {
    // no signup: the same device gets the same player back; a clashing name gets a #tag
    const host = await guest(port3, 'Riya', 'hostdevice-0000000001'); open.push(host);
    const again = await guest(port3, 'Riya', 'hostdevice-0000000001'); open.push(again);
    assert.equal(again.id, host.id);
    await host.wait('kicked'); // the older connection of the same identity is replaced
    host.close();
    const H = await guest(port3, 'Riya', 'hostdevice-0000000001'); open.push(H);
    const twin = await guest(port3, 'riya'); open.push(twin);
    assert.match(twin.name, /^RIYA#/);

    H.send({ t: 'room_create' });
    const l0 = await H.wait('lobby');
    assert.equal(l0.host, H.id); assert.equal(l0.max, 10); assert.equal(l0.round, 1);
    const g = [];
    for (let i = 0; i < 3; i++) { const c = await guest(port3, 'p' + i); open.push(c); c.send({ t: 'room_join', code: l0.code }); g.push(c); }
    await H.wait('lobby', (m) => m.players.length === 4);

    // only the host has controls
    g[0].send({ t: 'kick', id: g[1].id }); assert.match((await g[0].wait('error')).msg, /Only the host/);
    g[0].send({ t: 'launch' }); assert.match((await g[0].wait('error')).msg, /Only the host/);
    g[0].send({ t: 'remove_all' }); assert.match((await g[0].wait('error')).msg, /Only the host/);
    H.send({ t: 'kick', id: H.id }); assert.match((await H.wait('error')).msg, /cannot remove themselves/);

    // kick: removed player is told, cannot rejoin this group
    H.send({ t: 'kick', id: g[2].id });
    assert.equal((await g[2].wait('room_removed')).reason, 'kicked');
    await H.wait('lobby', (m) => m.players.length === 3);
    g[2].send({ t: 'room_join', code: l0.code }); assert.match((await g[2].wait('error')).msg, /removed you/);

    // settings: validated on the server
    H.send({ t: 'room_settings', settings: { max: 2 } }); assert.match((await H.wait('error')).msg, /already in the room/);
    H.send({ t: 'room_settings', settings: { min: 3, expert: true, lateJoin: true } });
    const ls = await H.wait('lobby', (m) => m.settings.min === 3 && m.settings.expert && m.settings.lateJoin);
    assert.equal(ls.canLaunch, true);

    // host drops (phone locked): room, code and host role survive; resume restores everything
    H.close();
    const off = await g[0].wait('lobby', (m) => m.hostConnected === false);
    assert.equal(off.host, H.id); assert.equal(off.code, l0.code); assert.equal(off.canLaunch, false);
    const H2 = client(port3); await H2.open(); open.push(H2); H2.send({ t: 'resume', token: H.token });
    await H2.wait('auth_ok'); H2.id = H.id;
    const back = await H2.wait('lobby');
    assert.equal(back.host, H.id); assert.equal(back.code, l0.code); assert.equal(back.hostConnected, true);

    // round 1, with a late joiner, then the host ends it
    H2.send({ t: 'launch' }); await H2.wait('intro'); H2.send({ t: 'intro_skip' });
    await Promise.all([H2.wait('match_start', () => true, 10000), g[0].wait('match_start', () => true, 10000)]);
    const late = await guest(port3, 'late'); open.push(late);
    late.send({ t: 'room_join', code: l0.code });
    const lst = await late.wait('match_start');
    assert.ok(lst.remaining > 600 && lst.remaining <= 660);
    assert.equal((await g[0].wait('player_joined')).player.id, late.id);
    H2.send({ t: 'remove_all' }); assert.match((await H2.wait('error')).msg, /End the round first/);
    H2.send({ t: 'end_round' });
    const end = await g[0].wait('match_end');
    assert.equal(end.roomCode, l0.code); assert.equal(end.standings.length, 4);
    const lobby2 = await H2.wait('lobby', (m) => m.state === 'waiting' && m.players.length === 4);
    assert.equal(lobby2.code, l0.code); assert.equal(lobby2.host, H.id);

    // REMOVE ALL PLAYERS: everyone but the host goes; same room, same code, round 2, waiting for players
    H2.send({ t: 'remove_all' });
    for (const c of [g[0], g[1], late]) assert.equal((await c.wait('room_removed')).reason, 'new_group');
    const fresh = await H2.wait('lobby', (m) => m.players.length === 1);
    assert.equal(fresh.code, l0.code); assert.equal(fresh.host, H.id); assert.equal(fresh.round, 2); assert.equal(fresh.state, 'waiting');
    assert.ok(srv3.hub.rooms.has(l0.code));
    // the kicked list is cleared for the new group; 9 new players fill host + 9
    const crew = [g[2]];
    g[2].send({ t: 'room_join', code: l0.code });
    for (let i = 0; i < 8; i++) { const c = await guest(port3, 'n' + i); open.push(c); c.send({ t: 'room_join', code: l0.code }); crew.push(c); }
    const full = await H2.wait('lobby', (m) => m.players.length === 10);
    assert.equal(full.max, 10);
    const eleventh = await guest(port3, 'eleven'); open.push(eleventh);
    eleventh.send({ t: 'room_join', code: l0.code }); assert.match((await eleventh.wait('error')).msg, /full/);
    H2.send({ t: 'launch' }); await crew[3].wait('intro');
    H2.send({ t: 'intro_skip' }); await crew[3].wait('match_start', () => true, 10000);
    H2.send({ t: 'end_round' }); await crew[3].wait('match_end');
    await H2.wait('lobby', (m) => m.state === 'waiting' && m.round === 2);

    // CLOSE ROOM: everyone is told, the code stops working
    H2.send({ t: 'close_room' });
    assert.equal((await crew[0].wait('room_removed')).reason, 'closed');
    assert.equal((await H2.wait('left')).closed, true);
    assert.ok(!srv3.hub.rooms.has(l0.code));

    // a host who never comes back: after the grace period hosting passes to a connected player
    const h3 = await guest(port3, 'h3'); open.push(h3); h3.send({ t: 'room_create' });
    const r3 = await h3.wait('lobby');
    const q3 = await guest(port3, 'q3'); open.push(q3); q3.send({ t: 'room_join', code: r3.code });
    await q3.wait('lobby');
    h3.close();
    assert.equal((await q3.wait('host_changed', () => true, 5000)).host, q3.id);
    const after = await q3.wait('lobby', (m) => m.host === q3.id);
    assert.equal(after.code, r3.code); assert.equal(after.players.length, 1);

    // personal statistics come from stored results
    g[0].send({ t: 'stats_get' });
    const st = await g[0].wait('stats');
    assert.equal(st.stats.matches, 1); assert.ok('accuracy' in st.stats && 'best' in st.stats && 'average' in st.stats);
  } finally { open.forEach((c) => { try { c.close(); } catch {} }); await srv3.close(); }
});
