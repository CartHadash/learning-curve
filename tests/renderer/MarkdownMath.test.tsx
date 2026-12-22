// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
// Loaded up front: a file that ends while this is still loading in the background fails the run.
import '../../src/renderer/src/lesson/codeColours'
import { MarkdownMath } from '../../src/renderer/src/lesson/MarkdownMath'

afterEach(cleanup)

describe('MarkdownMath', () => {
  it('typesets inline LaTeX', () => {
    const { container } = render(<MarkdownMath markdown={'Half is $\\frac{1}{2}$.'} />)
    expect(container.querySelector('.katex')).not.toBeNull()
  })

  it('draws a fraction with the pinned KaTeX (0.18.2 or later, prefixed classes)', () => {
    const { container } = render(<MarkdownMath markdown={'$\\frac{a}{b} + x^2$'} />)
    expect(container.querySelector('.katex .katex-html .mfrac')).not.toBeNull()
    expect(container.querySelector('.katex-base')).not.toBeNull()
    expect(container.querySelector('annotation')?.textContent).toBe('\\frac{a}{b} + x^2')
  })

  it('typesets displayed aligned working', () => {
    const md = "$$\n\\begin{aligned} y &= x^2 \\\\ y' &= 2x \\end{aligned}\n$$"
    const { container } = render(<MarkdownMath markdown={md} />)
    expect(container.querySelector('.katex-display')).not.toBeNull()
  })

  it('renders broken LaTeX as visible source instead of crashing', () => {
    const { container } = render(<MarkdownMath markdown={'Bad: $\\frac{1$ and unclosed $$\\int'} />)
    expect(container.textContent).toContain('Bad:')
    expect(container.textContent).toContain('\\int')
  })

  it('renders Markdown emphasis and lists', () => {
    const { container } = render(<MarkdownMath markdown={'**Key idea**\n\n- one\n- two'} />)
    expect(container.querySelector('strong')?.textContent).toBe('Key idea')
    expect(container.querySelectorAll('li')).toHaveLength(2)
  })

  it('a plot block becomes an interactive graph', async () => {
    const md =
      'Watch the vertex move:\n\n```plot\n{"fn": ["a x^2"], "params": {"a": {"min": -2, "max": 2, "value": 1}}}\n```'
    const { container } = render(<MarkdownMath markdown={md} />)
    // The maths engine loads with the first plot, which can take a moment on a cold start.
    expect(
      await screen.findByRole('img', { name: /Graph of a x\^2/ }, { timeout: 8000 })
    ).toBeTruthy()
    expect(container.querySelector('path[data-curve="0"]')).not.toBeNull()
    expect(screen.getByRole('slider')).toBeTruthy()
  })

  it("a plot block it can't draw says so quietly and shows what was written", async () => {
    for (const block of ['{"fn": ["x + t"]}', '{"fn": []}', '{"fn": ["x^2"], "x": [5]}']) {
      const { container } = render(<MarkdownMath markdown={'```plot\n' + block + '\n```'} />)
      expect(
        await screen.findByText('This graph couldn’t be drawn.', undefined, { timeout: 8000 })
      ).toBeTruthy()
      expect(container.querySelector('.plot-note pre')!.textContent).toContain(block)
      expect(container.querySelector('svg')).toBeNull()
      cleanup()
    }
  })

  it('other code blocks stay as code', () => {
    const { container } = render(<MarkdownMath markdown={'```python\nprint(1)\n```'} />)
    expect(container.querySelector('pre code')?.textContent).toContain('print(1)')
  })

  it('a plot block still being written waits quietly instead of saying it failed', () => {
    const { container } = render(<MarkdownMath markdown={'```plot\n{"fn": ["x^2"], "x": [-5, 5'} />)
    expect(container.querySelector('.plot-loading')).not.toBeNull()
    expect(container.querySelector('.plot-note')).toBeNull()
  })

  describe('copy button on code blocks', () => {
    afterEach(() => vi.useRealTimers())

    function withClipboard(): ReturnType<typeof vi.fn> {
      const writeText = vi.fn(() => Promise.resolve())
      Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
      return writeText
    }

    it('a code block has a Copy code button that copies only the raw code', async () => {
      const writeText = withClipboard()
      render(<MarkdownMath markdown={'```python\nx = 1\nprint(x)\n```'} />)
      const button = screen.getByRole('button', { name: 'Copy code' })
      expect(button.tagName).toBe('BUTTON')
      await act(async () => {
        fireEvent.click(button)
      })
      expect(writeText).toHaveBeenCalledWith('x = 1\nprint(x)')
    })

    it('shows Copied for a moment after a press, then goes back', async () => {
      withClipboard()
      vi.useFakeTimers()
      render(<MarkdownMath markdown={'```\ngit status\n```'} />)
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Copy code' }))
      })
      expect(screen.getByRole('button', { name: 'Copied' })).toBeTruthy()
      act(() => {
        vi.advanceTimersByTime(3000)
      })
      expect(screen.getByRole('button', { name: 'Copy code' })).toBeTruthy()
    })

    it('copies the code whole while a reply streams word by word', async () => {
      const writeText = withClipboard()
      render(<MarkdownMath markdown={'```sh\ngit add notes.txt\n```'} newFrom={0} />)
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Copy code' }))
      })
      expect(writeText).toHaveBeenCalledWith('git add notes.txt')
    })

    it('inline code, diagrams and plots get no copy button', () => {
      render(<MarkdownMath markdown={'Run `git status` first.'} />)
      expect(screen.queryByRole('button', { name: 'Copy code' })).toBeNull()
      cleanup()
      render(<MarkdownMath markdown={'```mermaid\ngraph TD; A-->B\n```'} />)
      expect(screen.queryByRole('button', { name: 'Copy code' })).toBeNull()
    })
  })
})
