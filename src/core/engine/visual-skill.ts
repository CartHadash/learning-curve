/**
 * A visual skill (visual skills design 2026-12-10): one Markdown file that tells the builder how to
 * make visuals for a whole field, as patterns rather than topics. The header's `when` is the line
 * the teacher chooses by.
 */
import { readMdHeader } from '../common/md-header'

/** The built-in skills, in the order the teacher sees them. */
export const VISUAL_SKILL_IDS = ['programming', 'how-things-work'] as const
export type VisualSkillId = (typeof VISUAL_SKILL_IDS)[number]

/** Covers any topic, so no visual is refused for want of a skill. */
export const FALLBACK_VISUAL_SKILL: VisualSkillId = 'how-things-work'

/** A whole skill goes into every builder call, so its length is limited. */
export const MAX_VISUAL_SKILL_CHARS = 12_000

export interface VisualSkill {
  id: VisualSkillId
  name: string
  /** When a visual of this kind helps, in one line. */
  when: string
  /** The instructions under the header. */
  body: string
}

export type VisualSkillFile = { ok: true; skill: VisualSkill } | { ok: false; problem: string }

export function isVisualSkillId(v: unknown): v is VisualSkillId {
  return (VISUAL_SKILL_IDS as readonly unknown[]).includes(v)
}

export function parseVisualSkill(id: VisualSkillId, raw: string): VisualSkillFile {
  if (raw.length > MAX_VISUAL_SKILL_CHARS)
    return { ok: false, problem: `It is longer than ${MAX_VISUAL_SKILL_CHARS} characters.` }
  const file = readMdHeader(raw)
  const name = file?.fields.get('name')
  const when = file?.fields.get('when')
  if (!file || !name) return { ok: false, problem: 'It has no header with a name.' }
  if (!when) return { ok: false, problem: 'Its header has no "when" line.' }
  if (!file.body) return { ok: false, problem: 'It has no instructions under the header.' }
  return { ok: true, skill: { id, name, when, body: file.body } }
}
