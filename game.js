/* ============================================================================
   SUBWAY SPRINT — a 3D endless runner built with Three.js (ES modules, CDN only)
   No external assets: every mesh, texture and sound is generated at runtime.
   ============================================================================ */

import * as THREE from 'three';

const FIREBASE_CONFIG = {
  apiKey: "AIzaSyDlqb1yLfrIof-fAklOiPmeOww5SwQLBkc",
  authDomain: "subway-sprint.firebaseapp.com",
  databaseURL: "https://subway-sprint-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: "subway-sprint",
  storageBucket: "subway-sprint.firebasestorage.app",
  messagingSenderId: "327074808753",
  appId: "1:327074808753:web:b13f335173372072f4b390",
  measurementId: "G-2NMG8BCX2P"
};

let FB = null;
let selfId = localStorage.getItem('subwaySprint.pid') || ('p-' + Math.random().toString(36).slice(2, 10));
localStorage.setItem('subwaySprint.pid', selfId);

async function loadNet() {
  if (FB) return true;
  try {
    const appMod = await import('https://www.gstatic.com/firebasejs/10.12.5/firebase-app.js');
    const dbMod = await import('https://www.gstatic.com/firebasejs/10.12.5/firebase-database.js');
    const app = appMod.initializeApp(FIREBASE_CONFIG);
    const db = dbMod.getDatabase(app);
    FB = { ...dbMod, db };
    return true;
  } catch (e) {
    console.warn('Multiplayer unavailable:', e);
    return false;
  }
}

/* ============================================================
   1. CONFIGURATION
   ============================================================ */

const CFG = {
  laneX: [-2.7, 0, 2.7],
  spawnZ: -185,
  despawnZ: 18,
  trainW: 2.32,
  trainH: 2.6,
  trainLen: 17,
  rampLen: 9,
  gravity: -58,
  jumpV: 16.2,
  jumpBoostV: 24.6,
  rollTime: 0.52,
  standH: 2.0,
  rollH: 0.9,
  baseSpeed: 14.5,
  maxSpeed: 30,
  rampDistance: 2200,
  coinValue: 5,
  magnetDur: 10,
  boostDur: 11,
  magnetRadius: 11,
};

const POWER_META = {
  magnet: { name: 'COIN MAGNET', color: '#ff5d8f', icon: '◎' },
  boost: { name: 'SUPER JUMP', color: '#7bff9e', icon: '↑' },
};

const LANE = CFG.laneX;

/* ============================================================
   2. SMALL HELPERS
   ============================================================ */

function makeRng(seed) {
  let t = (seed >>> 0) || 1;
  return function () {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), t | 1);
    r ^= r + Math.imul(r ^ (r >>> 7), r | 61);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

let gameRng = Math.random;
const rand = (a = 0, b = 1) => a + gameRng() * (b - a);
const randInt = (a, b) => Math.floor(rand(a, b + 1));
const pick = (arr) => arr[Math.floor(gameRng() * arr.length)];
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const dampV = (v, target, lambda, dt) => lerp(v, target, 1 - Math.exp(-lambda * dt));

function shuffled(n) {
  const a = [];
  for (let i = 0; i < n; i++) a.push(i);
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(gameRng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function store(key, value) {
  try {
    localStorage.setItem('subwaySprint.' + key, String(value));
  } catch (e) { /* private mode */ }
}

function load(key, fallback) {
  try {
    const v = localStorage.getItem('subwaySprint.' + key);
    return v === null ? fallback : v;
  } catch (e) {
    return fallback;
  }
}

/* ============================================================
   3. SYNTHESIZED AUDIO (Web Audio API — zero asset files)
   ============================================================ */

const Sound = {
  ctx: null,
  master: null,
  muted: false,
  coinStreak: 0,
  lastCoinAt: 0,
  noiseBuf: null,

  init() {
    if (this.ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.5;
      this.master.connect(this.ctx.destination);

      // Warm up the graph (iOS requires a source to start after a gesture)
      const b = this.ctx.createBuffer(1, 1, this.ctx.sampleRate);
      const s = this.ctx.createBufferSource();
      s.buffer = b;
      s.connect(this.master);
      s.start(0);
    } catch (e) {
      this.ctx = null;
    }
  },

  resume() {
    if (this.ctx && this.ctx.state !== 'running') this.ctx.resume().catch(() => {});
  },

  setMuted(m) {
    this.muted = m;
    if (this.master) {
      this.master.gain.cancelScheduledValues(this.ctx.currentTime);
      this.master.gain.setTargetAtTime(m ? 0 : 0.5, this.ctx.currentTime, 0.02);
    }
  },

  tone(freq, dur, opts = {}) {
    if (!this.ctx || this.muted) return;
    const { type = 'sine', vol = 0.22, to = null, delay = 0 } = opts;
    const t0 = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, freq), t0);
    if (to) osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), t0 + dur);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(vol, t0 + 0.014);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(gain).connect(this.master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.03);
  },

  noise(dur, opts = {}) {
    if (!this.ctx || this.muted) return;
    const { vol = 0.3, freq = 900, q = 0.9, delay = 0, type = 'lowpass' } = opts;
    if (!this.noiseBuf) {
      const len = Math.floor(this.ctx.sampleRate * 1.2);
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      this.noiseBuf = buf;
    }
    const t0 = this.ctx.currentTime + delay;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const filt = this.ctx.createBiquadFilter();
    filt.type = type;
    filt.frequency.setValueAtTime(freq, t0);
    filt.frequency.exponentialRampToValueAtTime(Math.max(40, freq * 0.25), t0 + dur);
    filt.Q.value = q;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(vol, t0 + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(filt).connect(gain).connect(this.master);
    src.start(t0);
    src.stop(t0 + dur + 0.02);
  },

  coin() {
    const now = performance.now();
    if (now - this.lastCoinAt > 700) this.coinStreak = 0;
    this.lastCoinAt = now;
    const step = Math.min(this.coinStreak, 10);
    this.coinStreak++;
    const base = 990 * Math.pow(1.0595, step);
    this.tone(base, 0.075, { type: 'triangle', vol: 0.16 });
    this.tone(base * 1.5, 0.1, { type: 'sine', vol: 0.1, delay: 0.045 });
  },

  jump() {
    this.tone(300, 0.2, { type: 'sine', to: 720, vol: 0.17 });
  },

  boostJump() {
    this.tone(280, 0.26, { type: 'square', to: 920, vol: 0.1 });
    this.tone(560, 0.26, { type: 'sine', to: 1400, vol: 0.12 });
  },

  roll() {
    this.noise(0.26, { vol: 0.2, freq: 1400 });
    this.tone(420, 0.18, { type: 'sawtooth', to: 120, vol: 0.07 });
  },

  power() {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((n, i) => this.tone(n, 0.16, { type: 'triangle', vol: 0.16, delay: i * 0.07 }));
    this.tone(1046.5, 0.5, { type: 'sine', vol: 0.07, delay: 0.3 });
  },

  crash() {
    this.noise(0.5, { vol: 0.5, freq: 1800, q: 0.6 });
    this.tone(160, 0.5, { type: 'sawtooth', to: 40, vol: 0.28 });
    this.tone(90, 0.7, { type: 'sine', to: 30, vol: 0.3, delay: 0.04 });
  },

  click() {
    this.tone(660, 0.06, { type: 'square', vol: 0.08 });
  },

  milestone() {
    this.tone(880, 0.12, { type: 'triangle', vol: 0.13 });
    this.tone(1320, 0.22, { type: 'triangle', vol: 0.11, delay: 0.1 });
  },
};

/* ============================================================
   4. RENDERER / SCENE
   ============================================================ */

const canvas = document.getElementById('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.18;

const scene = new THREE.Scene();
const FOG_COLOR = 0xcfe9f6;
scene.fog = new THREE.Fog(FOG_COLOR, 46, 168);

const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 500);
const cameraBase = new THREE.Vector3(0, 5.6, 9.2);
const cameraLook = new THREE.Vector3(0, 2.0, -8.0);
camera.position.copy(cameraBase);
camera.lookAt(cameraLook);

const hemi = new THREE.HemisphereLight(0xdff2ff, 0x6d7a5c, 2.0);
scene.add(hemi);

const sunLight = new THREE.DirectionalLight(0xfff2d6, 2.6);
sunLight.position.set(14, 24, 10);
scene.add(sunLight);

const fillLight = new THREE.DirectionalLight(0x9fd8ff, 0.9);
fillLight.position.set(-12, 10, -16);
scene.add(fillLight);

/* ---------- Sky dome + sun sprite ---------- */

(function buildSky() {
  const geo = new THREE.SphereGeometry(340, 24, 16);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      topColor: { value: new THREE.Color(0x2f8ef0) },
      midColor: { value: new THREE.Color(0x8fd6ff) },
      botColor: { value: new THREE.Color(0xdff4ff) },
    },
    vertexShader: `
      varying vec3 vPos;
      void main() {
        vPos = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 topColor;
      uniform vec3 midColor;
      uniform vec3 botColor;
      varying vec3 vPos;
      void main() {
        float h = normalize(vPos).y;
        vec3 c = mix(botColor, midColor, smoothstep(-0.02, 0.25, h));
        c = mix(c, topColor, smoothstep(0.22, 0.8, h));
        gl_FragColor = vec4(c, 1.0);
      }
    `,
  });
  const sky = new THREE.Mesh(geo, mat);
  sky.position.set(0, 0, -40);
  sky.renderOrder = -10;
  scene.add(sky);
})();

(function buildSun() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(64, 64, 4, 64, 64, 64);
  grad.addColorStop(0, 'rgba(255,252,225,1)');
  grad.addColorStop(0.28, 'rgba(255,240,170,0.95)');
  grad.addColorStop(0.55, 'rgba(255,214,120,0.28)');
  grad.addColorStop(1, 'rgba(255,214,120,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
    map: tex, transparent: true, depthWrite: false, fog: false,
  }));
  sprite.scale.set(90, 90, 1);
  sprite.position.set(-95, 92, -250);
  scene.add(sprite);
})();

/* ============================================================
   5. PROCEDURAL TEXTURES
   ============================================================ */

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function makeTrackTexture() {
  const c = makeCanvas(256, 512);
  const g = c.getContext('2d');

  g.fillStyle = '#4a5364';
  g.fillRect(0, 0, 256, 512);

  // Gravel speckle
  for (let i = 0; i < 2400; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 512;
    const r = Math.random() * 1.9 + 0.4;
    const shade = Math.random();
    if (shade < 0.45) g.fillStyle = 'rgba(255,255,255,0.055)';
    else if (shade < 0.8) g.fillStyle = 'rgba(0,0,0,0.10)';
    else g.fillStyle = 'rgba(120,140,170,0.10)';
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  }

  // Sleepers
  for (let i = 0; i < 8; i++) {
    const y = i * 64 + 12;
    g.fillStyle = 'rgba(30,36,48,0.38)';
    g.fillRect(0, y, 256, 15);
    g.fillStyle = 'rgba(255,255,255,0.045)';
    g.fillRect(0, y - 2, 256, 2);
  }

  // Dashed lane dividers
  const laneA = 128 - 34;
  const laneB = 128 + 34;
  g.fillStyle = 'rgba(255,255,255,0.62)';
  for (let i = 0; i < 4; i++) {
    const y = i * 128 + 20;
    g.fillRect(laneA - 2, y, 4, 64);
    g.fillRect(laneB - 2, y, 4, 64);
  }

  // Outer safety lines
  g.fillStyle = 'rgba(255,206,70,0.75)';
  g.fillRect(8, 0, 4, 512);
  g.fillRect(244, 0, 4, 512);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 12);
  tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  return tex;
}

function makeHazardTexture() {
  const c = makeCanvas(128, 64);
  const g = c.getContext('2d');
  g.fillStyle = '#ffb703';
  g.fillRect(0, 0, 128, 64);
  g.fillStyle = '#20263a';
  for (let i = -2; i < 8; i++) {
    g.beginPath();
    g.moveTo(i * 26, 64);
    g.lineTo(i * 26 + 16, 64);
    g.lineTo(i * 26 + 16 + 40, 0);
    g.lineTo(i * 26 + 40, 0);
    g.closePath();
    g.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 1);
  tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  return tex;
}

function makeFacadeTexture() {
  const c = makeCanvas(128, 128);
  const g = c.getContext('2d');
  g.fillStyle = '#eef2f8';
  g.fillRect(0, 0, 128, 128);
  const cols = 4;
  const rows = 5;
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const px = 8 + x * 30;
      const py = 8 + y * 24;
      const lit = Math.random() < 0.35;
      g.fillStyle = lit ? '#ffe6a0' : '#43536e';
      g.fillRect(px, py, 16, 13);
      g.fillStyle = 'rgba(0,0,0,0.18)';
      g.fillRect(px, py + 13, 16, 2);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1.5, 2.5);
  tex.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
  return tex;
}

/* ============================================================
   6. MATERIALS
   ============================================================ */

const trackTex = makeTrackTexture();
const hazardTex = makeHazardTexture();
const facadeTex = makeFacadeTexture();

const MAT = {
  track: new THREE.MeshStandardMaterial({ map: trackTex, roughness: 0.95, metalness: 0.0 }),
  grass: new THREE.MeshStandardMaterial({ color: 0x7ec87f, roughness: 1 }),
  sidewalk: new THREE.MeshStandardMaterial({ color: 0xb9c4cf, roughness: 0.9 }),
  curb: new THREE.MeshStandardMaterial({ color: 0xe8eef5, roughness: 0.8 }),
  metal: new THREE.MeshStandardMaterial({ color: 0x5b6478, roughness: 0.55, metalness: 0.45, flatShading: true }),
  darkMetal: new THREE.MeshStandardMaterial({ color: 0x39414f, roughness: 0.7, metalness: 0.3, flatShading: true }),
  hazard: new THREE.MeshStandardMaterial({ map: hazardTex, roughness: 0.65, metalness: 0.1 }),
  concrete: new THREE.MeshStandardMaterial({ color: 0xd3dbe4, roughness: 0.9, flatShading: true }),
  coin: new THREE.MeshStandardMaterial({
    color: 0xffcf3f, emissive: 0xff9d00, emissiveIntensity: 0.55,
    metalness: 0.45, roughness: 0.28, flatShading: true,
  }),
  glass: new THREE.MeshStandardMaterial({ color: 0x22324d, roughness: 0.25, metalness: 0.3, flatShading: true }),
  ramp: new THREE.MeshStandardMaterial({ color: 0x8b97aa, roughness: 0.8, flatShading: true, side: THREE.DoubleSide }),
  rampStripe: new THREE.MeshStandardMaterial({ map: hazardTex, roughness: 0.7, side: THREE.DoubleSide }),
  skin: new THREE.MeshStandardMaterial({ color: 0xf2b78f, roughness: 0.8, flatShading: true }),
  shirt: new THREE.MeshStandardMaterial({ color: 0xff5a5f, roughness: 0.85, flatShading: true }),
  shirt2: new THREE.MeshStandardMaterial({ color: 0xffe066, roughness: 0.85, flatShading: true }),
  pants: new THREE.MeshStandardMaterial({ color: 0x2f6df6, roughness: 0.9, flatShading: true }),
  shoe: new THREE.MeshStandardMaterial({ color: 0xfff3c4, emissive: 0x9a7a12, emissiveIntensity: 0.25, roughness: 0.6, flatShading: true }),
  cap: new THREE.MeshStandardMaterial({ color: 0x22d3ee, roughness: 0.7, flatShading: true }),
  pack: new THREE.MeshStandardMaterial({ color: 0x7c3aed, roughness: 0.8, flatShading: true }),
  magnet: new THREE.MeshStandardMaterial({ color: 0xff5d8f, emissive: 0xa1002e, emissiveIntensity: 0.55, roughness: 0.35, metalness: 0.3, flatShading: true }),
  magnetTip: new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.4, metalness: 0.6, flatShading: true }),
  boost: new THREE.MeshStandardMaterial({ color: 0x7bff9e, emissive: 0x00a33c, emissiveIntensity: 0.65, roughness: 0.35, flatShading: true }),
  boostSole: new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xbfffe0, emissiveIntensity: 0.45, roughness: 0.4, flatShading: true }),
  lampGlow: new THREE.MeshStandardMaterial({ color: 0xfff6c8, emissive: 0xfff0a0, emissiveIntensity: 1.1, roughness: 0.4 }),
  treeLeaf: new THREE.MeshStandardMaterial({ color: 0x38a169, roughness: 1, flatShading: true }),
  treeTrunk: new THREE.MeshStandardMaterial({ color: 0x8b5a2b, roughness: 1, flatShading: true }),
  building: new THREE.MeshStandardMaterial({ map: facadeTex, emissiveMap: facadeTex, emissive: 0x2b3550, emissiveIntensity: 0.35, roughness: 0.85 }),
  roof: new THREE.MeshStandardMaterial({ color: 0x8c98a8, roughness: 0.9, flatShading: true }),
};

const TRAIN_PALETTE = [
  { body: 0x3bb6f0, trim: 0x0e6ea8 },
  { body: 0xf25c6a, trim: 0xa3212e },
  { body: 0x4fc98a, trim: 0x11704a },
  { body: 0xf7b23b, trim: 0x9c5c00 },
  { body: 0x9b7bf0, trim: 0x4b2fa0 },
];

const TRAIN_MATS = TRAIN_PALETTE.map((p) => ({
  body: new THREE.MeshStandardMaterial({ color: p.body, roughness: 0.55, metalness: 0.15, flatShading: true }),
  trim: new THREE.MeshStandardMaterial({ color: p.trim, roughness: 0.6, metalness: 0.2, flatShading: true }),
}));

const BUILDING_TINTS = [0xf6d6b8, 0xcfe0f7, 0xf7c9d8, 0xd6f0d2, 0xe6d6f7, 0xf7e7b8];

/* ============================================================
   7. WORLD GEOMETRY
   ============================================================ */

const world = new THREE.Group();
scene.add(world);

function box(w, h, d, mat, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  return m;
}

(function buildGround() {
  // Grass base
  const grass = new THREE.Mesh(new THREE.PlaneGeometry(420, 420), MAT.grass);
  grass.rotation.x = -Math.PI / 2;
  grass.position.set(0, -0.06, -120);
  world.add(grass);

  // Track bed
  const track = new THREE.Mesh(new THREE.PlaneGeometry(9.8, 300), MAT.track);
  track.rotation.x = -Math.PI / 2;
  track.position.set(0, 0, -110);
  world.add(track);

  // Sidewalks + curbs
  for (const side of [-1, 1]) {
    const walk = box(3.2, 0.16, 300, MAT.sidewalk, side * 7.0, 0.0, -110);
    world.add(walk);
    const curb = box(0.34, 0.24, 300, MAT.curb, side * 4.95, 0.04, -110);
    world.add(curb);
  }
})();

/* ---------- Side scenery (recycled props) ---------- */

const props = [];

function createBuilding() {
  const g = new THREE.Group();
  const w = rand(7, 11);
  const d = rand(8, 14);
  const h = rand(9, 26);
  const body = box(w, h, d, MAT.building.clone(), 0, h / 2, 0);
  body.material.color.setHex(pick(BUILDING_TINTS));
  g.add(body);
  const roof = box(w * 1.04, 0.5, d * 1.04, MAT.roof, 0, h + 0.22, 0);
  g.add(roof);
  if (Math.random() < 0.6) {
    const box2 = box(rand(1.5, 3), rand(1, 2.4), rand(1.5, 3), MAT.roof, rand(-2, 2), h + 0.5, rand(-2, 2));
    g.add(box2);
  }
  g.userData = { kind: 'building', span: 250 };
  return g;
}

function createTree() {
  const g = new THREE.Group();
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.24, 1.6, 6), MAT.treeTrunk);
  trunk.position.y = 0.8;
  g.add(trunk);
  const leaf = new THREE.Mesh(new THREE.ConeGeometry(1.35, 3.1, 6), MAT.treeLeaf);
  leaf.position.y = 3.0;
  g.add(leaf);
  const leaf2 = new THREE.Mesh(new THREE.ConeGeometry(1.0, 2.2, 6), MAT.treeLeaf);
  leaf2.position.y = 4.1;
  g.add(leaf2);
  const s = rand(0.8, 1.4);
  g.scale.setScalar(s);
  g.userData = { kind: 'tree', span: 250 };
  return g;
}

function createLamp() {
  const g = new THREE.Group();
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.13, 4.4, 6), MAT.darkMetal);
  pole.position.y = 2.2;
  g.add(pole);
  const arm = box(1.0, 0.1, 0.1, MAT.darkMetal, -0.45, 4.35, 0);
  g.add(arm);
  const head = box(0.5, 0.18, 0.3, MAT.darkMetal, -0.9, 4.28, 0);
  g.add(head);
  const glow = new THREE.Mesh(new THREE.SphereGeometry(0.19, 8, 6), MAT.lampGlow);
  glow.position.set(-0.9, 4.16, 0);
  g.add(glow);
  g.userData = { kind: 'lamp', span: 250 };
  return g;
}

(function buildPropRows() {
  const span = 250;
  const start = -220;
  const count = 10;

  for (let i = 0; i < count; i++) {
    for (const side of [-1, 1]) {
      const b = createBuilding();
      const x = side * rand(12.5, 20);
      b.position.set(x, 0, start + (i + rand(0.1, 0.9)) * (span / count));
      b.rotation.y = rand(-0.12, 0.12);
      world.add(b);
      props.push(b);

      const t = createTree();
      t.position.set(side * rand(6.0, 7.2), 0, start + (i + rand(0.35, 0.8)) * (span / count));
      world.add(t);
      props.push(t);

      if (i % 2 === 0) {
        const l = createLamp();
        l.position.set(side * 5.75, 0, start + (i + 0.2) * (span / count));
        l.rotation.y = side > 0 ? Math.PI : 0;
        world.add(l);
        props.push(l);
      }
    }
  }
})();

function updateProps(dz) {
  for (let i = 0; i < props.length; i++) {
    const p = props[i];
    p.position.z += dz;
    if (p.position.z > 26) p.position.z -= p.userData.span;
  }
}

/* ============================================================
   8. CHARACTER
   ============================================================ */

function createCharacter() {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const torso = box(0.78, 0.82, 0.46, MAT.shirt, 0, 1.28, 0);
  body.add(torso);
  body.add(box(0.8, 0.18, 0.48, MAT.shirt2, 0, 1.16, 0));
  body.add(box(0.5, 0.5, 0.26, MAT.pack, 0, 1.42, 0.33));

  const head = new THREE.Mesh(new THREE.IcosahedronGeometry(0.3, 1), MAT.skin);
  head.position.y = 1.9;
  body.add(head);

  const cap = new THREE.Mesh(new THREE.SphereGeometry(0.315, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.55), MAT.cap);
  cap.position.y = 1.94;
  body.add(cap);
  body.add(box(0.46, 0.07, 0.3, MAT.cap, 0, 1.83, -0.3));

  const armL = new THREE.Group();
  armL.position.set(-0.48, 1.58, 0);
  armL.add(box(0.17, 0.62, 0.19, MAT.shirt, 0, -0.27, 0));
  armL.add(box(0.19, 0.17, 0.2, MAT.skin, 0, -0.62, 0));
  body.add(armL);

  const armR = new THREE.Group();
  armR.position.set(0.48, 1.58, 0);
  armR.add(box(0.17, 0.62, 0.19, MAT.shirt, 0, -0.27, 0));
  armR.add(box(0.19, 0.17, 0.2, MAT.skin, 0, -0.62, 0));
  body.add(armR);

  const legL = new THREE.Group();
  legL.position.set(-0.2, 0.95, 0);
  legL.add(box(0.23, 0.8, 0.25, MAT.pants, 0, -0.4, 0));
  legL.add(box(0.27, 0.18, 0.44, MAT.shoe, 0, -0.85, -0.07));
  body.add(legL);

  const legR = new THREE.Group();
  legR.position.set(0.2, 0.95, 0);
  legR.add(box(0.23, 0.8, 0.25, MAT.pants, 0, -0.4, 0));
  legR.add(box(0.27, 0.18, 0.44, MAT.shoe, 0, -0.85, -0.07));
  body.add(legR);

  root.userData = { body, head, armL, armR, legL, legR, cap };
  return root;
}

const hero = createCharacter();
scene.add(hero);

// Blob shadow
const shadow = new THREE.Mesh(
  new THREE.CircleGeometry(0.55, 18),
  new THREE.MeshBasicMaterial({ color: 0x0a1520, transparent: true, opacity: 0.3, depthWrite: false })
);
shadow.rotation.x = -Math.PI / 2;
shadow.position.y = 0.015;
scene.add(shadow);

/* Jump-charge ring that appears when super sneakers are active */
const boostRing = new THREE.Mesh(
  new THREE.TorusGeometry(0.52, 0.045, 6, 20),
  new THREE.MeshBasicMaterial({ color: 0x7bff9e, transparent: true, opacity: 0.85 })
);
boostRing.rotation.x = -Math.PI / 2;
boostRing.visible = false;
scene.add(boostRing);

const magnetRing = new THREE.Mesh(
  new THREE.TorusGeometry(0.95, 0.035, 6, 28),
  new THREE.MeshBasicMaterial({ color: 0xff5d8f, transparent: true, opacity: 0.5 })
);
magnetRing.rotation.x = -Math.PI / 2;
magnetRing.visible = false;
scene.add(magnetRing);

/* ============================================================
   9. GAME STATE
   ============================================================ */

const G = {
  phase: 'menu',            // menu | playing | paused | dying | over
  speed: CFG.baseSpeed,
  distance: 0,
  coins: 0,
  best: parseInt(load('best', '0'), 10) || 0,
  time: 0,
  spawnAcc: 0,
  nextGap: 30,
  spawnCount: 0,
  shake: 0,
  deathT: 0,
  score: 0,
  milestone: 500,
  muted: load('muted', '0') === '1',
};

const player = {
  lane: 1,
  x: 0,
  y: 0,
  vy: 0,
  grounded: true,
  rolling: false,
  rollT: 0,
  rollAmount: 0,
  support: null,
  runPhase: 0,
  prevY: 0,
};

const powers = { magnet: 0, boost: 0 };

const obstacles = [];
const coins = [];
const pickups = [];
const pools = { low: [], high: [], train: [] };
const coinPool = [];
const pickupPools = { magnet: [], boost: [] };

function difficulty() {
  return clamp(G.distance / CFG.rampDistance, 0, 1);
}

function playerHeight() {
  return player.rolling ? CFG.rollH : CFG.standH;
}

/* ============================================================
   10. OBSTACLE MESHES
   ============================================================ */

function createLowBarrierMesh() {
  const g = new THREE.Group();
  const bar = box(2.4, 0.46, 0.42, MAT.hazard, 0, 0.82, 0);
  g.add(bar);
  const top = box(2.44, 0.08, 0.46, MAT.metal, 0, 1.09, 0);
  g.add(top);
  for (const sx of [-1.02, 1.02]) {
    const leg = box(0.16, 0.82, 0.2, MAT.darkMetal, sx, 0.41, 0);
    g.add(leg);
    const foot = box(0.34, 0.1, 0.34, MAT.darkMetal, sx, 0.05, 0);
    g.add(foot);
  }
  g.userData.kind = 'low';
  return g;
}

function createHighBarrierMesh() {
  const g = new THREE.Group();
  const bar = box(2.44, 1.0, 0.34, MAT.hazard, 0, 1.98, 0);
  g.add(bar);
  const capTop = box(2.5, 0.12, 0.4, MAT.metal, 0, 2.53, 0);
  g.add(capTop);
  for (const sx of [-1.2, 1.2]) {
    const post = box(0.18, 2.6, 0.22, MAT.darkMetal, sx, 1.3, 0);
    g.add(post);
    const foot = box(0.56, 0.12, 0.6, MAT.darkMetal, sx, 0.06, 0);
    g.add(foot);
  }
  g.userData.kind = 'high';
  return g;
}

function makeRampGeometry(w, l, h) {
  const hw = w / 2;
  const verts = [
    // bottom
    -hw, 0, 0, hw, 0, 0, hw, 0, -l,
    -hw, 0, 0, hw, 0, -l, -hw, 0, -l,
    // slope
    -hw, 0, 0, -hw, h, -l, hw, h, -l,
    -hw, 0, 0, hw, h, -l, hw, 0, 0,
    // back wall
    -hw, 0, -l, hw, 0, -l, hw, h, -l,
    -hw, 0, -l, hw, h, -l, -hw, h, -l,
    // sides
    -hw, 0, 0, -hw, 0, -l, -hw, h, -l,
    hw, 0, 0, hw, h, -l, hw, 0, -l,
  ];
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.computeVertexNormals();
  return geo;
}

let rampGeo = null;
let rampSideGeo = null;

function createTrainMesh() {
  const g = new THREE.Group();
  const body = box(CFG.trainW, CFG.trainH, CFG.trainLen, MAT.metal, 0, CFG.trainH / 2, 0);
  g.add(body);

  const roof = box(CFG.trainW + 0.08, 0.16, CFG.trainLen + 0.1, MAT.concrete, 0, CFG.trainH + 0.04, 0);
  g.add(roof);
  const under = box(CFG.trainW - 0.16, 0.26, CFG.trainLen + 0.02, MAT.darkMetal, 0, 0.13, 0);
  g.add(under);

  const windows = box(CFG.trainW + 0.03, 0.74, CFG.trainLen - 4, MAT.glass, 0, 1.72, 0);
  g.add(windows);

  // Front details (player approaches the +Z face first)
  g.add(box(CFG.trainW - 0.3, 0.9, 0.06, MAT.glass, 0, 1.78, CFG.trainLen / 2 + 0.02));
  for (const sx of [-0.72, 0.72]) {
    const light = box(0.26, 0.16, 0.08, MAT.lampGlow, sx, 0.62, CFG.trainLen / 2 + 0.03);
    g.add(light);
  }
  g.add(box(CFG.trainW - 0.1, 0.14, 0.06, MAT.metal, 0, 0.34, CFG.trainLen / 2 + 0.03));

  // Ramp (hidden until activated)
  if (!rampGeo) {
    rampGeo = makeRampGeometry(CFG.trainW, CFG.rampLen, CFG.trainH);
    rampSideGeo = new THREE.BoxGeometry(0.12, 0.2, CFG.rampLen + 0.4);
  }
  const ramp = new THREE.Mesh(rampGeo, MAT.ramp);
  ramp.position.z = CFG.trainLen / 2 + CFG.rampLen;
  ramp.visible = false;
  g.add(ramp);

  const railL = box(0.1, 0.16, CFG.rampLen, MAT.rampStripe, -CFG.trainW / 2 + 0.06, 0.1, 0);
  railL.visible = false;
  g.add(railL);
  const railR = box(0.1, 0.16, CFG.rampLen, MAT.rampStripe, CFG.trainW / 2 - 0.06, 0.1, 0);
  railR.visible = false;
  g.add(railR);

  g.userData = { body, windows, ramp, railL, railR };
  return g;
}

function createCoinMesh() {
  if (!createCoinMesh.geo) {
    const geo = new THREE.CylinderGeometry(0.33, 0.33, 0.1, 12);
    geo.rotateX(Math.PI / 2);
    createCoinMesh.geo = geo;
  }
  const m = new THREE.Mesh(createCoinMesh.geo, MAT.coin);
  m.visible = false;
  return m;
}

function createGlowTexture() {
  const c = makeCanvas(128, 128);
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(64, 64, 2, 64, 64, 64);
  grad.addColorStop(0, 'rgba(255,255,255,0.9)');
  grad.addColorStop(0.35, 'rgba(255,255,255,0.35)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const glowTex = createGlowTexture();

function createMagnetMesh() {
  const g = new THREE.Group();
  const arc = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.14, 8, 14, Math.PI * 1.25), MAT.magnet);
  arc.rotation.z = -Math.PI * 0.625;
  g.add(arc);
  const tipL = box(0.28, 0.22, 0.28, MAT.magnetTip, -0.34, 0.22, 0);
  const tipR = box(0.28, 0.22, 0.28, MAT.magnetTip, 0.34, 0.22, 0);
  g.add(tipL, tipR);
  addGlow(g, 0xff5d8f, 2.4);
  return g;
}

function createBoostMesh() {
  const g = new THREE.Group();
  g.add(box(0.52, 0.52, 0.44, MAT.boost, 0, 0.3, 0.05));
  g.add(box(0.5, 0.26, 0.66, MAT.boost, 0, 0.1, -0.22));
  g.add(box(0.56, 0.12, 0.94, MAT.boostSole, 0, -0.12, -0.16));
  addGlow(g, 0x7bff9e, 2.4);
  return g;
}

function addGlow(group, color, size) {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({
    map: glowTex, color, transparent: true, opacity: 0.55,
    depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  s.scale.set(size, size, 1);
  s.position.y = 0.25;
  group.add(s);
}

/* ============================================================
   11. SPAWNING
   ============================================================ */

function makeObstacle(kind, lane, z, extra) {
  let mesh = pools[kind].pop();
  if (!mesh) {
    mesh = kind === 'low' ? createLowBarrierMesh() : kind === 'high' ? createHighBarrierMesh() : createTrainMesh();
    world.add(mesh);
  }
  mesh.visible = true;
  mesh.position.set(LANE[lane], 0, z);
  mesh.rotation.set(0, 0, 0);

  const o = Object.assign({
    kind,
    lane,
    x: LANE[lane],
    z,
    yMin: 0,
    yMax: 0,
    halfW: 1.2,
    halfD: 0.35,
    mesh,
    vz: 0,
    ramp: false,
  }, extra || {});

  switch (kind) {
    case 'low':
      o.yMax = 1.13;
      o.halfW = 1.22;
      o.halfD = 0.32;
      break;
    case 'high':
      o.yMin = 1.46;
      o.yMax = 2.6;
      o.halfW = 1.24;
      o.halfD = 0.3;
      break;
    case 'train': {
      const ud = mesh.userData;
      const idx = randInt(0, TRAIN_MATS.length - 1);
      ud.body.material = TRAIN_MATS[idx].body;
      ud.windows.material = MAT.glass;
      ud.ramp.visible = !!o.ramp;
      ud.railL.visible = !!o.ramp;
      ud.railR.visible = !!o.ramp;
      o.halfW = CFG.trainW / 2;
      o.halfD = CFG.trainLen / 2;
      o.yMax = CFG.trainH;
      break;
    }
    default:
      break;
  }

  obstacles.push(o);
  return o;
}

function laneHasTrain(lane) {
  for (let i = 0; i < obstacles.length; i++) {
    const o = obstacles[i];
    if (o.kind === 'train' && o.lane === lane) return true;
  }
  return false;
}

/* Closest free gap between `frontZ` and any obstacle ahead in this lane. */
function gapAhead(lane, frontZ) {
  let gap = Infinity;
  for (let i = 0; i < obstacles.length; i++) {
    const o = obstacles[i];
    if (o.lane !== lane) continue;
    const rear = o.z - o.halfD;
    if (rear > frontZ) gap = Math.min(gap, rear - frontZ);
  }
  return gap;
}

function spawnTrain(lane, zFront, opts = {}) {
  const ramp = opts.ramp !== undefined ? opts.ramp : rand() < 0.5;
  // Moving trains must not overrun anything already in their lane: no trains
  // may share the lane, and the relative speed is capped so the train cannot
  // close the distance to a barrier/ramp before it despawns.
  const moving = !!opts.moving && !laneHasTrain(lane);
  const offset = ramp ? CFG.rampLen : 0;
  const z = zFront - offset - CFG.trainLen / 2;

  let vz = 0;
  if (moving) {
    const gap = gapAhead(lane, zFront);
    const life = Math.max(0.001,
      (CFG.despawnZ + CFG.trainLen / 2 - z) / Math.max(1, G.speed));
    const cap = gap === Infinity ? 5.5 : (0.55 * gap) / life;
    if (cap >= 0.5) vz = rand(0.5, Math.min(5.5, cap));
  }

  makeObstacle('train', lane, z, { ramp, vz });
  return offset + CFG.trainLen;
}

function spawnBarrier(kind, lane, z) {
  return makeObstacle(kind, lane, z);
}

function addCoin(x, y, z) {
  const mesh = coinPool.pop() || createCoinMesh();
  if (!mesh.parent) scene.add(mesh);
  mesh.visible = true;
  mesh.position.set(x, y, z);
  coins.push({ mesh, x, y, z, spin: rand(0, Math.PI * 2), pulled: false });
}

function coinLine(lane, zStart, count, arc = false) {
  const spacing = 2.15;
  for (let i = 0; i < count; i++) {
    const t = count > 1 ? i / (count - 1) : 0.5;
    const y = arc ? 1.0 + Math.sin(t * Math.PI) * 2.5 : 1.0;
    addCoin(LANE[lane], y, zStart - i * spacing);
  }
  return (count - 1) * spacing;
}

function spawnPickup(type, lane, z) {
  let mesh = pickupPools[type].pop();
  if (!mesh) {
    mesh = type === 'magnet' ? createMagnetMesh() : createBoostMesh();
    scene.add(mesh);
  }
  mesh.visible = true;
  mesh.position.set(LANE[lane], 1.45, z);
  pickups.push({ type, mesh, lane, x: LANE[lane], z, spin: rand(0, 6) });
}

function otherLane(lane) {
  return (lane + 1 + randInt(0, 1)) % 3;
}

function spawnChunk(zFront) {
  const d = difficulty();
  const free = randInt(0, 2);
  let len;

  G.spawnCount++;

  // Opening: easy coins only
  if (G.spawnCount <= 2) {
    return coinLine(free, zFront - 2, 6, false) + 2;
  }

  // Occasional power-up
  if (rand() < 0.085 && d > 0.03) {
    spawnPickup(rand() < 0.5 ? 'magnet' : 'boost', randInt(0, 2), zFront - 1);
    if (rand() < 0.5) coinLine(free, zFront - 9, 4, false);
    return 12;
  }

  const r = rand();

  if (r < 0.15) {
    // Plain coin run
    len = coinLine(free, zFront - 2, randInt(6, 9), rand() < 0.45);
  } else if (r < 0.38) {
    // Barrier row (never all three lanes -> always an open lane)
    const kind = rand() < 0.55 ? 'low' : 'high';
    const count = rand() < 0.45 ? 1 : 2;
    const lanes = shuffled(3).slice(0, count);
    for (const l of lanes) spawnBarrier(kind, l, zFront);
    const open = [0, 1, 2].find((l) => lanes.indexOf(l) === -1);
    if (rand() < 0.75) coinLine(open, zFront - 5, 4, kind === 'low' && rand() < 0.4);
    len = 13;
  } else if (r < 0.6) {
    // Single train
    const lane = randInt(0, 2);
    const ramp = rand() < 0.5;
    const moving = d > 0.25 && rand() < 0.4;
    len = spawnTrain(lane, zFront, { ramp, moving });
    const l2 = otherLane(lane);
    coinLine(l2, zFront - 8, 5, false);
  } else if (r < 0.78) {
    // Train + barrier in a different lane, third lane open
    const lane = randInt(0, 2);
    len = spawnTrain(lane, zFront, { ramp: rand() < 0.4, moving: d > 0.4 && rand() < 0.5 });
    const l2 = otherLane(lane);
    const kind = rand() < 0.5 ? 'low' : 'high';
    spawnBarrier(kind, l2, zFront - 7);
    const l3 = 3 - lane - l2;
    coinLine(l3, zFront - 6, 4, false);
    len = Math.max(len, 10);
  } else if (r < 0.92) {
    // Double train, one lane open
    const lanes = shuffled(3).slice(0, 2);
    const moving = d > 0.5 && rand() < 0.5;
    const lenA = spawnTrain(lanes[0], zFront, { ramp: rand() < 0.55, moving });
    const lenB = spawnTrain(lanes[1], zFront, { ramp: rand() < 0.35, moving });
    const open = 3 - lanes[0] - lanes[1];
    coinLine(open, zFront - 8, 6, false);
    len = Math.max(lenA, lenB);
  } else {
    // Zig-zag barrier chain
    const kind = rand() < 0.5 ? 'low' : 'high';
    let lane = randInt(0, 2);
    for (let i = 0; i < 3; i++) {
      spawnBarrier(kind, lane, zFront - i * 9);
      coinLine((lane + 1) % 3, zFront - 3 - i * 9, 2, false);
      lane = (lane + 1 + randInt(0, 1)) % 3;
    }
    len = 26;
  }

  return len;
}

function clearWorld() {
  for (const o of obstacles) {
    o.mesh.visible = false;
    pools[o.kind].push(o.mesh);
  }
  obstacles.length = 0;

  for (const c of coins) {
    c.mesh.visible = false;
    coinPool.push(c.mesh);
  }
  coins.length = 0;

  for (const p of pickups) {
    p.mesh.visible = false;
    pickupPools[p.type].push(p.mesh);
  }
  pickups.length = 0;
}

function prefillWorld() {
  // A friendly coin run right at the start
  coinLine(1, -42, 7, false);

  let front = -64;
  const d = difficulty();
  for (let guard = 0; guard < 40; guard++) {
    const len = spawnChunk(front);
    const gap = lerp(30, 20, d) * rand(0.95, 1.1);
    const nextFront = front - len - gap;
    if (nextFront < CFG.spawnZ + 26) {
      G.spawnAcc = 0;
      G.nextGap = Math.max(14, nextFront - CFG.spawnZ);
      return;
    }
    front = nextFront;
  }
  G.spawnAcc = 0;
  G.nextGap = 30;
}

/* ============================================================
   12. WORLD / PLAYER UPDATE
   ============================================================ */

function moveWorld(dz, dt) {
  updateProps(dz);
  trackTex.offset.y += dz / 25;

  for (let i = obstacles.length - 1; i >= 0; i--) {
    const o = obstacles[i];
    o.z += dz + o.vz * dt;
    o.mesh.position.z = o.z;
    if (o.z - o.halfD > CFG.despawnZ) {
      o.mesh.visible = false;
      pools[o.kind].push(o.mesh);
      obstacles.splice(i, 1);
    }
  }

  for (let i = coins.length - 1; i >= 0; i--) {
    const c = coins[i];
    c.z += dz;
    if (c.z > 12) {
      c.mesh.visible = false;
      coinPool.push(c.mesh);
      coins.splice(i, 1);
    }
  }

  for (let i = pickups.length - 1; i >= 0; i--) {
    const p = pickups[i];
    p.z += dz;
    if (p.z > 12) {
      p.mesh.visible = false;
      pickupPools[p.type].push(p.mesh);
      pickups.splice(i, 1);
    }
  }
}

/* Height of the highest surface the player is standing over (0 = ground). */
function getSupport() {
  let ground = 0;
  let obj = null;
  const halfW = CFG.trainW / 2 + 0.12;
  const halfL = CFG.trainLen / 2;

  for (let i = 0; i < obstacles.length; i++) {
    const o = obstacles[i];
    if (o.kind !== 'train') continue;
    if (Math.abs(player.x - o.x) > halfW) continue;

    const local = -o.z;
    let h = -1;
    if (local >= -halfL && local <= halfL) {
      h = CFG.trainH;
    } else if (o.ramp && local > halfL && local <= halfL + CFG.rampLen) {
      h = (CFG.trainH * (halfL + CFG.rampLen - local)) / CFG.rampLen;
    }
    if (h > ground) {
      ground = h;
      obj = o;
    }
  }
  return { ground, obj };
}

function updatePlayer(dt) {
  player.x = dampV(player.x, LANE[player.lane], 15, dt);
  player.prevY = player.y;

  const support = getSupport();
  player.support = support.obj;
  let ground = support.ground;

  if (player.grounded) {
    // Stepping up more than a curb means we ran into a wall (train side)
    if (ground > player.y + 0.9) {
      die();
      return;
    }
    if (ground >= player.y - 0.1) {
      player.y = ground;
      player.vy = 0;
    } else {
      player.grounded = false;
      player.vy = 0;
    }
  }

  if (!player.grounded) {
    player.vy += CFG.gravity * dt;
    player.y += player.vy * dt;

    const s2 = getSupport();
    ground = s2.ground;

    if (player.vy <= 0 && player.y <= ground && player.prevY >= ground - 0.25) {
      player.y = ground;
      player.vy = 0;
      player.grounded = true;
      player.support = s2.obj;
    } else if (player.y <= 0) {
      player.y = 0;
      player.vy = 0;
      player.grounded = true;
      player.support = s2.ground > 0 ? s2.obj : null;
      if (s2.ground > 0.05) {
        // landed inside a raised surface: treat as a hit
        die();
        return;
      }
    }
  }

  if (player.rolling) {
    player.rollT -= dt;
    if (player.rollT <= 0) player.rolling = false;
  }

  const rollTarget = player.rolling ? 1 : 0;
  player.rollAmount = dampV(player.rollAmount, rollTarget, 22, dt);
}

function checkCollisions() {
  const feet = player.y;
  const head = player.y + playerHeight();
  const pxMin = player.x - 0.36;
  const pxMax = player.x + 0.36;

  for (let i = 0; i < obstacles.length; i++) {
    const o = obstacles[i];
    if (o === player.support) continue;
    if (Math.abs(o.z) > o.halfD + 0.42) continue;
    if (pxMax < o.x - o.halfW || pxMin > o.x + o.halfW) continue;
    if (feet >= o.yMax - 0.06) continue;
    if (head <= o.yMin + 0.02) continue;
    die();
    return;
  }

  const cy = player.y + 0.95;

  for (let i = coins.length - 1; i >= 0; i--) {
    const c = coins[i];
    const dx = c.x - player.x;
    const dy = c.y - cy;
    const dz = c.z;
    if (dx * dx + dy * dy + dz * dz < 2.4) {
      collectCoin(i);
    }
  }

  for (let i = pickups.length - 1; i >= 0; i--) {
    const p = pickups[i];
    const dx = p.x - player.x;
    const dy = p.mesh.position.y - (player.y + 1.0);
    const dz = p.z;
    if (dx * dx + dy * dy + dz * dz < 2.6) {
      activatePower(p.type);
      p.mesh.visible = false;
      pickupPools[p.type].push(p.mesh);
      pickups.splice(i, 1);
    }
  }
}

function collectCoin(index) {
  const c = coins[index];
  c.mesh.visible = false;
  coinPool.push(c.mesh);
  coins.splice(index, 1);
  G.coins++;
  Sound.coin();
}

function activatePower(type) {
  powers[type] = type === 'magnet' ? CFG.magnetDur : CFG.boostDur;
  Sound.power();
  ensurePowerChip(type);
}

function updateObjects(dt, live) {
  const pullR = CFG.magnetRadius;
  const pcx = player.x;
  const pcy = player.y + 1.0;

  for (let i = coins.length - 1; i >= 0; i--) {
    const c = coins[i];

    if (live && powers.magnet > 0 && c.z > -18 && c.z < 9) {
      const dx = pcx - c.x;
      const dy = pcy - c.y;
      const dz = -c.z;
      const dist = Math.sqrt(dx * dx + dy * dy + dz * dz) + 0.001;
      if (dist < pullR) {
        const k = (1 - dist / pullR) * 46 * dt;
        c.x += (dx / dist) * k;
        c.y += (dy / dist) * k;
        c.z += (dz / dist) * k * 0.8;
      }
    }

    c.mesh.position.set(c.x, c.y + Math.sin(G.time * 3 + c.spin) * 0.08, c.z);
    c.mesh.rotation.y = G.time * 4.4 + c.spin;

    if (live) {
      const dx = c.x - pcx;
      const dy = c.y - (player.y + 0.95);
      if (dx * dx + dy * dy + c.z * c.z < 2.4) collectCoin(i);
    }
  }

  for (let i = 0; i < pickups.length; i++) {
    const p = pickups[i];
    p.mesh.position.set(p.x, 1.45 + Math.sin(G.time * 2 + p.spin) * 0.14, p.z);
    p.mesh.rotation.y += dt * 2.2;
  }
}

function updatePowers(dt) {
  for (const k in powers) {
    if (powers[k] > 0) powers[k] = Math.max(0, powers[k] - dt);
  }
}

function updateSpawner(dt) {
  G.spawnAcc += G.speed * dt;
  if (G.spawnAcc >= G.nextGap) {
    G.spawnAcc = 0;
    const len = spawnChunk(CFG.spawnZ);
    G.nextGap = len + lerp(30, 20, difficulty()) * rand(0.92, 1.1);
  }
}

/* ============================================================
   13. CHARACTER ANIMATION
   ============================================================ */

function animateHero(dt) {
  const ud = hero.userData;
  hero.position.set(player.x, player.y, 0);

  const targetLean = clamp(-(LANE[player.lane] - player.x) * 0.11, -0.3, 0.3);
  hero.rotation.z = dampV(hero.rotation.z, targetLean, 12, dt);

  const dead = G.phase === 'dying' || G.phase === 'over';

  if (dead) {
    const t = G.phase === 'dying' ? G.deathT : 1;
    const k = clamp(t / 0.4, 0, 1);
    const e = 1 - Math.pow(1 - k, 3);
    ud.body.rotation.x = 1.4 * e;
    ud.body.rotation.z = 0;
    ud.body.position.y = 0;
    ud.body.scale.set(1, 1, 1);
    ud.legL.rotation.x = -0.4 * e;
    ud.legR.rotation.x = 0.7 * e;
    ud.armL.rotation.x = 1.6 * e;
    ud.armR.rotation.x = -0.6 * e;
  } else {
    const rollA = clamp(player.rollAmount, 0, 1);
    ud.body.scale.set(1 + 0.16 * rollA, 1 - 0.52 * rollA, 1 + 0.2 * rollA);
    ud.body.rotation.x = -0.42 * rollA;
    ud.body.rotation.z = 0;

    const sp = clamp(G.speed / CFG.maxSpeed, 0, 1);
    player.runPhase += dt * (7.5 + 7.5 * sp);
    const ph = player.runPhase;
    const sw = Math.sin(ph);
    const sw2 = Math.sin(ph + Math.PI);

    if (!player.grounded) {
      ud.legL.rotation.x = dampV(ud.legL.rotation.x, 0.95, 14, dt);
      ud.legR.rotation.x = dampV(ud.legR.rotation.x, 0.25, 14, dt);
      ud.armL.rotation.x = dampV(ud.armL.rotation.x, 2.4, 14, dt);
      ud.armR.rotation.x = dampV(ud.armR.rotation.x, 2.4, 14, dt);
      ud.body.position.y = 0;
    } else if (rollA > 0.25) {
      ud.legL.rotation.x = dampV(ud.legL.rotation.x, 1.3, 20, dt);
      ud.legR.rotation.x = dampV(ud.legR.rotation.x, 1.05, 20, dt);
      ud.armL.rotation.x = dampV(ud.armL.rotation.x, 1.15, 20, dt);
      ud.armR.rotation.x = dampV(ud.armR.rotation.x, 1.15, 20, dt);
      ud.body.position.y = 0;
    } else {
      ud.legL.rotation.x = sw * 0.88;
      ud.legR.rotation.x = sw2 * 0.88;
      ud.armL.rotation.x = sw2 * 0.72;
      ud.armR.rotation.x = sw * 0.72;
      ud.body.position.y = Math.abs(sw) * 0.055;
    }

    ud.head.rotation.z = Math.sin(ph * 0.5) * 0.06;
    ud.head.rotation.x = 0;
  }

  // Contact shadow
  const sh = clamp(1 - player.y * 0.13, 0.3, 1);
  shadow.position.set(player.x, 0.035, 0);
  shadow.scale.setScalar(sh);
  shadow.material.opacity = 0.3 * sh;

  // Power-up visuals
  boostRing.visible = powers.boost > 0;
  if (boostRing.visible) {
    boostRing.position.set(player.x, player.y + 0.05, 0);
    boostRing.rotation.z += dt * 3;
    boostRing.scale.setScalar(1 + Math.sin(G.time * 9) * 0.14);
  }
  MAT.shoe.emissiveIntensity = powers.boost > 0 ? 0.95 : 0.25;

  magnetRing.visible = powers.magnet > 0;
  if (magnetRing.visible) {
    magnetRing.position.set(player.x, 0.95, 0);
    magnetRing.rotation.z += dt * 2.4;
    magnetRing.material.opacity = 0.36 + Math.abs(Math.sin(G.time * 5)) * 0.22;
  }
}

/* ============================================================
   14. UI
   ============================================================ */

const ui = {
  hud: document.getElementById('hud'),
  score: document.getElementById('hud-score'),
  coins: document.getElementById('hud-coins'),
  powers: document.getElementById('hud-powers'),
  start: document.getElementById('screen-start'),
  pause: document.getElementById('screen-pause'),
  over: document.getElementById('screen-over'),
  startBest: document.getElementById('start-best'),
  overScore: document.getElementById('over-score'),
  overCoins: document.getElementById('over-coins'),
  overBest: document.getElementById('over-best'),
  newBest: document.getElementById('new-best'),
  btnPlay: document.getElementById('btn-play'),
  btnPause: document.getElementById('btn-pause'),
  btnSound: document.getElementById('btn-sound'),
  btnResume: document.getElementById('btn-resume'),
  btnQuit: document.getElementById('btn-quit'),
  btnAgain: document.getElementById('btn-again'),
  btnMenu: document.getElementById('btn-menu'),
  mpName: document.getElementById('mp-name'),
  mpRoom: document.getElementById('mp-room'),
  mpStatus: document.getElementById('mp-status'),
  mpPlayers: document.getElementById('mp-players'),
  btnMpCreate: document.getElementById('btn-mp-create'),
  btnMpJoin: document.getElementById('btn-mp-join'),
  btnMpLeave: document.getElementById('btn-mp-leave'),
  raceBoard: document.getElementById('race-board'),
  raceResult: document.getElementById('race-result'),
};

const powerChips = { magnet: null, boost: null };
let lastScore = -1;
let lastCoins = -1;

function showScreen(name) {
  ui.start.classList.toggle('show', name === 'start');
  ui.pause.classList.toggle('show', name === 'pause');
  ui.over.classList.toggle('show', name === 'over');
  ui.hud.classList.toggle('show', name === 'hud' || name === 'pause');
}

function ensurePowerChip(type) {
  if (powerChips[type]) return powerChips[type];
  const meta = POWER_META[type];
  const dur = type === 'magnet' ? CFG.magnetDur : CFG.boostDur;
  const el = document.createElement('div');
  el.className = 'power-chip';
  el.innerHTML =
    '<span class="swatch" style="background:' + meta.color + '"></span>' +
    '<span class="p-name" style="color:' + meta.color + '">' + meta.name + '</span>' +
    '<span class="p-time">' + dur.toFixed(1) + 's</span>' +
    '<div class="power-bar"><i style="background:' + meta.color + '"></i></div>';
  ui.powers.appendChild(el);
  const chip = {
    el,
    dur,
    timeEl: el.querySelector('.p-time'),
    barEl: el.querySelector('.power-bar i'),
  };
  powerChips[type] = chip;
  return chip;
}

function clearPowerChips() {
  for (const type in powerChips) {
    if (powerChips[type]) {
      powerChips[type].el.remove();
      powerChips[type] = null;
    }
  }
}

function updatePowerHUD() {
  for (const type in POWER_META) {
    const value = powers[type];
    let chip = powerChips[type];
    if (value > 0) {
      if (!chip) chip = ensurePowerChip(type);
      chip.timeEl.textContent = value.toFixed(1) + 's';
      chip.barEl.style.transform = 'scaleX(' + clamp(value / chip.dur, 0, 1).toFixed(3) + ')';
    } else if (chip) {
      chip.el.remove();
      powerChips[type] = null;
    }
  }
}

function updateHUD() {
  G.score = Math.floor(G.distance) + G.coins * CFG.coinValue;
  if (G.score !== lastScore) {
    ui.score.textContent = G.score.toLocaleString('en-US');
    lastScore = G.score;
  }
  if (G.coins !== lastCoins) {
    ui.coins.textContent = String(G.coins);
    lastCoins = G.coins;
  }
  while (G.score >= G.milestone) {
    Sound.milestone();
    G.milestone += 500;
  }
}

function toggleMute() {
  G.muted = !G.muted;
  store('muted', G.muted ? 1 : 0);
  Sound.setMuted(G.muted);
  ui.btnSound.classList.toggle('off', G.muted);
  ui.btnSound.textContent = G.muted ? '✕' : '♪';
}

/* ============================================================
﻿/* ============================================================
   15. MULTIPLAYER (online race via Firebase Realtime Database)
   ============================================================ */

const NET = {
  room: null,
  roomCode: '',
  name: localStorage.getItem('subwaySprint.name') || '',
  seed: 0,
  host: false,
  peers: new Map(), // id -> remote player
  lastSync: 0,
  status: 'offline',
  unsubRoom: null,
};

const PLAYER_COLORS = ['#59d6ff', '#ff7ad9', '#7dff9a'];

function netName() {
  const n = (ui.mpName.value || NET.name || 'Runner').trim().slice(0, 12) || 'Runner';
  NET.name = n;
  ui.mpName.value = n;
  localStorage.setItem('subwaySprint.name', n);
  return n;
}

function makeRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 4; i++) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
}

function setNetStatus(text, cls) {
  NET.status = text;
  ui.mpStatus.textContent = text;
  ui.mpStatus.className = 'mp-status' + (cls ? ' ' + cls : '');
}

function roomPlayerList() {
  const list = [{ id: selfId, name: netName(), color: PLAYER_COLORS[0], me: true, alive: G.phase !== 'over' && G.phase !== 'dying' }];
  for (const p of NET.peers.values()) list.push({ id: p.id, name: p.name, color: p.color, me: false, alive: p.alive });
  return list;
}

function renderLobbyPlayers() {
  ui.mpPlayers.innerHTML = '';
  if (!NET.roomCode) return;
  for (const p of roomPlayerList()) {
    const el = document.createElement('span');
    el.className = 'mp-pill';
    el.innerHTML = '<span class="mp-dot" style="background:' + p.color + '"></span>' +
      escapeHtml(p.name) + (p.me ? ' (you)' : '');
    ui.mpPlayers.appendChild(el);
  }
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function makeRemoteRunner(color) {
  const matBody = new THREE.MeshLambertMaterial({ color });
  const matAccent = new THREE.MeshLambertMaterial({ color: new THREE.Color(color).offsetHSL(0, 0, -0.18) });
  const matSkin = new THREE.MeshLambertMaterial({ color: 0xffcfad });
  const matDark = new THREE.MeshLambertMaterial({ color: 0x2f3544 });
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.9, 1.0, 0.55), matBody);
  body.position.set(0, 1.55, 0);
  g.add(body);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.35, 10, 10), matSkin);
  head.position.set(0, 2.38, 0);
  g.add(head);
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.42, 0.2, 10), matAccent);
  cap.position.set(0, 2.72, 0);
  g.add(cap);
  const brim = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.08, 0.42), matAccent);
  brim.position.set(0, 2.63, -0.24);
  g.add(brim);
  const backpack = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.7, 0.28), matAccent);
  backpack.position.set(0, 1.52, 0.36);
  g.add(backpack);
  const legGeo = new THREE.BoxGeometry(0.28, 0.95, 0.3);
  const legL = new THREE.Mesh(legGeo, matDark); legL.position.set(-0.2, 0.52, 0); g.add(legL);
  const legR = new THREE.Mesh(legGeo, matDark); legR.position.set(0.2, 0.52, 0); g.add(legR);
  const armGeo = new THREE.BoxGeometry(0.2, 0.8, 0.24);
  const armL = new THREE.Mesh(armGeo, matBody); armL.position.set(-0.62, 1.52, 0); g.add(armL);
  const armR = new THREE.Mesh(armGeo, matBody); armR.position.set(0.62, 1.52, 0); g.add(armR);
  g.traverse((o) => { o.castShadow = true; });
  g.visible = false;
  scene.add(g);

  const tag = document.createElement('div');
  tag.className = 'name-tag';
  tag.style.display = 'none';
  ui.hud.appendChild(tag);

  return { group: g, body, legL, legR, armL, armR, tag, runPhase: Math.random() * 6 };
}

function ensureRemotePeer(id) {
  if (id === selfId) return null;
  if (NET.peers.has(id)) return NET.peers.get(id);
  const used = new Set([PLAYER_COLORS[0]]);
  for (const p of NET.peers.values()) used.add(p.color);
  const color = PLAYER_COLORS.find((c) => !used.has(c)) || PLAYER_COLORS[(NET.peers.size + 1) % PLAYER_COLORS.length];
  const visual = makeRemoteRunner(color);
  const p = {
    id, name: 'Friend', color,
    lane: 1, x: LANE[1], y: 0, targetX: LANE[1], targetY: 0,
    distance: 0, score: 0, coins: 0, alive: true, phase: 'menu',
    lastSeen: performance.now(), ...visual,
  };
  NET.peers.set(id, p);
  renderLobbyPlayers();
  updateRaceBoard();
  return p;
}

function removeRemotePeer(id) {
  const p = NET.peers.get(id);
  if (!p) return;
  scene.remove(p.group);
  if (p.tag && p.tag.parentNode) p.tag.parentNode.removeChild(p.tag);
  NET.peers.delete(id);
  renderLobbyPlayers();
  updateRaceBoard();
}

function clearRemotePeers() {
  for (const id of Array.from(NET.peers.keys())) removeRemotePeer(id);
}

function disconnectRoom() {
  try {
    if (NET.unsubRoom) NET.unsubRoom();
    if (FB && NET.roomCode) {
      const playerRef = FB.ref(FB.db, `rooms/${NET.roomCode}/players/${selfId}`);
      FB.remove(playerRef).catch(() => {});
    }
  } catch (e) { /* ignore */ }
  NET.room = null;
  NET.roomCode = '';
  NET.seed = 0;
  NET.host = false;
  NET.unsubRoom = null;
  clearRemotePeers();
  ui.btnMpLeave.disabled = true;
  ui.mpRoom.value = '';
  ui.raceBoard.innerHTML = '';
  ui.raceResult.innerHTML = '';
  ui.raceResult.classList.remove('show');
  setNetStatus('offline', '');
  renderLobbyPlayers();
  gameRng = Math.random;
}

async function connectRoom(code, asHost) {
  if (NET.room || NET.roomCode) disconnectRoom();
  const roomCode = (code || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
  if (!roomCode) { setNetStatus('enter room code', 'err'); return; }

  setNetStatus('loading...', '');
  const ok = await loadNet();
  if (!ok || !FB) { setNetStatus('multiplayer unavailable', 'err'); return; }

  NET.roomCode = roomCode;
  NET.host = !!asHost;
  ui.mpRoom.value = roomCode;
  ui.btnMpLeave.disabled = false;
  setNetStatus('connecting...', '');

  try {
    const roomRef = FB.ref(FB.db, `rooms/${roomCode}`);
    const playersRef = FB.ref(FB.db, `rooms/${roomCode}/players`);
    const myRef = FB.ref(FB.db, `rooms/${roomCode}/players/${selfId}`);

    // Ensure room/seed exists and enforce max 3 players.
    const snap = await FB.get(roomRef);
    const roomVal = snap.exists() ? snap.val() : null;
    const existingPlayers = roomVal && roomVal.players ? Object.keys(roomVal.players) : [];
    const alreadyThere = existingPlayers.includes(selfId);
    if (!alreadyThere && existingPlayers.length >= 3) {
      setNetStatus('room is full (3/3)', 'err');
      NET.roomCode = '';
      ui.btnMpLeave.disabled = true;
      return;
    }

    let seed = roomVal && roomVal.seed ? (roomVal.seed >>> 0) : 0;
    if (!seed) {
      seed = ((Math.random() * 0xffffffff) >>> 0);
      await FB.update(roomRef, { seed, createdAt: FB.serverTimestamp() });
    }
    NET.seed = seed;

    const myState = {
      name: netName(),
      lane: player.lane,
      x: player.x,
      y: player.y,
      distance: 0,
      score: 0,
      coins: 0,
      alive: true,
      phase: G.phase || 'menu',
      ts: Date.now(),
    };
    await FB.set(myRef, myState);
    try { FB.onDisconnect(myRef).remove(); } catch (e) { /* ignore */ }

    NET.unsubRoom = FB.onValue(roomRef, (snapshot) => {
      const val = snapshot.val() || {};
      if (val.seed && !NET.seed) NET.seed = val.seed >>> 0;
      const players = val.players || {};
      const ids = Object.keys(players);
      // Remove peers that left.
      for (const id of Array.from(NET.peers.keys())) {
        if (!players[id]) removeRemotePeer(id);
      }
      // Update peers.
      let colorIndex = 1;
      for (const id of ids) {
        if (id === selfId) continue;
        let p = NET.peers.get(id);
        if (!p) {
          // Assign next available color.
          const used = new Set([PLAYER_COLORS[0]]);
          for (const ex of NET.peers.values()) used.add(ex.color);
          const color = PLAYER_COLORS.find((c) => !used.has(c)) || PLAYER_COLORS[colorIndex % PLAYER_COLORS.length];
          p = ensureRemotePeerWithColor(id, color);
        }
        if (!p) continue;
        const d = players[id] || {};
        p.name = String(d.name || p.name || 'Friend').slice(0, 12);
        p.lane = clamp((d.lane | 0), 0, 2);
        p.targetX = typeof d.x === 'number' ? d.x : LANE[p.lane];
        p.targetY = typeof d.y === 'number' ? d.y : 0;
        p.distance = Number(d.distance) || 0;
        p.score = Number(d.score) || 0;
        p.coins = Number(d.coins) || 0;
        p.alive = !!d.alive;
        p.phase = d.phase || 'playing';
        p.lastSeen = performance.now();
        colorIndex++;
      }
      setNetStatus('room ' + NET.roomCode + ' (' + (ids.length) + '/3)', 'live');
      renderLobbyPlayers();
      updateRaceBoard();
    });

    renderLobbyPlayers();
    updateRaceBoard();
  } catch (e) {
    console.warn('Room connect failed:', e);
    setNetStatus('connect failed', 'err');
    NET.roomCode = '';
    NET.unsubRoom = null;
    ui.btnMpLeave.disabled = true;
  }
}

function ensureRemotePeerWithColor(id, color) {
  if (id === selfId) return null;
  if (NET.peers.has(id)) return NET.peers.get(id);
  const visual = makeRemoteRunner(color);
  const p = {
    id, name: 'Friend', color,
    lane: 1, x: LANE[1], y: 0, targetX: LANE[1], targetY: 0,
    distance: 0, score: 0, coins: 0, alive: true, phase: 'menu',
    lastSeen: performance.now(), ...visual,
  };
  NET.peers.set(id, p);
  return p;
}

function netBroadcastState(force) {
  if (!FB || !NET.roomCode) return;
  const now = performance.now();
  if (!force && now - NET.lastSync < 120) return;
  NET.lastSync = now;
  const payload = {
    name: netName(),
    lane: player.lane,
    x: player.x,
    y: player.y,
    distance: G.distance,
    score: Math.floor(G.distance) + G.coins * CFG.coinValue,
    coins: G.coins,
    alive: G.phase === 'playing' || G.phase === 'paused',
    phase: G.phase,
    ts: Date.now(),
  };
  try {
    FB.update(FB.ref(FB.db, `rooms/${NET.roomCode}/players/${selfId}`), payload).catch(() => {});
  } catch (e) { /* ignore */ }
}

function netBroadcastHello() {
  netBroadcastState(true);
}

function beginRaceSeed() {
  if (NET.roomCode) {
    if (!NET.seed) NET.seed = ((Math.random() * 0xffffffff) >>> 0);
    gameRng = makeRng(NET.seed);
    // Persist seed so late joiners get same track.
    if (FB) {
      try { FB.update(FB.ref(FB.db, `rooms/${NET.roomCode}`), { seed: NET.seed }).catch(() => {}); } catch (e) {}
    }
  } else {
    gameRng = Math.random;
  }
}

function updateRemotePlayers(dt) {
  for (const p of NET.peers.values()) {
    p.x = dampV(p.x, p.targetX, 12, dt);
    p.y = dampV(p.y, p.targetY, 14, dt);
    // Place remote runner in world space relative to local distance.
    const relZ = -(p.distance - G.distance) * 0.18; // visual offset only
    const clampedZ = clamp(relZ, -90, 40);
    p.group.visible = p.phase !== 'menu';
    p.group.position.set(p.x, Math.max(0, p.y), clampedZ);
    p.group.rotation.y = Math.PI;

    // simple run animation
    p.runPhase += dt * (p.alive ? 10 : 0);
    const sw = Math.sin(p.runPhase);
    if (!p.alive) {
      p.body.rotation.x = 1.1;
      p.legL.rotation.x = -0.4;
      p.legR.rotation.x = 0.7;
      p.armL.rotation.x = 1.6;
      p.armR.rotation.x = -0.6;
    } else {
      p.body.rotation.x = 0;
      const airborne = p.y > 0.3;
      if (airborne) {
        p.legL.rotation.x = 0.9; p.legR.rotation.x = 0.2;
        p.armL.rotation.x = 2.2; p.armR.rotation.x = 2.2;
      } else {
        p.legL.rotation.x = sw * 0.8;
        p.legR.rotation.x = -sw * 0.8;
        p.armL.rotation.x = -sw * 0.8;
        p.armR.rotation.x = sw * 0.8;
      }
    }

    // name tag
    if (p.group.visible) {
      const v = p.group.position.clone();
      v.y += 3.3;
      v.project(camera);
      const onScreen = v.z < 1 && Math.abs(v.x) < 1.2 && Math.abs(v.y) < 1.2;
      p.tag.style.display = onScreen ? 'block' : 'none';
      if (onScreen) {
        p.tag.style.left = ((v.x * 0.5 + 0.5) * window.innerWidth) + 'px';
        p.tag.style.top = ((-v.y * 0.5 + 0.5) * window.innerHeight) + 'px';
        p.tag.textContent = p.name + (p.alive ? '' : ' 💥');
        p.tag.style.borderColor = p.color;
      }
    } else {
      p.tag.style.display = 'none';
    }
  }
}

function updateRaceBoard() {
  if (!NET.roomCode) { ui.raceBoard.innerHTML = ''; return; }
  const me = {
    id: selfId,
    name: netName(),
    color: PLAYER_COLORS[0],
    score: Math.floor(G.distance) + G.coins * CFG.coinValue,
    distance: G.distance,
    alive: G.phase === 'playing' || G.phase === 'paused',
    me: true,
  };
  const list = [me];
  for (const p of NET.peers.values()) {
    list.push({ id: p.id, name: p.name, color: p.color, score: p.score, distance: p.distance, alive: p.alive, me: false });
  }
  list.sort((a, b) => b.score - a.score || b.distance - a.distance);
  ui.raceBoard.innerHTML = list.map((p, i) => {
    const cls = 'race-row' + (p.me ? ' me' : '') + (!p.alive ? ' dim' : '');
    const tag = p.alive ? '' : '<span class="race-tag">OUT</span>';
    return '<div class="' + cls + '">' +
      '<span class="race-pos">' + (i + 1) + '</span>' +
      '<span class="mp-dot" style="background:' + p.color + '"></span>' +
      '<span class="race-name">' + escapeHtml(p.name) + '</span>' +
      '<span class="race-score">' + Math.floor(p.score).toLocaleString('en-US') + tag + '</span>' +
      '</div>';
  }).join('');
}

function renderRaceResult() {
  if (!NET.roomCode) { ui.raceResult.innerHTML = ''; ui.raceResult.classList.remove('show'); return; }
  const me = { id: selfId, name: netName(), color: PLAYER_COLORS[0], score: G.score, alive: false, me: true };
  const list = [me];
  for (const p of NET.peers.values()) list.push({ id: p.id, name: p.name, color: p.color, score: p.score, alive: p.alive, me: false });
  list.sort((a, b) => b.score - a.score);
  ui.raceResult.innerHTML = '<div class="mp-title" style="margin:2px 0 6px;color:#ffd36d;">RACE STANDINGS</div>' + list.map((p, i) => {
    return '<div class="race-row' + (p.me ? ' me' : '') + '">' +
      '<span class="race-pos">' + (i + 1) + '</span>' +
      '<span class="mp-dot" style="background:' + p.color + '"></span>' +
      '<span class="race-name">' + escapeHtml(p.name) + (p.me ? ' (you)' : '') + '</span>' +
      '<span class="race-score">' + Math.floor(p.score).toLocaleString('en-US') + '</span>' +
      '</div>';
  }).join('');
  ui.raceResult.classList.add('show');
}

/* ============================================================
   15. GAME FLOW
   ============================================================ */

function resetRun() {
  clearWorld();
  clearPowerChips();

  player.lane = 1;
  player.x = 0;
  player.y = 0;
  player.vy = 0;
  player.grounded = true;
  player.rolling = false;
  player.rollT = 0;
  player.rollAmount = 0;
  player.support = null;
  player.runPhase = 0;

  hero.position.set(0, 0, 0);
  hero.rotation.set(0, 0, 0);
  const b = hero.userData.body;
  b.rotation.set(0, 0, 0);
  b.position.set(0, 0, 0);
  b.scale.set(1, 1, 1);
  hero.userData.legL.rotation.set(0, 0, 0);
  hero.userData.legR.rotation.set(0, 0, 0);
  hero.userData.armL.rotation.set(0, 0, 0);
  hero.userData.armR.rotation.set(0, 0, 0);

  powers.magnet = 0;
  powers.boost = 0;

  G.speed = CFG.baseSpeed;
  G.distance = 0;
  G.coins = 0;
  G.score = 0;
  G.spawnCount = 0;
  G.spawnAcc = 0;
  G.nextGap = 30;
  G.shake = 0;
  G.deathT = 0;
  G.milestone = 500;
  G.time = 0;

  lastScore = -1;
  lastCoins = -1;
  shadow.material.opacity = 0.3;
  trackTex.offset.y = 0;
}

function startGame() {
  if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
  Sound.muted = G.muted;
  Sound.init();
  Sound.resume();
  Sound.setMuted(G.muted);

  beginRaceSeed();
  resetRun();
  prefillWorld();
  G.phase = 'playing';
  showScreen('hud');
  updateHUD();
  updatePowerHUD();
  updateRaceBoard();
  netBroadcastState(true);
  Sound.click();
}

function pauseGame() {
  if (G.phase !== 'playing') return;
  G.phase = 'paused';
  if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
  showScreen('pause');
}

function resumeGame() {
  if (G.phase !== 'paused') return;
  G.phase = 'playing';
  if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
  showScreen('hud');
  Sound.resume();
}

function enterMenu() {
  G.phase = 'menu';
  resetRun();
  G.speed = 8;
  gameRng = Math.random;

  // Attract-mode scenery
  coinLine(1, -34, 6, false);
  coinLine(0, -72, 6, true);
  coinLine(2, -110, 6, false);

  ui.startBest.textContent = G.best.toLocaleString('en-US');
  ui.raceResult.innerHTML = '';
  ui.raceResult.classList.remove('show');
  showScreen('start');
  updateRaceBoard();
  netBroadcastState(true);
}

function die() {
  if (G.phase !== 'playing') return;
  G.phase = 'dying';
  G.deathT = 0;
  G.shake = 0.8;
  player.rolling = false;
  Sound.crash();
  netBroadcastState(true);
  try {
    if (navigator.vibrate) navigator.vibrate(70);
  } catch (e) { /* ignore */ }
}

function finishDeath() {
  G.phase = 'over';
  G.score = Math.floor(G.distance) + G.coins * CFG.coinValue;

  const isBest = G.score > G.best;
  if (isBest) {
    G.best = G.score;
    store('best', G.best);
  }

  ui.overScore.textContent = G.score.toLocaleString('en-US');
  ui.overCoins.textContent = String(G.coins);
  ui.overBest.textContent = G.best.toLocaleString('en-US');
  ui.newBest.classList.toggle('show', isBest);
  renderRaceResult();
  showScreen('over');
  netBroadcastState(true);
}

function updateShake(dt) {
  if (G.shake > 0) G.shake = Math.max(0, G.shake - dt * 1.5);
}

/* ============================================================
   16. MAIN UPDATE
   ============================================================ */

function update(dt) {
  G.time += dt;

  if (G.phase === 'paused') {
    updateRemotePlayers(dt);
    return;
  }

  if (G.phase === 'menu') {
    moveWorld(8 * dt, dt);
    updateObjects(dt, false);
    animateHero(dt);
    updateRemotePlayers(dt);
    return;
  }

  if (G.phase === 'dying') {
    G.deathT += dt;
    updateShake(dt);
    animateHero(dt);
    updateRemotePlayers(dt);
    if (G.deathT > 0.9) finishDeath();
    return;
  }

  if (G.phase === 'over') {
    updateShake(dt);
    animateHero(dt);
    updateRemotePlayers(dt);
    return;
  }

  // --- playing ---
  const d = difficulty();
  G.speed = CFG.baseSpeed + (CFG.maxSpeed - CFG.baseSpeed) * (1 - Math.pow(1 - d, 1.5));
  const dz = G.speed * dt;
  G.distance += dz;

  moveWorld(dz, dt);
  updatePlayer(dt);

  if (G.phase === 'playing') {
    checkCollisions();
  }
  if (G.phase === 'playing') {
    updateObjects(dt, true);
    updatePowers(dt);
    updateSpawner(dt);
    updateHUD();
    updatePowerHUD();
    netBroadcastState(false);
    if (NET.room) updateRaceBoard();
  }

  animateHero(dt);
  updateShake(dt);
  updateRemotePlayers(dt);
}

/* ============================================================
   17. RESIZE / RENDER LOOP
   ============================================================ */

function onResize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  const aspect = w / Math.max(1, h);

  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(w, h, false);

  camera.aspect = aspect;
  camera.fov = aspect < 1 ? 60 + (1 - aspect) * 26 : 60;
  camera.fov = Math.min(camera.fov, 84);
  camera.updateProjectionMatrix();

  cameraBase.set(0, 5.6, aspect < 0.8 ? 10.8 : 9.2);
  camera.position.copy(cameraBase);
  camera.lookAt(cameraLook);
}

function render() {
  let sx = 0;
  let sy = 0;
  if (G.shake > 0) {
    sx = (Math.random() - 0.5) * G.shake * 1.5;
    sy = (Math.random() - 0.5) * G.shake * 1.1;
  }
  camera.position.set(cameraBase.x + sx, cameraBase.y + sy, cameraBase.z);
  camera.lookAt(cameraLook);
  renderer.render(scene, camera);
}

let lastFrame = performance.now();

function loop(now) {
  requestAnimationFrame(loop);
  const dt = Math.min(0.05, Math.max(0, (now - lastFrame) / 1000));
  lastFrame = now;
  update(dt);
  render();
}

/* ============================================================
   18. INPUT
   ============================================================ */

function moveLane(dir) {
  if (G.phase !== 'playing') return;
  const next = clamp(player.lane + dir, 0, 2);
  if (next !== player.lane) {
    player.lane = next;
    Sound.tone(520 + dir * 80, 0.06, { type: 'sine', vol: 0.05 });
  }
}

function doJump() {
  if (G.phase !== 'playing') return;
  if (!player.grounded) return;
  player.rolling = false;
  player.rollT = 0;
  player.vy = powers.boost > 0 ? CFG.jumpBoostV : CFG.jumpV;
  player.grounded = false;
  if (powers.boost > 0) Sound.boostJump();
  else Sound.jump();
}

function doRoll() {
  if (G.phase !== 'playing') return;
  if (!player.grounded) {
    // dive back down quickly
    if (player.vy > -20) player.vy = -22;
    return;
  }
  player.rolling = true;
  player.rollT = CFG.rollTime;
  Sound.roll();
}

const KEY_ACTIONS = {
  ArrowLeft: 'left', KeyA: 'left',
  ArrowRight: 'right', KeyD: 'right',
  ArrowUp: 'jump', KeyW: 'jump', Space: 'jump',
  ArrowDown: 'roll', KeyS: 'roll',
};

window.addEventListener('keydown', (e) => {
  if (e.repeat) return;

  if (e.code === 'Escape' || e.code === 'KeyP') {
    if (G.phase === 'playing') pauseGame();
    else if (G.phase === 'paused') resumeGame();
    e.preventDefault();
    return;
  }
  if (e.code === 'KeyM') {
    toggleMute();
    return;
  }

  const action = KEY_ACTIONS[e.code];
  if (!action) return;
  e.preventDefault();

  if (G.phase === 'menu') {
    if (action === 'jump') startGame();
    return;
  }
  if (G.phase === 'over') {
    if (action === 'jump') startGame();
    return;
  }
  if (G.phase === 'paused') return;

  if (action === 'left') moveLane(-1);
  else if (action === 'right') moveLane(1);
  else if (action === 'jump') doJump();
  else if (action === 'roll') doRoll();
}, { passive: false });

let touchStart = null;

canvas.addEventListener('touchstart', (e) => {
  const t = e.changedTouches[0];
  touchStart = { x: t.clientX, y: t.clientY, t: performance.now() };
  e.preventDefault();
}, { passive: false });

canvas.addEventListener('touchmove', (e) => {
  e.preventDefault();
}, { passive: false });

canvas.addEventListener('touchend', (e) => {
  if (!touchStart) return;
  const t = e.changedTouches[0];
  const dx = t.clientX - touchStart.x;
  const dy = t.clientY - touchStart.y;
  touchStart = null;
  e.preventDefault();

  if (G.phase !== 'playing') return;
  const adx = Math.abs(dx);
  const ady = Math.abs(dy);

  if (adx < 20 && ady < 20) {
    doJump();
    return;
  }
  if (adx > ady) moveLane(dx > 0 ? 1 : -1);
  else if (dy < 0) doJump();
  else doRoll();
}, { passive: false });

canvas.addEventListener('touchcancel', () => { touchStart = null; });

/* ============================================================
   19. BUTTON WIRING + STARTUP
   ============================================================ */

ui.btnPlay.addEventListener('click', startGame);
ui.btnAgain.addEventListener('click', startGame);
ui.btnPause.addEventListener('click', pauseGame);
ui.btnResume.addEventListener('click', resumeGame);
ui.btnQuit.addEventListener('click', enterMenu);
ui.btnMenu.addEventListener('click', enterMenu);
ui.btnSound.addEventListener('click', () => {
  toggleMute();
  Sound.init();
  Sound.resume();
  Sound.click();
});

ui.mpName.value = NET.name;
ui.mpName.addEventListener('change', () => { netName(); netBroadcastHello(); renderLobbyPlayers(); updateRaceBoard(); });
ui.mpRoom.addEventListener('input', () => { ui.mpRoom.value = ui.mpRoom.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6); });
ui.btnMpCreate.addEventListener('click', async () => {
  netName();
  const code = makeRoomCode();
  await connectRoom(code, true);
});
ui.btnMpJoin.addEventListener('click', async () => {
  netName();
  await connectRoom(ui.mpRoom.value, false);
});
ui.btnMpLeave.addEventListener('click', () => {
  if (NET.sendBye) { try { NET.sendBye({ bye: true }); } catch (e) {} }
  disconnectRoom();
});

window.addEventListener('resize', onResize);
window.addEventListener('orientationchange', () => setTimeout(onResize, 120));
window.addEventListener('beforeunload', () => {
  try {
    if (FB && NET.roomCode) FB.remove(FB.ref(FB.db, `rooms/${NET.roomCode}/players/${selfId}`));
  } catch (e) { /* ignore */ }
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden && G.phase === 'playing') pauseGame();
});

// Initial state
Sound.muted = G.muted;
ui.btnSound.classList.toggle('off', G.muted);
ui.btnSound.textContent = G.muted ? '✕' : '♪';
enterMenu();
onResize();
requestAnimationFrame(loop);

