// The 3D scene: sheet music above, note lanes below, and floating controls in the headset.
import * as THREE from 'three';
import { KEY_LOW, KEY_HIGH, isBlack, noteName, buttonName, ROW, COLS } from './theory.js';
import { drawLines, groupLines, lineBox, lineOf, xAt } from './sheet.js';

export const COLOR = { white: '#38c6f4', black: '#1b74d8', bass: '#ffcf33', chord: '#ff6f91' };
const INK = '#14080b', LOOK = 6; // beats visible ahead
let renderer, scene, camera, root, sheetG, boardsG, left, right, W = 1.5, S = null, song = null, cursor, slots = [], groups = [], groupOf = [], full = null, uiG, onAct = () => {};
const rays = []; let hovered = null;

/* ---- helpers ---- */
function tex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; return t;
}
const FONT = 'Rubik, "Segoe UI", Roboto, system-ui, sans-serif';
const plane = new THREE.PlaneGeometry(1, 1);
function pill(color, opacity = 1) { // rounded rectangle that keeps its corners at any size
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { c: { value: new THREE.Color(color) }, s: { value: new THREE.Vector2(1, 1) }, r: { value: 0.01 }, o: { value: opacity }, ring: { value: 0 } },
    vertexShader: 'varying vec2 u;void main(){u=uv-.5;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: `uniform vec3 c;uniform vec2 s;uniform float r,o,ring;varying vec2 u;
      void main(){float q=min(r,min(s.x,s.y)*.5);vec2 d=abs(u*s)-s*.5+q;float f=length(max(d,0.))+min(max(d.x,d.y),0.)-q;float w=fwidth(f);
      float a=1.-smoothstep(-w,w*.2,f);float e=smoothstep(-.0035-w,-.0035,f);
      vec3 k=mix(c,min(c+.32,vec3(1.)),e);a*=mix(1.,e,ring);if(a<.01)discard;gl_FragColor=vec4(k,a*o);
      #include <colorspace_fragment>
      }`,
  });
  const p = new THREE.Mesh(plane, m); p.set = (x, y, w, h, z = 0) => { p.position.set(x, y, z); p.scale.set(w, h, 1); m.uniforms.s.value.set(w, h); p.visible = w > 0 && h > 0.0005; return p; };
  return p;
}
class Pool {
  constructor(parent, make) { this.p = parent; this.make = make; this.items = []; this.n = 0; }
  begin() { this.n = 0; }
  next() { let m = this.items[this.n]; if (!m) { m = this.make(); this.items.push(m); this.p.add(m); } this.n++; m.visible = true; return m; }
  end() { for (let i = this.n; i < this.items.length; i++) this.items[i].visible = false; }
}
const labels = new Map();
function labelTex(text, under, ink = INK) {
  const k = text + (under ? '_' : '') + ink; if (labels.has(k)) return labels.get(k);
  const c = document.createElement('canvas').getContext('2d'); c.font = `700 72px ${FONT}`; const w = Math.ceil(c.measureText(text).width) + 20;
  const t = tex(w, 96, x => { x.font = `700 72px ${FONT}`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillStyle = ink; x.fillText(text, w / 2, 50); if (under) x.fillRect(12, 84, w - 24, 7); });
  t.userData.a = w / 96; labels.set(k, t); return t;
}

/* ---- note boards ---- */
class Board {
  constructor(hand, w, len, worn) {
    this.hand = hand; this.w = w; this.len = len; this.worn = worn; this.g = new THREE.Group(); this.depth = hand === 'right' ? 0.13 : 0.2;
    const bg = pill('#14080b', 0.86); bg.material.uniforms.r.value = 0.014; bg.set(0, (len - this.depth) / 2, w + 0.02, len + this.depth + 0.02, -0.004); bg.renderOrder = 1; this.g.add(bg);
    hand === 'right' ? this.keys() : this.buttons();
    const strike = pill('#ffffff', 0.95); strike.set(0, 0, w, 0.005, 0.004); strike.renderOrder = 6; this.g.add(strike);
    const mk = (o, z) => () => { const p = pill('#fff'); p.renderOrder = o; p.position.z = z; return p; };
    this.lines = new Pool(this.g, mk(2, 0)); this.notes = new Pool(this.g, mk(4, 0.002)); this.glow = new Pool(this.g, mk(5, 0.003));
    this.text = new Pool(this.g, () => { const m = new THREE.Mesh(plane, new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false })); m.renderOrder = 7; m.rotation.z = -this.turn; return m; });
    this.turn = worn ? (hand === 'right' ? -Math.PI / 2 : Math.PI / 2) : 0; this.g.rotation.z = this.turn;
  }
  keys() {
    let lo = Math.min(...song.right.map(n => n.midi), 72), hi = Math.max(...song.right.map(n => n.midi), 60);
    const count = () => { let c = 0; for (let m = lo; m <= hi; m++) if (!isBlack(m)) c++; return c; };
    if (isBlack(lo)) lo--; if (isBlack(hi)) hi++;
    while (count() < 15) { if (hi < KEY_HIGH) { hi++; if (isBlack(hi)) hi++; } if (count() < 15 && lo > KEY_LOW) { lo--; if (isBlack(lo)) lo--; } }
    const n = count(), k = this.w / n, D = this.depth; this.k = k; this.pos = new Map(); let i = 0;
    for (let m = lo; m <= hi; m++) { if (isBlack(m)) this.pos.set(m, { x: -this.w / 2 + i * k, w: k * 0.6, b: true }); else { this.pos.set(m, { x: -this.w / 2 + (i + 0.5) * k, w: k, b: false }); i++; } }
    // Worn, looking down the keyboard, the high notes are the far end: draw them at the top
    if (this.worn !== S.flip) for (const p of this.pos.values()) p.x = -p.x;
    const px = 1600 / this.w, flip = this.worn, bh = 0.62; this.bh = bh;
    const t = tex(1600, Math.round(D * px), (c, w, h) => {
      for (const [m, p] of this.pos) if (!p.b) {
        const x = (p.x - p.w / 2 + this.w / 2) * px; c.fillStyle = '#fbf7ef'; c.fillRect(x + 1.5, 0, p.w * px - 3, h);
        if (S.names || m % 12 === 0) { c.save(); c.translate(x + p.w * px / 2, flip ? h * 0.17 : h * 0.83); if (this.worn) c.rotate(-Math.PI / 2); c.fillStyle = m % 12 === 0 ? '#b3122b' : '#5b4a4d'; c.font = `700 ${Math.min(k * px * 0.52, 44)}px ${FONT}`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('C D EF G A B'[m % 12] + (m % 12 === 0 ? Math.floor(m / 12) - 1 : ''), 0, 0); c.restore(); }
      }
      for (const p of this.pos.values()) if (p.b) { c.fillStyle = '#1a0f12'; c.fillRect((p.x - p.w / 2 + this.w / 2) * px, flip ? h * (1 - bh) : 0, p.w * px, h * bh); }
    });
    const m = new THREE.Mesh(plane, new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false })); m.scale.set(this.w, D, 1); m.position.y = -D / 2; m.renderOrder = 2; this.g.add(m);
  }
  spot(n) { // the key or button itself: x, y, width, height
    const D = this.depth;
    if (this.hand === 'right') {
      const p = this.pos.get(n.midi); if (!p) return null;
      if (p.b) return [p.x, this.worn ? -D + D * this.bh / 2 : -D * this.bh / 2, p.w, D * this.bh];
      return [p.x, this.worn ? -D * 0.19 : -D * 0.81, p.w * 0.94, D * 0.36];
    }
    const d = this.r * 2; return [this.bx(n.col, n.row), this.by(n.row), d, d];
  }
  buttons() {
    const cols = song.left.map(n => n.col); let lo = Math.min(...cols, 9), hi = Math.max(...cols, 9);
    while (hi - lo < 6) { if (hi < COLS - 1) hi++; if (hi - lo < 6 && lo > 0) lo--; }
    const n = hi - lo + 1, slant = 0.42, k = this.w / (n + slant * 5); this.k = k;
    const rh = this.depth / 6; this.r = Math.min(k * 0.42, rh * 0.45);
    this.bx = (c, r) => -this.w / 2 + (c - lo + 0.5 + r * slant) * k; this.by = r => -(5 - r + 0.5) * rh; // outer rows sit nearer the chin
    const px = 1400 / this.w, H = Math.round(this.depth * px);
    const t = tex(1400, H, c => {
      for (let col = lo; col <= hi; col++) for (let r = 0; r < 6; r++) {
        const x = (this.bx(col, r) + this.w / 2) * px, y = -this.by(r) * px; c.beginPath(); c.arc(x, y, this.r * px, 0, 7);
        c.fillStyle = r < 2 ? '#f3ead6' : '#d9d0dd'; c.fill(); if (col === 9 && r === 1) { c.lineWidth = 7; c.strokeStyle = '#b3122b'; c.stroke(); }
        if (r > 1 && !S.names) continue;
        c.save(); c.translate(x, y); if (this.worn) c.rotate(Math.PI / 2);
        const s = buttonName(col, r); c.fillStyle = '#3a2226'; c.textAlign = 'center'; c.textBaseline = 'middle';
        c.font = `700 ${Math.min(this.r * px * 1.05, this.r * px * 3 / s.length)}px ${FONT}`; c.fillText(s, 0, 1); c.restore();
      }
    });
    const m = new THREE.Mesh(plane, new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false })); m.scale.set(this.w, this.depth, 1); m.position.y = -this.depth / 2; m.renderOrder = 2; this.g.add(m);
  }
  update(now, from, to) {
    const { len } = this, u = len / LOOK, list = this.hand === 'right' ? song.right : song.left;
    for (const p of [this.lines, this.notes, this.glow, this.text]) p.begin();
    for (const b of song.bars) { const y = (b.t - now) * u; if (y > 0.002 && y < len && b.t >= from - 1e-6 && b.t <= to + 1e-6) { const l = this.lines.next(); l.set(0, y, this.w, 0.003, 0); l.material.uniforms.c.value.set('#ffffff'); l.material.uniforms.o.value = 0.32; } }
    let soon = Infinity;
    for (const n of list) {
      if (n.t > now + LOOK) break; if (n.t + n.d <= now || n.t < from - 1e-6 || n.t >= to - 1e-6) continue;
      const sp = this.spot(n); if (!sp) continue;
      const on = n.t <= now, y0 = Math.max(0, (n.t - now) * u), y1 = Math.min(len, (n.t + n.d - now) * u - 0.006), chord = this.hand === 'left' && n.row > 1;
      const color = this.hand === 'left' ? (chord ? COLOR.chord : COLOR.bass) : isBlack(n.midi) ? COLOR.black : COLOR.white;
      const w = this.hand === 'left' ? Math.min(this.k * 0.95, 0.075) : Math.max(sp[2] * 0.88, this.k * 0.62);
      if (y1 > y0) {
        const p = this.notes.next(); p.set(sp[0], (y0 + y1) / 2, w, y1 - y0, 0.002); p.material.uniforms.c.value.set(color); p.material.uniforms.r.value = 0.009; p.material.uniforms.o.value = on ? 1 : 0.94;
        if ((S.names || n.finger) && !on) {
          const s = S.names ? (this.hand === 'left' ? buttonName(n.col, n.row) : n.name || noteName(n.midi, song.key)) + (n.finger ? ` ${n.finger}` : '') : n.finger;
          const t = labelTex(s, this.hand === 'left' && n.row === 0, color === COLOR.black ? '#ffffff' : INK), h = Math.min(0.036, ((this.worn ? Math.max(0.03, y1 - y0) : w * 0.94) / t.userData.a), Math.max(0.02, y1 - y0));
          if (y0 + h < len) { const m = this.text.next(); if (m.material.map !== t) { m.material.map = t; m.material.needsUpdate = true; } m.scale.set(h * t.userData.a, h, 1); m.position.set(sp[0], y0 + (this.worn ? h * t.userData.a / 2 + 0.004 : h / 2), 0.005); }
        }
      }
      if (on) { const p = this.glow.next(); p.set(sp[0], sp[1], sp[2] * (this.hand === 'left' ? 1.25 : 1), sp[3] * (this.hand === 'left' ? 1.25 : 1), 0.003); p.material.uniforms.c.value.set(color); p.material.uniforms.o.value = 0.92; p.material.uniforms.ring.value = 0; p.material.uniforms.r.value = this.hand === 'left' ? 1 : 0.006; }
      else if (n.t <= soon + 0.01) { // outline where the hand goes next
        soon = n.t; const p = this.glow.next(); p.set(sp[0], sp[1], sp[2] * (this.hand === 'left' ? 1.3 : 1), sp[3] * (this.hand === 'left' ? 1.3 : 1), 0.003); p.material.uniforms.c.value.set(color); p.material.uniforms.o.value = 1; p.material.uniforms.ring.value = 1; p.material.uniforms.r.value = this.hand === 'left' ? 1 : 0.006;
      }
    }
    for (const p of [this.lines, this.notes, this.glow, this.text]) p.end();
  }
}

/* ---- headset buttons ---- */
class Btn {
  constructor(w, h, act) {
    this.act = act; this.c = document.createElement('canvas'); this.c.width = Math.round(w * 2000); this.c.height = Math.round(h * 2000);
    this.t = new THREE.CanvasTexture(this.c); this.t.colorSpace = THREE.SRGBColorSpace; this.t.anisotropy = 4;
    this.m = new THREE.Mesh(plane, new THREE.MeshBasicMaterial({ map: this.t, transparent: true, depthWrite: false })); this.m.scale.set(w, h, 1); this.m.userData.btn = this; this.m.renderOrder = 10; this.key = '';
  }
  draw(text, on = false, sub = '') {
    const key = text + on + sub + (hovered === this); if (key === this.key) return; this.key = key;
    const c = this.c.getContext('2d'), { width: w, height: h } = this.c; c.clearRect(0, 0, w, h);
    c.beginPath(); c.roundRect(3, 3, w - 6, h - 6, 18); c.fillStyle = on ? '#ffcf33' : hovered === this ? '#d62844' : '#7c1023'; c.fill();
    c.fillStyle = on ? INK : '#fffdf8'; c.textBaseline = 'middle'; c.textAlign = sub ? 'left' : 'center';
    let s = Math.min(h * 0.4, 40); do { c.font = `600 ${s}px ${FONT}`; s -= 2; } while (c.measureText(text).width > w - 36 && s > 16);
    if (sub) { c.fillText(text, 20, h * 0.38, w - 40); c.font = `400 26px ${FONT}`; c.globalAlpha = 0.8; c.fillText(sub, 20, h * 0.74, w - 40); c.globalAlpha = 1; } else c.fillText(text, w / 2, h / 2 + 2);
    this.t.needsUpdate = true;
  }
}
let ctl = {}, songBtns = [];
function buildUI() {
  uiG = new THREE.Group(); root.add(uiG); uiG.visible = false;
  const mk = (list, x, y, yaw, w) => { const g = new THREE.Group(); g.position.set(x, y, -0.95); g.rotation.y = yaw; uiG.add(g); let yy = 0; for (const row of list) { const h = row.h || 0.075, cw = (w - 0.01 * (row.b.length - 1)) / row.b.length; row.b.forEach((id, i) => { const b = new Btn(cw, h, id); b.m.position.set(-w / 2 + cw / 2 + i * (cw + 0.01), yy, 0); g.add(b.m); rays.push(b.m); (id.startsWith('song') ? songBtns : ctl)[id.startsWith('song') ? +id.slice(4) : id] = b; }); yy -= h + 0.01; } };
  mk([{ b: ['play', 'restart'], h: 0.1 }, { b: ['lineBack', 'lineNext'] }, { b: ['loop', 'hands'] }, { b: ['slower', 'speed', 'faster'] }, { b: ['sndR', 'sndL', 'click'] }, { b: ['full', 'lyrics'] }, { b: ['names', 'worn', 'flip'] }, { b: ['up', 'down', 'closer', 'farther'] }, { b: ['center', 'exit'] }], 1.02, 0.36, -0.75, 0.46);
  mk([...Array(6)].map((_, i) => ({ b: ['song' + i], h: 0.085 })).concat([{ b: ['pageBack', 'pageNext'] }]), -1.02, 0.3, 0.75, 0.46);
}
export function refreshUI(st, songs) {
  if (!uiG) return; const d = (k, ...a) => ctl[k].draw(...a);
  d('play', st.playing ? 'Pause' : 'Play', !st.playing); d('restart', 'Start over'); d('lineBack', '‹ Line'); d('lineNext', 'Line ›'); d('loop', 'Loop line', !!st.loop); d('hands', { both: 'Both hands', right: 'Right hand', left: 'Left hand' }[st.hands]);
  d('slower', '−'); d('speed', Math.round(st.speed * 100) + '%'); d('faster', '+'); d('sndR', 'Melody', st.sndR); d('sndL', 'Bass', st.sndL); d('click', 'Click', st.click); d('names', 'Note names', st.names); d('full', 'Full sheet', st.full); d('lyrics', 'Lyrics', st.lyrics); d('worn', 'As worn', st.worn); d('flip', 'Flip keys', st.flip);
  for (const k of ['hands', 'names', 'worn', 'flip']) ctl[k].m.visible = !st.full; // these only change the falling notes
  d('up', 'Up'); d('down', 'Down'); d('closer', 'Near'); d('farther', 'Far'); d('center', 'Recenter'); d('exit', 'Exit');
  songBtns.forEach((b, i) => { const s = songs[st.page * 6 + i]; b.m.visible = !!s; b.song = s?.id; if (s) b.draw(s.title, s.id === st.id, s.level || 'Your songs'); });
  d('pageBack', '‹ Songs'); d('pageNext', 'Songs ›');
}

/* ---- setup ---- */
export function init(canvas, state, act) {
  S = state; onAct = act;
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true }); renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); renderer.setClearAlpha(0);
  renderer.xr.enabled = true; renderer.xr.setReferenceSpaceType('local'); renderer.xr.setFramebufferScaleFactor(1.15);
  scene = new THREE.Scene(); camera = new THREE.PerspectiveCamera(50, 1, 0.05, 20); root = new THREE.Group(); scene.add(root);
  sheetG = new THREE.Group(); boardsG = new THREE.Group(); root.add(sheetG, boardsG); buildUI();
  for (let i = 0; i < 2; i++) {
    const c = renderer.xr.getController(i), line = new THREE.Mesh(new THREE.CylinderGeometry(0.0015, 0.0015, 1, 6).rotateX(-Math.PI / 2).translate(0, 0, -0.5), new THREE.MeshBasicMaterial({ color: '#fff', transparent: true, opacity: 0.6 }));
    line.visible = false; c.add(line); c.userData = { line }; scene.add(c);
    c.addEventListener('connected', () => { c.userData.live = true; }); c.addEventListener('disconnected', () => { c.userData.live = false; line.visible = false; });
    // Only a pinch or trigger aimed at a button counts, so playing never sets anything off
    c.addEventListener('selectstart', () => { const b = aim(c)?.object.userData.btn; if (b) onAct(b.act.startsWith('song') ? 'song:' + b.song : b.act); });
    rayCtl.push(c);
  }
  return renderer;
}
const rayCtl = [], caster = new THREE.Raycaster(), q = new THREE.Quaternion(), v = new THREE.Vector3();
function aim(c) { c.updateWorldMatrix(true, false); caster.ray.origin.setFromMatrixPosition(c.matrixWorld); caster.ray.direction.set(0, 0, -1).applyQuaternion(c.getWorldQuaternion(q)); return caster.intersectObjects(rays.filter(r => r.visible), false)[0]; }
export function pointers(playing) {
  let h = null;
  for (const c of rayCtl) { const l = c.userData.line, hit = c.userData.live && uiG.visible ? aim(c) : null; l.visible = !!hit; if (hit) { l.scale.z = hit.distance; h = hit.object.userData.btn; } }
  hovered = h; const o = playing && !h ? 0.4 : 1; for (const r of rays) r.material.opacity = o;
}
const dispose = g => { g.traverse(o => { if (o.material) { if (o.material.map && ![...labels.values()].includes(o.material.map)) o.material.map.dispose(); o.material.dispose(); } }); g.clear(); };

/** sheet: what renderSheet gave. On a full sheet it also has aspect (width / height) and whole (it all fits at once). */
export function layout(s, w, sheet) {
  full = sheet.aspect ? sheet : null; song = s; W = w; dispose(sheetG); dispose(boardsG); left = right = null;
  const px = full ? 2800 : 2048, gap = 0.012, H = full && w / full.aspect;
  const sh = full ? (full.whole ? H : (H - gap) / 2) : Math.min(0.45 * (w / 1.5) + 0.06, sheet.maxH / sheet.width * w * 1.02);
  groups = full ? (full.whole ? [[0, sheet.systems.length]] : groupLines(sh / w * sheet.width)) : sheet.systems.map((_, i) => [i, i + 1]);
  groupOf = groups.flatMap(([a, b], i) => Array(b - a).fill(i));
  slots = (full?.whole ? [1] : [0, 1]).map(i => {
    const c = document.createElement('canvas'); c.width = px; c.height = Math.round(px * sh / w); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    const m = new THREE.Mesh(plane, new THREE.MeshBasicMaterial({ map: t })); m.scale.set(w, sh, 1); m.position.y = (i ? 0 : sh + gap) + sh / 2; sheetG.add(m); return { c, t, m, group: -1, at: null, sh };
  });
  cursor = pill('#ffcf33', 0.5); cursor.renderOrder = 3; sheetG.add(cursor); cursor.visible = false;
  if (full) { sheetG.position.set(0, -0.04 - H / 2, -1.3); sheetG.rotation.x = 0; place(); return; }
  const useL = S.hands !== 'right' && s.left.length, useR = S.hands !== 'left' || !s.left.length;
  if (S.worn) {
    const pitch = Math.min(0.62, w * 0.5), len = (useL && useR ? w / 2 : w * 0.8) - 0.22;
    sheetG.position.set(0, 0.08, -1.3); sheetG.rotation.x = 0; boardsG.position.set(0, 0.05 - pitch / 2 - 0.02, -1.25); boardsG.rotation.x = -0.12;
    if (useL) { left = new Board('left', pitch, len, true); left.g.position.x = useR ? -0.215 : 0.2; }
    if (useR) { right = new Board('right', pitch, len, true); right.g.position.x = useL ? 0.145 : -0.2; }
  } else {
    const len = 0.8; sheetG.position.set(0, -0.12, -1.35); sheetG.rotation.x = 0; boardsG.position.set(0, -0.62, -0.92); boardsG.rotation.x = -0.86;
    const gap = 0.05, lw = useL ? (useR ? w * 0.36 : Math.min(w, 0.95)) : 0, rw = useR ? (useL ? w - lw - gap : w) : 0;
    if (useL) { left = new Board('left', lw, len, false); left.g.position.x = useR ? -w / 2 + lw / 2 : 0; }
    if (useR) { right = new Board('right', rw, len, false); right.g.position.x = useL ? w / 2 - rw / 2 : 0; }
  }
  if (left) boardsG.add(left.g); if (right) boardsG.add(right.g);
  place();
}
export const pageWidth = w => Math.round(w * 760);
export function place() { root.scale.setScalar(1); offs.position.set(0, S.dy, -S.dz); root.position.copy(home).add(offs.position.clone().applyQuaternion(root.quaternion)); }
const home = new THREE.Vector3(), offs = new THREE.Object3D();
export function recenter() { const c = renderer.xr.getCamera(); c.getWorldPosition(home); c.getWorldDirection(v); root.rotation.set(0, Math.atan2(-v.x, -v.z), 0); place(); }

/** Which bar are we in */
export function barAt(t) { let lo = 0, hi = song.bars.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (song.bars[m].t <= t + 1e-6) lo = m; else hi = m - 1; } return lo; }
export function update(now, from, to) {
  if (!song) return; left?.update(now, from, to); right?.update(now, from, to);
  const t = Math.min(Math.max(now, from), song.end - 0.001), bi = barAt(t), b = song.bars[bi], group = x => groupOf[lineOf(x.src)] ?? 0, ln = group(b);
  // Two lines (or two halves of a long full sheet) on show. The one you are not reading turns to the next line, like a page turn that never interrupts.
  let nx = -1; for (let i = bi; i < song.bars.length && song.bars[i].t < to - 1e-6; i++) { const l = group(song.bars[i]); if (l !== ln) { nx = l; break; } }
  if (nx < 0) nx = to < song.end || from > 0 ? group(song.bars[barAt(from)]) : ln - 1;
  if (nx === ln) nx = -1;
  let a = slots.findIndex(s => s.group === ln); if (a < 0) a = nx >= 0 && slots[0].group === nx ? 1 : 0; if (!slots[a]) a = 0;
  const put = (s, g) => { if (s.group !== g) { s.group = g; s.at = drawLines(s.c, groups[g]); s.t.needsUpdate = true; } };
  const now1 = slots[a], other = slots[1 - a]; put(now1, ln); now1.m.material.color.set('#fff');
  if (other) { put(other, nx); other.m.material.color.set(full ? '#ddd5d7' : '#c9bfc1'); other.m.visible = nx >= 0; }
  const { at, m, c, sh } = now1, box = lineBox(lineOf(b.src)); cursor.visible = !!at && !!box; if (!cursor.visible) return;
  const u = W / c.width, x = (xAt(b.src, t - b.t, b.len) * at.k + at.dx) * u - W / 2, zoom = full ? at.k * u * 760 : 1; // highlight keeps its size next to the notes
  const y = full ? sh / 2 - ((box.top + box.h / 2) * at.k + at.dy) * u : 0;
  cursor.set(x + 0.008 * zoom, m.position.y + y, 0.026 * zoom, full ? box.h * at.k * u * 0.98 : sh * 0.96, 0.002);
}
export function flat(w, h) { // frame everything from the top of the sheet music to the bottom of the keys
  renderer.setSize(w, h, false); camera.aspect = w / h;
  if (full) { // straight on, with the page filling the view
    const H = W / full.aspect, d = 1.8, tall = Math.max(H, W / camera.aspect) * 1.03;
    camera.fov = 2 * Math.atan(tall / 2 / d) * 180 / Math.PI; camera.position.set(0, sheetG.position.y + H / 2, 0.5); camera.rotation.set(0, 0, 0); camera.updateProjectionMatrix(); return;
  }
  const sh = slots[0]?.sh || 0.35, eye = S.worn ? 0.06 : 0.12, top = sheetG.position.y + 2 * sh + 0.05, low = S.worn ? boardsG.position.y - Math.min(0.62, W * 0.5) / 2 - 0.05 : -0.82;
  const up = Math.atan((top - eye) / 1.82), down = Math.atan((low - eye) / (S.worn ? 1.75 : 1.27));
  const wide = 2 * Math.atan(W * 0.53 / (S.worn ? 1.75 : 1.3) / camera.aspect);
  camera.fov = Math.max(up - down, wide) * 180 / Math.PI; camera.position.set(0, eye, 0.5); camera.rotation.set((up + down) / 2, 0, 0); camera.updateProjectionMatrix();
}
export function setXR(on) { uiG.visible = on; if (!on) { home.set(0, 0, 0); root.rotation.set(0, 0, 0); } const y = S.dy, z = S.dz; if (!on) { root.position.set(0, 0, 0); } else { S.dy = y; S.dz = z; place(); } }
export const render = () => renderer.render(scene, camera);
export const _dbg = () => ({ rays, rayCtl, root, slots, camera, scene });
