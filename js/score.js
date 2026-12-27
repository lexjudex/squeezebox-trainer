// Everything becomes MusicXML, and everything played is read back from MusicXML:
// that way the sheet music and the falling notes can never disagree.
import { STEP_PC, ACC, spell, toButtons, oompah, buttonNotes, KEY_LOW, KEY_HIGH, mod } from './theory.js';
import { LYRICS } from './lyrics.js';

const Q = 12; // ticks per quarter note when writing
const TYPES = { 48: ['whole'], 36: ['half', 1], 24: ['half'], 18: ['quarter', 1], 12: ['quarter'], 9: ['eighth', 1], 6: ['eighth'], 3: ['16th'], 8: ['quarter', 0, 1], 4: ['eighth', 0, 1] };
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/* ---------- writing ---------- */

function pieces(a, b, isTrip, o = 0, B = Q) { // split a span (ticks) into printable note lengths; beats of B ticks are counted from o
  const out = [];
  while (a < b) {
    const beatEnd = (Math.floor(a / Q) + 1) * Q; let end = b;
    if (isTrip(Math.floor(a / Q))) end = Math.min(b, beatEnd);
    else for (let q = Math.floor(a / Q) + 1; q * Q < b; q++) if (isTrip(q)) { end = q * Q; break; }
    const next = o + (Math.floor((a - o) / B) + 1) * B;
    if (B !== Q ? end > next && end - a !== 2 * B : (a - o) % B && end > next && end - a !== 12) end = next;
    const trip = isTrip(Math.floor(a / Q)) && !(a % Q === 0 && end - a >= Q);
    const d = (trip ? [8, 4] : [48, 36, 24, 18, 12, 9, 6, 3]).find(x => x <= end - a) ?? end - a;
    out.push({ a, d, trip }); a += d;
  }
  return out;
}
/** score: {title, composer, key, bpm, bars:[{len,beats,type}], parts:[{name, staves:[{clef, trips:Set, ev:[{t,d,notes,word}]}]}]} */
export function writeXML(s) {
  let x = `<?xml version="1.0" encoding="UTF-8"?><score-partwise version="3.1"><work><work-title>${esc(s.title)}</work-title></work><identification><creator type="composer">${esc(s.composer)}</creator></identification><part-list>`;
  s.parts.forEach((p, i) => { x += `<score-part id="P${i + 1}"><part-name>${esc(p.name)}</part-name></score-part>`; });
  x += '</part-list>';
  s.parts.forEach((p, pi) => {
    x += `<part id="P${pi + 1}">`;
    let t0 = 0, prev = null;
    s.bars.forEach((bar, bi) => {
      x += `<measure number="${s.bars[0].pickup ? bi : bi + 1}"${bar.pickup ? ' implicit="yes"' : ''}>`;
      if (bi === 0 || bar.beats !== prev.beats || bar.type !== prev.type) {
        x += '<attributes>' + (bi ? '' : `<divisions>${Q}</divisions><key><fifths>${s.key}</fifths></key>`) + `<time><beats>${bar.beats}</beats><beat-type>${bar.type}</beat-type></time>`;
        if (!bi) x += `<staves>${p.staves.length}</staves>` + p.staves.map((v, i) => `<clef number="${i + 1}"><sign>${v.clef === 'bass' ? 'F' : 'G'}</sign><line>${v.clef === 'bass' ? 4 : 2}</line></clef>`).join('');
        x += '</attributes>';
      }
      if (!pi) for (const m of s.tempos || (bi ? [] : [{ t: 0, bpm: s.bpm }])) if (m.t >= t0 && m.t < t0 + bar.len) x += `<sound tempo="${m.bpm}"/>`;
      prev = bar;
      p.staves.forEach((v, si) => {
        if (si) x += `<backup><duration>${bar.len}</duration></backup>`;
        const t1 = t0 + bar.len, isTrip = q => !!v.trips?.has(q), tail = `<voice>${si * 4 + 1}</voice>`;
        const evs = v.ev.filter(e => e.t < t1 && e.t + e.d > t0);
        const emit = (a, b, e) => {
          if (!e && a === t0 && b === t1) { x += `<note><rest measure="yes"/><duration>${bar.len}</duration>${tail}<staff>${si + 1}</staff></note>`; return; }
          for (const pc of pieces(a, b, isTrip, v.trips?.size ? 0 : t0, !v.trips?.size && bar.type === 8 && bar.beats % 3 === 0 ? 18 : Q)) {
            const [type, dot, tr] = TYPES[pc.d] || ['eighth'];
            const st = pc.trip && pc.a % Q === 0, en = pc.trip && (pc.a + pc.d) % Q === 0;
            if (e?.word && pc.a === e.t) x += `<direction placement="above"><direction-type><words>${e.word}</words></direction-type><staff>${si + 1}</staff></direction>`;
            (e ? e.notes : [null]).forEach((n, ni) => {
              const start = e && pc.a + pc.d < e.t + e.d, stop = e && pc.a > e.t;
              x += '<note>' + (ni ? '<chord/>' : '');
              if (n === null) x += '<rest/>';
              else { const k = spell(n, s.spell ?? s.key); x += `<pitch><step>${k.step}</step>${k.alter ? `<alter>${k.alter}</alter>` : ''}<octave>${k.octave}</octave></pitch>`; }
              x += `<duration>${pc.d}</duration>` + (stop ? '<tie type="stop"/>' : '') + (start ? '<tie type="start"/>' : '') + tail + `<type>${type}</type>` + (dot ? '<dot/>' : '');
              if (tr) x += '<time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification>';
              x += `<staff>${si + 1}</staff>`;
              const nt = (stop ? '<tied type="stop"/>' : '') + (start ? '<tied type="start"/>' : '') + (!ni && st ? '<tuplet type="start" number="1"/>' : '') + (!ni && en ? '<tuplet type="stop" number="1"/>' : '');
              x += (nt ? `<notations>${nt}</notations>` : '');
              if (e?.lyric && !ni && !stop) x += `<lyric number="1"><syllabic>${e.lyric[1]}</syllabic><text>${esc(e.lyric[0])}</text></lyric>`;
              x += '</note>';
            });
          }
        };
        let at = t0;
        for (const e of evs) {
          const a = Math.max(e.t, t0), b = Math.min(e.t + e.d, t1);
          if (a > at) emit(at, a, null);
          emit(a, b, e); at = b;
        }
        if (at < t1) emit(at, t1, null);
      });
      x += '</measure>'; t0 += bar.len;
    });
    x += '</part>';
  });
  return x + '</score-partwise>';
}

/* ---------- starter songs (short text notation) ---------- */

const parseChord = c => { const m = /^([A-G])([#b]?)(m|7|d)?$/.exec(c); return { pc: mod(STEP_PC[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0), 12), type: { m: 'min', 7: 7, d: 'dim' }[m[3]] || 'maj' }; };
function addLyrics(ev, text, title) {
  const w = text.trim().split(/\s+/), stop = w.indexOf('*'), words = stop < 0 ? w : w.slice(0, stop);
  if (stop < 0 ? words.length !== ev.length : words.length > ev.length) throw Error(`${title}: ${words.length} syllables for ${ev.length} notes`);
  let open = false;
  words.forEach((s, i) => { if (s === '_') return; const more = s.endsWith('-'); ev[i].lyric = [more ? s.slice(0, -1) : s, more ? (open ? 'middle' : 'begin') : open ? 'end' : 'single']; open = more; });
}
export function starterXML(s) {
  const bars = [], ev = [], chords = []; let t = 0;
  const cb = s.chords.split('|').map(b => b.trim());
  s.notes.split('|').forEach((b, i) => {
    const t0 = t;
    for (const tok of b.trim().split(/\s+/)) {
      const m = /^(R|[A-G])([#b]?)(\d?)(?::([\d.]+))?(~?)$/.exec(tok); if (!m) throw Error(`${s.title}: bad note ${tok}`);
      const d = Math.round((m[4] ? +m[4] : 1) * Q);
      if (m[1] !== 'R') {
        const midi = STEP_PC[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0) + 12 * ((+m[3] || 4) + 1), last = ev.at(-1);
        if (last?.tie && last.notes[0] === midi) { last.d += d; last.tie = !!m[5]; } else ev.push({ t, d, notes: [midi], tie: !!m[5] });
      }
      t += d;
    }
    const full = s.time[0] * Q * 4 / s.time[1], len = t - t0, pickup = i === 0 && len < full;
    if (!pickup && len !== full && i < s.notes.split('|').length - 1) throw Error(`${s.title}: bar ${i} has ${len / Q} beats`);
    bars.push({ t: t0, len, beats: s.time[0], type: s.time[1], pickup });
    let ct = t0;
    if (cb[i] === undefined) throw Error(`${s.title}: no chord for bar ${i}`);
    if (cb[i] !== '-') for (const c of cb[i].split(/\s+/)) { const [n, d] = c.split(':'); chords.push({ t: ct / Q, ...parseChord(n) }); ct += (d ? +d * Q : len); }
  });
  if (cb.length !== bars.length) throw Error(`${s.title}: ${cb.length} chord bars for ${bars.length}`);
  if (LYRICS[s.id]) addLyrics(ev, LYRICS[s.id], s.title);
  const presses = oompah(bars.map(b => ({ t: b.t / Q, len: b.len / Q, beat: b.type === 8 ? 1.5 : 1, beats: b.type === 8 ? b.beats / 3 : b.beats, pickup: b.pickup })), chords, s.key);
  let prev = '';
  const left = presses.map(p => {
    let notes = buttonNotes(p.col, p.row).sort((a, b) => a - b), word;
    if (p.row < 2) notes = [notes[0] < 40 ? notes[1] - (notes[1] > 52 ? 12 : 0) : notes[0]];
    else { word = ['M', 'm', '7', 'd'][p.row - 2]; const k = p.col + word; if (k === prev) word = undefined; else prev = k; }
    return { t: Math.round(p.t * Q), d: Math.round(p.d * Q), notes, word };
  });
  return writeXML({ title: s.title, composer: s.by, key: s.key, spell: s.spell, bpm: s.bpm, bars, parts: [{ name: 'Accordion', staves: [{ clef: 'treble', ev }, { clef: 'bass', ev: left }] }] });
}

/* ---------- MIDI ---------- */

export function midiToXML(buffer, title) {
  const midi = new globalThis.Midi(buffer), ppq = midi.header.ppq, k = Q / ppq;
  const tracks = midi.tracks.filter(t => t.notes.length && t.channel !== 9);
  if (!tracks.length) throw Error('That MIDI file has no notes in it.');
  const NAMES = { C: 0, G: 1, D: 2, A: 3, E: 4, B: 5, 'F#': 6, 'C#': 7, F: -1, Bb: -2, Eb: -3, Ab: -4, Db: -5, Gb: -6, Cb: -7 };
  let key = 0; const ks = midi.header.keySignatures[0];
  if (ks) { key = NAMES[ks.key] ?? 0; } else {
    let best = -1; const h = Array(12).fill(0);
    tracks.forEach(t => t.notes.forEach(n => { h[n.midi % 12] += n.durationTicks; }));
    for (let f = -5; f <= 6; f++) { const s = [0, 2, 4, 5, 7, 9, 11].reduce((a, i) => a + h[mod(f * 7 + i, 12)], 0) - Math.abs(f) * 0.001; if (s > best) { best = s; key = f; } }
  }
  const snap = notes => {
    const byBeat = new Map(); notes.forEach(n => { const q = Math.floor((n.ticks * k + 0.75) / Q); byBeat.set(q, [...(byBeat.get(q) || []), n]); });
    const trips = new Set(), groups = new Map();
    for (const [q, ns] of byBeat) {
      const err = g => ns.reduce((a, n) => { const r = n.ticks * k - q * Q; return a + Math.abs(r - Math.round(r / g) * g); }, 0);
      const trip = err(4) + 0.4 * ns.length < err(3), g = trip ? 4 : 3; if (trip) trips.add(q);
      for (const n of ns) {
        const t = q * Q + Math.round((n.ticks * k - q * Q) / g) * g, d = Math.max(g, Math.round(n.durationTicks * k / g) * g);
        const e = groups.get(t) || { t, d: 0, notes: [] }; e.d = Math.max(e.d, d); if (!e.notes.includes(n.midi)) e.notes.push(n.midi); groups.set(t, e);
      }
    }
    const ev = [...groups.values()].sort((a, b) => a.t - b.t);
    ev.forEach((e, i) => {
      const next = ev[i + 1]?.t ?? Infinity; let end = e.t + e.d; const q = Math.floor(end / Q);
      if (end % Q) end = trips.has(q) ? q * Q + Math.ceil((end % Q) / 4) * 4 : q * Q + Math.ceil((end % Q) / 3) * 3;
      if (next - end > 0 && next - end <= 6) end = next;
      e.d = Math.max(1, Math.min(end, next) - e.t); e.notes.sort((a, b) => a - b);
    });
    return { ev, trips };
  };
  const avg = ns => ns.reduce((a, n) => a + n.midi, 0) / ns.length;
  const parts = [];
  if (tracks.length === 1) {
    const ns = tracks[0].notes, hi = ns.filter(n => n.midi >= 60), lo = ns.filter(n => n.midi < 60);
    const split = hi.length && lo.length > ns.length * 0.1;
    parts.push({ name: tracks[0].name || 'Track 1', staves: split ? [{ clef: 'treble', ...snap(hi) }, { clef: 'bass', ...snap(lo) }] : [{ clef: 'treble', ...snap(ns) }] });
  } else tracks.forEach((t, i) => parts.push({ name: t.name || t.instrument.name || `Track ${i + 1}`, staves: [{ clef: avg(t.notes) < 57 ? 'bass' : 'treble', ...snap(t.notes) }] }));
  const end = Math.max(...parts.flatMap(p => p.staves.flatMap(s => s.ev.map(e => e.t + e.d))));
  const sigs = midi.header.timeSignatures.map(s => ({ t: Math.round(s.ticks * k), beats: s.timeSignature[0], type: s.timeSignature[1] }));
  const bars = []; let t = 0, sig = { beats: 4, type: 4 };
  while (t < end) { for (const s of sigs) if (s.t <= t) sig = s; const len = sig.beats * Q * 4 / sig.type; bars.push({ len, beats: sig.beats, type: sig.type }); t += len; }
  const tempos = midi.header.tempos.map(m => ({ t: Math.round(m.ticks * k), bpm: Math.round(m.bpm) }));
  if (!tempos.length || tempos[0].t > 0) tempos.unshift({ t: 0, bpm: 120 });
  return writeXML({ title: midi.header.name || title, composer: '', key, bars, tempos, parts });
}

/* ---------- reading MusicXML ---------- */

const KIND = k => /diminished|half/.test(k) ? 'dim' : /^(dominant|augmented-seventh)/.test(k) ? 7 : /^minor/.test(k) ? 'min' : k === 'none' ? null : 'maj';
const WORD = { M: 'maj', maj: 'maj', m: 'min', min: 'min', 7: 7, d: 'dim', dim: 'dim' };
const num = (el, q, dflt = 0) => { const n = el.querySelector(q); return n ? +n.textContent : dflt; };

/** opts: {rh: 'part:staff', lh: 'part:staff' | 'chords' | 'none'} */
export function readXML(xml, opts = {}) {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.querySelector('parsererror')) throw Error('That file is not valid MusicXML.');
  const partEls = [...doc.querySelectorAll('score-partwise > part')];
  if (!partEls.length) throw Error(doc.querySelector('score-timewise') ? 'Timewise MusicXML is not supported. Export it as partwise.' : 'No music found in that file.');
  const names = [...doc.querySelectorAll('score-part')].map(e => e.querySelector('part-name')?.textContent.trim() || 'Part');
  const title = doc.querySelector('work-title')?.textContent.trim() || doc.querySelector('movement-title')?.textContent.trim() || '';
  const composer = doc.querySelector('creator[type=composer]')?.textContent.trim() || '';
  const src = [], notes = [], harm = [], tempi = []; let key = null;

  partEls.forEach((pe, pi) => {
    let div = 1, beats = 4, type = 4, transpose = 0, ending = null;
    [...pe.children].filter(e => e.tagName === 'measure').forEach((me, mi) => {
      const m = src[mi] || (src[mi] = { len: 0 }); let pos = 0, max = 0, chordAt = 0; const words = [];
      for (const e of me.children) switch (e.tagName) {
        case 'attributes':
          if (e.querySelector('divisions')) div = num(e, 'divisions');
          if (e.querySelector('time beats')) { beats = e.querySelector('time beats').textContent.split('+').reduce((a, b) => a + +b, 0); type = num(e, 'time beat-type'); }
          if (key === null && e.querySelector('key fifths')) key = num(e, 'key fifths');
          if (e.querySelector('transpose')) transpose = num(e, 'transpose chromatic') + 12 * num(e, 'transpose octave-change');
          break;
        case 'backup': pos -= num(e, 'duration') / div; break;
        case 'forward': pos += num(e, 'duration') / div; max = Math.max(max, pos); break;
        case 'sound': if (e.getAttribute('tempo')) tempi.push({ m: mi, off: pos, bpm: +e.getAttribute('tempo') }); break;
        case 'direction': {
          const s = e.querySelector('sound[tempo]'), pm = e.querySelector('metronome per-minute');
          if (s) tempi.push({ m: mi, off: pos, bpm: +s.getAttribute('tempo') });
          else if (pm && parseFloat(pm.textContent)) {
            const u = { half: 2, quarter: 1, eighth: 0.5, whole: 4 }[e.querySelector('beat-unit')?.textContent] || 1;
            tempi.push({ m: mi, off: pos, bpm: parseFloat(pm.textContent) * u * (e.querySelector('beat-unit-dot') ? 1.5 : 1) });
          }
          // Accordion labels: "m" or "Am" over a note is a chord button, "A" under one is a bass button, underlined for counterbass
          for (const we of e.querySelectorAll('words')) {
            const w = we.textContent.trim().replace('♯', '#').replace('♭', 'b'), c = /^([A-G][#b]?)?(M|maj|m|min|7|d|dim)$/.exec(w), at = { off: pos, staff: num(e, 'staff', 1) };
            const pcOf = s => mod(STEP_PC[s[0]] + (s[1] === '#' ? 1 : s[1] === 'b' ? -1 : 0), 12);
            if (c) words.push({ ...at, w: WORD[c[2]], pc: c[1] ? pcOf(c[1]) : null });
            else if (/^[A-G][#b]?$/.test(w)) words.push({ ...at, btn: +we.getAttribute('underline') ? 'counter' : 'bass', pc: pcOf(w) });
          }
          break;
        }
        case 'harmony': {
          const st = e.querySelector('root-step'); if (!st) break;
          harm.push({ m: mi, off: pos + num(e, 'offset') / div, part: pi, pc: mod(STEP_PC[st.textContent.trim()] + num(e, 'root-alter') + transpose, 12), type: KIND(e.querySelector('kind')?.textContent.trim() || 'major') });
          break;
        }
        case 'barline': {
          const r = e.querySelector('repeat'), en = e.querySelector('ending');
          if (!pi && r) { if (r.getAttribute('direction') === 'forward') m.fwd = true; else m.back = +(r.getAttribute('times') || 2); }
          if (!pi && en) { if (en.getAttribute('type') === 'start') ending = en.getAttribute('number').split(/[ ,]+/).map(Number); m.ending = ending; if (en.getAttribute('type') !== 'start') { m.endStop = true; m.clear = true; } }
          break;
        }
        case 'note': {
          if (e.querySelector('grace')) break;
          const d = num(e, 'duration') / div, isChord = !!e.querySelector('chord');
          const at = isChord ? chordAt : pos; if (!isChord) { chordAt = pos; pos += d; max = Math.max(max, pos); }
          const p = e.querySelector('pitch'); if (!p || e.querySelector('cue')) break;
          const ties = [...e.querySelectorAll('tie')].map(x => x.getAttribute('type'));
          notes.push({ m: mi, off: at, d, staff: num(e, 'staff', 1), part: pi, midi: Math.round(STEP_PC[p.querySelector('step').textContent.trim()] + num(p, 'alter') + 12 * (num(p, 'octave') + 1)) + transpose, name: transpose % 12 ? '' : p.querySelector('step').textContent.trim() + (ACC[num(p, 'alter')] ?? ''), tied: ties.includes('stop'), finger: e.querySelector('fingering')?.textContent.trim() || '' });
        }
      }
      words.forEach(w => {
        const at = notes.filter(n => n.m === mi && n.part === pi && n.staff === w.staff && Math.abs(n.off - w.off) < 0.01 && (w.pc == null || mod(n.midi - transpose, 12) === w.pc)).sort((a, b) => a.midi - b.midi);
        if (at.length) { if (w.w) at.at(-1).word = w.w; else at[0].btn = w.btn; }
      });
      const full = beats * 4 / type;
      if (!pi) {
        Object.assign(m, { beats, type, len: max > 0 ? Math.min(max, full) || full : full });
        if (ending && !m.ending) m.ending = ending; if (m.clear) ending = null;
        m.pickup = mi === 0 && m.len < full - 0.01;
      } else if (!m.pickup) m.len = Math.max(m.len, Math.min(max, full));
    });
  });
  key = key ?? 0;

  // Which staff is which hand
  const tr = new Map();
  for (const n of notes) { const id = `${n.part}:${n.staff}`; const x = tr.get(id) || { id, part: n.part, staff: n.staff, n: 0, sum: 0 }; x.n++; x.sum += n.midi; tr.set(id, x); }
  const tracks = [...tr.values()].sort((a, b) => a.part - b.part || a.staff - b.staff);
  if (!tracks.length) throw Error('No notes found in that file.');
  const multi = p => tracks.filter(t => t.part === p).length > 1;
  tracks.forEach(t => { t.avg = t.sum / t.n; t.name = (names[t.part] || 'Part') + (multi(t.part) ? (t.staff === 1 ? ', top staff' : ', bottom staff') : ''); });
  const has = id => tracks.some(t => t.id === id);
  const rh = has(opts.rh) ? opts.rh : tracks[0].id;
  let lh = opts.lh;
  if (!(has(lh) || lh === 'none' || (lh === 'chords' && harm.length))) {
    const me = tracks.find(t => t.id === rh), mate = tracks.find(t => t.part === me.part && t.staff > me.staff);
    const low = tracks.filter(t => t.id !== rh && t.avg < 60).sort((a, b) => a.avg - b.avg)[0];
    lh = mate?.id || (harm.length ? 'chords' : low?.id || 'none');
  }

  // Unroll repeats into playing order
  const order = []; let i = 0, start = 0, pass = 1, guard = 0;
  while (i < src.length && guard++ < 5000) {
    const m = src[i];
    if (m.fwd && start !== i) { start = i; pass = 1; }
    if (m.ending && !m.ending.includes(pass)) { i++; continue; }
    order.push(i);
    if (m.back && pass < Math.max(m.back, m.ending ? Math.max(...m.ending) + 1 : 0)) { pass++; i = start; continue; }
    if ((m.back && !m.ending) || m.endStop) { start = i + 1; pass = 1; }
    i++;
  }
  const byM = (list, f) => { const o = src.map(() => []); list.filter(f).forEach(n => o[n.m].push(n)); return o; };
  const bars = []; let t = 0;
  order.forEach(mi => { const m = src[mi], comp = m.type === 8 && m.beats % 3 === 0; bars.push({ t, len: m.len, src: mi, beat: comp ? 1.5 : 4 / m.type, beats: comp ? m.beats / 3 : m.beats, pickup: m.pickup }); t += m.len; });
  const end = t;
  const line = id => {
    const by = byM(notes, n => `${n.part}:${n.staff}` === id), out = [];
    bars.forEach(b => by[b.src].slice().sort((a, c) => a.off - c.off).forEach(n => {
      const at = b.t + n.off;
      if (n.tied) { const p = out.findLast(o => o.midi === n.midi && Math.abs(o.t + o.d - at) < 0.02); if (p) { p.d += n.d; return; } }
      const dup = out.findLast(o => o.midi === n.midi && Math.abs(o.t - at) < 0.01); if (dup) { dup.d = Math.max(dup.d, n.d); return; }
      out.push({ t: at, d: n.d, midi: n.midi, name: n.name, finger: n.finger, word: n.word, btn: n.btn });
    }));
    return out;
  };

  const right = line(rh), warnings = [];
  const fits = s => right.every(n => n.midi + s >= KEY_LOW && n.midi + s <= KEY_HIGH);
  if (!fits(0)) {
    const s = [12, -12, 24, -24].find(fits);
    if (s) { right.forEach(n => { n.midi += s; }); warnings.push(`Right hand moved ${s > 0 ? 'up' : 'down'} ${Math.abs(s) / 12 > 1 ? 'two octaves' : 'an octave'} to fit your keyboard.`); }
    else { let c = 0; right.forEach(n => { const o = n.midi; while (n.midi < KEY_LOW) n.midi += 12; while (n.midi > KEY_HIGH) n.midi -= 12; if (o !== n.midi) c++; }); warnings.push(`${c} notes were outside your keyboard and moved by octaves.`); }
  }
  let left = [];
  if (lh === 'chords') {
    const by = byM(harm, () => true), ch = []; bars.forEach(b => by[b.src].forEach(h => ch.push({ t: b.t + h.off, pc: h.pc, type: h.type })));
    left = oompah(bars, ch, key);
  } else if (lh !== 'none') {
    const g = []; for (const n of line(lh)) { const p = g.at(-1); if (p && Math.abs(p.t - n.t) < 0.02) { p.notes.push(n.midi); p.d = Math.max(p.d, n.d); p.word ||= n.word; p.btn ||= n.btn; } else g.push({ t: n.t, d: n.d, notes: [n.midi], word: n.word, btn: n.btn }); }
    left = toButtons(g, key);
    const c = left.filter(b => b.approx).length; if (c) warnings.push(`${c} left-hand ${c > 1 ? 'chords have' : 'chord has'} no exact button, so the closest one is shown.`);
  }
  const bt = byM(tempi, () => true), tempo = []; bars.forEach(b => bt[b.src].forEach(x => tempo.push({ t: b.t + x.off, bpm: Math.max(20, Math.min(320, x.bpm)) })));
  if (!tempo.length || tempo[0].t > 0) tempo.unshift({ t: 0, bpm: tempo[0]?.bpm || 100 });
  return { title, composer, key, bars, end, right, left, tempo, tracks, rh, lh, hasChords: harm.length > 0, warnings, xml };
}

export async function fileToXML(name, buffer) {
  const base = name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' '), b = new Uint8Array(buffer);
  if (b[0] === 0x4d && b[1] === 0x54) return midiToXML(buffer, base);
  if (b[0] === 0x50 && b[1] === 0x4b) {
    const zip = await globalThis.JSZip.loadAsync(buffer), c = await zip.file('META-INF/container.xml')?.async('string');
    const path = c && /full-path="([^"]+)"/.exec(c)?.[1], f = (path && zip.file(path)) || zip.file(/^(?!META-INF).*\.(musicxml|xml)$/i)[0];
    if (!f) throw Error('No score found inside that .mxl file.');
    return f.async('string');
  }
  if (b[0] === 0x25 && b[1] === 0x50) throw Error('PDFs need converting to MusicXML first.');
  const enc = b[0] === 0xff && b[1] === 0xfe ? 'utf-16le' : b[0] === 0xfe && b[1] === 0xff ? 'utf-16be' : 'utf-8';
  const s = new TextDecoder(enc).decode(buffer);
  if (!/<score-(partwise|timewise)/.test(s)) throw Error('That is not a MusicXML or MIDI file.');
  return s;
}
