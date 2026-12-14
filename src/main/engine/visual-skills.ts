/** The built-in visual skills, shipped inside the app (visual skills design 2026-12-10). */
import {
  FALLBACK_VISUAL_SKILL,
  VISUAL_SKILL_IDS,
  isVisualSkillId,
  parseVisualSkill,
  type VisualSkill,
  type VisualSkillId
} from '../../core/engine/visual-skill'
import programming from './prompts/visuals/programming.md?raw'
import howThingsWork from './prompts/visuals/how-things-work.md?raw'

const TEXT: Record<VisualSkillId, string> = { programming, 'how-things-work': howThingsWork }

/** The skill with this id, or the one that covers everything when it is missing or unknown. */
export function visualSkill(id: string | null | undefined): VisualSkill {
  const known = isVisualSkillId(id) ? id : FALLBACK_VISUAL_SKILL
  const file = parseVisualSkill(known, TEXT[known])
  if (!file.ok) throw new Error(`The visual skill "${known}" can't be used: ${file.problem}`)
  return file.skill
}

/** What the teacher chooses from: one line per skill. */
export function visualSkillLines(): string {
  return VISUAL_SKILL_IDS.map((id) => `- \`${id}\`: ${visualSkill(id).when}`).join('\n')
}
