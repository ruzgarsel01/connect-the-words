// WebRTC bağlantısı (PeerJS). Tanıştırma sunucusu yalnızca rastgele görünen adresleri görür;
// oyun mesajları tarayıcıdan tarayıcıya, crypto.js ile şifrelenmiş gider.
import { startHandshake, finishHandshake, randomHex } from './crypto.js';

const LOCAL = ['localhost', '127.0.0.1'].includes(location.hostname);
const OPTS = LOCAL && new URLSearchParams(location.search).has('yerel')
  ? { host: '127.0.0.1', port: 9000, path: '/', secure: false, config: { iceServers: [] } } : {};
const MAX_MSG = 200000;
const asBytes = d => d instanceof ArrayBuffer ? new Uint8Array(d) : ArrayBuffer.isView(d)
  ? new Uint8Array(d.buffer, d.byteOffset, d.byteLength) : null;

// Şifreli kanal: gönderme ve alma sıraları korunur.
class Channel {
  constructor(conn, role, psk) {
    this.conn = conn; this.out = Promise.resolve(); this.in = Promise.resolve();
    this.closed = false; this.onmessage = () => {}; this.onclose = () => {}; this.onready = () => {};
    const start = async () => {
      this.hs = await startHandshake();
      if (role === 'guest') conn.send(this.hs.hello);
    };
    const opened = conn.open ? start() : new Promise((res, rej) => conn.on('open', () => start().then(res, rej)));
    conn.on('data', d => {
      this.in = this.in.then(async () => {
        if (this.closed) return;
        const b = asBytes(d);
        if (!b || b.length > MAX_MSG) throw new Error('bad frame');
        if (!this.session) {
          await opened;
          this.session = await finishHandshake(role, this.hs, b, psk);
          if (role === 'host') conn.send(this.hs.hello);
          this.hs = null;
          this.onready();
        } else this.onmessage(await this.session.open(b));
      }).catch(e => { console.warn('Kanal kapatıldı:', e.message || e.name); this.close(); });
    });
    conn.on('close', () => this.close());
    conn.on('error', () => this.close());
    conn.on('iceStateChanged', s => { if (s === 'failed' || s === 'closed') this.close(); });
    // El sıkışmayı bitirmeyen bağlantı açık kalmasın.
    setTimeout(() => { if (!this.session) this.close(); }, 25000);
  }
  send(obj) {
    if (this.closed || !this.session) return;
    this.out = this.out.then(async () => {
      const b = await this.session.seal(obj);
      if (!this.closed && this.conn.open) this.conn.send(b);
    }).catch(() => this.close());
  }
  // Kuyruktaki son mesaj gitsin, sonra kapat.
  finish() { this.out.then(() => setTimeout(() => this.close(), 400)); }
  close() {
    if (this.closed) return;
    this.closed = true;
    try { this.conn.close(); } catch {}
    this.onclose();
  }
}

function keepSignal(peer) {
  let wait = 1000;
  peer.on('open', () => { wait = 1000; });
  peer.on('disconnected', () => {
    if (peer.destroyed) return;
    setTimeout(() => { if (!peer.destroyed && peer.disconnected) peer.reconnect(); }, wait);
    wait = Math.min(wait * 2, 30000);
  });
}

export function hostRoom({ roomId, psk }, onChannel) {
  return new Promise((resolve, reject) => {
    const peer = new Peer(roomId, OPTS);
    let up = false;
    const timer = setTimeout(() => { if (!up) { peer.destroy(); reject(new Error('timeout')); } }, 20000);
    peer.on('open', () => { if (!up) { up = true; clearTimeout(timer); resolve(peer); } });
    peer.on('error', e => {
      console.warn('peer', e.type);
      if (!up) { clearTimeout(timer); peer.destroy(); reject(e); }
    });
    peer.on('connection', conn => {
      const ch = new Channel(conn, 'host', psk);
      onChannel(ch);
    });
    keepSignal(peer);
  });
}

export function joinRoom({ roomId, psk }) {
  return new Promise((resolve, reject) => {
    const peer = new Peer('ctw-m-' + randomHex(16), OPTS);
    let done = false;
    const fail = e => { if (!done) { done = true; clearTimeout(timer); peer.destroy(); reject(e); } };
    const timer = setTimeout(() => fail(new Error('timeout')), 25000);
    peer.on('error', fail);
    peer.on('open', () => {
      if (done || peer.started) return;
      peer.started = true;
      const ch = new Channel(peer.connect(roomId, { serialization: 'raw', reliable: true }), 'guest', psk);
      ch.onready = () => { if (!done) { done = true; clearTimeout(timer); resolve({ ch, peer }); } };
      ch.onclose = () => fail(new Error('closed'));
    });
  });
}
