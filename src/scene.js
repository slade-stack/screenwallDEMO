/**
 * scene.js — turns a list of projects into a ring of holographic screens.
 *
 * Each screen is a small group:
 *   [glass panel]  a translucent slab with a faint tint
 *   [video layer]  the video, run through a hologram shader (tint, scanlines, edge fade, flicker)
 *   [edge frame]   thin glowing outline — bloom picks this up
 *   [hit target]   invisible, slightly oversized, for clicks
 *
 * If content/models/monitor.glb exists, each screen uses that model instead of the glass slab:
 * the mesh named "Screen" gets the video; everything else is kept as-is. Drop a model in,
 * reload, done. No model → glass panels. Either way nothing in here knows what the videos are.
 */

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { asset } from './content.js';

export const SCREEN_W = 4.2;              // world units
export const SCREEN_H = SCREEN_W * 9 / 16;
const MODEL_URL = asset('models/monitor.glb');
const BEZEL = 0.09;               // world units; the metal frame around each screen (~6px at the dwell distance)

// ---------- Hologram shader for the video layer ----------
const holoVert = /* glsl */`
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;
const MAX_RIPPLES = 16;
const holoFrag = /* glsl */`
  uniform sampler2D map;        // video (or NO SIGNAL)
  uniform sampler2D menuMap;    // menu drawn on a canvas; used when menuMix > 0
  uniform float menuMix;        // 0 = video, 1 = menu over ghosted video
  uniform vec3 tint;
  uniform float opacity;
  uniform float time;
  uniform float tintAmount;     // 0 = natural colour, 1 = fully tinted
  uniform float scanStrength;
  uniform vec3 ripples[${MAX_RIPPLES}];   // x, y in uv; z = time the ripple started
  uniform int rippleCount;
  uniform vec2 pointer;         // pointer position in uv (the "hand")
  uniform float pointerOn;      // 0..1
  uniform float aspect;         // screen width / height, so ripples are round
  varying vec2 vUv;

  void main() {
    // --- fluid displacement: sum of decaying rings from recent pointer positions ---
    vec2 disp = vec2(0.0);
    float height = 0.0;
    for (int i = 0; i < ${MAX_RIPPLES}; i++) {
      if (i >= rippleCount) break;
      vec2 d = (vUv - ripples[i].xy) * vec2(aspect, 1.0);
      float dist = length(d);
      float age = time - ripples[i].z;
      float radius = age * 0.55;                         // wave speed
      float ring = dist - radius;
      float env = exp(-age * 2.1) * exp(-ring * ring * 70.0) * smoothstep(0.0, 0.03, age);
      float wave = sin(ring * 48.0 - age * 6.0) * env;
      disp += normalize(d + 1e-5) * wave * 0.022 / vec2(aspect, 1.0);
      height += wave;
    }
    // the hand itself: a soft dimple that follows the pointer
    vec2 pd = (vUv - pointer) * vec2(aspect, 1.0);
    float pdist = length(pd);
    float hand = pointerOn * exp(-pdist * pdist * 420.0);
    disp -= normalize(pd + 1e-5) * hand * 0.012 / vec2(aspect, 1.0);

    vec2 uv = clamp(vUv + disp, 0.001, 0.999);

    vec3 vid = texture2D(map, uv).rgb;
    float luma = dot(vid, vec3(0.299, 0.587, 0.114));
    vec3 col = mix(vid, tint * (0.35 + luma * 1.1), tintAmount);

    // menu layer: ghost the video, lay the menu over it
    if (menuMix > 0.001) {
      vec4 m = texture2D(menuMap, uv);
      vec3 ghosted = col * 0.35;
      col = mix(col, ghosted + m.rgb * m.a, menuMix);
    }

    // specular glints on the wave crests + a glow under the hand
    col += tint * max(height, 0.0) * 0.4;
    col += tint * hand * 0.5;

    // scanlines + a slow rolling band
    float scan = 0.5 + 0.5 * sin(uv.y * 1400.0);
    col *= 1.0 - scanStrength * scan * 0.5;
    float band = smoothstep(0.0, 0.08, abs(fract(uv.y - time * 0.08) - 0.5));
    col += tint * (1.0 - band) * 0.025;

    // fade toward the edges so the slab reads as glass, not a sticker
    float ex = smoothstep(0.0, 0.08, vUv.x) * smoothstep(0.0, 0.08, 1.0 - vUv.x);
    float ey = smoothstep(0.0, 0.10, vUv.y) * smoothstep(0.0, 0.10, 1.0 - vUv.y);
    float edge = ex * ey;

    // subtle flicker
    float flicker = 0.985 + 0.015 * sin(time * 23.0 + vUv.y * 10.0);

    gl_FragColor = vec4(col * flicker, opacity * (0.35 + 0.65 * edge));
  }
`;

export function makeHoloMaterial(texture, accent, opts = {}) {
  return new THREE.ShaderMaterial({
    uniforms: {
      map: { value: texture },
      tint: { value: new THREE.Color(accent) },
      opacity: { value: opts.opacity ?? 0.85 },
      time: { value: 0 },
      tintAmount: { value: opts.tintAmount ?? 0.38 },
      scanStrength: { value: opts.scanStrength ?? 0.10 },
      menuMap: { value: texture },
      menuMix: { value: 0 },
      ripples: { value: Array.from({ length: MAX_RIPPLES }, () => new THREE.Vector3(0, 0, -100)) },
      rippleCount: { value: 0 },
      pointer: { value: new THREE.Vector2(-1, -1) },
      pointerOn: { value: 0 },
      aspect: { value: 16 / 9 },
    },
    vertexShader: holoVert,
    fragmentShader: holoFrag,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

// ---------- Wall builder ----------
export function buildWall(projects, { radius, pitch = 0, stepDeg = 72, facing = 'in', onProgress }) {
  const group = new THREE.Group();
  const screens = [];
  const hitTargets = [];
  const step = THREE.MathUtils.degToRad(stepDeg);   // angle between neighbours; the helix just keeps winding

  let loaded = 0;
  const readyPromises = [];

  // Try the custom model once; share it between all screens
  const modelPromise = loadModel().catch((err) => {
    console.info(`[screenwall] no custom model (${err.message}) — using glass panels`);
    return null;
  });

  projects.forEach((data, i) => {
    const angle = i * step;
    const screen = makeScreen(data, i, modelPromise);
    screen.angle = angle;
    screen.index = i;

    // On a helix: each screen a step round AND a step down, at its own height.
    // facing 'in'  → screens look at the axis (the viewer stands inside the column, wall is concave)
    // facing 'out' → screens look away from it (the viewer stands outside a drum of screens, convex)
    // pitch = 0 gives the old flat ring.
    screen.height = -i * pitch;
    const x = Math.sin(angle) * radius, z = -Math.cos(angle) * radius;
    screen.root.position.set(x, screen.height, z);
    if (facing === 'out') screen.root.lookAt(x * 2, screen.height, z * 2);
    else screen.root.lookAt(0, screen.height, 0);

    group.add(screen.root);
    screens.push(screen);
    hitTargets.push(screen.hit);

    readyPromises.push(screen.ready.then(() => {
      loaded += 1;
      onProgress?.((loaded / projects.length) * 100);
    }));
  });

  return { group, screens, hitTargets, step, pitch, ready: Promise.all(readyPromises) };
}

function makeScreen(data, index, modelPromise) {
  const root = new THREE.Group();
  const accent = data.accent ?? 0x7ee8fa;

  // Glass slab
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x0b1220,
    roughness: 0.18,
    metalness: 0.1,
    transparent: true,
    opacity: 0.42,
    clearcoat: 1,
    clearcoatRoughness: 0.2,
    envMapIntensity: 0.35,
    side: THREE.DoubleSide,
  });
  const glass = new THREE.Mesh(new THREE.BoxGeometry(SCREEN_W + BEZEL * 2, SCREEN_H + BEZEL * 2, 0.06), glassMat);
  glass.position.z = -0.06;
  root.add(glass);

  // Video layer (starts on the NO SIGNAL fallback)
  const fallback = makeNoSignalTexture(data.title, index);
  const videoMat = makeHoloMaterial(fallback.texture, accent);
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(SCREEN_W, SCREEN_H), videoMat);
  root.add(plane);

  // Bezel: a light brushed-metal frame that picks up the room reflections, with a thin accent glow inside
  const frameMat = new THREE.MeshStandardMaterial({
    color: 0x6f7a82, metalness: 0.95, roughness: 0.34, envMapIntensity: 0.55, transparent: true, opacity: 1,
    emissive: new THREE.Color(accent), emissiveIntensity: 0.04,
  });
  const frame = makeBezel(SCREEN_W, SCREEN_H, BEZEL, 0.07, frameMat);
  frame.position.z = 0.0;
  root.add(frame);
  const innerGlowMat = new THREE.MeshBasicMaterial({ color: accent, transparent: true, opacity: 0.55, toneMapped: false });
  const innerGlow = makeBezel(SCREEN_W, SCREEN_H, 0.012, 0.005, innerGlowMat);
  innerGlow.position.z = 0.085;    // in front of the bezel's bevel, so the two never z-fight
  root.add(innerGlow);

  // Hit target
  const hit = new THREE.Mesh(
    new THREE.PlaneGeometry(SCREEN_W + 0.4, SCREEN_H + 0.4),
    new THREE.MeshBasicMaterial({ visible: false })
  );
  hit.position.z = 0.05;
  root.add(hit);

  const screen = {
    root, hit, data, accent, angle: 0,
    glassMat, videoMat, frameMat,
    fallbackUpdate: fallback.update,
    video: null,
    update(dt, t) {
      videoMat.uniforms.time.value = t;
      if (!this.video) this.fallbackUpdate(dt);
    },
    // Called by main.js when drilling in/out: 1 = fully visible, 0 = dimmed
    setDim(v) {
      videoMat.uniforms.opacity.value = 0.85 * v;
      frameMat.opacity = v;
      innerGlowMat.opacity = 0.55 * v;
      glassMat.opacity = 0.42 * v;
    },
    setAudible(on) { if (this.video) this.video.muted = !on || !window.__screenwallAudio; },
    // Only screens in focus decode video. Off-screen ones are paused AND stop uploading their texture,
    // which is the real cost on weak GPUs (a paused <video> would otherwise still be re-uploaded every frame).
    wantPlay: true,
    setPlaying(on) {
      this.wantPlay = on;
      const v = this.video;
      if (!v) return;
      if (on && v.paused) v.play().catch(() => {});
      else if (!on && !v.paused) v.pause();
    },

    // ---- fluid surface ----
    rippleHead: 0,
    lastRipple: null,
    /** Drop a ripple at uv (0..1). Throttled by distance so a moving hand leaves a trail, not a blur. */
    ripple(u, v, now, force = false) {
      const last = this.lastRipple;
      if (!force && last && Math.hypot(u - last.x, v - last.y) < 0.035 && now - last.t < 0.4) return;
      const arr = videoMat.uniforms.ripples.value;
      arr[this.rippleHead].set(u, v, now);
      this.rippleHead = (this.rippleHead + 1) % arr.length;
      videoMat.uniforms.rippleCount.value = Math.min(arr.length, videoMat.uniforms.rippleCount.value + 1);
      this.lastRipple = { x: u, y: v, t: now };
    },
    setPointer(u, v, on) {
      videoMat.uniforms.pointer.value.set(u, v);
      videoMat.uniforms.pointerOn.value = on ? 1 : 0;
    },
    clearFluid() {
      videoMat.uniforms.rippleCount.value = 0;
      videoMat.uniforms.pointerOn.value = 0;
      this.lastRipple = null;
    },
    // ---- menu surface ----
    menuTarget: 0,
    setMenu(texture) { videoMat.uniforms.menuMap.value = texture ?? videoMat.uniforms.map.value; },
    easeMenu(dt) {
      const u = videoMat.uniforms.menuMix;
      u.value += (this.menuTarget - u.value) * (1 - Math.exp(-5 * dt));
    },
  };
  hit.userData.screen = screen;

  // Swap the video in when it's ready
  const videoReady = loadVideo(data.video).then((video) => {
    const tex = new THREE.VideoTexture(video);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = false;
    // Upload a new frame only while the video is actually advancing
    tex.update = function () { if (!video.paused && video.readyState >= video.HAVE_CURRENT_DATA) this.needsUpdate = true; };
    videoMat.uniforms.map.value = tex;
    screen.video = video;
    if (!screen.wantPlay) video.pause();
  }).catch((err) => {
    console.warn(`[screenwall] "${data.title}": ${err.message} — showing NO SIGNAL instead`);
  });

  // If a custom model turns up, replace the glass slab with it
  const modelReady = modelPromise.then((gltf) => {
    if (!gltf) return;
    const model = gltf.scene.clone(true);
    fitToWidth(model, SCREEN_W + 0.16);
    model.traverse((o) => {
      if (!o.isMesh) return;
      if (/^screen$/i.test(o.name)) o.material = videoMat;   // the face that plays video
      else if (o.material) { o.material = o.material.clone(); o.material.transparent = true; }
    });
    root.remove(glass); root.remove(plane); root.remove(frame); root.remove(innerGlow);
    root.add(model);
    screen.model = model;
    screen.setDim = (v) => {
      videoMat.uniforms.opacity.value = 0.85 * v;
      model.traverse((o) => { if (o.isMesh && o.material !== videoMat) o.material.opacity = v; });
    };
  });

  screen.ready = Promise.all([videoReady, modelReady]);
  return screen;
}

function loadModel() {
  return new Promise((resolve, reject) => {
    // Cheap existence check first so a missing file doesn't throw a scary 404 into the console
    fetch(MODEL_URL, { method: 'HEAD' }).then((r) => {
      if (!r.ok || !/model|octet|gltf/i.test(r.headers.get('content-type') ?? '')) return reject(new Error('no monitor.glb'));
      new GLTFLoader().load(MODEL_URL, resolve, undefined, () => reject(new Error('monitor.glb failed to parse')));
    }).catch(() => reject(new Error('no monitor.glb')));
  });
}

/** A rectangular frame of width `t` and depth `d` around a w×h opening, as one mesh. */
function makeBezel(w, h, t, d, material) {
  const shape = new THREE.Shape();
  shape.moveTo(-w / 2 - t, -h / 2 - t); shape.lineTo(w / 2 + t, -h / 2 - t);
  shape.lineTo(w / 2 + t, h / 2 + t);   shape.lineTo(-w / 2 - t, h / 2 + t); shape.closePath();
  const hole = new THREE.Path();
  hole.moveTo(-w / 2, -h / 2); hole.lineTo(-w / 2, h / 2); hole.lineTo(w / 2, h / 2); hole.lineTo(w / 2, -h / 2); hole.closePath();
  shape.holes.push(hole);
  const geo = new THREE.ExtrudeGeometry(shape, { depth: d, bevelEnabled: true, bevelThickness: d * 0.4, bevelSize: t * 0.25, bevelSegments: 2 });
  geo.translate(0, 0, -d / 2);
  return new THREE.Mesh(geo, material);
}

function fitToWidth(obj, width) {
  const box = new THREE.Box3().setFromObject(obj);
  const size = new THREE.Vector3(); box.getSize(size);
  const s = width / Math.max(size.x, 1e-6);
  obj.scale.setScalar(s);
  const center = new THREE.Vector3(); box.getCenter(center).multiplyScalar(s);
  obj.position.sub(center);
}

export function loadVideo(src) {
  return new Promise((resolve, reject) => {
    if (!src) return reject(new Error('no "video" set in projects.json'));
    const video = document.createElement('video');
    video.src = asset(src);
    video.crossOrigin = 'anonymous';
    video.loop = true;
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';

    const fail = (msg) => () => reject(new Error(msg));
    const timer = setTimeout(fail('took too long to load (missing file? wrong name?)'), 15000);

    video.addEventListener('error', fail(`could not load ${video.src} (missing, or not H.264 mp4?)`), { once: true });
    video.addEventListener('loadeddata', () => {
      clearTimeout(timer);
      video.play().then(() => resolve(video)).catch(() => resolve(video));
    }, { once: true });
    video.load();
  });
}

/** Animated "NO SIGNAL" static, so a missing file is obvious at a glance. */
export function makeNoSignalTexture(title, index) {
  const w = 384, h = 216;
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d');
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const noise = ctx.createImageData(w, h);
  let t = index * 1.7;

  function update(dt) {
    t += dt;
    const d = noise.data;
    for (let i = 0; i < d.length; i += 4) {
      const v = (Math.random() * 90) | 0;
      d[i] = v; d[i + 1] = v + 8; d[i + 2] = v + 14; d[i + 3] = 255;
    }
    ctx.putImageData(noise, 0, 0);
    ctx.fillStyle = '#cfefff';
    ctx.font = 'bold 26px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('NO SIGNAL', w / 2, h / 2 - 6);
    ctx.font = '14px monospace';
    ctx.fillStyle = '#8fb4bd';
    ctx.fillText(title.toUpperCase(), w / 2, h / 2 + 22);
    texture.needsUpdate = true;
  }
  update(0);
  return { texture, update };
}
