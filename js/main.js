import { newSecret, prettySecret, readSecret, roomKeys, randomHex } from './crypto.js?v=2';
import { hostRoom, joinRoom } from './net.js?v=2';
import { loadDict, clean, typed, upper } from './dict.js?v=2';
import { Game } from './engine.js?v=2';
import { h, svg, icon, ICONS, toast, sound, ChainBoard } from './ui.js?v=2';

const app = document.getElementById('app');
const MODES = {
  zincir: ['Kelime zinciri', 'Önceki kelimenin son harfiyle başlayan bir kelime yaz.'],
  cagrisim: ['Çağrışım', 'Önceki kelimenin aklına getirdiği şeyi yaz.'],
  grupla: ['Dörtlü gruplar', '16 kelimeden birbiriyle ilgili dörtlüleri bul.'],
  cember: ['Harf çemberi', '7 harfi birleştirip kelime çıkar.'],
};
// Açılışta seçilen oyunun anlatımı. Örnekler seçilen dile göre değişir.
const RULES = {
  zincir: [['Sırayla yazılır, süren biterse bir can kaybedersin.', 'Aynı kelime iki kez kullanılamaz.', 'Uzun kelime daha çok puan getirir. Son kalan kazanır.'],
    { en: ['apple', 'elephant', 'tiger'], tr: ['masa', 'araba', 'ayakkabı'] }],
  cagrisim: [['Sırayla yazılır, süren biterse bir can kaybedersin.', 'Bağlantı kurulmuyorsa diğerleri kelimeni reddedebilir.', 'Son kalan kazanır.'],
    { en: ['beach', 'sand', 'castle'], tr: ['deniz', 'kum', 'kale'] }],
  grupla: [['Herkes aynı bulmacayı aynı anda çözer.', 'Dört yanlış hakkın var.', 'Üç bulmaca oynanır, erken bitiren ek puan alır.'],
    { en: ['fork', 'spoon', 'knife', 'pan'], tr: ['çatal', 'kaşık', 'bıçak', 'tava'] }],
  cember: [['Herkes aynı harflerle aynı anda oynar.', 'Bir kelimenin puanını ilk bulan alır.', 'Üç tur, her tur 90 saniye. Yedi harfin hepsini kullanan ek puan alır.'],
    { en: ['later', 'alert', 'rate'], tr: ['kitap', 'takip', 'pati'] }],
};
const LANGS = { en: 'İngilizce', tr: 'Türkçe' };
const turnGame = m => m === 'zincir' || m === 'cagrisim';

const store = {
  get(s, k) { try { return JSON.parse(s.getItem(k)); } catch { return null; } },
  set(s, k, v) { try { v == null ? s.removeItem(k) : s.setItem(k, JSON.stringify(v)); } catch {} },
};
let myName = store.get(localStorage, 'ctw-ad') || '';
const prefs = { mode: 'zincir', lang: 'en', sec: 20, lives: 3, ...store.get(localStorage, 'ctw-secim') };

let S = null;      // sunucudan (oda sahibinden) gelen son görünüm
let role = null;   // 'host' | 'guest'
let act = () => {};
let host = null, guest = null;
let game = null;   // ekrandaki oyun parçaları

/* ---------- ekran boyu: telefonda klavye açılınca oyun küçülsün ---------- */
function fit() {
  const vv = window.visualViewport;
  document.documentElement.style.setProperty('--vh', `${Math.round(vv ? vv.height : innerHeight)}px`);
  window.scrollTo(0, 0);
}
window.visualViewport?.addEventListener('resize', fit);
addEventListener('resize', fit); fit();
addEventListener('pointerdown', () => sound.wake());
addEventListener('keydown', () => sound.wake());

/* ---------- giriş ---------- */
function show(...els) { game?.destroy?.(); game = null; app.replaceChildren(...els); }

// Oyunun adı, taşlarla: CONNECT ile WORDS "O"da, CONNECT ile THE "T"de kesişir.
function logo() {
  const cells = [...'CONNECT'].map((c, i) => [c, i + 1, 2, 2]);
  [...'WORDS'].forEach((c, i) => { if (i !== 1) cells.push([c, 2, i + 1, 0]); });
  [...'THE'].forEach((c, i) => { if (i) cells.push([c, 7, i + 2, 1]); });
  return h('div', { class: 'logo', role: 'img', 'aria-label': 'Connect the Words' }, cells.map(([c, x, y, color]) => {
    const t = h('span', { class: `tile c${color}` }, c);
    t.style.gridColumn = x; t.style.gridRow = y;
    return t;
  }));
}
function side(cur) {
  const how = h('div', { class: 'how' });
  const draw = () => {
    if (!cur) return;
    const [rules, ex] = RULES[cur.mode];
    how.replaceChildren(h('h2', {}, MODES[cur.mode][0]), h('ul', {}, rules.map(t => h('li', {}, t))),
      h('p', { class: 'ex' }, 'Örnek ', ex[cur.lang].map((w, i) => h('span', { class: `name c${[2, 0, 1, 5][i]}` }, w))));
  };
  draw();
  return { el: h('aside', { class: 'show' }, logo(), cur && how), draw };
}
const radios = (name, options, value, onpick) => h('div', { class: 'seg' }, Object.entries(options).map(([v, label]) =>
  h('label', {}, h('input', { type: 'radio', name, value: v, checked: String(value) === v, onchange: () => onpick(v) }), h('span', {}, label))));

function settingsForm(cur, onpick) {
  const extra = h('div', { class: 'row' });
  const drawExtra = () => extra.replaceChildren(...(turnGame(cur.mode) ? [
    h('fieldset', { class: 'field' }, h('legend', {}, 'Süre'), radios('sec', { 10: '10 sn', 20: '20 sn', 30: '30 sn' }, cur.sec, v => pick('sec', +v))),
    h('fieldset', { class: 'field' }, h('legend', {}, 'Can'), radios('lives', { 1: '1', 3: '3', 5: '5' }, cur.lives, v => pick('lives', +v))),
  ] : []));
  const pick = (k, v) => { cur[k] = v; drawExtra(); onpick(cur); };
  drawExtra();
  return [
    h('fieldset', { class: 'field' }, h('legend', {}, 'Oyun'), h('div', { class: 'modes' }, Object.entries(MODES).map(([k, [t, d]]) =>
      h('label', {}, h('input', { type: 'radio', name: 'mode', value: k, checked: cur.mode === k, onchange: () => pick('mode', k) }), h('b', {}, t), h('span', {}, d))))),
    h('fieldset', { class: 'field' }, h('legend', {}, 'Kelimelerin dili'), radios('lang', LANGS, cur.lang, v => pick('lang', v))),
    extra,
  ];
}
const nameField = () => h('div', { class: 'field' }, h('label', { htmlFor: 'ad' }, 'Adın'),
  h('input', { id: 'ad', class: 'text', maxLength: 16, value: myName, autocomplete: 'off', placeholder: 'Arkadaşların seni bu adla görecek' }));
function takeName(form) {
  const v = form.querySelector('#ad').value.trim();
  if (!v) { form.querySelector('#ad').focus(); toast('Önce adını yaz'); return false; }
  myName = v; store.set(localStorage, 'ctw-ad', v); return true;
}

function home(error) {
  document.title = 'Connect the Words';
  const cur = { ...prefs };
  const code = h('input', { class: 'text', placeholder: 'Linki veya oda şifresini yapıştır', autocomplete: 'off', 'aria-label': 'Davet linki veya oda şifresi' });
  const right = side(cur);
  const form = h('div', { class: 'form' },
    h('h1', {}, 'Oda kur'),
    h('p', { class: 'lead' }, 'Oyunu seç, odayı aç, çıkan linki arkadaşlarına gönder.'),
    error && h('p', { class: 'err', role: 'alert' }, error),
    ...settingsForm(cur, c => { Object.assign(prefs, c); store.set(localStorage, 'ctw-secim', prefs); right.draw(); }),
    nameField(),
    h('div', { class: 'go' }, h('button', { class: 'btn main', onclick: () => takeName(form) && openRoom(cur) }, 'Odayı aç')),
    h('form', { class: 'other', onsubmit: e => {
      e.preventDefault();
      const s = readSecret(code.value);
      if (!s) return toast('Bu bir oda şifresi değil. 24 karakter olmalı.');
      joinScreen(s);
    } }, h('div', { class: 'field' }, h('label', {}, 'Arkadaşın link mi attı?'), h('div', { class: 'inline' }, code, h('button', { class: 'btn' }, 'Katıl')))),
  );
  show(h('main', { class: 'home' }, right.el, form));
}

function joinScreen(secret, error) {
  const form = h('form', { class: 'form', onsubmit: e => { e.preventDefault(); if (takeName(form)) enter(secret); } },
    h('h1', {}, 'Odaya davetlisin'),
    h('p', { class: 'lead' }, 'Adını yaz ve gir. Oda sahibi onaylayınca oyuna katılırsın.'),
    error && h('p', { class: 'err', role: 'alert' }, error),
    nameField(),
    h('div', { class: 'go' }, h('button', { class: 'btn main' }, 'Odaya gir'),
      h('button', { class: 'link', type: 'button', onclick: () => { leave(); home(); } }, 'Kendi odamı kuracağım')));
  show(h('main', { class: 'home' }, side(null).el, form));
  form.querySelector('#ad').focus();
}
const waiting = (title, note, ...btn) => show(h('main', { class: 'center' }, h('h2', {}, title), note && h('p', { class: 'note' }, note), ...btn));

/* ---------- oda sahibi ---------- */
async function openRoom(settings) {
  waiting('Oda hazırlanıyor', 'Şifre üretiliyor, kelimeler yükleniyor.');
  const secret = newSecret();
  try {
    const [keys] = await Promise.all([roomKeys(secret), loadDict(settings.lang)]);
    const H = host = { secret, asks: [], links: new Map(), tokens: new Map(), locked: false };
    H.peer = await hostRoom(keys, ch => greet(H, ch));
    H.game = new Game({ onChange: () => push(H), onTell: (id, m) => (id === 'ev' ? receive(m) : H.links.get(id)?.send(m)),
      onLearn: (lang, w) => { const k = 'ctw-ek-' + lang; store.set(localStorage, k, [...new Set([...(store.get(localStorage, k) || []), w])].slice(-2000)); } });
    H.game.configure(settings);
    role = 'host';
    act = m => H.game.act('ev', m);
    H.timer = setInterval(() => {
      H.game.tick();
      const now = Date.now();
      for (const [id, ch] of H.links) {
        if (now - ch.seen > 30000) ch.close(); else if (now - ch.seen > 16000) H.game.setHere(id, false);
      }
    }, 200);
    H.game.add('ev', myName);
    addEventListener('beforeunload', guard);
  } catch (e) {
    console.warn(e);
    closeHost();
    home('Oda kurulamadı. İnternetini kontrol edip tekrar dene.');
  }
}
const guard = e => { e.preventDefault(); e.returnValue = ''; };

function push(H) {
  if (H.queued) return;
  H.queued = true;
  queueMicrotask(() => {
    H.queued = false;
    if (H !== host) return;
    for (const [id, ch] of H.links) ch.send(H.game.view(id));
    receive(H.game.view('ev'));
  });
}
function greet(H, ch) {
  ch.seen = Date.now();
  setTimeout(() => { if (!ch.asked) ch.close(); }, 20000);
  ch.onmessage = m => {
    ch.seen = Date.now();
    if (!m || typeof m !== 'object') return;
    if (m.t === 'p') { ch.send({ t: 'p' }); if (ch.pid) H.game.setHere(ch.pid, true); return; }
    if (ch.pid) return fromGuest(H, ch, m);
    if (m.t !== 'gir' || ch.asked || typeof m.token !== 'string' || !/^[0-9a-f]{32}$/.test(m.token)) return;
    ch.asked = true; ch.token = m.token;
    const known = H.tokens.get(m.token);
    if (known && H.game.get(known)) return seat(H, ch, known);
    if (H.locked) return refuse(ch, 'kilitli');
    if (H.asks.length >= 8 || H.game.players.length >= 8) return refuse(ch, 'dolu');
    ch.wants = String(m.name || '').replace(/\s+/g, ' ').trim().slice(0, 16) || 'Adsız';
    H.asks.push(ch); ch.send({ t: 'bekle' });
    sound.play('sira'); drawAsks();
  };
  ch.onclose = () => {
    H.asks = H.asks.filter(a => a !== ch); drawAsks();
    if (ch.pid && H.links.get(ch.pid) === ch) { H.links.delete(ch.pid); H.game.setHere(ch.pid, false); }
  };
}
const refuse = (ch, why) => { ch.send({ t: 'ret', why }); ch.finish(); };
function seat(H, ch, id) {
  const old = H.links.get(id);
  H.links.set(id, ch); ch.pid = id;
  if (old && old !== ch) old.close();
  H.game.setHere(id, true); push(H);
}
function answer(ch, ok) {
  const H = host;
  H.asks = H.asks.filter(a => a !== ch);
  if (!ok) refuse(ch, 'hayir');
  else {
    const id = randomHex(6);
    if (H.game.add(id, ch.wants)) { H.tokens.set(ch.token, id); seat(H, ch, id); } else refuse(ch, 'dolu');
  }
  drawAsks();
}
function fromGuest(H, ch, m) {
  if (m.t === 'oyun') H.game.act(ch.pid, m.m);
  else if (m.t === 'yaz') typing(H, ch.pid, m.s);
  else if (m.t === 'cik') drop(H, ch.pid);
}
function drop(H, id, why) {
  const ch = H.links.get(id);
  H.links.delete(id);
  for (const [t, p] of H.tokens) if (p === id) H.tokens.delete(t);
  H.game.remove(id);
  if (ch) { ch.pid = null; ch.asked = true; why ? refuse(ch, why) : ch.close(); }
}
function typing(H, id, s) {
  const g = H.game;
  if (g.phase !== 'oyun' || g.g.turn !== id || g.g.step !== 'yaz') return;
  const m = { t: 'yaz', id, s: clean(s, g.settings.lang).slice(0, 45) };
  for (const [pid, ch] of H.links) if (pid !== id) ch.send(m);
  if (id !== 'ev') receive(m);
}
function drawAsks() {
  let box = document.querySelector('.asks');
  if (!host?.asks.length) return box?.remove();
  if (!box) { box = h('div', { class: 'asks' }); app.prepend(box); }
  // Aynı istekler duruyorsa dokunma: tam basarken düğme yer değiştirmesin.
  if (box.asks === host.asks && box.count === host.asks.length) return;
  box.asks = host.asks; box.count = host.asks.length;
  box.replaceChildren(...host.asks.map(ch => h('div', {}, h('span', {}, h('b', {}, ch.wants), ' odaya girmek istiyor'),
    h('button', { class: 'btn small main', onclick: () => answer(ch, true) }, 'Al'),
    h('button', { class: 'btn small', onclick: () => answer(ch, false) }, 'Reddet'))));
}
function closeHost() {
  if (!host) return;
  clearInterval(host.timer);
  for (const ch of [...host.links.values(), ...host.asks]) refuse(ch, 'kapandi');
  const p = host.peer; setTimeout(() => p?.destroy(), 900);
  host = null; removeEventListener('beforeunload', guard);
}
// Sözlük + bu tarayıcıda daha önce oylanıp kabul edilen kelimeler
async function gameDict(lang) {
  const d = await loadDict(lang);
  for (const w of store.get(localStorage, 'ctw-ek-' + lang) || []) if (clean(w, lang) === w) d.learn(w);
  return d;
}
async function startGame() {
  const H = host, lang = H.game.settings.lang;
  try { const d = await gameDict(lang); if (H === host) H.game.start(d); } catch { toast('Sözlük inmedi. İnternetini kontrol et.'); }
}

/* ---------- misafir ---------- */
const REFUSED = {
  hayir: 'Oda sahibi seni almadı.', kilitli: 'Oda kilitli. Oda sahibinden kilidi açmasını iste.',
  dolu: 'Oda dolu.', atildi: 'Oda sahibi seni odadan çıkardı.', kapandi: 'Oda kapandı.',
};
async function enter(secret, again) {
  const G = guest = { secret, token: again?.token || randomHex(16), tries: again?.tries || 0, inside: again?.inside };
  store.set(sessionStorage, 'ctw-oda', { secret, token: G.token });
  if (!again) waiting('Odaya bağlanıyorsun', 'Birkaç saniye sürebilir.');
  try {
    G.keys = again?.keys || await roomKeys(secret);
    const { ch, peer } = await joinRoom(G.keys);
    if (G !== guest) return peer.destroy();
    Object.assign(G, { ch, peer }); ch.seen = Date.now();
    role = 'guest';
    act = m => ch.send({ t: 'oyun', m });
    ch.onmessage = m => {
      ch.seen = Date.now();
      if (m.t === 'bekle') waiting('Onay bekleniyor', 'Oda sahibi seni içeri alınca burası kendiliğinden açılır.', h('button', { class: 'btn', onclick: () => { leave(); home(); } }, 'Vazgeç'));
      else if (m.t === 'ret') { leave(); m.why === 'kilitli' ? joinScreen(secret, REFUSED.kilitli) : home(REFUSED[m.why] || 'Odaya girilemedi.'); }
      else if (m.t !== 'p') { if (m.t === 'durum') { G.inside = true; G.tries = 0; } receive(m); }
    };
    ch.onclose = () => { clearInterval(G.timer); peer.destroy(); if (G === guest) retry(G); };
    G.timer = setInterval(() => { ch.send({ t: 'p' }); if (Date.now() - ch.seen > 16000) ch.close(); }, 4000);
    ch.send({ t: 'gir', name: myName, token: G.token });
  } catch (e) {
    console.warn(e);
    if (G !== guest) return;
    if (G.inside) return retry(G);
    leave();
    joinScreen(secret, e.type === 'peer-unavailable' ? 'Böyle bir oda yok. Oda kapanmış veya link eksik kopyalanmış olabilir.' : 'Odaya bağlanılamadı. Tekrar dene, olmazsa başka bir internetle dene.');
  }
}
function retry(G) {
  if (!G.inside || G.tries >= 8) { leave(); return home('Oda sahibiyle bağlantı koptu.'); }
  toast('Bağlantı koptu, tekrar bağlanılıyor');
  setTimeout(() => { if (G === guest) enter(G.secret, { ...G, tries: G.tries + 1 }); }, Math.min(1000 * 1.6 ** G.tries, 8000));
}
function leave() {
  if (guest) {
    const { ch, peer, timer } = guest; guest = null;
    clearInterval(timer);
    if (ch) { ch.send({ t: 'cik' }); ch.finish(); setTimeout(() => peer.destroy(), 900); }
    store.set(sessionStorage, 'ctw-oda', null);
  }
  closeHost(); S = null; role = null; act = () => {};
}
function exit() {
  if (role === 'host' && host.game.players.length > 1 && !exit.sure) {
    exit.sure = true; setTimeout(() => { exit.sure = false; }, 3000);
    return toast('Oda herkes için kapanır. Çıkmak için tekrar bas.');
  }
  exit.sure = false; leave(); home();
}

/* ---------- gelen her şey ---------- */
function receive(m) {
  if (m.t === 'durum') {
    const old = S; S = m; S.at = performance.now();
    if (m.phase === 'lobi') return lobby();
    if (!game || game.mode !== m.settings.mode || game.lang !== m.settings.lang) buildGame();
    game.draw(old);
    return;
  }
  if (m.t === 'yaz') { if (game?.board && S.turn === m.id) game.ghost(m.s); }
  else if (m.t === 'hata') { sound.play('hata'); game?.say(m.msg, true); game?.wrong?.(); }
  else if (m.t === 'tamam') { sound.play('tamam'); game?.say(m.msg); game?.right?.(); }
}

/* ---------- lobi ---------- */
function inviteLink() { return location.href.split('#')[0] + '#' + host.secret; }
async function copy(text, ok) {
  try { await navigator.clipboard.writeText(text); toast(ok); } catch { toast('Kopyalanamadı. Şifreyi elle seçip kopyala.'); }
}
function lobby() {
  const me = S.me, isHost = role === 'host', s = S.settings;
  const scroll = document.querySelector('.lobby')?.scrollTop || 0;
  const people = h('section', {},
    h('h2', {}, `Masadakiler (${S.players.length}/8)`),
    h('ul', { class: 'plist' }, S.players.map(p => h('li', { class: p.here ? '' : 'away' }, h('span', { class: `name c${p.color}` }, p.name),
      h('span', { class: 'grow' }, p.id === me ? 'sen' : p.id === 'ev' ? 'oda sahibi' : p.here ? '' : 'bağlantısı koptu'),
      isHost && p.id !== me && h('button', { class: 'link', onclick: () => drop(host, p.id, 'atildi') }, 'Çıkar')))),
    isHost ? h('div', { class: 'go' }, h('button', { class: 'btn main', onclick: startGame }, S.players.length > 1 ? 'Oyunu başlat' : 'Tek başına dene'),
      h('button', { class: 'link', onclick: exit }, 'Odayı kapat'))
      : h('div', { class: 'go' }, h('p', { class: 'note' }, 'Oda sahibi başlatınca oyun açılacak.'), h('button', { class: 'link', onclick: exit }, 'Odadan çık')));
  people.querySelector('.go').style.marginTop = '18px';
  let side;
  if (isHost) {
    side = h('section', {},
      h('h2', {}, 'Arkadaşlarını çağır'),
      h('span', { class: 'secret' }, host.reveal ? prettySecret(host.secret) : '•••• '.repeat(6).trim()),
      h('div', { class: 'go' },
        h('button', { class: 'btn', onclick: () => copy(inviteLink(), 'Davet linki kopyalandı') }, 'Linki kopyala'),
        navigator.share && h('button', { class: 'btn', onclick: () => navigator.share({ title: 'Connect the Words', url: inviteLink() }).catch(() => {}) }, 'Paylaş'),
        h('button', { class: 'link', onclick: () => { host.reveal = !host.reveal; lobby(); } }, host.reveal ? 'Şifreyi gizle' : 'Şifreyi göster')),
      h('p', { class: 'note' }, host.locked ? 'Oda kilitli, yeni kimse giremez.' : 'Linke tıklayan herkes önce senden izin ister.', ' ',
        h('button', { class: 'link', onclick: () => { host.locked = !host.locked; lobby(); } }, host.locked ? 'Kilidi aç' : 'Odayı kilitle')));
  } else side = null;
  const set = h('section', {}, isHost ? [h('h2', {}, 'Ne oynuyoruz?'), ...settingsForm({ ...s }, c => host.game.configure(c))]
    : [h('h2', {}, MODES[s.mode][0]), h('p', { class: 'note' }, MODES[s.mode][1]),
      h('p', {}, `Kelimeler ${LANGS[s.lang]}.`, turnGame(s.mode) ? ` Süre ${s.sec} saniye, ${s.lives} can.` : '')]);
  const focus = document.activeElement?.name && [document.activeElement.name, document.activeElement.value];
  show(h('main', { class: 'lobby' }, h('div', { class: 'in' }, h('div', {}, side, people), set)));
  if (side) people.style.marginTop = '28px';
  document.querySelector('.lobby').scrollTop = scroll;
  if (focus) document.querySelector(`input[name="${focus[0]}"][value="${focus[1]}"]`)?.focus();
  drawAsks();
}

/* ---------- oyun ekranı ---------- */
const player = id => S.players.find(p => p.id === id);
const timeLeft = () => Math.max(0, S.left - (performance.now() - S.at));
const pips = (n, total) => h('span', { class: 'pips', role: 'img', 'aria-label': `${n} hak` }, Array.from({ length: total }, (_, i) => h('i', { class: i < n ? '' : 'no' })));

function buildGame() {
  const { mode, lang } = S.settings;
  const seats = h('div', { class: 'seats' });
  const mute = h('button', { class: 'icon', 'aria-label': 'Sesi aç veya kapat', onclick: () => { sound.toggle(); mute.replaceChildren(icon(sound.muted ? ICONS.mute : ICONS.sound)); } }, icon(sound.muted ? ICONS.mute : ICONS.sound));
  const top = h('header', { class: 'top' }, seats, mute, h('button', { class: 'icon', 'aria-label': 'Oyundan çık', onclick: exit }, icon(ICONS.exit)));
  const info = h('p', { class: 'info' }), say = h('p', { class: 'say', role: 'status' });
  const board = h('main', { class: 'board' }, info, say);
  const time = h('div', { class: 'time' }), secs = h('div', { class: 'secs' });
  const rack = h('footer', { class: 'rack' }, time);
  show(top, board, rack);
  const G = game = { mode, lang, el: board, rack, info, secs, up: w => upper(w, lang) };
  let sayTimer;
  G.say = (msg, bad) => {
    clearTimeout(sayTimer); say.textContent = msg; say.className = 'say' + (bad ? ' bad' : '');
    sayTimer = setTimeout(() => { say.textContent = ''; }, 2600);
  };
  ({ zincir: chainGame, cagrisim: chainGame, grupla: groupGame, cember: wheelGame })[mode](G);
  const inner = G.draw, kill = G.destroy;
  let lastSec = 99;
  const clock = setInterval(() => {
    if (S?.phase !== 'oyun') { time.style.transform = 'scaleX(0)'; secs.textContent = ''; return; }
    const ms = timeLeft(), s = Math.ceil(ms / 1000);
    time.style.transform = `scaleX(${Math.min(1, ms / S.total)})`;
    time.classList.toggle('low', ms < 5000);
    secs.textContent = s > 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : s;
    if (s !== lastSec && s <= 5 && s > 0 && (S.turn === S.me || S.step === 'oyna')) sound.play('tik');
    lastSec = s;
  }, 100);
  G.destroy = () => { clearInterval(clock); kill?.(); };
  G.draw = old => {
    seats.replaceChildren(...S.players.filter(p => p.playing || S.phase !== 'oyun').map(p => {
      const on = S.phase === 'oyun' && S.turn === p.id, pr = S.progress?.[p.id];
      return h('div', { class: `seat c${p.color}${on ? ' on' : ''}${(turnGame(mode) && p.lives <= 0) || !p.here ? ' out' : ''}` }, p.name,
        h('small', {}, h('span', {}, `${p.score} puan`), turnGame(mode) ? pips(p.lives, S.settings.lives) : pr ? h('span', {}, `${pr.n}/4`) : null));
    }));
    seats.querySelector('.on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    inner(old);
    announce(old);
    board.querySelector('.end')?.remove();
    rack.hidden = false;
    if (S.phase === 'bitti') { board.append(endScreen()); rack.hidden = true; info.textContent = ''; }
    drawAsks();
  };
}
function announce(old) {
  const e = S.last;
  if (!e || !old || old.last?.n === e.n) return;
  const who = e.id === S.me ? 'Sen' : player(e.id)?.name || 'Oyuncu';
  if (e.k === 'kelime') sound.play('tas');
  if (e.k === 'can') {
    sound.play('can');
    const mine = e.id === S.me;
    const why = e.why === 'sure' ? (mine ? 'Süren bitti' : `${who} yetiştiremedi`) : `${game.up(e.w)} kabul edilmedi`;
    game.say(!e.out ? why : mine ? `${why}, elendin` : e.why === 'sure' ? `${why} ve elendi` : `${why}, ${who} elendi`, true);
  }
  if (e.k === 'cozdu') game.say(e.id === S.me ? 'Hepsini çözdün' : `${who} hepsini çözdü`);
  if (e.k === 'yandi') game.say(e.id === S.me ? 'Hakların bitti' : `${who} haklarını bitirdi`, true);
}
function endScreen() {
  const turn = turnGame(S.settings.mode);
  const list = S.players.filter(p => p.playing).sort((a, b) => (turn ? b.lives - a.lives : 0) || b.score - a.score);
  const tie = list[1] && list[0]?.score === list[1].score && !(turn && list[0].lives > list[1].lives);
  const lw = S.longest;
  return h('div', { class: 'end' }, h('div', { class: 'in' },
    h('h2', {}, S.solo ? 'Oyun bitti' : tie ? 'Berabere' : list[0]?.id === S.me ? 'Sen kazandın' : `${list[0]?.name || 'Kimse'} kazandı`),
    h('ol', {}, list.map(p => h('li', {}, h('span', { class: `name c${p.color}` }, p.name), h('b', {}, `${p.score} puan`)))),
    lw && h('p', { class: 'note' }, `En uzun kelime: ${game.up(lw.w)}, ${lw.w.length} harf${player(lw.by) ? `, ${player(lw.by).name}` : ''}.`),
    S.answer && h('div', { class: 'answers' }, bands(S.answer.map((g, i) => ({ i, ...g })))),
    role === 'host' ? h('div', { class: 'go' }, h('button', { class: 'btn main', onclick: startGame }, 'Tekrar oyna'),
      h('button', { class: 'btn', onclick: () => host.game.backToLobby() }, 'Masaya dön'))
      : h('p', { class: 'note' }, 'Yeni oyunu oda sahibi başlatır.')));
}

/* zincir + çağrışım */
function chainGame(G) {
  const linked = G.mode === 'zincir';
  G.board = new ChainBoard(G.el, linked);
  const tiles = h('div', { class: 'tiles' });
  const input = h('input', { type: 'text', autocomplete: 'off', autocapitalize: 'off', spellcheck: false, enterKeyHint: 'send', maxLength: 45, 'aria-label': 'Kelimen' });
  input.setAttribute('autocorrect', 'off'); input.setAttribute('spellcheck', 'false');
  const slot = h('div', { class: 'slot' }, tiles, input);
  const form = h('form', { class: 'in', onsubmit: e => { e.preventDefault(); send(); } }, G.secs, slot, h('button', { class: 'btn main', onpointerdown: e => e.preventDefault() }, 'Koy'));
  const vote = h('div', { class: 'vote', hidden: true });
  const rackIn = h('div', { class: 'rackin' }, form, vote); G.rack.append(rackIn);
  const fine = matchMedia('(pointer:fine)').matches;
  const myTurn = () => S.phase === 'oyun' && S.turn === S.me && S.step === 'yaz';
  const canType = () => S.phase === 'oyun' && player(S.me)?.playing && player(S.me).lives > 0;
  const word = () => typed(input.value, G.lang);
  function drawSlot() {
    const l = [...G.up(word())], me = player(S.me);
    tiles.replaceChildren(...(l.length ? l.map(c => h('span', { class: `tile c${me?.color ?? 2}` }, c))
      : [h('span', { class: 'hint' }, hint())]));
    const all = l.length && input.selectionStart === 0 && input.selectionEnd === input.value.length;
    slot.classList.toggle('picked', !!all);
    slot.classList.toggle('off', linked && myTurn() && l.length > 0 && word()[0] !== S.need.ch);
    const s = Math.min(1, (slot.clientWidth - 16) / Math.max(1, tiles.scrollWidth));
    tiles.style.transform = `scale(${s})`;
  }
  function hint() {
    const me = player(S.me);
    if (!me?.playing) return 'Bu oyunu izliyorsun, sonrakine girersin';
    if (me.lives <= 0) return 'Elendin';
    if (!myTurn()) return `${player(S.turn)?.name || 'Diğer oyuncu'} yazıyor`;
    if (!fine && document.activeElement !== input) return 'Yazmak için ekrana dokun';
    return linked ? `${G.up(S.need.ch)} ile başlayan bir kelime` : `${G.up(S.chain.at(-1).w)} ile bağlantılı bir kelime`;
  }

  /* Klavye hep yazı kutusuna gitsin: sekme açıkken tıklamadan, nereye tıklanırsa tıklansın. */
  const grab = () => {
    if (!canType()) return;
    input.focus({ preventScroll: true });
    if (input.selectionStart !== 0 || input.selectionEnd === 0) toEnd();
  };
  const toEnd = () => { const n = input.value.length; input.setSelectionRange(n, n); };
  const onKey = e => {
    if (e.target === input || e.ctrlKey || e.metaKey || e.altKey || !canType()) return;
    const letter = e.key.length === 1 && typed(e.key, G.lang);
    if (e.key === 'Enter' && e.target.closest?.('button')) return;
    if (!letter && !['Backspace', 'Enter', 'Dead', 'Process', 'Unidentified'].includes(e.key)) return;
    grab(); // tuşun kendisi de odaklanan kutuya yazılır
    if (e.key === 'Enter') { e.preventDefault(); send(); }
  };
  const onClick = e => { if (!e.target.closest?.('.asks,.end,.vote')) grab(); };
  const onBack = () => { if (!document.hidden) { if (fine) grab(); drawSlot(); } };
  document.addEventListener('keydown', onKey, true);
  document.addEventListener('click', onClick);
  document.addEventListener('visibilitychange', onBack);
  addEventListener('focus', onBack);
  input.addEventListener('focus', drawSlot);
  input.addEventListener('blur', () => {
    drawSlot();
    if (fine) setTimeout(() => { if (document.hasFocus() && document.activeElement === document.body) grab(); }, 0);
  });
  input.addEventListener('click', () => { toEnd(); drawSlot(); });
  input.addEventListener('keyup', drawSlot);

  // Telefon klavyesi kelimeyi kendi içinde tutar (composition); temizlerken onu da bıraktır.
  let composing = false;
  input.addEventListener('compositionstart', () => { composing = true; });
  input.addEventListener('compositionend', () => { composing = false; tidy(); });
  const tidy = () => { const w = word(); if (!composing && typed(input.value, G.lang).length !== input.value.length) input.value = w; };
  const wipe = () => {
    input.value = '';
    if (composing && document.activeElement === input) { composing = false; input.blur(); input.focus({ preventScroll: true }); }
  };

  let sent = 0, later;
  input.addEventListener('input', e => {
    if (!e.isComposing) tidy();
    drawSlot();
    if (!myTurn()) return;
    G.ghost(word());
    clearTimeout(later);
    const go = () => { sent = Date.now(); const s = word(); role === 'host' ? typing(host, 'ev', s) : guest?.ch?.send({ t: 'yaz', s }); };
    Date.now() - sent > 120 ? go() : later = setTimeout(go, 120);
  });
  function send() {
    if (!canType()) return;
    if (!myTurn()) return G.say('Sıra sende değil', true);
    if (word()) act({ t: 'kelime', w: word() });
  }
  G.ghost = s => {
    let l = [...G.up(s)];
    if (linked && l.length && s[0] !== S.need.ch) l = [];
    if (!l.length && linked) l = [G.up(S.need.ch), ''];
    G.board.ghost(S.phase === 'oyun' ? l : []);
  };
  G.wrong = () => { input.focus({ preventScroll: true }); input.select(); drawSlot(); };
  G.destroy = () => {
    G.board.destroy(); clearTimeout(later);
    document.removeEventListener('keydown', onKey, true); document.removeEventListener('click', onClick);
    document.removeEventListener('visibilitychange', onBack); removeEventListener('focus', onBack);
  };
  G.draw = old => {
    const first = S.count + 1 - S.chain.length;
    if (old?.phase !== 'oyun' && S.phase === 'oyun' && G.used) { // yeni oyun: tahtayı temizle
      G.board.destroy(); G.board.cam.remove(); G.board = new ChainBoard(G.el, linked);
    }
    G.used = true;
    G.board.draw(S.chain.map((c, i) => {
      const o = { letters: [...G.up(c.w)], cls: c.by ? `c${player(c.by)?.color ?? 2}` : 'c2' };
      if (linked && i === S.chain.length - 1) o.join = c.w.length - 1 - S.need.back;
      return o;
    }), first, !!old && old.count !== S.count && old.phase === S.phase);
    const l = S.last;
    if (['kelime', 'can'].includes(l?.k) && l.id === S.me && old && old.last?.n !== l.n) wipe();
    G.info.textContent = `${S.count} kelime`;
    if (S.step === 'oyla' && S.phase === 'oyun') {
      const w = S.pending, prev = S.chain.at(-1).w, can = S.turn !== S.me && player(S.me)?.playing;
      vote.replaceChildren(...[G.secs, h('p', {}, ...(S.unknown ? [h('b', {}, G.up(w)), S.turn === S.me ? ' sözlükte yok, oylanıyor' : ' sözlükte yok, sayılsın mı?']
        : [h('b', {}, G.up(prev)), ' ile ', h('b', {}, G.up(w)), S.turn === S.me ? ' oylanıyor' : ' bağlantılı mı?'])),
        can && h('button', { class: 'btn', disabled: S.myVote != null, onclick: () => act({ t: 'oy', v: true }) }, S.myVote === true ? 'Olur dedin' : 'Olur'),
        can && h('button', { class: 'btn', disabled: S.myVote != null, onclick: () => act({ t: 'oy', v: false }) }, S.myVote === false ? 'Olmaz dedin' : 'Olmaz')].filter(Boolean));
      vote.hidden = false; form.classList.add('under');
      G.board.ghost([...G.up(w)]);
    } else {
      if (!vote.hidden) { form.prepend(G.secs); vote.hidden = true; form.classList.remove('under'); if (fine) grab(); }
      G.ghost(myTurn() ? word() : '');
    }
    drawSlot();
    if (myTurn() && !(old?.turn === S.me && old?.step === 'yaz' && old?.phase === 'oyun')) { sound.play('sira'); grab(); drawSlot(); }
  };
  if (fine) queueMicrotask(grab);
}

/* grupla */
const bands = list => list.map(g => h('div', { class: `band c${[1, 0, 5, 4][g.i]}` }, h('b', {}, g.title), g.words.map(w => upper(w, S.settings.lang)).join(', ')));
function groupGame(G) {
  let order = [], round = 0, sel = new Set();
  const wrap = h('div', { class: 'gwrap' }); G.el.append(wrap);
  const btnSend = h('button', { class: 'btn main', onclick: () => act({ t: 'grup', words: [...sel] }) }, 'Grupla');
  const left = h('div', { class: 'left' });
  const mix = h('button', { class: 'btn', onclick: () => { for (let i = order.length - 1; i > 0; i--) { const j = Math.random() * (i + 1) | 0; [order[i], order[j]] = [order[j], order[i]]; } paint(); } }, 'Karıştır');
  G.rack.append(h('div', { class: 'acts' }, G.secs, left, mix, btnSend));
  function paint() {
    const gone = new Set(S.solved.flatMap(g => g.words));
    sel = new Set([...sel].filter(w => !gone.has(w)));
    const free = !S.done && S.step === 'oyna' && S.phase === 'oyun';
    const reveal = S.answer && S.step === 'goster';
    wrap.replaceChildren(...bands(S.solved),
      ...(reveal ? bands(S.answer.map((g, i) => ({ i, ...g })).filter(g => !S.solved.some(s => s.i === g.i))) : [
        h('div', { class: 'grid' }, order.filter(w => !gone.has(w)).map(w => h('button', { class: `word${sel.has(w) ? ' sel' : ''}${w.length > 8 ? ' long' : ''}`, disabled: !free, 'aria-pressed': String(sel.has(w)), onclick: () => {
          sel.has(w) ? sel.delete(w) : sel.size < 4 && sel.add(w); paint();
        } }, G.up(w))))]));
    btnSend.disabled = !free || sel.size !== 4; mix.disabled = !free;
    left.replaceChildren('Hak', pips(S.mistakes, 4));
    G.info.textContent = reveal ? (S.round < S.rounds ? 'Yeni bulmaca geliyor' : 'Sonuçlar geliyor') : '';
  }
  G.right = () => { sel.clear(); };
  G.draw = old => {
    if (S.round !== round || old?.phase === 'bitti') { round = S.round; order = [...S.words]; sel.clear(); }
    paint();
  };
}

/* harf çemberi */
function wheelGame(G) {
  let picks = [], drag = false, key = '', nodes = [];
  const line = svg('polyline', { points: '' });
  const wheel = h('div', { class: 'wheel' }, svg('svg', { viewBox: '0 0 100 100' }, line));
  const found = h('div', { class: 'found' });
  G.el.classList.add('wheeling'); G.el.append(h('div', { class: 'wwrap' }, found, wheel));
  const tiles = h('div', { class: 'tiles' });
  const slot = h('div', { class: 'slot' }, tiles);
  G.rack.append(h('div', { class: 'in' }, G.secs, slot,
    h('button', { class: 'btn', onclick: () => { picks.pop(); paint(); } }, 'Sil'), h('button', { class: 'btn main', onclick: () => send() }, 'Gönder')));
  const at = i => { const a = i / 7 * Math.PI * 2 - Math.PI / 2; return [50 + 36 * Math.cos(a), 50 + 36 * Math.sin(a)]; };
  const open = () => S.phase === 'oyun' && S.step === 'oyna' && player(S.me)?.playing;
  const word = () => picks.map(i => S.letters[i]).join('');
  function paint() {
    nodes.forEach((n, i) => n.classList.toggle('sel', picks.includes(i)));
    line.setAttribute('points', picks.map(i => at(i).join(',')).join(' '));
    tiles.replaceChildren(...(picks.length ? picks.map(i => h('span', { class: `tile c${player(S.me)?.color ?? 2}` }, G.up(S.letters[i])))
      : [h('span', { class: 'hint' }, open() ? 'Harflerin üstünden sürükle veya yaz' : S.step === 'goster' ? 'Yeni harfler geliyor' : 'Bu oyunu izliyorsun')]));
    const s = Math.min(1, (slot.clientWidth - 16) / Math.max(1, tiles.scrollWidth)); tiles.style.transform = `scale(${s})`;
  }
  function send() { if (open() && picks.length) act({ t: 'kelime', w: word() }); picks = []; paint(); }
  function hit(e) {
    const r = wheel.getBoundingClientRect(), x = (e.clientX - r.left) / r.width * 100, y = (e.clientY - r.top) / r.height * 100;
    return S.letters.findIndex((_, i) => { const [a, b] = at(i); return Math.hypot(a - x, b - y) < 11.500; });
  }
  let moved = 0;
  wheel.addEventListener('pointerdown', e => {
    if (!open()) return;
    const i = hit(e); if (i < 0) return;
    e.preventDefault(); try { wheel.setPointerCapture(e.pointerId); } catch {}
    drag = true; moved = 0;
    if (!picks.includes(i)) { picks.push(i); sound.play('tas'); } else if (picks.at(-1) === i) picks.pop();
    paint();
  });
  wheel.addEventListener('pointermove', e => {
    if (!drag) return;
    const i = hit(e); if (i < 0) return;
    if (picks.at(-2) === i) { picks.pop(); paint(); } else if (!picks.includes(i)) { picks.push(i); moved++; sound.play('tas'); paint(); }
  });
  const up = () => { if (!drag) return; drag = false; if (moved) send(); };
  wheel.addEventListener('pointerup', up); wheel.addEventListener('pointercancel', () => { drag = false; picks = []; paint(); });
  const onkey = e => {
    if (!open() || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Enter') { if (e.target.closest?.('.top,.asks')) return; e.preventDefault(); return send(); }
    if (e.key === 'Backspace') { e.preventDefault(); picks.pop(); return paint(); }
    if (e.key.length !== 1) return;
    const c = typed(e.key, G.lang); if (!c) return;
    const i = S.letters.findIndex((l, k) => l === c && !picks.includes(k));
    if (i >= 0) { picks.push(i); sound.play('tas'); paint(); }
  };
  addEventListener('keydown', onkey);
  G.destroy = () => removeEventListener('keydown', onkey);
  G.draw = () => {
    const k = S.letters.join('');
    if (k !== key) {
      key = k; picks = []; nodes.forEach(n => n.remove());
      nodes = S.letters.map((c, i) => { const [x, y] = at(i), b = h('button', { tabIndex: -1 }, G.up(c)); b.style.left = x + '%'; b.style.top = y + '%'; return b; });
      wheel.append(...nodes);
    }
    found.replaceChildren(...[...S.found].reverse().map(f => h('span', { class: `c${player(f.by)?.color ?? 2}` }, G.up(f.w))),
      ...(S.missed || []).map(w => h('span', { class: 'miss' }, G.up(w))));
    G.info.textContent = S.missed ? 'Çerçeveli olanları kimse bulamadı' : `Tur ${S.round}/${S.rounds}, ${S.found.length} kelime bulundu`;
    paint();
  };
}

/* ---------- açılış ---------- */
function boot() {
  if (!window.crypto?.subtle || !window.RTCPeerConnection) return waiting('Bu tarayıcıda çalışmıyor', 'Güncel Chrome, Edge, Firefox veya Safari ile aç.');
  const raw = location.hash;
  if (raw) history.replaceState(null, '', location.pathname + location.search); // şifre adres çubuğunda kalmasın
  const secret = readSecret(raw), saved = store.get(sessionStorage, 'ctw-oda');
  if (secret && secret !== saved?.secret) { if (role) leave(); return joinScreen(secret); }
  if (saved?.secret && readSecret(saved.secret) && myName) return enter(saved.secret, { token: saved.token, tries: 0 }), waiting('Odaya dönülüyor');
  if (secret) return joinScreen(secret);
  home(raw.length > 1 ? 'Davet linki eksik görünüyor. Linkin tamamını kopyalayıp tekrar aç.' : null);
}
addEventListener('hashchange', () => { if (location.hash.length > 1 && role !== 'host') boot(); });
boot();
