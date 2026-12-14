/** The window's copy of the dictation choices (run 4): where the dot lives, and the language. */
import { useSyncExternalStore } from 'react'
import { DEFAULT_PREFS, type DictationPrefs } from '../../../core/dictation/words'

let prefs: DictationPrefs = DEFAULT_PREFS
let asked = false
const watchers = new Set<() => void>()

/** Asks the app and keeps its answer. A window with no bridge (a test) keeps the defaults. */
function take(ask: () => Promise<DictationPrefs>): void {
  let answer: Promise<DictationPrefs>
  try {
    answer = ask()
  } catch {
    return
  }
  void Promise.resolve(answer)
    .then((next) => {
      if (!next || (next.place === prefs.place && next.language === prefs.language)) return
      prefs = next
      watchers.forEach((w) => w())
    })
    .catch(() => undefined)
}

/** Asked once, when the app opens (and by Settings): the dot itself never asks. */
export function loadDictationPrefs(): void {
  if (asked) return
  asked = true
  take(() => window.lc.invoke('dictation:prefs', undefined))
}

export function setDictationPrefs(change: Partial<DictationPrefs>): void {
  take(() => window.lc.invoke('dictation:set-prefs', change))
}

export function useDictationPrefs(): DictationPrefs {
  return useSyncExternalStore(
    (w) => {
      watchers.add(w)
      return () => watchers.delete(w)
    },
    () => prefs
  )
}
