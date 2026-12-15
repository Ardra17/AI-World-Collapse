'use strict';
// Shared level data for the 2D platformer. Used by the server (validation) and the browser client (rendering + physics).
// Units are tiles. x grows to the right, y grows UP from the ground surface (ground top = 0). Deterministic: no randomness at runtime.

const PHYS = {
  gravity: 55, jumpV: 19, walk: 4.5, run: 7.2, runAfter: 0.45, coyote: 0.1, buffer: 0.12,
  pw: 0.7, ph: 1.8, // player box (tiles)
  maxSpeed: 8.5,    // server movement budget (tiles/s) incl. margin
  doorH: 14,
  cpRange: 3.5,     // how close to a checkpoint terminal you must be
};

const THEMES = [
  { key: 'city', name: 'Destroyed City', sky: ['#14070b', '#3a0f14', '#7a2a18'], accent: '#ff6a2a', neon: '#2ee6ff', ground: '#2a2220', groundTop: '#4a3a30' },
  { key: 'lab', name: 'Abandoned AI Research Facility', sky: ['#07090f', '#102030', '#2a4a5a'], accent: '#39ff88', neon: '#2ee6ff', ground: '#1a2228', groundTop: '#3a4a52' },
  { key: 'factory', name: 'Robot-Controlled Industrial Zone', sky: ['#100806', '#3a1a08', '#8a3a10'], accent: '#ff8a1f', neon: '#ffc83d', ground: '#2a1e16', groundTop: '#5a3a22' },
  { key: 'data', name: 'Corrupted Data Centre', sky: ['#06030f', '#1a0a33', '#3a1060'], accent: '#ff2bd6', neon: '#a855f7', ground: '#140f22', groundTop: '#3a2a5a' },
  { key: 'hq', name: 'AI Defence Headquarters', sky: ['#0a0406', '#2a0810', '#5a0f1a'], accent: '#ff3b5c', neon: '#ff3b5c', ground: '#1e1418', groundTop: '#4a2a32' },
  { key: 'core', name: 'NEXUS CORE', sky: ['#000000', '#12030a', '#3a0010'], accent: '#ff2244', neon: '#ff2244', ground: '#120a0e', groundTop: '#5a1022' },
];

// Story text shown on each checkpoint terminal (by mission kind).
const CP_TEXT = {
  fix: 'NEXUS cannot understand incomplete instructions. Repair the prompt to restore communication.',
  halluc: 'This terminal is broadcasting fabricated data. Find the lie before it spreads.',
  pressure: 'The reactor is overheating. Give a precise instruction — fast.',
  robot: 'Hostile robots block the route. Send the correct command sequence.',
  creative: 'The world has forgotten what it looked like. Describe it so the AI can rebuild it.',
  core: 'You reached the heart of NEXUS. Rewrite its corrupted core instruction.',
};

// Level scripts: obstacle groups in order. 'cp:<kind>:<system name>' places a checkpoint terminal + security door.
const SCRIPTS = [
  ['flat:12', 'gap:2', 'fire:1', 'car', 'robot', 'cp:fix:Street Comms Relay', 'gap:2.5', 'steps', 'debris', 'fire:2', 'cp:halluc:Signal Decoder', 'flat:6'],
  ['flat:8', 'laser', 'gap:2.5', 'robot', 'spark', 'cp:creative:Bio-Lab Archive', 'moving', 'laser', 'car', 'cp:fix:Lab Security Terminal', 'flat:6'],
  ['flat:8', 'robot', 'robot', 'collapse', 'fire:2', 'cp:robot:Assembly Line Control', 'moving', 'debris', 'steps', 'spark', 'cp:pressure:Furnace Regulator', 'flat:6'],
  ['flat:8', 'laser', 'spark', 'moving', 'robot', 'cp:halluc:Data Integrity Node', 'collapse', 'laser', 'debris', 'gap:3', 'cp:pressure:Cooling System', 'flat:6'],
  ['flat:8', 'robot', 'laser', 'collapse', 'robot', 'cp:robot:Defence Grid', 'spark', 'moving', 'debris', 'fire:2', 'cp:creative:Restoration Planner', 'flat:6'],
  ['flat:8', 'laser', 'spark', 'robot', 'collapse', 'cp:core:NEXUS Core', 'flat:10'],
];

function buildLevels() {
  const levels = [];
  let gi = 0, robotId = 0, crateId = 0, chipId = 0;
  SCRIPTS.forEach((script, li) => {
    const L = { index: li, theme: THEMES[li], ground: [], plats: [], solids: [], hazards: [], robots: [], crates: [], chips: [], cps: [], obstacles: [], exit: 0, len: 0 };
    let x = 0, gStart = 0;
    const endGround = () => { if (x > gStart) L.ground.push([gStart, x]); };
    const flat = (n) => { x += n; };
    const gapTo = (w) => { endGround(); x += w; gStart = x; };
    const obst = (type, at) => L.obstacles.push({ type, x: at });
    const chip = (cx, cy) => L.chips.push({ id: chipId++, x: cx, y: cy });
    script.forEach((step, si) => {
      const [kind, a, ...rest] = step.split(':');
      const harder = li >= 3 ? 0.3 : 0;
      switch (kind) {
        case 'flat': flat(Number(a)); break;
        case 'gap': { const w = Math.min(3.4, Number(a) + harder); flat(2); obst('gap', x + w / 2); chip(x + w / 2, 3.2); gapTo(w); flat(3); break; }
        case 'fire': { const w = Number(a); flat(3); L.hazards.push({ t: 'fire', x, w }); obst('fire', x + w / 2); x += w; flat(3); break; }
        case 'car': { flat(3); L.solids.push({ x, y: 0, w: 2.6, h: 1.4, kind: 'car' }); obst('car', x + 1.3); chip(x + 1.3, 2.6); x += 2.6; flat(3); break; }
        case 'robot': { flat(2); L.robots.push({ id: robotId++, x1: x + 1, x2: x + 8, speed: 2 + li * 0.35, phase: si * 0.7 }); obst('robot', x + 5); x += 10; flat(1); break; }
        case 'laser': { flat(3); L.hazards.push({ t: 'laser', x, w: 0.35, on: 1.1, off: 1.4, phase: si * 0.37 }); obst('laser', x); x += 1; flat(3); break; }
        case 'spark': { flat(2); L.hazards.push({ t: 'spark', x, w: 3, on: 1.0, off: 1.3, phase: si * 0.51 }); obst('spark', x + 1.5); x += 3; flat(3); break; }
        case 'debris': { flat(3); L.hazards.push({ t: 'debris', x, w: 1.2, period: 2.4, phase: si * 0.29 }); obst('debris', x + 0.6); x += 1.2; flat(4); break; }
        case 'steps': {
          // a fire pit too wide to jump: hop across three platforms instead
          flat(1);
          L.plats.push({ x: x + 1, y: 1.6, w: 2.4 }, { x: x + 4.3, y: 3.0, w: 2.4 }, { x: x + 7.6, y: 1.8, w: 2.2 });
          L.hazards.push({ t: 'fire', x: x + 3.4, w: 6.4 }); obst('steps', x + 6.5);
          L.crates.push({ id: crateId++, x: x + 5.5, y: 4.2 });
          x += 10; flat(3); break;
        }
        case 'moving': { flat(2); const w = 7; L.plats.push({ x: x + 1.2, y: 0, w: 2.4, mx: 2.2, period: 3.2 }); obst('moving', x + 3.5); chip(x + 3.5, 2.5); gapTo(w); flat(3); break; }
        case 'collapse': { flat(2); const w = 6; L.plats.push({ x: x + 1.8, y: 0, w: 2.4, fall: true }); obst('collapse', x + 3); gapTo(w); flat(3); break; }
        case 'cp': {
          flat(3);
          const cp = { id: L.cps.length, gi: gi++, level: li, x: x + 1.5, door: x + 5, kind: a, name: rest.join(':') || a, msg: CP_TEXT[a] };
          L.cps.push(cp); x += 8;
          if (L.cps.length === 1) L.crates.push({ id: crateId++, x: x - 1, y: 1.2 });
          break;
        }
      }
    });
    flat(4);
    L.exit = x; flat(6); endGround(); L.len = x;
    levels.push(L);
  });
  return levels;
}

const LEVELS = buildLevels();
const COURSE = LEVELS.flatMap((L) => L.cps); // all checkpoints in order (global index = gi)

// Shared deterministic helpers (server validation + client simulation use the same math)
function robotX(r, t) { const span = r.x2 - r.x1, d = (t * r.speed + r.phase * span) % (2 * span); return r.x1 + (d < span ? d : 2 * span - d); }
function hazardOn(h, t) { if (h.t === 'laser' || h.t === 'spark') { const c = h.on + h.off, k = ((t + h.phase * c) % c + c) % c; return k < h.on; } return true; }
function platX(p, t) { return p.mx ? p.x + Math.sin((t / p.period) * Math.PI * 2) * p.mx : p.x; }

module.exports = { PHYS, THEMES, LEVELS, COURSE, CP_TEXT, robotX, hazardOn, platX };
