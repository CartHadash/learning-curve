/**
 * The lesson tools each phase offers (token fix 2026-12-15). Every tool's description is sent with
 * every model call, so a phase that cannot use a tool is better off without it. Each list keeps
 * every tool the phase may legitimately call, including those a phase change within the turn
 * allows (probing can finish the probe and draw the plan in one turn). A call to a tool the phase
 * does not offer still fails gracefully: Claude Code answers that the tool is unavailable, and
 * validateToolCall refuses it with the phase's reason.
 *
 * Claude Code sends the tools a conversation started with on every later call, and announces tools
 * added later in a short message, without breaking the cached prefix (checked 2026-12-15).
 */
import type { Phase } from '../types'
import { LESSON_TOOLS, type ToolName } from './tool-schemas'

const LOOKUPS: ToolName[] = [
  'search_library',
  'read_pages',
  'book_contents',
  'view_page',
  'search_graph',
  'find_sections',
  'find_questions'
]
/** Usable at any moment of a lesson. */
const ALWAYS: ToolName[] = ['name_lesson', 'note_slip']

export interface PhaseToolOptions {
  /** Study time pauses the lesson after the probe: the plan waits for the sitting to start. */
  holdPlan: boolean
  /** He started the lesson in his own words and pressed go: a better voice may be suggested. */
  styleWanted: boolean
  /** The lesson is a project: the tutor agrees and keeps its "done" card (v0.3.0). */
  project?: boolean
  /** A code project (its plan names a runnable language): the tutor gives files. */
  codeProject?: boolean
}

/** The lesson tools a turn in `phase` offers, in the order of LESSON_TOOLS. */
export function lessonTools(phase: Phase, o: PhaseToolOptions): ToolName[] {
  const own: ToolName[] =
    phase === 'probing'
      ? [
          'ask_question',
          'ask_check',
          'probe_done',
          ...(o.holdPlan ? [] : ['set_plan' as const]),
          'regrade'
        ]
      : phase === 'planning'
        ? ['ask_question', 'set_plan', ...(o.styleWanted ? ['suggest_style' as const] : [])]
        : phase === 'teaching'
          ? [
              'ask_question',
              'ask_check',
              'set_plan',
              'set_current_node',
              'lesson_done',
              'make_demo',
              'show_visual',
              'regrade'
            ]
          : []
  const lookups = phase === 'done' ? [] : LOOKUPS
  const card: ToolName[] = o.project && phase !== 'done' ? ['set_done_card'] : []
  if (o.project && o.codeProject && (phase === 'planning' || phase === 'teaching'))
    card.push('project_files')
  const offered = new Set<ToolName>([...own, ...card, ...lookups, ...ALWAYS])
  return LESSON_TOOLS.filter((t) => offered.has(t))
}
