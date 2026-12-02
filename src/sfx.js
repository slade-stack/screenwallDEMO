/**
 * sfx.js — tiny sound-effect player.
 *
 * Put files in content/sfx/ named after the events below. Any that are missing simply
 * don't play. Browsers refuse audio before the first click/tap, so early hover sounds
 * are swallowed silently — that's expected.
 *
 *   hover.mp3   pointer moves onto a screen
 *   click.mp3   a screen is opened
 *   back.mp3    returning to the wall
 *   whoosh.mp3  the fly-in through the title finishes
 */

import { asset } from './content.js';

const NAMES = ['hover', 'click', 'back', 'whoosh'];

export class Sfx {
  constructor({ volume = 0.5, dir = 'sfx' } = {}) {
    this.volume = volume;
    this.unlocked = false;
    this.lastHover = 0;
    this.pool = {};

    for (const name of NAMES) {
      const a = new Audio(asset(`${dir}/${name}.mp3`));
      a.preload = 'auto';
      a.volume = volume;
      a.addEventListener('error', () => { this.pool[name] = null; }, { once: true });
      this.pool[name] = a;
    }

    // First real gesture unlocks audio for the page
    const unlock = () => { this.unlocked = true; window.removeEventListener('pointerdown', unlock); window.removeEventListener('keydown', unlock); };
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
  }

  play(name, { rate = 1, volume = 1 } = {}) {
    const base = this.pool[name];
    if (!base || !this.unlocked) return;
    if (name === 'hover') {                        // don't machine-gun the hover sound
      const now = performance.now();
      if (now - this.lastHover < 120) return;
      this.lastHover = now;
    }
    const a = base.cloneNode();                    // overlapping plays
    a.volume = Math.min(1, this.volume * volume);
    a.playbackRate = rate;
    a.play().catch(() => {});
  }
}
