/**
 * The file pipeline: each file he adds is prepared once, in stages, and the stage is stored so a
 * quit mid-way picks up where it stopped.
 */

/** What a file is: a past paper, a question bank (pack), a markscheme, or anything else. */
export type FileKind = 'paper' | 'bank' | 'scheme' | 'other'

/**
 * Where a file's job is. `pictures` reads a picture-heavy file's pages from their pictures;
 * `waiting` means it waits for him (a choice, or a paid step he allows).
 */
export type JobStage =
  'read' | 'pictures' | 'kind' | 'split' | 'label' | 'waiting' | 'done' | 'failed'

/** Which model gave the topics: Apple's on-device one, the paid one, or a local one later. */
export type LabellerName = 'paid' | 'apple' | 'local'

export interface FileJob {
  fileId: number
  subjectId: string | null
  kind: FileKind
  /** He chose the kind himself, so a later guess never overrides it. */
  kindChosen: boolean
  stage: JobStage
  done: number
  total: number
  error: string | null
  schemeFileId: number | null
  pastPaperId: number | null
  /** Pages after the first question that ended up in no question. */
  unsplitPages: number[]
  /** Questions the labeller could not give a topic. */
  unlabelled: number
  /** What labelling would send, shown before a paid step. */
  estimate: { requests: number; chars: number } | null
  /** Which model gave the topics last, or null before any were given. */
  labelledBy: LabellerName | null
  updatedAt: string
}
