---
name: Science
when: physics, chemistry and biology: motion and forces, waves, fields and circuits, particles and reactions, living systems, and the relations measured in experiments.
---

A science picture shows what can't be seen in the lab: the path a ball takes moment by moment, a bead on a rope that only goes up and down while the wave runs past it or molecules speeding up as a gas warms. Draw the thing that happens, worked out from the real law, with units on everything a learner reads.

## A watch or hands-on

- **A watch** when the idea is a process in time to follow once: a wave travelling, a reaction using up its particles, a population growing. Let each scene's `t` stand for a stretch of real time, and work every position out of the law at that time, in one helper that `compute` and `draw` both use. Slow time down rather than skip parts, and say so in a line when the picture runs slower than life.
- **Hands-on** when the learner should find how one quantity depends on another: the angle that throws furthest, how the period of a pendulum depends on its length. Give them the quantity to change, and ask for a prediction first. To explore motion by hand, give the learner a time slider.

## The patterns

### Motion and forces

For velocity and acceleration, projectiles, Newton's laws, free-body diagrams, momentum and collisions, energy changing form.

- **Show** the object at equal steps of time as dots, so its spacing shows its speed, with velocity and force as arrows on it, named, and the path as a faint line.
- **Change** one cause: the angle, the mass, the force, the friction.
- **Ask** where it lands, which way the net force points, or which of two objects moves faster after a collision.
- **The mistake to make visible:** a force needed to keep something moving; the horizontal speed of a projectile slowing down; the heavier object falling faster.

### Waves and oscillations

For springs and pendulums, transverse and longitudinal waves, wavelength, frequency and speed, superposition, standing waves.

- **Show** the medium as a row of beads, one of them marked, with the wave's shape as a faint line through them; mark λ and the amplitude on the drawing. For an oscillator, its position next to the graph of position against time.
- **Change** the frequency, the amplitude, the length, or a second wave added to the first.
- **Ask** which way a bead moves next, or what happens to the wavelength when the frequency doubles.
- **The mistake to make visible:** the medium travelling with the wave; a bigger swing taking longer; two waves cancelling as if the energy were gone.

### Fields and circuits

For current, voltage and resistance, series and parallel circuits, electric and magnetic fields, potential.

- **Show** a circuit as a closed loop (`curve`, `closed: true`) with charges as dots spaced along it (`plot.along`), their speed showing the current, and the readings at each part as labels. A field on a canvas: its lines (`pen.fieldLines`) and thousands of specks drifting along it (`pen.swarm`), bright where it is strong.
- **Change** the voltage, a resistor, or a switch that adds a branch.
- **Ask** what a meter will read, or which bulb is brighter.
- **The mistake to make visible:** current used up by a bulb; the battery as a store of charge rather than of energy; resistors in parallel adding up.

### Particles

For states of matter, gas pressure and temperature, diffusion, concentration, rates of reaction, equilibrium.

- **Show** particles as dots in a box, moving with `plot.bounce`, their starting places from `plot.seeded`; colliding pairs, or new products, in another look with a label. A count or a concentration beside it.
- **Change** the temperature (the speed), the number of particles, or the size of the box.
- **Ask** what happens to the pressure, or which side ends up with more particles.
- **The mistake to make visible:** particles in a solid standing still; diffusion stopping once things are mixed; a reaction at equilibrium as a reaction that has stopped.

### Living systems

For populations and growth, feedback and homeostasis, osmosis, enzymes, inheritance as chance.

- **Show** the amounts that change over time as a graph drawn as it goes, beside a simple scene of what happens: cells dividing, water crossing a membrane.
- **Change** one condition: the food, the starting number, the concentration outside.
- **Ask** what the curve does next: keeps rising, levels off, or falls.
- **The mistake to make visible:** growth that never stops; water moving towards more water; an enzyme that works faster at any higher temperature.

### A measured relation

For the results of an experiment: Hooke's law, Ohm's law, rates against concentration, a straight line through measured points.

- **Show** the measured points as dots with the line of best fit, its gradient shown by a triangle and its meaning written beside it.
- **Change** which points are used, or add the outlier and see the line move.
- **Ask** what the gradient means, or what the line predicts beyond the data.
- **The mistake to make visible:** a line forced through the origin; a prediction far beyond the measured range; a gradient read without units.

## What must be worked out

- Use the real law and real constants (`g = 9.81 m/s²`), in SI units, and put the units in labels and the readout. Say in a line when a model is simplified, such as no air resistance.
- Positions in time come from the formula at that time, never from adding up small steps by hand.
- Numbers chosen to be friendly are fine; say so when they aren't real values.

## Three complete examples

A watch of a wave on a rope. Facts: "The wave moves at 2 m/s" and "Each bead is back where it started after one period".

```js
// A made-up wave: amplitude 1 m, wavelength 4 m, period 2 s.
const [A, lambda, T] = [1, 4, 2]
const height = (x, time) => A * Math.sin((2 * Math.PI * x) / lambda - (2 * Math.PI * time) / T)
const beads = Array.from({ length: 25 }, (_, i) => i * 0.5)
const marked = 3

visual({
  kind: 'watch',
  steps: [
    { say: 'A wave runs along the rope to the right, shown at half speed.', ms: 4000, hold: 600 },
    { say: 'Follow one bead: it only moves up and down.', ms: 4000, hold: 900 },
    { say: 'In one period the crest moves on by one wavelength, λ.', ms: 4000, hold: 2400 }
  ],
  // Each scene is one period.
  compute: (p, step) => ({ start: step * T, speed: lambda / T }),
  draw: (ui, s, p, step, t) => {
    const time = s.start + t * T
    const items = [
      { fn: (x) => height(x, time), from: 0, to: 12, look: 'faint' },
      { dots: beads.filter((x) => x !== marked).map((x) => [x, height(x, time)]), look: 'second' }
    ]
    if (step >= 1) {
      const path = Array.from({ length: 40 }, (_, k) => [
        marked,
        height(marked, s.start + (k / 39) * t * T)
      ])
      items.push({ curve: path, fade: true, opacity: step === 1 ? 1 : 0.4 })
    }
    if (step === 2) {
      const crest = 1 + lambda * t
      items.push(
        { line: [[1, -1.6], [1, 1.6]], look: 'faint', dash: true },
        { line: [[1, 1.55], [crest, 1.55]], label: t > 0.9 ? '\\lambda = 4 m' : '', labelAt: [3, 1.85] },
        { dot: [crest, A], r: 4 }
      )
    }
    items.push({ dot: [marked, height(marked, time)], label: step >= 1 ? 'this bead' : '' })
    ui.plane('rope', {
      x: [0, 12],
      y: [-2, 2.2],
      height: 200,
      labels: ['x (\\text{m})', 'y (\\text{m})'],
      items,
      alt: 'A wave on a rope of beads.'
    })
  },
  tests: [
    { fact: 'The wave moves at 2 m/s', run: (c) => c({}, 0).speed === 2 },
    {
      fact: 'Each bead is back where it started after one period',
      run: () => beads.every((x) => Math.abs(height(x, 0) - height(x, T)) < 1e-9)
    }
  ]
})
```

A hands-on projectile with a prediction. Facts: "At 45° and 20 m/s it lands 40.8 m away" and "It is in the air for 2.88 s".

```js
// No air resistance.
const g = 9.81
const flight = (deg, v) => {
  const a = (deg * Math.PI) / 180
  const [vx, vy] = [v * Math.cos(a), v * Math.sin(a)]
  const time = (2 * vy) / g
  return { vx, vy, time, range: vx * time, top: (vy * vy) / (2 * g) }
}

visual({
  params: {
    angle: { type: 'slider', label: 'Angle', min: 15, max: 75, step: 15, value: 30, format: (v) => v + '°' },
    speed: { type: 'slider', label: 'Speed', min: 10, max: 20, step: 5, value: 20, format: (v) => v + ' m/s' }
  },
  compute: (p) => {
    const f = flight(p.angle, p.speed)
    const marks = []
    for (let s = 0; s <= f.time; s += 0.25) marks.push([f.vx * s, f.vy * s - (g * s * s) / 2])
    return { ...f, marks }
  },
  draw: (ui, s, p) => {
    const path = motion.sample((x) => (x * s.vy) / s.vx - (g * x * x) / (2 * s.vx * s.vx), 0, s.range, 80)
    const items = [
      { angle: [0, 0], from: 0, to: (p.angle * Math.PI) / 180, r: 2.5, label: p.angle + '\\deg', look: 'second' },
      { vector: [s.vx * 0.3, s.vy * 0.3], label: 'v', look: 'second' }
    ]
    if (!ui.asking)
      items.push(
        { curve: path, look: 'faint' },
        { dots: s.marks, r: 3.5 },
        { dot: [s.range, 0], hollow: true, label: s.range.toFixed(1) + ' m' }
      )
    ui.plane('flight', {
      x: [0, 44],
      y: [0, 22],
      labels: ['x (\\text{m})', 'y (\\text{m})'],
      items,
      alt: `Thrown at ${p.angle}° and ${p.speed} m/s.`
    })
  },
  readout: (s) => [
    ['in the air', s.time.toFixed(2) + ' s'],
    ['lands at', s.range.toFixed(1) + ' m'],
    ['highest', s.top.toFixed(1) + ' m']
  ],
  ask: [
    {
      question: (s, p) =>
        `Thrown at ${p.angle}° and ${p.speed} m/s, how far away does it land, in metres?`,
      pick: { number: true, within: 1 },
      answer: (s) => Math.round(s.range * 10) / 10,
      why: 'It is in the air for 2v sin θ / g and moves across at v cos θ all that time.'
    }
  ],
  tests: [
    {
      fact: 'At 45° and 20 m/s it lands 40.8 m away',
      run: (c) => Math.abs(c({ angle: 45, speed: 20 }).range - 40.8) < 0.05
    },
    {
      fact: 'It is in the air for 2.88 s',
      run: (c) => Math.abs(c({ angle: 45, speed: 20 }).time - 2.88) < 0.005
    }
  ]
})
```

A watch on a canvas: specks drifting round two charges. Facts: "Between opposite charges the field points from + to −" and "Midway between two equal positive charges there is no field".

```js
const pair = (q) => [
  { at: [-1.5, 0], q: 1, label: '+q' },
  { at: [1.5, 0], q, label: q > 0 ? '+q' : '−q' }
]
const scenes = [pair(-1), pair(-1), pair(1)]

visual({
  kind: 'watch',
  steps: [
    { say: 'A positive and a negative charge. Each speck drifts along the field.', ms: 5000 },
    { say: 'The field is strongest, and the specks brightest, in the gap between them.', ms: 3500 },
    { say: 'Make the right one positive: the lines push apart and the middle goes still.', ms: 5000 }
  ],
  compute: (p, step) => ({ charges: scenes[step], field: show.charges(scenes[step]) }),
  draw: (ui, s, p, step, t) => {
    // In the last scene the right charge turns from − to + over the first part of it.
    const was = scenes[Math.max(0, step - 1)]
    const f = motion.span(t, 0, 0.6)
    const now = s.charges.map((c, i) => ({ ...c, q: motion.mix(was[i].q, c.q, f) }))
    const E = show.charges(now)
    ui.canvas('field', {
      x: [-4.2, 4.2],
      y: [-2.6, 2.6],
      alt: 'Field lines and drifting specks round two charges.',
      draw: (pen) => {
        pen.fieldLines(E, { charges: now })
        pen.swarm('specks', E, {
          from: now.filter((c) => c.q > 0).map((c) => c.at),
          into: now.filter((c) => c.q < 0).map((c) => c.at)
        })
        now.forEach((c) => pen.charge(c))
        pen.key()
      }
    })
  },
  tests: [
    {
      fact: 'Between opposite charges the field points from + to −',
      run: (c) => c({}, 0).field(0, 0)[0] > 0
    },
    {
      fact: 'Midway between two equal positive charges there is no field',
      run: (c) => Math.hypot(...c({}, 2).field(0, 0)) < 1e-12
    }
  ]
})
```
