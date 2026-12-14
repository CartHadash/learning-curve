import { describe, expect, it } from 'vitest'
import { openVisual, type OpenVisual } from './visual-harness'

const page = (grid: string, extra = ''): string => `
visual({
  params: { n: { type: 'slider', label: 'n', min: 0, max: 3, value: 1 } },
  compute: (p) => p.n,
  draw: (ui, n) => ui.grid('a', ${grid}),
  ${extra}
})`

const numbers = `{
  values: [[0, 1, 2], [3, 4, 5], [6, 7, 8]], on: [[0, n % 3]], second: [[1, 0]], faint: [[2, 2]],
  caption: 'The array \`a\`' }`

/** A 3 by 3 grid where the learner picks row 1. */
const asking = page(
  '{ values: [[0, 1, 2], [3, 4, 5], [6, 7, 8]], on: [[1, 0], [1, 1], [1, 2]] }',
  `ask: [{ question: 'Which cells?', pick: { grid: 'a' },
     answer: () => [[1, 0], [1, 1], [1, 2]] }]`
)

export const cell = (v: OpenVisual, r: number, c: number): HTMLTableCellElement =>
  v.document.querySelectorAll('tbody tr')[r].querySelectorAll('td')[c]

const pointer = (v: OpenVisual, on: EventTarget, type: string, buttons: number): void => {
  on.dispatchEvent(
    new v.window.PointerEvent(type, { bubbles: true, cancelable: true, button: 0, buttons })
  )
}
const drag = (v: OpenVisual, path: Array<[number, number]>): void => {
  pointer(v, cell(v, ...path[0]), 'pointerdown', 1)
  for (const at of path.slice(1)) pointer(v, cell(v, ...at), 'pointerover', 1)
}
const picked = (v: OpenVisual): string =>
  [...v.document.querySelectorAll('td[aria-selected="true"]')].map((c) => c.textContent).join()
const key = (v: OpenVisual, k: string): void => {
  v.document.activeElement!.dispatchEvent(
    new v.window.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })
  )
}

describe('ui.grid', () => {
  it('shows values with index numbers and a caption', () => {
    const v = openVisual(page(numbers))
    const heads = [...v.document.querySelectorAll('thead th')].map((h) => h.textContent)
    expect(heads).toEqual(['', '0', '1', '2'])
    expect([...v.document.querySelectorAll('tbody th')].map((h) => h.textContent)).toEqual([
      '0',
      '1',
      '2'
    ])
    expect(cell(v, 2, 1).textContent).toBe('7')
    const name = v.document.querySelector('table')!.getAttribute('aria-labelledby')!
    expect(v.document.getElementById(name)!.textContent).toBe('The array a')
  })

  it('takes its own labels, and hides them for an empty list', () => {
    const own = openVisual(page("{ values: [['Ann', 17]], cols: ['name', 'age'], rows: [] }"))
    expect([...own.document.querySelectorAll('th')].map((h) => h.textContent)).toEqual([
      'name',
      'age'
    ])
  })

  it('moves a highlight without replacing the cells', () => {
    const v = openVisual(page(numbers))
    const before = cell(v, 0, 1)
    expect(before.className).toContain('lc-on')
    expect(cell(v, 1, 0).className).toContain('lc-second')
    expect(cell(v, 2, 2).className).toContain('lc-faint')
    v.probe.set('n', 2)
    expect(cell(v, 0, 1)).toBe(before)
    expect(before.className).not.toContain('lc-on')
    expect(cell(v, 0, 2).className).toContain('lc-on')
  })

  it('follows an array that changes shape', () => {
    const v = openVisual(page('{ values: [Array.from({ length: n + 1 }, (_, i) => i)] }'))
    expect(v.document.querySelectorAll('td')).toHaveLength(2)
    v.probe.set('n', 3)
    expect(v.document.querySelectorAll('td')).toHaveLength(4)
    expect(v.document.querySelectorAll('thead th')).toHaveLength(5)
  })

  it('shows text that looks like HTML as text', () => {
    const v = openVisual(page("{ values: [['<b>x</b>']] }"))
    expect(cell(v, 0, 0).textContent).toBe('<b>x</b>')
  })
})

describe('picking cells', () => {
  it('a press picks one cell and a second press drops it', () => {
    const v = openVisual(asking)
    drag(v, [[0, 1]])
    pointer(v, v.window, 'pointerup', 0)
    expect(picked(v)).toBe('1')
    drag(v, [[0, 1]])
    expect(picked(v)).toBe('')
  })

  it('a drag picks the rectangle, and shrinks with the pointer', () => {
    const v = openVisual(asking)
    drag(v, [
      [0, 0],
      [2, 2],
      [1, 1]
    ])
    pointer(v, v.window, 'pointerup', 0)
    expect(picked(v)).toBe('0,1,3,4')
  })

  it('a drag that starts on a picked cell drops the rectangle', () => {
    const v = openVisual(asking)
    drag(v, [
      [0, 0],
      [2, 2]
    ])
    pointer(v, v.window, 'pointerup', 0)
    drag(v, [
      [0, 0],
      [0, 2]
    ])
    pointer(v, v.window, 'pointerup', 0)
    expect(picked(v)).toBe('3,4,5,6,7,8')
  })

  it('letting go outside the grid ends the drag', () => {
    const v = openVisual(asking)
    drag(v, [[0, 0]])
    pointer(v, v.document.body, 'pointerup', 0)
    pointer(v, cell(v, 2, 2), 'pointerover', 1)
    expect(picked(v)).toBe('0')
  })

  it('coming back with no button pressed ends the drag', () => {
    const v = openVisual(asking)
    drag(v, [[0, 0]])
    pointer(v, cell(v, 2, 2), 'pointerover', 0)
    expect(picked(v)).toBe('0')
  })

  it('works from the keyboard: arrows move, Space and Return pick', () => {
    const v = openVisual(asking)
    expect(v.document.querySelectorAll('td[tabindex="0"]')).toHaveLength(1)
    cell(v, 0, 0).focus()
    key(v, 'ArrowDown')
    key(v, ' ')
    key(v, 'ArrowRight')
    key(v, 'Enter')
    expect(picked(v)).toBe('3,4')
    key(v, 'Enter')
    expect(picked(v)).toBe('3')
    key(v, 'ArrowUp')
    key(v, 'ArrowUp')
    expect(v.document.activeElement).toBe(cell(v, 0, 1))
  })

  it('a grid nobody is asked about cannot be picked', () => {
    const v = openVisual(page(numbers))
    drag(v, [[0, 0]])
    expect(picked(v)).toBe('')
    expect(v.document.querySelector('td[tabindex]')).toBeNull()
  })
})
