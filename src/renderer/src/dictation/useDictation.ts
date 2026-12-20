/**
 * Dictation in the window (run 4). Pressing the dot opens the microphone; the sound goes to the
 * app in tenth-of-a-second pieces and the words come back while he speaks. Pressing again waits
 * for the last words; typing in the box, or leaving the screen, ends it at once.
 */
import { useCallback, useEffect, useId, useRef, useState, type RefObject } from 'react'
import { useTranslation } from 'react-i18next'
import {
  NOTHING_HEARD,
  SAMPLE_RATE,
  hear,
  localeFor,
  loudness,
  toPcm16,
  withHeard,
  type DictationEvent,
  type DictationProblem,
  type Heard
} from '../../../core/dictation/words'
import { DICTATION_EVENT } from '../../../shared/ipc'
import { useDictationPrefs } from './prefs'
import { setSoundQuiet } from '../sound/useSound'
// Kept as a file of its own: folded into the page, the app's safety rule blocks it (fix run A).
import workletUrl from './pcm-worklet.js?url&no-inline'

export type Listening = 'idle' | 'starting' | 'listening' | 'finishing'

/** How long the last words may take after he stops, before the dot gives up on them. */
const LAST_WORDS_MS = 4000

interface Live {
  before: string
  heard: Heard
  /** Every text this hook put in the box: anything else there is his own typing. */
  written: Set<string>
  stream?: MediaStream
  sound?: AudioContext
  node?: AudioWorkletNode
  unsubscribe?: () => void
  giveUp?: ReturnType<typeof setTimeout>
}

/** Only one box listens at a time: starting in another ends this one. */
let endOther: (() => void) | null = null

export function useDictation(
  text: string,
  setText: (text: string) => void
): {
  state: Listening
  problem: DictationProblem | null
  toggle: () => void
  /** Put on the dot: its `--voice` follows how loud he is, 0 to 1. */
  dot: RefObject<HTMLButtonElement | null>
} {
  const { i18n } = useTranslation()
  const prefs = useDictationPrefs()
  const [state, setState] = useState<Listening>('idle')
  const [problem, setProblem] = useState<DictationProblem | null>(null)
  const live = useRef<Live | null>(null)
  // A button sound must never land in a recording: the app is quiet from the moment the microphone
  // opens until it is let go.
  const quietKey = `dictation:${useId()}`
  useEffect(() => {
    setSoundQuiet(quietKey, state !== 'idle')
    return () => setSoundQuiet(quietKey, false)
  }, [state, quietKey])
  const dot = useRef<HTMLButtonElement | null>(null)

  const voice = (level: number): void => {
    dot.current?.style.setProperty('--voice', level.toFixed(2))
  }

  /** Lets go of the microphone and the helper. `now` drops words still on their way. */
  const release = useCallback((now: boolean): void => {
    const l = live.current
    if (!l) return
    l.stream?.getTracks().forEach((track) => track.stop())
    void l.sound?.close().catch(() => undefined)
    l.stream = undefined
    l.sound = undefined
    l.node = undefined
    voice(0)
    if (now) {
      clearTimeout(l.giveUp)
      l.unsubscribe?.()
      live.current = null
      void window.lc.invoke('dictation:stop', { now: true }).catch(() => undefined)
      setState('idle')
    }
  }, [])

  const drop = useCallback((): void => release(true), [release])

  const fail = useCallback(
    (code: DictationProblem): void => {
      drop()
      setProblem(code)
    },
    [drop]
  )

  const onWords = useCallback(
    (e: DictationEvent): void => {
      const l = live.current
      if (!l) return
      if (e.type === 'error') return fail(e.code)
      if (e.type === 'end') return drop()
      if (e.type === 'ready') return
      l.heard = hear(l.heard, e)
      const next = withHeard(l.before, l.heard)
      l.written.add(next)
      setText(next)
    },
    [drop, fail, setText]
  )

  const start = useCallback(async (): Promise<void> => {
    endOther?.()
    endOther = drop
    setProblem(null)
    setState('starting')
    const l: Live = { before: text, heard: NOTHING_HEARD, written: new Set([text]) }
    live.current = l
    try {
      l.stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true }
      })
    } catch {
      return fail('mic')
    }
    if (live.current !== l) return l.stream.getTracks().forEach((track) => track.stop())
    try {
      l.unsubscribe = window.lc.on(DICTATION_EVENT, onWords)
      const answer = await window.lc.invoke('dictation:start', {
        locale: localeFor(prefs.language, i18n.language)
      })
      if (!answer.ok) return fail(answer.code)
      const sound = new AudioContext({ sampleRate: SAMPLE_RATE })
      l.sound = sound
      await sound.audioWorklet.addModule(workletUrl)
      if (live.current !== l) return void sound.close()
      const node = new AudioWorkletNode(sound, 'lc-pcm')
      l.node = node
      node.port.onmessage = (m: MessageEvent<Float32Array | null>) => {
        if (m.data === null) return release(false)
        voice(loudness(m.data))
        void window.lc.invoke('dictation:sound', toPcm16(m.data).buffer as ArrayBuffer)
      }
      sound.createMediaStreamSource(l.stream).connect(node)
      // The node writes silence; joining it to the output keeps the sound thread calling it.
      node.connect(sound.destination)
      await sound.resume()
      setState('listening')
    } catch {
      fail('failed')
    }
  }, [drop, fail, i18n.language, onWords, prefs.language, release, text])

  /** He pressed the dot while it listened: take what is left of the sound, wait for the words. */
  const finish = useCallback((): void => {
    const l = live.current
    if (!l) return
    setState('finishing')
    l.node?.port.postMessage('flush')
    void window.lc.invoke('dictation:stop', {}).catch(() => undefined)
    l.giveUp = setTimeout(drop, LAST_WORDS_MS)
  }, [drop])

  const toggle = useCallback((): void => {
    if (state === 'idle') void start()
    else if (state === 'listening') finish()
    else drop()
  }, [drop, finish, start, state])

  // His own typing (or the box being sent and emptied) takes the box back from the dictation.
  // Words can arrive faster than the box redraws, so any text this hook wrote counts as its own.
  useEffect(() => {
    const l = live.current
    if (l && !l.written.has(text)) drop()
  }, [drop, text])

  useEffect(
    () => () => {
      if (endOther === drop) endOther = null
      drop()
    },
    [drop]
  )

  return { state, problem, toggle, dot }
}
