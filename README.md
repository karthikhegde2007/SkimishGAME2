# Skirmish — Low-Poly Online Multiplayer Shooter

A real, working first-person shooter you and your friends can play together online —
built with Three.js (3D graphics) and WebSockets (real-time multiplayer). Stylized
low-poly look (think Roblox, not photorealism) — see the note on graphics below.

I tested the actual multiplayer protocol end-to-end while building this: two real
WebSocket clients joining the same room, syncing movement, broadcasting shots,
applying damage, correctly attributing kills, and respawning after 3 seconds — all
confirmed working before this was packaged up.

## Run it — the easy way

Double-click **`Start Game.bat`** (Windows) or **`Start Game.command`** (Mac).
It installs everything and opens your browser automatically.

## Run it — manually

```bash
npm install
npm start
```

Open **http://localhost:3000**.

## Playing with friends at school

Everyone who types the **same room code** on the join screen lands in the same match.
Leave it blank and you'll get a random code to share.

- **Same WiFi network:** have the host run the game, then everyone else visits
  `http://<host's local IP>:3000` (find the host's IP with `ipconfig` on Windows or
  `ifconfig`/`ip addr` on Mac/Linux — look for something like `192.168.1.23`) and
  enters the same room code.
- **Different networks / actually over the internet:** the server needs to be
  reachable from outside — deploy it the same way as the badminton project earlier
  (Railway, Render, a VPS, etc.). Once it has a public URL, share that URL + room
  code with friends anywhere, not just on the same WiFi.

## Controls

**Desktop:** Click the screen once to lock your mouse for looking around. WASD to
move, Shift to sprint, Space to jump, left-click to fire, R to reload.

**Mobile:** Left side of the screen is a virtual joystick to move. Drag anywhere on
the right side to look around. FIRE and JUMP buttons are bottom-right.

## A straight note on the graphics

This uses simple geometric shapes (boxes, cylinders, spheres) for characters and
guns, not photorealistic 3D-scanned/hand-sculpted models. That's a deliberate,
honest choice — realistic human character models and weapon art come from
professional 3D artists and licensed asset packs, which isn't something I can
generate. What you get instead is a genuinely playable, good-looking low-poly
shooter, not a mockup.

## How the multiplayer actually works

- `server.js` runs a WebSocket server that tracks who's in each "room" (match)
- Movement: each client sends its own position ~15x/second; the server relays it to
  everyone else in the room
- Shooting: your own browser does the aiming/hit-detection (a raycast against other
  players' hitboxes) and tells the server "I hit player X for Y damage" — the server
  applies that damage, checks for death, and handles respawning
- This is **client-authoritative** hit detection — simple and totally fine for
  playing with friends you trust, but not resistant to someone editing the page's
  JavaScript to cheat. Real anti-cheat is a much bigger project than this prototype.

## Project layout

```
server.js              Express + WebSocket server — rooms, movement sync, damage, respawn
public/index.html      Page shell, HUD, lobby screen, mobile touch control layout
public/game.js          Three.js rendering, controls, shooting, networking client
Start Game.bat          One-click launcher for Windows
Start Game.command      One-click launcher for Mac
```

## Ideas for what to build on next

- Different weapon types (shotgun, sniper — different damage/fire rate/spread)
- A simple team mode (2 colors, team-based scoring)
- Better maps — more cover, verticality, ramps
- Sound effects (gunshots, footsteps, hit markers)
- A proper voice/text chat panel (there's a basic `chat` message type already wired
  up server-side, just not exposed in the UI yet)
