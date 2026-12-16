# The parts

```js
visual({
  params: {
    start: { type: 'slider', label: 'Start', min: 0, max: 5, step: 1, value: 1 },
    copy: { type: 'switch', label: 'Copy first', value: false },
    axis: {
      type: 'choice',
      label: 'Axis',
      options: [
        [0, 'rows'],
        [1, 'columns']
      ],
      value: 0
    }
  },
  steps: [{ say: 'One short sentence.', set: { start: 2 } }],
  compute: (p, step) => ({/* everything the picture needs */}),
  draw: (ui, state, p, step, t) => {
    /* the calls below */
  },
  readout: (state) => [['shape', '(2, 3)']],
  ask: [
    {
      question: 'Which cells?',
      pick: { grid: 'a' },
      answer: (state) => state.cells,
      why: 'One short reason.'
    }
  ],
  tests: [
    { fact: 'the fact as it was given', run: (compute) => compute({ start: 1 }).cells.length === 6 }
  ]
})
```

Only `compute`, `draw` and `tests` are required. Text between `backticks` is shown as code in every label, step, question and caption.

- **params**: the controls. `p` holds their values by name. A slider may have `format: (v) => text`. A choice takes `[value, label]` pairs or plain values.
- **steps**: Back, Next and Play appear by themselves. `set` moves controls at that step. `step` counts from 0. `steps` may also be a function of `p` that returns the list, for a run whose length depends on the input: work the whole run out once in a helper, and use it in both `steps` and `compute`.
- **group**, on any control, names the set it belongs to, such as `group: 'Matrix'`. Controls sharing a group sit together under that name; the rest come first, unnamed. Group them when there are more than two and they fall into sets.
- **compute(p, step)**: returns `state`. In `tests`, `compute({ start: 1 }, 2)` fills in the controls you leave out, and the step is 0 if you leave it out.
- **draw**: runs after every change, and in a watch on every frame. `t` is how far the scene has got, from 0 to 1; in a hands-on visual it is always 1. Call the parts in the order they should appear. Each has an id of its own; keep the same id for the same thing, and don't call one to make it disappear.
- **readout**: small results under the picture. It is hidden while a question is open.
- **layout: 'side'** (next to `params`) puts parts beside each other where there is room.

The app lays it out: the step line and the question at the top, the picture in the middle, and every control in one tray under it with the readout at its foot. Over the whole window the picture grows to fill it and the controls stand in a column beside it.

## What `ui` can draw

- `ui.grid(id, { values, rows, cols, on, second, faint, caption })`: cells, for lists, arrays, tables and stacks. `values` is a list of rows, so a plain list is `[[1, 2, 3]]`. Index numbers appear by themselves; give `rows` or `cols` for names, or `[]` for none. `on`, `second` and `faint` are lists of `[row, column]`: the main highlight, a dashed second one, and cells that don't matter now.
- `ui.code(id, { lines, current, vars, changed, output })`: code with the running line marked. `current` counts from 1. `vars` is `[[name, value]]`, already as text the way the language would print it; `changed` is a list of names; `output` is a list of printed lines. Pass an empty list to keep a place for variables or output that come later.
- `ui.nodes(id, { layout, nodes, links })`: boxes joined by arrows. A node is `{ id, label, note, on, faint }`; a link is `{ from, to, label, on, arrow }`, with `arrow: false` for a plain line. Layouts: `'row'` for a list, `'tree'`, `'layers'` from top to bottom for a flow or a graph, `'across'` for names on the left pointing at values on the right, and `'free'` with `at: [x, y]` from 0 to 1 on each node.
- `ui.text(id, text)`: a sentence that depends on the state.
- `ui.plane(id, {...})` and `ui.scene(id, {...})`: maths and science pictures, described under Planes and scenes below.
- `ui.box(id, (element, state) => {})`: an empty element for a drawing of your own, when no part fits. Inline SVG is best: give it a `viewBox` about 360 wide, `width="100%"`, `role="img"` and an `aria-label`, and text of `font-size` 14. Don't give it a width or height of your own: the app centres it and sizes it to the room, at most 560 by 400 pixels in the lesson and as large as the window allows over the whole window. Leave room for labels at the edges: whatever sticks out of the `viewBox` is cut off, and the check reports it. Set `element.innerHTML` again on each call, or keep your own elements inside it.

## Planes and scenes

`ui.plane(id, { x, y, items })` draws in the picture's own units, with `y` going up: axes through the origin, ticks with numbers and a faint grid. `ui.scene(id, { x, y, items })` is the same without axes or grid, for a pendulum, a circuit, a box of particles. Both are sized and centred like a drawing of your own, keep every word inside their edge, and draw only what is in range.

- `x` and `y`: the ranges in view, such as `x: [-4, 4]`. A plane shows `[-5, 5]` by `[-3, 3]` if left out, a scene `[0, 10]` by `[0, 6]`.
- A scene always keeps one unit the same length both ways, so circles stay round and angles true, and so does a plane with circles, angles, vectors or a bent grid, or whose ranges give a drawing between about 120 and 400 pixels high. A drawing that would be taller gets narrower instead. Only a plain graph is stretched: 220 high, or beside another picture (`layout: 'side'`) as high as that picture, and with the same `y` range its heights line up with it, so a dashed line carried across meets the graph. `equal: true` keeps the units equal anyway; `height` sets the height in pixels.
- `labels: ['x', 'y']` names the axes; `step: [1, 0.5]` sets the distance between ticks; `pi: true` marks `x` in halves of π, for angles and waves; `ticks: false` and `grid: false` leave them out.
- `alt`: one sentence saying what the picture shows now, for a screen reader.
- `items`: what is drawn, in order. Bent grids and areas always sit behind, and words in front.

Items, with points as `[x, y]` in the picture's units:

- `{ fn: (x) => y, from, to }`: the graph of a function, broken where it has no value or leaps away, as `1 / x` does at 0.
- `{ curve: points, closed, smooth, fill, fade }`: a line through points. `fill: true` shades a closed shape; `fade: true` makes it a trace, faint at its oldest end, for the path of something moving.
- `{ line: [p, q], through }`: a segment, or with `through: true` the whole line through both points. A tangent is `{ line: plot.tangent(f, x), through: true }`.
- `{ vector: tip, from }`: an arrow, from the origin if `from` is left out.
- `{ dot: p, hollow, r, drag: ['px', 'py'] }`: a point. `drag` names two sliders that the learner moves by dragging the point (use `null` for a direction it must not move in); the sliders stay as the keyboard's way to move it, and keep their steps and ends.
- `{ dots: points, r }`: many small points: particles, charges, samples.
- `{ area: (x) => y, from, to, base }`: the region between the function and `base`, a number (0 if left out) or another function.
- `{ bars: [[x0, x1, height]], base }`: rectangles standing on `base`: Riemann sums, histograms.
- `{ circle: centre, r, fill }` and `{ angle: vertex, from, to, r }`: a circle, and an arc marking an angle, in radians anticlockwise from the direction of `x`.
- `{ spring: [p, q], coils }`: a spring between two points, stretched or squeezed to fit.
- `{ warp: map, step }`: the plane's grid after a map, its lines through the origin stronger. `map` is a matrix `[[a, b], [c, d]]`, which sends `[1, 0]` to `[a, c]` and `[0, 1]` to `[b, d]`, or a function from a point to a point, for a map that bends lines. To watch the plane change, warp by `motion.mix([[1, 0], [0, 1]], m, t)`.
- `{ text: 'words', at, anchor, size }`: words at a point.

Any item may also have `label` (a name drawn next to it; `labelAt: [x, y]` puts it somewhere else), `look`, `dash: true` and `opacity` from 0 to 1, which fades it in or out in a watch.

**Looks.** The picture is ink, as the app is. `'main'`, the strong ink and the default, is for the one thing the idea is about; `'second'` for what supports it; `'faint'` for a ghost of how it was, a guide or a target; `'text'` for words. Use `'good'` and `'bad'` only when the difference means something, such as positive and negative area, gain and loss, attraction and repulsion, and say it in a label too. Two things of the same weight are told apart by their labels and `dash`, not by colour.

**Maths in words.** Labels, `text` items and axis names are read as maths: `x^2`, `a_{n+1}`, `e^{-x}`, `\pi r^2`, `\Delta x \to 0`, `\theta`, `\omega`, `\lambda`, `\cdot`, `\times`, `\le`, `\approx`, `\sqrt`, `\int`. Single letters lean as variables do, while words such as `sin`, units after a number (`4 m`, `9.81 m/s^2`) and `\text{...}` stay upright, so an axis is `'t (\text{s})'`; `-` becomes a real minus. In a script the backslash is doubled: `label: '\\theta'`. There is no LaTeX beyond this: write `(a + b)/2` rather than a fraction.

## Maths helpers

`plot` has the maths that rich pictures keep needing. Points and complex numbers are `[x, y]`, matrices `[[a, b], [c, d]]`, angles in radians.

- `plot.apply(m, p)` and `plot.det(m)`: a matrix on a point, and the factor it scales areas by.
- `plot.turn(p, angle, about)`, `plot.polar(r, angle)` and `plot.cmul(a, b)`: turning a point, a point from its length and angle, and multiplying complex numbers (`[0, 1]` is `i`).
- `plot.slope(f, x)` and `plot.tangent(f, x)`: the slope of `f` at `x`, and two points on its tangent there.
- `plot.riemann(f, a, b, n, rule)` gives `{ bars, sum }`: `n` rectangles from `a` to `b`, each as high as `f` at its `'left'` edge, `'right'` edge or `'mid'`dle (the default). `bars` goes straight into a bars item. `plot.integral(f, a, b)` is the exact area for comparison.
- `plot.fourier(points, n)` gives the `n` largest circles, `{ freq, r, phase }`, that draw a closed path when each turns at its own speed; `plot.epicycles(circles, t)` gives the chain of their centres at `t` (from 0 to 1 is one turn), the last point being the tip that draws. Spread the path's points evenly first with `motion.resample(points, 128, true)`.
- `plot.along(points, f, closed)`: the point a fraction `f` of the way along a line: a charge going round a circuit, a car on a road.
- `plot.regular(n, r, centre)` and `plot.ring(centre, r)`: a regular shape and a circle as points, for morphing one into the other.
- `plot.seeded(seed)`: a source of numbers from 0 up to 1 that is the same every time, for scattering particles (a page may use no other random numbers).
- `plot.bounce(x0, v, lo, hi, t)`: where something starting at `x0` with speed `v` is after time `t`, bouncing between `lo` and `hi`: one coordinate of a particle in a box.

## A canvas: rich pictures in colour

`ui.canvas(id, { x, y, alt, draw: (pen) => {} })` is for the idea that lives in colour, light or thousands of moving things: a field shown by drifting specks, a function coloured over the plane, circles turning to draw an outline, a surface in space. Anything a plane or a scene draws well stays on them. The canvas is sized like a drawing, keeps one unit the same length both ways, and its words and lines grow with the window. Instead of `x` and `y`, `fit: points` sets ranges that hold those points with room round them (`room: 0.14` of their size).

`draw` gets a pen that draws in the picture's units, `y` up, in the order you call it. It knows `pen.t` and `pen.step` (the watch's), `pen.x` and `pen.y` (the ranges), `pen.dark`, `pen.reduced` and `pen.at(p)`, a point's place in pixels. Styles: `color` is a place on the colour wheel from 0 to 1 (0.08 gold, 0.35 green, 0.6 blue, 0.9 rose) or one of `'text'`, `'muted'`, `'faint'`, `'white'`; `width` in pixels, `alpha`, `dash: true`, `glow: true` or a number, `fill: true`. `pen.hue(f, alpha)` and `pen.heat(v, alpha)` give a colour round the wheel, and one on the strip from low (0) to high (1).

- `pen.line(points, style)` (with `closed`), `pen.circle(centre, r, style)`, `pen.arrow(from, to, style)`, `pen.dot(p, { r, ring })`, `pen.dots(points, { r })`, `pen.mark(p, 'ring' | 'cross' | 'dot', style)`.
- `pen.text(words, p, { size, color, align, dx, dy, box, italic, serif })`: kept inside the edge and moved off words already drawn; `dx` and `dy` shift it in pixels, `box: true` sets it on a soft panel.
- `pen.trail(points, { color, fade })`: where something has been, its newest end glowing and its oldest fading (`fade: false` keeps it all).
- `pen.axes({ color, i })`: axes and ticks; `i: true` counts the upright one in `i`.
- `pen.key({ title, from, to })`: the strip from low to high in a corner, saying what the colours measure; `{ wheel: true }` for the angle of a complex map; `marks: [{ mark: 'cross', label }]` explains marks.
- `pen.fieldLines(field, { charges, from, color, arrows })`: lines along any field `(x, y) => [u, v]`, coloured by its strength, out of positive charges and into negative ones, or both ways from the points `from`.
- `pen.swarm(name, field, { count, from, into, speed })`: thousands of specks (3000 if left out) carried by any velocity field, faint where it is weak and bright where it is strong, with trails that fade; new ones also appear near the points `from` and vanish at `into`. It keeps its specks under its name from frame to frame and in a hands-on picture drifts by itself.
- `pen.heatmap((x, y) => value, { from, to, alpha })` and `pen.complex(f)`: every point coloured, by a value on the strip, or by the angle of a complex `f([x, y])`, with bands for its size, zeros dark and poles white.
- `pen.charge({ at, q, label })`: a point charge, glowing, with its sign.
- `pen.circles(terms, t)`: the chain of circles from `plot.fourier` turning, each a colour of its own, the tip drawing its line; gives the tip.
- `pen.view({ turn, tilt, size })`: a view into space, `[x, y, z]` with `z` up, turned and tilted, far things fainter. It has `line`, `arrow`, `dots`, `text`, `axes(length, names)` and `surface((x, y) => z, { x, y, n })`, the surface tiled and coloured by height.

`show` has the helpers they need: `show.charges(list)` is the field of point charges `{ at, q }`, `show.complex('(z^3 - 1) / z^2')` reads a complex function from text (`z`, `i`, `pi`, `e`, `+ - * / ^`, `exp`, `log`, `sqrt`, `sin`, `cos`, `tan`, `sinh`, `cosh`, `tanh`, `conj`), `show.winding(f, p)` is the order of a zero of `f` at `p` (a pole's is negative, 0 for neither), and `show.outline(pathOrPoints)` turns any closed outline, points or an SVG path, into 256 even points centred on the origin, ready for `plot.fourier`.

**Size.** The blocks do the drawing: your script works out the numbers in `compute`, picks the blocks, and writes the words. A canvas picture takes about 1,500 to 4,000 characters, two or three times a plain one; never draw point by point, run a loop of your own or use the canvas's own commands. A watch on a canvas may have `loop: true` to go round again after its last scene, for a motion with no end (a field, a turning surface). Complete examples are in the skills.

## Asking

A question holds its answer back until the learner gets it right or asks to see it: the grid it picks from doesn't show `on` and `second`, and the readout is hidden. Hide anything else that would give it away with `if (!ui.asking)`, such as the result drawn next to the original. After that they explore freely and can press Predict again.

- `at`: the step the question belongs to. Leave it out in a visual without steps.
- `question` and `why` may be functions of `(state, p)`, so they fit what the controls say now.
- `pick` is `{ grid: id }` with a list of cells as the answer, `{ choice: ['30', '40'] }` with the place of the right one, counting from 0, or `{ number: true, within: 0.01 }` with a number.
- One question at a time: at each step, the first that fits is asked.

```js
// A hands-on picture, complete: a Riemann sum with a prediction. Facts: "With 4 rectangles at their left edges the total is 5.953125" and "The exact area from 0 to 3 is 7.5".
const f = (x) => (x * x) / 2 + 1
const exact = plot.integral(f, 0, 3)

visual({
  params: {
    n: { type: 'slider', label: 'Rectangles', min: 1, max: 40, value: 4 },
    rule: {
      type: 'choice',
      label: 'Height from',
      options: [
        ['left', 'left edge'],
        ['mid', 'middle'],
        ['right', 'right edge']
      ],
      value: 'left'
    }
  },
  compute: (p) => {
    const { bars, sum } = plot.riemann(f, 0, 3, p.n, p.rule)
    const gap = sum - exact
    return { bars, sum, gap, side: Math.abs(gap) < 1e-9 ? 2 : gap > 0 ? 0 : 1 }
  },
  draw: (ui, s) => {
    ui.plane('area', {
      x: [0, 3.4],
      y: [0, 6],
      labels: ['x', 'y'],
      items: [
        { area: f, from: 0, to: 3, look: 'faint' },
        { bars: s.bars, look: 'second' },
        { fn: f, label: 'y = x^2/2 + 1' }
      ],
      alt: `${s.bars.length} rectangles under y = x²/2 + 1 from 0 to 3.`
    })
  },
  readout: (s) => [
    ['rectangles', s.sum.toFixed(3)],
    ['exact area', exact.toFixed(3)]
  ],
  ask: [
    {
      question: (s) =>
        `With ${s.bars.length} rectangles, is their total more or less than the area under the curve?`,
      pick: { choice: ['more', 'less', 'the same'] },
      answer: (s) => s.side,
      why: 'Where the curve rises, a left edge is too low and a right edge too high; in the middle, a curve that bends upwards loses a little more than it gains.'
    }
  ],
  tests: [
    {
      fact: 'With 4 rectangles at their left edges the total is 5.953125',
      run: (c) => Math.abs(c({ n: 4, rule: 'left' }).sum - 5.953125) < 1e-9
    },
    { fact: 'The exact area from 0 to 3 is 7.5', run: () => Math.abs(exact - 7.5) < 1e-9 }
  ]
})
```

## A watch

```js
visual({
  kind: 'watch',
  steps: [{ say: 'One short sentence.', ms: 2400, hold: 1200 }],
  compute,
  draw
})
```

`steps` are its scenes, played in order. `ms` is how long a scene's motion takes (2400 if left out, at most 20000), and `hold` how long it stays still afterwards so its line can be read (1200 if left out). Leave out `params` and `ask`. Draw each frame from `step` and `t`: scenes before this one are finished, later ones haven't begun. What shows at the first scene with `t` at 0 is the picture before it starts, so make it the starting picture rather than an empty one. With Reduce Motion each scene is shown at its end (`t` is 1), with a calm fade between scenes; the picture must say everything there too.

## Motion

`motion` has small tools for smooth pictures. Points are `[x, y]`.

- `motion.span(t, from, to, ease)`: how far one part of a scene has got, from 0 to 1. It is 0 until `from`, 1 after `to`, and eased between. Run moves in turn with spans, such as `span(t, 0, 0.5)` and then `span(t, 0.5, 1)`; overlap them a little for a smoother hand-over.
- `motion.ease`: `linear`, `in`, `out` and `inOut`, each a function of `t`. Use `inOut` (the default) for something moving across the picture, `out` for something arriving, and `linear` for a steady trace or a clock.
- `motion.mix(a, b, t)`: the way from `a` to `b`: numbers, points, lists such as matrices, and objects of numbers alike. Words and switches change at the middle.
- `motion.trace(points, t, closed)`: the first part of a line, its tip exactly at `t`, for a curve that draws itself or a path being followed.
- `motion.morph(from, to, t, closed)`: one shape turning into another, as points. The two may have different numbers of points; with `closed` true, a closed shape doesn't twist on its way.
- `motion.resample(points, n, closed)` spreads `n` points evenly along a line; `motion.length(points, closed)` measures it.
- `motion.sample(f, a, b, n)`: the points of `y = f(x)` from `a` to `b`, leaving out where `f` has no value.
- `motion.path(points, closed)` and `motion.smooth(points, closed)`: an SVG path's `d` through the points, straight or along a smooth curve. Turn a point from the maths into the drawing's pixels before you pass it in.
- `motion.play(name, ms, (t) => {}, ease)`: in a hands-on visual, glides a drawing of your own from the last setting to the new one over `ms` (about 300 to 600), calling the function on each frame. A new play with the same name stops the old one. Keep the last state you drew in a variable outside `draw`, and mix from it.
- `motion.reduced`: true when the learner asked for less motion. `play` then draws the end at once.

```js
// A watch, complete: adding two vectors tip to tail.
const u = [3, 1]
const v = [1, 2]
const add = (a, b) => [a[0] + b[0], a[1] + b[1]]

visual({
  kind: 'watch',
  steps: [
    { say: 'Start at the origin and walk along `u`.', ms: 1600 },
    { say: 'From the tip of `u`, walk along `v`.', ms: 1600 },
    {
      say: 'The sum goes straight from the start to where you ended: `u + v`.',
      ms: 1400,
      hold: 2400
    }
  ],
  compute: () => ({ sum: add(u, v) }),
  draw: (ui, s, p, step, t) => {
    // Earlier scenes are finished, later ones haven't begun.
    const done = (scene) => (step > scene ? 1 : step < scene ? 0 : motion.span(t, 0, 1))
    const [a, b, c] = [done(0), done(1), done(2)]
    const items = [{ vector: motion.mix([0, 0], u, a), label: 'u', look: 'second' }]
    if (b > 0) items.push({ vector: motion.mix(u, s.sum, b), from: u, label: 'v', look: 'second' })
    if (c > 0) items.push({ vector: motion.mix([0, 0], s.sum, c), label: 'u + v' })
    ui.plane('walk', {
      x: [-1, 5],
      y: [-1, 4],
      alt: `u is (${u}), v is (${v}); together they reach (${s.sum}).`,
      items
    })
  },
  tests: [{ fact: '(3, 1) + (1, 2) = (4, 3)', run: (compute) => compute({}).sum.join() === '4,3' }]
})
```
