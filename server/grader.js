'use strict';
const Q = require('./questions');
const J = require('./jobs');

const KINDS = {
  fix:      { title: 'Fix the Broken Prompt',  input: 'text',   baseTime: 75 },
  halluc:   { title: 'AI Hallucination Detector', input: 'choice', baseTime: 30 },
  pressure: { title: 'Prompt Under Pressure',  input: 'text',   baseTime: 40 },
  robot:    { title: 'Robot Command Challenge', input: 'choice', baseTime: 30 },
  creative: { title: 'Creative Generation',    input: 'text',   baseTime: 70 },
  core:     { title: 'FINAL AI CORE',          input: 'text',   baseTime: 90 },
};

const SCORE = { correct: 100, excellent: 150, speed: 25, streak: 50, wrong: -50, irrelevant: -50, timeout: 0, skip: 0 };
const MIN_WORDS = { fix: 12, pressure: 8, creative: 10, core: 20 };

function pick(arr, rng) { return arr[Math.floor(rng() * arr.length)]; }

// Build a challenge for a player. `used` is a Set of question keys this player already saw.
function buildChallenge(kind, difficulty, used, rng = Math.random, timeScale = 1) {
  const bank = Q[kind];
  if (!bank || !KINDS[kind]) return null;
  let pool = bank.filter((q, i) => q.d <= difficulty && !used.has(kind + i));
  if (!pool.length) pool = bank.filter((q) => q.d <= difficulty);
  if (!pool.length) pool = bank;
  // Prefer the hardest allowed difficulty half the time so difficulty actually ramps.
  const hardest = pool.filter((q) => q.d === Math.max(...pool.map((p) => p.d)));
  const q = rng() < 0.5 && hardest.length ? pick(hardest, rng) : pick(pool, rng);
  const qi = bank.indexOf(q);
  used.add(kind + qi);
  const meta = KINDS[kind];
  const timeLimit = Math.max(15, Math.round(meta.baseTime * timeScale * (q.d === 3 ? 1.15 : 1)));
  const pub = { kind, title: meta.title, input: meta.input, difficulty: q.d, timeLimit };
  if (kind === 'fix') {
    pub.prompt = `BROKEN PROMPT:\n"${q.broken}"\n\nGOAL: ${q.goal}\n\nRewrite it into a strong prompt.`;
    pub.hint = 'Add a role, context/audience, constraints and an output format.';
  } else if (kind === 'pressure') {
    pub.prompt = `GOAL: ${q.goal}\n\nWrite a precise prompt before the reactor overheats!`;
    pub.hint = 'Short and precise: audience, format, limits.';
  } else if (kind === 'creative') {
    pub.prompt = `GOAL: ${q.goal}`;
    pub.hint = 'Describe subject, style/medium, mood/lighting and composition or length.';
  } else if (kind === 'core') {
    pub.prompt = `${q.goal}`;
    pub.hint = 'Everything: role, context, constraints, format, an example, and a rule against making things up.';
  } else if (kind === 'halluc') {
    pub.prompt = q.intro;
    pub.options = q.options;
    pub.hint = 'One statement is invented or false.';
  } else if (kind === 'robot') {
    pub.prompt = `TASK: ${q.task}\n\nChoose the correct command sequence.`;
    pub.options = q.options;
    pub.hint = 'Respect every constraint in the task.';
  }
  return { pub, q, kind };
}

function words(text) { return (text.toLowerCase().match(/[a-z0-9'\-:]+/g) || []); }

// Grade a text answer. Returns { verdict, met, missing, feedback }.
function gradeText(kind, q, answer) {
  const text = String(answer || '').slice(0, 2000);
  const lower = text.toLowerCase();
  const w = words(text);
  const distinct = new Set(w).size;
  const topicHit = q.topic.filter((t) => lower.includes(t)).length;
  const met = [];
  const missing = [];
  for (const c of q.criteria) {
    const ok = c.any.some((src) => new RegExp(src, 'i').test(text));
    (ok ? met : missing).push(c.label);
  }
  const need = MIN_WORDS[kind] || 8;
  // Irrelevant: nothing about the task and no real prompt structure, or gibberish.
  if ((topicHit === 0 && met.length <= 1) || w.length < 3 || distinct < Math.min(5, w.length)) {
    return { verdict: 'irrelevant', met, missing, feedback: 'This does not address the task. Mention what you actually want the AI to do.' };
  }
  if (topicHit === 0) {
    return { verdict: 'wrong', met, missing, feedback: 'Good structure, but your prompt never mentions the actual task subject.' };
  }
  if (w.length < need) {
    return { verdict: 'wrong', met, missing, feedback: `Too thin — at least ${need} words are needed to set up the task properly.` };
  }
  const ratio = met.length / q.criteria.length;
  // Keyword stuffing guard: lots of criteria words but very low variety.
  if (distinct / w.length < (w.length <= 80 ? 0.5 : 0.38)) {
    return { verdict: 'wrong', met, missing, feedback: 'Repetitive keyword stuffing detected. Write a real instruction.' };
  }
  if (ratio === 1 && w.length >= need + 6) {
    return { verdict: 'excellent', met, missing, feedback: 'Excellent prompt — every element is covered.' };
  }
  const passAt = kind === 'core' ? 0.67 : 0.6;
  if (ratio >= passAt) {
    return { verdict: 'correct', met, missing, feedback: missing.length ? `Solid. Missing: ${missing.join(', ')}.` : 'Solid prompt.' };
  }
  if (ratio >= 0.34) { // partially correct: +25..+75 by how many prompt elements are present
    const pts = Math.max(25, Math.min(75, Math.round(25 + ((ratio - 0.34) / (passAt - 0.34)) * 50)));
    return { verdict: 'partial', pts, met, missing, feedback: `Partly there. Add: ${missing.join(', ')}.` };
  }
  return { verdict: 'wrong', met, missing, feedback: `Not strong enough. Missing: ${missing.join(', ')}.` };
}

function gradeChoice(q, answer) {
  const idx = Number(answer);
  if (!Number.isInteger(idx) || idx < 0 || idx >= q.options.length) {
    return { verdict: 'irrelevant', met: [], missing: [], feedback: 'Invalid selection.' };
  }
  if (idx === q.answer) return { verdict: 'correct', met: [], missing: [], feedback: q.why };
  return { verdict: 'wrong', met: [], missing: [], feedback: `Wrong. ${q.why}` };
}

// Quick mode: writing missions become tap-to-build or pick-the-best job tasks (much less reading and typing).
const QUICK_KINDS = ['fix', 'pressure', 'creative', 'core'];
function shuffled(n, rng) { const a = [...Array(n).keys()]; for (let i = n - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
function buildQuick(kind, difficulty, used, rng = Math.random, timeScale = 1) {
  if (!QUICK_KINDS.includes(kind)) return buildChallenge(kind, difficulty, used, rng, timeScale);
  const isCore = kind === 'core', usePick = !isCore && rng() < 0.35;
  const bank = isCore ? J.core : usePick ? J.pick : J.build, tag = isCore ? 'jc' : usePick ? 'jp' : 'jb';
  let pool = bank.filter((q, i) => q.d <= difficulty && !used.has(tag + i));
  if (!pool.length) pool = bank.filter((q) => q.d <= difficulty);
  if (!pool.length) pool = bank;
  const q = pool[Math.floor(rng() * pool.length)];
  used.add(tag + bank.indexOf(q));
  if (usePick) {
    const pub = { kind, title: 'WHICH PROMPT WORKS?', input: 'choice', job: q.job, prompt: q.task, options: q.options, difficulty: q.d, timeLimit: Math.max(10, Math.round(20 * timeScale)), hint: 'Pick the one with a role, the situation, limits and a format.' };
    return { pub, q: { options: q.options, answer: q.answer, why: 'The best prompt gives a role, the situation, clear limits and a format.' }, kind, quick: 'pick' };
  }
  const all = [...q.good, ...q.bad], order = shuffled(all.length, rng);
  const chips = order.map((i) => all[i]), goodIdx = order.map((i, pos) => (i < q.good.length ? pos : -1)).filter((x) => x >= 0);
  const pub = { kind, title: isCore ? 'REWRITE NEXUS' : 'BUILD THE PROMPT', input: 'build', job: q.job, prompt: q.task, chips, need: q.good.length, difficulty: q.d, timeLimit: Math.max(12, Math.round((isCore ? 45 : 30) * timeScale)), hint: `Tap the ${q.good.length} pieces a great prompt needs. Avoid the traps.` };
  return { pub, q: { chips, goodIdx, need: q.good.length }, kind, quick: 'build' };
}
function gradeBuild(q, answer) {
  if (!Array.isArray(answer)) return { verdict: 'irrelevant', met: [], missing: [], feedback: 'Nothing selected.' };
  const pick = [...new Set(answer.map(Number).filter((i) => Number.isInteger(i) && i >= 0 && i < q.chips.length))];
  const good = pick.filter((i) => q.goodIdx.includes(i)), bad = pick.filter((i) => !q.goodIdx.includes(i));
  const met = good.map((i) => q.chips[i]), missing = q.goodIdx.filter((i) => !pick.includes(i)).map((i) => q.chips[i]);
  const traps = bad.map((i) => q.chips[i]);
  let verdict, feedback;
  if (!good.length) { verdict = 'irrelevant'; feedback = 'None of those pieces help the AI do this job.'; }
  else if (good.length === q.need && !bad.length) { verdict = 'excellent'; feedback = 'Perfect prompt — every piece, no traps.'; }
  else if (good.length >= q.need - 1 && bad.length <= 1) { verdict = 'correct'; feedback = traps.length ? `Good, but avoid: ${traps.join(', ')}.` : 'Good — one piece missing.'; }
  else if (good.length >= 2) { verdict = 'partial'; feedback = `Partly right. ${traps.length ? 'Avoid: ' + traps.join(', ') + '. ' : ''}Missing: ${missing.join(', ')}.`; }
  else { verdict = 'wrong'; feedback = traps.length ? `Traps picked: ${traps.join(', ')}.` : 'Too many pieces missing.'; }
  const pts = verdict === 'partial' ? Math.max(25, Math.min(75, 25 * (good.length - 1) - 10 * bad.length)) : undefined;
  return { verdict, pts, met, missing: [...missing, ...traps.map((t) => 'TRAP: ' + t)], feedback };
}
function grade(ch, answer) {
  if (ch.quick === 'build') return gradeBuild(ch.q, answer);
  if (ch.quick === 'pick') return gradeChoice(ch.q, answer);
  return KINDS[ch.kind].input === 'choice' ? gradeChoice(ch.q, answer) : gradeText(ch.kind, ch.q, answer);
}

module.exports = { KINDS, SCORE, buildChallenge, buildQuick, grade, gradeText, gradeChoice, gradeBuild };
