/**
 * What the builder of a visual is told: the rules, the parts it can use, then the one skill the
 * teacher chose. The skill comes last, so the long beginning is the same for every visual.
 */
import type { VisualSkill } from '../../core/engine/visual-skill'
import rules from './prompts/visual.md?raw'
import parts from './prompts/visual-parts.md?raw'

export const visualPrompt = (skill: VisualSkill): string =>
  [rules.trim(), parts.trim(), `# This kind of visual: ${skill.name}\n\n${skill.body}`].join(
    '\n\n---\n\n'
  )
