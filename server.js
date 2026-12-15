'use strict';
// AI WORLD COLLAPSE: THE PROMPT WARS — web + multiplayer server.
//   GET /         the game (index.html)
//   GET /health   status check used by the game and by Render
//   WS  /ws       real-time multiplayer (rooms, host controls, movement, missions, scores)
const http = require('http');
const path = require('path');
const express = require('express');
const { WebSocketServer } = require('ws');
const { open } = require('./server/db');
const { Hub } = require('./server/hub');

const INDEX = path.join(__dirname, 'index.html');

function createServer(opts = {}) {
  const db = open(opts.dbPath || process.env.DB_PATH || path.join(__dirname, 'data', 'promptwars.sqlite'));
  const hub = new Hub(db, null, opts.hub || {});

  const app = express();
  app.disable('x-powered-by');
  app.get('/health', (_req, res) => res.json({ ok: true, rooms: hub.rooms.size, online: hub.conns.size }));
  app.get('/api/leaderboard/:scope', (req, res) => res.json(db.leaderboard(req.params.scope)));
  // Only the game page is served (never the server source files). ?room=CODE links land here too.
  app.get(['/', '/index.html'], (_req, res) => { res.set('Cache-Control', 'no-cache'); res.sendFile(INDEX); });
  app.use((_req, res) => res.status(404).send('Not found'));

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 16 * 1024 });
  wss.on('connection', (ws, req) => hub.attach(ws, req));
  // Heartbeat: drop dead sockets so players reconnect quickly (also keeps idle proxies from closing the socket).
  const hb = setInterval(() => {
    for (const c of hub.conns.values()) {
      if (!c.alive) { try { c.ws.terminate(); } catch {} continue; }
      c.alive = false;
      try { c.ws.ping(); } catch {}
    }
  }, 10000);

  return {
    app, server, hub, db,
    listen(port, host) { return new Promise((r) => server.listen(port, host, () => r(server.address().port))); },
    close() { clearInterval(hb); hub.stop(); for (const c of wss.clients) c.terminate(); wss.close(); server.closeAllConnections(); server.close(); db.raw.close(); },
  };
}

if (require.main === module) {
  const port = Number(process.env.PORT) || 3000; // Render sets PORT for you
  const srv = createServer();
  srv.listen(port, '0.0.0.0').then((p) => console.log(`Prompt Wars running on port ${p}  (game: /  health: /health  websocket: /ws)`));
  const stop = () => { console.log('Shutting down…'); srv.close(); process.exit(0); };
  process.on('SIGTERM', stop); // Render sends SIGTERM on redeploy
  process.on('SIGINT', stop);
}

module.exports = { createServer };
