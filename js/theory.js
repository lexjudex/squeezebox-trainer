// Note names, the 120-bass Stradella board, and turning written left-hand notes into buttons.
const STEP_FIFTHS = { F: -1, C: 0, G: 1, D: 2, A: 3, E: 4, B: 5 };
const FIFTH_STEPS = ['F', 'C', 'G', 'D', 'A', 'E', 'B'];
export const STEP_PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
export const mod = (n, m) => ((n % m) + m) % m;

export const KEY_LOW = 53, KEY_HIGH = 93; // F3 to A6, the 41 treble keys of a 120-bass
export const isBlack = m => [1, 3, 6, 8, 10].includes(mod(m, 12));

// Position on the circle of fifths: C = 0, G = 1, F = -1
export function fifthsOf(pc, center = 0) {
  let f = mod(pc * 7, 12);
  while (f > center + 8) f -= 12;
  while (f < center - 3) f += 12;
  return f;
}
export function spell(midi, key = 0) {
  const f = fifthsOf(mod(midi, 12), key);
  const step = FIFTH_STEPS[mod(f + 1, 7)], alter = Math.floor((f + 1) / 7);
  return { step, alter, octave: Math.round((midi - STEP_PC[step] - alter) / 12) - 1 };
}
export const ACC = { '-2': '𝄫', '-1': '♭', 0: '', 1: '♯', 2: '𝄪' };
export function fifthsName(f) { return FIFTH_STEPS[mod(f + 1, 7)] + ACC[Math.floor((f + 1) / 7)].replace('𝄫', '♭♭'); }
export function noteName(midi, key = 0) { const s = spell(midi, key); return s.step + ACC[s.alter]; }

// Board: 20 columns, B♭♭ (floor) to A♯ (chin), C is column 9.
// Rows: 0 counterbass (next to the bellows), 1 bass, 2 major, 3 minor, 4 seventh, 5 diminished.
export const COLS = 20, C_COL = 9;
export const ROW = { counter: 0, bass: 1, maj: 2, min: 3, 7: 4, dim: 5 };
export const ROW_NAME = ['counterbass', 'bass', 'major', 'minor', '7th', 'dim'];
const SUFFIX = ['', '', 'M', 'm', '7', 'd'];
export const buttonName = (col, row) => fifthsName(col - C_COL + (row === 0 ? 4 : 0)) + SUFFIX[row];
export function buttonNotes(col, row) {
  const pc = mod((col - C_COL + (row === 0 ? 4 : 0)) * 7, 12);
  if (row < 2) return [36 + pc, 48 + pc];
  const r = 48 + pc;
  return [[r, r + 4, r + 7], [r, r + 3, r + 7], [r, r + 4, r + 10], [r, r + 3, r + 9]][row - 2]
    .map(n => (n > 64 ? n - 12 : n));
}
function columnFor(pc, near) {
  const f = mod(pc * 7, 12), opts = [f - 12, f].map(x => x + C_COL).filter(c => c >= 0 && c < COLS);
  const far = c => Math.abs(c - near) + Math.abs(c - C_COL) * 0.01; // on a tie, stay near the middle
  return opts.reduce((a, b) => (far(b) < far(a) ? b : a));
}
const SHAPES = [['maj', [0, 4, 7]], ['min', [0, 3, 7]], [7, [0, 4, 10]], [7, [0, 4, 7, 10]], ['dim', [0, 3, 6]], ['dim', [0, 3, 9]], ['dim', [0, 3, 6, 9]]];
function matchChord(notes, near) {
  const pcs = [...new Set(notes.map(n => mod(n, 12)))], low = mod(Math.min(...notes), 12);
  let best = null;
  for (let root = 0; root < 12; root++) for (const [type, shape] of SHAPES) {
    const set = shape.map(i => mod(root + i, 12));
    const hit = pcs.filter(p => set.includes(p)).length, extra = pcs.length - hit;
    const col = columnFor(root, near);
    const s = hit - extra * 0.9 - (set.length - hit) * 0.35 + (root === low ? 0.3 : 0) - Math.abs(col - near) * 0.01 - (type === 'maj' ? 0 : 0.02);
    if (!best || s > best.s) best = { s, type, col, extra, root };
  }
  return best;
}

/** groups: [{t, d, notes:[midi], word}] in time order -> button presses [{t, d, col, row, approx}] */
export function toButtons(groups, key = 0) {
  let near = C_COL + Math.max(-6, Math.min(6, key));
  const out = [], marked = new Map();
  let held = null; // a repeated bass note stays on the same button while the chords are in reach
  const single = (t, d, midi, btn) => {
    const pc = mod(midi, 12), f = columnFor(pc, near), c = columnFor(mod(pc - 4, 12), near);
    if (btn) out.push(btn === 'counter' ? { t, d, col: c, row: 0 } : { t, d, col: f, row: 1 });
    else if (held?.pc === pc && Math.abs(held.col - near) <= 3) out.push({ t, d, col: held.col, row: held.row });
    else if (Math.abs(c - near) + 0.6 < Math.abs(f - near)) out.push({ t, d, col: c, row: 0 });
    else out.push({ t, d, col: f, row: 1 });
    held = { pc, col: out.at(-1).col, row: out.at(-1).row };
  };
  const chord = (t, d, notes) => {
    const m = matchChord(notes, near); near = m.col;
    out.push({ t, d, col: m.col, row: ROW[m.type], approx: m.extra > 0 });
  };
  groups.forEach((g, i) => {
    const notes = [...g.notes].sort((a, b) => a - b), next = groups[i + 1];
    // A bass note belongs with the chord it leads into, so start from that chord's column
    if (next && next.t - g.t <= 2 && new Set(next.notes.map(n => mod(n, 12))).size > 1) near = matchChord(next.notes, near).col;
    // Shorthand chords count too: one written note standing for a chord button
    if (next && next.t - g.t <= 2 && next.notes.length === 1 && (next.word || marked.has(next.notes[0]))) near = columnFor(mod(next.notes[0], 12), near);
    const pcs = new Set(notes.map(n => mod(n, 12)));
    if (g.word && notes.length === 2 && notes[1] - notes[0] > 9) { // bass and shorthand chord pressed together
      near = columnFor(mod(notes[1], 12), near); out.push({ t: g.t, d: g.d, col: near, row: ROW[g.word] }); single(g.t, g.d, notes[0], g.btn);
    } else if (pcs.size === 1) {
      // Accordion shorthand: a single written note marked M, m, 7 or d means the chord button.
      if (g.word) marked.set(notes[0], g.word);
      const w = marked.get(notes[0]);
      if (w) { near = columnFor(mod(notes[0], 12), near); out.push({ t: g.t, d: g.d, col: near, row: ROW[w] }); }
      else single(g.t, g.d, notes[0], g.btn);
    } else if (notes.length >= 4 && notes[1] - notes[0] >= 5 && new Set(notes.slice(1).map(n => mod(n, 12))).size >= 3) {
      chord(g.t, g.d, notes.slice(1)); single(g.t, g.d, notes[0]);
    } else chord(g.t, g.d, notes);
  });
  return out;
}

/** Bass-chord accompaniment from chord symbols. bars: [{t, len, beat, beats}], chords: [{t, pc, type}] */
export function oompah(bars, chords, key = 0) {
  const out = []; let near = C_COL + key;
  for (const b of bars) {
    if (b.pickup) continue;
    const waltz = b.beats === 3, step = b.beat;
    let last = null, k = 0;
    for (let i = 0; i < Math.round(b.len / step); i++) {
      const t = b.t + i * step;
      let c = null; for (const x of chords) if (x.t <= t + 1e-6) c = x;
      if (!c || !c.type) { last = null; continue; }
      if (c !== last) { k = 0; near = columnFor(c.pc, near); last = c; }
      const row = ROW[c.type], bass = waltz ? k === 0 : k % 2 === 0;
      if (step === 1.5) {
        out.push({ t, d: 1, col: near, row: 1 }, { t: t + 1, d: 0.5, col: near, row });
      } else if (bass) out.push({ t, d: step, col: k % 4 === 2 && near + 1 < COLS && c.type !== 'dim' ? near + 1 : near, row: 1 });
      else out.push({ t, d: step, col: near, row });
      k++;
    }
  }
  return out;
}
