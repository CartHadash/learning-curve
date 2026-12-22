// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render } from '@testing-library/react'
// Loaded up front: a file that ends while this is still loading in the background fails the run.
import '../../src/renderer/src/lesson/codeColours'
import { MarkdownMath } from '../../src/renderer/src/lesson/MarkdownMath'
import { StreamedAnswer, TeacherText } from '../../src/renderer/src/lesson/TeacherText'

afterEach(cleanup)

const words = (c: HTMLElement): string[] =>
  [...c.querySelectorAll('.w-new')].map((w) => w.textContent ?? '')

describe('new words fade in (motion design 2026-12-03)', () => {
  it('wraps every word from the start when from is 0', () => {
    const { container } = render(<MarkdownMath markdown="Basic slices share memory" newFrom={0} />)
    expect(words(container)).toEqual(['Basic', 'slices', 'share', 'memory'])
    expect(container.textContent).toBe('Basic slices share memory')
  })

  it('wraps only the words at or after from', () => {
    const md = 'Slices are views. Copies are not.'
    const { container } = render(<MarkdownMath markdown={md} newFrom={md.indexOf('Copies')} />)
    expect(words(container)).toEqual(['Copies', 'are', 'not.'])
  })

  it('never wraps maths or code', () => {
    const { container } = render(
      <MarkdownMath markdown={'Use $x^2$ and `np.mean` now'} newFrom={0} />
    )
    expect(words(container)).toEqual(['Use', 'and', 'now'])
    expect(container.querySelector('.katex .w-new, code .w-new')).toBeNull()
  })

  it('wraps nothing without newFrom', () => {
    const { container } = render(<MarkdownMath markdown="Basic slices share memory" />)
    expect(words(container)).toEqual([])
  })
})

describe('TeacherText streaming', () => {
  it('keeps the same nodes for words already shown as more text arrives', () => {
    const { container, rerender } = render(<TeacherText markdown="" />)
    rerender(<TeacherText markdown="Basic slices" />)
    const first = container.querySelectorAll('.w-new')[0]
    expect(first.textContent).toBe('Basic')
    rerender(<TeacherText markdown="Basic slices share memory" />)
    expect(container.querySelectorAll('.w-new')[0]).toBe(first)
    expect(words(container)).toEqual(['Basic', 'slices', 'share', 'memory'])
  })

  it('a message shown whole (history, or a step revealed later) has no moving words', () => {
    const { container } = render(<TeacherText markdown="Basic slices share memory" />)
    expect(words(container)).toEqual([])
  })

  it('a block that changes shape mid-stream leaves the blocks before it alone', () => {
    const { container, rerender } = render(<TeacherText markdown="" />)
    rerender(<TeacherText markdown={'Views share memory.\n\nCopies'} />)
    const before = container.querySelector('p .w-new')
    expect(before?.textContent).toBe('Views')
    rerender(<TeacherText markdown={'Views share memory.\n\n- Copies do not'} />)
    expect(container.querySelector('p .w-new')).toBe(before)
    expect(container.querySelector('li')?.textContent).toBe('Copies do not')
  })

  it('a list that starts on the next line does not turn the lead-in into a heading for a moment', () => {
    const { container, rerender } = render(<TeacherText markdown="" />)
    rerender(<TeacherText markdown="Here are the rules for views:" />)
    const lead = container.querySelector('p')
    rerender(<TeacherText markdown={'Here are the rules for views:\n-'} />)
    expect(container.querySelector('h2')).toBeNull()
    expect(container.querySelector('p')).toBe(lead)
    rerender(<TeacherText markdown={'Here are the rules for views:\n- one'} />)
    expect(container.querySelector('p')).toBe(lead)
    expect(container.querySelector('li')?.textContent).toBe('one')
  })
})

describe('side-thread answers', () => {
  it('a live answer fades its words in; a finished one shows still', () => {
    const live = render(<StreamedAnswer markdown="Because it" live />)
    live.rerender(<StreamedAnswer markdown="Because it is normal" live={false} />)
    expect(words(live.container)).toEqual(['Because', 'it', 'is', 'normal'])
    cleanup()
    const done = render(<StreamedAnswer markdown="Because it is normal" live={false} />)
    expect(words(done.container)).toEqual([])
  })
})

describe('live replies (leftovers 2026-12-03)', () => {
  it('a live message fades its first chunk too', () => {
    const { container } = render(<TeacherText markdown="Basic slices" live />)
    expect(words(container)).toEqual(['Basic', 'slices'])
  })

  it('maths and code that arrive while streaming fade in whole', () => {
    const { container } = render(
      <MarkdownMath markdown={'See $x^2$ and\n\n```py\nx = 1\n```'} newFrom={0} />
    )
    const blocks = [...container.querySelectorAll('.b-new')]
    expect(blocks.some((b) => b.querySelector('.katex'))).toBe(true)
    expect(blocks.some((b) => b.querySelector('pre'))).toBe(true)
    for (const b of blocks) expect(b.querySelector('.w-new')).toBeNull()
  })

  it('maths already shown has no b-new', () => {
    const md = 'See $x^2$ and more'
    const { container } = render(<MarkdownMath markdown={md} newFrom={md.indexOf('and')} />)
    expect(container.querySelector('.b-new')).toBeNull()
    expect(words(container)).toEqual(['and', 'more'])
  })

  it('a block keeps its node as more text arrives after it', () => {
    const first = 'See $x^2$'
    const { container, rerender } = render(<TeacherText markdown="" live />)
    rerender(<TeacherText markdown={first} live />)
    const maths = container.querySelector('.b-new')
    expect(maths).not.toBeNull()
    rerender(<TeacherText markdown={`${first} and more`} live />)
    expect(container.querySelector('.b-new')).toBe(maths)
  })
})
