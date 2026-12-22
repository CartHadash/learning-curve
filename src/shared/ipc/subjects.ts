/** IPC channels for subjects, topics and lesson tags. Combined into IpcContract in ../ipc.ts. */
import type { TopicProficiency } from '../../core/subjects/proficiency'
import type { SessionTag, Subject, SubjectWithTopics, Topic } from '../../core/subjects/types'

export interface SubjectsChannels {
  /** His subjects, each with its topic list (removed topics left out). */
  'subjects:list': { req: void; res: SubjectWithTopics[] }
  'subjects:rename-topic': { req: { id: string; name: string }; res: void }
  'subjects:add-topic': { req: { subjectId: string; area: string; name: string }; res: Topic }
  /** Refused while a lesson tag, a marked paper or a tracker note uses the topic. */
  'subjects:remove-topic': {
    req: { id: string }
    res: { ok: true } | { ok: false; usedIn: string[] }
  }
  /** A new subject of his own; its topic list is drafted in the background. */
  'subjects:add': { req: { name: string; level?: string | null }; res: { id: string } }
  /** Hides a subject; its lessons and marks stay. */
  'subjects:remove': { req: { id: string }; res: void }
  /** Asks the tutor again for a topic list that never came; ok when it is there now. */
  'subjects:redraft': { req: { id: string }; res: { ok: boolean } }
  /** How well each studied topic of a subject is known (paper marks weigh most). */
  'subjects:proficiency': { req: { subjectId: string }; res: TopicProficiency[] }
  'tags:get': { req: { sessionId: string }; res: SessionTag[] }
  /** His own choice (up to three; topicId null for a learning track), replacing all others. */
  'tags:set': {
    req: { sessionId: string; tags: Array<{ subjectId: string; topicId: string | null }> }
    res: SessionTag[]
  }
  /** He accepts the suggested tags as they are. */
  'tags:confirm': { req: { sessionId: string }; res: SessionTag[] }
  /** A learning track (non-IB), reused if one has that name. */
  'tracks:add': { req: { name: string }; res: Subject }
}
