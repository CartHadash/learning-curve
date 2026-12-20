// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { useRef, type JSX } from 'react'
import { MarginNotes, type PickedNote } from '../../src/renderer/src/home/MarginNotes'
import type { Appearance } from '../../src/shared/ipc'
import type { OwnNote } from '../../src/core/home/own-notes'
import en from '../../src/shared/locales/en/home.json'
import { FIRST_OPEN_CHOICE } from '../../src/shared/look'

// Made-up data only.
const rect = (x: number, y: number, w: number, h: number): DOMRect =>
  ({ x, y, left: x, top: y, width: w, height: h, right: x + w, bottom: y + h }) as DOMRect

let pane = rect(0, 0, 1440, 900)
let column = rect(380, 250, 680, 400)

beforeEach(() => {
  pane = rect(0, 0, 1440, 900)
  column = rect(380, 250, 680, 400)
  // jsdom has no layout: give the pane, the column and each note a size.
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: HTMLElement
  ) {
    if (this.classList.contains('notes-layer')) return pane
    if (this.dataset.testid === 'column') return column
    if (this.closest('.note-spot')) return rect(0, 0, 178, 64)
    return rect(0, 0, 0, 0)
  })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const tomorrow = (): string => {
  const d = new Date()
  d.setDate(d.getDate() + 1)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

const OWN: OwnNote[] = [
  { kind: 'fading', ideaId: 1, name: 'Chain rule', area: 'Calculus' },
  { kind: 'mistake', pattern: 'early-rounding', label: 'Rounding too early', count: 3 },
  { kind: 'deadline', key: 'own:1', title: 'Lab report', due: tomorrow(), colour: null }
]

function mount(
  opts: {
    appearance?: Appearance
    own?: OwnNote[]
    subjects?: Array<{ name: string; colour: string }>
    thrown?: string[]
  } = {}
): { invoke: ReturnType<typeof vi.fn>; onPick: ReturnType<typeof vi.fn> } {
  const invoke = vi.fn(async (channel: string) => {
    switch (channel) {
      case 'appearance:get':
        return (
          opts.appearance ?? {
            notes: true,
            motion: true,
            topics: null,
            solid: false,
            sounds: true,
            soundVolume: 30,
            theme: 'system',
            look: FIRST_OPEN_CHOICE
          }
        )
      case 'home:notes':
        return { own: opts.own ?? OWN, week: [], thrown: opts.thrown ?? [] }
      case 'subjects:list':
        return opts.subjects ?? []
      default:
        return undefined
    }
  })
  ;(window as unknown as { lc: unknown }).lc = { invoke, on: vi.fn(() => () => undefined) }
  const onPick = vi.fn()
  function Harness(): JSX.Element {
    const column = useRef<HTMLDivElement>(null)
    return (
      <div>
        <div data-testid="column" ref={column} />
        <MarginNotes column={column as React.RefObject<HTMLElement>} onPick={onPick} />
      </div>
    )
  }
  render(<Harness />)
  return { invoke, onPick }
}

const notes = async (): Promise<HTMLElement[]> => {
  const group = await screen.findByRole('group', { name: 'Ideas to learn' })
  const only = (): HTMLElement[] =>
    within(group)
      .getAllByRole('button')
      .filter((b) => b.classList.contains('note'))
  await waitFor(() => expect(only().length).toBeGreaterThan(3))
  return only()
}

const QUESTIONS = en.questions as Array<{ topic: string; title: string; prompt: string }>

/** A small seeded random source, so a layout test sees the same layout every run. */
const seededRandom = (seed: number): (() => number) => {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 2 ** 32
  }
}

describe('MarginNotes', () => {
  it('shows his own notes first, then questions to fill the margins', async () => {
    mount()
    const all = await notes()
    expect(all.length).toBeLessThanOrEqual(6)
    expect(all.slice(0, 3).every((b) => b.classList.contains('note-own'))).toBe(true)
    expect(all.slice(3).every((b) => b.classList.contains('note-question'))).toBe(true)
    expect(all[0].textContent).toContain('Fading · Calculus')
    expect(all[0].textContent).toContain('Chain rule')
    expect(all[1].textContent).toContain('Mistake · 3 times')
  })

  it('shows nothing when notes are turned off', async () => {
    const { invoke } = mount({
      appearance: {
        notes: false,
        motion: true,
        topics: null,
        solid: false,
        sounds: true,
        soundVolume: 30,
        theme: 'system',
        look: FIRST_OPEN_CHOICE
      }
    })
    await waitFor(() => expect(invoke).toHaveBeenCalledWith('appearance:get', undefined))
    await act(async () => undefined)
    expect(screen.queryByRole('group', { name: 'Ideas to learn' })).toBeNull()
  })

  it('a question fills its own prompt in Teach', async () => {
    const { onPick } = mount()
    const q = (await notes()).find((b) => b.classList.contains('note-question'))!
    const title = q.querySelector('.note-title')!.textContent
    fireEvent.click(q)
    const picked = onPick.mock.calls[0][0] as PickedNote
    expect(picked.mode).toBe('teach')
    expect(picked.title).toBe(title)
    expect(picked.prompt).toBe(QUESTIONS.find((x) => x.title === title)!.prompt)
  })

  it('the mistake note fills a practice prompt', async () => {
    const { onPick } = mount()
    fireEvent.click((await notes())[1])
    const picked = onPick.mock.calls[0][0] as PickedNote
    expect(picked.mode).toBe('practice')
    expect(picked.prompt).toBe(en.own.mistake_prompt.replace('{{label}}', 'Rounding too early'))
  })

  describe('throwing a note away', () => {
    const titleOf = (b: HTMLElement): string => b.querySelector('.note-title')!.textContent!
    const throwsOf = (invoke: ReturnType<typeof vi.fn>): unknown[] =>
      invoke.mock.calls.filter((c) => c[0] === 'home:throw').map((c) => c[1])
    const gone = async (title: string): Promise<void> =>
      waitFor(() =>
        expect(
          document.querySelectorAll('.note-title').length &&
            [...document.querySelectorAll('.note-title')].some((t) => t.textContent === title)
        ).toBe(false)
      )

    it('its × throws a question away for good, and never picks it', async () => {
      const { invoke, onPick } = mount()
      const q = (await notes()).find((b) => b.classList.contains('note-question'))!
      const title = titleOf(q)
      fireEvent.click(screen.getByRole('button', { name: `Throw away “${title}”` }))
      await waitFor(() => expect(throwsOf(invoke)).toEqual([{ key: `q:${title}` }]))
      await gone(title)
      expect(onPick).not.toHaveBeenCalled()
    })

    it('a quick drag flings it off; his own note is kept by what it is', async () => {
      const { invoke, onPick } = mount()
      const mistake = (await notes())[1]
      fireEvent.pointerDown(mistake, { button: 0, pointerId: 1, clientX: 100, clientY: 100 })
      fireEvent.pointerMove(mistake, { pointerId: 1, buttons: 1, clientX: 160, clientY: 90 })
      fireEvent.pointerUp(mistake, { pointerId: 1, clientX: 260, clientY: 80 })
      fireEvent.click(mistake)
      await waitFor(() => expect(throwsOf(invoke)).toEqual([{ key: 'mistake:early-rounding:3' }]))
      await gone('Rounding too early')
      expect(onPick).not.toHaveBeenCalled()
    })

    it('a slow drag only moves it: nothing is thrown or picked', async () => {
      const { invoke, onPick } = mount()
      const q = (await notes()).find((b) => b.classList.contains('note-question'))!
      const now = performance.now()
      const at = (ms: number): number => now + ms
      const ev = (type: string, x: number, t: number): Event => {
        const e = new MouseEvent(type, {
          bubbles: true,
          clientX: x,
          clientY: 100,
          button: 0,
          buttons: type === 'pointerup' ? 0 : 1
        })
        Object.defineProperty(e, 'pointerId', { value: 1 })
        Object.defineProperty(e, 'timeStamp', { value: t })
        return e
      }
      await act(async () => {
        q.dispatchEvent(ev('pointerdown', 100, at(0)))
        q.dispatchEvent(ev('pointermove', 110, at(200)))
        q.dispatchEvent(ev('pointermove', 120, at(400)))
        q.dispatchEvent(ev('pointerup', 125, at(600)))
      })
      fireEvent.click(q)
      expect(onPick).not.toHaveBeenCalled()
      expect(throwsOf(invoke)).toEqual([])
      // The next plain click is a pick again.
      fireEvent.click(q)
      expect(onPick).toHaveBeenCalledTimes(1)
    })

    it('a twitch between press and release never throws a note away', async () => {
      const { invoke } = mount()
      const q = (await notes()).find((b) => b.classList.contains('note-question'))!
      fireEvent.pointerDown(q, { button: 0, pointerId: 1, clientX: 100, clientY: 100 })
      fireEvent.pointerMove(q, { pointerId: 1, buttons: 1, clientX: 110, clientY: 100 })
      fireEvent.pointerUp(q, { pointerId: 1, clientX: 110, clientY: 100 })
      await act(async () => new Promise((r) => setTimeout(r, 600)))
      expect(throwsOf(invoke)).toEqual([])
    })

    it('Delete on a focused note throws it away', async () => {
      const { invoke } = mount()
      const fading = (await notes())[0]
      fireEvent.keyDown(fading, { key: 'Delete' })
      await waitFor(() => expect(throwsOf(invoke)).toEqual([{ key: 'fading:1' }]))
    })

    it('never shows a question he threw away before', async () => {
      const keep = QUESTIONS.slice(0, 2).map((q) => q.title)
      mount({ own: [], thrown: QUESTIONS.slice(2).map((q) => `q:${q.title}`) })
      const group = await screen.findByRole('group', { name: 'Ideas to learn' })
      await waitFor(() => expect(within(group).getAllByRole('button').length).toBeGreaterThan(0))
      const shown = [...group.querySelectorAll('.note-title')].map((t) => t.textContent)
      expect(shown.sort()).toEqual([...keep].sort())
    })
  })

  it('moves when "Let them move" is on and the window is in front', async () => {
    vi.spyOn(document, 'hasFocus').mockReturnValue(true)
    const raf = vi.spyOn(window, 'requestAnimationFrame')
    mount()
    await notes()
    expect(raf).toHaveBeenCalled()
  })

  // A frame every 16 ms, as a screen would give, so a second of real time can be counted.
  const screenFrames = (): void => {
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation(
      (cb) => window.setTimeout(() => cb(performance.now()), 16) as unknown as number
    )
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => clearTimeout(id))
  }
  /** How many times the notes' drift and sway were redrawn during `ms` of real time. */
  const redraws = async (ms: number, during?: () => void): Promise<number> => {
    const spot = document.querySelector('.note-spot[data-state="shown"]')!
    const note = spot.querySelector('.note')!
    let n = 0
    const seen = new MutationObserver((m) => (n += m.length))
    seen.observe(spot, { attributes: true, attributeFilter: ['style'] })
    seen.observe(note, { attributes: true, attributeFilter: ['style'] })
    const until = performance.now() + ms
    while (performance.now() < until) {
      during?.()
      await new Promise((r) => setTimeout(r, 25))
    }
    seen.disconnect()
    return n / 2
  }

  it('while the pointer is still, still redraws the drift every frame, so it never stutters', async () => {
    vi.spyOn(document, 'hasFocus').mockReturnValue(true)
    screenFrames()
    mount()
    await notes()
    expect(await redraws(1000)).toBeGreaterThan(30)
  })

  it('draws the drift in fractions of a pixel with the pointer still, not whole-pixel steps', async () => {
    vi.spyOn(document, 'hasFocus').mockReturnValue(true)
    screenFrames()
    mount()
    await notes()
    await redraws(400)
    const spot = document.querySelector<HTMLElement>('.note-spot[data-state="shown"]')!
    const [x, y] = [...spot.style.transform.matchAll(/(-?[\d.]+)px/g)].map((m) => Number(m[1]))
    expect(Number.isInteger(x) && Number.isInteger(y)).toBe(false)
  })

  it('keeps every frame while the pointer moves, so the lean stays smooth', async () => {
    vi.spyOn(document, 'hasFocus').mockReturnValue(true)
    screenFrames()
    mount()
    await notes()
    let x = 300
    const n = await redraws(600, () =>
      fireEvent.pointerMove(window, { clientX: (x += 3), clientY: 300 })
    )
    expect(n).toBeGreaterThan(20)
  })

  // Before any test that fakes timers: a frame Motion asks for while timers are fake is lost, and
  // its springs stop for the rest of the file.
  it('a leaned note stands straight again when the window loses focus', async () => {
    vi.spyOn(document, 'hasFocus').mockReturnValue(true)
    screenFrames()
    mount()
    await notes()
    const spot = document.querySelector<HTMLElement>('.note-spot[data-state="shown"]')!
    const lean = spot.querySelector<HTMLElement>('.note-lean')!
    const x = parseFloat(spot.style.left) + 89 + 80
    const y = parseFloat(spot.style.top) + 32
    const leanOf = (): number =>
      Math.max(
        0,
        ...((lean.getAttribute('style') ?? '').match(/-?\d+(\.\d+)?/g) ?? ['0']).map((n) =>
          Math.abs(+n)
        )
      )
    // Under a busy machine the spring takes longer: keep the pointer there until the note leans.
    await waitFor(
      () => {
        fireEvent.pointerMove(window, { clientX: x, clientY: y })
        expect(leanOf()).toBeGreaterThan(1)
      },
      { timeout: 5000 }
    )
    fireEvent(window, new Event('blur'))
    await waitFor(() => expect(leanOf()).toBeLessThan(0.5), { timeout: 5000 })
  }, 15_000)

  it('does not animate when "Let them move" is off', async () => {
    vi.spyOn(document, 'hasFocus').mockReturnValue(true)
    const raf = vi.spyOn(window, 'requestAnimationFrame')
    mount({
      appearance: {
        notes: true,
        motion: false,
        topics: null,
        solid: false,
        sounds: true,
        soundVolume: 30,
        theme: 'system',
        look: FIRST_OPEN_CHOICE
      }
    })
    await notes()
    expect(raf).not.toHaveBeenCalled()
  })

  it('does not animate under Reduce Motion', async () => {
    vi.spyOn(document, 'hasFocus').mockReturnValue(true)
    const raf = vi.spyOn(window, 'requestAnimationFrame')
    window.matchMedia = vi.fn((q: string) => ({
      matches: q.includes('reduce'),
      media: q,
      addEventListener: () => undefined,
      removeEventListener: () => undefined
    })) as unknown as typeof window.matchMedia
    mount()
    await notes()
    expect(raf).not.toHaveBeenCalled()
    delete (window as { matchMedia?: unknown }).matchMedia
  })

  it('refreshes when the window regains focus', async () => {
    const { invoke } = mount()
    await notes()
    const before = invoke.mock.calls.filter(([c]) => c === 'home:notes').length
    fireEvent(window, new Event('focus'))
    await waitFor(() =>
      expect(invoke.mock.calls.filter(([c]) => c === 'home:notes').length).toBe(before + 1)
    )
  })

  it('asks only from the topics he chose, in his subject’s colour', async () => {
    mount({
      appearance: {
        notes: true,
        motion: false,
        topics: ['physics'],
        solid: false,
        sounds: true,
        soundVolume: 30,
        theme: 'system',
        look: FIRST_OPEN_CHOICE
      },
      own: [],
      subjects: [{ name: 'Physics', colour: '#7a5bb0' }]
    })
    const all = await notes()
    for (const b of all) {
      expect(b.dataset.topic).toBe('physics')
      expect(b.style.getPropertyValue('--c')).toBe('#7a5bb0')
    }
  })

  it('leaves a question uncoloured when no subject matches its topic', async () => {
    mount({
      appearance: {
        notes: true,
        motion: false,
        topics: ['music'],
        solid: false,
        sounds: true,
        soundVolume: 30,
        theme: 'system',
        look: FIRST_OPEN_CHOICE
      },
      own: [],
      subjects: [{ name: 'Physics', colour: '#7a5bb0' }]
    })
    await screen.findAllByRole('button')
    for (const b of screen.getAllByRole('button')) expect(b.style.getPropertyValue('--c')).toBe('')
  })

  it('moves a note out of the way when the column grows into it', async () => {
    // A narrow window: notes sit above and below the column.
    pane = rect(0, 0, 860, 900)
    column = rect(130, 300, 600, 200)
    let grew: (() => void) | null = null
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(cb: () => void) {
          grew = cb
        }
        observe = vi.fn()
        disconnect = vi.fn()
      }
    )
    vi.spyOn(Math, 'random').mockImplementation(seededRandom(1))
    mount()
    await notes()
    const spots = (): Array<{ y: number }> =>
      [...document.querySelectorAll<HTMLElement>('.note-spot')]
        .filter((el) => el.style.top)
        .map((el) => ({ y: parseFloat(el.style.top) }))
    // At least one sits below it, where the grown column will reach.
    expect(spots().some((s) => s.y >= 524 && s.y < 724)).toBe(true)
    // The box grows by 200 px as a long prompt types itself in.
    column = rect(130, 300, 600, 400)
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    act(() => grew?.())
    act(() => vi.advanceTimersByTime(300))
    vi.useRealTimers()
    await waitFor(() => {
      const now = spots()
      expect(now.length).toBeGreaterThan(0)
      // Nothing overlaps the grown column (300 to 700 px down), with its pad.
      for (const s of now) expect(s.y + 64 <= 300 - 24 || s.y >= 700 + 24).toBe(true)
    })
    vi.unstubAllGlobals()
  })

  it('moves a note out of the way when the column moves up without changing size', async () => {
    // A banner above the box closes: the box moves up and no observer reports it (2026-12-17).
    pane = rect(0, 0, 860, 900)
    column = rect(130, 400, 600, 200)
    vi.spyOn(Math, 'random').mockImplementation(seededRandom(8))
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'],
      shouldAdvanceTime: true
    })
    mount()
    await notes()
    // Where each note is drawn: its spot plus the drift offset the motion loop adds.
    const spots = (): Array<{ y: number }> =>
      [...document.querySelectorAll<HTMLElement>('.note-spot')]
        .filter((el) => el.style.top)
        .map((el) => {
          const shift = /translate3d\([^,]+,\s*([-\d.]+)px/.exec(el.style.transform)
          return { y: parseFloat(el.style.top) + (shift ? parseFloat(shift[1]) : 0) }
        })
    // One sits above it, where the moved column will be.
    expect(spots().some((s) => s.y + 64 > 250 - 24 && s.y < 400 - 24)).toBe(true)
    act(() => vi.advanceTimersByTime(300))
    column = rect(130, 250, 600, 200)
    act(() => vi.advanceTimersByTime(600))
    vi.useRealTimers()
    await waitFor(() => {
      const now = spots()
      expect(now.length).toBeGreaterThan(0)
      // Nothing overlaps the moved column (250 to 450 px down), with its pad.
      for (const s of now) expect(s.y + 64 <= 250 - 24 || s.y >= 450 + 24).toBe(true)
    })
  })

  /** Each placed note: its title (which note it is) and its spot in the pane. */
  const placed = async (): Promise<Array<{ title: string; x: number; y: number }>> => {
    await waitFor(() => {
      expect(document.querySelectorAll('.note-spot').length).toBeGreaterThan(3)
      expect(document.querySelectorAll('.note-spot[data-state="measuring"]')).toHaveLength(0)
    })
    return [...document.querySelectorAll<HTMLElement>('.note-spot')].map((el) => ({
      title: el.querySelector('.note-title')!.textContent ?? '',
      x: parseFloat(el.style.left),
      y: parseFloat(el.style.top)
    }))
  }
  const STILL: Appearance = {
    notes: true,
    motion: false,
    topics: null,
    solid: false,
    sounds: true,
    soundVolume: 30,
    theme: 'system',
    look: FIRST_OPEN_CHOICE
  }
  const NOTE = { w: 178, h: 64 }
  /** Whether a note at `p` lies wholly inside the pane (inset by 24) and clear of the column (grown
   * by 24). */
  const fits = (p: { x: number; y: number }): boolean => {
    const inside =
      p.x >= 24 && p.y >= 24 && p.x + NOTE.w <= pane.width - 24 && p.y + NOTE.h <= pane.height - 24
    const cx0 = column.left - pane.left - 24
    const cx1 = column.right - pane.left + 24
    const cy0 = column.top - pane.top - 24
    const cy1 = column.bottom - pane.top + 24
    const onColumn = p.x < cx1 && p.x + NOTE.w > cx0 && p.y < cy1 && p.y + NOTE.h > cy0
    return inside && !onColumn
  }

  it('places notes above and below the column, not only beside it', async () => {
    pane = rect(0, 0, 1200, 800)
    column = rect(400, 150, 400, 500)
    vi.spyOn(Math, 'random').mockImplementation(seededRandom(7))
    mount({ appearance: STILL })
    const all = await placed()
    // Some note sits straight above or below the column, in the band it spans.
    expect(
      all.some((p) => p.x + NOTE.w > 400 && p.x < 800 && (p.y + NOTE.h <= 150 || p.y >= 650))
    ).toBe(true)
    for (const p of all) expect(fits(p)).toBe(true)
  })

  it('keeps every note still when motion is off', async () => {
    vi.spyOn(document, 'hasFocus').mockReturnValue(true)
    mount({ appearance: STILL })
    const before = await placed()
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
    act(() => vi.advanceTimersByTime(2000))
    vi.useRealTimers()
    for (const el of document.querySelectorAll<HTMLElement>('.note-spot, .note'))
      expect(el.style.transform).toBe('')
    const after = await placed()
    expect(after.map((p) => [p.title, p.x, p.y])).toEqual(before.map((p) => [p.title, p.x, p.y]))
  })

  it('keeps notes where they were, scaled, after a window resize', async () => {
    pane = rect(0, 0, 1200, 800)
    column = rect(400, 150, 400, 500)
    // A seeded layout: with a random one, every note now and then sits where the smaller window
    // has no room for it (near an edge, or just beside the column), so none could stay put.
    vi.spyOn(Math, 'random').mockImplementation(seededRandom(3))
    mount({ appearance: STILL })
    const before = await placed()
    // The window shrinks to three quarters, the column with it.
    pane = rect(0, 0, 900, 600)
    column = rect(300, 112, 300, 375)
    fireEvent(window, new Event('resize'))
    await waitFor(() => {
      const after = [...document.querySelectorAll<HTMLElement>('.note-spot')]
      const scaled = after.filter((el) => {
        const was = before.find((b) => b.title === el.querySelector('.note-title')!.textContent)!
        return (
          Math.abs(parseFloat(el.style.left) - was.x * 0.75) < 0.01 &&
          Math.abs(parseFloat(el.style.top) - was.y * 0.75) < 0.01
        )
      })
      expect(scaled.length).toBeGreaterThan(0)
    })
    const after = await placed()
    // The same notes, none picked again, each still clear of the column and on the pane.
    expect(after.map((p) => p.title).sort()).toEqual(before.map((p) => p.title).sort())
    for (const p of after) expect(fits(p)).toBe(true)
  })

  it('moves or hides notes that no longer fit beside the column in a narrow window', async () => {
    pane = rect(0, 0, 1200, 800)
    column = rect(400, 150, 400, 500)
    vi.spyOn(Math, 'random').mockImplementation(seededRandom(11))
    mount({ appearance: STILL })
    const before = await placed()
    // Some notes sit beside the column, where the narrow window leaves no room.
    expect(before.some((p) => p.x + NOTE.w <= 376 || p.x >= 824)).toBe(true)
    // 700 px wide: the gaps beside the column (about 100 px) are narrower than a note.
    pane = rect(0, 0, 700, 800)
    column = rect(150, 150, 400, 500)
    fireEvent(window, new Event('resize'))
    await waitFor(() => {
      const now = [...document.querySelectorAll<HTMLElement>('.note-spot')].map((el) => ({
        x: parseFloat(el.style.left),
        y: parseFloat(el.style.top)
      }))
      expect(now.length).toBeGreaterThan(0)
      for (const p of now) expect(fits(p)).toBe(true)
    })
  })

  it('brings back the notes a narrow window hid once it widens again', async () => {
    pane = rect(0, 0, 1200, 800)
    column = rect(400, 150, 400, 500)
    mount({ appearance: STILL })
    const before = await placed()
    // So narrow that no note fits anywhere: every one is hidden.
    pane = rect(0, 0, 400, 800)
    column = rect(50, 100, 300, 600)
    fireEvent(window, new Event('resize'))
    await waitFor(() => expect(document.querySelectorAll('.note-spot')).toHaveLength(0))
    // Wide again: his own notes come back, and questions fill the margin up again.
    pane = rect(0, 0, 1200, 800)
    column = rect(400, 150, 400, 500)
    fireEvent(window, new Event('resize'))
    await waitFor(() => expect(document.querySelectorAll('.note-spot')).toHaveLength(before.length))
    const after = await placed()
    for (const title of ['Chain rule', 'Rounding too early', 'Lab report'])
      expect(after.map((p) => p.title)).toContain(title)
    expect(document.querySelectorAll('.note-question').length).toBe(before.length - 3)
    for (const p of after) expect(fits(p)).toBe(true)
  })

  /** Catches the 9 s swap timer, so a test can run it by hand. */
  const swapTimer = (): Array<() => void> => {
    const ticks: Array<() => void> = []
    vi.spyOn(window, 'setInterval').mockImplementation(((cb: () => void) => {
      ticks.push(cb)
      return ticks.length
    }) as unknown as typeof window.setInterval)
    return ticks
  }
  const leaving = (): number => document.querySelectorAll('.note-spot[data-state="leaving"]').length

  it('keeps its questions while the window is behind another app', async () => {
    const focus = vi.spyOn(document, 'hasFocus').mockReturnValue(false)
    const ticks = swapTimer()
    mount({
      appearance: {
        notes: true,
        motion: false,
        topics: null,
        solid: false,
        sounds: true,
        soundVolume: 30,
        theme: 'system',
        look: FIRST_OPEN_CHOICE
      }
    })
    await notes()
    act(() => ticks.forEach((f) => f()))
    expect(leaving()).toBe(0)
    // Back in front, the swaps go on.
    focus.mockReturnValue(true)
    act(() => ticks.forEach((f) => f()))
    expect(leaving()).toBe(1)
  })

  it('swaps a question only when a new one can take its place', async () => {
    vi.spyOn(document, 'hasFocus').mockReturnValue(true)
    const ticks = swapTimer()
    // Art has two questions, and both are on screen: there is nothing to swap in.
    mount({
      appearance: {
        notes: true,
        motion: false,
        topics: ['art'],
        solid: false,
        sounds: true,
        soundVolume: 30,
        theme: 'system',
        look: FIRST_OPEN_CHOICE
      },
      own: []
    })
    await waitFor(() => expect(document.querySelectorAll('.note-question')).toHaveLength(2))
    act(() => ticks.forEach((f) => f()))
    expect(leaving()).toBe(0)
  })

  it('says "Due today" for a deadline due today', async () => {
    const d = new Date()
    const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    mount({ own: [{ kind: 'deadline', key: 'own:2', title: 'Essay', due: today, colour: null }] })
    const all = await notes()
    expect(all[0].textContent).toContain('Due today')
  })
})
