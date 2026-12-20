import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  __setSoundDepsForTests,
  configureSounds,
  loadSounds,
  playSound,
  type SoundDeps
} from '../../../src/renderer/src/sound/sounds'

interface Started {
  gain: number
  offset: number
  duration: number
}

/** A made-up audio context that only records what would have played. */
function fakeAudio(): { deps: SoundDeps; started: Started[]; clock: { now: number } } {
  const started: Started[] = []
  const clock = { now: 1000 }
  const context = {
    state: 'running',
    destination: {},
    resume: vi.fn(async () => undefined),
    decodeAudioData: vi.fn(async () => ({ duration: 9 })),
    createGain: () => ({ gain: { value: 1 }, connect: vi.fn() }),
    createBufferSource: () => ({
      buffer: null,
      connect(node: { gain: { value: number } }) {
        this.gain = node.gain
      },
      gain: { value: 1 },
      start(_when: number, offset: number, duration: number) {
        started.push({ gain: this.gain.value, offset, duration })
      }
    })
  }
  return {
    started,
    clock,
    deps: {
      context: () => context as never,
      load: async () => new ArrayBuffer(8),
      now: () => clock.now
    }
  }
}

describe('sounds', () => {
  let audio: ReturnType<typeof fakeAudio>
  beforeEach(async () => {
    audio = fakeAudio()
    __setSoundDepsForTests(audio.deps)
    configureSounds({ enabled: true, volume: 30, muted: () => false })
    await loadSounds()
  })
  afterEach(() => {
    vi.restoreAllMocks()
    __setSoundDepsForTests(null)
  })

  it('a level scales the set volume, for the sounds meant to be barely there', () => {
    playSound('knob', 0.4)
    expect(audio.started[0].gain).toBeCloseTo(0.12)
  })

  it('plays nothing when disabled', () => {
    configureSounds({ enabled: false, volume: 30, muted: () => false })
    playSound('soft')
    expect(audio.started).toHaveLength(0)
  })

  it('plays nothing while muted() is true, and plays again when it is not', () => {
    let mute = true
    configureSounds({ enabled: true, volume: 30, muted: () => mute })
    playSound('soft')
    expect(audio.started).toHaveLength(0)
    mute = false
    playSound('soft')
    expect(audio.started).toHaveLength(1)
  })

  it('plays at most one sound per 40 ms', () => {
    playSound('soft')
    audio.clock.now += 10
    playSound('press')
    expect(audio.started).toHaveLength(1)
    audio.clock.now += 40
    playSound('press')
    expect(audio.started).toHaveLength(2)
  })

  it('picks a random sample of the sound', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0)
    playSound('soft')
    // The first sample's press starts at one second, and lasts a fifth of one.
    expect(audio.started[0]).toMatchObject({ offset: 1, duration: 0.19 })
    audio.clock.now += 100
    // Soft has seven samples: the last one starts at seven seconds.
    vi.spyOn(Math, 'random').mockReturnValue(0.999)
    playSound('soft')
    expect(audio.started[1]).toMatchObject({ offset: 7, duration: 0.19 })
  })

  it('plays the toggle tones with their ring', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0)
    playSound('on')
    expect(audio.started[0].duration).toBeGreaterThan(0.5)
  })

  it('sets the gain to the volume out of 100, and clamps it', () => {
    playSound('soft')
    expect(audio.started[0].gain).toBeCloseTo(0.3)
    configureSounds({ enabled: true, volume: 250, muted: () => false })
    audio.clock.now += 100
    playSound('soft')
    expect(audio.started[1].gain).toBe(1)
    configureSounds({ enabled: true, volume: -5, muted: () => false })
    audio.clock.now += 100
    playSound('soft')
    // Volume 0 is silence: nothing is started.
    expect(audio.started).toHaveLength(2)
  })

  it('loads a sound it has not got yet, then plays it', async () => {
    __setSoundDepsForTests(audio.deps) // a fresh cache
    configureSounds({ enabled: true, volume: 30, muted: () => false })
    playSound('knob')
    expect(audio.started).toHaveLength(0)
    await vi.waitFor(() => expect(audio.started).toHaveLength(1))
  })

  it('never throws when the file cannot be loaded', async () => {
    __setSoundDepsForTests({ ...audio.deps, load: async () => Promise.reject(new Error('gone')) })
    configureSounds({ enabled: true, volume: 30, muted: () => false })
    expect(() => playSound('knob')).not.toThrow()
    await new Promise((r) => setTimeout(r, 0))
    expect(audio.started).toHaveLength(0)
  })

  it('plays nothing before it has been configured', () => {
    __setSoundDepsForTests(audio.deps)
    configureSounds({ enabled: false, volume: 30, muted: () => false })
    playSound('press')
    expect(audio.started).toHaveLength(0)
  })
})
