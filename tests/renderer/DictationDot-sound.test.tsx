// @vitest-environment jsdom
import { useState, type JSX } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import {
  __setSoundDepsForTests,
  configureSounds,
  loadSounds,
  type SoundDeps
} from '../../src/renderer/src/sound/sounds'
import { setSoundQuiet, soundsQuiet } from '../../src/renderer/src/sound/useSound'

// The real hook needs a microphone: this stand-in keeps its one sound-related habit, going quiet
// from the moment the state is not idle, and lets the test say when the microphone is let go.
const control = vi.hoisted(() => ({ release: (): void => undefined }))
vi.mock('../../src/renderer/src/dictation/useDictation', async () => {
  const react = await import('react')
  const sound = await import('../../src/renderer/src/sound/useSound')
  return {
    useDictation: () => {
      const [state, setState] = react.useState<'idle' | 'listening'>('idle')
      react.useEffect(() => {
        sound.setSoundQuiet('test-dictation', state !== 'idle')
        return () => sound.setSoundQuiet('test-dictation', false)
      }, [state])
      control.release = () => setState('idle')
      return {
        state,
        problem: null,
        toggle: () => setState((s) => (s === 'idle' ? 'listening' : s)),
        dot: react.useRef(null)
      }
    }
  }
})
import { DictationDot } from '../../src/renderer/src/dictation/DictationDot'

let clock = 1000
const started: number[] = []
function deps(): SoundDeps {
  const context = {
    state: 'running',
    destination: {},
    resume: async () => undefined,
    decodeAudioData: async () => ({ duration: 9 }),
    createGain: () => ({ gain: { value: 1 }, connect: () => undefined }),
    createBufferSource: () => ({
      buffer: null,
      connect: () => undefined,
      start: () => void started.push(clock)
    })
  }
  return { context: () => context as never, load: async () => new ArrayBuffer(8), now: () => clock }
}

function Host(): JSX.Element {
  const [text, setText] = useState('')
  return (
    <div className="composer-row">
      <DictationDot text={text} onText={setText} />
    </div>
  )
}

beforeEach(async () => {
  started.length = 0
  clock = 1000
  vi.stubGlobal('lc', {
    invoke: vi.fn().mockResolvedValue(undefined),
    on: vi.fn(() => () => undefined)
  })
  __setSoundDepsForTests(deps())
  configureSounds({ enabled: true, volume: 30, muted: soundsQuiet })
  await loadSounds()
})
afterEach(() => {
  cleanup()
  setSoundQuiet('test-dictation', false)
  __setSoundDepsForTests(null)
  vi.unstubAllGlobals()
})

describe('DictationDot sounds', () => {
  it('a press that starts dictation sounds, though the app goes quiet right after it', () => {
    const { container } = render(<Host />)
    const dot = container.querySelector<HTMLElement>('.dictate-dot')!
    fireEvent.click(dot, { detail: 1 })
    expect(started).toHaveLength(1)
    expect(soundsQuiet()).toBe(true)
  })

  it('a press that stops it sounds once the microphone is let go, not before', () => {
    const { container } = render(<Host />)
    const dot = container.querySelector<HTMLElement>('.dictate-dot')!
    fireEvent.click(dot, { detail: 1 })
    clock += 500
    fireEvent.click(dot, { detail: 1 })
    expect(started).toHaveLength(1)
    clock += 100
    act(() => control.release())
    expect(started).toHaveLength(2)
  })

  it('dictation ending by itself (typing, leaving) makes no sound', () => {
    const { container } = render(<Host />)
    const dot = container.querySelector<HTMLElement>('.dictate-dot')!
    fireEvent.click(dot, { detail: 1 })
    clock += 500
    act(() => control.release())
    expect(started).toHaveLength(1)
  })
})
