const LOCALE = { en: 'en', tr: 'tr' };
const LETTERS = { en: /^[a-z]+$/, tr: /^[abcçdefgğhıijklmnoöprsştuüvyz]+$/ };

// Kullanıcının yazdığını sözlükteki biçime çevirir. Harf dışı bir şey varsa ''.
export function clean(word, lang) {
  let w = String(word || '').trim();
  if (w.length > 60) return '';
  if (lang === 'en') w = w.replace(/[ıİI]/g, 'i').toLowerCase();
  else w = w.toLocaleLowerCase(LOCALE.tr).replace(/â/g, 'a').replace(/î/g, 'i').replace(/û/g, 'u');
  w = w.replace(/['’\-\s]/g, '');
  return LETTERS[lang].test(w) ? w : '';
}
// Yazarken: klavyeden gelen yanlış harf kelimeyi bozmasın. Uygun karşılığı varsa çevir, yoksa at.
const TO_EN = { ı: 'i', ç: 'c', ğ: 'g', ö: 'o', ş: 's', ü: 'u', â: 'a', î: 'i', û: 'u' };
const TO_TR = { â: 'a', î: 'i', û: 'u' };
export function typed(raw, lang) {
  const low = lang === 'en' ? String(raw).replace(/[İI]/g, 'i').toLowerCase() : String(raw).toLocaleLowerCase('tr');
  const map = lang === 'en' ? TO_EN : TO_TR;
  return [...low].map(c => map[c] || c).filter(c => LETTERS[lang].test(c)).join('').slice(0, 45);
}
export const upper = (w, lang) => w.toLocaleUpperCase(LOCALE[lang]);

/* Türkçede her ek almış biçim listeye sığmaz. Listede olmayan kelimeye, listedeki bir
   kelime + kurala uygun ekler mi diye bakılır (gözlükçü + ler, telefon + umdaki). */
const YAPIM = '(?:l[ıiuü][kğ]|[cç][ıiuü]|l[ıiuü]|s[ıiuü]z|c[ıiuü][kğ]|[cç][ae])';
const IYELIK = '(?:[ıiuü]?m[ıiuü]z|[ıiuü]?n[ıiuü]z|[ıiuü]?m|[ıiuü]?n|s?[ıiuü])';
const DURUM = '(?:n?[dt][ae]n?|y?l[ae]|n?[ıiuü]n|[yn]?[ıiuü]|[yn]?[ae])';
const EKFIIL = '(?:y?[dt][ıiuü](?:m|n|k|n[ıiuü]z|l[ae]r)?|y?m[ıiuü]ş(?:[ıiuü]m|s[ıiuü]n|l[ae]r)?|y?s[ae](?:m|n|k)?|[dt][ıiuü]r|y?[ıiuü]m|s[ıiuü]n|y?[ıiuü]z|s[ıiuü]n[ıiuü]z)';
const EKLER = new RegExp(`^${YAPIM}{0,2}(?:l[ae]r)?${IYELIK}?${DURUM}?(?:ki(?:l[ae]r)?(?:n?[ıiuü]n?|nd[ae]n?)?)?${EKFIIL}?$`);
const SERT = { b: 'p', c: 'ç', d: 't', ğ: 'k' };
function harmony(word, from) {
  let last = '';
  for (let i = 0; i < word.length; i++) {
    const c = word[i];
    if (!'aeıioöuü'.includes(c)) continue;
    if (i >= from && last) {
      if (word[i - 1] === 'k' && c === 'i') { last = c; continue; } // -ki uyuma girmez
      const back = 'aıou'.includes(last), round = 'oöuü'.includes(last);
      if (c === 'a' || c === 'e') { if ((c === 'a') !== back) return false; }
      else if (c !== (back ? (round ? 'u' : 'ı') : (round ? 'ü' : 'i'))) return false;
    }
    last = c;
  }
  return true;
}
export function builtFrom(word, words) {
  for (let n = word.length - 1; n >= 3; n--) {
    const stem = word.slice(0, n), rest = word.slice(n);
    if (!EKLER.test(rest) || !harmony(word, n)) continue;
    if (words.has(stem)) return stem;
    const hard = SERT[stem.at(-1)];
    if (hard && 'aeıiuü'.includes(rest[0]) && words.has(stem.slice(0, -1) + hard)) return stem;
  }
  return null;
}

const cache = {};
export function loadDict(lang) {
  return cache[lang] ||= (async () => {
    const get = async f => {
      const r = await fetch(`words/${f}.txt`);
      if (!r.ok) throw new Error('Sözlük indirilemedi');
      return (await r.text()).split('\n').filter(Boolean);
    };
    const [all, common] = await Promise.all([get(lang), get(lang + '-common')]);
    return makeDict(lang, all, common);
  })().catch(e => { delete cache[lang]; throw e; });
}
export function makeDict(lang, all, common) {
  const starts = {};
  for (const w of all) starts[w[0]] = (starts[w[0]] || 0) + 1;
  const words = new Set(all);
  return {
    lang, words, common, starts, size: all.length,
    has: w => words.has(w) || (lang === 'tr' && builtFrom(w, words) !== null),
    learn: w => { if (!words.has(w)) { words.add(w); starts[w[0]] = (starts[w[0]] || 0) + 1; } },
  };
}
