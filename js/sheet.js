// Renders the score with OpenSheetMusicDisplay, then hands out one or more lines of music at a time.
let host = null, cur = { img: null, systems: [], anchors: [], width: 1200 };
/** Show this rendered sheet from now on */
export const useSheet = s => { cur = s; };

export async function renderSheet(song, width, lyrics = true) {
  if (!host) { host = document.createElement('div'); host.style.cssText = 'position:absolute;left:-99999px;top:0;pointer-events:none'; host.setAttribute('aria-hidden', 'true'); document.body.append(host); }
  host.replaceChildren(); host.style.width = width + 'px';
  const osmd = new globalThis.opensheetmusicdisplay.OpenSheetMusicDisplay(host, {
    backend: 'svg', autoResize: false, autoBeam: true, drawTitle: false, drawSubtitle: false, drawComposer: false, drawLyricist: false,
    drawPartNames: false, drawPartAbbreviations: false, drawCredits: false, drawMeasureNumbers: true, drawingParameters: 'compact', pageFormat: 'Endless',
  });
  osmd.EngravingRules.LyricsHeight = 2.8; // read when the score loads, so set it first
  await osmd.load(lyrics ? song.xml : song.xml.replace(/<lyric\b[\s\S]*?<\/lyric>/g, ''));
  const keep = [song.rh, song.lh].map(id => +id?.split(':')[0]);
  osmd.Sheet.Instruments.forEach((ins, i) => { ins.Visible = keep.includes(i); });
  osmd.EngravingRules.RenderSingleHorizontalStaffline = false;
  osmd.zoom = 1; osmd.render();
  const svg = host.querySelector('svg'), h = +svg.getAttribute('height') || svg.getBoundingClientRect().height, w = +svg.getAttribute('width') || width;
  svg.setAttribute('xmlns', 'http://www.w3.org/2000/svg'); svg.setAttribute('width', w); svg.setAttribute('height', h);

  const sys = osmd.GraphicSheet.MusicPages.flatMap(p => p.MusicSystems), box = sys.map(s => {
    const p = s.PositionAndShape, y = p.AbsolutePosition.y;
    return { top: (y + p.BorderTop) * 10, bottom: (y + p.BorderBottom) * 10, bars: new Set() };
  });
  const systems = box.map((b, i) => {
    const top = Math.max(i ? (box[i - 1].bottom + b.top) / 2 : 0, b.top - 26), bottom = Math.min(i < box.length - 1 ? (b.bottom + box[i + 1].top) / 2 : h, b.bottom + 26);
    return { top, h: bottom - top };
  });
  // Where every beat sits on the page, so the highlight can follow the music
  const anchors = osmd.GraphicSheet.MeasureList.map(row => {
    const ms = row.filter(Boolean); if (!ms.length) return null;
    const m = ms[0], pts = new Map();
    for (const g of ms) for (const e of g.staffEntries) {
      const off = e.relInMeasureTimestamp.RealValue * 4; if (!pts.has(off)) pts.set(off, e.PositionAndShape.AbsolutePosition.x * 10);
    }
    const x0 = m.PositionAndShape.AbsolutePosition.x * 10, x1 = x0 + m.PositionAndShape.Size.width * 10;
    return { sys: sys.indexOf(m.ParentMusicSystem), x0, x1, pts: [...pts].sort((a, b) => a[0] - b[0]) };
  });
  // A measure hidden inside a multi-bar rest borrows its neighbour's place
  anchors.forEach((a, i) => { if (!a || a.sys < 0) anchors[i] = anchors[i - 1] || { sys: 0, x0: 0, x1: width, pts: [] }; });
  const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(svg)], { type: 'image/svg+xml' }));
  const img = new Image(); img.src = url; await img.decode().catch(() => new Promise((ok, no) => { img.onload = ok; img.onerror = () => no(Error('Could not draw the sheet music.')); }));
  URL.revokeObjectURL(url); host.replaceChildren();
  const end = systems.at(-1);
  return { img, systems, anchors, width, maxH: Math.max(...systems.map(s => s.h)), total: end.top + end.h - systems[0].top };
}
export const lineOf = src => cur.anchors[src]?.sys ?? 0;

/** x in page pixels for a point inside a written bar */
export function xAt(src, off, len) {
  const a = cur.anchors[src]; if (!a) return 0;
  let lo = null, hi = null;
  for (const p of a.pts) { if (p[0] <= off + 1e-6) lo = p; else { hi = p; break; } }
  if (!lo) return a.pts[0]?.[1] ?? a.x0;
  const [t0, x0] = lo, [t1, x1] = hi || [len, a.x1 - 8];
  return x0 + (x1 - x0) * Math.min(1, Math.max(0, (off - t0) / Math.max(0.01, t1 - t0)));
}
/** Split the song into groups of whole lines no taller than h page pixels */
export function groupLines(h) {
  const out = []; let from = 0;
  cur.systems.forEach((s, i) => { if (i > from && s.top + s.h - cur.systems[from].top > h) { out.push([from, i]); from = i; } });
  return [...out, [from, cur.systems.length]];
}
/** Draw lines [from, to) into a canvas. Returns page pixels to canvas pixels: x * k + dx, y * k + dy. */
export function drawLines(canvas, [from, to] = [0, 0]) {
  const c = canvas.getContext('2d'), { img, systems, width } = cur, a = systems[from], b = systems[to - 1];
  c.fillStyle = '#fffdf8'; c.fillRect(0, 0, canvas.width, canvas.height);
  if (!a || !b || !img) return null;
  const h = b.top + b.h - a.top, k = Math.min(canvas.width / width, canvas.height / h), dx = (canvas.width - width * k) / 2, dy = (canvas.height - h * k) / 2;
  c.drawImage(img, 0, a.top, width, h, dx, dy, width * k, h * k);
  return { k, dx, dy: dy - a.top * k };
}
export const lineBox = i => cur.systems[i];
