// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render } from '@testing-library/react'
import { useRef, type JSX } from 'react'

const played = vi.hoisted(() => ({ calls: [] as string[], levels: [] as (number | undefined)[] }))
vi.mock('../../../src/renderer/src/sound/sounds', async (orig) => {
  const real = await orig<typeof import('../../../src/renderer/src/sound/sounds')>()
  return {
    ...real,
    loadSounds: vi.fn(async () => undefined),
    playSound: (name: string, level?: number) => {
      // The real gate (on/off, quiet) still decides: play only what it lets through.
      played.calls.push(name)
      played.levels.push(level)
    },
    configureSounds: vi.fn(real.configureSounds)
  }
})

import { configureSounds } from '../../../src/renderer/src/sound/sounds'
import {
  setSoundQuiet,
  soundsQuiet,
  startSounds,
  useVerdictSound
} from '../../../src/renderer/src/sound/useSound'

function Card({
  verdict,
  still = false,
  stage = false
}: {
  verdict?: string
  still?: boolean
  stage?: boolean
}): JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  useVerdictSound(verdict, still, ref)
  return stage ? (
    <div className="tour-stage">
      <div ref={ref} />
    </div>
  ) : (
    <div ref={ref} />
  )
}

describe('startSounds', () => {
  let stop: () => void
  beforeEach(() => {
    played.calls.length = 0
    stop = startSounds({ sounds: true, soundVolume: 30 })
  })
  afterEach(() => {
    stop()
    cleanup()
    vi.clearAllMocks()
  })

  it('clicks a light button softly and a primary one fully', () => {
    const { getByText } = render(
      <>
        <button className="btn btn-quiet">a</button>
        <button className="btn btn-primary">b</button>
      </>
    )
    fireEvent.click(getByText('a'))
    fireEvent.click(getByText('b'))
    expect(played.calls).toEqual(['soft', 'press'])
  })

  it('stays silent for links, plain buttons, text fields, disabled buttons and the tour stage', () => {
    const { getByText, getByRole } = render(
      <>
        <a href="#x">link</a>
        <button>plain</button>
        <input aria-label="field" />
        <button className="btn" disabled>
          off
        </button>
        <div className="tour-stage">
          <button className="btn">staged</button>
        </div>
      </>
    )
    fireEvent.click(getByText('link'))
    fireEvent.click(getByText('plain'))
    fireEvent.click(getByRole('textbox'))
    fireEvent.keyDown(getByRole('textbox'), { key: 'a' })
    fireEvent.mouseOver(getByText('plain'))
    fireEvent.click(getByText('off'))
    fireEvent.click(getByText('staged'))
    expect(played.calls).toEqual([])
  })

  it('follows the settings screen when sounds are changed', () => {
    const configure = vi.mocked(configureSounds)
    window.dispatchEvent(
      new CustomEvent('lc:appearance-changed', { detail: { sounds: false, soundVolume: 80 } })
    )
    expect(configure).toHaveBeenLastCalledWith(
      expect.objectContaining({ enabled: false, volume: 80 })
    )
  })

  it('is quiet while dictation (or anything else) asks for quiet', () => {
    expect(soundsQuiet()).toBe(false)
    setSoundQuiet('dictation:1', true)
    expect(soundsQuiet()).toBe(true)
    setSoundQuiet('dictation:1', false)
    expect(soundsQuiet()).toBe(false)
  })
})

describe('startSounds: range sliders', () => {
  let stop: () => void
  let clock = 1000
  const nudge = (el: Element): void => {
    el.dispatchEvent(new Event('input', { bubbles: true }))
    clock += 70
  }
  beforeEach(() => {
    played.calls.length = 0
    played.levels.length = 0
    clock = 1000
    vi.spyOn(performance, 'now').mockImplementation(() => clock)
    stop = startSounds({ sounds: true, soundVolume: 30 })
  })
  afterEach(() => {
    stop()
    cleanup()
    vi.restoreAllMocks()
  })

  it('ticks softly for each step of a range slider', () => {
    const { getByLabelText } = render(<input type="range" aria-label="time" />)
    nudge(getByLabelText('time'))
    nudge(getByLabelText('time'))
    expect(played.calls).toEqual(['knob', 'knob'])
    expect(played.levels).toEqual([0.4, 0.4])
  })

  it('is throttled: a fast drag ticks about every 60 ms, not on every event', () => {
    const { getByLabelText } = render(<input type="range" aria-label="time" />)
    const el = getByLabelText('time')
    for (let i = 0; i < 20; i++) {
      el.dispatchEvent(new Event('input', { bubbles: true }))
      clock += 10
    }
    expect(played.calls.length).toBe(4)
  })

  it('leaves other inputs, a disabled slider, the sound volume slider and the tour stage alone', () => {
    const { getByLabelText } = render(
      <>
        <input aria-label="text" />
        <input type="range" aria-label="off" disabled />
        <input type="range" aria-label="volume" data-no-tick="" />
        <div className="tour-stage">
          <input type="range" aria-label="staged" />
        </div>
      </>
    )
    for (const name of ['text', 'off', 'volume', 'staged']) nudge(getByLabelText(name))
    expect(played.calls).toEqual([])
  })
})

describe('useVerdictSound', () => {
  beforeEach(() => {
    played.calls.length = 0
  })
  afterEach(cleanup)

  it('plays the right tone once when a correct verdict arrives', () => {
    const { rerender } = render(<Card />)
    rerender(<Card verdict="correct" />)
    rerender(<Card verdict="correct" />)
    expect(played.calls).toEqual(['on'])
  })

  it('plays the wrong tone for an incorrect verdict, and nothing for judge', () => {
    render(<Card verdict="incorrect" />)
    expect(played.calls).toEqual(['off'])
    played.calls.length = 0
    cleanup()
    render(<Card verdict="judge" />)
    expect(played.calls).toEqual([])
  })

  it('is silent for a check answered before it appeared', () => {
    render(<Card verdict="correct" still />)
    expect(played.calls).toEqual([])
  })

  it('is silent on the tour stage', () => {
    render(<Card verdict="correct" stage />)
    expect(played.calls).toEqual([])
  })
})
