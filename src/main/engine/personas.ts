/**
 * The tutor personas (tutor personas design 2026-12-03; split into two choices in the fix round
 * 2026-12-13). A lesson is taught by a voice (a built-in, or one of his own `.md` files in a
 * folder he can open) in a lesson shape; practice has a marker and a pace instead. Files are read
 * fresh on every call (they are small), so an edit counts from his next message. Nothing here
 * calls Claude.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  BUILT_IN_PERSONA_IDS,
  DEFAULT_PRACTICE_STYLE,
  LESSON_SHAPE_IDS,
  MARKER_IDS,
  PACE_IDS,
  PERSONA_FILE_ID,
  isPracticeStyle,
  joinStyle,
  lessonStyle,
  parsePersona,
  practiceStyle,
  type BuiltInPersonaId,
  type LessonShapeId,
  type MarkerId,
  type PaceId,
  type Persona,
  type PersonaEntry,
  type PersonaList,
  type PersonaUse,
  type StyleEntry
} from '../../core/personas/persona'
import guided from './prompts/personas/guided.md?raw'
import socratic from './prompts/personas/socratic.md?raw'
import examCoach from './prompts/personas/exam-coach.md?raw'
import handsOn from './prompts/personas/hands-on.md?raw'
import teachItBack from './prompts/personas/teach-it-back.md?raw'
import spotTheMistake from './prompts/personas/spot-the-mistake.md?raw'
import balanced from './prompts/shapes/balanced.md?raw'
import bigPicture from './prompts/shapes/big-picture.md?raw'
import stepByStep from './prompts/shapes/step-by-step.md?raw'
import detailed from './prompts/shapes/detailed.md?raw'
import quick from './prompts/shapes/quick.md?raw'
import examplesFirst from './prompts/shapes/examples-first.md?raw'
import coach from './prompts/practice-styles/coach.md?raw'
import examiner from './prompts/practice-styles/examiner.md?raw'
import calm from './prompts/practice-styles/calm.md?raw'
import drill from './prompts/practice-styles/drill.md?raw'
import examPace from './prompts/practice-styles/exam-pace.md?raw'
import folderReadme from './prompts/personas/README-for-folder.md?raw'
import { tMain } from '../language/i18n'

type BuiltInPartId = BuiltInPersonaId | LessonShapeId | MarkerId | PaceId

const BUILT_IN_TEXT: Record<BuiltInPartId, string> = {
  guided,
  socratic,
  'exam-coach': examCoach,
  'hands-on': handsOn,
  'teach-it-back': teachItBack,
  'spot-the-mistake': spotTheMistake,
  balanced,
  'big-picture': bigPicture,
  'step-by-step': stepByStep,
  detailed,
  quick,
  'examples-first': examplesFirst,
  coach,
  examiner,
  calm,
  drill,
  'exam-pace': examPace
}

/** The built-in voices, in the order they are listed. */
export const BUILT_IN_IDS = BUILT_IN_PERSONA_IDS

/** The voice every lesson uses until he picks another default. */
export const FALLBACK_PERSONA = 'guided'
const DEFAULT_KEY = 'persona_default'
const PRACTICE_KEY = 'practice_style_default'

export type { PersonaEntry }

export function isBuiltInPersona(id: string): id is BuiltInPersonaId {
  return (BUILT_IN_PERSONA_IDS as readonly string[]).includes(id)
}

/** A built-in voice, shape, marker or pace. The texts ship with the app and are checked by the tests. */
export function builtInPersona(id: BuiltInPartId): Persona {
  const r = parsePersona(id, BUILT_IN_TEXT[id])
  if (!r.ok) throw new Error(`Built-in persona ${id}: ${r.problem}`)
  return r.persona
}

/** A built-in part as the pickers show it, in his language. */
function entry(id: BuiltInPartId): StyleEntry {
  const p = builtInPersona(id)
  return {
    id,
    name: tMain(`personas.${id}.name`, { defaultValue: p.name }),
    description: tMain(`personas.${id}.description`, { defaultValue: p.description })
  }
}

export class PersonaLibrary {
  constructor(
    private readonly deps: {
      dir: string
      settings: { get(key: string): string | null; set(key: string, value: string | null): void }
    }
  ) {}

  /** Makes his folder, with a README explaining the format, if either is missing. */
  ensureFolder(): void {
    mkdirSync(this.deps.dir, { recursive: true })
    const readme = join(this.deps.dir, 'README.md')
    if (!existsSync(readme)) writeFileSync(readme, folderReadme)
  }

  /** The voices: built-ins first, then his files sorted by name; broken files carry their problem. */
  list(): PersonaEntry[] {
    // Only the list he reads is translated: get/resolve keep the English name Claude is given.
    const builtIns = BUILT_IN_IDS.map((id): PersonaEntry => ({ ...entry(id), builtIn: true }))
    const mine = this.files().map((file): PersonaEntry => {
      const id = `file:${file}`
      const r = this.read(id, file)
      return r.ok
        ? { id, name: r.persona.name, description: r.persona.description, builtIn: false }
        : { id, name: file, description: '', builtIn: false, problem: r.problem }
    })
    mine.sort((a, b) => a.name.localeCompare(b.name))
    return [...builtIns, ...mine]
  }

  /** Everything the pickers offer, and both defaults. */
  all(): PersonaList {
    return {
      entries: this.list(),
      defaultId: this.defaultId(),
      shapes: LESSON_SHAPE_IDS.map(entry),
      markers: MARKER_IDS.map(entry),
      paces: PACE_IDS.map(entry),
      practiceDefaultId: this.practiceDefaultId()
    }
  }

  /** A usable voice by id, or null for an unknown, missing or broken one. */
  get(id: string): Persona | null {
    if (isBuiltInPersona(id)) return builtInPersona(id)
    const m = PERSONA_FILE_ID.exec(id)
    if (!m) return null
    const r = this.read(id, m[1])
    return r.ok ? r.persona : null
  }

  /** New lessons' style, `voice|shape`: Guided in the balanced shape until he picks. */
  defaultId(): string {
    const { voice, shape } = lessonStyle(this.deps.settings.get(DEFAULT_KEY))
    return joinStyle(voice && this.get(voice) ? voice : FALLBACK_PERSONA, shape)
  }

  /** New practice's style, `marker|pace`: Coach at a calm pace until he picks. */
  practiceDefaultId(): string {
    const v = this.deps.settings.get(PRACTICE_KEY)
    return v && isPracticeStyle(v) ? v : DEFAULT_PRACTICE_STYLE
  }

  /**
   * Sets a default: a practice pair sets practice's; anything else sets the lessons' voice and,
   * when it names one, the shape (a voice alone keeps the current shape).
   */
  setDefault(id: string): void {
    if (isPracticeStyle(id)) return this.deps.settings.set(PRACTICE_KEY, id)
    const next = lessonStyle(id)
    if (!next.voice || !this.get(next.voice))
      throw new Error(tMain('main.engine.personas.cant_use'))
    const shape = id.includes('|') ? next.shape : lessonStyle(this.defaultId()).shape
    this.deps.settings.set(DEFAULT_KEY, joinStyle(next.voice, shape))
  }

  /**
   * What a session is taught in. A lesson (or side question): its voice when usable, else the
   * default voice, with its shape; `fellBack` says its chosen voice was lost (deleted or broken),
   * so the lesson can say so once. Practice: its marker and pace, else the practice default.
   */
  resolve(
    id: string | null,
    use: PersonaUse = 'lesson'
  ): { persona: Persona; shape?: Persona; fellBack: boolean } {
    if (use === 'practice') {
      const p = practiceStyle(id) ?? practiceStyle(this.practiceDefaultId())!
      return { persona: builtInPersona(p.marker), shape: builtInPersona(p.pace), fellBack: false }
    }
    const own = lessonStyle(id)
    const fallback = lessonStyle(this.defaultId())
    const voice = own.voice ? this.get(own.voice) : null
    const shape = builtInPersona(id ? own.shape : fallback.shape)
    if (voice) return { persona: voice, shape, fellBack: false }
    const persona = this.get(fallback.voice ?? FALLBACK_PERSONA) ?? builtInPersona(FALLBACK_PERSONA)
    return { persona, shape, fellBack: own.voice !== null }
  }

  private files(): string[] {
    try {
      return readdirSync(this.deps.dir).filter(
        (f) => f.toLowerCase().endsWith('.md') && f !== 'README.md' && !f.startsWith('.')
      )
    } catch {
      return []
    }
  }

  private read(id: string, file: string): ReturnType<typeof parsePersona> {
    try {
      return parsePersona(id, readFileSync(join(this.deps.dir, file), 'utf8'), tMain)
    } catch {
      return { ok: false, problem: tMain('main.engine.personas.unreadable') }
    }
  }
}
