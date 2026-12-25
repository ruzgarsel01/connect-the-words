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
export const upper = (w, lang) => w.toLocaleUpperCase(LOCALE[lang]);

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
  return { lang, words: new Set(all), common, starts, size: all.length };
}
