/**
 * menu.js — draws a project's sub-menu onto a canvas that the screen's shader lays over the
 * (ghosted) video when you drill in. Rows are returned with their uv extents so the raycaster
 * can tell which item the pointer is on.
 *
 * projects.json:
 *   "items": [ { "label": "Case study", "link": "https://..." }, ... ]
 *
 * Items with no link are headings. Drawn at 2048×1152 so it stays crisp when the screen
 * fills most of a 4K display.
 */

import * as THREE from 'three';

const W = 2048, H = 1152;                        // 16:9, matches the screen
const FONT = 'Inter, "Helvetica Neue", Arial, sans-serif';

export function makeMenu(project) {
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d');
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;

  const accent = '#' + new THREE.Color(project.accent ?? 0x7ee8fa).getHexString();
  const items = (project.items ?? []).slice(0, 8);

  // Layout (canvas px): title block top-left, rows below, generous air
  const padX = 150, titleY = 230, rowsTop = 360, rowH = 104;
  const rows = items.map((it, i) => {
    const y0 = rowsTop + i * rowH, y1 = y0 + rowH;
    return { index: i, label: it.label ?? `Item ${i + 1}`, link: it.link ?? null, y0, y1,
             v0: 1 - y1 / H, v1: 1 - y0 / H };            // uv v runs bottom→top
  });

  let hover = -1;

  function draw(hoverIndex = -1) {
    hover = hoverIndex;
    ctx.clearRect(0, 0, W, H);

    // dark plate, heavier on the left where the text lives
    const g = ctx.createLinearGradient(0, 0, W, 0);
    g.addColorStop(0, 'rgba(5,7,12,0.78)'); g.addColorStop(0.65, 'rgba(5,7,12,0.45)'); g.addColorStop(1, 'rgba(5,7,12,0.2)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);

    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';

    // kicker
    ctx.fillStyle = accent;
    ctx.font = `500 30px ${FONT}`;
    ctx.letterSpacing = '0.18em';
    ctx.fillText((project.kicker ?? 'Menu').toUpperCase(), padX, titleY - 92);

    // title
    ctx.fillStyle = '#f2f7f8';
    ctx.font = `600 96px ${FONT}`;
    ctx.letterSpacing = '-0.03em';
    ctx.fillText(project.title, padX, titleY);

    // hairline
    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    ctx.fillRect(padX, titleY + 52, W - padX * 2, 2);

    ctx.letterSpacing = '0em';
    for (const r of rows) {
      const isHover = r.index === hover;
      const yText = r.y0 + rowH * 0.64;
      if (isHover) {
        const hg = ctx.createLinearGradient(padX - 40, 0, W - padX, 0);
        hg.addColorStop(0, 'rgba(255,255,255,0.09)'); hg.addColorStop(1, 'rgba(255,255,255,0.0)');
        ctx.fillStyle = hg;
        ctx.fillRect(padX - 40, r.y0 + 10, W - padX * 2 + 80, rowH - 20);
        ctx.fillStyle = accent;
        ctx.fillRect(padX - 40, r.y0 + 10, 4, rowH - 20);
      }
      ctx.fillStyle = r.link ? (isHover ? '#ffffff' : 'rgba(242,247,248,0.86)') : 'rgba(242,247,248,0.38)';
      ctx.font = `${r.link ? 500 : 400} 44px ${FONT}`;
      ctx.fillText(r.label, padX, yText);
      if (r.link) {
        ctx.fillStyle = isHover ? accent : 'rgba(242,247,248,0.3)';
        ctx.font = `400 34px ${FONT}`;
        ctx.textAlign = 'right';
        ctx.fillText('→', W - padX, yText);
        ctx.textAlign = 'left';
      }
      // row separator
      ctx.fillStyle = 'rgba(255,255,255,0.07)';
      ctx.fillRect(padX, r.y1 - 1, W - padX * 2, 2);
    }

    ctx.fillStyle = 'rgba(242,247,248,0.32)';
    ctx.font = `400 26px ${FONT}`;
    ctx.letterSpacing = '0.1em';
    ctx.fillText('ESC  ·  BACK', padX, H - 90);
    ctx.letterSpacing = '0em';

    texture.needsUpdate = true;
  }

  draw(-1);

  return {
    texture,
    rows,
    hasItems: rows.length > 0,
    /** Row under uv (u, v) or null. */
    rowAt(u, v) {
      if (u < padX / W - 0.02 || u > 1 - padX / W + 0.02) return null;
      return rows.find((r) => v >= r.v0 && v <= r.v1 && r.link) ?? null;
    },
    setHover(index) { if (index !== hover) draw(index); },
  };
}
