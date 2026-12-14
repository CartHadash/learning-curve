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
  draw: (ui, state, p, step) => {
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
- **compute(p, step)**: returns `state`. In `tests`, `compute({ start: 1 }, 2)` fills in the controls you leave out, and the step is 0 if you leave it out.
- **draw**: runs after every change. Call the parts in the order they should appear. Each has an id of its own; keep the same id for the same thing, and don't call one to make it disappear.
- **readout**: small results under the picture. It is hidden while a question is open.
- **layout: 'side'** (next to `params`) puts parts beside each other where there is room.

## What `ui` can draw

- `ui.grid(id, { values, rows, cols, on, second, faint, caption })`: cells, for lists, arrays, tables and stacks. `values` is a list of rows, so a plain list is `[[1, 2, 3]]`. Index numbers appear by themselves; give `rows` or `cols` for names, or `[]` for none. `on`, `second` and `faint` are lists of `[row, column]`: the main highlight, a dashed second one, and cells that don't matter now.
- `ui.code(id, { lines, current, vars, changed, output })`: code with the running line marked. `current` counts from 1. `vars` is `[[name, value]]`, already as text the way the language would print it; `changed` is a list of names; `output` is a list of printed lines. Pass an empty list to keep a place for variables or output that come later.
- `ui.nodes(id, { layout, nodes, links })`: boxes joined by arrows. A node is `{ id, label, note, on, faint }`; a link is `{ from, to, label, on, arrow }`, with `arrow: false` for a plain line. Layouts: `'row'` for a list, `'tree'`, `'layers'` from top to bottom for a flow or a graph, `'across'` for names on the left pointing at values on the right, and `'free'` with `at: [x, y]` from 0 to 1 on each node.
- `ui.text(id, text)`: a sentence that depends on the state.
- `ui.box(id, (element, state) => {})`: an empty element for a drawing of your own, when no part above fits. Inline SVG is best: give it a `viewBox` about 360 wide, `width="100%"`, `style="max-width: 460px"`, `role="img"` and an `aria-label`, and text of `font-size` 14, so it reads well at every width. Leave room for labels at the edges: whatever sticks out of the `viewBox` is cut off, and the check reports it. Set `element.innerHTML` again on each call, or keep your own elements inside it.

## Asking

A question holds its answer back until the learner gets it right or asks to see it: the grid it picks from doesn't show `on` and `second`, and the readout is hidden. Hide anything else that would give it away with `if (!ui.asking)`, such as the result drawn next to the original. After that they explore freely and can press Predict again.

- `at`: the step the question belongs to. Leave it out in a visual without steps.
- `question` and `why` may be functions of `(state, p)`, so they fit what the controls say now.
- `pick` is `{ grid: id }` with a list of cells as the answer, `{ choice: ['30', '40'] }` with the place of the right one, counting from 0, or `{ number: true, within: 0.01 }` with a number.
- One question at a time: at each step, the first that fits is asked.
