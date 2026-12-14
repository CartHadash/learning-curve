/**
 * Joins the prompt files into the teacher's system prompt. It is identical on every turn, so the
 * model can cache it; anything that changes per turn (phase, current node) goes in turnHeader().
 * The `?raw` suffix makes the bundler inline each Markdown file as a string at build time.
 */
import teacher from './prompts/teacher.md?raw'
import voice from './prompts/voice.md?raw'
import writing from './prompts/writing.md?raw'
import checks from './prompts/checks.md?raw'
import probe from './prompts/probe.md?raw'
import plan from './prompts/plan.md?raw'
import teach from './prompts/teach.md?raw'
import { visualSkillLines } from './visual-skills'

const SECTIONS = [teacher, voice, writing, checks, probe, plan, teach]

export function buildSystemPrompt(): string {
  return SECTIONS.map((s) => s.trim())
    .join('\n\n---\n\n')
    .replace('{{visual-skills}}', () => visualSkillLines())
}
