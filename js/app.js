import { STARTERS } from './songs.js';
import { starterXML, readXML, fileToXML } from './score.js';
import { renderSheet, useSheet, lineOf } from './sheet.js';
import { buttonNotes } from './theory.js';
import * as audio from './audio.js';
import * as stage from './stage.js';

const $ = id => document.getElementById(id);
const st = { id: 'twinkle', playing: false, pos: 0, speed: 0.75, loop: null, hands: 'both', worn: false, flip: false, names: true, lyrics: true, full: false, sndR: true, sndL: true, click: true, page: 0, dy: 0, dz: 0 };
const SAVED = ['id', 'speed', 'hands', 'worn', 'flip', 'names', 'lyrics', 'full', 'sndR', 'sndL', 'click', 'dy', 'dz'];
try { const s = JSON.parse(localStorage.getItem('squeezebox') || '{}'); for (const k of SAVED) if (k in s && typeof s[k] === typeof st[k]) st[k] = s[k]; } catch {}
const save = () => { try { localStorage.setItem('squeezebox', JSON.stringify(Object.fromEntries(SAVED.map(k => [k, st[k]])))); } catch {} };

/* ---- song library ---- */
let songs = STARTERS.map(s => ({ ...s })), song = null, meta = null, session = null, startAt = 0, nextR = 0, nextL = 0, nextClick = 0, token = 0;
const mem = new Map();
const db = new Promise(ok => { try { const r = indexedDB.open('squeezebox', 1); r.onupgradeneeded = () => r.result.createObjectStore('songs', { keyPath: 'id' }); r.onsuccess = () => ok(r.result); r.onerror = () => ok(null); } catch { ok(null); } });
const store = async (mode, f) => { const d = await db; if (!d) return null; return new Promise(ok => { const r = f(d.transaction('songs', mode).objectStore('songs')); r.onsuccess = () => ok(r.result); r.onerror = () => ok(null); }); };
const isOwn = s => s.own;
async function loadLibrary() {
  // Drop scores in songs/ and list them in songs/songs.json to have them on every device
  try {
    const r = await fetch('songs/songs.json');
    if (r.ok) for (const e of await r.json()) { const file = typeof e === 'string' ? e : e.file; songs.push({ id: 'f:' + file, title: e.title || file.replace(/\.[^.]+$/, ''), file, level: e.level || 'My songs folder' }); }
  } catch {}
  const rank = s => { const i = ['First steps', 'Easy', 'Medium', 'Challenge'].indexOf(s.level); return i < 0 ? 9 : i; };
  songs.sort((a, b) => rank(a) - rank(b));
  for (const s of (await store('readonly', o => o.getAll())) || []) songs.push({ ...s, own: true, level: 'Added on this device' });
}
async function xmlFor(s) {
  if (s.xml) return s.xml;
  if (s.file) { const r = await fetch('songs/' + s.file.split('/').map(encodeURIComponent).join('/')); if (!r.ok) throw Error(`Could not find ${s.file} in the songs folder.`); return (s.xml = await fileToXML(s.file, await r.arrayBuffer())); }
  return (s.xml = starterXML(s));
}
const say = (t, ms = 0) => { $('msg').textContent = t; clearTimeout(say.t); if (ms) say.t = setTimeout(() => { $('msg').textContent = ''; }, ms); };
const width = () => (session || innerWidth > 820 ? 1.5 : 0.9);
let shown = 0, sheetInfo = null, drawing = Promise.resolve();
const aspect = () => { if (session) return 1.3; const r = $('stage').getBoundingClientRect(); return r.width / r.height || 1.5; };
// One at a time: the engraver shares a single hidden page
const sheetFor = (s, w, my) => (drawing = drawing.catch(() => {}).then(() => (my === token ? engrave(s, w, my) : null)));
async function engrave(s, w, my) {
  const base = stage.pageWidth(w), at = f => renderSheet(s, Math.round(base * f), st.lyrics); let r = await at(1);
  if (!st.full) return r;
  // Full sheet: shrink the notes until the whole song fits, but never too small to read
  const a = aspect(), fits = () => r.total <= r.width / a * 0.98, f = Math.sqrt(r.total * a / base), max = w < 1 ? 1.3 : 1.7;
  if (!fits()) {
    for (const k of [1.03, 1.12]) if (f * k <= max && !fits() && my === token) r = await at(f * k);
    if (!fits() && my === token) r = await at(w < 1 ? 1.2 : 1.25);
  }
  return { ...r, aspect: a, whole: fits() };
}

async function open(id) {
  const my = ++token, s = songs.find(x => x.id === id) || songs[0]; pause(); say('Loading ' + s.title + '…');
  try {
    const xml = await xmlFor(s), next = readXML(xml, s.opts), w = width(), info = await sheetFor(next, w, my); if (my !== token) return;
    useSheet(info); song = next; meta = s; sheetInfo = info; shown = w; st.id = s.id; st.pos = 0; st.loop = null; startAt = 0; st.page = session ? st.page : Math.floor(songs.indexOf(s) / 6);
    stage.layout(song, w, info); size(); save(); ui(); drawList();
    song.warnings.length ? say(song.warnings.join(' '), 9000) : say('');
  } catch (e) { console.error(e); if (my === token) say(e.message || 'That song would not open.', 9000); if (!song && id !== 'twinkle') open('twinkle'); }
}
async function redraw() { const my = ++token, s = song, info = await sheetFor(s, shown, my); if (my === token) { useSheet(info); sheetInfo = info; relayout(); } }
// After the space around the sheet changes
const refit = () => { if (!song) return; if (width() !== shown) open(st.id); else if (st.full && Math.abs(aspect() / (sheetInfo.aspect || 1) - 1) > 0.03) redraw(); };
const relayout = () => { if (song) { stage.layout(song, shown, sheetInfo); size(); } };

/* ---- transport ---- */
const bpmAt = t => { let b = song.tempo[0].bpm; for (const x of song.tempo) { if (x.t > t + 1e-6) break; b = x.bpm; } return b; };
const barLen = () => { const b = song.bars[stage.barAt(Math.max(0, startAt))], f = song.bars[Math.min(1, song.bars.length - 1)]; return Math.max(b.len, f.len); };
function arm(from) { startAt = from; st.pos = from - barLen(); const i = (l) => { const k = l.findIndex(n => n.t >= from - 1e-6); return k < 0 ? l.length : k; }; nextR = i(song.right); nextL = i(song.left); nextClick = 0; clicks = beats(from); }
let clicks = [];
function beats(from) { // count-in clicks, then every beat of the song
  const out = [], b0 = song.bars[stage.barAt(from)], n = Math.round(barLen() / b0.beat);
  for (let i = n; i > 0; i--) out.push({ t: from - i * b0.beat, strong: i === n, count: true });
  for (const b of song.bars) for (let i = 0; i < Math.round(b.len / b.beat); i++) { const t = b.t + i * b.beat; if (t >= from - 1e-6) out.push({ t, strong: i === 0 && !b.pickup }); }
  return out;
}
const endAt = () => (st.loop ? st.loop.b : song.end);
function play() { if (!song) return; audio.wake(); const from = st.loop ? st.loop.a : st.pos >= song.end - 0.01 ? 0 : song.bars[stage.barAt(Math.max(st.pos, 0))].t; arm(from); st.playing = true; ui(); }
function pause() { st.playing = false; audio.hush(); if (song) st.pos = Math.max(st.pos, startAt); ui(); }
function jump(t) { const on = st.playing; audio.hush(); st.pos = Math.max(0, Math.min(t, song.end)); startAt = 0; if (on) { const l = st.loop; if (l && (t < l.a || t >= l.b)) st.loop = null; arm(song.bars[stage.barAt(st.pos)].t); } ui(); }
function lines() { const out = []; for (const b of song.bars) { const l = lineOf(b.src), p = out.at(-1); if (p && p.l === l && b.src === p.last + 1) { p.b = b.t + b.len; p.last = b.src; } else out.push({ l, a: b.t, b: b.t + b.len, last: b.src }); } return out; }
const lineIdx = () => { const L = lines(), t = Math.max(st.pos, startAt); return [L, Math.max(0, L.findLastIndex(x => x.a <= t + 1e-6))]; };
function stepLine(d) { const [L, i] = lineIdx(), n = L[Math.max(0, Math.min(L.length - 1, i + d))]; if (st.loop) st.loop = { a: n.a, b: n.b }; st.pos = n.a; startAt = st.loop ? n.a : 0; if (st.playing) { audio.hush(); arm(n.a); } ui(); }

let last = 0;
function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000 || 0); last = now; if (!song) return;
  if (st.playing) {
    const rate = bpmAt(st.pos) / 60 * st.speed; st.pos += dt * rate; const end = endAt();
    const ahead = st.pos + 0.12 * rate, wait = t => (t - st.pos) / rate;
    for (; nextR < song.right.length && song.right[nextR].t < Math.min(ahead, end - 1e-6); nextR++) { const n = song.right[nextR]; if (st.sndR) audio.reed(n.midi, wait(n.t), n.d / rate * 0.94); }
    for (; nextL < song.left.length && song.left[nextL].t < Math.min(ahead, end - 1e-6); nextL++) { const n = song.left[nextL]; if (st.sndL) for (const m of buttonNotes(n.col, n.row)) audio.reed(m, wait(n.t), n.d / rate * 0.6, { gain: n.row < 2 ? 0.09 : 0.045, cut: 1500, musette: 3 }); }
    for (; nextClick < clicks.length && clicks[nextClick].t < Math.min(ahead, end - 1e-6); nextClick++) { const c = clicks[nextClick]; if (st.click || c.count) audio.click(wait(c.t), c.strong); }
    if (st.pos >= end) { if (st.loop) arm(st.loop.a); else { st.pos = song.end; pause(); } }
    if (!session) $('seek').value = Math.max(0, st.pos) / song.end * 1000;
  }
  stage.pointers(st.playing); if (session) stage.refreshUI(st, songs);
  const from = st.loop ? st.loop.a : st.playing ? startAt : 0; stage.update(st.pos, from, st.loop ? st.loop.b : song.end); stage.render();
}

/* ---- controls, shared by the page and the headset ---- */
const pages = () => Math.ceil(songs.length / 6);
const HANDS = ['both', 'right', 'left'];
const setSpeed = v => { st.speed = Math.max(0.25, Math.min(1.25, Math.round(v * 20) / 20)); };
const acts = {
  play: () => (st.playing ? pause() : play()), restart: () => jump(st.loop ? st.loop.a : 0), lineBack: () => stepLine(-1), lineNext: () => stepLine(1),
  loop: () => { if (st.loop) { st.loop = null; } else { const [L, i] = lineIdx(); st.loop = { a: L[i].a, b: L[i].b }; } },
  hands: () => { st.hands = HANDS[(HANDS.indexOf(st.hands) + 1) % 3]; relayout(); },
  slower: () => setSpeed(st.speed - 0.05), faster: () => setSpeed(st.speed + 0.05), speed: () => setSpeed(1),
  sndR: () => { st.sndR = !st.sndR; }, sndL: () => { st.sndL = !st.sndL; }, click: () => { st.click = !st.click; },
  lyrics: () => { st.lyrics = !st.lyrics; redraw(); },
  full: () => { st.full = !st.full; redraw(); },
  names: () => { st.names = !st.names; relayout(); }, worn: () => { st.worn = !st.worn; relayout(); }, flip: () => { st.flip = !st.flip; relayout(); },
  up: () => { st.dy = Math.min(0.6, st.dy + 0.05); stage.place(); }, down: () => { st.dy = Math.max(-0.6, st.dy - 0.05); stage.place(); },
  closer: () => { st.dz = Math.max(-0.5, st.dz - 0.1); stage.place(); }, farther: () => { st.dz = Math.min(1, st.dz + 0.1); stage.place(); },
  center: () => stage.recenter(), exit: () => session?.end(), pageBack: () => { st.page = (st.page + pages() - 1) % pages(); }, pageNext: () => { st.page = (st.page + 1) % pages(); },
};
function act(a) { audio.wake(); if (a.startsWith('song:')) return open(a.slice(5)); if (!song) return; acts[a]?.(); save(); ui(); }
function ui() {
  $('play').textContent = st.playing ? 'Pause' : 'Play'; $('loop').setAttribute('aria-pressed', !!st.loop); $('hands').value = st.hands; $('speed').value = st.speed * 100; $('spd').textContent = Math.round(st.speed * 100) + '%';
  for (const k of ['sndR', 'sndL', 'click', 'names', 'lyrics', 'full', 'worn', 'flip']) $(k).setAttribute('aria-pressed', st[k]);
  for (const k of ['hands', 'names', 'worn', 'flip', 'key']) $(k).hidden = st.full; // these only matter with falling notes
  if (song) $('seek').value = Math.max(0, st.pos) / song.end * 1000;
}
function drawList() {
  const box = $('list'); box.replaceChildren(); let lv = '';
  for (const s of songs) {
    if (s.level !== lv) { const h = document.createElement('h2'); h.textContent = lv = s.level; box.append(h); }
    const b = document.createElement('button'); b.textContent = s.title; b.setAttribute('aria-pressed', s.id === st.id); b.onclick = () => { audio.wake(); open(s.id); };
    if (isOwn(s)) { const d = document.createElement('div'), x = document.createElement('button'); x.className = 'del'; x.textContent = '×'; x.setAttribute('aria-label', 'Remove ' + s.title); x.onclick = async () => { await store('readwrite', o => o.delete(s.id)); songs = songs.filter(y => y !== s); s.id === st.id ? open('twinkle') : drawList(); }; d.append(b, x); box.append(d); } else box.append(b);
  }
  const pick = meta && (meta.own || meta.file); $('hands2').hidden = !pick; if (!pick) return;
  const fill = (el, list, v) => { el.replaceChildren(...list.map(([k, n]) => new Option(n, k))); el.value = v; }, tr = song.tracks.map(t => [t.id, t.name]);
  fill($('rh'), tr, song.rh); fill($('lh'), [...tr, ...(song.hasChords ? [['chords', 'Bass and chords from chord symbols']] : []), ['none', 'Nothing']], song.lh);
}
for (const k of ['play', 'lineBack', 'lineNext', 'loop', 'sndR', 'sndL', 'click', 'names', 'lyrics', 'full', 'worn', 'flip']) $(k).onclick = () => act(k);
$('hands').onchange = e => { st.hands = e.target.value; relayout(); save(); };
$('speed').oninput = e => { setSpeed(e.target.value / 100); save(); ui(); };
$('seek').oninput = e => song && jump(e.target.value / 1000 * song.end);
for (const k of ['rh', 'lh']) $(k).onchange = () => { meta.opts = { rh: $('rh').value, lh: $('lh').value }; if (meta.own) store('readwrite', o => o.put({ id: meta.id, title: meta.title, xml: meta.xml, opts: meta.opts })); open(meta.id); };
$('cv').onclick = () => act('play');
addEventListener('keydown', e => { if (/INPUT|SELECT|BUTTON/.test(e.target.tagName) && e.key === ' ') return; if (e.target.tagName === 'SELECT' || e.target.tagName === 'INPUT') return; const k = { ' ': 'play', ArrowRight: 'lineNext', PageDown: 'lineNext', ArrowLeft: 'lineBack', PageUp: 'lineBack', l: 'loop' }[e.key]; if (k) { e.preventDefault(); act(k); } });

async function addFiles(files) {
  let lastId = null; const bad = [];
  for (const f of files) try {
    const xml = await fileToXML(f.name, await f.arrayBuffer()), r = readXML(xml), s = { id: 'u:' + Date.now() + ':' + f.name, title: r.title || f.name.replace(/\.[^.]+$/, ''), xml };
    await store('readwrite', o => o.put(s)); songs.push({ ...s, own: true, level: 'Added on this device' }); lastId = s.id;
  } catch (e) { bad.push(`${f.name}: ${e.message}`); }
  if (lastId) await open(lastId); if (bad.length) say(bad.join(' '), 12000);
}
$('add').onclick = () => $('file').click(); $('file').onchange = async e => { await addFiles([...e.target.files]); e.target.value = ''; };
addEventListener('dragover', e => e.preventDefault()); addEventListener('drop', e => { e.preventDefault(); if (e.dataTransfer.files.length) addFiles([...e.dataTransfer.files]); });

/* ---- headset ---- */
const renderer = stage.init($('cv'), st, act);
function size() { if (session) return; const r = $('stage').getBoundingClientRect(); if (r.width) stage.flat(r.width, r.height); }
let rz; addEventListener('resize', () => { size(); clearTimeout(rz); rz = setTimeout(() => { if (!session) refit(); }, 250); });
let mode = null;
(async () => {
  const can = async m => { try { return !!(await navigator.xr?.isSessionSupported(m)); } catch { return false; } };
  mode = (await can('immersive-ar')) ? 'immersive-ar' : (await can('immersive-vr')) ? 'immersive-vr' : null; $('xr').disabled = !mode;
  $('xrnote').textContent = mode ? 'Put your controllers down once you start. Pinch at a button to press it.' : 'No headset here. Open this page in the Quest browser to play in mixed reality, or practice right here.';
})();
$('xr').onclick = async () => {
  audio.wake();
  try {
    const s = await navigator.xr.requestSession(mode, { optionalFeatures: ['hand-tracking', 'local-floor'] }); session = s; pause();
    s.addEventListener('end', () => { session = null; pause(); stage.setXR(false); setTimeout(() => { size(); refit(); }, 50); });
    s.addEventListener('visibilitychange', () => { if (s.visibilityState === 'hidden') pause(); });
    await renderer.xr.setSession(s); stage.setXR(true); let n = 0; const wait = () => { if (session !== s) return; ++n > 8 ? stage.recenter() : s.requestAnimationFrame(wait); }; s.requestAnimationFrame(wait);
    refit();
  } catch (e) { session = null; stage.setXR(false); say('The headset view would not start: ' + e.message, 9000); }
};
document.addEventListener('visibilitychange', () => { if (document.hidden && !session) pause(); });

window.__sq = { st, get song() { return song; }, open, act, stage, frame, songs: () => songs, addFiles };
ui(); await Promise.all([loadLibrary(), document.fonts?.ready]); await open(st.id); renderer.setAnimationLoop(frame);
