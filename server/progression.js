'use strict';

const XP_PER_LEVEL = 400;
const RANKS = [
  { name: 'Beginner', min: 0 },
  { name: 'Intermediate', min: 100 },
  { name: 'Advanced', min: 250 },
  { name: 'Expert', min: 450 },
  { name: 'Prompt Master', min: 700 },
];

const ACHIEVEMENTS = [
  { id: 'first_mission', name: 'First Mission Completed', desc: 'Solve your first mission correctly.', reward: '+50 XP' },
  { id: 'prompt_master', name: 'Prompt Master', desc: 'Write 10 excellent prompts (lifetime).', reward: 'Unlocks Crown Helmet' },
  { id: 'ai_debugger', name: 'AI Debugger', desc: 'Catch 5 hallucinations (lifetime).', reward: '+100 XP' },
  { id: 'speed_thinker', name: 'Speed Thinker', desc: 'Earn 3 speed bonuses in one match.', reward: 'Unlocks Holo Halo' },
  { id: 'perfect_accuracy', name: 'Perfect Accuracy', desc: 'Finish a match with 5+ answers and 100% accuracy.', reward: '+150 XP' },
  { id: 'comeback', name: 'Comeback Champion', desc: 'Be last at half-time and still win a multiplayer match.', reward: '+200 XP' },
  { id: 'multiplayer_champion', name: 'Multiplayer Champion', desc: 'Win a multiplayer match.', reward: 'Unlocks avatar VEX' },
  { id: 'ultimate', name: 'Ultimate Prompt Engineer', desc: 'Get an excellent score on the Final AI Core.', reward: 'Unlocks Data Cape' },
];
const ACH_XP = { first_mission: 50, ai_debugger: 100, perfect_accuracy: 150, comeback: 200 };

const PRESETS = 8;
const HELMETS = 4;
const ACCESSORIES = 5;
const COLORS = 10;

function levelFor(xp) { return 1 + Math.floor(xp / XP_PER_LEVEL); }
function rankFor(rp) { let r = RANKS[0].name; for (const k of RANKS) if (rp >= k.min) r = k.name; return r; }

// Every unlockable cosmetic and what it needs.
function unlocksFor(level, achievements) {
  const has = (a) => achievements.includes(a);
  const u = [];
  for (let i = 0; i < PRESETS; i++) {
    if (i < 6 || (i === 6 && level >= 3) || (i === 7 && has('multiplayer_champion'))) u.push('preset:' + i);
  }
  for (let i = 0; i < HELMETS; i++) {
    if (i < 2 || (i === 2 && level >= 2) || (i === 3 && has('prompt_master'))) u.push('helmet:' + i);
  }
  for (let i = 0; i < ACCESSORIES; i++) {
    if (i < 2 || (i === 2 && level >= 2) || (i === 3 && has('speed_thinker')) || (i === 4 && has('ultimate'))) u.push('accessory:' + i);
  }
  for (let i = 0; i < COLORS; i++) if (i < 8 || level >= 5) u.push('color:' + i);
  return u;
}

const UNLOCK_RULES = {
  'preset:6': 'Reach level 3', 'preset:7': 'Achievement: Multiplayer Champion',
  'helmet:2': 'Reach level 2', 'helmet:3': 'Achievement: Prompt Master',
  'accessory:2': 'Reach level 2', 'accessory:3': 'Achievement: Speed Thinker', 'accessory:4': 'Achievement: Ultimate Prompt Engineer',
  'color:8': 'Reach level 5', 'color:9': 'Reach level 5',
};

function validateAvatar(av, unlocked) {
  if (!av || typeof av !== 'object') return null;
  const int = (v, max) => (Number.isInteger(v) && v >= 0 && v < max ? v : null);
  const out = {
    preset: int(av.preset, PRESETS), helmet: int(av.helmet, HELMETS), accessory: int(av.accessory, ACCESSORIES),
    primary: int(av.primary, COLORS), accent: int(av.accent, COLORS), hair_color: int(av.hair_color, 6), outfit: int(av.outfit, 4),
  };
  if (Object.values(out).some((v) => v === null)) return null;
  for (const key of ['preset:' + out.preset, 'helmet:' + out.helmet, 'accessory:' + out.accessory, 'color:' + out.primary, 'color:' + out.accent]) {
    if (!unlocked.includes(key)) return null;
  }
  return out;
}

const DEFAULT_AVATAR = { preset: 0, helmet: 0, accessory: 0, primary: 0, accent: 1, hair_color: 0, outfit: 0 };

// Ranked rating change from placement among n players.
function rpDelta(place, n) {
  if (n < 2) return 0;
  const t = (n - 1 - place) / (n - 1); // 1 for winner, 0 for last
  return Math.round(-15 + t * 45); // last −15, winner +30
}

module.exports = { XP_PER_LEVEL, RANKS, ACHIEVEMENTS, ACH_XP, levelFor, rankFor, unlocksFor, UNLOCK_RULES, validateAvatar, DEFAULT_AVATAR, rpDelta };
