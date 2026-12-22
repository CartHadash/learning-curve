/** IPC channels for lessons, practice, turns, side questions, sheets, files and code runs. Combined into IpcContract in ../ipc.ts. */
import type { CodeTest, KitId, TestResult } from '../../core/code/languages'
import type { KitStatus } from '../../core/code/kit-status'
import type { TraceTable } from '../../core/code/trace'
import type { LessonSheet } from '../../core/types'
import type { SlipRow } from '../../core/slips/slips'
import type { LessonSize } from '../../core/lesson/lesson-size'
import type { EffortId, LessonOptions, ModelId } from '../../core/lesson/lesson-options'
import type { Answer, Session, LessonSource } from '../../core/types'

import type { SessionView } from '../ipc'
import type { ProjectFile, ProjectTest } from '../../core/project/project'
import type { IoTest } from '../../core/project/io-test'

export interface LessonChannels {
  /** The mistake log (Settings › Your data › Tutor mistakes), newest first. */
  'slips:list': { req: void; res: SlipRow[] }
  'slips:delete': { req: { id: number }; res: void }
  /** The replies in a lesson he has marked as wrong (message ids). */
  'slips:flagged': { req: { sessionId: string }; res: string[] }
  /** Marks a tutor reply as wrong, or sets the note on his mark (one line, optional). */
  'slips:flag': { req: { messageId: string; note?: string }; res: SlipRow }
  /** Takes his mark off a reply. */
  'slips:unflag': { req: { messageId: string }; res: void }
  'sessions:list': { req: void; res: Session[] }
  /** Archives (true) or unarchives (false) a chat: out of the dated groups, history kept. */
  'sessions:archive': { req: { id: string; archived: boolean }; res: Session }
  /** Deletes a chat and its history; the graph ideas it taught stay. Stops Claude first. */
  'sessions:delete': { req: { id: string }; res: void }
  /** Each lesson's subject colour, for lessons with a confirmed subject tag (sidebar dots). */
  'sessions:colours': { req: void; res: Record<string, string> }
  'sessions:create': {
    req: {
      goal: string
      sources?: string[]
      model?: ModelId
      effort?: EffortId
      /** A practice session on these graph ideas (and/or the goal as a topic). */
      kind?: 'lesson' | 'practice'
      targets?: number[]
      /** Started from his own words: the start box or a floating idea. */
      ownStart?: boolean
      /** Project mode (v0.3.0): a lesson he finishes by making something. Ignored for practice. */
      project?: boolean
    }
    res: Session
  }
  'practice:answer': { req: { sessionId: string; problemId: string; answer: Answer }; res: void }
  'practice:hint': { req: { sessionId: string }; res: void }
  'practice:skip': { req: { sessionId: string }; res: void }
  'practice:next': { req: { sessionId: string }; res: void }
  'practice:end': { req: { sessionId: string }; res: void }
  /** The model and effort the start screen offers first (his last choice). */
  'lesson-options:defaults': { req: void; res: LessonOptions }
  /** Whether a lesson that teaches a programming language is offered a project (v0.3.0). */
  'projects:suggest-code': { req: void; res: boolean }
  'projects:set-suggest-code': { req: { on: boolean }; res: boolean }
  /**
   * Runs his code from the code editor and returns what it printed. A language whose tools are
   * missing installs them first when it can (code languages design 2026-12-15).
   */
  'code:run': {
    req: { language: string; code: string; setup?: string; tests?: CodeTest[]; trace?: string[] }
    res: {
      output: string
      ok: boolean
      timedOut: boolean
      /** Its tools are missing and couldn't be installed: nothing ran. */
      missing?: boolean
      ms: number
      tests?: TestResult[]
      trace?: TraceTable
    }
  }
  /** A code project's files and tests (v0.3.0), for the project panel. */
  'project:files': {
    req: { sessionId: string }
    res: { files: ProjectFile[]; tests: ProjectTest[] }
  }
  /** His edit to a project file: it becomes his (loses "given"). An unchanged file stays as it was. */
  'project:save-file': {
    req: { sessionId: string; path: string; content: string }
    res: ProjectFile
  }
  /** A test he adds in the panel ("ways to fail"). */
  'project:add-test': {
    req: { sessionId: string; test: Omit<IoTest, 'match'> & { match?: IoTest['match'] } }
    res: ProjectTest
  }
  /**
   * Runs the whole project (Run), or its tests (the project's own and the waiting check's hidden
   * ones). `open` is a file as it stands in the editor, run in place of the saved one.
   */
  'project:run': {
    req: {
      sessionId: string
      language: string
      tests?: boolean
      open?: { path: string; content: string }
      /** With Run: what is typed in while the program runs. */
      input?: string
    }
    res: {
      output: string
      ok: boolean
      timedOut: boolean
      missing?: boolean
      ms: number
      tests?: TestResult[]
    }
  }
  /** Stops the project's run (Building… / Stop). */
  'project:stop': { req: { sessionId: string }; res: void }
  /**
   * Save as folder: main opens the folder picker and writes the files with a README. A folder
   * that already holds something comes back 'not-empty'; `again` is his yes to that same folder.
   */
  'project:save-folder': {
    req: { sessionId: string; again?: boolean }
    res: { status: 'saved' | 'not-empty' | 'cancelled'; folder?: string }
  }
  /** Each language kit's state, for Settings' Programming languages list (looked for afresh). */
  'code:kits': { req: void; res: KitStatus[] }
  /** One kit's state, for a code box. */
  'code:kit': { req: { kit: KitId }; res: KitStatus }
  /**
   * Installs a kit: downloads the app's own copy, or for Apple's tools opens Apple's installer
   * window. Returns at once; KIT_EVENT tells how it goes.
   */
  'code:install': { req: { kit: KitId }; res: KitStatus }
  /** Removes the app's own copy of a kit. */
  'code:remove': { req: { kit: KitId }; res: KitStatus }
  /** A lesson in this language has started: installs its kit in the background if it can. */
  'code:prepare': { req: { language: string }; res: KitStatus | null }
  /** How big the lesson's text is. */
  'settings:lesson-size': { req: void; res: LessonSize }
  'settings:set-lesson-size': { req: { size: LessonSize }; res: LessonSize }
  /** Switches a lesson's model or effort; it applies from the next turn. */
  'sessions:set-options': {
    req: { sessionId: string; model?: ModelId; effort?: EffortId }
    res: Session
  }
  /** Opens the macOS file picker for PDFs; the chosen paths (none if he cancels). */
  'files:pick-pdfs': { req: void; res: string[] }
  /** The picker for lesson files: PDFs, code and text; the chosen paths (none if he cancels). */
  'files:pick-sources': { req: void; res: string[] }
  /** The photo picker (opens in Pictures): each chosen photo saved as an upload; their paths. */
  'files:pick-photos': { req: void; res: string[] }
  'lesson-sources:add': { req: { sessionId: string; paths: string[] }; res: LessonSource[] }
  'lesson-sources:remove': { req: { sessionId: string; fileId: number }; res: LessonSource[] }
  'sheet:get': { req: { sessionId: string }; res: LessonSheet | null }
  'sheet:make': { req: { sessionId: string }; res: LessonSheet }
  /** Saves the open sheet as a PDF where he chooses; null when he cancels. */
  'sheet:pdf': { req: { sessionId: string }; res: string | null }
  'sessions:get': { req: { id: string }; res: SessionView | null }
  // Implemented in Task 5 (turn runner) and Task 9 (uploads):
  'turn:start': { req: { sessionId: string }; res: void }
  'turn:answer': { req: { sessionId: string; checkId: string; answer: Answer }; res: void }
  'turn:retry': { req: { sessionId: string }; res: void }
  'turn:message': {
    /** Photos (saved uploads) ride with the message as pictures; at most four. */
    req: { sessionId: string; text: string; photoPaths?: string[] }
    res: void
  }
  /** He picked an open step on the lesson map: the teacher's next turn starts on it. */
  'turn:jump': { req: { sessionId: string; nodeId: string }; res: void }
  /** He pressed go on the sitting screen after the probe: the plan is made now. */
  'turn:plan': { req: { sessionId: string }; res: void }
  /** His answer to the tutor's suggestion of a better voice: switch to it, or stay. */
  'lesson:style-tip': { req: { sessionId: string; choice: 'switch' | 'stay' }; res: Session }
  /** A finished lesson's two suggested ways on (empty for older lessons). */
  'lesson:directions': { req: { sessionId: string }; res: string[] }
  /** Continue a finished lesson in a direction: teaching opens again on the same plan. */
  'lesson:extend': { req: { sessionId: string; direction: string }; res: void }
  'turn:stop': { req: { sessionId: string }; res: void }
  /** Build a visual that couldn't be made once more. */
  'demo:retry': { req: { id: string }; res: void }
  /** What he did inside a visual, as its page told it; checked again in main. */
  'demo:activity': { req: { id: string; message: unknown }; res: boolean }
  'side:ask': {
    req: {
      sessionId: string
      threadId?: string
      anchorSeq: number
      quote: string
      question: string
    }
    res: void
  }
  'uploads:save': { req: { name: string; bytes: Uint8Array }; res: { path: string } }
}
