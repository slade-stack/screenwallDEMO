#!/usr/bin/env node
/**
 * npm run check — tells you what's wrong with content/ before you find out in the browser.
 * Checks: projects.json parses, every video exists, sizes are sane, optional audio exists.
 */
import { readFileSync, existsSync, statSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const content = resolve(root, 'content');
const manifestPath = resolve(content, 'projects.json');

let problems = 0;
const bad = (msg) => { problems++; console.log(`  ✗ ${msg}`); };
const ok = (msg) => console.log(`  ✓ ${msg}`);
const warn = (msg) => console.log(`  ! ${msg}`);

console.log('\nScreenWall content check\n');

if (!existsSync(manifestPath)) {
  bad('content/projects.json is missing');
  process.exit(1);
}

let json;
try {
  json = JSON.parse(readFileSync(manifestPath, 'utf8'));
  ok('projects.json parses');
} catch (e) {
  bad(`projects.json is not valid JSON: ${e.message}`);
  process.exit(1);
}

const projects = Array.isArray(json) ? json : (json.projects ?? []);
if (!projects.length) bad('no projects listed');

const seen = new Set();
projects.forEach((p, i) => {
  const label = p.title ? `"${p.title}"` : `project #${i + 1}`;
  if (!p.title) bad(`${label} has no title`);
  if (!p.video) { bad(`${label} has no "video"`); return; }

  const slug = p.slug || p.title?.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
  if (seen.has(slug)) bad(`${label} has the same slug as another project (${slug})`);
  seen.add(slug);

  const file = resolve(content, p.video);
  if (!existsSync(file)) { bad(`${label}: video not found at content/${p.video}`); return; }
  const mb = statSync(file).size / 1024 / 1024;
  if (!/\.mp4$/i.test(p.video)) warn(`${label}: ${p.video} isn't .mp4 — Safari may refuse it`);
  if (mb > 8) warn(`${label}: ${p.video} is ${mb.toFixed(1)} MB — aim for 1–2 MB (short loop, 720p, H.264)`);
  else ok(`${label}: ${p.video} (${mb.toFixed(2)} MB)`);
});

const site = Array.isArray(json) ? {} : (json.site ?? {});

// site.look — every key optional; the site ignores a bad value, so flag it here instead
if (site.look && typeof site.look === 'object') {
  const L = site.look;
  const isHex = (v) => typeof v === 'string' && /^#?[0-9a-f]{6}$/i.test(v);
  const inRange = (v, lo, hi) => typeof v === 'number' && v >= lo && v <= hi;
  const known = ['viewpoint', 'screensPerTurn', 'verticalGap', 'ringRadius', 'column', 'accent', 'accent2', 'nebula', 'bloom', 'introSeconds'];
  const before = problems;
  for (const k of Object.keys(L)) if (!known.includes(k)) warn(`look.${k} isn't a setting the site knows about (typo?)`);
  if ('viewpoint' in L && !['inside', 'outside'].includes(L.viewpoint)) bad('look.viewpoint must be "inside" or "outside"');
  if ('screensPerTurn' in L && !inRange(L.screensPerTurn, 3, 12)) bad('look.screensPerTurn must be a number from 3 to 12');
  if ('verticalGap' in L && !inRange(L.verticalGap, 0, 3)) bad('look.verticalGap must be a number from 0 to 3 (in screen heights)');
  if ('ringRadius' in L && !inRange(L.ringRadius, 4, 20)) bad('look.ringRadius must be a number from 4 to 20');
  if ('bloom' in L && !inRange(L.bloom, 0, 2)) bad('look.bloom must be a number from 0 to 2');
  if ('introSeconds' in L && !inRange(L.introSeconds, 0, 10)) bad('look.introSeconds must be a number from 0 to 10');
  if ('column' in L && typeof L.column !== 'boolean') bad('look.column must be true or false');
  for (const k of ['accent', 'accent2']) if (k in L && !isHex(L[k])) bad(`look.${k} must be a hex colour like "#7ee8fa"`);
  if ('nebula' in L && !(Array.isArray(L.nebula) && L.nebula.length === 4 && L.nebula.every(isHex))) bad('look.nebula must be a list of exactly 4 hex colours');
  if (problems === before) ok('look settings are valid');
}
for (const p of projects) {
  if (p.accent && !(typeof p.accent === 'string' && /^#?[0-9a-f]{6}$/i.test(p.accent))) warn(`"${p.title}": accent should be a hex colour like "#7ee8fa"`);
}

const hero = site.heroVideo ?? 'videos/hero.mp4';
if (existsSync(resolve(content, hero))) ok(`hero video: ${hero}`);
else warn(`no hero video at content/${hero} — the title will show as plain glow`);

const audio = site.audio ?? 'audio/ambient.mp3';
if (existsSync(resolve(content, audio))) ok(`audio: ${audio}`);
else warn(`no audio at content/${audio} — that's fine, the audio button just stays hidden`);

for (const s of ['hover', 'click', 'back', 'whoosh']) {
  if (existsSync(resolve(content, `sfx/${s}.mp3`))) ok(`sfx: ${s}.mp3`);
  else warn(`no sfx/${s}.mp3 — that sound just won't play`);
}

if (existsSync(resolve(content, 'models/monitor.glb'))) {
  const mb = statSync(resolve(content, 'models/monitor.glb')).size / 1024 / 1024;
  if (mb > 5) warn(`models/monitor.glb is ${mb.toFixed(1)} MB — turn on Draco compression in Blender's glTF export`);
  else ok(`custom monitor model: models/monitor.glb (${mb.toFixed(2)} MB)`);
} else warn('no models/monitor.glb — using glass panels (that\'s the default look)');

console.log(problems ? `\n${problems} problem(s) to fix.\n` : '\nAll good.\n');
process.exit(problems ? 1 : 0);
