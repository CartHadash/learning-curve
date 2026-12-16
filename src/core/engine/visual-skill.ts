/**
 * A visual skill (visual skills design 2026-12-10): one Markdown file that tells the builder how to
 * make visuals for a whole field, as patterns rather than topics. The header's `when` is the line
 * the teacher chooses by. Built-ins ship with the app; his own live in a folder (Build B), the way
 * personas do, and go through the same checks.
 */
import { tEn, type TFunction } from '../../shared/i18n'
import { readMdHeader } from '../common/md-header'

/** The built-in skills, in the order the teacher sees them. */
export const VISUAL_SKILL_IDS = ['programming', 'maths', 'science', 'how-things-work'] as const
export type VisualSkillId = (typeof VISUAL_SKILL_IDS)[number]

/** Covers any topic, so no visual is refused for want of a skill. */
export const FALLBACK_VISUAL_SKILL: VisualSkillId = 'how-things-work'

/** A whole skill goes into every builder call, so its length is limited. */
export const MAX_VISUAL_SKILL_CHARS = 12_000

/** The `when` line sits in the teacher's instructions on every turn, so it stays one short line. */
export const MAX_VISUAL_SKILL_WHEN_CHARS = 300

/** The name is shown in lists and named to the teacher, so it stays short too. */
export const MAX_VISUAL_SKILL_NAME_CHARS = 60

/** How many of his own skills the teacher is offered; more would crowd its instructions. */
export const MAX_OWN_VISUAL_SKILLS = 12

/**
 * One of his files: `file:` and a plain file name in his folder, never a path. The name keeps to
 * letters, digits, spaces, dots, dashes and underscores, so the id reads cleanly in the teacher's
 * list, and fits the tool's limit on the id.
 */
export const VISUAL_SKILL_FILE_ID = /^file:([\p{L}\p{N} ._-]{1,60}\.md)$/iu

export interface VisualSkill {
  /** A built-in id such as `maths`, or `file:<name>.md` for one of his. */
  id: string
  name: string
  /** When a visual of this kind helps, in one line. */
  when: string
  /** The instructions under the header. */
  body: string
}

/** A skill as the Settings list shows it: built-ins first, then his files. */
export interface VisualSkillEntry {
  id: string
  name: string
  when: string
  builtIn: boolean
  /** Why one of his files can't be used; such a skill is never offered to the teacher. */
  problem?: string
}

export type VisualSkillFile = { ok: true; skill: VisualSkill } | { ok: false; problem: string }

export function isVisualSkillId(v: unknown): v is VisualSkillId {
  return (VISUAL_SKILL_IDS as readonly unknown[]).includes(v)
}

/** A skill id that can be stored on a visual: a built-in, or a well-formed file id. */
export function isStoredVisualSkillId(v: unknown): v is string {
  return isVisualSkillId(v) || (typeof v === 'string' && VISUAL_SKILL_FILE_ID.test(v))
}

/**
 * Reads a skill file: `---`, `name:` and `when:` lines, `---`, then the instructions. `t` writes
 * the problem he sees for a broken file (English by default).
 */
export function parseVisualSkill(id: string, raw: string, t: TFunction = tEn): VisualSkillFile {
  const problem = (
    key: 'too_long' | 'no_name' | 'name_too_long' | 'no_when' | 'when_too_long' | 'no_body'
  ): VisualSkillFile => ({
    ok: false,
    problem: t(`main.engine.visual_skills.${key}`)
  })
  if (raw.length > MAX_VISUAL_SKILL_CHARS) return problem('too_long')
  const file = readMdHeader(raw)
  const name = file?.fields.get('name')
  const when = file?.fields.get('when')
  if (!file || !name) return problem('no_name')
  if (name.length > MAX_VISUAL_SKILL_NAME_CHARS) return problem('name_too_long')
  if (!when) return problem('no_when')
  if (when.length > MAX_VISUAL_SKILL_WHEN_CHARS) return problem('when_too_long')
  if (!file.body) return problem('no_body')
  return { ok: true, skill: { id, name, when, body: file.body } }
}
