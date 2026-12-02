/**
 * audio.js — one optional ambient track with a toggle button.
 * Browsers won't autoplay sound, so it starts muted and the first click on the
 * button starts it. If the file isn't there, the button stays hidden.
 */

import { asset } from './content.js';

export class AudioToggle {
  constructor(button, src) {
    this.button = button;
    this.audio = new Audio(asset(src));
    this.audio.loop = true;
    this.audio.volume = 0.35;
    this.on = false;
    window.__screenwallAudio = false;

    this.audio.addEventListener('canplaythrough', () => { button.hidden = false; }, { once: true });
    this.audio.addEventListener('error', () => { button.hidden = true; }, { once: true });

    button.addEventListener('click', () => this.toggle());
    this.audio.load();
  }

  toggle() {
    this.on = !this.on;
    window.__screenwallAudio = this.on;
    this.button.setAttribute('aria-pressed', String(this.on));
    this.button.textContent = this.on ? 'AUDIO ON' : 'AUDIO OFF';
    if (this.on) this.audio.play().catch(() => {});
    else this.audio.pause();
  }
}
