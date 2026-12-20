/** IPC channels for papers, marks, grade boundaries and the file pipeline. Combined into IpcContract in ../ipc.ts. */
import type { Paper, PaperAttempt } from '../../core/papers/types'
import type { FileJob, FileKind } from '../../core/pipeline/types'
import type { MistakePattern } from '../../core/marks/mistakes'
import type {
  Assessment,
  Boundary,
  RecurringMistake,
  ResultWithTopics,
  TopicNote,
  TopicRow
} from '../../core/marks/types'
import type { Answer } from '../../core/types'

import type { AttemptDetail, NewPaperRequest, PaperDetail, PapersOverview } from '../ipc'

export interface PapersChannels {
  'papers:list': { req: void; res: PapersOverview }
  'papers:get': { req: { id: string }; res: PaperDetail | null }
  'papers:create': { req: NewPaperRequest; res: Paper }
  /** One of his past papers as printed, ready to sit or print. */
  'papers:from-past': {
    req: { pastPaperId: number; minutes: number; calculator: boolean }
    res: Paper
  }
  'papers:retry': { req: { id: string }; res: void }
  /** Prints the paper (or, once marked, its markscheme) to a PDF and opens it. */
  'papers:print': { req: { id: string; which: 'paper' | 'markscheme' }; res: { path: string } }
  /** Adds files to the file pipeline (read, sorted and split in the background). */
  'pipeline:add': { req: { paths: string[] }; res: FileJob[] }
  /** The picker for files to prepare: papers and banks, notes, slides and photos. */
  'pipeline:pick': { req: void; res: string[] }
  /** Every file job, with the file's name, page count, subject name and questions for its row. */
  'pipeline:list': {
    req: void
    res: Array<
      FileJob & {
        name: string
        pages: number | null
        subjectName: string | null
        questions: number
        /** Sections of a file that is not questions (notes, slides, photos). */
        sections: number
        /** When the file was read into the index (or, before that, last changed). */
        addedAt: string
        /** The original is no longer where it was added from (the app keeps no copy). */
        missing: boolean
      }
    >
  }
  /** His choices on a file's row; a change after the split splits it again. */
  'pipeline:set': {
    req: { fileId: number; kind?: FileKind; subjectId?: string; schemeFileId?: number | null }
    res: FileJob
  }
  /** Allows the labelling step a job waits on. */
  'pipeline:approve': { req: { fileId: number }; res: void }
  'pipeline:retry': { req: { fileId: number }; res: void }
  /** Takes an imported file out of the library (its text, questions and sections); the file on his Mac stays. */
  'pipeline:remove': { req: { fileId: number }; res: void }
  /**
   * Imports his question history from a CSV he picks (null when he cancels): rows matched to bank
   * questions add their uses once; rows that fit nothing are listed by row number.
   */
  'pipeline:import-history': {
    req: void
    res: {
      matched: number
      uses: number
      unmatched: Array<{ row: number; reason: 'no-file' | 'no-question' }>
    } | null
  }
  /** Whether hard slide pages (maths, graphs) may go to the vision model (on by default). */
  'pipeline:vision': { req: void; res: boolean }
  'pipeline:set-vision': { req: { on: boolean }; res: boolean }
  /** Shows a real question from his files as text or as a picture (null: the automatic choice). */
  'papers:show-as': { req: { id: number; showAs: 'text' | 'picture' | null }; res: void }
  /** Removes a past paper and its questions. */
  'papers:remove-past': { req: { id: number }; res: void }
  /** Reads the tracker's folder, or (pick: true) asks him to choose one. */
  'papers:tracker-folder': { req: { pick?: boolean }; res: string | null }
  'papers:open-tracker': { req: void; res: void }
  'papers:start': { req: { id: string; mode: 'app' | 'print' }; res: PaperAttempt }
  'papers:attempt': { req: { id: string }; res: AttemptDetail | null }
  'papers:save-answers': {
    req: {
      id: string
      answers: Record<string, Answer>
      photos: Record<string, string[]>
      secondsUsed?: number
      /** Marks he typed himself for a printed paper, by "<questionId>:<label>". */
      selfMarks?: Record<string, number>
    }
    res: void
  }
  /** Marks a handed-in attempt; one whose photos were never read is read first. */
  'papers:mark': { req: { id: string }; res: void }
  /** Marks one question while he sits the paper on screen (marked as he goes). */
  'papers:mark-question': { req: { id: string; questionId: string }; res: void }
  /** His check of the reading of his photos, as he corrected it; marking starts after it. */
  'papers:approve-reading': {
    req: { id: string; reading: Array<{ questionId: string; label: string; text: string }> }
    res: void
  }
  /** Keeps a bad reading on his Mac with his own version of the part (sent nowhere). */
  'papers:report-reading': {
    req: { id: string; questionId: string; label: string; text: string }
    res: void
  }
  /** Changes one mark in the draft before he confirms it. */
  'papers:edit-mark': {
    req: {
      id: string
      questionId: string
      label: string
      awarded: number
      topicId?: string | null
      pattern?: MistakePattern | null
    }
    res: void
  }
  'papers:confirm': {
    req: { id: string }
    res: { lostTopics: string[]; trackerError: string | null }
  }
  /** Starts a practice session on the topics where he lost marks; returns its id. */
  'papers:practise-lost': { req: { id: string }; res: { sessionId: string } }
  'papers:submit': {
    req: {
      id: string
      answers: Record<string, Answer>
      photos: Record<string, string[]>
      secondsUsed: number
      selfMarks?: Record<string, number>
    }
    res: PaperAttempt
  }
  'boundaries:get': { req: { subjectId: string }; res: Boundary[] }
  /** His edit of one component. Returns the subject's boundaries. */
  'boundaries:set': {
    req: { subjectId: string; component: string; lower: number[] }
    res: Boundary[]
  }
  /** A subject's confirmed results, assessments and his tracker notes on its topics. */
  'marks:subject': {
    req: { subjectId: string }
    res: { results: ResultWithTopics[]; assessments: Assessment[]; notes: TopicNote[] }
  }
  /** A paper his teacher marked: his mark and the topics he struggled with. */
  'marks:add-school': {
    req: {
      subjectId: string
      name: string
      date: string
      got: number
      max: number
      struggled: string[]
      note: string | null
    }
    res: { id: number }
  }
  'marks:delete-result': { req: { id: number }; res: void }
  /** Score, level, trend, struggles and the gap flag for each topic with any marks. */
  'marks:topics': { req: { subjectId: string }; res: TopicRow[] }
  /** Mistake patterns that keep coming back, for one subject or all. */
  'marks:recurring': { req: { subjectId?: string }; res: RecurringMistake[] }
}
