// Oda şifresi -> anahtarlar -> şifreli mesajlar.
//
//  1. Oda şifresi: 24 karakter, 32'lik alfabe = 120 bit rastgelelik (crypto.getRandomValues).
//  2. Argon2id (64 MB, 3 tur) şifreden 32 baytlık ana anahtarı üretir.
//  3. HKDF ana anahtardan oda adresini ve ortak sırrı ayrı ayrı türetir. Oda adresinden şifreye dönülemez.
//  4. Her bağlantıda iki taraf tek kullanımlık ECDH P-256 anahtarı üretir. Oturum anahtarı
//     ECDH sonucu + ortak sırdan gelir: şifreyi bilmeyen araya giremez, şifre sonradan
//     sızsa bile eski oyunların kaydı açılamaz.
//  5. Mesajlar AES-256-GCM. Her yön için ayrı anahtar, sıra numarası nonce'un içinde:
//     değiştirilen veya tekrar gönderilen mesaj reddedilir.

const te = new TextEncoder(), td = new TextDecoder();
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // I, O, 0, 1 yok: karışmasın
export const SECRET_LEN = 24;

export function newSecret() {
  const b = crypto.getRandomValues(new Uint8Array(SECRET_LEN));
  let s = '';
  for (const x of b) s += ALPHABET[x & 31];
  return s;
}
export const prettySecret = s => s.match(/.{1,4}/g).join('-');

// Linkten, "ABCD-EFGH-..." biçiminden veya düz metinden şifreyi çıkarır. Geçersizse null.
export function readSecret(text) {
  let t = String(text || '').trim();
  if (t.includes('#')) t = t.slice(t.indexOf('#') + 1);
  t = t.toUpperCase().replace(/[\s-]/g, '');
  return t.length === SECRET_LEN && [...t].every(c => ALPHABET.includes(c)) ? t : null;
}

export function randomHex(n) {
  return [...crypto.getRandomValues(new Uint8Array(n))].map(x => x.toString(16).padStart(2, '0')).join('');
}
function concat(...parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
async function hkdf(ikm, salt, info, len) {
  const k = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt, info: te.encode(info) }, k, len * 8));
}

export async function roomKeys(secret, argon2id = globalThis.hashwasm.argon2id) {
  const master = await argon2id({
    password: secret, salt: te.encode('connect-the-words/oda/v1'),
    parallelism: 1, iterations: 3, memorySize: 65536, hashLength: 32, outputType: 'binary',
  });
  const none = new Uint8Array(32);
  const id = await hkdf(master, none, 'oda-adresi', 16);
  const psk = await hkdf(master, none, 'ortak-sir', 32);
  master.fill(0);
  return { roomId: 'ctw-' + [...id].map(x => x.toString(16).padStart(2, '0')).join(''), psk };
}

const ECDH = { name: 'ECDH', namedCurve: 'P-256' };
const HELLO_LEN = 32 + 65;

export async function startHandshake() {
  const pair = await crypto.subtle.generateKey(ECDH, false, ['deriveBits']);
  const pub = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  const hello = concat(crypto.getRandomValues(new Uint8Array(32)), pub);
  return { priv: pair.privateKey, hello };
}

// role: 'host' | 'guest'
export async function finishHandshake(role, mine, theirHello, psk) {
  if (!(theirHello instanceof Uint8Array) || theirHello.length !== HELLO_LEN) throw new Error('bad hello');
  const theirPub = await crypto.subtle.importKey('raw', theirHello.slice(32), ECDH, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: theirPub }, mine.priv, 256));
  const [g, h] = role === 'guest' ? [mine.hello, theirHello] : [theirHello, mine.hello];
  const salt = new Uint8Array(await crypto.subtle.digest('SHA-256', concat(te.encode('ctw/v1'), g, h)));
  const ikm = concat(shared, psk);
  const imp = async (info, use) =>
    crypto.subtle.importKey('raw', await hkdf(ikm, salt, info, 32), 'AES-GCM', false, [use]);
  const send = role === 'guest' ? 'misafir>ev' : 'ev>misafir';
  const recv = role === 'guest' ? 'ev>misafir' : 'misafir>ev';
  return new Session(await imp(send, 'encrypt'), await imp(recv, 'decrypt'), send, recv);
}

const PAD = 256;
class Session {
  constructor(sk, rk, sl, rl) {
    Object.assign(this, { sk, rk, sl: te.encode(sl), rl: te.encode(rl), sn: 0, rn: 0 });
  }
  iv(n) {
    const b = new Uint8Array(12);
    new DataView(b.buffer).setBigUint64(4, BigInt(n));
    return b;
  }
  async seal(obj) {
    const n = this.sn++;
    const body = te.encode(JSON.stringify(obj));
    // Kelimenin uzunluğu paket boyundan anlaşılmasın diye 256'nın katına tamamla (JSON boşluğu yok sayar).
    const padded = new Uint8Array(Math.ceil((body.length + 1) / PAD) * PAD).fill(32);
    padded.set(body);
    const ct = new Uint8Array(await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: this.iv(n), additionalData: this.sl }, this.sk, padded));
    const no = new Uint8Array(4);
    new DataView(no.buffer).setUint32(0, n);
    return concat(no, ct);
  }
  async open(bytes) {
    if (bytes.length < 20) throw new Error('short frame');
    const n = new DataView(bytes.buffer, bytes.byteOffset).getUint32(0);
    if (n < this.rn) throw new Error('replay'); // görülmüş veya geride kalmış paket
    const plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: this.iv(n), additionalData: this.rl }, this.rk, bytes.subarray(4));
    this.rn = n + 1;
    return JSON.parse(td.decode(plain));
  }
}
