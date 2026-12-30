// Oyunun hakemi. Yalnızca oda sahibinin tarayıcısında çalışır; tarayıcıya özel hiçbir şey kullanmaz.
import { clean } from './dict.js?v=2';
import { GROUPS } from './groups.js?v=2';

export const MAX_PLAYERS = 8;
export const MODES = ['zincir', 'cagrisim', 'grupla', 'cember'];
const MIN_LEN = 3;
const GONE_MS = 6000;      // bağlantısı kopan oyuncunun sırası en çok bu kadar sürer
const VOTE_MS = 9000;
const REVEAL_MS = 10000;
const GROUP_MS = 180000, WHEEL_MS = 90000, ROUNDS = 3, MISTAKES = 4;

export class Game {
  constructor({ rand = Math.random, now = Date.now, onChange = () => {}, onTell = () => {}, onLearn = () => {} } = {}) {
    Object.assign(this, { rand, now, onChange, onTell, onLearn });
    this.players = [];
    this.phase = 'lobi';
    this.settings = { mode: 'zincir', lang: 'en', sec: 20, lives: 3 };
    this.dict = null;
    this.g = null;
    this.eventNo = 0;
  }

  /* ---------- oyuncular ---------- */
  add(id, name) {
    if (this.players.length >= MAX_PLAYERS) return null;
    const used = new Set(this.players.map(p => p.color));
    let color = 0; while (used.has(color)) color++;
    name = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 16) || 'Oyuncu';
    let n = name, i = 2;
    while (this.players.some(p => p.name === n)) n = `${name.slice(0, 13)} ${i++}`;
    const p = { id, name: n, color, here: true, playing: false, lives: 0, score: 0 };
    this.players.push(p);
    this.onChange();
    return p;
  }
  get(id) { return this.players.find(p => p.id === id); }
  setHere(id, here) {
    const p = this.get(id);
    if (!p || p.here === here) return;
    p.here = here;
    const g = this.g;
    if (!here && this.phase === 'oyun' && g.turn === id && g.step === 'yaz')
      g.deadline = Math.min(g.deadline, this.now() + GONE_MS);
    if (!here) this.maybeAllDone();
    this.onChange();
  }
  remove(id) {
    const p = this.get(id);
    if (!p) return;
    const wasTurn = this.phase === 'oyun' && this.g.turn === id;
    const after = this.players[(this.players.indexOf(p) + 1) % this.players.length];
    this.players = this.players.filter(x => x !== p);
    if (this.phase === 'oyun') {
      if (!this.players.some(x => x.playing)) this.finish();
      else if (this.isTurnGame()) {
        if (this.isOver()) this.finish();
        else if (wasTurn) { this.g.pending = null; this.giveTurn(after.playing && after.lives > 0 ? after.id : this.nextAlive(after.id)); }
      } else this.maybeAllDone();
    }
    this.onChange();
  }

  /* ---------- akış ---------- */
  configure(s) {
    if (this.phase === 'oyun') return;
    const t = this.settings;
    if (MODES.includes(s.mode)) t.mode = s.mode;
    if (['en', 'tr'].includes(s.lang)) t.lang = s.lang;
    if ([10, 20, 30].includes(s.sec)) t.sec = s.sec;
    if ([1, 3, 5].includes(s.lives)) t.lives = s.lives;
    this.onChange();
  }
  isTurnGame() { return this.settings.mode === 'zincir' || this.settings.mode === 'cagrisim'; }

  start(dict) {
    if (this.phase === 'oyun' || !this.players.some(p => p.here)) return;
    this.dict = dict;
    for (const p of this.players) { p.playing = p.here; p.score = 0; p.lives = this.settings.lives; }
    this.phase = 'oyun';
    this.solo = this.players.filter(p => p.playing).length === 1;
    if (this.isTurnGame()) {
      const first = this.startWord();
      this.g = { step: 'yaz', chain: [{ w: first, by: null }], used: new Set([first]), accepted: 0, turn: null };
      const alive = this.players.filter(p => p.playing);
      this.giveTurn(alive[Math.floor(this.rand() * alive.length)].id);
    } else {
      this.g = { round: 0, usedTitles: new Set(), usedBase: new Set() };
      this.nextRound();
    }
    this.onChange();
  }
  backToLobby() { if (this.phase !== 'oyun') { this.phase = 'lobi'; this.g = null; this.onChange(); } }
  stop() { if (this.phase === 'oyun') { this.finish(); this.onChange(); } }
  finish() { this.phase = 'bitti'; }

  tick() {
    if (this.phase !== 'oyun' || this.now() < this.g.deadline) return;
    const g = this.g;
    if (this.isTurnGame()) {
      if (g.step === 'oyla') this.closeVote(); else this.loseLife(g.turn, 'sure');
    } else if (g.step === 'oyna') this.reveal();
    else if (g.round >= ROUNDS) this.finish();
    else this.nextRound();
    this.onChange();
  }

  act(id, m) {
    const p = this.get(id);
    if (!p || this.phase !== 'oyun' || !m || typeof m !== 'object') return;
    if (m.t === 'oy') return this.vote(p, m.v === true);
    if (!p.playing) return;
    const mode = this.settings.mode;
    if (m.t === 'kelime' && this.isTurnGame()) this.submitTurn(p, m.w);
    else if (m.t === 'kelime' && mode === 'cember') this.submitWheel(p, m.w);
    else if (m.t === 'grup' && mode === 'grupla') this.submitGroup(p, m.words);
  }

  /* ---------- sıralı oyunlar: zincir ve çağrışım ---------- */
  startWord() {
    const pool = this.dict.common.filter(w => w.length >= 4 && w.length <= 7);
    return pool[Math.floor(this.rand() * pool.length)];
  }
  // Son harfle başlayan kelime yoksa (Türkçede ğ) bir önceki harfe bakılır.
  needLetter() {
    const w = this.g.chain.at(-1).w;
    for (let i = w.length - 1; i >= 0; i--) if (this.dict.starts[w[i]]) return { ch: w[i], back: w.length - 1 - i };
    return { ch: w.at(-1), back: 0 };
  }
  turnMs() { return Math.max(8, this.settings.sec - Math.floor(this.g.accepted / 10)) * 1000; }
  nextAlive(fromId) {
    const i = this.players.findIndex(p => p.id === fromId), n = this.players.length;
    for (let k = 1; k <= n; k++) {
      const p = this.players[(i + k + n) % n];
      if (p.playing && p.lives > 0) return p.id;
    }
    return null;
  }
  giveTurn(id) {
    const g = this.g;
    g.step = 'yaz'; g.turn = id; g.pending = null; g.asked = null; g.unknown = false;
    g.total = Math.min(this.turnMs(), this.get(id).here ? Infinity : GONE_MS);
    g.deadline = this.now() + g.total;
  }
  isOver() {
    const alive = this.players.filter(p => p.playing && p.lives > 0).length;
    return this.solo ? alive === 0 : alive <= 1;
  }
  loseLife(id, why, word) {
    const p = this.get(id);
    p.lives--;
    this.event({ k: 'can', id, why, w: word, out: p.lives === 0 });
    if (this.isOver()) this.finish(); else this.giveTurn(this.nextAlive(id));
  }
  submitTurn(p, raw) {
    const g = this.g, lang = this.settings.lang;
    if (g.step !== 'yaz' || g.turn !== p.id || this.now() > g.deadline + 400) return;
    const w = clean(raw, lang);
    const no = msg => this.onTell(p.id, { t: 'hata', msg });
    if (!w) return no('Sadece harf kullan');
    if (w.length < MIN_LEN) return no(`En az ${MIN_LEN} harf olmalı`);
    if (this.settings.mode === 'zincir') {
      const { ch } = this.needLetter();
      if (w[0] !== ch) return no(`${ch.toLocaleUpperCase(lang)} ile başlamalı`);
    }
    if (g.used.has(w)) return no('Bu kelime kullanıldı');
    const known = this.dict.has(w), judges = this.voters(p.id).length > 0;
    // Sözlükte olmayan kelime: aynı kelimeyi ikinci kez gönderen onu oylamaya sunar.
    if (!known && !(judges && g.asked === w)) {
      g.asked = w;
      return no(judges ? 'Sözlükte yok. Tekrar gönderirsen oylanır, reddedilirse can gider' : 'Sözlükte yok');
    }
    if (!known || (this.settings.mode === 'cagrisim' && judges)) {
      Object.assign(g, { step: 'oyla', pending: w, unknown: !known, votes: {}, total: VOTE_MS, deadline: this.now() + VOTE_MS });
    } else this.accept(p, w);
    this.onChange();
  }
  accept(p, w) {
    const g = this.g;
    g.chain.push({ w, by: p.id }); g.used.add(w); g.accepted++;
    p.score += this.settings.mode === 'zincir' ? w.length : 10;
    this.event({ k: 'kelime', id: p.id, w });
    this.giveTurn(this.nextAlive(p.id));
  }
  voters(exceptId) { return this.players.filter(p => p.playing && p.here && p.id !== exceptId); }
  vote(p, yes) {
    const g = this.g;
    if (g.step !== 'oyla' || p.id === g.turn || !p.playing) return;
    g.votes[p.id] = yes;
    if (this.voters(g.turn).every(v => v.id in g.votes)) this.closeVote();
    this.onChange();
  }
  closeVote() {
    const g = this.g, v = Object.values(g.votes);
    const no = v.filter(x => !x).length;
    if (no > v.length - no) this.loseLife(g.turn, 'oy', g.pending);
    else {
      if (g.unknown) { this.dict.learn(g.pending); this.onLearn(this.settings.lang, g.pending); }
      this.accept(this.get(g.turn), g.pending);
    }
  }

  /* ---------- turlu oyunlar: grupla ve harf çemberi ---------- */
  nextRound() {
    const g = this.g;
    g.round++; g.step = 'oyna'; g.done = 0;
    if (this.settings.mode === 'grupla') {
      g.total = GROUP_MS;
      g.puzzle = this.makePuzzle();
      g.per = {};
      for (const p of this.players) if (p.playing) g.per[p.id] = { solved: [], left: MISTAKES, tried: new Set(), done: false };
    } else {
      g.total = WHEEL_MS;
      Object.assign(g, this.makeWheel(), { found: [], foundSet: new Set() });
    }
    g.deadline = this.now() + g.total;
  }
  reveal() {
    const g = this.g;
    g.step = 'goster'; g.total = REVEAL_MS; g.deadline = this.now() + REVEAL_MS;
  }
  maybeAllDone() {
    const g = this.g;
    if (this.phase !== 'oyun' || this.settings.mode !== 'grupla' || g.step !== 'oyna') return;
    if (this.players.every(p => !p.playing || !p.here || g.per[p.id].done)) this.reveal();
  }
  shuffle(a) {
    a = [...a];
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(this.rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }
  makePuzzle() {
    const pool = this.shuffle(GROUPS[this.settings.lang].filter(x => !this.g.usedTitles.has(x.title)));
    const pick = [];
    for (const c of pool) {
      if (pick.length === 4) break;
      if (pick.every(p => !p.words.some(w => c.words.includes(w)))) pick.push(c);
    }
    pick.forEach(c => this.g.usedTitles.add(c.title));
    const groups = pick.map(c => ({ title: c.title, words: this.shuffle(c.words).slice(0, 4) }));
    return { groups, words: this.shuffle(groups.flatMap(x => x.words)) };
  }
  submitGroup(p, words) {
    const g = this.g, me = g.per[p.id];
    if (g.step !== 'oyna' || !me || me.done || !Array.isArray(words)) return;
    const pick = [...new Set(words)].filter(w => typeof w === 'string' && g.puzzle.words.includes(w));
    if (pick.length !== 4) return;
    const key = [...pick].sort().join();
    if (me.tried.has(key)) return this.onTell(p.id, { t: 'hata', msg: 'Bunu zaten denedin' });
    const hit = g.puzzle.groups.map(x => x.words.filter(w => pick.includes(w)).length);
    const best = Math.max(...hit), idx = hit.indexOf(best);
    if (me.solved.includes(idx) && best === 4) return;
    if (best === 4) {
      me.solved.push(idx); p.score += 10;
      this.onTell(p.id, { t: 'tamam', msg: g.puzzle.groups[idx].title });
      if (me.solved.length === 4) {
        const bonus = [20, 12, 6][g.done++] || 0;
        p.score += bonus; me.done = true;
        this.event({ k: 'cozdu', id: p.id, sira: g.done });
      }
    } else {
      me.tried.add(key); me.left--;
      if (me.left === 0) { me.done = true; this.event({ k: 'yandi', id: p.id }); }
      else this.onTell(p.id, { t: 'hata', msg: best === 3 ? 'Bir kelime uzaktasın' : 'Olmadı' });
    }
    this.maybeAllDone();
    this.onChange();
  }

  makeWheel() {
    const base = this.dict.common.filter(w => w.length === 7 && !this.g.usedBase.has(w));
    let best = null;
    for (let i = 0; i < 60; i++) {
      const b = base[Math.floor(this.rand() * base.length)];
      const answers = this.dict.common.filter(w => w.length >= MIN_LEN && w.length <= 7 && fits(w, b));
      if (!best || answers.length > best.answers.length) best = { b, answers };
      if (answers.length >= 18) break;
    }
    this.g.usedBase.add(best.b);
    let letters;
    do letters = this.shuffle([...best.b]); while (letters.join('') === best.b);
    return { letters, answers: best.answers.sort((a, b) => b.length - a.length) };
  }
  submitWheel(p, raw) {
    const g = this.g;
    if (g.step !== 'oyna') return;
    const w = clean(raw, this.settings.lang);
    const no = msg => this.onTell(p.id, { t: 'hata', msg });
    if (!w || w.length < MIN_LEN) return no(`En az ${MIN_LEN} harf olmalı`);
    if (!fits(w, g.letters)) return no('Bu harflerle yazılmaz');
    if (g.foundSet.has(w)) return no(`${this.get(g.found.find(f => f.w === w).by)?.name || 'Biri'} buldu bile`);
    if (!this.dict.has(w)) return no('Sözlükte yok');
    const pts = w.length === 7 ? 17 : w.length;
    g.foundSet.add(w); g.found.push({ w, by: p.id }); p.score += pts;
    this.onTell(p.id, { t: 'tamam', msg: `+${pts}` });
    this.onChange();
  }

  /* ---------- görünüm ---------- */
  event(e) { this.last = { ...e, n: ++this.eventNo }; }
  view(id) {
    const g = this.g, s = this.settings;
    const v = {
      t: 'durum', me: id, phase: this.phase, settings: { ...s }, last: this.last, solo: this.solo,
      players: this.players.map(p => ({ ...p })),
    };
    if (this.phase === 'lobi') return v;
    if (this.phase === 'oyun') { v.left = Math.max(0, g.deadline - this.now()); v.total = g.total; }
    v.step = g.step;
    if (this.isTurnGame()) {
      v.chain = g.chain.slice(-12); v.count = g.chain.length - 1; v.turn = g.turn;
      if (s.mode === 'zincir') v.need = this.needLetter();
      if (g.step === 'oyla') { v.pending = g.pending; v.unknown = g.unknown; v.votes = Object.keys(g.votes); v.myVote = g.votes[id]; }
      if (this.phase === 'bitti') {
        const mine = g.chain.filter(c => c.by);
        v.longest = mine.reduce((a, c) => (!a || c.w.length > a.w.length ? c : a), null);
      }
    } else {
      v.round = g.round; v.rounds = ROUNDS;
      const open = g.step === 'goster' || this.phase === 'bitti';
      if (s.mode === 'grupla') {
        const me = g.per[id] || { solved: [], left: 0, done: true };
        v.words = g.puzzle.words;
        v.solved = me.solved.map(i => ({ i, ...g.puzzle.groups[i] }));
        v.mistakes = me.left; v.done = me.done;
        v.progress = Object.fromEntries(Object.entries(g.per).map(([k, x]) => [k, { n: x.solved.length, left: x.left, done: x.done }]));
        if (open) v.answer = g.puzzle.groups;
      } else {
        v.letters = g.letters; v.found = g.found;
        if (open) v.missed = g.answers.filter(w => !g.foundSet.has(w)).slice(0, 12);
      }
    }
    return v;
  }
}

export function fits(word, letters) {
  const have = {};
  for (const c of letters) have[c] = (have[c] || 0) + 1;
  for (const c of word) if (!have[c]--) return false;
  return true;
}
