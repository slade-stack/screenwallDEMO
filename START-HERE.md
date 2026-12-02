# ScreenWall — start here

A rotating corkscrew of video screens you scroll through and click into. Everything you'd change
lives in one folder and one file. You don't need to touch the code.

## The 60-second version

1. **Just want to see it?** Open `dist/index.html` through any web server (not double-clicked from
   Explorer: browsers block video textures from `file://`). Easiest: drag the whole `dist/` folder
   onto <https://app.netlify.com/drop> and you have a live URL in ten seconds.
2. **Want to put your own stuff in?**
   - Drop your clips into `content/videos/` (mp4, H.264, 720p, 10–15 s, muted, 1–3 MB each).
   - Edit `content/projects.json` — one entry per screen: title, video, blurb, link, colour,
     and optional menu `items`. Add six entries, you get six screens.
   - Change colours, viewpoint, spacing in the `look` block at the top of the same file.
3. **Want to run it locally while you edit?** Install [Node.js](https://nodejs.org) (LTS), then
   double-click `setup.bat` (Windows) or run `npm install && npm run dev`. It opens on
   <http://localhost:5173> and reloads as you save.
4. **Ready to publish?** Double-click `build.bat` or run `npm run build`, then drag `dist/` onto
   Netlify Drop (or Cloudflare Pages, GitHub Pages, any static host — it's plain files).

Already deployed and only changing content? Skip the rebuild: `dist/` holds a straight copy of
`content/`, so edit `dist/projects.json`, drop videos into `dist/videos/`, re-upload.

## What's in the box

```
START-HERE.md        this file
README.md            the full manual: every JSON key, the look settings, controls, how it's built
content/             ← YOURS. projects.json + videos/ (+ optional audio/, sfx/, models/)
dist/                a ready-built copy of the site with the sample content, deployable as-is
src/                 the code (Three.js + plain JS + GLSL). You shouldn't need to open it
scripts/check.mjs    `npm run check` — tells you about missing videos and bad settings before the browser does
setup.bat build.bat  Windows double-click helpers for the two commands above
```

## Controls (so you can demo it)

Scroll or drag to move along the corkscrew. Click a screen (or Enter) to drill in; the screen
becomes a menu if it has `items`. Arrow keys work everywhere: ← → step screens, and while
drilled in they hop between projects; ↑ ↓ walk the menu. Esc comes back out. Every screen has
its own URL (`#/p/slug`) you can link to directly.

## Things to know

- A video that's missing or won't play shows **NO SIGNAL** static instead of a black screen, so
  you can see what's wrong. The sample content deliberately includes one — delete that entry.
- `?view=inside` on the URL switches to the concave "you're inside the column" view; the JSON
  `look.viewpoint` sets the default.
- Only the screen in front and its neighbours play video; the rest pause. Slow machines
  automatically drop the render resolution a notch. It runs fine on an integrated-graphics laptop.
- No framework, no backend, no cookies, no tracking. Three.js and Vite are MIT licensed; the font
  (Inter) is loaded from Google Fonts — swap the `<link>` in `index.html` for a self-hosted copy
  if you'd rather not call out.
- Content questions: `npm run check` first. It's usually a filename.
