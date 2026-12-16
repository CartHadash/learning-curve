/**
 * Which tool calls end the model's run at once (token fix 2026-12-15): the backend stops right
 * after them, without another model call.
 *
 * A posed check or question: it carries everything he reads with it in its `words` (token fix
 * round 2), so nothing is left to write once it is shown, and a further call would only re-read
 * the whole lesson. The first try (round 1) stopped at a check that came after free text, and the
 * tutor then often kept its reply to itself and answered him with a bare check; with the words
 * required inside the call, a check without them is refused instead.
 *
 * Also setup's last tool (its summary card is on screen and its prompt says to write nothing
 * more), and the last tools of background jobs (paper writing, marking, reading, topic drafting),
 * which end their runs in their own handlers and are never resumed.
 *
 * Codex ignores it: stopping a Codex run part-way leaves an interrupted turn behind.
 */
import type { ToolName } from './tool-schemas'

const ENDS_TURN: ReadonlySet<ToolName> = new Set<ToolName>([
  'ask_check',
  'ask_question',
  'setup_done'
])

/** Whether a successful call of `name` ends the run at once. */
export function endsTurn(name: ToolName): boolean {
  return ENDS_TURN.has(name)
}
