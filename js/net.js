// Oyuncuları birbirine bağlar. İki yol var, ikisinde de oyun mesajları crypto.js ile şifrelenmiş gider:
//  1. Doğrudan: WebRTC. Tarayıcıları PeerJS'in tanıştırma sunucusu tanıştırır.
//  2. Yedek: ağ doğrudan bağlantıya izin vermezse (mobil internet, okul ağı) herkese açık
//     MQTT sunucuları üzerinden. Sunucu yalnızca şifreli paket görür.
import { startHandshake, finishHandshake, randomHex } from './crypto.js?v=2';

const q = new URLSearchParams(location.search);
const TEST = ['localhost', '127.0.0.1'].includes(location.hostname) && q.has('yerel');
const PEER = TEST ? { host: '127.0.0.1', port: 9000, path: '/', secure: false, config: { iceServers: [] } }
  : { config: { iceServers: [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }] } };
const RELAYS = TEST ? ['ws://127.0.0.1:9001/mqtt'] : ['wss://broker.emqx.io:8084/mqtt', 'wss://broker.hivemq.com:8884/mqtt'];
const DIRECT = !(TEST && q.has('yedek'));
const RELAY_AFTER = 5000;
const MAX_MSG = 200000;
const asBytes = d => d instanceof ArrayBuffer ? new Uint8Array(d) : ArrayBuffer.isView(d)
  ? new Uint8Array(d.buffer, d.byteOffset, d.byteLength) : null;
const hex = b => [...b].map(x => x.toString(16).padStart(2, '0')).join('');
const unhex = s => Uint8Array.from(s.match(/../g), x => parseInt(x, 16));

// Şifreli kanal. link: { send(bytes), close(), open: Promise, strict }
class Channel {
  constructor(link, role, psk) {
    this.link = link; this.out = Promise.resolve(); this.in = Promise.resolve();
    this.closed = false; this.onmessage = () => {}; this.onclose = () => {}; this.onready = () => {};
    this.opened = link.open.then(async () => {
      this.hs = await startHandshake();
      if (role === 'guest') link.send(this.hs.hello);
    });
    this.opened.catch(() => this.close());
    link.ondata = d => {
      this.in = this.in.then(async () => {
        if (this.closed) return;
        const b = asBytes(d);
        if (!b || b.length > MAX_MSG) throw new Error('bad frame');
        if (this.session) return this.onmessage(await this.session.open(b));
        await this.opened;
        this.session = await finishHandshake(role, this.hs, b, psk);
        if (role === 'host') link.send(this.hs.hello);
        this.hs = null;
        this.onready();
      }).catch(e => {
        console.warn('Geçersiz paket:', e.message || e.name);
        // Yedek yolda araya çöp paket atılabilir: onu yok say, kanalı düşürme.
        if (link.strict || !this.session) this.close();
      });
    };
    link.onclose = () => this.close();
    setTimeout(() => { if (!this.session) this.close(); }, 25000);
  }
  send(obj) {
    if (this.closed || !this.session) return;
    this.out = this.out.then(async () => {
      const b = await this.session.seal(obj);
      if (!this.closed) this.link.send(b);
    }).catch(() => this.close());
  }
  // Kuyruktaki son mesaj gitsin, sonra kapat.
  finish() { this.out.then(() => setTimeout(() => this.close(), 400)); }
  close() {
    if (this.closed) return;
    this.closed = true;
    try { this.link.close(); } catch {}
    this.onclose();
  }
}

/* ---------- 1. doğrudan yol ---------- */
function peerLink(conn) {
  const link = { strict: true, send: b => { if (conn.open) conn.send(b); }, close: () => conn.close(), ondata() {}, onclose() {} };
  link.open = conn.open ? Promise.resolve() : new Promise(res => conn.on('open', res));
  conn.on('data', d => link.ondata(d));
  conn.on('close', () => link.onclose());
  conn.on('error', () => link.onclose());
  conn.on('iceStateChanged', s => { if (s === 'failed' || s === 'closed') link.onclose(); });
  return link;
}
function hostDirect(roomId, onLink) {
  let peer, gone = false, wait = 1000;
  const up = new Promise((resolve, reject) => {
    peer = new Peer(roomId, PEER);
    peer.on('open', () => { wait = 1000; resolve(); });
    peer.on('error', e => { console.warn('peer', e.type); reject(e); });
    peer.on('connection', c => onLink(peerLink(c)));
    peer.on('disconnected', () => {
      setTimeout(() => { if (!gone && !peer.destroyed && peer.disconnected) peer.reconnect(); }, wait);
      wait = Math.min(wait * 2, 30000);
    });
  });
  return { up, close() { gone = true; peer.destroy(); } };
}

/* ---------- 2. yedek yol: en küçük MQTT istemcisi ---------- */
const str = s => { const b = new TextEncoder().encode(s); return [b.length >> 8, b.length & 255, ...b]; };
function packet(type, ...parts) {
  const len = parts.reduce((n, p) => n + p.length, 0), head = [type];
  let n = len;
  do { let b = n % 128; n = Math.floor(n / 128); if (n) b |= 128; head.push(b); } while (n);
  const out = new Uint8Array(head.length + len);
  out.set(head); let o = head.length;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
class Mqtt {
  constructor(url, topic, ondata) {
    Object.assign(this, { url, topic, ondata, gone: false, wait: 1000 });
    this.up = new Promise((res, rej) => { this.res = res; this.rej = rej; });
    this.up.catch(() => {});
    this.connect();
  }
  connect() {
    let ws, buf = new Uint8Array(0), ping;
    try { ws = this.ws = new WebSocket(this.url, 'mqtt'); } catch (e) { return this.rej(e); }
    ws.binaryType = 'arraybuffer';
    ws.onopen = () => ws.send(packet(0x10, str('MQTT'), [4, 2, 0, 60], str('ctw' + randomHex(10))));
    ws.onmessage = e => {
      const add = new Uint8Array(e.data), all = new Uint8Array(buf.length + add.length);
      all.set(buf); all.set(add, buf.length); buf = all;
      for (;;) {
        let len = 0, mul = 1, i = 1, b;
        do { if (i >= buf.length) return; b = buf[i++]; len += (b & 127) * mul; mul *= 128; } while (b & 128 && i < 6);
        if (len > MAX_MSG + 200) return ws.close();
        if (buf.length < i + len) return;
        const type = buf[0] >> 4, body = buf.slice(i, i + len);
        buf = buf.slice(i + len);
        if (type === 2) {
          if (body[1]) return ws.close();
          ws.send(packet(0x82, [0, 1], str(this.topic), [0]));
          ping = setInterval(() => { if (ws.readyState === 1) ws.send(new Uint8Array([0xC0, 0])); }, 25000);
        } else if (type === 9) { if (body[2] === 128) return ws.close(); this.wait = 1000; this.res(); }
        else if (type === 3) this.ondata(body.slice(2 + (body[0] << 8 | body[1])));
      }
    };
    ws.onclose = () => {
      clearInterval(ping);
      this.rej(new Error('relay'));
      if (this.gone) return;
      setTimeout(() => { if (!this.gone) this.connect(); }, this.wait);
      this.wait = Math.min(this.wait * 2, 30000);
    };
  }
  publish(topic, ...parts) { if (this.ws?.readyState === 1) this.ws.send(packet(0x30, str(topic), ...parts)); }
  close() { this.gone = true; try { this.ws?.close(); } catch {} }
}
// Oda sahibinin kutusu: <oda>/ev, misafirinki: <oda>/<rastgele 32 hane>. Pakette önce misafirin adresi gelir.
function hostRelay(url, roomId, onLink) {
  const links = new Map();
  const m = new Mqtt(url, `${roomId}/ev`, b => {
    if (b.length < 17) return;
    const id = hex(b.subarray(0, 16)), data = b.slice(16);
    let link = links.get(id);
    if (!link) {
      if (data.length !== 97 || links.size > 40) return; // yeni bağlantı yalnızca el sıkışmayla başlar
      link = { strict: false, open: Promise.resolve(), send: x => m.publish(`${roomId}/${id}`, x), close: () => links.delete(id), ondata() {}, onclose() {} };
      links.set(id, link); onLink(link);
    }
    link.ondata(data);
  });
  return { up: m.up, close: () => m.close() };
}
function guestRelay(url, roomId) {
  const id = randomHex(16), raw = unhex(id);
  const link = { strict: false, send: x => m.publish(`${roomId}/ev`, raw, x), close: () => m.close(), ondata() {}, onclose() {} };
  const m = new Mqtt(url, `${roomId}/${id}`, b => link.ondata(b));
  link.open = m.up;
  return link;
}

/* ---------- dışarıya açılan iki işlev ---------- */
export async function hostRoom({ roomId, psk }, onChannel) {
  const onLink = link => onChannel(new Channel(link, 'host', psk));
  const ways = RELAYS.map(u => hostRelay(u, roomId, onLink));
  if (DIRECT) ways.push(hostDirect(roomId, onLink));
  const room = { destroy: () => ways.forEach(w => w.close()) };
  try {
    // Mümkünse hepsini bekle ki arkadaşlar her yoldan bulabilsin; ama biri yavaşsa takılma.
    await Promise.race([Promise.allSettled(ways.map(w => w.up)), new Promise(r => setTimeout(r, 6000))]);
    await Promise.race([Promise.any(ways.map(w => w.up)), new Promise((_, no) => setTimeout(() => no(new Error('timeout')), 14000))]);
  } catch (e) { room.destroy(); throw e; }
  return room;
}

export function joinRoom({ roomId, psk }) {
  return new Promise((resolve, reject) => {
    let done = false, peer, missing = false;
    const tries = new Set(), timers = [];
    const stop = () => { timers.forEach(clearTimeout); };
    const fail = e => { if (done) return; done = true; stop(); tries.forEach(c => c.close()); peer?.destroy(); reject(e); };
    const attempt = link => {
      const ch = new Channel(link, 'guest', psk);
      tries.add(ch);
      ch.onclose = () => tries.delete(ch);
      ch.onready = () => {
        if (done) return ch.close();
        done = true; stop(); tries.delete(ch);
        tries.forEach(c => c.close());
        if (!link.strict) peer?.destroy();
        resolve({ ch, peer: { destroy: () => { ch.close(); peer?.destroy(); } }, relay: !link.strict });
      };
    };
    let relaying = false;
    const relay = () => { if (!relaying && !done) { relaying = true; RELAYS.forEach(u => attempt(guestRelay(u, roomId))); } };
    if (DIRECT) {
      peer = new Peer('ctw-m-' + randomHex(16), PEER);
      let started = false;
      peer.on('open', () => {
        if (done || started) return;
        started = true;
        attempt(peerLink(peer.connect(roomId, { serialization: 'raw', reliable: true })));
      });
      peer.on('error', e => {
        console.warn('peer', e.type);
        if (e.type === 'peer-unavailable') missing = true;
        relay();
      });
    }
    timers.push(setTimeout(relay, DIRECT ? RELAY_AFTER : 0));
    // Tanıştırma sunucusu "böyle bir oda yok" dediyse yedek yoldan da kısa bir şans ver, sonra bırak.
    const t0 = Date.now();
    const check = setInterval(() => { if (done) clearInterval(check); else if (missing && Date.now() - t0 > 9000) { clearInterval(check); fail(Object.assign(new Error('no room'), { type: 'peer-unavailable' })); } }, 500);
    timers.push(setTimeout(() => fail(new Error('timeout')), 28000));
  });
}
