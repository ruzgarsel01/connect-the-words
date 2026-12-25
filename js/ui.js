export function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k in el && k !== 'list') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat(9).filter(x => x != null && x !== false));
  return el;
}
const NS = 'http://www.w3.org/2000/svg';
export function svg(tag, attrs, ...kids) {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  el.append(...kids);
  return el;
}
export const icon = d => svg('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' }, svg('path', { d }));
export const ICONS = {
  sound: 'M4 10v4h4l5 4V6L8 10H4M16.500 9a4 4 0 0 1 0 6M19 6.500a8 8 0 0 1 0 11',
  mute: 'M4 10v4h4l5 4V6L8 10H4M17 10l4 4M21 10l-4 4',
  exit: 'M14 4H5v16h9M10 12h11M17 8l4 4-4 4',
};

let toastTimer;
export function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.textContent = ''; }, 3200);
}

/* ses: dosya yok, tarayıcı üretiyor */
let ac, muted = false;
export const sound = {
  get muted() { return muted; },
  toggle() { muted = !muted; },
  wake() { try { ac ||= new AudioContext(); if (ac.state === 'suspended') ac.resume(); } catch {} },
  play(kind) {
    if (muted || !ac || ac.state !== 'running') return;
    const seq = {
      tas: [[1500, .03, .16]], sira: [[520, .09, .12], [780, .13, .12]], hata: [[170, .16, .16]],
      tik: [[950, .03, .07]], tamam: [[620, .07, .1], [930, .12, .1]], can: [[300, .12, .15], [200, .2, .15]],
    }[kind];
    let t = ac.currentTime;
    for (const [f, d, v] of seq) {
      const o = ac.createOscillator(), g = ac.createGain();
      o.type = kind === 'hata' || kind === 'can' ? 'triangle' : 'sine';
      o.frequency.value = f;
      g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(.001, t + d);
      o.connect(g).connect(ac.destination);
      o.start(t); o.stop(t + d); t += d * .8;
    }
  },
};

/* Zincir tahtası: her kelime öncekinin son taşından başlar, bir sağa bir aşağı gider. */
export class ChainBoard {
  constructor(el, linked) {
    this.el = el; this.linked = linked;
    this.cam = h('div', { class: 'cam' }); el.prepend(this.cam);
    this.pos = new Map(); this.words = new Map(); this.ghosts = [];
    this.ro = new ResizeObserver(() => this.look()); this.ro.observe(el);
  }
  cells(p, len) { return Array.from({ length: len }, (_, i) => p.across ? [p.x + i, p.y] : [p.x, p.y + i]); }
  place(n, len, join) {
    if (this.pos.has(n)) return this.pos.get(n);
    let p;
    if (!this.linked) p = { x: -len / 2, y: n * 1.35, across: true };
    else {
      const prev = this.pos.get(n - 1);
      const across = n % 2 === 0;
      if (!prev) p = { x: 0, y: 0, across };
      else p = prev.across ? { x: prev.x + prev.join, y: prev.y, across } : { x: prev.x, y: prev.y + prev.join, across };
    }
    p.len = len; p.join = join;
    this.pos.set(n, p);
    return p;
  }
  // chain: [{letters:[...], cls}], first: ilk elemanın sıra numarası, need: sıradaki harf
  draw(chain, first, animate) {
    for (const [n, els] of this.words) if (n < first) { els.forEach(e => e.remove()); this.words.delete(n); }
    chain.forEach((c, i) => {
      const n = first + i, next = chain[i + 1];
      const join = next ? c.letters.lastIndexOf(next.letters[0]) : c.join ?? c.letters.length - 1;
      const p = this.place(n, c.letters.length, join);
      if (!this.words.has(n)) {
        const els = [];
        this.cells(p, c.letters.length).forEach(([x, y], k) => {
          if (this.linked && k === 0 && this.words.has(n - 1)) return;
          const t = h('span', { class: `tile ${c.cls}${animate ? ' new' : ''}` }, c.letters[k]);
          this.at(t, x, y); t.style.animationDelay = `${k * 22}ms`;
          els.push(t); this.cam.append(t);
        });
        this.words.set(n, els);
      }
    });
    this.last = first + chain.length - 1;
    for (const [n, els] of this.words) els.forEach(e => e.classList.toggle('old', n < this.last - (this.linked ? 1 : 0)));
    this.ghost([]);
  }
  at(el, x, y) { el.style.left = `calc(var(--t) * ${x})`; el.style.top = `calc(var(--t) * ${y})`; }
  ghost(letters) {
    this.ghosts.forEach(g => g.remove()); this.ghosts = [];
    this.gp = null;
    if (letters.length) {
      const n = this.last + 1;
      const p = this.place(n, letters.length, letters.length - 1); this.pos.delete(n);
      this.gp = p;
      this.cells(p, letters.length).forEach(([x, y], k) => {
        if (this.linked && k === 0) return;
        const t = h('span', { class: 'tile ghost' }, letters[k]);
        this.at(t, x, y); this.ghosts.push(t); this.cam.append(t);
      });
    }
    this.look();
  }
  look() {
    const a = this.pos.get(this.last); if (!a) return;
    const W = this.el.clientWidth, H = this.el.clientHeight; if (!W || !H) return;
    const t = parseFloat(getComputedStyle(this.el).getPropertyValue('--t')) || 40;
    const box = [a, this.gp].filter(Boolean).reduce((b, p) => ({
      x0: Math.min(b.x0, p.x), y0: Math.min(b.y0, p.y),
      x1: Math.max(b.x1, p.x + (p.across ? p.len : 1)), y1: Math.max(b.y1, p.y + (p.across ? 1 : p.len)),
    }), { x0: 1e9, y0: 1e9, x1: -1e9, y1: -1e9 });
    const s = Math.min(1.25, (W - 32) / ((box.x1 - box.x0) * t), (H - 84) / ((box.y1 - box.y0) * t));
    const cx = (box.x0 + box.x1) / 2 * t, cy = (box.y0 + box.y1) / 2 * t;
    this.cam.style.transform = `translate(${W / 2 - cx * s}px,${(H - 24) / 2 - cy * s}px) scale(${s})`;
  }
  destroy() { this.ro.disconnect(); }
}
