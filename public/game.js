/* ===================== CONFIG ===================== */
const MOVE_SPEED = 6.2;
const SPRINT_MULT = 1.5;
const JUMP_FORCE = 7.5;
const GRAVITY = -18;
const FIRE_COOLDOWN = 0.11; // seconds between shots
const ARENA_HALF = 26;
const HEADSHOT_DMG = 100;
const BODYSHOT_DMG = 32;

/* ===================== STATE ===================== */
let scene, camera, renderer, clock;
let ws = null;
let myId = null, myName = '', myRoom = '', myTime = '5';
let velocity = new THREE.Vector3();
let yaw = 0, pitch = 0;
let yawTarget = 0, pitchTarget = 0;
let onGround = true;
let alive = true, health = 100;
let matchEndTime = null, matchUnlimited = false, roundOver = false;
let myKills = 0, myDeaths = 0;
let fireTimer = 0;
let keys = {};
let remotePlayers = new Map(); // id -> {group, head, nameSprite, targetPos, targetYaw, health, name}
let obstacles = []; // THREE.Box3 list for simple collision
let gunGroup, muzzleFlash;
let isTouchDevice = 'ontouchstart' in window;
let lookSensitivity = 5; // 1 (slow) – 10 (fast), set from the lobby slider

/* ===================== SOUND (Web Audio API — synthesized, no files needed) ===================== */
let audioCtx = null, noiseBuffer = null, lastFootstep = 0;
function initAudio(){
  if(audioCtx) return;
  try{
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    const bufferSize = audioCtx.sampleRate * 0.5;
    noiseBuffer = audioCtx.createBuffer(1, bufferSize, audioCtx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for(let i=0;i<bufferSize;i++) data[i] = Math.random()*2-1;
  }catch(e){ console.warn('Audio unavailable:', e.message); }
}
function noiseBurst(duration, volume, filterFreq, filterType){
  if(!audioCtx) return;
  const src = audioCtx.createBufferSource();
  src.buffer = noiseBuffer;
  const filter = audioCtx.createBiquadFilter();
  filter.type = filterType || 'bandpass';
  filter.frequency.value = filterFreq || 1200;
  const gain = audioCtx.createGain();
  gain.gain.setValueAtTime(volume, audioCtx.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + duration);
  src.connect(filter); filter.connect(gain); gain.connect(audioCtx.destination);
  src.start(); src.stop(audioCtx.currentTime + duration);
}
function tone(freq, duration, volume, type, slideTo){
  if(!audioCtx) return;
  const osc = audioCtx.createOscillator();
  osc.type = type || 'sine';
  osc.frequency.setValueAtTime(freq, audioCtx.currentTime);
  if(slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, audioCtx.currentTime + duration);
  const gain = audioCtx.createGain();
  gain.gain.setValueAtTime(volume, audioCtx.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + duration);
  osc.connect(gain); gain.connect(audioCtx.destination);
  osc.start(); osc.stop(audioCtx.currentTime + duration);
}
function sfxGunshot(vol){
  vol = vol===undefined ? 1 : vol;
  noiseBurst(0.14, 0.5*vol, 1800, 'bandpass');
  tone(120, 0.08, 0.4*vol, 'square', 60);
}
function sfxReload(){
  tone(700, 0.05, 0.15, 'square');
  setTimeout(()=> tone(900, 0.05, 0.15, 'square'), 260);
}
function sfxHitmarker(){ tone(1500, 0.09, 0.25, 'sine', 1900); }
function sfxTakeDamage(){ noiseBurst(0.2, 0.35, 400, 'lowpass'); }
function sfxFootstep(){ noiseBurst(0.08, 0.12, 220, 'lowpass'); }
function sfxJump(){ tone(280, 0.12, 0.2, 'sine', 420); }
function sfxDeath(){ tone(300, 0.7, 0.35, 'sawtooth', 50); }
function sfxRespawn(){ tone(400, 0.3, 0.2, 'sine', 800); }

/* ===================== BOOT / LOBBY ===================== */
function startGame(){
  myName = (document.getElementById('nameInput').value || 'Player' + Math.floor(Math.random()*999)).trim();
  myRoom = (document.getElementById('roomInput').value || randomRoomCode()).trim().toUpperCase();
  myTime = document.getElementById('timeInput').value || '5';
  lookSensitivity = parseInt(document.getElementById('sensInput').value, 10) || 5;
  document.getElementById('lobby').style.display = 'none';
  document.getElementById('hud').style.display = 'block';
  document.getElementById('roomLabelText').textContent = myRoom;
  initAudio(); // must happen on a user gesture (this button click) for browsers to allow sound
  if(isTouchDevice){ document.getElementById('touchControls').style.display = 'block'; }
  else { document.getElementById('clickToPlay').style.display = 'flex'; }

  initScene();
  initNetworking();
  if(isTouchDevice) initTouchControls(); else initMouseKeyboardControls();
  clock = new THREE.Clock();
  animate();
}
function randomRoomCode(){
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s=''; for(let i=0;i<5;i++) s += chars[Math.floor(Math.random()*chars.length)];
  return s;
}

/* ===================== SCENE / ARENA ===================== */
function initScene(){
  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x9fd6f0);
  scene.fog = new THREE.Fog(0x9fd6f0, 30, 90);

  camera = new THREE.PerspectiveCamera(75, window.innerWidth/window.innerHeight, 0.1, 500);
  camera.position.set(0, 1.7, 0);

  renderer = new THREE.WebGLRenderer({ canvas: document.getElementById('gameCanvas'), antialias:true });
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;

  const hemi = new THREE.HemisphereLight(0xffffff, 0x445533, 0.9);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xffffff, 0.9);
  sun.position.set(30, 40, 10);
  sun.castShadow = true;
  sun.shadow.camera.left = -40; sun.shadow.camera.right = 40;
  sun.shadow.camera.top = 40; sun.shadow.camera.bottom = -40;
  sun.shadow.mapSize.set(1024,1024);
  scene.add(sun);

  // Ground
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(ARENA_HALF*2, ARENA_HALF*2),
    new THREE.MeshStandardMaterial({ color: 0x5a8f4a })
  );
  ground.rotation.x = -Math.PI/2;
  ground.receiveShadow = true;
  scene.add(ground);

  // Boundary walls
  const wallMat = new THREE.MeshStandardMaterial({ color: 0x7a7f88 });
  const wallH = 6, wallT = 1;
  [[0,-ARENA_HALF,ARENA_HALF*2,wallT],[0,ARENA_HALF,ARENA_HALF*2,wallT],[-ARENA_HALF,0,wallT,ARENA_HALF*2],[ARENA_HALF,0,wallT,ARENA_HALF*2]]
    .forEach(([x,z,sx,sz])=>{
      const w = new THREE.Mesh(new THREE.BoxGeometry(sx, wallH, sz), wallMat);
      w.position.set(x, wallH/2, z);
      w.castShadow = true; w.receiveShadow = true;
      scene.add(w);
      obstacles.push(new THREE.Box3().setFromObject(w));
    });

  // Cover boxes scattered around
  const coverMat = new THREE.MeshStandardMaterial({ color: 0xb08a5a });
  const covers = [
    [8,1,8,3,2,3],[-8,1,8,3,2,3],[8,1,-8,3,2,3],[-8,1,-8,3,2,3],
    [0,1,0,4,2,2],[14,1,0,2,3,6],[-14,1,0,2,3,6],[0,1,14,6,2,2],[0,1,-14,6,2,2],
    [4,0.75,-4,1.5,1.5,1.5],[-4,0.75,4,1.5,1.5,1.5],
  ];
  covers.forEach(([x,y,z,sx,sy,sz])=>{
    const b = new THREE.Mesh(new THREE.BoxGeometry(sx,sy,sz), coverMat);
    b.position.set(x,y,z);
    b.castShadow = true; b.receiveShadow = true;
    scene.add(b);
    obstacles.push(new THREE.Box3().setFromObject(b));
  });

  // View-model gun (first-person weapon)
  gunGroup = buildGunModel(0x333333);
  gunGroup.position.set(0.32, -0.28, -0.55);
  gunGroup.rotation.y = Math.PI;
  camera.add(gunGroup);
  scene.add(camera);

  muzzleFlash = new THREE.PointLight(0xffcc66, 0, 6);
  gunGroup.add(muzzleFlash);
  muzzleFlash.position.set(0, 0.05, -0.9);

  window.addEventListener('resize', onResize);
}
function onResize(){
  camera.aspect = window.innerWidth/window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
}

/* ===================== LOW-POLY MODELS ===================== */
function buildGunModel(color){
  const g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color });
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.09,0.12,0.55), mat);
  body.position.set(0,0,0);
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.018,0.018,0.35,8), mat);
  barrel.rotation.x = Math.PI/2;
  barrel.position.set(0, 0.02, -0.45);
  const mag = new THREE.Mesh(new THREE.BoxGeometry(0.06,0.22,0.08), mat);
  mag.position.set(0,-0.16,-0.05);
  const grip = new THREE.Mesh(new THREE.BoxGeometry(0.06,0.18,0.07), mat);
  grip.position.set(0,-0.12,0.18);
  grip.rotation.x = 0.3;
  const stock = new THREE.Mesh(new THREE.BoxGeometry(0.07,0.1,0.22), mat);
  stock.position.set(0,0.01,0.35);
  g.add(body, barrel, mag, grip, stock);
  return g;
}
function buildCharacter(color){
  const g = new THREE.Group();
  const skin = new THREE.MeshStandardMaterial({ color: 0xdba677 });
  const cloth = new THREE.MeshStandardMaterial({ color });
  const dark = new THREE.MeshStandardMaterial({ color: 0x2b2f36 });

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 10), skin);
  head.position.y = 1.55; head.castShadow = true;
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.5,0.62,0.28), cloth);
  torso.position.y = 1.12; torso.castShadow = true;
  const hips = new THREE.Mesh(new THREE.BoxGeometry(0.42,0.24,0.26), dark);
  hips.position.y = 0.78; hips.castShadow = true;

  const legGeo = new THREE.CylinderGeometry(0.09,0.09,0.62,8);
  const legL = new THREE.Mesh(legGeo, dark); legL.position.set(-0.13,0.34,0); legL.castShadow = true;
  const legR = new THREE.Mesh(legGeo, dark); legR.position.set(0.13,0.34,0); legR.castShadow = true;

  const armGeo = new THREE.CylinderGeometry(0.07,0.07,0.55,8);
  const armL = new THREE.Mesh(armGeo, cloth); armL.position.set(-0.34,1.15,0); armL.rotation.z = 0.15; armL.castShadow = true;
  const armR = new THREE.Mesh(armGeo, cloth); armR.position.set(0.34,1.15,0); armR.rotation.z = -0.15; armR.castShadow = true;

  g.add(head, torso, hips, legL, legR, armL, armR);

  const gun = buildGunModel(0x222222);
  gun.scale.set(1.3,1.3,1.3);
  gun.position.set(0.42, 1.05, 0.15);
  gun.rotation.y = Math.PI/2;
  g.add(gun);

  g.userData.headMesh = head;
  return g;
}
function makeNameSprite(text){
  const canvas = document.createElement('canvas');
  canvas.width = 256; canvas.height = 64;
  const ctx = canvas.getContext('2d');
  ctx.font = 'bold 34px Arial';
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  ctx.fillRect(0,10,256,44);
  ctx.fillStyle = '#ffce45';
  ctx.fillText(text.slice(0,16), 128, 42);
  const tex = new THREE.CanvasTexture(canvas);
  const mat = new THREE.SpriteMaterial({ map: tex, depthTest: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(1.4, 0.35, 1);
  sprite.position.y = 2.05;
  return sprite;
}

/* ===================== NETWORKING ===================== */
function initNetworking(){
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  ws = new WebSocket(`${proto}://${location.host}/ws?room=${encodeURIComponent(myRoom)}&name=${encodeURIComponent(myName)}&time=${encodeURIComponent(myTime)}`);

  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    switch(msg.type){
      case 'init':
        myId = msg.id;
        matchEndTime = msg.endTime; matchUnlimited = msg.unlimited;
        msg.players.forEach(addRemotePlayer);
        updatePlayerCount();
        break;
      case 'join':
        addRemotePlayer(msg.player);
        updatePlayerCount();
        addKillfeed(`${msg.player.name} joined`);
        break;
      case 'leave': {
        const rp = remotePlayers.get(msg.id);
        if(rp){ scene.remove(rp.group); remotePlayers.delete(msg.id); }
        updatePlayerCount();
        break;
      }
      case 'move': {
        const rp = remotePlayers.get(msg.id);
        if(rp){ rp.targetPos.set(msg.x, msg.y - 1.7, msg.z); rp.targetYaw = msg.ry; }
        break;
      }
      case 'shoot': {
        const rp = remotePlayers.get(msg.id);
        if(rp){
          flashRemoteMuzzle(rp);
          const dist = camera ? camera.position.distanceTo(rp.group.position) : 20;
          const vol = Math.max(0.08, 1 - dist/40);
          sfxGunshot(vol * 0.6);
        }
        break;
      }
      case 'health': {
        if(msg.id === myId){
          health = msg.health;
          updateHealthUI();
          flashHitmarkerOnMe();
        } else {
          const rp = remotePlayers.get(msg.id);
          if(rp) rp.health = msg.health;
        }
        break;
      }
      case 'death': {
        if(msg.id === myId){
          onLocalDeath();
          myDeaths++;
          document.getElementById('deathCount').textContent = myDeaths;
        } else {
          const rp = remotePlayers.get(msg.id);
          if(rp) rp.group.visible = false;
        }
        if(msg.killerId === myId){
          myKills++;
          document.getElementById('killCount').textContent = myKills;
          addKillfeed(`You eliminated ${remotePlayers.get(msg.id)?.name || 'a player'}`);
        } else {
          const victimName = msg.id === myId ? 'You' : (remotePlayers.get(msg.id)?.name || 'a player');
          addKillfeed(`${msg.killerName || 'Someone'} eliminated ${victimName}`);
        }
        break;
      }
      case 'respawn': { // I died and respawned
        health = 100; alive = true;
        sfxRespawn();
        camera.position.set(msg.x, msg.y, msg.z);
        updateHealthUI();
        document.getElementById('deathScreen').style.display = 'none';
        break;
      }
      case 'respawned': {
        const rp = remotePlayers.get(msg.id);
        if(rp){ rp.group.visible = true; rp.health = 100; rp.targetPos.set(msg.x, msg.y-1.7, msg.z); rp.group.position.copy(rp.targetPos); }
        break;
      }
      case 'chat': addChat(msg.name, msg.text); break;
      case 'matchEnd': showResults(msg.leaderboard); break;
      case 'matchStart': {
        matchEndTime = msg.endTime; matchUnlimited = msg.unlimited;
        roundOver = false;
        health = 100; alive = true;
        document.getElementById('results').style.display = 'none';
        document.getElementById('deathScreen').style.display = 'none';
        updateHealthUI();
        myKills = 0; myDeaths = 0;
        document.getElementById('killCount').textContent = 0;
        document.getElementById('deathCount').textContent = 0;
        msg.players.forEach((p)=>{
          if(p.id === myId){ camera.position.set(p.x, p.y, p.z); return; }
          const rp = remotePlayers.get(p.id);
          if(rp){ rp.group.visible = true; rp.health = 100; rp.targetPos.set(p.x, p.y-1.7, p.z); rp.group.position.copy(rp.targetPos); }
        });
        addKillfeed('New round started!');
        break;
      }
    }
  };
}
function addRemotePlayer(p){
  const group = buildCharacter(p.color);
  group.position.set(p.x, p.y - 1.7, p.z);
  const nameSprite = makeNameSprite(p.name);
  group.add(nameSprite);
  scene.add(group);
  remotePlayers.set(p.id, {
    group, name: p.name, health: p.health,
    targetPos: new THREE.Vector3(p.x, p.y-1.7, p.z), targetYaw: p.ry,
    headMesh: group.userData.headMesh,
  });
}
function flashRemoteMuzzle(rp){
  const light = new THREE.PointLight(0xffcc66, 2, 4);
  light.position.set(0, 1.1, 0.3);
  rp.group.add(light);
  setTimeout(()=> rp.group.remove(light), 80);
}
let lastSentMove = 0;
function sendMove(){
  const now = performance.now();
  if(now - lastSentMove < 60) return;
  lastSentMove = now;
  if(ws && ws.readyState === 1){
    ws.send(JSON.stringify({ type:'move', x:camera.position.x, y:camera.position.y, z:camera.position.z, ry:yaw }));
  }
}
function sendShoot(ox,oy,oz,dx,dy,dz){
  if(ws && ws.readyState === 1) ws.send(JSON.stringify({ type:'shoot', ox,oy,oz,dx,dy,dz }));
}
function sendHit(targetId, damage){
  if(ws && ws.readyState === 1) ws.send(JSON.stringify({ type:'hit', targetId, damage }));
}

/* ===================== DESKTOP CONTROLS ===================== */
function initMouseKeyboardControls(){
  const el = document.getElementById('clickToPlay');
  el.addEventListener('click', ()=>{
    document.body.requestPointerLock && document.body.requestPointerLock();
  });
  document.addEventListener('pointerlockchange', ()=>{
    el.style.display = document.pointerLockElement ? 'none' : 'flex';
  });
  document.addEventListener('mousemove', (e)=>{
    if(!document.pointerLockElement) return;
    const s = lookSensitivity / 5; // 5 = baseline 1x
    yawTarget -= e.movementX * 0.0022 * s;
    pitchTarget -= e.movementY * 0.0022 * s;
    pitchTarget = Math.max(-1.3, Math.min(1.3, pitchTarget));
  });
  document.addEventListener('keydown', (e)=>{ keys[e.code]=true; });
  document.addEventListener('keyup', (e)=>{ keys[e.code]=false; });
  document.addEventListener('mousedown', (e)=>{ if(e.button===0 && document.pointerLockElement) fire(); });
}

/* ===================== MOBILE TOUCH CONTROLS ===================== */
let joyActive=false, joyTouchId=null, joyStartX=0, joyStartY=0, joyDX=0, joyDY=0;
let lookActive=false, lookTouchId=null, lookLastX=0, lookLastY=0;

function initTouchControls(){
  const joyZone = document.getElementById('joyZone');
  const joyBase = document.getElementById('joyBase');
  const joyStick = document.getElementById('joyStick');

  joyZone.addEventListener('touchstart',(e)=>{
    e.preventDefault();
    if(joyActive) return; // already tracking a finger here
    const t = e.changedTouches[0];
    joyActive = true; joyTouchId = t.identifier;
    joyStartX = t.clientX; joyStartY = t.clientY;
    joyBase.style.display='block';
    joyBase.style.left=(t.clientX-50)+'px'; joyBase.style.top=(t.clientY-50)+'px';
    joyDX=0; joyDY=0;
  }, {passive:false});

  joyZone.addEventListener('touchmove',(e)=>{
    e.preventDefault();
    if(!joyActive) return;
    const t = findTouch(e.changedTouches, joyTouchId);
    if(!t) return;
    let dx=t.clientX-joyStartX, dy=t.clientY-joyStartY;
    const max=50; const len=Math.hypot(dx,dy);
    if(len>max){ dx=dx/len*max; dy=dy/len*max; }
    joyDX=dx/max; joyDY=dy/max;
    joyStick.style.left=(28+dx)+'px'; joyStick.style.top=(28+dy)+'px';
  }, {passive:false});

  function joyEnd(e){
    if(!joyActive) return;
    const t = findTouch(e.changedTouches, joyTouchId);
    if(!t) return; // a different finger lifted, ignore
    joyActive=false; joyTouchId=null; joyDX=0; joyDY=0;
    joyBase.style.display='none'; joyStick.style.left='28px'; joyStick.style.top='28px';
  }
  joyZone.addEventListener('touchend', joyEnd);
  joyZone.addEventListener('touchcancel', joyEnd);

  const lookZone = document.getElementById('lookZone');
  lookZone.addEventListener('touchstart',(e)=>{
    e.preventDefault();
    if(lookActive) return;
    const t = e.changedTouches[0];
    lookActive=true; lookTouchId=t.identifier;
    lookLastX=t.clientX; lookLastY=t.clientY;
  }, {passive:false});

  lookZone.addEventListener('touchmove',(e)=>{
    e.preventDefault();
    if(!lookActive) return;
    const t = findTouch(e.changedTouches, lookTouchId);
    if(!t) return;
    const dx=t.clientX-lookLastX, dy=t.clientY-lookLastY;
    lookLastX=t.clientX; lookLastY=t.clientY;
    const s = lookSensitivity / 5; // 5 = baseline 1x, up to 2x at max slider
    yawTarget -= dx*0.0032*s; pitchTarget -= dy*0.0032*s;
    pitchTarget = Math.max(-1.3, Math.min(1.3, pitchTarget));
  }, {passive:false});

  function lookEnd(e){
    if(!lookActive) return;
    const t = findTouch(e.changedTouches, lookTouchId);
    if(!t) return;
    lookActive=false; lookTouchId=null;
  }
  lookZone.addEventListener('touchend', lookEnd);
  lookZone.addEventListener('touchcancel', lookEnd);

  document.getElementById('shootBtn').addEventListener('touchstart',(e)=>{ e.preventDefault(); fire(); }, {passive:false});
  document.getElementById('jumpBtn').addEventListener('touchstart',(e)=>{ e.preventDefault(); doJump(); }, {passive:false});
}
function findTouch(touchList, id){
  for(let i=0;i<touchList.length;i++){ if(touchList[i].identifier === id) return touchList[i]; }
  return null;
}

/* ===================== MOVEMENT / PHYSICS ===================== */
function doJump(){ if(onGround && alive){ velocity.y = JUMP_FORCE; onGround = false; sfxJump(); } }
function updateMovement(dt){
  if(!alive || roundOver) return;
  let fwd = 0, strafe = 0;
  if(isTouchDevice){
    fwd = -joyDY; strafe = joyDX;
  } else {
    if(keys['KeyW']) fwd += 1;
    if(keys['KeyS']) fwd -= 1;
    if(keys['KeyD']) strafe += 1;
    if(keys['KeyA']) strafe -= 1;
    if(keys['Space']) doJump();
  }
  const sprint = (keys['ShiftLeft'] || keys['ShiftRight']) ? SPRINT_MULT : 1;
  const speed = MOVE_SPEED * sprint;

  const dirX = Math.sin(yaw), dirZ = Math.cos(yaw);
  const rightX = Math.sin(yaw + Math.PI/2), rightZ = Math.cos(yaw + Math.PI/2);

  const moveX = (-dirX*fwd + rightX*strafe);
  const moveZ = (-dirZ*fwd + rightZ*strafe);
  const len = Math.hypot(moveX, moveZ);
  const nX = len>0 ? moveX/len : 0, nZ = len>0 ? moveZ/len : 0;

  const nextX = camera.position.x + nX*speed*dt;
  const nextZ = camera.position.z + nZ*speed*dt;

  const clampedX = Math.max(-ARENA_HALF+0.6, Math.min(ARENA_HALF-0.6, nextX));
  const clampedZ = Math.max(-ARENA_HALF+0.6, Math.min(ARENA_HALF-0.6, nextZ));

  if(!collides(clampedX, camera.position.z)) camera.position.x = clampedX;
  if(!collides(camera.position.x, clampedZ)) camera.position.z = clampedZ;

  const isMoving = len > 0.05;
  if(isMoving && onGround){
    const stepInterval = sprint>1 ? 0.28 : 0.42;
    const now = performance.now()/1000;
    if(now - lastFootstep > stepInterval){ lastFootstep = now; sfxFootstep(); }
  }

  velocity.y += GRAVITY * dt;
  camera.position.y += velocity.y * dt;
  if(camera.position.y <= 1.7){ camera.position.y = 1.7; velocity.y = 0; onGround = true; }

  camera.rotation.order = 'YXZ';
  camera.rotation.y = yaw;
  camera.rotation.x = pitch;

  sendMove();
}
function collides(x,z){
  const r = 0.35;
  const box = new THREE.Box3(new THREE.Vector3(x-r,0,z-r), new THREE.Vector3(x+r,3,z+r));
  for(const ob of obstacles){ if(ob.intersectsBox(box)) return true; }
  return false;
}

/* ===================== SHOOTING ===================== */
const raycaster = new THREE.Raycaster();
function fire(){
  if(!alive || roundOver || fireTimer>0) return;
  fireTimer = FIRE_COOLDOWN;
  updateAmmoUI();
  sfxGunshot(1);

  muzzleFlash.intensity = 3;
  setTimeout(()=>{ muzzleFlash.intensity = 0; }, 60);
  gunGroup.position.z += 0.05;
  setTimeout(()=>{ gunGroup.position.z -= 0.05; }, 60);

  const dir = new THREE.Vector3();
  camera.getWorldDirection(dir);
  raycaster.set(camera.position, dir);

  // Find the nearest obstacle (cover) the ray would hit first — anything behind it is protected.
  let obstacleDist = Infinity;
  for(const ob of obstacles){
    const hit = raycaster.ray.intersectBox(ob, new THREE.Vector3());
    if(hit){
      const d = camera.position.distanceTo(hit);
      if(d < obstacleDist) obstacleDist = d;
    }
  }

  let hitTargetId = null, hitDmg = 0, closestDist = Infinity;
  for(const [id, rp] of remotePlayers){
    if(!rp.group.visible) continue;
    const box = new THREE.Box3().setFromObject(rp.group);
    const hit = raycaster.ray.intersectBox(box, new THREE.Vector3());
    if(hit){
      const dist = camera.position.distanceTo(hit);
      if(dist >= obstacleDist) continue; // blocked by cover — no damage, shot just hits the obstacle
      if(dist < closestDist){
        closestDist = dist;
        hitTargetId = id;
        const headBox = new THREE.Box3().setFromObject(rp.headMesh);
        hitDmg = raycaster.ray.intersectBox(headBox, new THREE.Vector3()) ? HEADSHOT_DMG : BODYSHOT_DMG;
      }
    }
  }
  sendShoot(camera.position.x,camera.position.y,camera.position.z, dir.x,dir.y,dir.z);
  if(hitTargetId){ sendHit(hitTargetId, hitDmg); showHitmarker(); }
}
function showHitmarker(){
  sfxHitmarker();
  const c = document.getElementById('crosshair');
  c.classList.add('hitmarker');
  setTimeout(()=>c.classList.remove('hitmarker'), 120);
}
function flashHitmarkerOnMe(){
  sfxTakeDamage();
  if(navigator.vibrate) navigator.vibrate(60);
  document.body.style.transition='background-color .1s';
  document.body.style.backgroundColor = 'rgba(200,20,20,0.25)';
  setTimeout(()=> document.body.style.backgroundColor = '', 120);
}

/* ===================== DEATH / RESPAWN ===================== */
function onLocalDeath(){
  alive = false;
  sfxDeath();
  document.getElementById('deathScreen').style.display = 'flex';
  let t = 3;
  document.getElementById('respawnTimer').textContent = t;
  const iv = setInterval(()=>{
    t--; document.getElementById('respawnTimer').textContent = Math.max(t,0);
    if(t<=0) clearInterval(iv);
  }, 1000);
}

/* ===================== MATCH TIMER / RESULTS ===================== */
function updateMatchTimer(){
  const el = document.getElementById('matchTimer');
  if(!el) return;
  if(matchUnlimited){ el.textContent = '∞'; el.classList.remove('low'); return; }
  if(!matchEndTime){ el.textContent = '--:--'; return; }
  const msLeft = Math.max(0, matchEndTime - Date.now());
  const s = Math.ceil(msLeft/1000);
  const m = Math.floor(s/60), sec = s%60;
  el.textContent = `${m}:${String(sec).padStart(2,'0')}`;
  el.classList.toggle('low', s <= 10 && s > 0);
}
function showResults(leaderboard){
  roundOver = true;
  const box = document.getElementById('resultsList');
  const winner = leaderboard[0];
  document.getElementById('winnerLine').textContent = winner
    ? `🏆 ${winner.name} wins with ${winner.kills} kills`
    : 'Round over';
  box.innerHTML = leaderboard.map((p, i) => `
    <div class="resultRow ${i===0?'first':''}">
      <div class="resultRank">${i+1}</div>
      <div class="resultName">${escapeHtml(p.name)}</div>
      <div class="resultStats">${p.kills}K / ${p.deaths}D / ${p.damageDealt} dmg</div>
    </div>
  `).join('') || '<p style="text-align:center; opacity:0.6; font-size:12px;">No players.</p>';
  document.getElementById('results').style.display = 'flex';
}
function escapeHtml(s){ return String(s).replace(/[&<>"']/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }

/* ===================== HUD HELPERS ===================== */
function updateHealthUI(){
  document.getElementById('healthFill').style.width = Math.max(0,health) + '%';
  document.getElementById('healthNum').textContent = Math.max(0,health) + ' HP';
}
function updateAmmoUI(){
  document.getElementById('ammoNum').textContent = '∞';
  document.getElementById('ammoSub').textContent = 'unlimited ammo';
}
function updatePlayerCount(){
  document.getElementById('playerCount').textContent = remotePlayers.size + 1;
}
function addKillfeed(text){
  const feed = document.getElementById('killfeed');
  const row = document.createElement('div');
  row.className = 'killrow';
  row.textContent = text;
  feed.appendChild(row);
  setTimeout(()=>row.remove(), 4500);
  while(feed.children.length > 5) feed.removeChild(feed.firstChild);
}
function addChat(name, text){
  const box = document.getElementById('chatBox');
  const row = document.createElement('div');
  row.className = 'chatline';
  row.textContent = `${name}: ${text}`;
  box.appendChild(row);
  setTimeout(()=>row.remove(), 6000);
}

/* ===================== MAIN LOOP ===================== */
function animate(){
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);
  if(fireTimer>0) fireTimer -= dt;

  // Smooth camera rotation toward the latest input target — decouples raw input
  // events (which can arrive irregularly, especially touch) from what's rendered.
  const rotSmooth = Math.min(1, dt * 22);
  yaw += (yawTarget - yaw) * rotSmooth;
  pitch += (pitchTarget - pitch) * rotSmooth;

  updateMovement(dt);
  updateMatchTimer();

  for(const [id, rp] of remotePlayers){
    rp.group.position.lerp(rp.targetPos, Math.min(1, dt*12));
    rp.group.rotation.y = rp.targetYaw !== undefined ? lerpAngle(rp.group.rotation.y, rp.targetYaw, dt*10) : rp.group.rotation.y;
  }

  renderer.render(scene, camera);
}
function lerpAngle(a,b,t){
  let diff = ((b-a+Math.PI)%(Math.PI*2))-Math.PI;
  return a + diff*t;
}

updateHealthUI();
updateAmmoUI();
