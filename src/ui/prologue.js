// The prologue: three eggs by the warden's hearth. The choice is the whole scene - one creature,
// chosen, not rolled. Resolves with a species id; the world plays the hatch.
import story from '../../data/story.json';
import { roster } from '../battle/data.js';
import { icon, esc } from './icons.js';

const P = story.prologue;
const EGG = 'M40 6C60 6 74 42 74 64a34 34 0 0 1-68 0C6 42 20 6 40 6z';

export class Prologue {
  constructor(root, sfx) {
    this.sfx = sfx;
    this.active = false;
    this.index = 1;
    this.el = document.createElement('div');
    this.el.className = 'prologue';
    this.el.hidden = true;
    const eggs = P.eggs.map((egg, i) => {
      const s = roster.species(egg.species);
      return `<button class="pl-egg t-${s.type}" data-index="${i}">
        <svg viewBox="0 0 80 100" class="pl-shell"><defs><radialGradient id="egg${i}" cx="40%" cy="35%" r="70%">
          <stop offset="0" stop-color="#f6efe0"/><stop offset="1" stop-color="currentColor"/></radialGradient></defs>
          <path d="${EGG}" fill="url(#egg${i})" stroke="currentColor" stroke-width="1.5"/></svg>
        <span class="pl-mark">${icon(s.type)}</span>
        <b>${esc(s.name)}</b><span class="pl-kind">${esc(egg.kind)}</span><em>${esc(egg.hint)}</em>
      </button>`;
    }).join('');
    this.el.innerHTML = `
      <div class="pl-card">
        <p class="pl-kicker">${esc(P.kicker)}</p>
        <h1>${esc(P.title)}</h1>
        <p class="pl-story">${esc(P.story)}</p>
        <div class="pl-eggs">${eggs}</div>
        <p class="pl-hint">${esc(P.hint)}</p>
      </div>`;
    root.appendChild(this.el);
    this.buttons = [...this.el.querySelectorAll('.pl-egg')];
    this.buttons.forEach((b, i) => {
      b.addEventListener('pointerenter', () => this.select(i));
      b.addEventListener('click', () => this.choose(i));
    });
  }

  open() {
    this.active = true;
    this.el.hidden = false;
    this.select(this.index, true);
    return new Promise((resolve) => { this.resolve = resolve; });
  }

  select(i, silent = false) {
    if (!silent && i !== this.index) this.sfx?.play('tick');
    this.index = i;
    this.buttons.forEach((b, k) => b.classList.toggle('sel', k === i));
  }

  choose(i) {
    if (!this.active) return;
    this.active = false;
    this.sfx?.play('confirm');
    this.el.classList.add('gone');
    setTimeout(() => { this.el.hidden = true; }, 700);
    this.resolve(P.eggs[i].species);
  }

  handleInput(input) {
    if (!this.active) return;
    const n = this.buttons.length;
    if (input.pressed('menuLeft')) this.select((this.index + n - 1) % n);
    if (input.pressed('menuRight')) this.select((this.index + 1) % n);
    for (let i = 0; i < n; i += 1) if (input.pressed(`move${i + 1}`)) { this.choose(i); return; }
    if (input.pressed('confirm')) this.choose(this.index);
  }
}
