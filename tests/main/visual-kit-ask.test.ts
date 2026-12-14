import { describe, expect, it } from 'vitest'
import { openVisual, type OpenVisual } from './visual-harness'

const cells = `
visual({
  params: { r: { type: 'slider', label: 'row', min: 0, max: 2, value: 1 } },
  compute: (p) => ({ row: p.r, on: [[p.r, 0], [p.r, 1]] }),
  draw: (ui, s) => {
    ui.grid('a', { values: [[0, 1], [2, 3], [4, 5]], on: s.on })
    if (!ui.asking) ui.text('result', 'the result')
  },
  readout: (s) => [['row', s.row]],
  ask: [{
    question: (s) => 'Which cells are in \`a[' + s.row + ']\`?',
    pick: { grid: 'a' },
    answer: (s) => s.on,
    why: 'A row is the first index.'
  }]
})`

const td = (v: OpenVisual, i: number): HTMLElement => v.document.querySelectorAll('td')[i]
const pick = (v: OpenVisual, ...which: number[]): void => {
  for (const i of which) {
    td(v, i).dispatchEvent(
      new v.window.PointerEvent('pointerdown', { bubbles: true, cancelable: true, buttons: 1 })
    )
    v.window.dispatchEvent(new v.window.PointerEvent('pointerup', { bubbles: true }))
  }
}
const said = (v: OpenVisual): string => v.document.querySelector('.lc-verdict')!.textContent!

describe('asking before showing', () => {
  it('holds back the answer, the readout and what the page marks as a result', () => {
    const v = openVisual(cells)
    expect(v.text()).toContain('Which cells are in a[1]?')
    expect(v.document.querySelector('.lc-on')).toBeNull()
    expect(v.document.querySelector('dl')!.hidden).toBe(true)
    expect(v.text()).not.toContain('the result')
  })

  it('asks for an answer when nothing is picked', () => {
    const v = openVisual(cells)
    v.button('Check').click()
    expect(said(v)).toBe('Pick your answer first.')
  })

  it('picking nothing is right when the answer is nothing', () => {
    const v = openVisual(cells.replace('answer: (s) => s.on', 'answer: () => []'))
    v.button('Check').click()
    expect(said(v)).toMatch(/^Right/)
  })

  it("marks only the learner's wrong cells, and says some are missing without saying where", () => {
    const v = openVisual(cells)
    pick(v, 0, 2)
    v.button('Check').click()
    expect(td(v, 0).className).toContain('lc-wrong')
    expect(td(v, 2).className).not.toContain('lc-wrong')
    expect(td(v, 3).className).toBe('')
    expect(said(v)).toContain("don't belong")
    expect(said(v)).toContain('missing')
  })

  it('lets the learner change the answer and check again until it is right', () => {
    const v = openVisual(cells)
    pick(v, 0, 2)
    v.button('Check').click()
    pick(v, 0, 3)
    expect(v.document.querySelector('.lc-wrong')).toBeNull()
    v.button('Check').click()
    expect(said(v)).toBe('Right. A row is the first index.')
    expect(v.text()).toContain('the result')
    expect(td(v, 2).className).toContain('lc-on')
    expect(() => v.button('Check')).toThrow()
  })

  it('Show answer gives it at any point', () => {
    const v = openVisual(cells)
    pick(v, 0)
    v.button('Show answer').click()
    expect(td(v, 2).className).toContain('lc-on')
    expect(td(v, 0).className).toContain('lc-wrong')
    expect(said(v)).toBe('Here is the answer. A row is the first index.')
  })

  it('once answered, the controls are free to explore, and it can be asked again', () => {
    const v = openVisual(cells)
    v.button('Show answer').click()
    v.probe.set('r', 2)
    expect(v.text()).toContain('the result')
    expect(td(v, 4).className).toContain('lc-on')
    expect(v.document.querySelector<HTMLElement>('.lc-verdict')!.hidden).toBe(true)
    v.button('Predict again').click()
    expect(v.text()).toContain('Which cells are in a[2]?')
    expect(v.text()).not.toContain('the result')
  })

  it('changing a control while it is open starts the question again', () => {
    const v = openVisual(cells)
    pick(v, 0)
    v.button('Check').click()
    v.probe.set('r', 0)
    expect(v.text()).toContain('Which cells are in a[0]?')
    expect(v.document.querySelector('td[aria-selected="true"]')).toBeNull()
    expect(v.document.querySelector('.lc-wrong')).toBeNull()
    expect(said(v)).not.toContain('belong')
  })

  it('Reset asks from the start', () => {
    const v = openVisual(cells)
    v.button('Show answer').click()
    v.button('Reset').click()
    expect(v.text()).toContain('Which cells are in a[1]?')
  })
})

describe('other kinds of answer', () => {
  const choose = `
visual({
  steps: [{ say: 'one' }, { say: 'two' }, { say: 'three' }],
  compute: (p, i) => i,
  draw: (ui, i) => ui.text('t', 'at ' + i),
  ask: [{ at: 1, question: 'What comes next?', pick: { choice: ['a', 'b'] }, answer: () => 1 }]
})`

  it('asks a choice at its own step, once', () => {
    const v = openVisual(choose)
    expect(v.text()).not.toContain('What comes next?')
    v.button('Next').click()
    expect(v.text()).toContain('What comes next?')
    const options = [...v.document.querySelectorAll<HTMLInputElement>('.lc-ask input')]
    options[0].click()
    v.button('Check').click()
    expect(said(v)).toBe('Not quite. Change your answer and check again.')
    options[1].click()
    expect(said(v)).not.toContain('Not quite')
    v.button('Check').click()
    expect(said(v)).toBe('Right.')
    v.button('Next').click()
    v.button('Back').click()
    expect(() => v.button('Check')).toThrow()
  })

  it('Show answer names the right choice', () => {
    const v = openVisual(choose)
    v.probe.goto(1)
    v.button('Show answer').click()
    expect(said(v)).toBe('The answer is: b')
  })

  it('takes a number, with a decimal point or comma, and forgives rounding when told to', () => {
    const v = openVisual(`
visual({
  compute: () => 1 / 3,
  draw: (ui) => ui.text('t', 'x'),
  ask: [{ question: 'How much?', pick: { number: true, within: 0.01 }, answer: (s) => s }]
})`)
    const input = v.document.querySelector<HTMLInputElement>('.lc-ask input')!
    const answer = (text: string): string => {
      input.value = text
      input.dispatchEvent(new v.window.Event('input', { bubbles: true }))
      v.button('Check').click()
      return said(v)
    }
    expect(answer('  ')).toBe('Pick your answer first.')
    expect(answer('abc')).toBe('Pick your answer first.')
    expect(answer('0.3')).toContain('Not quite')
    expect(answer('0,33')).toBe('Right.')
  })
})

describe('what the hidden check needs', () => {
  it('reveal answers every question, so what comes after is tried too', () => {
    const v = openVisual(cells)
    v.probe.reveal()
    expect(v.text()).toContain('the result')
  })

  it.each([
    ['a grid that is not drawn', "pick: { grid: 'zz' }, answer: () => [[0, 0]]", 'zz'],
    ['an answer that is not a list of cells', "pick: { grid: 'a' }, answer: () => 3", 'cells'],
    [
      'a choice that is not there',
      "pick: { choice: ['x'] }, answer: () => 4",
      'one of its choices'
    ],
    ['a number that is not one', 'pick: { number: true }, answer: () => NaN', 'number'],
    ['no way to answer', 'answer: () => 1', 'pick']
  ])('%s is an error at once, not when the learner presses Check', (_, q, words) => {
    const v = openVisual(`visual({
      compute: () => 1,
      draw: (ui) => ui.grid('a', { values: [[1]] }),
      ask: [{ question: 'q', ${q} }]
    })`)
    expect(v.probe.errors.join()).toContain(words)
  })
})
