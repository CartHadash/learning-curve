---
name: Maths
when: functions and graphs, vectors and matrices, geometry and trigonometry, complex numbers, calculus, sequences and series, probability and statistics.
---

A maths picture is worth making when the learner can watch the object itself do what the symbols say: the plane bending under a matrix, the rectangles thinning into an area, the point running round the circle while its shadow draws a sine wave. Find that motion first. A plain graph with a slider under it is the weak version of almost every idea here; ask what the graph is _of_, and draw that.

## A watch or hands-on

- **A watch** when the idea is one continuous change to follow from start to end: a transformation of the plane, one shape morphing into another, a curve drawn by circles, a limit being reached (2, 4, 8, 32 rectangles). Build it in layers, one thing moving at a time: first the setting, then the object, then the change, then what to notice. Keep where things started as a faint ghost.
- **Hands-on** when the learner should find a rule by trying values: what `a` does to a parabola, which angle has the largest sine, how the sum of rectangles depends on their number. Prefer dragging a point over a pair of sliders when the point is the idea (a vector's tip, a point on a circle): give it `drag`, and keep its sliders for the keyboard.

## The patterns

### A graph that answers back

For families of functions and what their numbers do: `y = a(x - h)^2 + k`, exponentials, logarithms, transformations of graphs, solving an equation where two graphs meet.

- **Show** the graph in the strong ink and the graph before the change as a faint ghost, with the special points as dots (roots, turning point, where two graphs meet) labelled with their coordinates.
- **Change** one number at a time, each with its own slider, and glide the curve between settings with `motion.play`.
- **Ask** where the turning point goes, or how many roots there are, before the curve moves.
- **The mistake to make visible:** `y = (x - 3)^2` moving left; a stretch taken for a shift; a root read where the graph only touches the axis.

### The plane under a map

For matrices as transformations, determinants, eigenvectors, rotations, and complex multiplication as turning and stretching. A complex function as a whole is coloured over the plane on a canvas (`pen.complex`): its zeros and poles are where every colour meets.

- **Show** the grid of the plane with `warp`, the two arrows `[1, 0]` and `[0, 1]` landing on the matrix's columns, and the unit square becoming a parallelogram whose area is the determinant. For an eigenvector, a few arrows of which only some keep their direction.
- **Change** the matrix's entries, or in a watch apply it from the identity with `motion.mix`.
- **Ask** where `[1, 0]` will land, whether the shape flips, or what the area becomes.
- **The mistake to make visible:** the columns read as rows; a determinant of 0 as "nothing happens" rather than the plane flattened onto a line; the order of two maps.

### Vectors and shapes

For adding and scaling vectors, components, the dot product as a shadow, angles, triangles, circle theorems, similar shapes, loci.

- **Show** the arrows tip to tail, the components as dashed lines, the angle with an `angle` mark, the lengths as labels on the drawing.
- **Change** a vector by dragging its tip, or an angle or a scale factor with a slider.
- **Ask** what the sum's components are, or which angle stays the same as a point moves round the circle.
- **The mistake to make visible:** adding lengths instead of arrows; a scalar product taken as an arrow; an angle measured from the wrong side.

### Change and area

For gradients, the derivative, limits, the area under a curve, Riemann sums, the fundamental theorem, series and their partial sums.

- **Show** the curve with the quantity on it: a secant becoming the tangent as the gap shrinks (`plot.tangent`), rectangles under it (`plot.riemann`) with the exact area as a faint shading behind, partial sums as dots closing in on a dashed line at the limit.
- **Change** the gap, the number of rectangles, the rule (left, middle, right), or the point where the tangent touches.
- **Ask** whether the sum is above or below the true area, or what the slope is at a given point.
- **The mistake to make visible:** more rectangles always meaning a bigger total; the gradient of a curve taken as one number; the area below the axis counted as positive.

### Turning

For the unit circle, radians, sine and cosine, polar curves, `e^{i\theta}`, simple harmonic motion, and the Fourier series of a shape.

- **Show** the point on the circle with its angle marked, and its height or its across as a dashed line that carries on into the graph of sine or cosine beside it. For a Fourier series, the chain of circles on a canvas (`pen.circles`), each in its own colour, over the faint target shape.
- **Change** the angle (drag the point round), or in a watch let it turn; add circles scene by scene.
- **Ask** the sign of `sin` and `cos` in a quarter, or what the next circle will fix.
- **The mistake to make visible:** degrees and radians mixed; sine as a length rather than a signed height; a few circles expected to give sharp corners.

### Chance and data

For probability, distributions, the spread of samples, the mean, the normal curve, regression.

- **Show** results as dots or bars that build up, the theoretical shape as a faint curve, and the mean as a line. Make outcomes with `plot.seeded`, never `Math.random`.
- **Change** the number of trials, a probability, or the sample size.
- **Ask** where the bars will pile up, or how the spread changes with more samples.
- **The mistake to make visible:** expecting a small sample to match the theory; a high bar read as "certain"; correlation read as cause.

## What must be worked out

- Every point comes from the real formula, through `plot`: `plot.apply` for a matrix, `plot.riemann` and `plot.integral` for areas, `plot.fourier` for circles. Never draw an approximate shape by hand where the maths gives the exact one.
- A surface `z = f(x, y)` or anything in space is drawn on a canvas with `pen.view`, turning slowly in a watch.
- Use friendly numbers: whole-number matrices, angles in nice fractions of `\pi`, functions whose special points fall on the grid.
- Write the lesson's notation on the drawing as labels, not in a legend.

## Three complete examples

A watch of a matrix bending the plane. Facts: "The matrix [[2, 1], [0, 1]] sends [1, 0] to [2, 0] and [0, 1] to [1, 1]" and "It doubles every area".

```js
const M = [
  [2, 1],
  [0, 1]
]
const I = [
  [1, 0],
  [0, 1]
]
const square = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1]
]

visual({
  kind: 'watch',
  steps: [
    { say: 'The plane, and the two arrows that hold it.', ms: 900 },
    { say: 'Apply the matrix: every line stays straight and evenly spaced.', ms: 3200 },
    { say: 'The arrows land on the columns, (2, 0) and (1, 1).', ms: 900, hold: 2000 },
    { say: 'The square of area 1 now has area 2: the determinant.', ms: 1200, hold: 2600 }
  ],
  compute: () => ({ i: plot.apply(M, [1, 0]), j: plot.apply(M, [0, 1]), area: plot.det(M) }),
  draw: (ui, s, p, step, t) => {
    const at = (scene) => (step > scene ? 1 : step < scene ? 0 : t)
    const m = motion.mix(I, M, motion.span(at(1), 0, 1))
    const shape = square.map((q) => plot.apply(m, q))
    const items = [
      { warp: m },
      { curve: shape, closed: true, fill: true, look: 'second', opacity: at(3) },
      { vector: plot.apply(m, [1, 0]), label: 'î', opacity: motion.span(at(0), 0, 1, 'out') },
      { vector: plot.apply(m, [0, 1]), label: 'ĵ', opacity: motion.span(at(0), 0, 1, 'out') }
    ]
    if (step >= 3) items.push({ text: 'area 2', at: [1.5, 0.45], opacity: at(3) })
    if (step >= 1) items.push({ curve: square, closed: true, look: 'faint', dash: true })
    ui.plane('map', {
      x: [-3, 4],
      y: [-2, 3],
      ticks: false,
      items,
      alt: 'The plane under the matrix [[2, 1], [0, 1]].'
    })
  },
  tests: [
    {
      fact: 'The matrix sends [1, 0] to [2, 0] and [0, 1] to [1, 1]',
      run: (c) => c({}).i.join() === '2,0' && c({}).j.join() === '1,1'
    },
    { fact: 'It doubles every area', run: (c) => c({}).area === 2 }
  ]
})
```

A watch on a canvas: turning circles draw a cat. Fact: "The circles come largest first".

```js
const cat = show.outline(
  'M62 46 L56 14 L78 34 Q88 30 98 34 L108 14 L110 46 C116 60 112 76 100 84 C118 94 132 114 136 140 C140 162 138 176 130 186 C152 190 172 184 178 168 C182 156 176 146 166 148 C174 154 172 166 162 172 C152 180 138 196 118 196 L66 196 C56 196 54 188 62 184 C64 160 66 120 74 94 C60 88 52 72 56 58 Z'
)
const all = plot.fourier(cat, 256).filter((c) => c.freq !== 0)
const counts = [5, 20, 80]

visual({
  kind: 'watch',
  steps: [
    { say: 'Five circles, each turning at its own speed, give only a rough blob.', ms: 4200 },
    { say: 'Twenty circles: the ears and the tail appear.', ms: 4200 },
    { say: 'Eighty circles trace the whole cat.', ms: 6500, hold: 2200 }
  ],
  compute: (p, step) => ({ terms: all.slice(0, counts[step]) }),
  draw: (ui, s, p, step, t) =>
    ui.canvas('cat', {
      fit: cat,
      alt: `${s.terms.length} turning circles drawing the outline of a sitting cat.`,
      draw: (pen) => {
        pen.line(cat, { closed: true, dash: true, color: 'faint', width: 1 })
        pen.circles(s.terms, t)
        pen.text(`${s.terms.length} circles`, [pen.x[1], pen.y[0]], {
          align: 'right',
          color: 'muted',
          size: 12
        })
      }
    }),
  tests: [
    {
      fact: 'The circles come largest first',
      run: (c) => c({}, 2).terms.every((x, i, a) => i === 0 || a[i - 1].r >= x.r)
    }
  ]
})
```

A still on a canvas: the colours of a complex function. Facts: "f(2) = 7/4" and "f has zeros at the three cube roots of 1 and a double pole at 0".

```js
const f = show.complex('(z^3 - 1) / z^2')
const w = [-0.5, Math.sqrt(3) / 2]
const marks = [
  { at: [1, 0], label: '1' },
  { at: w, label: 'ω' },
  { at: [w[0], -w[1]], label: 'ω²' },
  { at: [0, 0], label: 'pole of order 2' }
]

visual({
  compute: () => ({ marks: marks.map((m) => ({ ...m, order: show.winding(f, m.at) })) }),
  draw: (ui, s) =>
    ui.canvas('colours', {
      x: [-2.4, 2.4],
      y: [-1.6, 1.6],
      alt: 'The plane coloured by the angle of (z³ − 1)/z²: all colours meet at the three cube roots of 1, and twice round at the pole at 0.',
      draw: (pen) => {
        pen.complex(f).axes({ color: 'white', i: true })
        for (const m of s.marks) {
          pen.mark(m.at, m.order > 0 ? 'ring' : 'cross', { color: 'white' })
          pen.text(m.label, m.at, { dx: 12, dy: -14, align: 'left', color: 'white', halo: '#0009' })
        }
        pen.key({ wheel: true, marks: [{ label: 'zero' }, { mark: 'cross', label: 'pole' }] })
        pen.text('f(z) = (z³ − 1) / z²', [pen.x[0], pen.y[0]], {
          align: 'left',
          italic: true,
          serif: true,
          size: 16,
          box: true
        })
      }
    }),
  tests: [
    {
      fact: 'f(2) = 7/4',
      run: () => Math.abs(f([2, 0])[0] - 1.75) < 1e-9 && Math.abs(f([2, 0])[1]) < 1e-9
    },
    {
      fact: 'f has zeros at the three cube roots of 1 and a double pole at 0',
      run: (c) => c({}).marks.map((m) => m.order).join() === '1,1,1,-2'
    }
  ]
})
```
