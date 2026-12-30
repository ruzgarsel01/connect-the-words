# Connect the Words

Arkadaşlarla tarayıcıdan oynanan kelime oyunu. Kurulum yok: oyun oyuncuların tarayıcıları arasında döner.

**Oyna:** https://ruzgarsel01.github.io/connect-the-words/

## Oyunlar

- **Kelime zinciri:** kelimen öncekinin son harfiyle başlar. Süreyi kaçıran can kaybeder. Her 10 kelimede süre 1 saniye kısalır (en az 8).
- **Çağrışım:** önceki kelimeyle bağlantılı bir şey yazarsın, diğerleri oylar.
- **Dörtlü gruplar:** 16 kelimeden ortak noktası olan dörtlüleri bulma yarışı, 3 bulmaca.
- **Harf çemberi:** 7 harften kelime çıkarma, 3 tur. Kelimenin puanını ilk bulan alır.

Hepsi İngilizce veya Türkçe oynanır. Sözlüklerde argo ve küfür de var. Türkçede ek almış biçimler kuralla tanınır. Sözlükte olmayan kelime ikinci kez gönderilirse oylanır, kabul edilirse oda sahibinin tarayıcısında kalıcı olur. 1-8 kişi.

## Oda ve şifreleme

1. Oda şifresi tarayıcıda rastgele üretilir: 24 karakter, 120 bit.
2. Argon2id (64 MB, 3 tur) şifreden anahtar türetir. Oda adresi de buradan çıkar, adresten şifreye dönülemez.
3. Her bağlantıda tek kullanımlık ECDH P-256 anahtarı değişilir ve oda anahtarıyla birleştirilir.
4. Bütün mesajlar AES-256-GCM ile şifrelenir. Değiştirilen veya tekrar gönderilen mesaj reddedilir ve bağlantı kapanır.
5. Şifreyi bilen kişi bile oda sahibi onaylamadan giremez.

Şifre davet linkinin `#` kısmındadır. Tarayıcılar bu kısmı sunucuya göndermez, site de açılınca adres çubuğundan siler.

### Bilinmesi gerekenler

- Şifreleme koddadır ama gizli olan kod değil oda şifresidir. Kodun açık olması güvenliği bozmaz.
- Tarayıcıları tanıştırmak için ücretsiz PeerJS sunucusu kullanılır. Kimin ne zaman bağlandığını görebilir, şifreyi ve oyunu göremez.
- Ağ doğrudan bağlantıya izin vermezse (mobil internet, okul ağı) mesajlar herkese açık iki MQTT sunucusundan (EMQX, HiveMQ) geçer. Sunucular yalnızca şifreli paket görür.
- Doğrudan bağlantıda oyuncular birbirinin IP adresini görebilir. Linki tanıdıklarına at.
- Hakem oda sahibinin tarayıcısıdır. Oda sahibi sayfayı kapatırsa oda da kapanır.

## Dosyalar

| Dosya | İş |
|---|---|
| `js/crypto.js` | şifre, anahtarlar, mesaj şifreleme |
| `js/net.js` | tarayıcılar arası bağlantı |
| `js/engine.js` | dört oyunun kuralları |
| `js/groups.js` | gruplama bulmacalarının kelimeleri |
| `js/main.js`, `js/ui.js`, `css/` | ekranlar |
| `words/` | sözlükler |

## Kullanılanlar

[PeerJS](https://peerjs.com) (MIT), [hash-wasm](https://github.com/Daninet/hash-wasm) (MIT), Signika yazı tipi (OFL).
Kelime listeleri: [dwyl/english-words](https://github.com/dwyl/english-words), [word-list](https://github.com/sindresorhus/word-list), [turkish-word-list](https://github.com/mertemin/turkish-word-list), [Turkce-Kelime-Listesi](https://github.com/CanNuhlar/Turkce-Kelime-Listesi), an-array-of-turkish-words, [zemberek-nlp](https://github.com/ahmetaa/zemberek-nlp), [hunspell-tr](https://github.com/tdd-ai/hunspell-tr), ENABLE, [SCOWL](https://github.com/en-wl/wordlist), [FrequencyWords](https://github.com/hermitdave/FrequencyWords).
