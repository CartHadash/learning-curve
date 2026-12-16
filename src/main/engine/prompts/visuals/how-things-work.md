---
name: How things work
when: anything the other skills don't cover, such as a process, a cause and its effect, a comparison, a timeline, economics or how a language works.
---

Find the one thing the learner could change, or the one moment they could predict, that makes the idea click. A drawing they only look at is worth little. If nothing in the idea can change, let them put it in order, sort it, or find the part that does the job. When the idea is the process itself, seen as it happens, such as a message crossing a network or a cell dividing, make it a watch that plays its stages in turn.

## Choosing a pattern

Say the idea in a sentence and look at its verb.

- Something **goes through** stages: a process.
- One thing **makes** another rise, fall or happen: cause and effect.
- Two things are **alike or different**: compare.
- Things **happened** one after another: a timeline.
- Something **is made of** parts that each do a job: parts of a whole.
- A **rule** decides what is allowed or what it means: a rule at work.

## The patterns

### A process

For how a law is passed, how a message crosses the internet, how a parcel, a payment or a cell's protein gets made.

- **Show** the stages as nodes (`layout: 'row'`, or `'layers'` when it branches) and the thing moving through them, with what it looks like at this stage.
- **Change** one condition that sends it another way: the vote fails, the packet is lost.
- **Ask** what happens next, at the step before it shows, or who has to act now.
- **The mistake to make visible:** skipping a stage, or thinking that each stage sees everything the earlier ones did.

### Cause and effect

For markets, feedback, policy, incentives, any "if this rises, that falls".

- **Show** the cause and the effect together, before and after, so the change itself can be seen. Keep the old position as a faint mark.
- **Change** the cause with one slider.
- **Ask** which way the effect goes, then how far.
- **The mistake to make visible:** expecting the whole change to pass straight through, or mixing up a change of the curve with a move along it.

### Compare

For two systems, methods, texts, plans or cases.

- **Show** both side by side (`layout: 'side'`), drawn in the same way and to the same scale, under the same change.
- **Change** one thing they share, so the difference appears by itself.
- **Ask** which of the two does better here, before either result shows.
- **The mistake to make visible:** thinking that one is always better. Include the case where the answer flips.

### A timeline

For history, the story of a discovery, the order of events in a plot or a reaction to news.

- **Show** the events in order at true distances in time, with what each one led to, as a row of nodes or a scale of your own.
- **Change** the moment, by stepping. Keep what came before in view.
- **Ask** which event made the next one possible, or what came first.
- **The mistake to make visible:** "after" taken for "because of". Draw an arrow only where one thing really led to another, and use dates you are sure of.

### Parts of a whole

For a machine, an institution, an argument, a piece of music, an organ.

- **Show** the whole with its parts named, and the one in focus with the job it does.
- **Change** what is there: take a part away and show what stops working.
- **Ask** which part does a given job, or what fails without it.
- **The mistake to make visible:** knowing a part by name and not by its job.

### A rule at work

For grammar, word order, spelling, notation, the rules of a game, how a score is worked out.

- **Show** one example broken into its pieces (a grid with one row works well for words), and the same example after the rule, with the pieces that moved or changed highlighted.
- **Change** the example, with at least four: two ordinary, one near miss, and one the rule doesn't touch.
- **Ask** the learner to pick the piece that changes, or to choose the correct result.
- **The mistake to make visible:** the rule used one step too far. Write the examples yourself and be certain that each is right; don't build sentences out of loose pieces.

## What must be worked out

- If the idea has numbers, get every position and label from one small model in `compute`. Say in a line when the numbers are made up to keep them simple.
- If it has no numbers, the facts still live in one list at the top of the script: the stages, dates or examples, each with what follows from it. `compute` picks from that list, and everything drawn and asked comes from it.
- Where people really disagree, such as about the causes of a war, show the view the lesson teaches and say whose it is.

## A complete example

Asked for: show that when demand rises, the price rises by less than demand did. Facts: "The market starts at price 50 and quantity 30" and "When demand rises by 20, the price settles at 60".

```js
// Made-up numbers. Buyers pay up to 80 + shift - quantity; sellers ask for 20 + quantity.
const demand = (q, shift) => 80 + shift - q
const supply = (q) => 20 + q
const meet = (shift) => ({ q: (60 + shift) / 2, price: supply((60 + shift) / 2) })

const X = (q) => 46 + q * 4.1
const Y = (price) => 232 - price * 2
const line = (f, look) =>
  `<path d="M${X(0)} ${Y(f(0))} L${X(60)} ${Y(f(60))}" fill="none" ${look}/>`
const words = (x, y, text, look = '') =>
  `<text x="${x}" y="${y}" font-size="14" fill="var(--text)" ${look}>${text}</text>`

visual({
  params: {
    shift: {
      type: 'slider',
      label: 'Change in demand',
      min: -20,
      max: 20,
      step: 5,
      value: 0,
      format: (v) => (v > 0 ? '+' : '') + v
    }
  },
  steps: [
    { say: 'Buyers and sellers agree on a price of 50.', set: { shift: 0 } },
    { say: 'Now buyers would pay 20 more for every quantity.', set: { shift: 20 } },
    { say: 'Move demand yourself, up and down, and compare its change with the change in price.' }
  ],
  compute: (p) => ({ shift: p.shift, before: meet(0), now: meet(p.shift) }),
  draw: (ui, state) => {
    const asking = ui.asking
    ui.box('market', (el, s) => {
      const { q, price } = s.now
      const moved = s.shift !== 0
      const dots = 'stroke="var(--muted)" stroke-dasharray="3 4"'
      el.innerHTML = `<svg viewBox="0 0 360 264" width="100%" role="img"
        aria-label="${asking ? 'Demand has moved; supply has not.' : `Supply and demand meet at price ${price}, quantity ${q}.`}">
        <path d="M${X(0)} 22 V${Y(0)} H${X(64)}" fill="none" stroke="var(--line-strong)"/>
        ${words(X(0) - 6, 14, 'Price')}${words(X(64), 256, 'Quantity', 'text-anchor="end"')}
        ${moved ? line((x) => demand(x, 0), 'stroke="var(--muted)" stroke-dasharray="6 5"') : ''}
        ${line((x) => demand(x, s.shift), 'stroke="var(--accent)" stroke-width="2.5"')}
        ${line(supply, 'stroke="var(--muted)" stroke-width="2.5"')}
        ${words(X(61), Y(demand(60, s.shift)) + 4, 'Demand')}${words(X(61), Y(supply(60)) + 4, 'Supply')}
        ${moved ? `<circle cx="${X(s.before.q)}" cy="${Y(s.before.price)}" r="5" fill="var(--bg)" stroke="var(--muted)" stroke-width="2"/>` : ''}
        ${
          asking
            ? words(X(0) - 8, Y(50) + 5, '50', 'text-anchor="end"')
            : `<path d="M${X(0)} ${Y(price)} H${X(q)} V${Y(0)}" fill="none" ${dots}/>
               <circle cx="${X(q)}" cy="${Y(price)}" r="6" fill="var(--accent)"/>
               ${words(X(0) - 8, Y(price) + 5, price, 'text-anchor="end"')}${words(X(q), Y(0) + 18, q, 'text-anchor="middle"')}`
        }
      </svg>`
    })
  },
  readout: (s) => [
    ['price', s.now.price],
    ['quantity', s.now.q],
    ['change in price', (s.shift > 0 ? '+' : '') + (s.now.price - s.before.price)]
  ],
  ask: [
    {
      at: 1,
      question: (s) =>
        s.shift
          ? `Demand ${s.shift > 0 ? 'rose' : 'fell'} by ${Math.abs(s.shift)}. Where does the price settle?`
          : 'Demand has not changed. Where does the price settle?',
      pick: { number: true },
      answer: (s) => s.now.price,
      why: 'Sellers react to the price as well, so only half of the change in demand ends up in it.'
    }
  ],
  tests: [
    {
      fact: 'The market starts at price 50 and quantity 30',
      run: (compute) => compute({ shift: 0 }).now.price === 50 && compute({ shift: 0 }).now.q === 30
    },
    {
      fact: 'When demand rises by 20, the price settles at 60',
      run: (compute) => compute({ shift: 20 }).now.price === 60
    }
  ]
})
```
