/**
 * ScreenWall — a ring of holographic video screens you scroll into and click.
 *
 * Architecture (Unity translation in brackets):
 *   scene.js   builds the ring of screens from content/projects.json      [Scene + prefabs]
 *   hero.js    the big title with video playing inside the letters         [a fancy quad]
 *   camera     one PerspectiveCamera; position derives from scroll,
 *              and eases to a drill-down spot (all time-based, no tween lib) [Cinemachine, roughly]
 *   state      'wall' | 'detail'                                           [a tiny state machine]
 *   effects    EffectComposer + bloom; skipped on weak/mobile devices      [post-processing stack]
 *   router     #/p/<slug> deep links via pushState (hash routes work on any static host)
 *
 * The page is tall and empty; scrolling it drives the camera:
 *   0%  → 12%   fly from outside the ring, through the title, into the centre
 *   12% → 100%  rotate the ring so each screen comes to the front in turn
 * Dragging adds an offset on top. Clicking a screen dollies in and freezes scroll.
 *
 * Nothing in here knows what's on the screens. Edit content/projects.json.
 */

import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

import { buildWall, SCREEN_W, SCREEN_H } from './scene.js';
import { buildHero } from './hero.js';
import { makeMenu } from './menu.js';
import { makeNebula, makeTunnel, makeRays } from './space.js';
import { loadManifest } from './content.js';
import { AudioToggle } from './audio.js';
import { Sfx } from './sfx.js';

const sfx = new Sfx({ volume: 0.45 });

// ---------- Tunables: the knobs you'll actually want to turn ----------
const CONFIG = {
  viewpoint: 'outside',     // 'inside': you stand on the axis, screens wrap round you (concave)
                            // 'outside': you stand outside a drum of screens that face out (convex, like activetheory)
                            // override per visit with ?view=inside / ?view=outside on the URL
  ringRadius: 7.2,          // how far the screens sit from the centre
  wallBack: 3.6,            // inside: the resting camera sits this far behind the axis, so the wall view is further out
  outsideDistance: 9,       // outside: the resting camera sits this far in front of the active screen
  stepDeg: 72,              // degrees between neighbouring screens round the column
  helixPitch: SCREEN_H * 1.5, // vertical drop per screen: a half-screen gap between one's bottom and the next's top
  introSeconds: 2.6,        // the automatic fly-in through the title on load
  heroY: 2.6,               // the title floats this high above the top of the helix
  heroDistance: 14,         // where the camera starts (outside the ring) looking at the title
  dragSensitivity: 0.0045,  // radians per pixel of horizontal drag
  parallax: 0.3,            // how much the camera leans with the mouse
  dollyFill: 0.68,          // on drill-down, stop where the screen spans this fraction of the view width
  dollyDrop: 0.4,           // how far below the screen centre the camera sits (leaves room for the text)
  dollyDuration: 1.3,       // seconds (roughly; eases are exponential)
  bloom: { strength: 0.6, radius: 0.65, threshold: 0.72 },
  pagesPerScreen: 1,        // how much scrolling (in viewport heights) each step between screens gets
  playRange: 1,             // screens this many steps from the one in front keep their video playing; the rest pause
  adaptive: true,           // watch the frame rate and step the render resolution down on machines that can't keep up
  maxPixelRatio: 1.5,       // bloom at 2x on a 1440p screen is a lot of pixels
};

// The look: colours and a few shape knobs. Overridable from "site.look" in content/projects.json,
// so whoever owns the content never has to open this file. See README → "Changing the look".
const LOOK = {
  accent: 0x7ee8fa,         // key colour: lights, column glow, title rim, UI highlights
  accent2: 0x9d7bff,        // secondary: fill light, column streaks
  nebula: [0x1a1f5e, 0x4a1d6b, 0x0e6a78, 0x7a2a5a],   // sky: deep blue, violet, teal, magenta dust
  column: true,             // the glowing wormhole + rays down the middle
};

// Which side of the screens the viewer stands on. Everything below asks OUT rather than re-deriving it.
// Set from CONFIG here, and again by applyLook() once projects.json has been read.
let OUT = CONFIG.viewpoint === 'outside';
let ZSIGN = OUT ? -1 : 1;                                    // the camera lives on this side of the axis (z)

/** Fold "site.look" from projects.json into CONFIG / LOOK. Unknown keys are ignored; bad values are skipped. */
function applyLook(look = {}) {
  const num = (v, min, max) => (typeof v === 'number' && v >= min && v <= max) ? v : undefined;
  const hex = (v) => (typeof v === 'string' && /^#?[0-9a-f]{6}$/i.test(v)) ? parseInt(v.replace('#', ''), 16) : undefined;

  if (look.viewpoint === 'inside' || look.viewpoint === 'outside') CONFIG.viewpoint = look.viewpoint;
  const n = num(look.screensPerTurn, 3, 12); if (n) CONFIG.stepDeg = 360 / n;
  const gap = num(look.verticalGap, 0, 3);  if (gap !== undefined) CONFIG.helixPitch = SCREEN_H * (1 + gap);
  const r = num(look.ringRadius, 4, 20);    if (r) CONFIG.ringRadius = r;
  const b = num(look.bloom, 0, 2);          if (b !== undefined) CONFIG.bloom.strength = b;
  const intro = num(look.introSeconds, 0, 10); if (intro !== undefined) CONFIG.introSeconds = intro;
  if (typeof look.column === 'boolean') LOOK.column = look.column;
  const a = hex(look.accent);  if (a !== undefined) LOOK.accent = a;
  const a2 = hex(look.accent2); if (a2 !== undefined) LOOK.accent2 = a2;
  if (Array.isArray(look.nebula) && look.nebula.length === 4 && look.nebula.every((c) => hex(c) !== undefined)) {
    LOOK.nebula = look.nebula.map(hex);
  }

  // ?view=inside / ?view=outside on the URL still wins, for comparing the two
  const v = new URLSearchParams(location.search).get('view');
  if (v === 'inside' || v === 'outside') CONFIG.viewpoint = v;
  OUT = CONFIG.viewpoint === 'outside';
  ZSIGN = OUT ? -1 : 1;

  // Push the colours into everything that was created before the manifest arrived
  const css = (c) => '#' + c.toString(16).padStart(6, '0');
  document.documentElement.style.setProperty('--accent', css(LOOK.accent));
  document.documentElement.style.setProperty('--accent-2', css(LOOK.accent2));
  keyLight.color.set(LOOK.accent);
  fillLight.color.set(LOOK.accent2);
  if (bloomPass) bloomPass.strength = CONFIG.bloom.strength;
}
/** Camera z for a given distance from the active screen's face (the active screen sits at z = -ringRadius). */
const introZ = () => OUT ? -(CONFIG.ringRadius + CONFIG.heroDistance) : CONFIG.heroDistance;
const restZ = () => OUT ? -(CONFIG.ringRadius + CONFIG.outsideDistance) : CONFIG.wallBack;

const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const isSmallScreen = window.matchMedia('(max-width: 768px)').matches;
const usePostFX = !isSmallScreen && !prefersReducedMotion;

// ---------- DOM ----------
const $ = (sel) => document.querySelector(sel);
const app = $('#app');
const loader = $('#loader');
const loaderPct = $('#loader-pct');
const scrollSpace = $('#scroll-space');
const heroCopy = $('#hero-copy');
const detail = $('#detail');
const detailClose = $('#detail-close');
const detailKicker = $('#detail-kicker');
const detailTitle = $('#detail-title');
const detailBlurb = $('#detail-blurb');
const detailLink = $('#detail-link');
const hint = $('#hint');
const sitemap = $('#sitemap ul');

// ---------- Renderer / scene / camera ----------
const renderer = new THREE.WebGLRenderer({ antialias: !usePostFX, powerPreference: 'high-performance' });
// Quality tiers: a fraction of the capped device pixel ratio. Tier 0 is full quality; the frame-time
// watchdog in tick() steps down a tier when the machine sustains < ~40 fps. Never steps back up (no flapping).
const QUALITY_TIERS = [1, 0.75, 0.6];
let qualityTier = 0;
const pixelRatioFor = (tier) => Math.max(0.6, Math.min(window.devicePixelRatio, CONFIG.maxPixelRatio) * QUALITY_TIERS[tier]);
renderer.setPixelRatio(pixelRatioFor(0));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.1;
renderer.domElement.style.touchAction = 'pan-y';   // vertical swipes still scroll on touch
app.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = null;                        // the nebula sphere is the sky
// A neutral studio environment gives the metal bezels something to reflect (no image files needed)
{
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  pmrem.dispose();
}
scene.fog = new THREE.FogExp2(0x06070a, 0.022);

const camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.1, 250);   // far must clear the sky sphere from wherever the camera stands
camera.position.set(0, CONFIG.heroY, introZ() + ZSIGN * 4);

scene.add(new THREE.AmbientLight(0x8899aa, 0.5));
const keyLight = new THREE.PointLight(0x7ee8fa, 8, 40, 1.4);
keyLight.position.set(0, 4, 0);
scene.add(keyLight);
const fillLight = new THREE.PointLight(0x9d7bff, 5, 40, 1.4);
fillLight.position.set(-6, -2, 4);
scene.add(fillLight);


// Dust: a few hundred drifting points for depth
const dust = makeDust(600, CONFIG.ringRadius * 2);
scene.add(dust);

// ---------- Post-processing ----------
let composer = null;
let bloomPass = null;
if (usePostFX) {
  // 4× multisampling so edges (bezels, glass) don't step; the composer owns this target
  const buf = renderer.getDrawingBufferSize(new THREE.Vector2());         // canvas pixels, not CSS pixels
  const msaaTarget = new THREE.WebGLRenderTarget(buf.x, buf.y, { samples: 4, type: THREE.HalfFloatType });
  composer = new EffectComposer(renderer, msaaTarget);
  composer.setPixelRatio(renderer.getPixelRatio());
  composer.setSize(window.innerWidth, window.innerHeight);
  composer.addPass(new RenderPass(scene, camera));
  bloomPass = new UnrealBloomPass(
    new THREE.Vector2(window.innerWidth, window.innerHeight),
    CONFIG.bloom.strength, CONFIG.bloom.radius, CONFIG.bloom.threshold
  );
  composer.addPass(bloomPass);
  composer.addPass(new OutputPass());
}

// ---------- State ----------
const state = {
  mode: 'wall',            // 'wall' | 'detail'
  progress: 0,             // 0..1 scroll position
  ringAngle: 0,            // current rotation of the ring
  dragOffset: 0,           // extra rotation from dragging, on top of scroll
  dragging: false,
  dragStartX: 0,
  dragStartOffset: 0,
  dragMoved: 0,
  mouse: new THREE.Vector2(0, 0),
  active: null,            // the screen currently drilled into
  lookWeight: 0,           // 0 = look along the scroll path, 1 = look at the active screen
  introDone: false,
  intro: 0,                // 1 → 0 during the automatic fly-in
  lastTick: 0,
  camTarget: new THREE.Vector3(),   // where the camera eases to while drilled in
  wall: null,
  hero: null,
};
const camBase = new THREE.Vector3(0, CONFIG.heroY, introZ());   // where scroll says the camera should be

// Debug handle (harmless in production; handy in the console): __screenwall.camera.position etc.
// snapshot(w) renders a frame and returns it as a JPEG data URL — useful for headless checks.
window.__screenwall = {
  state, camera, camBase, CONFIG, renderer,
  get quality() { return { tier: qualityTier, pixelRatio: renderer.getPixelRatio(), frameMs: +frameEMA.toFixed(1) }; },
  playing() { return state.wall.screens.filter((s) => s.wantPlay).map((s) => s.data.slug); },
  snapshot(q = 0.5) {
    if (composer) composer.render(); else renderer.render(scene, camera);
    return renderer.domElement.toDataURL('image/jpeg', q);
  },
};

// ---------- Boot ----------
boot().catch((err) => {
  console.error(err);
  loader.querySelector('.loader-text').textContent = 'SOMETHING BROKE — CHECK THE CONSOLE';
});

async function boot() {
  // Canvas text (title, menus) must not be drawn before the webfont is in
  try { await Promise.race([document.fonts.load('800 100px Inter'), new Promise((r) => setTimeout(r, 2500))]); } catch {}
  const manifest = await loadManifest();
  const site = manifest.site ?? {};
  applyLook(site.look);
  document.title = site.title ?? 'Screen Wall';
  if (site.brand) $('#brand').innerHTML = site.brand;
  if (site.tagline) $('#hero-tagline').textContent = site.tagline;

  for (const p of manifest.projects) {
    const li = document.createElement('li');
    const a = document.createElement('a');
    a.href = `#/p/${p.slug}`;
    a.textContent = p.title;
    li.appendChild(a);
    sitemap.appendChild(li);
  }

  // Scroll runway: one viewport for the fly-in + one per screen
  const pages = 1 + (manifest.projects.length - 1) * CONFIG.pagesPerScreen;
  scrollSpace.style.height = `${pages * 100}vh`;

  state.wall = buildWall(manifest.projects, {
    radius: CONFIG.ringRadius,
    pitch: CONFIG.helixPitch,
    stepDeg: CONFIG.stepDeg,
    facing: OUT ? 'out' : 'in',
    onProgress: (pct) => { loaderPct.textContent = Math.round(pct); },
  });
  scene.add(state.wall.group);
  const bottom = -(manifest.projects.length - 1) * CONFIG.helixPitch;
  dust.position.y = bottom / 2;
  dust.scale.y = 1 + Math.abs(bottom) / 8;

  // Backdrop: nebula sky, a wormhole tube and rays from the axis. Inside: the tube wraps round you,
  // outside the ring. Outside: it's the glowing column the screens hang around, inside the ring.
  const tubeR = OUT ? CONFIG.ringRadius - 2.4 : CONFIG.ringRadius + 2.6;
  state.space = [makeNebula(90, { octaves: isSmallScreen ? 3 : 5, colors: LOOK.nebula })];
  if (LOOK.column) {
    state.space.push(
      makeTunnel({ radius: tubeR, top: CONFIG.heroY + 8, bottom: bottom - 10, seenFrom: OUT ? 'outside' : 'inside', accent: LOOK.accent, accent2: LOOK.accent2 }),
      makeRays({ count: 5, length: tubeR, top: CONFIG.heroY + 8, bottom: bottom - 10, corridorFade: !OUT, accent: LOOK.accent }),
    );
  }
  for (const sp of state.space) scene.add(sp.mesh);

  state.hero = buildHero({
    text: site.heroText ?? (site.title ?? 'SCREEN WALL').toUpperCase(),
    video: site.heroVideo ?? 'videos/hero.mp4',
    accent: LOOK.accent,
    width: 13,
  });
  // Above the top screen: on the axis (inside), or over the front of the drum facing the camera (outside)
  state.hero.mesh.position.set(0, CONFIG.heroY, OUT ? -CONFIG.ringRadius : 0);
  if (OUT) state.hero.mesh.rotation.y = Math.PI;
  scene.add(state.hero.mesh);
  onResize();                                   // sets FOV for the aspect and fits the title

  new AudioToggle($('#audio-toggle'), site.audio ?? 'audio/ambient.mp3');

  bindInput();
  // Browsers that blocked autoplay (iOS low-power mode etc.) allow it after the first gesture
  const kick = () => {
    for (const sc of state.wall.screens) if (sc.wantPlay) sc.video?.play?.().catch(() => {});
    if (state.heroPlaying !== false) state.hero.video?.play?.().catch(() => {});
    window.removeEventListener('pointerdown', kick); window.removeEventListener('keydown', kick);
  };
  window.addEventListener('pointerdown', kick); window.addEventListener('keydown', kick);
  window.addEventListener('resize', onResize);
  window.addEventListener('popstate', routeFromURL);
  window.addEventListener('hashchange', routeFromURL);
  window.addEventListener('scroll', onScroll, { passive: true });

  await Promise.all([state.wall.ready, state.hero.ready]);
  loader.classList.add('hide');
  onScroll();
  renderer.setAnimationLoop(tick);
  // Watchdog: if requestAnimationFrame stalls (occluded window, throttled tab), keep ticking slowly
  // so scroll/state never freeze and the frame stays current.
  setInterval(() => { if (performance.now() - state.lastTick > 400) tick(); }, 250);
  routeFromURL();

  // Intro: an automatic fly-in through the title. state.intro runs 1 → 0 on wall-clock time in tick(),
  // so it can't get stuck on a throttled tab. Scrolling only ever moves between screens.
  state.intro = (prefersReducedMotion || state.mode === 'detail') ? 0 : 1;
  updateFromScroll();
  camera.position.copy(camBase);
  state.introDone = true;
}

// ---------- Scroll → camera path ----------
function onScroll() {
  const max = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
  state.progress = THREE.MathUtils.clamp(window.scrollY / max, 0, 1);
}

function updateFromScroll() {
  const p = state.progress;
  const n = state.wall.screens.length;
  const step = state.wall.step;

  // Scroll → position along the helix, 0 .. n-1. Each step gets an equal slice of scroll; within a
  // slice the camera eases from one screen to the next with a dwell at each end, so a screen sits
  // centred for a while instead of sliding past.
  const u = p * (n - 1);
  const i = Math.floor(u);
  const f = THREE.MathUtils.smoothstep(u - i, 0.25, 0.75);
  const scrollAngle = (i + f) * step;

  // Hard stops: dragging and arrow keys can't carry the view past the first or last screen
  const minOff = -scrollAngle, maxOff = (n - 1) * step - scrollAngle;
  state.dragOffset = THREE.MathUtils.clamp(state.dragOffset, minOff, maxOff);

  // Intro fly-in (1 → 0): from above and outside the column, through the title, down to screen 0
  const k = state.intro ?? 0;
  const ease = 1 - k * k * (3 - 2 * k);                       // 0 at the start of the intro, 1 when it's over
  const titleGap = (1 - ease) * (step / 2);                    // hold the column half a step off so the title has clean space
  state.targetAngle = scrollAngle + titleGap + state.dragOffset;

  // Corkscrew: the camera is exactly level with the screen it's on, and descends/climbs with the turn
  const turns = (state.targetAngle - titleGap) / step;
  camBase.set(
    0,
    THREE.MathUtils.lerp(CONFIG.heroY, 0, ease) - turns * state.wall.pitch,
    THREE.MathUtils.lerp(introZ(), restZ(), ease)
  );
  state.flyEase = ease;

  state.hero.setOpacity(1 - THREE.MathUtils.smoothstep(ease, 0.45, 0.92));
  heroCopy.style.opacity = String(1 - THREE.MathUtils.smoothstep(ease, 0.05, 0.4));

  if (state.mode === 'wall') hint.textContent = ease < 1 ? '' : 'Scroll · drag · arrows · click a screen';

  // One whoosh as the fly-in lands
  if (ease >= 0.999 && !state.flownIn) { state.flownIn = true; sfx.play('whoosh'); }
}

// ---------- Input ----------
function bindInput() {
  const el = renderer.domElement;
  const raycaster = new THREE.Raycaster();

  const setMouse = (e) => state.mouse.set((e.clientX / window.innerWidth) * 2 - 1, -(e.clientY / window.innerHeight) * 2 + 1);

  el.addEventListener('pointerdown', (e) => {
    if (state.mode !== 'wall') return;
    setMouse(e);                                   // taps don't send a move first
    state.dragging = true;
    state.dragMoved = 0;
    state.dragStartX = e.clientX;
    state.dragStartOffset = state.dragOffset;
    el.setPointerCapture(e.pointerId);
  });

  el.addEventListener('pointermove', (e) => {
    setMouse(e);
    if (state.mode === 'detail') { surfacePointer(raycaster, false); return; }
    if (!state.dragging) {
      const over = pick(raycaster);
      el.style.cursor = over ? 'pointer' : 'grab';
      if (over && over !== state.hovered) sfx.play('hover', { rate: 0.95 + Math.random() * 0.1 });
      state.hovered = over;
      return;
    }
    const dx = e.clientX - state.dragStartX;
    state.dragMoved = Math.max(state.dragMoved, Math.abs(dx));
    state.dragOffset = state.dragStartOffset + dx * CONFIG.dragSensitivity;
  });

  el.addEventListener('pointerup', (e) => {
    if (state.mode === 'detail') { setMouse(e); surfacePointer(raycaster, true); return; }
    if (!state.dragging) return;
    state.dragging = false;
    el.releasePointerCapture(e.pointerId);
    if (state.dragMoved < 6) {
      setMouse(e);
      const hit = pick(raycaster);
      if (hit) openProject(hit, true);
    }
  });

  // Keyboard: the whole site works without a mouse.
  //   wall    ← ↑ previous screen · → ↓ next screen · Enter open the one in front
  //   detail  ← → hop to the neighbouring project · ↑ ↓ walk the menu rows · Enter open the row · Esc back
  window.addEventListener('keydown', (e) => {
    const k = e.key;
    const nav = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Enter', 'Escape', ' '].includes(k);
    if (!nav || e.metaKey || e.ctrlKey || e.altKey) return;
    e.preventDefault();                               // arrows would otherwise also scroll the runway
    if (state.mode === 'wall') {
      const step = state.wall.step;
      if (k === 'ArrowLeft' || k === 'ArrowUp') state.dragOffset -= step;
      if (k === 'ArrowRight' || k === 'ArrowDown') state.dragOffset += step;
      if (k === 'Enter' || k === ' ') { const s = frontScreen(); if (s) openProject(s, true); }
    } else {
      const screen = state.active;
      if (k === 'Escape') closeProject(true);
      if (k === 'ArrowLeft') hopProject(-1);
      if (k === 'ArrowRight') hopProject(1);
      if ((k === 'ArrowUp' || k === 'ArrowDown') && screen?.menu) {
        const links = screen.menu.rows.filter((r) => r.link);
        if (links.length) {
          const cur = links.findIndex((r) => r.index === screen.keyRow);
          const next = links[(cur + (k === 'ArrowDown' ? 1 : -1) + links.length) % links.length];
          screen.keyRow = next.index;
          screen.menu.setHover(next.index);
          screen.ripple(0.5, (next.v0 + next.v1) / 2, elapsed, false);
          sfx.play('hover');
        }
      }
      if (k === 'Enter' && screen?.menu) {
        const row = screen.menu.rows.find((r) => r.index === screen.keyRow);
        if (row?.link) { sfx.play('click'); window.open(row.link, '_blank', 'noopener'); }
      }
    }
  });

  detailClose.addEventListener('click', () => closeProject(true));

  /** Pointer over the drilled-in screen: ripples, the hand, menu hover, and clicks on items. */
  function surfacePointer(rc, isClick) {
    const screen = state.active;
    if (!screen) return;
    rc.setFromCamera(state.mouse, camera);
    const hit = rc.intersectObject(screen.hit, false)[0];
    if (!hit) { screen.setPointer(-1, -1, false); screen.menu?.setHover(-1); el.style.cursor = ''; return; }
    const u = hit.uv.x, v = hit.uv.y;
    screen.setPointer(u, v, true);
    screen.ripple(u, v, elapsed, isClick);
    el.style.cursor = 'none';
    const row = screen.menu?.rowAt(u, v) ?? null;
    screen.menu?.setHover(row ? row.index : -1);
    if (isClick && row?.link) { sfx.play('click'); window.open(row.link, '_blank', 'noopener'); }
  }

  function pick(rc) {
    if (state.mode !== 'wall' || (state.intro ?? 0) > 0.2) return null;
    rc.setFromCamera(state.mouse, camera);
    const hits = rc.intersectObjects(state.wall.hitTargets, false);
    return hits.length ? hits[0].object.userData.screen : null;
  }
}

/** The screen most directly in front of the camera. */
function frontScreen() {
  let best = null, bestDot = -Infinity;
  const fwd = new THREE.Vector3(); camera.getWorldDirection(fwd);
  const tmp = new THREE.Vector3();
  for (const s of state.wall.screens) {
    s.root.getWorldPosition(tmp).sub(camera.position).normalize();
    const d = tmp.dot(fwd);
    if (d > bestDot) { bestDot = d; best = s; }
  }
  return best;
}

// ---------- Drill-down ----------
function openProject(screen, pushURL) {
  if (state.mode === 'detail') return;
  state.mode = 'detail';
  state.active = screen;
  document.body.classList.add('locked');           // freeze page scroll
  hint.textContent = 'Esc · back';
  if (pushURL) history.pushState({ slug: screen.data.slug }, '', `#/p/${screen.data.slug}`);
  sfx.play('click');

  detailKicker.textContent = screen.data.kicker ?? '';
  detailTitle.textContent = screen.data.title;
  detailBlurb.textContent = screen.data.blurb ?? '';
  if (screen.data.link) { detailLink.href = screen.data.link; detailLink.hidden = false; }
  else detailLink.hidden = true;
  detail.classList.add('open');
  detail.setAttribute('aria-hidden', 'false');

  // Camera goes to a point on the line from the ring centre through the screen, just short of its face
  // (inside) or just outside it (outside). The target is where the screen WILL be once the ring has
  // finished turning (state.targetAngle), so a keyboard hop mid-turn lands in the right place.
  // tick() eases towards camTarget / lookWeight / detailFactor targets with wall-clock time.
  const eff = screen.angle - state.targetAngle;
  const target = new THREE.Vector3(Math.sin(eff) * CONFIG.ringRadius, screen.height, -Math.cos(eff) * CONFIG.ringRadius);
  const dir = target.clone().setY(0).normalize();
  // Stop where the screen fills ~dollyFill of the view width, but never further back than the resting view
  // (portrait phones have a narrow view, so there we simply turn to face the screen).
  const hfov = 2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.aspect);
  const maxDist = OUT ? CONFIG.outsideDistance : CONFIG.ringRadius + CONFIG.wallBack;
  const dist = Math.min(maxDist, (SCREEN_W / 2) / Math.tan((CONFIG.dollyFill * hfov) / 2));
  state.camTarget.copy(target).addScaledVector(dir, OUT ? dist : -dist);
  state.camTarget.y -= CONFIG.dollyDrop;          // sit a little low so the screen rides high and text fits below
  for (const s of state.wall.screens) s.detailTarget = (s === screen) ? 1 : 0.08;
  if (prefersReducedMotion) { camera.position.copy(state.camTarget); state.lookWeight = 1; }
  screen.setAudible?.(true);
  screen.keyRow = -1;

  // The screen becomes the menu (if the project has items); the surface goes fluid either way
  if (!screen.menu && screen.data.items?.length) { screen.menu = makeMenu(screen.data); screen.setMenu(screen.menu.texture); }
  screen.menuTarget = screen.menu ? 1 : 0;
  screen.clearFluid();
  screen.ripple(0.5, 0.5, elapsed + 0.6, true);   // a ripple blooms from the centre as we arrive
}

function closeProject(pushURL) {
  if (state.mode !== 'detail') return;
  const screen = state.active;
  state.mode = 'wall';
  state.active = null;
  document.body.classList.remove('locked');
  if (pushURL) history.pushState({}, '', location.pathname + location.search);
  sfx.play('back');

  detail.classList.remove('open');
  detail.setAttribute('aria-hidden', 'true');

  for (const s of state.wall.screens) s.detailTarget = 1;
  if (screen) { screen.menuTarget = 0; screen.clearFluid(); screen.menu?.setHover(-1); }
  renderer.domElement.style.cursor = '';
  if (prefersReducedMotion) state.lookWeight = 0;
  screen?.setAudible?.(false);
  // camera.position eases back to camBase in tick()
}

/** While drilled in: slide to the previous/next project without surfacing. The ring turns a step
 *  underneath you, the camera drops/climbs one pitch, and the new screen fades up as the menu. */
function hopProject(dir) {
  const from = state.active;
  if (!from) return;
  const next = state.wall.screens[from.index + dir];
  if (!next) { sfx.play('hover', { rate: 0.7 }); return; }          // hard stop at either end
  closeProject(false);
  state.dragOffset += dir * state.wall.step;
  updateFromScroll();
  openProject(next, true);
}

function routeFromURL() {
  const m = location.hash.match(/^#\/p\/([^/]+)/);
  if (m) {
    const screen = state.wall.screens.find((s) => s.data.slug === m[1]);
    if (screen) {
      // Jump the scroll to the end of the fly-in and point the ring at this screen
      const max = document.documentElement.scrollHeight - window.innerHeight;
      state.intro = 0;
      window.scrollTo(0, max * (screen.index / Math.max(1, state.wall.screens.length - 1)));
      onScroll();
      updateFromScroll();
      state.dragOffset = screen.angle - (state.targetAngle - state.dragOffset);
      updateFromScroll();
      state.ringAngle = state.targetAngle;
      state.wall.group.rotation.y = state.ringAngle;
      camera.position.copy(camBase);
      state.introDone = true;
      openProject(screen, false);
      return;
    }
  }
  closeProject(false);
}

// ---------- Frame loop ----------
const clock = new THREE.Clock();
const lookAt = new THREE.Vector3();
const activePos = new THREE.Vector3();
const tmpV = new THREE.Vector3();
const fwd = new THREE.Vector3();
const nrm = new THREE.Vector3();
const sizeV = new THREE.Vector2();
let elapsed = 0;

function tick() {
  const dt = Math.min(clock.getDelta(), 0.25);   // real elapsed time, capped so a stalled tab doesn't jump
  elapsed += dt;
  state.lastTick = performance.now();

  // Missed-resize guard (some embedded browsers don't fire 'resize' reliably)
  const size = renderer.getSize(sizeV);
  if ((size.x !== window.innerWidth || size.y !== window.innerHeight) && window.innerWidth > 0) onResize();

  onScroll();            // poll as well as listen: scroll events can be dropped on throttled tabs
  updateFromScroll();

  // Ring rotation eases toward the scroll+drag target (frame-rate independent)
  state.ringAngle += (state.targetAngle - state.ringAngle) * (1 - Math.exp(-6 * dt));
  state.wall.group.rotation.y = state.ringAngle;

  // Camera position: follow the scroll path on the wall, or ease to the drill-down spot
  if (state.mode === 'wall') {
    if (state.intro > 0) state.intro = Math.max(0, state.intro - dt / CONFIG.introSeconds);
    camera.position.lerp(camBase, 1 - Math.exp(-7 * dt));
  } else {
    camera.position.lerp(state.camTarget, 1 - Math.exp(-(6 / CONFIG.dollyDuration) * dt));
  }
  // Aim blend and per-screen dimming ease the same way
  const lookGoal = state.mode === 'detail' ? 1 : 0;
  state.lookWeight += (lookGoal - state.lookWeight) * (1 - Math.exp(-(6 / CONFIG.dollyDuration) * dt));
  for (const s of state.wall.screens) {
    s.detailFactor = s.detailFactor ?? 1;
    s.detailFactor += ((s.detailTarget ?? 1) - s.detailFactor) * (1 - Math.exp(-5 * dt));
  }

  // Camera aim: forward along -Z with mouse parallax, blended toward the active screen
  const px = state.mode === 'wall' ? state.mouse.x * CONFIG.parallax * ZSIGN : 0;   // screen-right is world -x when we look along +z
  const py = state.mode === 'wall' ? state.mouse.y * CONFIG.parallax * 0.6 : 0;
  lookAt.set(px, camera.position.y + py - (1 - (state.flyEase ?? 1)) * 1.6, camera.position.z - ZSIGN * 10);
  if (state.active) {
    state.active.root.getWorldPosition(activePos);
    activePos.y -= CONFIG.dollyDrop * 0.9;
    lookAt.lerp(activePos, state.lookWeight);
  }
  camera.lookAt(lookAt);

  // Screens: brighter when facing the camera, dimmed during drill-down
  camera.getWorldDirection(fwd);
  for (const s of state.wall.screens) {
    s.update?.(dt, elapsed);
    s.easeMenu(dt);
    s.root.getWorldPosition(tmpV).sub(camera.position).normalize();
    const facing = THREE.MathUtils.clamp(tmpV.dot(fwd), 0, 1);
    let vis = (0.45 + 0.55 * facing) * (s.detailFactor ?? 1);
    if (OUT) {
      // From outside, the far side of the drum shows the backs of screens through the gaps: fade those
      s.root.getWorldDirection(nrm);                                        // +z of the screen = the way it faces
      const front = THREE.MathUtils.smoothstep(-nrm.dot(tmpV), -0.25, 0.5); // tmpV points camera → screen
      vis *= 0.25 + 0.75 * front;
    }
    s.setDim(vis);
  }

  // Video focus: only the screen in front and its neighbours decode; drilled in, only the active one.
  // The hero video runs only while the title is actually visible.
  {
    const front = Math.round(state.targetAngle / state.wall.step);
    for (const s of state.wall.screens) {
      const on = state.mode === 'detail' ? s === state.active : Math.abs(s.index - front) <= CONFIG.playRange;
      if (on !== s.wantPlay) s.setPlaying(on);
    }
    const heroOn = (state.flyEase ?? 1) < 0.95;
    if (heroOn !== state.heroPlaying) {
      state.heroPlaying = heroOn;
      const hv = state.hero.video;
      if (hv) { if (heroOn) hv.play().catch(() => {}); else hv.pause(); }
    }
  }

  state.hero.update(elapsed);
  for (const sp of state.space ?? []) sp.update(elapsed);
  dust.rotation.y += dt * 0.01;

  if (composer) composer.render();
  else renderer.render(scene, camera);

  watchFrameRate(dt);
}

/** Adaptive quality: if frames sustain under ~40 fps for ~2 s of wall-clock time, drop a tier. */
let slowTime = 0, frameEMA = 16;
function watchFrameRate(dt) {
  if (!CONFIG.adaptive || document.hidden || (state.intro ?? 0) > 0) return;   // the intro is deliberately heavy
  frameEMA += (dt * 1000 - frameEMA) * 0.1;              // dt is already capped at 250 ms, so a stall counts as "slow", not "infinite"
  slowTime = frameEMA > 25 ? slowTime + dt : Math.max(0, slowTime - dt * 2);
  if (slowTime > 2 && qualityTier < QUALITY_TIERS.length - 1) {
    qualityTier += 1;
    slowTime = 0; frameEMA = 16;
    const pr = pixelRatioFor(qualityTier);
    renderer.setPixelRatio(pr);
    composer?.setPixelRatio(pr);
    onResize();
    console.info(`[screenwall] slow frames — render scale down to tier ${qualityTier} (${pr.toFixed(2)}x)`);
  }
}

function onResize() {
  const w = window.innerWidth, h = window.innerHeight;
  camera.aspect = w / h;
  // Portrait gets a wider vertical FOV so the ring still fits side to side
  camera.fov = camera.aspect < 1 ? THREE.MathUtils.lerp(90, 50, camera.aspect) : 50;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
  composer?.setSize(w, h);
  fitHero();
  onScroll();
}

/** Scale the title so it never overflows the viewport, whatever the aspect (phones, narrow panes). */
function fitHero() {
  if (!state.hero) return;
  const dist = CONFIG.heroDistance;                                   // camera-to-title distance at scroll 0
  const visibleH = 2 * dist * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const visibleW = visibleH * camera.aspect;
  const heroW = state.hero.mesh.geometry.parameters.width;
  const s = Math.min(1, (visibleW * 0.86) / heroW);
  state.hero.mesh.scale.setScalar(s);
}

function makeDust(count, spread) {
  const pos = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    pos[i * 3] = (Math.random() - 0.5) * spread * 2;
    pos[i * 3 + 1] = (Math.random() - 0.5) * 8;
    pos[i * 3 + 2] = (Math.random() - 0.5) * spread * 2;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const mat = new THREE.PointsMaterial({ color: 0x9fd9e6, size: 0.035, transparent: true, opacity: 0.55, depthWrite: false });
  return new THREE.Points(geo, mat);
}
