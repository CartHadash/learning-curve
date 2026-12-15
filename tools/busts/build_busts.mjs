// Recut the six SMK scans into one matching set of herm busts with Sculta
// (github.com/wrong-nebula/sculta, GPL-3.0-or-later): each real head is cut under the neck,
// trimmed of its old shoulders and drapery, scaled so every face is the same size, and set on one
// shared block and socle. See README.md here for the whole recipe.
//
//   node build_busts.mjs <scans-dir> row  <png-prefix> [views]   all six side by side, to check
//   node build_busts.mjs <scans-dir> <id> <out.glb> [png-prefix] one bust, as the site loads it
//
// <scans-dir> holds <id>.stl files already shrunk under Sculta's 200k-triangle import limit.
import { loadSculta } from "sculta-3d";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { envelope, readStl, superellipse } from "./envelope.mjs";

// Per head, in the scan's own mm (Z up, face toward -Y), measured once with section():
//   cx, cy: head centre at eye level; eye: eye height; zt: where the neck meets the block;
//   zc: lowest kept point (below zt only where a beard hangs over the block's front);
//   r: side trim half-width; top: trim stops here (default eye);
//   neck: where a thick cloak behind the neck would pass for neck, the neck's back y1 (and sides x0, x1)
//   held in up to height z (above zc), easing out to the skull above;
//   s: scale that makes every face the same size;
//   fill: rebuild a sawn-off side by reflecting the intact side across the face's centre line x,
//   from depth y0 (just behind the eye) to the back, its front edge pulled in to `taper` of its width
//   so it meets the real cheek without a step (no head is quite symmetric); plug: a rounded column
//   (centre y, half-widths ax, ay, up to z, all in the moved frame) filling the notch the saw left down
//   the back of the neck, which runs on both sides of the centre line so no reflection reaches it.
//   Heracles' cast is sawn off behind his left temple, at a slant.
const HEADS = {
  "guided":           { cx: 0.01,  cy: 0.11,  eye: 74,  zt: 44, zc: 44, r: 26,   s: 1.40 },
  "socratic":         { cx: -0.21, cy: -4.08, eye: 97,  zt: 61, zc: 50, r: 23.5, s: 1.05 },
  "exam-coach":       { cx: 1.11,  cy: -1.66, eye: 79,  zt: 50, zc: 46, r: 23,   s: 1.15 },
  "hands-on":         { cx: 4,     cy: 0.36,  eye: 102, zt: 48, zc: 48, r: 45,   s: 0.82, fill: { x: 4, y0: -19, taper: 0.9, plug: { y: 10, ax: 20, ay: 16.5, z: 31 } } },
  "feynman":          { cx: 4.49,  cy: -6.68, eye: 100, zt: 74, zc: 64.37, r: 20,   s: 1.34, top: 87, neck: { y1: 22.5, z: 20 } },
  "spot-the-mistake": { cx: 0.64,  cy: -0.66, eye: 102, zt: 70, zc: 58, r: 23.5, s: 1.10, top: 86, neck: { y1: 15, x1: 15, z: 20, ease: 10 } },
};
const HEAD_FACES = 40000;
// Voxel size (scan mm) for the remesh that seals each head into one clean solid: it melts away
// knife-thin slivers and loose flakes and welds a rebuilt side onto its head without a seam.
const VOXEL = +(process.env.VOXEL || 0.42);
const SINK = 0.5; // the neck sits this far (block units) into the block, so no seam shows where they meet

// The shared body (head-scale units). Socle: a turned profile; block: a herm whose front leans back.
const SOCLE = [[0,0],[27,0],[27,3.2],[25.7,5.2],[23.8,6.5],[19.8,8.9],[17.5,11.3],[15.8,13],[15.8,17],[17.5,18.6],[19.8,20.3],[20.7,21.9],[0,21.9]];
const SOCLE_TOP = 21.9;
// [z, width, front y, back y, corner radius]
const BLOCK = [[0, 54, -16, 16, 3], [26, 56, -12, 15, 3], [30, 55, -11, 14, 5], [33, 51, -10, 13.5, 8], [35, 46, -9, 13, 9]];
const BLOCK_TOP = SOCLE_TOP + 35;
const J = 0.0137; // nudge cutters off the scan's grid so booleans stay exact

const rrect = (w, d, yc, r, n = 6) => {
  const pts = [], hw = w / 2 - r, hd = d / 2 - r;
  for (const [cx, cy, a0] of [[hw, -hd, -90], [hw, hd, 0], [-hw, hd, 90], [-hw, -hd, 180]])
    for (let i = 0; i <= n; i++) {
      const a = ((a0 + (90 * i) / n) * Math.PI) / 180;
      pts.push([+(cx + r * Math.cos(a)).toFixed(3), +(yc + cy + r * Math.sin(a)).toFixed(3)]);
    }
  return pts;
};
const fmt = (pts) => "[" + pts.map(([a, b]) => `(${a},${b})`).join(",") + "]";

const PRELUDE = [
  'units("mm")',
  `def socle_mesh() = revolve(${fmt(SOCLE)}, segs=96) | smooth(50)`,
  `def block_mesh() = loft([${BLOCK.map(([z, w, yf, yb, r]) => `(${SOCLE_TOP + z},${fmt(rrect(w, yb - yf, (yf + yb) / 2, r))})`).join(",")}]) | smooth(40)`,
];

// The intact side's slab, reflected across the face's centre line (a negative scale flips it
// without copying it).
function fillCode(h) {
  const { x: fx, y0 } = h.fill, y1 = 120;
  return `_src | intersect(box(100, ${y1 - y0}, 400, at=(${fx - 50 + J}, ${(y0 + y1) / 2 + J}, 200)))` +
    ` | move(${-fx - J},0,0) | scale(-1,1,1) | move(${fx + J},0,0)`;
}
// Pull the slab's front edge in towards the centre line, easing out to full width at the back.
function taperCode(h, b) {
  if (!h.fill.taper || !b) return "";
  const [x0, y0, z0, x1, y1, z1] = b, fx = h.fill.x + J;
  const xf = +(fx + (x1 - fx) * h.fill.taper).toFixed(3);
  const c = [[x0, y0, z0], [xf, y0, z0], [x0, y1, z0], [x1, y1, z0], [x0, y0, z1], [xf, y0, z1], [x0, y1, z1], [x1, y1, z1]];
  return ` | deform("lattice", corners=[${c.map((p) => `(${p.join(",")})`).join(",")}])`;
}
// The slab's bounds, which the taper's lattice cage must match.
function measureFill(sess, id) {
  const r = sess.eval([`_src = load("${id}.stl") | align(x,center,0) | align(y,center,0) | align_z0(0)`,
    `measure_fill = ${fillCode(HEADS[id])}`].join("\n"), { strict: false });
  const m = r.text.match(/- measure_fill:.*bbox=\[([-\d.]+),([-\d.]+),([-\d.]+)\]\.\.\[([-\d.]+),([-\d.]+),([-\d.]+)\]/);
  sess.eval(`del("measure_fill")`, { strict: false });
  return m.slice(1).map(Number);
}

let seam = null; // set by headCode for a head with a rebuilt side (final mm, Z up)
function plugCode(h) {
  const p = h.fill.plug;
  if (!p) return "";
  const ring = (k) => fmt(superellipse({ x0: -p.ax * k, x1: p.ax * k, y0: p.y - p.ay * k, y1: p.y + p.ay * k }, 0, 2.6));
  // ...and nothing of the old neck behind it: the saw left thin flaps there that would stand proud.
  const cage = (k) => fmt(superellipse({ x0: -(p.ax + 6) * k, x1: (p.ax + 6) * k, y0: -60, y1: p.y + p.ay + 1 + (k - 1) * 30 }, 0, 2.6));
  return ` | add(loft([(-1,${ring(1)}),(${p.z - 3},${ring(1)}),(${p.z},${ring(0.75)}),(${p.z + 1.5},${ring(0.35)})], segs=48))` +
    ` | intersect(loft([(-1.5,${cage(1)}),(${p.z - 9},${cage(1)}),(${p.z - 4},${cage(1.5)}),(${p.z},${cage(3)})], segs=48) | add(box(400, 400, 400, at=(0, 0, ${p.z - 1 + 200 + J}))))`;
}
function headCode(id, name, x = 0, fillBox = null, env = null) {
  const h = HEADS[id];
  const lift = BLOCK_TOP - (h.zt - h.zc) * h.s - SINK; // where the kept bottom lands
  const trimTop = (h.top ?? h.eye) - h.zc;         // trim the sides only below this line
  const dzTop = h.zt - h.zc;                        // block top, above the kept bottom
  const rLow = +Math.min(h.r, (BLOCK.at(-1)[1] / 2 - 1) / h.s).toFixed(3);
  const k = name.replace(/^head_?/, "") || "h";
  const pre = (after = "") =>
    ` | move(${-h.cx},${-h.cy},${-h.zc - J})` +
    ` | bisect(normal=(0,0,1), offset=0, clear_inner=true) | intersect(_trim_${k})${after}`;
  // Seal, re-flatten the bottom the remesh rounded, then size and place.
  const post = (faces) =>
    ` | remesh(voxel_size=${VOXEL}) | bisect(normal=(0,0,1), offset=0.6, clear_inner=true) | move(0,0,-0.6)` +
    ` | decimate(faces=${faces}) | scale(${h.s},${h.s},${h.s}) | move(${x},0,${lift}) | smooth(60)`;
  const lines = [];
  if (env) {
    // A rounded envelope fitted to the real neck and skull (see envelope.mjs): whatever the old herm
    // left outside it is carved away along a curved surface, not a flat wall.
    const secs = env.secs.map(([z, b]) => {
      const c = { ...b, x0: Math.max(b.x0, -h.r), x1: Math.min(b.x1, h.r) };
      return `(${z},${fmt(superellipse(c, z > trimTop ? 0 : 1.2))})`;
    });
    lines.push(`_trim_${k} = loft([${secs.join(",")}], segs=48) | add(box(400, 400, 400, at=(0, 0, ${env.open - 1 + 200 + J})))`);
  } else {
    lines.push(
      `_trim_${k} = box(${2 * rLow + J}, 400, ${dzTop + 1}, at=(${J},${J},0), z0=${-1 - J})` +
        ` | add(box(${2 * h.r + J}, 400, ${trimTop - dzTop + 1}, at=(${J},${J},0), z0=${dzTop - 0.5 + J}))` +
        ` | add(box(400, 400, 400, at=(0, 0, ${trimTop - 1 + 200 + J})))`);
  }
  lines.push(`_src = load("${id}.stl") | align(x,center,0) | align(y,center,0) | align_z0(0)`);
  if (!h.fill) lines.push(`${name} = _src${pre()}${post(HEAD_FACES)}`);
  else {
    // Rebuild a sawn-off side from its twin: cut the intact side's slab out and reflect it across
    // the face's centre line (a negative scale flips it without copying it), then join it to the
    // head and remesh the two into one solid, so no seam is left between them.
    // The damaged side of the scan is cut away first, so none of it pokes through the rebuilt one
    // (after the neck cut, so that cut still closes cleanly; in the moved frame, hence the shifts).
    const { x: fx, y0 } = h.fill;
    const y1 = 120; // past the back of any head
    lines.push(
      `_a_${k} = _src${pre(` | cut(box(100, ${y1 - y0}, 400, at=(${fx - h.cx + 0.6 + 50 + J}, ${(y0 + 0.6 + y1) / 2 - h.cy + J}, 200)))`)}`,
      `_b_${k} = ${fillCode(h)}${taperCode(h, fillBox)}${pre()}`,
      `${name} = _a_${k} | add(_b_${k})${plugCode(h)}${post(HEAD_FACES)}`
    );
    // Where the two halves meet down the cheek: compress_bust.py smooths a narrow band there.
    seam = { y: +((y0 - h.cy) * h.s).toFixed(3), x: +((fx - h.cx) * h.s + x).toFixed(3), z0: lift, z1: lift + ((h.eye + 40 - h.zc) * h.s), w: 3.5 };
  }
  return lines;
}

const [scans, what = "row", out, pngPre, views = "front,iso"] = process.argv.slice(2);
if (!scans) { console.error("usage: node build_busts.mjs <scans-dir> row|<id> <out> [png-prefix] [views]"); process.exit(2); }
const t0 = Date.now();
// Heads whose old herm left drapery or a back plate get the fitted envelope; the rest keep plain trims.
const envFor = (id) => (HEADS[id].fill || HEADS[id].plain ? null :
  envelope(readStl(join(scans, `${id}.stl`)), { ...HEADS[id], rLow: Math.min(HEADS[id].r, (BLOCK.at(-1)[1] / 2 - 1) / HEADS[id].s),
    yBack: (BLOCK.at(-1)[3] - 0.6) / HEADS[id].s }));
const sess = (await loadSculta()).createSession();
const ids = what === "row" ? (process.env.ONLY?.split(",") ?? Object.keys(HEADS)) : [what];
for (const id of ids) sess.insertAsset(`${id}.stl`, readFileSync(join(scans, `${id}.stl`)));
const code = [...PRELUDE];
if (what === "row") {
  const xs = ids.map((_, i) => i * 100);
  ids.forEach((id, i) => code.push(...headCode(id, "head_" + id.replace(/-/g, "_"), xs[i], HEADS[id].fill && measureFill(sess, id), envFor(id))));
  code.push(`_b = block_mesh()`, `_s = socle_mesh()`,
    `blocks = inst(_b, at=[${xs.map((x) => `(${x},0,0)`).join(",")}])`,
    `socles = inst(_s, at=[${xs.map((x) => `(${x},0,0)`).join(",")}])`);
} else {
  code.push(...headCode(what, "head", 0, HEADS[what].fill && measureFill(sess, what), envFor(what)), `block = block_mesh()`, `socle = socle_mesh()`);
}
const r = sess.eval(code.join("\n"), { strict: false });
console.log(r.text.split("\n").filter((l) => /^(OK|ERR|- |WARN)/.test(l)).map((l) => l.startsWith("WARN") ? l.split(" | ").join("\n  ") : l.slice(0, 220)).join("\n"));
const glb = what === "row" ? null : out;
const pre = what === "row" ? out : pngPre;
if (pre) for (const v of views.split(",")) writeFileSync(`${pre}-${v}.png`, sess.exportScenePngBytes(+(process.env.SIZE || 1200), v));
if (glb) {
  writeFileSync(glb, sess.exportSceneBytes("glb"));
  if (seam) writeFileSync(glb + ".seam.json", JSON.stringify(seam));
}
console.log("ms", Date.now() - t0);
