/**
 * space.js — the backdrop. All procedural, no image files.
 *
 *   makeNebula(radius)        a sky sphere seen from inside: layered noise clouds in deep
 *                             blue/violet/teal, a dense star field, a few bright stars for bloom
 *   makeTunnel(opts)          a soft wormhole tube around the corkscrew: light streams down its
 *                             walls, additive, fades at both ends
 *   makeRays(opts)            a few long translucent planes radiating from the axis, slowly
 *                             rotating — god rays seen from inside the column
 *
 * Each returns { mesh, update(t) }.
 */

import * as THREE from 'three';

// ---------- shared GLSL noise ----------
const noiseGLSL = /* glsl */`
  float hash1(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  float vnoise(vec3 x) {
    vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(hash1(i + vec3(0,0,0)), hash1(i + vec3(1,0,0)), f.x),
                   mix(hash1(i + vec3(0,1,0)), hash1(i + vec3(1,1,0)), f.x), f.y),
               mix(mix(hash1(i + vec3(0,0,1)), hash1(i + vec3(1,0,1)), f.x),
                   mix(hash1(i + vec3(0,1,1)), hash1(i + vec3(1,1,1)), f.x), f.y), f.z);
  }
  float fbm(vec3 p, int oct) {
    float a = 0.5, s = 0.0;
    for (int i = 0; i < 6; i++) {
      if (i >= oct) break;
      s += a * vnoise(p); p = p * 2.03 + vec3(1.7, 9.2, 3.1); a *= 0.5;
    }
    return s;
  }
`;

// ---------- Nebula sky ----------
export function makeNebula(radius = 90, { octaves = 5, colors = [0x1a1f5e, 0x4a1d6b, 0x0e6a78, 0x7a2a5a] } = {}) {
  const material = new THREE.ShaderMaterial({
    uniforms: {
      time: { value: 0 },
      octaves: { value: octaves },
      cA: { value: new THREE.Color(colors[0]) },   // deep blue   — dust, with cB
      cB: { value: new THREE.Color(colors[1]) },   // violet
      cC: { value: new THREE.Color(colors[2]) },   // teal        — wisps, with cD
      cD: { value: new THREE.Color(colors[3]) },   // magenta dust
    },
    vertexShader: /* glsl */`
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */`
      uniform float time; uniform int octaves;
      uniform vec3 cA, cB, cC, cD;
      varying vec3 vDir;
      ${noiseGLSL}
      void main() {
        vec3 d = normalize(vDir);
        vec3 p = d * 3.2 + vec3(0.0, time * 0.004, 0.0);

        // Clouds: two layers with different scales, shaped by a large-scale mask so there's empty sky too
        float mask = smoothstep(0.28, 0.7, fbm(d * 1.3 + 11.0, 3));
        float n1 = fbm(p, octaves);
        float n2 = fbm(p * 2.1 + 5.0, octaves);
        float dust = pow(max(n1 - 0.3, 0.0) * 1.6, 1.8) * mask;
        float wisps = pow(max(n2 - 0.42, 0.0) * 2.2, 2.2) * mask;

        vec3 col = vec3(0.012, 0.014, 0.024);                       // base space
        col += mix(cA, cB, smoothstep(0.2, 0.8, n2)) * dust * 1.25;
        col += mix(cC, cD, smoothstep(0.3, 0.7, n1)) * wisps * 0.95;
        col += cA * 0.08 * mask;                                     // faint ambient glow in the dusty regions
        // a faint bright core in the densest dust, like a lit cloud
        col += vec3(0.9, 0.75, 0.6) * pow(dust * wisps, 1.5) * 1.6;

        // Star field: three cell sizes for depth. Position-hashed so it's stable.
        vec3 s = d * 420.0;
        vec3 cell = floor(s); vec3 f = fract(s) - 0.5;
        float h = hash1(cell);
        float star = 0.0;
        if (h > 0.985) {
          vec3 off = (vec3(hash1(cell + 1.3), hash1(cell + 7.1), hash1(cell + 3.7)) - 0.5) * 0.8;
          float dist = length(f - off);
          float size = 0.05 + 0.10 * hash1(cell + 2.2);
          star = smoothstep(size, 0.0, dist) * (0.4 + 0.6 * hash1(cell + 5.5));
        }
        // sparse bright stars with a slow twinkle (bloom picks these up)
        vec3 s2 = d * 90.0; vec3 cell2 = floor(s2); vec3 f2 = fract(s2) - 0.5;
        float h2 = hash1(cell2 + 9.9);
        float big = 0.0;
        if (h2 > 0.994) {
          vec3 off2 = (vec3(hash1(cell2 + 4.3), hash1(cell2 + 8.1), hash1(cell2 + 0.7)) - 0.5) * 0.7;
          float dist2 = length(f2 - off2);
          float tw = 0.75 + 0.25 * sin(time * (1.5 + hash1(cell2) * 3.0) + hash1(cell2 + 3.0) * 6.28);
          big = smoothstep(0.08, 0.0, dist2) * 2.2 * tw;
          // tiny diffraction cross
          big += (smoothstep(0.012, 0.0, abs(f2.x - off2.x)) + smoothstep(0.012, 0.0, abs(f2.y - off2.y))) * smoothstep(0.25, 0.0, dist2) * 0.35 * tw;
        }
        vec3 starCol = mix(vec3(0.85, 0.9, 1.0), vec3(1.0, 0.85, 0.7), hash1(cell + 0.3));
        col += starCol * star * 0.9 + vec3(0.9, 0.95, 1.0) * big;

        gl_FragColor = vec4(col, 1.0);
      }
    `,
    side: THREE.BackSide,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 48, 32), material);
  mesh.renderOrder = -10;
  return { mesh, update(t) { material.uniforms.time.value = t; } };
}

// ---------- Wormhole tunnel ----------
export function makeTunnel({ radius = 9.5, top = 6, bottom = -24, accent = 0x7ee8fa, accent2 = 0x9d7bff, seenFrom = 'inside' } = {}) {
  const height = top - bottom;
  const material = new THREE.ShaderMaterial({
    uniforms: {
      time: { value: 0 },
      cA: { value: new THREE.Color(accent) },
      cB: { value: new THREE.Color(accent2) },
      top: { value: top }, bottom: { value: bottom },
    },
    vertexShader: /* glsl */`
      varying vec3 vPos; varying vec3 vNormalW; varying vec3 vViewDir;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vPos = wp.xyz;
        vNormalW = normalize(mat3(modelMatrix) * normal);
        vViewDir = normalize(cameraPosition - wp.xyz);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */`
      uniform float time; uniform vec3 cA, cB; uniform float top, bottom;
      varying vec3 vPos; varying vec3 vNormalW; varying vec3 vViewDir;
      ${noiseGLSL}
      void main() {
        float ang = atan(vPos.z, vPos.x);
        float y = vPos.y;
        // streaks: noise stretched along y, flowing downward
        vec3 q = vec3(ang * 7.0, y * 0.22 + time * 0.45, 0.0);
        float streak = fbm(q, 5);
        streak = pow(smoothstep(0.42, 0.85, streak), 1.8);
        // thin bright filaments
        float fil = pow(smoothstep(0.66, 0.96, vnoise(vec3(ang * 22.0, y * 0.9 + time * 1.2, 2.0))), 2.5);
        // fade at both ends and at grazing angles so the tube reads as a soft volume
        float ends = smoothstep(bottom, bottom + 6.0, y) * smoothstep(top, top - 6.0, y);
        float graze = pow(abs(dot(normalize(vNormalW), normalize(vViewDir))), 0.6);
        vec3 col = mix(cB, cA, smoothstep(0.2, 0.8, vnoise(vec3(ang * 1.5, y * 0.05, time * 0.1))));
        float a = (streak * 0.45 + fil * 0.7) * ends * graze;
        gl_FragColor = vec4(col * a * 0.8, a * 0.22);
      }
    `,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: seenFrom === 'outside' ? THREE.FrontSide : THREE.BackSide,
  });
  const geo = new THREE.CylinderGeometry(radius, radius, height, 96, 1, true);
  const mesh = new THREE.Mesh(geo, material);
  mesh.position.y = (top + bottom) / 2;
  mesh.renderOrder = -5;
  return { mesh, update(t) { material.uniforms.time.value = t; } };
}

// ---------- God rays from the axis ----------
export function makeRays({ count = 5, length = 11, top = 6, bottom = -24, accent = 0x7ee8fa, corridorFade = true } = {}) {
  const group = new THREE.Group();
  const height = top - bottom;
  const material = new THREE.ShaderMaterial({
    uniforms: { time: { value: 0 }, c: { value: new THREE.Color(accent) }, corridorOn: { value: corridorFade ? 1.0 : 0.0 } },
    vertexShader: /* glsl */`
      varying vec2 vUv; varying float vCamDist; varying vec3 vWorld;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorld = wp.xyz;
        vCamDist = distance(wp.xyz, cameraPosition);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */`
      uniform float time; uniform vec3 c; uniform float corridorOn; varying vec2 vUv; varying float vCamDist; varying vec3 vWorld;
      ${noiseGLSL}
      void main() {
        // A plane can pass straight through the eye, which makes the interpolated uv explode;
        // clamp first and never let a NaN reach the framebuffer (bloom would smear it into black blocks).
        vec2 uv = clamp(vUv, 0.0, 1.0);
        // bright at the axis (u = 0), fading outward; soft top/bottom; gentle flicker along the length
        float radial = pow(1.0 - uv.x, 2.4);
        float ends = smoothstep(0.0, 0.12, uv.y) * smoothstep(1.0, 0.88, uv.y);
        float n = 0.7 + 0.3 * vnoise(vec3(uv.x * 4.0, uv.y * 14.0 - time * 0.25, time * 0.05));
        // invisible close to the camera, and in the corridor between the camera and the screen it faces
        float near = smoothstep(2.5, 8.0, vCamDist);
        float corridor = mix(1.0, smoothstep(0.9, 3.0, abs(vWorld.x)), corridorOn);   // only needed with the camera on the axis
        float a = radial * ends * n * near * corridor * 0.22;
        if (!(a == a) || a < 0.0) a = 0.0;
        gl_FragColor = vec4(c * a, a);
      }
    `,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const geo = new THREE.PlaneGeometry(length, height, 1, 1);
  geo.translate(length / 2, 0, 0);                 // u = 0 sits on the axis
  const rays = [];
  for (let i = 0; i < count; i++) {
    const m = new THREE.Mesh(geo, material);
    m.rotation.y = (i / count) * Math.PI * 2 + 0.3;
    m.position.y = (top + bottom) / 2;
    m.renderOrder = -4;
    group.add(m); rays.push(m);
  }
  return {
    mesh: group,
    update(t) {
      material.uniforms.time.value = t;
      group.rotation.y = t * 0.035;                // one lap every ~3 minutes
    },
  };
}
