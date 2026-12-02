/**
 * hero.js — big title text with video playing inside the letters.
 *
 * How: render the text to an offscreen canvas as a white-on-black mask, use that
 * as the alpha of a plane whose colour comes from a video texture. The plane sits
 * in 3D so it gets bloom, parallax and the camera swoop like everything else.
 */

import * as THREE from 'three';
import { loadVideo } from './scene.js';

const vert = /* glsl */`
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;
const frag = /* glsl */`
  uniform sampler2D map;     // video
  uniform sampler2D mask;    // text, white on black
  uniform float opacity;
  uniform float time;
  uniform vec3 glow;
  varying vec2 vUv;

  void main() {
    float m = texture2D(mask, vUv).r;
    if (m < 0.02) discard;

    // Slow drift so the footage moves through the letters even when the video is calm
    vec2 uv = vUv;
    uv.x += sin(time * 0.15) * 0.02;
    vec3 col = texture2D(map, uv).rgb * 0.72;   // keep the footage under the bloom threshold
    col = max(col, glow * 0.22);                 // never let the letters go black (paused video, dark frame)

    // A little lift on the brightest bits so the letters sparkle without blowing out
    float luma = dot(col, vec3(0.299, 0.587, 0.114));
    col += glow * smoothstep(0.6, 1.0, luma) * 0.25;

    // Thin bright rim at the letter edges (mask gradient approximation via smoothstep bands)
    float rim = smoothstep(0.02, 0.25, m) * (1.0 - smoothstep(0.25, 0.6, m));
    col += glow * rim * 0.5;

    gl_FragColor = vec4(col, opacity * m);
  }
`;

export function buildHero({ text, video, accent = 0x7ee8fa, width = 9 }) {
  const mask = makeTextMask(text);
  const aspect = mask.image.width / mask.image.height;
  const geo = new THREE.PlaneGeometry(width, width / aspect);

  const material = new THREE.ShaderMaterial({
    uniforms: {
      map: { value: mask },        // placeholder until the video arrives
      mask: { value: mask },
      opacity: { value: 1 },
      time: { value: 0 },
      glow: { value: new THREE.Color(accent) },
    },
    vertexShader: vert,
    fragmentShader: frag,
    transparent: true,
    depthWrite: false,
  });

  const mesh = new THREE.Mesh(geo, material);

  const ready = loadVideo(video).then((v) => {
    const tex = new THREE.VideoTexture(v);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = false;
    material.uniforms.map.value = tex;
    api.video = v;
  }).catch((err) => {
    console.warn(`[screenwall] hero video: ${err.message} — text will show as plain glow`);
    material.uniforms.map.value = makeFlatTexture(accent);
  });

  const api = {
    mesh,
    material,
    ready,
    video: null,
    update(t) { material.uniforms.time.value = t; },
    setOpacity(v) { material.uniforms.opacity.value = v; mesh.visible = v > 0.01; },
  };
  return api;
}

function makeTextMask(text) {
  const w = 4096;                                   // crisp on a 4K display when the title fills the width
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');

  const font = (px) => `800 ${px}px Inter, "Helvetica Neue", Arial, sans-serif`;
  ctx.letterSpacing = '-0.04em';                    // tight, modern tracking (ignored where unsupported)
  let px = 820;
  ctx.font = font(px);
  let tw = ctx.measureText(text).width;
  if (tw > w * 0.92) { px = Math.floor(px * (w * 0.92) / tw); ctx.font = font(px); tw = ctx.measureText(text).width; }

  canvas.width = w;
  canvas.height = Math.ceil(px * 1.15);
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.font = font(px);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#fff';
  ctx.fillText(text, w / 2, canvas.height / 2 + px * 0.04);

  const tex = new THREE.CanvasTexture(canvas);
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  return tex;
}

function makeFlatTexture(color) {
  const c = document.createElement('canvas'); c.width = c.height = 2;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#' + new THREE.Color(color).getHexString();
  ctx.fillRect(0, 0, 2, 2);
  return new THREE.CanvasTexture(c);
}
