/**
 * content.js — loads and sanity-checks content/projects.json.
 *
 * Shape:
 * {
 *   "site": { "title": "...", "brand": "SCREEN<span>WALL</span>", "audio": "audio/ambient.mp3" },
 *   "projects": [
 *     { "title": "...", "video": "videos/x.mp4", "blurb": "...", "link": "https://...", "kicker": "...", "accent": "#7ee8fa" }
 *   ]
 * }
 *
 * Only "title" and "video" are required. "slug" is derived from the title if missing.
 */

/** Resolve a content path against the site's base URL (works at a domain root or a sub-path). */
export function asset(p) {
  return import.meta.env.BASE_URL + String(p).replace(/^\/+/, '');
}

export async function loadManifest() {
  const res = await fetch(asset('projects.json'), { cache: 'no-cache' });
  if (!res.ok) throw new Error(`content/projects.json not found (${res.status})`);
  const json = await res.json();

  const projects = Array.isArray(json) ? json : (json.projects ?? []);
  if (!projects.length) throw new Error('projects.json has no projects in it');

  const seen = new Set();
  for (const p of projects) {
    if (!p.title) throw new Error('every project needs a "title"');
    p.slug = p.slug || slugify(p.title);
    if (seen.has(p.slug)) throw new Error(`two projects share the slug "${p.slug}" — give one a different title or an explicit "slug"`);
    seen.add(p.slug);
    if (p.accent && typeof p.accent === 'string') p.accent = parseInt(p.accent.replace('#', ''), 16);
  }

  return { site: Array.isArray(json) ? {} : (json.site ?? {}), projects };
}

function slugify(s) {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
}
