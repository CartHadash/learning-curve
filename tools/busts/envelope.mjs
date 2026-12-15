// A rounded envelope around each head's real neck and skull, measured from the scan itself.
// Used by build_busts.mjs.
import { readFileSync } from "node:fs";

export function readStl(path) {
  const b = readFileSync(path), n = b.readUInt32LE(80), T = new Float32Array(n * 9);
  for (let i = 0; i < n; i++) for (let k = 0; k < 9; k++) T[i * 9 + k] = b.readFloatLE(84 + i * 50 + 12 + k * 4);
  return T;
}

// Cross-section at height z as a filled grid (cell g mm, half-extent R mm), even-odd.
function sliceGrid(T, z, g, R) {
  const N = Math.round((2 * R) / g), grid = new Uint8Array(N * N), segs = [];
  for (let i = 0; i < T.length; i += 9) {
    const pts = [];
    for (let j = 0; j < 3; j++) {
      const a = i + j * 3, c = i + ((j + 1) % 3) * 3;
      const za = T[a + 2], zb = T[c + 2];
      if ((za - z) * (zb - z) < 0) { const t = (z - za) / (zb - za); pts.push([T[a] + t * (T[c] - T[a]), T[a + 1] + t * (T[c + 1] - T[a + 1])]); }
    }
    if (pts.length === 2) segs.push(pts);
  }
  for (let r = 0; r < N; r++) {
    const y = -R + (r + 0.5) * g, xs = [];
    for (const [a, c] of segs) if ((a[1] - y) * (c[1] - y) < 0) xs.push(a[0] + ((y - a[1]) / (c[1] - a[1])) * (c[0] - a[0]));
    xs.sort((p, q) => p - q);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const c0 = Math.max(0, Math.ceil((xs[k] + R) / g - 0.5)), c1 = Math.min(N - 1, Math.floor((xs[k + 1] + R) / g - 0.5));
      for (let cc = c0; cc <= c1; cc++) grid[r * N + cc] = 1;
    }
  }
  return { grid, N };
}
function morph(grid, N, steps, grow, mask) {
  let g = grid;
  for (let s = 0; s < steps; s++) {
    const o = new Uint8Array(g);
    for (let r = 1; r < N - 1; r++) for (let c = 1; c < N - 1; c++) {
      const i = r * N + c, nb = [g[i - 1], g[i + 1], g[i - N], g[i + N]];
      if (grow) { if (!g[i] && nb.some(Boolean) && (!mask || mask[i])) o[i] = 1; }
      else if (g[i] && !nb.every(Boolean)) o[i] = 0;
    }
    g = o;
  }
  return g;
}
// The thick part of the section joined to the cell nearest (0, y0): thin plates and loose flakes drop out.
function core(T, z, y0, g = 0.5, R = 70, e = 4) {
  const { grid, N } = sliceGrid(T, z, g, R);
  const er = morph(grid, N, e, false);
  let best = -1, bd = 1e9;
  for (let i = 0; i < N * N; i++) if (er[i]) {
    const x = -R + ((i % N) + 0.5) * g, y = -R + (((i / N) | 0) + 0.5) * g, d = x * x + (y - y0) ** 2;
    if (d < bd) { bd = d; best = i; }
  }
  if (best < 0) return null;
  const comp = new Uint8Array(N * N), st = [best]; comp[best] = 1;
  while (st.length) { const i = st.pop(); for (const j of [i - 1, i + 1, i - N, i + N]) if (j >= 0 && j < N * N && er[j] && !comp[j]) { comp[j] = 1; st.push(j); } }
  const back = morph(comp, N, e + 1, true, grid);
  let x0 = 1e9, x1 = -1e9, y0b = 1e9, y1 = -1e9, area = 0;
  for (let i = 0; i < N * N; i++) if (back[i]) {
    const x = -R + ((i % N) + 0.5) * g, y = -R + (((i / N) | 0) + 0.5) * g;
    area += g * g; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0b = Math.min(y0b, y); y1 = Math.max(y1, y);
  }
  return { x0, x1, y0: y0b, y1, area };
}

// Rounded square-ish outline (superellipse, exponent p) around a box, as loft points.
export function superellipse(b, pad, p = 2.5, n = 40) {
  const cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2, ax = (b.x1 - b.x0) / 2 + pad, ay = (b.y1 - b.y0) / 2 + pad, pts = [];
  for (let i = 0; i < n; i++) {
    const t = (2 * Math.PI * i) / n, c = Math.cos(t), s = Math.sin(t);
    pts.push([+(cx + ax * Math.sign(c) * Math.abs(c) ** (2 / p)).toFixed(2), +(cy + ay * Math.sign(s) * Math.abs(s) ** (2 / p)).toFixed(2)]);
  }
  return pts;
}

// Fits in the build's frame (head centre at x = y = 0, z = 0 at the kept bottom).
// Below the neck's waist the envelope is the waist's outline straight down; above it, each slice's
// own thick outline; past `open` it flares out so nothing above is touched.
export function envelope(T, h, { step = 2.5, pad = 1.2 } = {}) {
  let mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
  for (let i = 0; i < T.length; i++) { const a = i % 3; if (T[i] < mn[a]) mn[a] = T[i]; if (T[i] > mx[a]) mx[a] = T[i]; }
  const off = [-(mn[0] + mx[0]) / 2 - h.cx, -(mn[1] + mx[1]) / 2 - h.cy, -mn[2] - h.zc];
  const P = new Float32Array(T.length);
  for (let i = 0; i < T.length; i++) P[i] = T[i] + off[i % 3];
  const open = (h.top ?? h.eye) - h.zc, dzTop = h.zt - h.zc;
  const fits = [];
  for (let z = 0.5; z <= open; z += step) fits.push({ z, b: core(P, z, h.neckY ?? 4) });
  // the waist: the smallest section in the lower part, at or above the block top
  let w = null;
  for (const f of fits) if (f.b && f.z >= dzTop - 1 && f.z <= open * 0.75 && (!w || f.b.area < w.b.area)) w = f;
  const secs = [];
  const rLow = h.rLow;
  for (const f of fits) {
    let b = f.z < w.z ? w.b : f.b;
    if (!b) continue;
    // below the block's top, nothing may stick out past its sides or its back
    if (f.z < dzTop) b = { ...b, x0: Math.max(b.x0, -rLow + pad), x1: Math.min(b.x1, rLow - pad), y1: Math.min(b.y1, h.yBack - pad) };
    secs.push([f.z, b]);
  }
  // A cloak thick enough to pass for neck: hold the neck's back (and sides) in until `neck.z`, then
  // ease out over `ease` mm (default 6) to the skull's own outline, like the underside of the head.
  if (h.neck) for (const sec of secs) {
    const t = Math.min(1, Math.max(0, (sec[0] - h.neck.z) / (h.neck.ease ?? 6))), b = { ...sec[1] };
    const lim = (v, l, lo) => (l === undefined ? v : lo ? Math.max(v, l + (v - l) * t) : Math.min(v, l + (v - l) * t));
    b.y1 = lim(b.y1, h.neck.y1, false); b.x1 = lim(b.x1, h.neck.x1, false); b.x0 = lim(b.x0, h.neck.x0, true);
    sec[1] = b;
  }
  secs.unshift([-1.5, secs[0][1]]);
  const last = secs.at(-1);
  for (const [dz, k] of [[3, 1.25], [6, 2.2]]) {
    const b = last[1], cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2, ax = (b.x1 - b.x0) / 2 + pad, ay = (b.y1 - b.y0) / 2 + pad;
    secs.push([last[0] + dz, { x0: cx - ax * k, x1: cx + ax * k, y0: cy - ay * k, y1: cy + ay * k }]);
  }
  return { waist: w.z, open: last[0] + 6, secs: secs.map(([z, b]) => [+z.toFixed(2), b]) };
}
