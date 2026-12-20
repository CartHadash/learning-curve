/**
 * The button sounds (v0.3.0 design §5): a tiny Web Audio player for five short sounds from
 * Josh W. Comeau's "Button Sounds" (MIT, resources/sounds/LICENSE). Each file holds several
 * samples of one sound, so a click is never exactly the same twice: one is picked at random
 * each time. The player plays nothing until the settings have been read, nothing while sounds
 * are off or muted, and at most one sound every 40 ms. A sound never makes anything wait: the
 * first play of a sound loads its file, and every failure is silent.
 */

export type SoundName = 'knob' | 'press' | 'soft' | 'on' | 'off'

/** What the player needs from the page; tests give it a made-up one. */
export interface SoundDeps {
  context: () => AudioContext
  /** The bytes of one sound's file. */
  load: (name: SoundName) => Promise<ArrayBuffer>
  now: () => number
}

interface Setup {
  enabled: boolean
  /** 0 to 100. */
  volume: number
  /** True while the app must stay quiet (voice dictation). */
  muted: () => boolean
}

/** Samples per file, and the part of each one that plays (seconds). */
const SOUNDS: Record<SoundName, { samples: number; length: number }> = {
  // A click: the press of the key, a fifth of a second.
  knob: { samples: 8, length: 0.19 },
  press: { samples: 8, length: 0.19 },
  soft: { samples: 7, length: 0.19 },
  // The two tones ring, so they play press and release together.
  on: { samples: 4, length: 0.99 },
  off: { samples: 4, length: 0.99 }
}

/** The shortest time between two sounds. */
export const SOUND_GAP_MS = 40

let setup: Setup = { enabled: false, volume: 30, muted: () => false }
let lastAt = -Infinity
let context: AudioContext | null = null
const buffers = new Map<SoundName, AudioBuffer>()
const loading = new Map<SoundName, Promise<AudioBuffer | null>>()

const realDeps: SoundDeps = {
  context: () => new AudioContext(),
  load: async (name) => {
    const bytes = await window.lc.invoke('sound:sample', { name })
    return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
  },
  now: () => performance.now()
}
let deps: SoundDeps = realDeps

/** Tests give the player their own audio, or nothing (null) to put the real one back. */
export function __setSoundDepsForTests(d: SoundDeps | null): void {
  deps = d ?? realDeps
  context = null
  lastAt = -Infinity
  buffers.clear()
  loading.clear()
}

/** Sets whether sounds play, how loud (0 to 100) and when to stay quiet. */
export function configureSounds(o: Setup): void {
  setup = o
}

function audio(): AudioContext {
  context ??= deps.context()
  return context
}

function fetchBuffer(name: SoundName): Promise<AudioBuffer | null> {
  const known = buffers.get(name)
  if (known) return Promise.resolve(known)
  let pending = loading.get(name)
  if (!pending) {
    pending = deps
      .load(name)
      .then((bytes) => audio().decodeAudioData(bytes))
      .then((buffer) => {
        buffers.set(name, buffer)
        return buffer
      })
      .catch(() => {
        // Sound is a nicety: a file that won't load is tried again on the next play.
        loading.delete(name)
        return null
      })
    loading.set(name, pending)
  }
  return pending
}

/** Gets every sound ready, so the first click is not the one that loads it. */
export async function loadSounds(): Promise<void> {
  await Promise.all((Object.keys(SOUNDS) as SoundName[]).map(fetchBuffer))
}

function start(name: SoundName, buffer: AudioBuffer, gainValue: number): void {
  const ctx = audio()
  if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined)
  const { samples, length } = SOUNDS[name]
  const sample = Math.min(samples - 1, Math.floor(Math.random() * samples))
  const gain = ctx.createGain()
  gain.gain.value = gainValue
  const source = ctx.createBufferSource()
  source.buffer = buffer
  source.connect(gain)
  gain.connect(ctx.destination)
  // Sample n (counting from 1) starts at n seconds in the file.
  source.start(0, sample + 1, length)
}

/**
 * Plays one of the sound's samples, unless sounds are off, muted or too close to the last.
 * `level` (0 to 1) scales the set volume, for the sounds meant to be barely there.
 */
export function playSound(name: SoundName, level = 1): void {
  if (!setup.enabled || setup.muted()) return
  const gain = (Math.min(100, Math.max(0, setup.volume)) / 100) * Math.min(1, Math.max(0, level))
  if (gain === 0) return
  const now = deps.now()
  if (now - lastAt < SOUND_GAP_MS) return
  lastAt = now
  const ready = buffers.get(name)
  try {
    if (ready) return start(name, ready, gain)
    void fetchBuffer(name)
      .then((buffer) => {
        if (buffer) start(name, buffer, gain)
      })
      .catch(() => undefined)
  } catch {
    // Never let a sound break the click that asked for it.
  }
}
