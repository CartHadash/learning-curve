/**
 * Joins the prompt files into the teacher's system prompt. Within a conversation it never changes,
 * so the model can cache it; anything that changes per turn (phase, current node) goes in
 * turnHeader(). The `?raw` suffix makes the bundler inline each Markdown file as a string at build
 * time.
 *
 * By phase (token fix 2026-12-15): Claude Code keeps the system prompt a conversation started with
 * and uses it for every later turn of that conversation, so each prompt must also cover every
 * phase that can follow. A conversation that starts while probing gets every section; one that
 * starts later (after compaction, or when an old conversation could not be resumed) gets all but
 * the probing section, which no later phase uses. Planning keeps the teaching section because a
 * plan's visuals are described there, and teaching keeps the planning section for re-plans.
 */
import teacher from './prompts/teacher.md?raw'
import voice from './prompts/voice.md?raw'
import writing from './prompts/writing.md?raw'
import checks from './prompts/checks.md?raw'
import probe from './prompts/probe.md?raw'
import plan from './prompts/plan.md?raw'
import teach from './prompts/teach.md?raw'
import project from './prompts/project.md?raw'
import programming from './prompts/programming.md?raw'
import { VISUAL_KINDS, visualSkillLines } from './visual-skills'
import type { Phase } from '../../core/types'

const SECTIONS = [teacher, voice, writing, checks, probe, plan, teach]

/** The instruction sections only a project gets (v0.3.0): any project, and a code project. */
export interface ProjectSections {
  project?: boolean
  programming?: boolean
}

/** The project section, sent in a turn when a lesson becomes a project mid-conversation. */
export const PROJECT_SECTION = project.trim()
/** The programming section, sent with the plan that makes a project a code project. */
export const PROGRAMMING_SECTION = programming.trim()

/**
 * The lesson's system prompt for a conversation starting in `phase` (probing: every section), with
 * the project sections a project needs after the rest.
 */
export function buildSystemPrompt(phase: Phase = 'probing', o: ProjectSections = {}): string {
  return [
    ...SECTIONS.filter((s) => phase === 'probing' || s !== probe),
    ...(o.project ? [project] : []),
    ...(o.project && o.programming ? [programming] : [])
  ]
    .map((s) => s.trim())
    .join('\n\n---\n\n')
    .replace('{{visual-skills}}', () => visualSkillLines())
    .replace('{{visual-kinds}}', () => VISUAL_KINDS)
}
