# AI WORLD COLLAPSE: THE PROMPT WARS

A retro pixel-art 2D platformer about prompt engineering, with real online multiplayer.

- No signup.
- Host-run rooms joined with a code or QR.
- 11-minute matches timed by the server.
- Live leaderboards.

## What's in this repository

```
index.html            the game (one self-contained page, built from src/)
server.js             web + multiplayer server: GET /  ·  GET /health  ·  WebSocket /ws
package.json          dependencies and the start command
render.yaml           one-click Render setup (web service + disk for the database)
.node-version         Node.js 22
server/
  hub.js              rooms, host controls, match rules, scoring, movement checks, powers
  db.js               SQLite: guest players, results, leaderboards, stats
  levels.js           the six zones (shared by server and game)
  grader.js           grades mission answers
  jobs.js             tap-to-build mission content
  questions.js        mission question banks
  progression.js      XP, ranks, achievements, unlocks
src/                  game source (template.html, core.js, art.js, engine.js, net.js, ui.js, title.jpg)
tools/build.js        rebuilds index.html from src/ and server/ (npm run build)
test/server.test.js   8 end-to-end tests using real WebSocket clients
```

## Run it on your computer

You need Node.js 22 or newer (https://nodejs.org).

```bash
npm install
npm start            # open http://localhost:3000
npm test             # optional: runs the multiplayer tests
```

## Upload to your GitHub repository (in the browser, no Git commands)

1. Unzip `prompt-wars-repo.zip` on your computer. Open the `prompt-wars-repo` folder.
2. Open your repository on github.com.
3. **Delete the old file.** Click `index.html.html` → the **⋯** menu (top right) → **Delete file** → **Commit changes**.
4. Click **Add file → Upload files**.
5. Open the `prompt-wars-repo` folder and select **everything inside it** (Ctrl+A on Windows, ⌘A on Mac):
   - `index.html`, `server.js`, `package.json`, `render.yaml`, `README.md`, `.gitignore`, `.node-version`, `.npmrc`
   - the folders `server`, `src`, `tools`, `test`

   Drag them all onto the GitHub upload box. GitHub keeps the folder structure.
   - On a Mac, press ⌘⇧. in Finder to show the dot-files `.gitignore`, `.node-version` and `.npmrc`.
   - Make sure `.npmrc` is uploaded: it makes the database library install quickly from its ready-made build.
6. Write a message such as "Node.js multiplayer server" and click **Commit changes**.
7. **Check it.** The repository's main page should show `server.js`, `package.json` and `index.html` at the top level, plus the four folders.
   - Do **not** upload a `node_modules` folder.
   - Do **not** upload any `.sqlite` file.

## Deploy on Render

### Option A: always on, scores kept (recommended, paid)

1. Go to https://dashboard.render.com, sign in with GitHub, then **New → Blueprint**.
2. Pick your repository. Render reads `render.yaml` and creates:
   - the `prompt-wars` web service (Singapore region, Node 22, `npm install` / `npm start`, health check `/health`)
   - a 1 GB disk at `/var/data`, with `DB_PATH` pointing at it
3. Click **Apply** and wait for "Live". Your link is `https://prompt-wars-xxxx.onrender.com`.

### Option B: free (good for testing)

1. **New → Web Service** → pick the repository.
2. Fill in:
   - Language: **Node**
   - Build Command: `npm install`
   - Start Command: `npm start`
   - Instance type: **Free**
3. Under Advanced, set Health Check Path to `/health`. Add the environment variable `NODE_VERSION` = `22`.

Free limits:
- The service sleeps after 15 minutes without visitors. The first visit after that takes about a minute.
- The free plan **cannot keep files**, so leaderboards and stats reset on every restart or redeploy.
- Multiplayer itself works normally.

### Check it works

- `https://<your-app>.onrender.com/health` shows `{"ok":true,...}`.
- Open the main link in Chrome, then PLAY → GO ONLINE → CREATE ROOM. You get a room code and a QR code.
- On a second phone: open the link, then GO ONLINE → JOIN with the code.

### Updating later

1. Edit the files.
2. If you changed `src/` or the `server/` rule files, run `npm run build` so `index.html` matches.
3. Upload or commit the changed files. Render redeploys automatically.

Rooms that are running during a redeploy are lost; saved scores are not. Keep **one** instance, because rooms live in that server's memory.

## Settings (environment variables)

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | 3000 | Set automatically by Render |
| `DB_PATH` | `data/promptwars.sqlite` | Database file (`/var/data/promptwars.sqlite` on Render with a disk) |
| `MIN_PLAYERS` | 5 | Default "min to start" for new rooms. The host can change it per room. |
| `MATCH_SECONDS` | 660 | Match length (11 minutes) |

## Hosting a room

1. **PLAY → GO ONLINE → CREATE ROOM.** You are the host.
2. Share the code with **COPY**, or show the **QR**. The QR opens the game's home page with the code ready; it never starts a match on its own.
3. **Host settings** (all enforced by the server):
   - max players (default host + 9, up to 20)
   - min players to start
   - Normal / Expert
   - late joining
   - manual or auto start
4. **START MATCH** works only for the host, and only once enough players are connected. Everyone else sees "WAITING FOR HOST TO START THE GAME…".
5. **During a round:**
   - ✖ next to a player removes them.
   - Pause → **END ROUND NOW (HOST)** ends the round for everyone.
6. **After the round:** everyone returns to the same lobby.
   - **REMOVE ALL PLAYERS** keeps the host, the code and the QR, and opens the room to a new group.
   - **CLOSE ROOM** ends it for everyone.
   - **LEAVE ROOM** hands hosting to the next player.
7. If the host's phone drops off for a moment, they keep the room and the host role for 2 minutes.
