/**
 * A tutor persona (tutor personas design 2026-12-03): one Markdown file, a short header with its
 * name and description, then instructions that change how Claude teaches and writes. Built-ins
 * ship with the app; his own live in a folder. The method itself (probe, plan, one check per
 * step, the tools) never changes with the persona.
 */
import { tEn, type TFunction } from '../../shared/i18n'
import { readMdHeader } from '../common/md-header'

/**
 * The built-in voices (who teaches), in the order they are listed. His own files are voices too.
 * Their texts ship with the main process.
 */
export const BUILT_IN_PERSONA_IDS = [
  'guided',
  'socratic',
  'exam-coach',
  'hands-on',
  'teach-it-back',
  'spot-the-mistake'
] as const
export type BuiltInPersonaId = (typeof BUILT_IN_PERSONA_IDS)[number]

/** How a lesson is built, chosen beside the voice (fix round 2026-12-13). */
export const LESSON_SHAPE_IDS = [
  'balanced',
  'big-picture',
  'step-by-step',
  'detailed',
  'quick',
  'examples-first'
] as const
export type LessonShapeId = (typeof LESSON_SHAPE_IDS)[number]
/** Practice has its own pair: how answers are marked, and the pace of the set. */
export const MARKER_IDS = ['coach', 'examiner'] as const
export type MarkerId = (typeof MARKER_IDS)[number]
export const PACE_IDS = ['calm', 'drill', 'exam-pace'] as const
export type PaceId = (typeof PACE_IDS)[number]

/**
 * Who the tutor is in a project (project roles design 2026-12-21): a project is his to make, so
 * it has roles in place of a lesson's voice and shape. Stored as `role:<id>`; one of his own
 * files can be the role too, stored as its file id on its own.
 */
export const PROJECT_ROLE_IDS = ['mentor', 'supervisor', 'client', 'rubber-duck'] as const
export type ProjectRoleId = (typeof PROJECT_ROLE_IDS)[number]
export const DEFAULT_PROJECT_ROLE: ProjectRoleId = 'mentor'
const ROLE_PREFIX = 'role:'
/** A built-in role as it is stored, such as `role:client`. */
export const roleValue = (id: ProjectRoleId): string => `${ROLE_PREFIX}${id}`

export const DEFAULT_SHAPE: LessonShapeId = 'balanced'
export const DEFAULT_PRACTICE_STYLE = 'coach|calm'

/** One of his files: a plain file name in his folder, never a path. */
export const PERSONA_FILE_ID = /^file:([^/\\]+\.md)$/i

const has = (list: readonly string[], v: string): boolean => list.includes(v)

/** A stored pair is `first|second`; one value alone is a style stored before the split. */
export const joinStyle = (a: string, b: string): string => `${a}|${b}`

/** A practice pair such as `examiner|drill`. */
export function isPracticeStyle(v: unknown): boolean {
  if (typeof v !== 'string') return false
  const [m, p, extra] = v.split('|')
  return extra === undefined && has(MARKER_IDS, m) && p !== undefined && has(PACE_IDS, p)
}

/** The built-in role a stored value names (`role:<id>`), or null. */
export function builtInRole(v: unknown): ProjectRoleId | null {
  if (typeof v !== 'string' || !v.startsWith(ROLE_PREFIX)) return null
  const id = v.slice(ROLE_PREFIX.length)
  return has(PROJECT_ROLE_IDS, id) ? (id as ProjectRoleId) : null
}

/** A value a project reads as its own role: a built-in role, or one of his files on its own. */
export function isProjectRole(v: unknown): v is string {
  return typeof v === 'string' && (builtInRole(v) !== null || PERSONA_FILE_ID.test(v))
}

/**
 * A project's role from any stored value: a built-in role, or one of his files. Anything else (a
 * lesson voice, a practice pair, nothing) reads as Mentor.
 */
export function projectRole(v: string | null | undefined): {
  role: ProjectRoleId | null
  file: string | null
} {
  const role = builtInRole(v)
  if (role) return { role, file: null }
  if (v && PERSONA_FILE_ID.test(v)) return { role: null, file: v }
  return { role: DEFAULT_PROJECT_ROLE, file: null }
}

/**
 * A lesson's voice and shape from the stored value. Values stored before the split still read:
 * an old style that was really a shape (Quick, Step by step, Big picture, Examples first) becomes
 * Guided in that shape; any other old style is a voice in the balanced shape. A practice pair has
 * no voice.
 */
export function lessonStyle(v: string | null | undefined): {
  voice: string | null
  shape: LessonShapeId
} {
  if (!v || isPracticeStyle(v) || builtInRole(v)) return { voice: null, shape: DEFAULT_SHAPE }
  const i = v.lastIndexOf('|')
  const tail = v.slice(i + 1)
  if (i > 0 && has(LESSON_SHAPE_IDS, tail))
    return { voice: v.slice(0, i), shape: tail as LessonShapeId }
  if (has(LESSON_SHAPE_IDS, v)) return { voice: 'guided', shape: v as LessonShapeId }
  return { voice: v, shape: DEFAULT_SHAPE }
}

/**
 * A practice session's marker and pace, or null for a value that is not a practice pair. An old
 * single style maps to the nearest pair: Exam coach marks as an examiner, Quick drills, the rest
 * coach at a calm pace.
 */
export function practiceStyle(
  v: string | null | undefined
): { marker: MarkerId; pace: PaceId } | null {
  if (!v) return null
  if (isPracticeStyle(v)) {
    const [marker, pace] = v.split('|') as [MarkerId, PaceId]
    return { marker, pace }
  }
  if (v === 'exam-coach') return { marker: 'examiner', pace: 'calm' }
  if (v === 'quick') return { marker: 'coach', pace: 'drill' }
  return { marker: 'coach', pace: 'calm' }
}

/**
 * A stored style that can be read: a voice (built-in or a well-formed file id, which may still be
 * missing), a voice with its shape, a practice pair, or an old single style.
 */
export function isPersonaId(v: unknown): v is string {
  if (typeof v !== 'string') return false
  if (isPracticeStyle(v) || builtInRole(v)) return true
  const i = v.lastIndexOf('|')
  const head = i > 0 && has(LESSON_SHAPE_IDS, v.slice(i + 1)) ? v.slice(0, i) : v
  return (
    has(BUILT_IN_PERSONA_IDS, head) || has(LESSON_SHAPE_IDS, head) || PERSONA_FILE_ID.test(head)
  )
}

export interface Persona {
  /** A built-in id such as `quick`, or `file:<name>.md` for one of his. */
  id: string
  name: string
  description: string
  /** The instructions under the header. */
  body: string
}

/** A persona as the lists show it: built-ins first, then his files. */
export type PersonaEntry = {
  id: string
  name: string
  description: string
  builtIn: boolean
  /** Why one of his files can't be used; such a persona is never sent to Claude. */
  problem?: string
}

/** A built-in lesson shape, marker or pace as the pickers show it. */
export type StyleEntry = { id: string; name: string; description: string }

/** Every voice and the other choices, and the styles new lessons and practice start in. */
export interface PersonaList {
  /** The voices: built-ins first, then his files. */
  entries: PersonaEntry[]
  /** New lessons' style, `voice|shape`. */
  defaultId: string
  shapes: StyleEntry[]
  markers: StyleEntry[]
  paces: StyleEntry[]
  /** New practice's style, `marker|pace`. */
  practiceDefaultId: string
  /** The built-in project roles (project roles design 2026-12-21); his files can be roles too. */
  roles: StyleEntry[]
  /** New projects' role: `role:<id>`, or one of his files. */
  projectDefaultId: string
}

export type PersonaFile = { ok: true; persona: Persona } | { ok: false; problem: string }

/** A longer file is refused, so one persona can't swamp the lesson's own instructions. */
export const MAX_PERSONA_CHARS = 6000

/**
 * Reads a persona file: `---`, `name:` and `description:` lines, `---`, then the instructions.
 * `t` writes the problem he sees for a broken file (English by default).
 */
export function parsePersona(id: string, raw: string, t: TFunction = tEn): PersonaFile {
  const NO_NAME = t('main.engine.personas.no_name')
  if (raw.length > MAX_PERSONA_CHARS)
    return { ok: false, problem: t('main.engine.personas.too_long') }
  const file = readMdHeader(raw)
  const name = file?.fields.get('name')
  if (!file || !name) return { ok: false, problem: NO_NAME }
  const { fields, body } = file
  if (!body) return { ok: false, problem: t('main.engine.personas.no_body') }
  return { ok: true, persona: { id, name, description: fields.get('description') ?? '', body } }
}

/** The kinds of Claude call a persona reaches; each takes a different part of it. */
export type PersonaUse = 'lesson' | 'side' | 'practice' | 'project'

/**
 * The system prompt with a persona added after it, fenced so its own headings never read as part
 * of the method. The wrapper is fixed per kind of call, so the prompt only changes when the
 * persona does and the cached prefix holds from turn to turn.
 */
export function withPersona(base: string, p: Persona, use: PersonaUse, second?: Persona): string {
  if (use === 'practice') {
    // Practice: p is the marker and second the pace. Never a teaching voice.
    const pace = second
      ? `\n\nPace: ${second.name}. It decides how quickly problems come and when feedback is ` +
        `given.\n\n<pace>\n${second.body}\n</pace>`
      : ''
    return (
      `${base}\n\nMarking: ${p.name}. It decides how strictly you mark and how much help you ` +
      'give around an answer. The practice rules above decide what you pose and when, and you ' +
      'never teach before a problem. The marking may hold back hints and the pace may shorten ' +
      'feedback; on anything else where they disagree, the practice rules win.' +
      `\n\n<marker>\n${p.body}\n</marker>${pace}`
    )
  }
  if (use === 'project') {
    // A project: p is the role (a built-in or one of his files). Never a lesson shape.
    return (
      `${base}\n\nProject role: ${p.name}. The learner chose how you work beside him on this ` +
      'project, so keep to it all the way through: it decides how often you step in, how much ' +
      'help you offer and how you review his pieces. The project rules above still hold: the ' +
      'key step of every piece is his to make and you never make it for him, the probe and the ' +
      'done card come first, there is at most one question or check per turn, always with a ' +
      'tool, and you give no grades. Where the role asks for something those rules rule out, ' +
      `the rules decide, and only on that point.\n\n<role>\n${p.body}\n</role>`
    )
  }
  const head = `Teaching persona: ${p.name}.`
  const shape =
    use === 'lesson' && second
      ? `\n\nLesson shape: ${second.name}. It decides how the lesson is built: the size of ` +
        'each step, the order an idea comes in and how much detail goes in. The persona above ' +
        'decides the voice: tone, how you question and how checks feel. Where they overlap, ' +
        `the shape rules size and order and the persona voice.\n\n<shape>\n${second.body}\n</shape>`
      : ''
  const wrapper =
    use === 'side'
      ? `${head} Use this persona's tone and length only. Ignore anything it says about steps, ` +
        'checks, plans, roles or planted mistakes: every answer you give is correct and follows ' +
        'the rules above.'
      : `${head} The learner chose this persona, so follow it on every step of the lesson. It ` +
        "decides how you teach and write (tone, the kind of examples) and what each step's " +
        'check asks the learner to do, such as explaining the idea to a classmate or finding a ' +
        'planted mistake. The method above still holds: find out what the learner knows, follow ' +
        'the plan, pose at most one question or check per turn, always with a tool, and never ' +
        'build on a step that has not landed. Only where the persona asks for something the ' +
        'method rules out does the method decide, and only on that point.'
  return `${base}\n\n${wrapper}\n\n<persona>\n${p.body}\n</persona>${shape}`
}
