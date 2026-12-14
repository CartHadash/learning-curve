/**
 * The topic list the teacher sees once, at the start of a lesson, so it can suggest tags in
 * set_plan: one line per topic, `id: name (subject)`. Learning tracks have no topics and are left out.
 */
import type { SubjectWithTopics } from './types'

export const TOPIC_MENU_HEADING =
  "Topics you can tag this lesson with (pass the 1–3 that fit as set_plan's topics):"

export function topicMenu(subjects: SubjectWithTopics[]): string {
  const lines = subjects
    .filter((s) => !s.track && s.topics.length)
    .flatMap((s) => s.topics.map((t) => `${t.id}: ${t.name} (${s.short})`))
  return lines.length ? `${TOPIC_MENU_HEADING}\n${lines.join('\n')}` : ''
}
