import { describe, expect, it } from 'vitest'
import { openVisual } from './visual-harness'

const page = `
visual({
  params: { n: { type: 'slider', label: 'n', min: 1, max: 3, value: 2 } },
  compute: (p) => p.n,
  draw: (ui, n) => ui.code('c', {
    lines: ['def f(x):', '    y = "<b>"', '    return y'],
    current: n,
    vars: [['x', 1], ['y', n === 3 ? '"<b>"' : '']].slice(0, n === 1 ? 1 : 2),
    changed: n === 3 ? ['y'] : [],
    output: n === 3 ? ['done'] : []
  })
})`

describe('ui.code', () => {
  it('marks the line that runs, for eyes and for a screen reader', () => {
    const v = openVisual(page)
    const current = v.document.querySelectorAll('[aria-current]')
    expect(current).toHaveLength(1)
    expect(current[0].textContent).toBe('    y = "<b>"')
    v.probe.set('n', 3)
    expect(v.document.querySelector('[aria-current]')!.textContent).toBe('    return y')
  })

  it('keeps spaces, and shows code that looks like HTML as code', () => {
    const v = openVisual(page)
    expect(v.document.querySelector('.lc-code b')).toBeNull()
    expect(v.document.querySelectorAll('.lc-lines li')[1].textContent).toMatch(/^ {4}y/)
  })

  it('lists variables, marks the one that changed, and shows the output', () => {
    const v = openVisual(page)
    expect(v.document.querySelector('.lc-changed')).toBeNull()
    v.probe.set('n', 3)
    expect(v.document.querySelector('.lc-changed')!.textContent).toContain('y')
    expect(v.text()).toContain('Variables')
    expect(v.text()).toContain('Output')
    expect(v.text()).toContain('done')
  })

  it('leaves out variables and output a page never gives', () => {
    const v = openVisual(
      "visual({ compute: () => 1, draw: (ui) => ui.code('c', { lines: ['a = 1'] }) })"
    )
    expect(v.text()).toBe('a = 1')
  })
})
