# ScreenWall

A ring of holographic video screens. Scroll in through the title, spin the ring, click a screen. Built with [Three.js](https://threejs.org) and [Vite](https://vite.dev). No framework, no backend, no build step for content changes.

## Run it

```
npm install
npm run dev
```

Then open http://localhost:5173. On Windows you can double-click `setup.bat` instead; it does both and opens the browser.

## Put your own stuff in it

Everything you'd ever change lives in `content/`:

```
content/
├── projects.json        ← the only file you edit
├── videos/              ← your clips (mp4, H.264, muted, short loops) + hero.mp4 for the title
├── audio/ambient.mp3    ← optional background track
├── sfx/                 ← optional: hover.mp3, click.mp3, back.mp3, whoosh.mp3
└── models/monitor.glb   ← optional: your own screen model (see below)
```

`projects.json`:

```json
{
  "site": {
    "title": "Screen Wall",
    "brand": "SCREEN<span>WALL</span>",
    "heroText": "SCREENWALL",
    "heroVideo": "videos/hero.mp4",
    "tagline": "A wall of screens. Scroll in.",
    "audio": "audio/ambient.mp3",
    "look": { "...": "see Changing the look, below" }
  },
  "projects": [
    {
      "title": "Project name",
      "kicker": "Small label above the title",
      "video": "videos/my-clip.mp4",
      "blurb": "A line or two shown when the screen is opened.",
      "link": "https://where-it-lives",
      "accent": "#7ee8fa",
      "items": [
        { "label": "A heading (no link)" },
        { "label": "A menu row", "link": "https://opens-in-a-new-tab" }
      ]
    }
  ]
}
```

Only `title` and `video` are required per project. Add or remove entries and the corkscrew re-spaces itself. A video that's missing or won't play shows animated **NO SIGNAL** static instead of a black screen, so you can see what's wrong at a glance. Every optional file that's missing is simply skipped.

Give a project `items` and, when it's opened, the screen itself turns into a menu: one row per item, drawn on the glass, rippling under the pointer. Rows with a `link` open it in a new tab; rows without are headings. `accent` colours that screen's glow and its menu highlight.

### Changing the look

The `look` block inside `site` is every visual knob you'd want, so you never have to open the code:

| Key | What it does | Default |
|---|---|---|
| `viewpoint` | `"outside"`: you stand in front of a drum of screens that turn past you (the Active Theory look). `"inside"`: you're on the axis and the screens wrap round you | `"outside"` |
| `screensPerTurn` | How many screens make one full turn of the corkscrew (3–12). Fewer = wider steps | `5` |
| `verticalGap` | Gap between one screen's bottom and the next one's top, in screen heights (0–3) | `0.5` |
| `ringRadius` | How far the screens sit from the centre (4–20) | `7.2` |
| `column` | The glowing wormhole and light rays down the middle, `true` / `false` | `true` |
| `accent` | Main colour: lights, column glow, title rim, UI highlights | `"#7ee8fa"` |
| `accent2` | Second colour: fill light, column streaks | `"#9d7bff"` |
| `nebula` | Four hex colours for the sky: two for the dust clouds, two for the wisps | blues/violets |
| `bloom` | Glow strength (0–2). 0 is flat, 1+ is a lot | `0.6` |
| `introSeconds` | Length of the automatic fly-in on load (0 skips it) | `2.6` |

Every key is optional; leave one out and the default applies. `npm run check` tells you if a value is out of range. Add `?view=inside` or `?view=outside` to the URL to compare the two viewpoints without editing anything.

Check your content before you ship it:

```
npm run check
```

### Video tips

- 10–15 second loops, 1280×720, H.264 `.mp4`, no audio track needed (they're muted on the wall)
- Aim for 1–2 MB each. With ffmpeg: `ffmpeg -i in.mov -t 12 -vf scale=1280:-2 -c:v libx264 -crf 28 -an -movflags +faststart out.mp4`
- The hero video plays *inside* the title letters, so pick something with movement and contrast

### Your own screen model

Drop a glTF binary at `content/models/monitor.glb` and every screen uses it instead of the glass panel. Rules:

- The mesh that should play video must be named **`Screen`** (case-insensitive). Everything else is kept as-is.
- Keep it under ~20k triangles and ~3 MB. In Blender's glTF export, tick **Compression** (Draco).
- Model it facing +Z, roughly 16:9. It's auto-scaled to fit the slot.

## Controls

| Input | Does |
|---|---|
| Scroll | Fly in through the title, then rotate the ring |
| Drag | Spin the ring (on top of scroll) |
| Click a screen | Dolly in and open its details |
| Esc / Back / browser back | Return to the wall |
| ← → (or ↑ ↓) | Step one screen along the corkscrew |
| Enter / Space | Open the front screen |
| ← → while open | Hop to the previous / next project without surfacing |
| ↑ ↓ while open | Walk the menu rows; Enter opens the highlighted one |
| Audio button | Start/stop the ambient track (and unmute the open screen's video) |

Each screen has a URL (`#/p/<slug>`) so you can deep-link straight to one. Hash links, so they work on any static host with no redirect rules.

## Ship it

```
npm run build
```

Or double-click `build.bat` on Windows. That writes a self-contained `dist/` folder: plain HTML, one JS file, one CSS file, and a copy of `content/`. Drag it onto [Netlify Drop](https://app.netlify.com/drop), or point Cloudflare Pages / Vercel / GitHub Pages at the repo, or put it on any web server. The build uses relative URLs, so it also works from a sub-folder.

**Content changes don't need a rebuild.** `dist/` contains a straight copy of `content/`, so if you've already deployed, you can edit `dist/projects.json` and drop new videos into `dist/videos/` directly and re-upload. Rebuild only when the code in `src/` changes.

Performance: only the screen in front and its neighbours play video (the rest pause), and if a machine can't hold ~40 fps the site quietly drops its render resolution a notch. Open the browser console and type `__screenwall.quality` to see what it decided.

## How it's put together

```
src/
├── main.js     renderer, camera-from-scroll, input, state ('wall' | 'detail'), routing, frame loop
├── scene.js    builds the ring: glass slab + hologram-shader video + glow frame per project; GLB mode; NO SIGNAL fallback
├── hero.js     the title text with video inside the letters (canvas mask + video texture + shader)
├── menu.js     the on-screen menu: a canvas texture with hover rows, drawn onto the opened screen
├── space.js    the backdrop: procedural nebula sky, wormhole tunnel and god rays (all GLSL, no images)
├── content.js  loads and validates projects.json
├── audio.js    the optional ambient track toggle
├── sfx.js      hover / click / back / whoosh sounds
└── style.css   HTML chrome, loader, hero copy, detail overlay, grain + vignette + haze
```

If you've built a game menu in Unity, it's the same idea: a scene, a camera, meshes with video materials, tweens between camera positions, a raycast on click. Post-processing (bloom) runs through Three's `EffectComposer` and is switched off on phones and for people who prefer reduced motion.

The deeper knobs (camera distances, drag feel, dolly, quality tiers) are at the top of `src/main.js` in `CONFIG`; the ones most people want are already exposed as `site.look` in `projects.json`.

Stack: Three.js (MIT), Vite (MIT), Inter via Google Fonts (OFL). No framework, no backend, no tracking, no cookies.
