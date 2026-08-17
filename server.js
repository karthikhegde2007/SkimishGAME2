const express = require('express');
const http = require('http');
const { WebSocketServer } = require('ws');
const path = require('path');
const crypto = require('crypto');

const app = express();
app.use(express.static(path.join(__dirname, 'public')));

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

const PORT = process.env.PORT || 3000;

// rooms: Map<roomCode, { players: Map<id, playerObj>, durationMs, endTime, roundTimer, unlimited }>
const rooms = new Map();

const SPAWN_POINTS = [
  { x: -18, y: 1.7, z: -18 }, { x: 18, y: 1.7, z: -18 },
  { x: -18, y: 1.7, z: 18 }, { x: 18, y: 1.7, z: 18 },
  { x: 0, y: 1.7, z: -22 }, { x: 0, y: 1.7, z: 22 },
  { x: -22, y: 1.7, z: 0 }, { x: 22, y: 1.7, z: 0 },
];
function randomSpawn() { return SPAWN_POINTS[Math.floor(Math.random() * SPAWN_POINTS.length)]; }

const COLORS = [0xE4644A, 0x4AA8E4, 0xE4C94A, 0x6BE44A, 0xC44AE4, 0xE48A4A, 0x4AE4C9, 0xE44A94];
let colorIdx = 0;

const VALID_DURATIONS_MIN = [2, 5, 10, 15, 0]; // 0 = unlimited

function getOrCreateRoom(code, requestedMinutes) {
  if (rooms.has(code)) return rooms.get(code);
  const minutes = VALID_DURATIONS_MIN.includes(requestedMinutes) ? requestedMinutes : 5;
  const room = {
    players: new Map(),
    durationMs: minutes > 0 ? minutes * 60000 : 0,
    unlimited: minutes === 0,
    endTime: minutes > 0 ? Date.now() + minutes * 60000 : null,
    roundTimer: null,
  };
  rooms.set(code, room);
  if (!room.unlimited) scheduleRoundEnd(code);
  return room;
}

function scheduleRoundEnd(code) {
  const room = rooms.get(code);
  if (!room || room.unlimited) return;
  if (room.roundTimer) clearTimeout(room.roundTimer);
  const msLeft = Math.max(0, room.endTime - Date.now());
  room.roundTimer = setTimeout(() => endRound(code), msLeft);
}

function endRound(code) {
  const room = rooms.get(code);
  if (!room) return;
  const leaderboard = Array.from(room.players.values())
    .map((p) => ({ name: p.name, kills: p.kills, deaths: p.deaths, damageDealt: p.damageDealt }))
    .sort((a, b) => (b.kills - a.kills) || (b.damageDealt - a.damageDealt));

  broadcast(code, { type: 'matchEnd', leaderboard }, null);

  setTimeout(() => {
    const r = rooms.get(code);
    if (!r) return;
    for (const p of r.players.values()) {
      const sp = randomSpawn();
      p.x = sp.x; p.y = sp.y; p.z = sp.z; p.health = 100; p.alive = true;
      p.kills = 0; p.deaths = 0; p.damageDealt = 0;
    }
    if (!r.unlimited) {
      r.endTime = Date.now() + r.durationMs;
      scheduleRoundEnd(code);
    }
    broadcast(code, {
      type: 'matchStart',
      endTime: r.endTime,
      unlimited: r.unlimited,
      players: Array.from(r.players.values()).map(publicState),
    }, null);
  }, 12000);
}

function broadcast(roomCode, data, exceptId) {
  const room = rooms.get(roomCode);
  if (!room) return;
  const msg = JSON.stringify(data);
  for (const [id, p] of room.players) {
    if (id === exceptId) continue;
    if (p.ws.readyState === 1) p.ws.send(msg);
  }
}

function publicState(p) {
  return {
    id: p.id, name: p.name, x: p.x, y: p.y, z: p.z, ry: p.ry,
    health: p.health, kills: p.kills, deaths: p.deaths, damageDealt: p.damageDealt,
    color: p.color, alive: p.alive,
  };
}

wss.on('connection', (ws, req) => {
  const url = new URL(req.url, 'http://x');
  const roomCode = (url.searchParams.get('room') || 'LOBBY').toUpperCase().slice(0, 12) || 'LOBBY';
  const name = (url.searchParams.get('name') || 'Player').slice(0, 16);
  const requestedMinutes = parseInt(url.searchParams.get('time'), 10);

  const room = getOrCreateRoom(roomCode, isNaN(requestedMinutes) ? 5 : requestedMinutes);
  const id = crypto.randomUUID();
  const spawn = randomSpawn();
  const color = COLORS[colorIdx++ % COLORS.length];

  const player = {
    id, name, ws, roomCode,
    x: spawn.x, y: spawn.y, z: spawn.z, ry: 0,
    health: 100, kills: 0, deaths: 0, damageDealt: 0, alive: true, color,
  };
  room.players.set(id, player);

  ws.send(JSON.stringify({
    type: 'init',
    id, room: roomCode,
    endTime: room.endTime, unlimited: room.unlimited,
    players: Array.from(room.players.values()).filter((p) => p.id !== id).map(publicState),
  }));

  broadcast(roomCode, { type: 'join', player: publicState(player) }, id);

  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw); } catch (e) { return; }
    const r = rooms.get(roomCode);
    if (!r) return;
    const p = r.players.get(id);
    if (!p) return;

    if (msg.type === 'move' && p.alive) {
      p.x = msg.x; p.y = msg.y; p.z = msg.z; p.ry = msg.ry;
      broadcast(roomCode, { type: 'move', id, x: p.x, y: p.y, z: p.z, ry: p.ry }, id);
    }

    if (msg.type === 'shoot' && p.alive) {
      broadcast(roomCode, {
        type: 'shoot', id,
        ox: msg.ox, oy: msg.oy, oz: msg.oz,
        dx: msg.dx, dy: msg.dy, dz: msg.dz,
      }, id);
    }

    if (msg.type === 'hit') {
      const target = r.players.get(msg.targetId);
      if (!target || !target.alive || target.id === id) return;
      const dmg = Math.max(1, Math.min(100, msg.damage || 20));
      target.health = Math.max(0, target.health - dmg);
      p.damageDealt += dmg;
      broadcast(roomCode, { type: 'health', id: target.id, health: target.health, by: p.name }, null);

      if (target.health <= 0) {
        target.alive = false;
        target.deaths += 1;
        p.kills += 1;
        broadcast(roomCode, { type: 'death', id: target.id, killerId: p.id, killerName: p.name, killerKills: p.kills }, null);
        setTimeout(() => {
          const rr = rooms.get(roomCode);
          if (!rr) return;
          const t2 = rr.players.get(target.id);
          if (!t2) return;
          const sp = randomSpawn();
          t2.x = sp.x; t2.y = sp.y; t2.z = sp.z; t2.health = 100; t2.alive = true;
          if (t2.ws.readyState === 1) t2.ws.send(JSON.stringify({ type: 'respawn', x: sp.x, y: sp.y, z: sp.z }));
          broadcast(roomCode, { type: 'respawned', id: t2.id, x: sp.x, y: sp.y, z: sp.z }, t2.id);
        }, 3000);
      }
    }

    if (msg.type === 'chat') {
      broadcast(roomCode, { type: 'chat', name: p.name, text: String(msg.text || '').slice(0, 200) }, null);
    }
  });

  ws.on('close', () => {
    const r = rooms.get(roomCode);
    if (!r) return;
    r.players.delete(id);
    broadcast(roomCode, { type: 'leave', id }, null);
    if (r.players.size === 0) {
      if (r.roundTimer) clearTimeout(r.roundTimer);
      rooms.delete(roomCode);
    }
  });
});

app.get('/api/rooms/:code', (req, res) => {
  const room = rooms.get(req.params.code.toUpperCase());
  res.json({ exists: !!room, playerCount: room ? room.players.size : 0 });
});

server.listen(PORT, () => {
  console.log(`Shooter running at http://localhost:${PORT}`);
});
