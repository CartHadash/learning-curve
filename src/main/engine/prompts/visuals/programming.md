---
name: Programming
when: code, data structures, algorithms, arrays or tables, or what a program does in memory.
---

Show what the program really does: the line that runs, the values it changes, the cells or links it touches. Behind every line of code there is a picture the learner should end up carrying in their head. Find that picture first, then pick the pattern that draws it.

## Choosing a pattern

Ask what changes when the code runs.

- The code picks or combines **cells**: a grid.
- **Control** moves from line to line: a run.
- Several **names** lead to one value: names and values.
- The data hangs together by **links**: a linked structure.
- The same small move **repeats** until something is found or sorted: an algorithm in steps.
- The question is **how much work** there is: growth.

Use one pattern. Two belong together only when each explains the other, such as a run beside its call stack.

## The patterns

### A grid

For lists, strings, 2D arrays and tables: indexing, slicing, masks, reshaping, adding along an axis, stretching shapes to fit, filtering rows, grouping, joining two tables.

- **Show** the data with its index numbers, the code that acts on it, and the result as a second grid with its own index numbers, since those start again from 0.
- **Change** the numbers in the code: start, stop, step, axis, the filter's limit.
- **Ask** which cells the expression picks, by picking them in the grid, or what shape comes out.
- **The mistake to make visible:** the stop is left out; row comes before column; `a[1]` and `a[1:2]` give different shapes; a mask keeps the order of the data; a join repeats a row that matches twice.

### A run

For anything where the order matters: loops, branches, calls, exceptions, recursion.

- **Show** the code with the running line, the variables after it has run, and what has been printed. For calls, add the stack as a one-column grid with the newest call on top.
- **Work out** the whole run once in a helper that returns a list of moments, each with its line, variables, output and one sentence. Use that list in both `steps` and `compute`. Follow the language's own rules for what a line does.
- **Change** the input, so the learner can see a run of another length, or one that never enters the loop.
- **Ask** what a variable holds after a certain line, or which line runs next, at the step just before it shows.
- **The mistake to make visible:** the loop's last value; a condition checked before the body and not during it; every call having its own variables; the work a recursive call leaves waiting until the inner one returns.

### Names and values

For references, views and copies, arguments passed to a function, and changing something shared.

- **Show** names on the left, values on the right, an arrow from each name to what it holds (`layout: 'across'`), and the line that just ran.
- **Change** one thing: copy or don't copy, reassign or change in place.
- **Ask** what the other name sees after the change.
- **The mistake to make visible:** `b = a` makes a second arrow, not a second list; reassigning moves an arrow, while changing in place alters the value for every arrow that points to it.

### A linked structure

For stacks, queues, linked lists, trees, graphs and hash tables.

- **Show** the nodes and links, the node being worked on, and the operation in words. A stack or a queue is clearer as a grid. A hash table is a grid of buckets with the working out of the key beside it.
- **Change** the value that goes in or comes out, or the order of insertion.
- **Ask** where the new value goes, or which link has to change first.
- **The mistake to make visible:** changing a link before saving where it led; a tree built from sorted data becoming a line; two keys in one bucket.

### An algorithm in steps

For searching, sorting, traversals and shortest paths.

- **Show** the data, what has been settled so far (`faint` for what is ruled out), the items being compared, and a running count.
- **Change** the input, with one ordinary case and one awkward one: already sorted, not found, all equal.
- **Ask** for the next comparison, the next node visited, or what is left after this step.
- **The mistake to make visible:** what stays true after every step, such as "everything left of here is smaller". Say it in the step's line.

### Growth

For comparing how the work grows with the input.

- **Show** the count of real operations for two ways of doing the job, side by side, for the same input size. Count them by running both, never from a formula alone.
- **Change** the size, in doublings.
- **Ask** what happens to the count when the input doubles.
- **The mistake to make visible:** for small inputs the slower way can look just as good.

## What must be worked out

- Cells, shapes and values come from applying the code's rule to the data, never from a typed-in answer. Write small helpers that do what the language does, including its edges: a stop past the end, a negative index, an empty result, whole-number division.
- A result can be empty. Show that in words instead of drawing nothing.
- Write values the way the language prints them: `True`, `None`, `'text'`, `(2, 3)`, `2.0`.
- Choose data in which every value is different, so the learner can see where each one went.

## A complete example

Asked for: let the learner move the four numbers of a 2D slice and predict which cells it picks. Facts: "`a[1:3, 2:5]` has shape `(2, 3)`" and "`a[1:3, 2:5]` starts with 8 and ends with 16".

```js
const ROWS = 4
const COLS = 6
const a = Array.from({ length: ROWS }, (_, r) =>
  Array.from({ length: COLS }, (_, c) => r * COLS + c)
)
// The rule itself: start is in, stop is out, and a stop before the start gives nothing.
const range = (start, stop) =>
  Array.from({ length: Math.max(0, stop - start) }, (_, i) => start + i)

visual({
  params: {
    r0: { type: 'slider', label: 'Row start', min: 0, max: ROWS, value: 1 },
    r1: { type: 'slider', label: 'Row stop', min: 0, max: ROWS, value: 3 },
    c0: { type: 'slider', label: 'Column start', min: 0, max: COLS, value: 2 },
    c1: { type: 'slider', label: 'Column stop', min: 0, max: COLS, value: 5 }
  },
  compute: (p) => {
    const rows = range(p.r0, p.r1)
    const cols = range(p.c0, p.c1)
    return {
      code: `a[${p.r0}:${p.r1}, ${p.c0}:${p.c1}]`,
      cells: rows.flatMap((r) => cols.map((c) => [r, c])),
      cut: cols.length ? rows.map((r) => cols.map((c) => a[r][c])) : [],
      shape: `(${rows.length}, ${cols.length})`
    }
  },
  draw: (ui, s) => {
    ui.grid('a', { values: a, on: s.cells, caption: 'The array `a`' })
    if (ui.asking) return
    if (s.cut.length)
      ui.grid('cut', { values: s.cut, caption: `\`${s.code}\`, with index numbers of its own` })
    else ui.text('empty', `\`${s.code}\` is empty: the stop has to be past the start.`)
  },
  readout: (s) => [['shape', s.shape]],
  ask: [
    {
      question: (s) => `Which cells does \`${s.code}\` pick?`,
      pick: { grid: 'a' },
      answer: (s) => s.cells,
      why: (s, p) =>
        s.cells.length
          ? `It stops just before row ${p.r1} and column ${p.c1}.`
          : 'Nothing lies between the start and the stop.'
    }
  ],
  tests: [
    {
      fact: 'a[1:3, 2:5] has shape (2, 3)',
      run: (compute) => compute({ r0: 1, r1: 3, c0: 2, c1: 5 }).shape === '(2, 3)'
    },
    {
      fact: 'a[1:3, 2:5] starts with 8 and ends with 16',
      run: (compute) => {
        const all = compute({ r0: 1, r1: 3, c0: 2, c1: 5 }).cut.flat()
        return all[0] === 8 && all.at(-1) === 16
      }
    }
  ]
})
```
