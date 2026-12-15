'use strict';
// Builds ./index.html: one self-contained page. Game rules (levels, grader, scoring, the whole match hub)
// come straight from server/*.js so offline play and the online server can never drift apart.
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const wrap = (name, src, req) => `const ${name} = (function () { const module = { exports: {} }; const exports = module.exports; const require = ${req}; ${src}\n return module.exports; })();`;
// Tiny stand-ins for the two Node built-ins the hub touches.
const shims = `const process = { env: {} };
const NODE_CRYPTO = { randomBytes(n) { const a = new Uint8Array(n); crypto.getRandomValues(a); return { toString: () => [...a].map((b) => b.toString(16).padStart(2, '0')).join('') }; }, randomUUID: () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random()) };`;
const data = [
  shims,
  wrap('QBANK', read('server/questions.js'), '() => ({})'),
  wrap('JOBS', read('server/jobs.js'), '() => ({})'),
  wrap('GRADER', read('server/grader.js'), "(p) => (String(p).includes('jobs') ? JOBS : QBANK)"),
  wrap('PROG', read('server/progression.js'), '() => ({})'),
  wrap('LVL', read('server/levels.js'), '() => ({})'),
  wrap('QRLIB', read('node_modules/qrcode-generator/qrcode.js'), '() => ({})'), // MIT, Kazuhiko Arase
  wrap('HUB', read('server/hub.js'), "(p) => ({ crypto: NODE_CRYPTO, './grader': GRADER, './progression': PROG, './levels': LVL })[p]"),
].join('\n');
const img = (p) => 'data:image/jpeg;base64,' + fs.readFileSync(path.join(root, p)).toString('base64');
const game = ['core', 'art', 'engine', 'net', 'ui'].map((f) => `// ---- ${f}.js ----\n` + read(`src/${f}.js`)).join('\n');
let html = read('src/template.html').split('@TITLE@').join(img('src/title.jpg'));
html = html.split('/*@DATA@*/').join(data).split('/*@GAME@*/').join(game);
fs.writeFileSync(path.join(root, 'index.html'), html);
console.log('index.html', (html.length / 1024).toFixed(0) + ' KB');
