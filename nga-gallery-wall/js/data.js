// Collection index built by build.py from github.com/NationalGalleryOfArt/opendata.
// Each object row: [id, uuid, w, h, title, date, year, artists[], nats[], cls, medium,
//                   styles[], schools[], techs[], themes[], keywords, alt, accession, credit]
export let T = {};
export let O = [];
export const byId = new Map();
export const state = { loaded: 0, total: 0, done: false };

let hay = [];
const listeners = new Set();
export const onData = fn => (listeners.add(fn), () => listeners.delete(fn));

export const IIIF = u => 'https://api.nga.gov/iiif/' + u;
export const thumbUrl = u => IIIF(u) + '/full/500,/0/default.jpg';
export const heroUrl = u => IIIF(u) + '/full/!1600,1600/0/default.jpg';
export const fullUrl = u => IIIF(u) + '/full/max/0/default.jpg';

// lowercase, strip accents and punctuation, so a term matches at word starts: "gerome" finds Gérôme
export const norm = s => ' ' + String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ');
export const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export const artistsOf = o => o[7].map(a => T.artist[a]);

export async function load() {
  const meta = await (await fetch('data/meta.json')).json();
  T = meta.tables; state.total = meta.count;
  emit('meta');
  const parts = new Array(meta.chunks.length);
  await Promise.all(meta.chunks.map(async (fn, i) => {
    const rows = await (await fetch('data/' + fn)).json();
    parts[i] = rows;
    for (const o of rows) { byId.set(o[0], O.length); O.push(o) }
    state.loaded += rows.length;
    emit('chunk');
    indexSoon();
  }));
  state.done = true;
  emit('done');
}
function emit(kind) { listeners.forEach(fn => fn(kind)) }

// The search text for each work is built in small slices while the browser is idle, so loading
// never freezes scrolling; a search that arrives first finishes the remainder on the spot.
const haystack = o => [o[4], artistsOf(o).join(' '), o[10], o[5], o[11].map(s => T.style[s]).join(' '),
  o[12].map(s => T.school[s]).join(' '), o[13].map(s => T.tech[s]).join(' '), o[14].map(s => T.theme[s]).join(' '),
  o[15], o[8].map(s => T.nat[s]).join(' '), T.cls[o[9]], o[16]].map(norm).join(' \u0001 ') + ' ';
let indexing = false;
const idle = window.requestIdleCallback || (fn => setTimeout(() => fn({ timeRemaining: () => 8 }), 16));
function indexSoon() {
  if (indexing) return; indexing = true;
  idle(function step(deadline) {
    while (hay.length < O.length && deadline.timeRemaining() > 2) for (let k = 0; k < 200 && hay.length < O.length; k++) hay.push(haystack(O[hay.length]));
    if (hay.length < O.length) idle(step); else indexing = false;
  });
}
function indexNow() { while (hay.length < O.length) hay.push(haystack(O[hay.length])) }

export const get = id => O[byId.get(+id)];
// resolves once the object is in memory, or null when the whole index has loaded without it
export function whenObject(id) {
  return new Promise(res => {
    const check = () => { const o = get(id); if (o) { off(); res(o) } else if (state.done) { off(); res(null) } };
    const off = onData(check); check();
  });
}

let seed = Math.random() * 1e9 | 0;
export const reshuffle = () => { seed = Math.random() * 1e9 | 0 };
const rnd = id => { let x = (id ^ seed) >>> 0; x = Math.imul(x ^ x >>> 16, 0x45d9f3b); x = Math.imul(x ^ x >>> 16, 0x45d9f3b); return (x ^ x >>> 16) >>> 0 };

// ---------- search words ----------
// A query word matches whole words in the record, in any of its plural forms ("wolf" finds wolves,
// "moon" does not find "Moonen"). A word that matches nothing whole falls back to matching word
// starts, so half-typed names ("rembr") still work. Mood words also try a few related words,
// listed in SYN, and those count for less. A word in "quotes" is matched as typed, with no extras.
const STOP = new Set('a an and the of in on at to by for with from or as is'.split(' '));
const SYN = {
  wolf: 'werewolf lycanthrope lupine', werewolf: 'wolf lycanthrope lupine', lycanthrope: 'werewolf wolf',
  moon: 'moonlight moonlit moonrise moonbeam lunar crescent', moonlight: 'moonlit moon moonrise moonbeam', moonlit: 'moonlight moon',
  night: 'nocturne nighttime midnight nocturnal darkness', nocturne: 'night moonlight midnight', midnight: 'night nocturne',
  dusk: 'twilight evening sunset gloaming', twilight: 'dusk evening gloaming', evening: 'dusk twilight',
  forest: 'woods woodland trees grove thicket wilderness', woods: 'forest woodland trees grove thicket', woodland: 'forest woods',
  fog: 'mist misty foggy haze', mist: 'fog misty foggy haze', storm: 'tempest thunderstorm lightning gale',
  snow: 'snowy winter blizzard', winter: 'snow snowy', hunt: 'hunter hunting huntsman hounds chase', hunter: 'hunt hunting huntsman',
  dog: 'hound hounds', hound: 'dog hounds', beast: 'monster', monster: 'beast demon',
  blood: 'bloody bloodied wound massacre slaughter', massacre: 'slaughter blood', dark: 'darkness shadow shadows gloom gloomy',
  shadow: 'shadows darkness', ghost: 'specter spectre phantom apparition spirit', witch: 'witches witchcraft sorceress sabbath',
  death: 'dead corpse skull skeleton grave tomb', skull: 'skeleton death', demon: 'devil demons fiend satan', devil: 'demon satan fiend',
  horror: 'macabre demon devil hell skeleton corpse witch monster ghost', eerie: 'ghost phantom mist moonlight night',
  spooky: 'ghost phantom witch skeleton', haunted: 'ghost phantom specter', creepy: 'ghost phantom skeleton', ruin: 'ruins',
};
const singular = w => w.length < 4 ? w : /ies$/.test(w) ? w.slice(0, -3) + 'y' : /ves$/.test(w) ? w.slice(0, -3) + 'f'
  : /(ss|x|z|ch|sh)es$/.test(w) ? w.slice(0, -2) : /[^su]s$/.test(w) ? w.slice(0, -1) : w;
function forms(w) {
  const b = singular(w), out = new Set([w, b, b + 's', b + 'es']);
  if (/[^aeiou]y$/.test(b)) out.add(b.slice(0, -1) + 'ies');
  if (/f$/.test(b)) out.add(b.slice(0, -1) + 'ves');
  if (/ves$/.test(w)) { out.add(w.slice(0, -1)); out.add(w.slice(0, -3) + 'fe') }
  return [...out];
}
// query text → word groups; every group has to match. Each group: what was typed, its own word
// forms, the related words tried (one regex finds the first of either), and the prefix to fall back on.
export function parseQuery(q) {
  const groups = [];
  for (const m of String(q || '').matchAll(/"([^"]*)"?|(\S+)/g)) {
    const quoted = m[1] != null, words = norm(m[1] ?? m[2]).split(' ').filter(Boolean);
    if (!words.length) continue;
    if (quoted) { const p = words.join(' '); groups.push(group(p, [p], [], [], null)); continue }
    for (const w of words) {
      const related = (SYN[w] || SYN[singular(w)] || '').split(' ').filter(Boolean);
      groups.push(group(w, forms(w), related, related.flatMap(forms), ' ' + w));
    }
  }
  // "the", "of" and friends only count when they're all there is
  return groups.some(g => !g.stop) ? groups.filter(g => !g.stop) : groups;
}

const group = (word, own, related, relForms, prefix) => ({
  word, related, prefix, stop: STOP.has(word), own: new Set(own),
  re: new RegExp(' (' + [...new Set([...own, ...relForms])].sort((a, b) => b.length - a.length).join('|') + ') '),
});

// Shape and size checks. Sizes are pixels needed for a crop at 300 ppi (a crop of W × H fits when
// the image is at least W wide and H tall): ebook front 1600 × 2560, a 6 × 9 paperback front with
// 0.125″ bleed 1875 × 2775, and a full 6 × 9 wrap (back, ~0.6″ spine, front, bleed) 3900 × 2775.
export const SIZES = { ebook: [1600, 2560], print: [1875, 2775], wrap: [3900, 2775] };

// what the last search did, for the wall's status line
export const lastSearch = { full: 0, partial: 0, related: [], loose: [] };

// f: {q, cls, style, tech, theme, nat, artist, medium, orient, size, from, to, sort}; returns object ids
export function search(f) {
  const groups = parseQuery(f.q), G = groups.length;
  if (G) indexNow();
  const num = v => v === '' || v == null ? -1 : +v;
  const cls = num(f.cls), st = num(f.style), te = num(f.tech), th = num(f.theme), na = num(f.nat);
  const artist = (f.artist || '').trim().toLowerCase(), medium = (f.medium || '').trim().toLowerCase();
  const from = parseInt(f.from), to = parseInt(f.to), size = SIZES[f.size];
  const hits = [], whole = new Array(G).fill(false);
  for (let i = 0; i < O.length; i++) {
    const o = O[i];
    if (cls >= 0 && o[9] !== cls) continue;
    if (st >= 0 && !o[11].includes(st)) continue;
    if (te >= 0 && !o[13].includes(te)) continue;
    if (th >= 0 && !o[14].includes(th)) continue;
    if (na >= 0 && !o[8].includes(na)) continue;
    if (artist && !o[7].some(a => T.artist[a].toLowerCase().includes(artist))) continue;
    if (medium && !(o[10] || '').toLowerCase().includes(medium)) continue;
    if (from && !(o[6] != null && o[6] >= from)) continue;
    if (to && !(o[6] != null && o[6] <= to)) continue;
    if (size && !(o[2] >= size[0] && o[3] >= size[1])) continue;
    if (f.orient) {
      const r = o[2] / o[3];
      if (f.orient === 'cover' && !(r >= .58 && r <= .76)) continue;
      if (f.orient === 'portrait' && !(r < .9)) continue;
      if (f.orient === 'landscape' && !(r > 1.1)) continue;
      if (f.orient === 'square' && !(r >= .9 && r <= 1.1)) continue;
    }
    if (!G) { hits.push([i, 0, 0, 0]); continue }
    // a hit in the title is worth most, then the artist, then the catalogue fields, then the description
    const h = hay[i], tEnd = h.indexOf('\u0001'), aEnd = h.indexOf('\u0001', tEnd + 1), altStart = h.lastIndexOf('\u0001');
    const at = p => p < tEnd ? 10 : p < aEnd ? 6 : p < altStart ? 3 : 1;
    let wm = 0, pm = 0, score = 0;
    for (let g = 0; g < G; g++) {
      const m = groups[g].re.exec(h);
      if (m) { wm |= 1 << g; whole[g] = true; score += at(m.index) * (groups[g].own.has(m[1]) ? 1 : .6); continue }
      const p = groups[g].prefix ? h.indexOf(groups[g].prefix) : -1;
      if (p >= 0) { pm |= 1 << g; score += at(p) * .25 }
    }
    if (wm | pm) hits.push([i, score, wm, pm]);
  }
  // a word falls back to word starts only when it matched nothing whole anywhere
  const loose = groups.map((g, k) => !whole[k] && !!g.prefix);
  const out = [], near = [];
  for (const x of hits) {
    if (!G) { out.push(x); continue }
    let n = 0;
    for (let g = 0; g < G; g++) if (x[2] >> g & 1 || (loose[g] && x[3] >> g & 1)) n++;
    if (n === G) out.push(x); else if (G > 1 && n === G - 1) near.push(x);
  }
  // with two or more words and few works that have them all, follow with works that miss one word
  const partial = out.length < 30 ? near : [];
  Object.assign(lastSearch, {
    full: out.length, partial: partial.length,
    related: groups.flatMap(g => g.related).filter((r, i, a) => a.indexOf(r) === i && !groups.some(g => g.word === r)),
    loose: groups.filter((g, k) => loose[k]).map(g => g.word),
  });
  return order(out, f, G, cls).concat(order(partial, f, G, cls));
}
function order(list, f, G, cls) {
  const sort = f.sort === 'rel' && !G ? 'shuffle' : f.sort || 'shuffle';
  const yr = i => O[i][6] ?? 99999;
  if (sort === 'rel') list.sort((a, b) => b[1] - a[1] || rnd(O[a[0]][0]) - rnd(O[b[0]][0]));
  else if (sort === 'old') list.sort((a, b) => yr(a[0]) - yr(b[0]));
  else if (sort === 'new') list.sort((a, b) => (O[b[0]][6] ?? -1e9) - (O[a[0]][6] ?? -1e9));
  else if (sort === 'big') list.sort((a, b) => O[b[0]][2] * O[b[0]][3] - O[a[0]][2] * O[a[0]][3]);
  else list.sort((a, b) => rnd(O[a[0]][0]) - rnd(O[b[0]][0]));
  let ids = list.map(x => O[x[0]][0]);
  // on a plain shuffle, lead with paintings, drawings, prints and photographs so the first screen looks like art, not furniture plates
  if (sort === 'shuffle' && !G && cls < 0) {
    const fav = new Set(['Painting', 'Drawing', 'Print', 'Photograph'].map(n => T.cls.indexOf(n)));
    const a = [], b = [];
    for (const id of ids) (fav.has(get(id)[9]) ? a : b).push(id);
    ids = a.concat(b);
  }
  return ids;
}

// works that share an artist, then a movement or subject, with the given one
export function related(o, n = 12) {
  const seen = new Set([o[0]]), out = [];
  const add = pred => { for (const x of O) { if (out.length >= n) return; if (!seen.has(x[0]) && pred(x)) { seen.add(x[0]); out.push(x[0]) } } };
  if (o[7].length) add(x => x[7].some(a => o[7].includes(a)));
  if (o[11].length) add(x => x[11].some(s => o[11].includes(s)) && x[9] === o[9]);
  if (o[14].length) add(x => x[14].some(s => o[14].includes(s)) && x[9] === o[9]);
  return out;
}
