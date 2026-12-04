import * as THREE from './vendor/three.module.min.js';
import { createFootballer } from './football-player.js?v=3';

export function mountFootballGame(root) {
  const viewport = root.querySelector('[data-pitch]');
  const status = root.querySelector('[data-game-status]');
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  } catch {
    status.textContent = 'The 3D pitch needs WebGL.';
    return;
  }

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#0b211b');
  scene.fog = new THREE.Fog('#0b211b', 25, 56);
  const camera = new THREE.OrthographicCamera(-13, 13, 7.4, -7.4, 0.1, 95);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.18;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.domElement.setAttribute('aria-hidden', 'true');
  viewport.prepend(renderer.domElement);
  viewport.querySelector('img')?.setAttribute('hidden', '');

  scene.add(new THREE.HemisphereLight('#e5f8fb', '#477548', 1.58));
  const key = new THREE.DirectionalLight('#fff4e2', 2.65);
  key.position.set(-7, 13, 7);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  Object.assign(key.shadow.camera, {left:-17, right:17, top:13, bottom:-13, near:0.5, far:43});
  key.shadow.normalBias = 0.025;
  key.shadow.bias = -0.0005;
  scene.add(key);
  const rim = new THREE.DirectionalLight('#a7e9ff', 2.1);
  rim.position.set(9, 8, -11);
  scene.add(rim);

  const material = color => new THREE.MeshStandardMaterial({ color, roughness: 0.8 });
  const paint = new THREE.MeshBasicMaterial({ color: '#c0e5ba' });
  const field = {length:30, width:17, lineX:13.4, lineZ:7.5};
  const turfCanvas = document.createElement('canvas');
  turfCanvas.width = 1024;
  turfCanvas.height = 1024;
  const turfContext = turfCanvas.getContext('2d');
  const turfPixels = turfContext.createImageData(1024, 1024);
  let noise = 2451;
  for (let i = 0; i < turfPixels.data.length; i += 4) {
    noise = (Math.imul(1664525, noise) + 1013904223) >>> 0;
    const blade = (noise >>> 25) - 64;
    turfPixels.data[i] = 108 + blade * 0.53;
    turfPixels.data[i+1] = 141 + blade * 0.75;
    turfPixels.data[i+2] = 98 + blade * 0.46;
    turfPixels.data[i+3] = 255;
  }
  turfContext.putImageData(turfPixels, 0, 0);
  const turf = new THREE.CanvasTexture(turfCanvas);
  turf.colorSpace = THREE.SRGBColorSpace;
  turf.wrapS = turf.wrapT = THREE.RepeatWrapping;
  turf.repeat.set(1.6, 4);
  turf.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const grass = ['#428153','#376e48'].map(color => new THREE.MeshStandardMaterial({color, map:turf, roughness:0.97}));
  const white = material('#f0f4eb');
  const dark = material('#14252c');

  function mesh(parent, geometry, surface, x, y, z) {
    const object = new THREE.Mesh(geometry, surface);
    object.position.set(x, y, z);
    parent.add(object);
    return object;
  }

  function box(parent, surface, width, height, depth, x, y, z) {
    return mesh(parent, new THREE.BoxGeometry(width, height, depth), surface, x, y, z);
  }

  function group(parent, x, y, z) {
    const object = new THREE.Group();
    object.position.set(x, y, z);
    parent.add(object);
    return object;
  }

  function ellipse(parent, surface, rx, ry, rz, x, y, z) {
    const object = mesh(parent, new THREE.SphereGeometry(1, 14, 10), surface, x, y, z);
    object.scale.set(rx, ry, rz);
    return object;
  }

  function line(parent, points, color, opacity = 1) {
    const geometry = new THREE.BufferGeometry().setFromPoints(points.map(p => new THREE.Vector3(...p)));
    parent.add(new THREE.Line(geometry, new THREE.LineBasicMaterial({ color, opacity, transparent: opacity < 1 })));
  }

  for (let i = 0; i < 12; i++) {
    const bandWidth = field.length / 12;
    const band = mesh(scene, new THREE.PlaneGeometry(bandWidth, field.width), grass[i % 2],
      (i - 5.5) * bandWidth, 0, 0);
    band.rotation.x = -Math.PI / 2;
    band.receiveShadow = true;
  }
  for (const z of [-field.lineZ, field.lineZ]) box(scene, paint, field.lineX * 2, 0.012, 0.047, 0, 0.001, z);
  for (const x of [-field.lineX, 0, field.lineX]) box(scene, paint, 0.047, 0.012, field.lineZ * 2, x, 0.001, 0);
  const circle = mesh(scene, new THREE.RingGeometry(1.72, 1.765, 72), paint, 0, 0.012, 0);
  circle.rotation.x = -Math.PI / 2;
  const centerSpot = mesh(scene, new THREE.CircleGeometry(0.073, 20), paint, 0, 0.013, 0);
  centerSpot.rotation.x = -Math.PI / 2;
  for (const side of [-1, 1]) {
    for (const [depth, halfWidth] of [[4,4], [1.6,2.65]]) {
      for (const z of [-halfWidth, halfWidth]) box(scene, paint, depth, 0.012, 0.042, side * (field.lineX - depth / 2), 0.002, z);
      box(scene, paint, 0.042, 0.012, halfWidth * 2, side * (field.lineX - depth), 0.002, 0);
    }
  }

  const stand = material('#16322c');
  const standTrim = material('#265448');
  for (let step = 0; step < 4; step++) {
    const z = -9.2 - step * 0.82;
    box(scene, stand, 35, 0.38, 0.84, 0, step * 0.38, z);
    box(scene, standTrim, 35, 0.025, 0.035, 0, step * 0.38 + 0.21, z + 0.25);
  }
  const lamp = new THREE.MeshBasicMaterial({ color: '#b8f9cd' });
  for (const x of [-13.8, -5.1, 5.1, 13.8]) {
    box(scene, standTrim, 0.09, 5, 0.09, x, 2.5, -11.8);
    box(scene, lamp, 0.94, 0.105, 0.22, x, 5, -11.8);
  }

  const goalX = field.lineX;
  const goalHeight = 2.44;
  const goalHalfWidth = 2.14;
  const netDepth = 1.18;
  for (const z of [-goalHalfWidth, goalHalfWidth]) {
    box(scene, white, 0.07, goalHeight, 0.07, goalX, goalHeight / 2, z);
    box(scene, white, netDepth, 0.045, 0.045, goalX + netDepth / 2, 0.025, z);
  }
  box(scene, white, 0.07, 0.07, goalHalfWidth * 2 + 0.07, goalX, goalHeight, 0);
  const net = group(scene, goalX, 0, 0);
  for (let i = 0; i <= 12; i++) {
    const z = -goalHalfWidth + i * goalHalfWidth / 6;
    line(net, [[0, goalHeight, z], [netDepth, goalHeight * 0.79, z], [netDepth, 0, z]], '#bce9d2', 0.39);
  }
  for (let i = 0; i <= 8; i++) {
    const y = i * goalHeight * 0.79 / 8;
    line(net, [[0, y * 1.26, -goalHalfWidth], [netDepth, y, -goalHalfWidth], [netDepth, y, goalHalfWidth], [0, y * 1.26, goalHalfWidth]], '#bce9d2', 0.39);
  }

  const player = group(scene, 0, 0, 0);
  player.name = "footballer";
  const {hips, chest, head, limbs, restHipHeight} = createFootballer(player);

  // ── GOALKEEPER ──────────────────────────────────────────────────────────────
  const gkMat  = c => new THREE.MeshStandardMaterial({color:c, roughness:0.82});
  const gkSkin = gkMat('#c68642');
  const gkKit  = gkMat('#e8a800'); // bright yellow GK jersey
  const gkShort= gkMat('#1a1a2e');
  const gkGlove= gkMat('#f5f5f5');
  const gkBoot = gkMat('#111111');
  const gkHair = gkMat('#111111');

  function gkPart(parent, mat, sx, sy, sz, x, y, z) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(1,10,8), mat);
    m.scale.set(sx,sy,sz); m.position.set(x,y,z);
    m.castShadow = true; parent.add(m); return m;
  }

  const gk = new THREE.Group();
  gk.name = 'goalkeeper';
  scene.add(gk);
  gk.position.set(goalX - 0.55, 0, 0);
  gk.rotation.y = -Math.PI / 2; // face toward attacker

  // body parts
  const gkTorso = gkPart(gk, gkKit,   0.19,0.26,0.17,  0, 1.12, 0);
  const gkHips2 = gkPart(gk, gkShort, 0.17,0.13,0.17,  0, 0.80, 0);
  const gkHead2 = gkPart(gk, gkSkin,  0.14,0.15,0.14,  0, 1.55, 0);
  gkPart(gkHead2, gkHair, 0.145,0.065,0.145, 0, 0.09, 0); // hair cap

  // legs
  for (const side of [-1,1]) {
    const thigh = gkPart(gk, gkShort, 0.085,0.21,0.085, side*0.085, 0.57, 0);
    gkPart(gk, gkSkin,  0.075,0.21,0.075, side*0.085, 0.27, 0);  // shin
    gkPart(gk, gkBoot,  0.082,0.055,0.17, side*0.085, 0.052, 0.045); // boot
  }

  // arms (spread wide ready for save)
  const gkArmAngle = Math.PI * 0.38;
  for (const side of [-1,1]) {
    const arm = new THREE.Group();
    arm.position.set(side*0.21, 1.22, 0);
    arm.rotation.z = side * gkArmAngle;
    gk.add(arm);
    gkPart(arm, gkKit,   0.075,0.19,0.075, 0, 0.19, 0); // upper
    gkPart(arm, gkKit,   0.065,0.17,0.065, 0, 0.42, 0); // forearm
    gkPart(arm, gkGlove, 0.09, 0.07,0.065, 0, 0.60, 0.015); // glove
  }

  // ── CROWD ───────────────────────────────────────────────────────────────────
  const crowdColors = ['#c0392b','#e67e22','#f1c40f','#2ecc71','#3498db','#9b59b6','#1abc9c','#e74c3c','#f39c12','#ecf0f1','#e91e63','#ff5722'];
  const skinTones   = ['#f5cba7','#c68642','#a0522d','#e8beac','#d4956a','#8d5524'];
  const hairColors  = ['#111111','#3b1f0a','#7b4f2e','#f5c518','#c0392b','#2c2c2c'];
  const crowdFigures = [];
  const crowdGroup   = new THREE.Group();
  scene.add(crowdGroup);

  // shared geometries (reused for all crowd figures)
  const GEO = {
    head:   new THREE.SphereGeometry(1, 10, 8),
    box:    new THREE.BoxGeometry(1, 1, 1),
    cyl:    new THREE.CylinderGeometry(1, 1, 1, 8, 1),
    hair:   new THREE.SphereGeometry(1, 8, 6),
  };
  function mkMat(color, roughness=0.85){
    return new THREE.MeshStandardMaterial({color, roughness});
  }
  function addMesh(parent, geo, mat, px, py, pz, sx, sy, sz, rx=0, ry=0, rz=0){
    const m = new THREE.Mesh(geo, mat);
    m.scale.set(sx,sy,sz); m.position.set(px,py,pz); m.rotation.set(rx,ry,rz);
    parent.add(m); return m;
  }

  function buildCrowdPerson(kitColor, skinColor, hairColor){
    const root     = new THREE.Group();
    const matKit   = mkMat(kitColor);
    const matSkin  = mkMat(skinColor, 0.75);
    const matHair  = mkMat(hairColor, 0.9);
    const matShort = mkMat('#1a1a2e', 0.9);
    const matBoot  = mkMat('#111111', 0.6);

    // ── torso (narrower so arms don't clip)
    addMesh(root, GEO.box, matKit,   0, 0.79, 0, 0.17, 0.23, 0.13);
    // ── pelvis / shorts
    addMesh(root, GEO.box, matShort, 0, 0.61, 0, 0.17, 0.13, 0.13);
    // ── neck
    addMesh(root, GEO.cyl, matSkin,  0, 0.96, 0, 0.05, 0.09, 0.05);

    // ── head group (pivot for nodding)
    const headG = new THREE.Group();
    headG.position.set(0, 1.07, 0);
    root.add(headG);
    addMesh(headG, GEO.head, matSkin, 0,  0,     0, 0.11, 0.115, 0.105);
    addMesh(headG, GEO.hair, matHair, 0,  0.062, 0, 0.113, 0.068, 0.11);
    for(const sx of [-1,1])
      addMesh(headG, GEO.head, mkMat('#1a1a1a',0.3), sx*0.042, 0.018, 0.103, 0.015,0.011,0.007);

    // ── ARMS
    // Pivot is at the SHOULDER TIP (outer edge of torso).
    // The upper-arm cylinder hangs purely DOWNWARD from pivot (y goes negative).
    // This prevents the top half from poking through the torso.
    const armData = [];
    for(const side of [-1,1]){
      // shoulder pivot placed flush with torso edge + a tiny gap
      const shoulder = new THREE.Group();
      shoulder.position.set(side * 0.11, 0.875, 0);
      root.add(shoulder);

      // upper arm: starts at y=0 (pivot) and goes DOWN to y=-0.18
      // We offset the mesh DOWN by half its height so the TOP sits at y=0
      addMesh(shoulder, GEO.cyl, matKit,  0, -0.09, 0, 0.062, 0.18, 0.062);

      // elbow pivot at bottom of upper arm
      const elbowG = new THREE.Group();
      elbowG.position.set(0, -0.185, 0);
      shoulder.add(elbowG);

      // forearm hangs down from elbow
      addMesh(elbowG, GEO.cyl,  matSkin, 0, -0.082, 0, 0.055, 0.164, 0.055);
      // hand at bottom of forearm
      addMesh(elbowG, GEO.head, matSkin, 0, -0.178, 0, 0.056, 0.052, 0.044);

      armData.push({ shoulder, elbowG, side });
    }

    // ── LEGS
    const legData = [];
    for(const side of [-1,1]){
      const hip = new THREE.Group();
      hip.position.set(side * 0.065, 0.595, 0);
      root.add(hip);

      // thigh hangs down from hip pivot
      addMesh(hip, GEO.cyl, matShort, 0, -0.108, 0, 0.078, 0.216, 0.078);

      // knee pivot at base of thigh
      const kneeG = new THREE.Group();
      kneeG.position.set(0, -0.22, 0);
      hip.add(kneeG);

      // shin hangs down from knee
      addMesh(kneeG, GEO.cyl, matSkin, 0, -0.102, 0, 0.068, 0.204, 0.068);
      // boot at base of shin
      addMesh(kneeG, GEO.box, matBoot, 0, -0.228, 0.042, 0.078, 0.042, 0.155);

      legData.push({ hip, kneeG, side });
    }

    // set default rest pose: arms hang straight down
    for(const arm of armData){
      arm.shoulder.rotation.z = arm.side * 0.12; // slight natural outward hang
      arm.elbowG.rotation.z   = 0;
    }

    return { root, headG, armData, legData };
  }

  // special front-row fan who kicks a ball in the stands
  let kickerFan  = null;
  let kickerBall = null;
  let kickerPhase = 0;

  const figuresPerRow = 16;
  for(let row = 0; row < 4; row++){
    const rowZ = -9.5 - row * 0.82;
    const rowY = row * 0.38;
    for(let i = 0; i < figuresPerRow; i++){
      const x    = -13 + (i + 0.5) * (26 / figuresPerRow);
      const kit  = crowdColors[Math.floor(Math.random() * crowdColors.length)];
      const skin = skinTones[Math.floor(Math.random()  * skinTones.length)];
      const hair = hairColors[Math.floor(Math.random() * hairColors.length)];
      const isKicker = (row === 0 && i === Math.floor(figuresPerRow / 2));

      const person = buildCrowdPerson(kit, skin, hair);
      person.root.position.set(x, rowY, rowZ);
      crowdGroup.add(person.root);

      if(isKicker){
        kickerFan = person;
        // mini ball next to kicker fan
        const fb = new THREE.Mesh(new THREE.SphereGeometry(0.07,10,8), white.clone());
        fb.position.set(x + 0.32, rowY + 0.07, rowZ);
        fb.userData.baseY = rowY + 0.07;
        crowdGroup.add(fb);
        kickerBall = fb;
      }

      crowdFigures.push({
        person,
        celebPhase: Math.random() * Math.PI * 2,
        celebSpeed: 4.5 + Math.random() * 3,
        baseY: rowY,
      });
    }
  }

  // GK state
  let gkDive = null;
  let gkCelebrating = false;
  let gkCelebTime   = 0;

  const ball = group(scene, 0, 0.16, 0);
  ball.name = "football";
  mesh(ball, new THREE.SphereGeometry(0.148, 32, 20), white, 0, 0, 0).castShadow = true;
  for (const direction of [[0,1,0],[0,-1,0],[1,0,0],[-1,0,0],[0,0,1],[0,0,-1],[1,1,1],[-1,-1,-1]]) {
    const axis = new THREE.Vector3(...direction).normalize();
    const spot = mesh(ball, new THREE.CircleGeometry(0.049, 5), dark, axis.x * 0.143, axis.y * 0.143, axis.z * 0.143);
    spot.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), axis);
  }
  const shadowSurface = new THREE.MeshBasicMaterial({ color: '#05180e', transparent: true, opacity: 0.42 });
  const ballShadow = ellipse(scene, shadowSurface, 0.14, 0.009, 0.11, 0, 0.012, 0);

  const clamp = THREE.MathUtils.clamp;
  const mix = THREE.MathUtils.lerp;
  const smooth = p => p * p * (3 - 2 * p);
  const yawToGoal = () => Math.atan2(goalX - player.position.x, -player.position.z);
  let stage;
  let stageTime;
  let walkTime;
  let clock = 0;
  let shot;
  let toward = 0;
  let speedX = 0;
  let speedZ = 0;
  let viewWidth = 0;
  let viewHeight = 0;
  let framingX = 0;
  let halfWidth = 14;
  let visible = true;
  let lastFrame;
  let displayed = '';

  function announce(message) {
    if (message !== displayed) {
      status.textContent = message;
      displayed = message;
    }
  }

  function setStage(next) {
    stage = next;
    stageTime = 0;
  }

  function trackBall(yaw, offset, lift = 0) {
    ball.position.set(player.position.x + Math.sin(yaw) * offset, 0.152 + lift, player.position.z + Math.cos(yaw) * offset);
  }

  function reset() {
    player.position.set(-9.6, 0, 1.1);
    speedX = speedZ = 0;
    net.scale.x = 1;
    framingX = 1.6;
    halfWidth = 14.2;
    player.rotation.y = Math.PI / 2;
    walkTime = 0;
    toward = 0;
    shot = null;
    ball.rotation.set(0, 0, 0);
    trackBall(player.rotation.y, 0.77);
    // reset GK
    gk.position.set(goalX - 0.55, 0, 0);
    gk.rotation.set(0, -Math.PI / 2, 0);
    gkDive = null;
    gkCelebrating = false;
    gkCelebTime = 0;
    gk.traverse(c => { if (c.isGroup && c !== gk && Math.abs(c.position.x) > 0.1) c.rotation.z = c.position.x > 0 ? Math.PI * 0.38 : -Math.PI * 0.38; });
    setStage('run');
    announce(motion.matches ? 'Reduced motion' : 'Run-up');
  }

  function beginKick() {
    if (stage !== 'run') return;
    player.rotation.y = yawToGoal();
    setStage('kick');
    announce('Strike');
  }

  function launch() {
    const targetZ = clamp(player.position.z * 0.16, -0.66, 0.66);
    shot = {
      x: ball.position.x, z: ball.position.z,
      end: goalX + 1.04, targetZ,
      duration: clamp((goalX - ball.position.x) / 13.8, 0.32, 1.32)
    };
    setStage('flight');
    announce('Ball flight');
  }

  function pose(speed) {
    const running = stage === 'run' ? speed : 0;
    const wave = Math.sin(walkTime);
    const jump = stage === 'celebrate' ? Math.max(0, Math.sin(stageTime * 7.9)) * 0.24 * Math.max(0, 1 - stageTime / 2.1) : 0;
    let kick = 0;
    let windup = 0;
    if (stage === 'kick') {
      windup = Math.sin(Math.PI * clamp(stageTime / 0.28, 0, 1));
      kick = smooth(clamp((stageTime - 0.19) / 0.14, 0, 1));
    } else if (stage === 'flight') kick = 1 - smooth(clamp(stageTime / 0.39, 0, 1));
    const cheer = stage === 'celebrate' ? smooth(clamp(stageTime / 0.23, 0, 1)) : 0;
    const pelvisOffset = running * (-0.1 + Math.abs(wave) * 0.025) + jump + Math.sin(clock * 2.8) * 0.008;
    hips.position.y = restHipHeight + pelvisOffset;
    hips.rotation.y = running * wave * 0.07;
    chest.rotation.x = running * 0.16 - windup * 0.085 + kick * 0.16;
    chest.rotation.y = -running * wave * 0.14 + kick * 0.23;
    head.rotation.y = cheer * Math.sin(stageTime * 3.2) * 0.24;
    head.rotation.x = -0.07 * running - 0.12 * cheer;
    for (const limb of limbs) {
      const stride = ((walkTime / (2 * Math.PI)) + (limb.side > 0 ? 0.5 : 0)) % 1;
      const swing = clamp((stride - 0.59) / 0.41, 0, 1);
      const forward = running * (stride <= 0.59 ? mix(0.43, -0.43, stride / 0.59) : mix(-0.43, 0.43, smooth(swing)));
      const lift = running * Math.sin(swing * Math.PI) * 0.26;
      const down = limb.hipHeight - limb.ankleHeight + pelvisOffset - lift - jump;
      const reach = clamp(Math.hypot(forward, down), 0.16, limb.upperLength + limb.lowerLength - 0.001);
      const upper = limb.upperLength;
      const lower = limb.lowerLength;
      const knee = Math.acos(clamp((reach * reach - upper * upper - lower * lower) / (2 * upper * lower), -1, 1));
      const hip = Math.atan2(forward, down) + Math.acos(clamp((upper * upper + reach * reach - lower * lower) / (2 * upper * reach), -1, 1));
      limb.thigh.rotation.x = limb.upperRest - hip;
      limb.shin.rotation.x = knee + limb.lowerRest - limb.upperRest;
      limb.thigh.rotation.z = -limb.side * (0.09 + windup * 0.06);
      limb.shin.rotation.z = -limb.side * 0.051;
      if (limb.side === 1) {
        limb.thigh.rotation.x += 0.92 * windup - 1.37 * kick;
        limb.shin.rotation.x += 1.02 * windup - 0.38 * kick;
      }
      limb.foot.rotation.x = -limb.thigh.rotation.x - limb.shin.rotation.x + running * Math.sin(swing * Math.PI) * 0.22;
      const armSwing = Math.cos(stride * Math.PI * 2);
      // During celebration: arms raise cleanly without over-stretching the skinned mesh
      const cheerRaiseX = cheer * (1.15 + Math.sin(stageTime * 9.0 + limb.side) * 0.14);
      const cheerSplayZ = cheer * 0.28; // only a small outward splay — no "wings"
      limb.arm.rotation.x = running * armSwing * 0.61 - kick * limb.side * 0.45 - cheerRaiseX;
      limb.arm.rotation.z = limb.side * (-0.46 + windup * 0.62 + kick * 0.37 + cheerSplayZ);
      limb.forearm.rotation.x = 0.29 - running * 0.59 - cheer * 0.42;
      limb.hand.rotation.x = -0.13 * running - 0.28 * cheer;
    }
  }

  function advance(dt) {
    stageTime += dt;
    clock += dt;
    if (stage === 'run') {
      const dx = Math.min(5.45, Math.max(2.25, (-0.8 - player.position.x) * 1.75));
      const dz = -Math.max(0, player.position.z - 0.18) * 0.68;
      const acceleration = 1 - Math.exp(-dt * 10);
      speedX = mix(speedX, dx, acceleration);
      speedZ = mix(speedZ, dz, acceleration);
      const speed = Math.hypot(speedX, speedZ);
      if (speed > 0.02) {
        const target = Math.atan2(speedX, speedZ);
        const diff = Math.atan2(Math.sin(target - player.rotation.y), Math.cos(target - player.rotation.y));
        player.rotation.y += diff * (1 - Math.exp(-dt * 12));
        player.position.x = clamp(player.position.x + speedX * dt, -12, 10.4);
        player.position.z = clamp(player.position.z + speedZ * dt, -6.2, 6.2);
        walkTime += dt * (5 + Math.min(speed, 5.45) * 1.82);
      }
      toward = mix(toward, Math.min(1, speed / 4.9), 1 - Math.exp(-dt * 12));
      const offset = 0.69 + Math.sin(walkTime * 2 - 0.8) * toward * 0.21;
      const previousX = ball.position.x;
      const previousZ = ball.position.z;
      ball.position.x = mix(previousX, player.position.x + Math.sin(player.rotation.y) * offset, 1 - Math.exp(-dt * 26));
      ball.position.z = mix(previousZ, player.position.z + Math.cos(player.rotation.y) * offset, 1 - Math.exp(-dt * 26));
      ball.rotation.z -= (ball.position.x - previousX) / 0.148;
      ball.rotation.x += (ball.position.z - previousZ) / 0.148;
      if (player.position.x >= -1.7) beginKick();

      // GK sway while waiting
      if (!gkDive && !gkCelebrating) {
        gk.position.z = Math.sin(clock * 1.4) * 0.9;
        gk.position.y = Math.abs(Math.sin(clock * 2.8)) * 0.04;
      }
    } else if (stage === 'kick' && stageTime >= 0.33) {
      launch();
    } else if (stage === 'flight') {
      const t = clamp(stageTime / shot.duration, 0, 1);
      ball.position.set(mix(shot.x, shot.end, t), 0.15 + Math.sin(Math.PI * t) * 1.04 + t * 0.62, mix(shot.z, shot.targetZ, t));
      ball.rotation.z -= dt * 17;

      // GK dive attempt
      if (!gkDive && t > 0.35) {
        const diveDir = shot.targetZ > 0 ? 1 : (shot.targetZ < 0 ? -1 : 0);
        // GK dives wrong ~50% of time (dramatic near misses)
        const guessRight = Math.random() > 0.5;
        gkDive = { dir: guessRight ? diveDir : -diveDir, t: 0 };
      }

      if (gkDive) {
        gkDive.t = clamp(gkDive.t + dt * 2.8, 0, 1);
        const dp = smooth(gkDive.t);
        gk.position.z = dp * gkDive.dir * 1.6;
        gk.position.y = Math.sin(dp * Math.PI) * 0.55;
        gk.rotation.z = dp * gkDive.dir * -0.9;
        // arms reach on dive
        gk.traverse(c => { if (c.isGroup && c !== gk) c.rotation.z = c.position.x > 0 ? 0.9 * gkDive.dir * dp : -0.9 * gkDive.dir * dp; });
      }

      if (t >= 1) {
        setStage('celebrate');
        announce('Goal!');
        gkCelebrating = false;
        gkCelebTime = 0;
      }
    } else if (stage === 'celebrate') {
      const impact = Math.max(0, 1 - stageTime * 2.6);
      net.scale.x = 1 + Math.sin(stageTime * 24) * impact * 0.21;
      ball.position.y = mix(0.77, 0.152, smooth(clamp(stageTime / 0.44, 0, 1)));
      player.rotation.y *= Math.max(0, 1 - dt * 3.9);

      // GK slumps after conceding
      gkCelebTime += dt;
      if (!gkCelebrating) {
        // GK stands up slowly after dive
        gk.position.y = mix(gk.position.y, 0, 1 - Math.exp(-dt * 1.5));
        gk.position.z = mix(gk.position.z, shot ? shot.targetZ : 0, 1 - Math.exp(-dt * 1.2));
        gk.rotation.z = mix(gk.rotation.z, 0, 1 - Math.exp(-dt * 1.5));
        // hands on knees pose
        gk.traverse(c => { if (c.isGroup && c !== gk && Math.abs(c.position.x) > 0.1) c.rotation.z = c.position.x > 0 ? 1.1 : -1.1; });
      }

      // Crowd celebration — arms raise UP (rotation.x negative = forward/up)
      for (const fig of crowdFigures) {
        fig.celebPhase += dt * fig.celebSpeed;
        const wave = Math.abs(Math.sin(fig.celebPhase));
        const p = fig.person;

        // raise both arms straight UP by rotating shoulder backward on X axis
        for (const arm of p.armData) {
          arm.shoulder.rotation.x = mix(arm.shoulder.rotation.x, -Math.PI * 0.78 * wave, 0.18);
          arm.shoulder.rotation.z = mix(arm.shoulder.rotation.z, arm.side * 0.12, 0.12); // keep slight outward, no wings
          arm.elbowG.rotation.x   = mix(arm.elbowG.rotation.x, -0.3 * wave, 0.18); // slight elbow curve
          arm.elbowG.rotation.z   = 0;
        }
        // whole figure jumps
        p.root.position.y = fig.baseY + wave * 0.13;
        // head tilts back when arms are up
        p.headG.rotation.x = mix(p.headG.rotation.x, -0.25 * wave, 0.15);
        p.headG.rotation.y = Math.sin(fig.celebPhase * 0.7) * 0.25;
      }

      // kicker fan: proper kick cycle with correct arm/leg coordination
      if (kickerFan) {
        kickerPhase += dt * 3.0;
        const kw  = Math.sin(kickerPhase);
        const kw2 = Math.sin(kickerPhase + Math.PI); // opposite phase

        // right leg (index 0 = side -1, index 1 = side 1) — check sides
        const kickLeg  = kickerFan.legData.find(l => l.side === 1)  || kickerFan.legData[0];
        const standLeg = kickerFan.legData.find(l => l.side === -1) || kickerFan.legData[1];
        const kickArm  = kickerFan.armData.find(a => a.side === -1) || kickerFan.armData[0]; // opposite arm swings forward

        // kick leg: hip swings forward then back; knee bends on backswing
        kickLeg.hip.rotation.x   = kw * 1.1;                         // forward/back swing
        kickLeg.kneeG.rotation.x = Math.max(0, -kw) * 1.4;          // knee bends only on backswing

        // stand leg stays straight
        standLeg.hip.rotation.x   = mix(standLeg.hip.rotation.x, 0, 0.1);
        standLeg.kneeG.rotation.x = mix(standLeg.kneeG.rotation.x, 0, 0.1);

        // opposite arm swings forward with kick for balance
        kickArm.shoulder.rotation.x = mix(kickArm.shoulder.rotation.x, kw2 * 0.6, 0.15);
        kickArm.shoulder.rotation.z = mix(kickArm.shoulder.rotation.z, kickArm.side * 0.12, 0.1);
        kickArm.elbowG.rotation.x   = mix(kickArm.elbowG.rotation.x, 0.3, 0.1);

        // other arm stays relaxed
        const relaxArm = kickerFan.armData.find(a => a.side !== kickArm.side) || kickerFan.armData[1];
        relaxArm.shoulder.rotation.x = mix(relaxArm.shoulder.rotation.x, 0, 0.1);
        relaxArm.shoulder.rotation.z = mix(relaxArm.shoulder.rotation.z, relaxArm.side * 0.12, 0.1);

        // mini ball bounces when foot is at lowest (kw near -1 = foot forward = contact point)
        if (kickerBall) {
          const ballBounce = Math.max(0, -kw) * 0.22;
          kickerBall.position.y = mix(kickerBall.position.y, kickerBall.userData.baseY + ballBounce, 0.2);
        }
      }

      if (stageTime >= 2.28) reset();
    }
    pose(toward);
    ballShadow.position.set(ball.position.x, 0.012, ball.position.z);
    ballShadow.material.opacity = mix(0.46, 0.15, clamp(ball.position.y / 1.4, 0, 1));

    // ── kicker fan animates ALWAYS (not just celebration)
    kickerPhase += dt * 1.8;
    if (kickerFan && stage !== 'celebrate') {
      const kw = Math.sin(kickerPhase);
      const kickLeg  = kickerFan.legData.find(l => l.side === 1)  || kickerFan.legData[0];
      const standLeg = kickerFan.legData.find(l => l.side === -1) || kickerFan.legData[1];
      const kickArm  = kickerFan.armData.find(a => a.side === -1) || kickerFan.armData[0];

      kickLeg.hip.rotation.x   = mix(kickLeg.hip.rotation.x,   kw * 0.95, 0.14);
      kickLeg.kneeG.rotation.x = mix(kickLeg.kneeG.rotation.x, Math.max(0,-kw)*1.2, 0.14);
      standLeg.hip.rotation.x   = mix(standLeg.hip.rotation.x,   0, 0.08);
      standLeg.kneeG.rotation.x = mix(standLeg.kneeG.rotation.x, 0, 0.08);
      kickArm.shoulder.rotation.x = mix(kickArm.shoulder.rotation.x, Math.sin(kickerPhase + Math.PI)*0.5, 0.12);
      kickArm.shoulder.rotation.z = mix(kickArm.shoulder.rotation.z, kickArm.side * 0.12, 0.08);

      if (kickerBall) kickerBall.position.y = mix(kickerBall.position.y, kickerBall.userData.baseY + Math.max(0,-kw)*0.18, 0.18);
    }

    // ── idle crowd (not celebrating): arms hang naturally at sides, no wings
    if (stage !== 'celebrate') {
      for (const fig of crowdFigures) {
        const p = fig.person;
        fig.celebPhase += dt * 0.5;
        const idleSway = Math.sin(fig.celebPhase) * 0.04;
        for (const arm of p.armData) {
          // arms hang DOWN: rotation.x = 0, rotation.z = slight outward only
          arm.shoulder.rotation.x = mix(arm.shoulder.rotation.x, idleSway * arm.side, 0.06);
          arm.shoulder.rotation.z = mix(arm.shoulder.rotation.z, arm.side * 0.12, 0.06);
          arm.elbowG.rotation.x   = mix(arm.elbowG.rotation.x,   0, 0.06);
          arm.elbowG.rotation.z   = mix(arm.elbowG.rotation.z,   0, 0.06);
        }
        p.root.position.y = mix(p.root.position.y, fig.baseY, 0.1);
        p.headG.rotation.x = mix(p.headG.rotation.x, 0, 0.07);
        p.headG.rotation.y = mix(p.headG.rotation.y, 0, 0.07);
      }
    }
  }

  motion.addEventListener('change', () => {
    reset();
    pose(0);
    frameCamera(0);
    renderer.render(scene, camera);
  });

  function frameCamera(dt) {
    if (!viewWidth || !viewHeight) return;
    const celebrating = stage === 'celebrate' && stageTime > 0.45;
    const targetX = celebrating ? player.position.x : (goalX + player.position.x) / 2;
    const targetWidth = celebrating ? 7.8 : Math.max(9, (goalX - player.position.x) * 0.60 + 1.7);
    const tracking = 1 - Math.exp(-dt * 2.8);
    framingX = mix(framingX, targetX, tracking);
    halfWidth = mix(halfWidth, targetWidth, tracking);
    const halfHeight = halfWidth * viewHeight / viewWidth;
    Object.assign(camera, {left:-halfWidth, right:halfWidth, top:halfHeight, bottom:-halfHeight});
    camera.position.set(framingX + 2.3, 8.25, 15);
    camera.lookAt(framingX, celebrating ? 1.13 : 0.9, 0);
    camera.updateProjectionMatrix();
  }

  const hardwareLimit = renderer.capabilities.maxTextureSize;
  function resize() {
    const { width, height } = viewport.getBoundingClientRect();
    if (!width || !height) return;
    viewWidth = width;
    viewHeight = height;
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2.25, hardwareLimit / Math.max(width, height)));
    renderer.setSize(width, height, false);
    frameCamera(0);
    renderer.render(scene, camera);
  }

  new ResizeObserver(resize).observe(viewport);
  new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; }).observe(viewport);
  reset();
  pose(0);
  resize();
  renderer.setAnimationLoop(time => {
    const dt = Math.max(0, Math.min(0.05, (time - (lastFrame ?? time)) / 1000));
    lastFrame = time;
    if (!visible || motion.matches) return;
    advance(dt);
    frameCamera(dt);
    renderer.render(scene, camera);
  });
}

const game = document.querySelector('[data-football-game]');
if (game) mountFootballGame(game);
