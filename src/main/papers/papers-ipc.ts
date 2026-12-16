/**
 * The Papers screen's requests: his papers and past papers, writing and printing a paper,
 * past papers in the bank, and the tracker file.
 */
import { dialog, ipcMain, shell } from 'electron'
import { basename, join } from 'node:path'
import type { Channel, Req, Res, TurnUpdate } from '../../shared/ipc'
import type { PapersRepo } from '../db/papers-repo'
import type { LibraryRepo } from '../db/library-repo'
import type { PaperWriter } from '../engine/paper-writer'
import type { TrackerWriter } from './tracker-writer'
import { TRACKER_NAME } from './tracker-writer'
import { paperHtml } from './paper-html'
import { confirmMarking, type ConfirmedAttempt } from './confirm'
import { lostTopics } from '../../core/papers/marking'
import type { PaperMarker } from '../engine/paper-marker'
import type { PaperReader } from '../engine/paper-reader'
import {
  CORRECTION_MAX,
  cleanSelfMarks,
  questionsToRead,
  readingCorrections
} from '../../core/papers/reading'
import { printHtmlToPdf } from './print'
import { isPattern, type MistakePattern } from '../../core/marks/mistakes'
import { parseLessonOptions } from '../../core/lesson/lesson-options'
import type {
  PaperAttempt,
  PaperQuestion,
  PastQuestionView,
  QuestionCrop
} from '../../core/papers/types'
import { showsAsPicture } from '../../core/pipeline/retype-check'
import { schemesVisible } from '../../core/papers/attempt'
import type { Answer } from '../../core/types'
import { tMain } from '../language/i18n'
import { lostMarksGoal } from '../../core/lesson/goals'
import type { FeatureName } from '../../core/usage/events'

function handle<C extends Channel>(channel: C, fn: (p: Req<C>) => Res<C> | Promise<Res<C>>): void {
  ipcMain.handle(channel, (_e, p: Req<C>) => fn(p))
}
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null
/** What a missing field asks for, one whole sentence each. */
const GIVE = {
  subject: 'main.app.papers.give_subject',
  paper: 'main.app.papers.give_paper'
} as const
const text = (v: unknown, max: number, what: keyof typeof GIVE): string => {
  if (typeof v !== 'string' || !v.trim()) throw new Error(tMain(GIVE[what]))
  return v.trim().slice(0, max)
}

export function registerPapersHandlers(deps: {
  /** Files a confirmed marking under his marks and mistake journal. */
  recordAttempt?: (r: ConfirmedAttempt) => void
  /** The subject's topics, so the review can show and change each part's topic. */
  topicsFor?: (subject: string) => Array<{ id: string; name: string }>
  papers: PapersRepo
  library: LibraryRepo
  /** One page band of a library file as a JPEG (null when it cannot be drawn), for printing. */
  drawBand?: (fileId: number, crop: QuestionCrop) => Promise<Buffer | null>
  writer: PaperWriter
  tracker: TrackerWriter
  marker: PaperMarker
  /** Reads his photographed answers before marking (absent: photos go straight to the marker). */
  reader?: PaperReader
  /** Starts a practice session on these topics (graph ideas as targets); returns its id. */
  startPractice: (goal: string, topics: string[]) => Promise<string>
  addFile: (path: string) => Promise<number>
  defaults: () => { model: string; effort: string }
  dir: string
  emit: (u: TurnUpdate) => void
  /** Counts a feature for the usage report (never throws). */
  count?: (feature: FeatureName) => void
}): void {
  const { papers, library, writer, tracker } = deps

  const schemeOpen = (paperId: string): boolean =>
    papers.attemptsFor(paperId).some((a) => a.confirmed)
  /** The scheme may be printed once marked, or once he chose to sit the paper on paper. */
  const schemePrintable = (paperId: string): boolean =>
    papers.attemptsFor(paperId).some((a) => a.confirmed || a.mode === 'print')
  /** Reads his photos first when there are any to read; otherwise marks at once. */
  const readOrMark = (a: PaperAttempt): void => {
    const toRead = questionsToRead(a, papers.paperQuestions(a.paperId))
    if (toRead.length && deps.reader && !a.reading)
      void deps.reader.read(a.id).catch(() => undefined)
    else void deps.marker.mark(a.id).catch(() => undefined)
  }
  /** Questions with their schemes taken out (until a marking is confirmed). */
  const hideSchemes = (qs: PaperQuestion[]): PaperQuestion[] =>
    qs.map((q) => ({
      ...q,
      parts: q.parts.map((p) => ({ ...p, scheme: [], expectedLatex: undefined }))
    }))

  /** How each real question on a paper shows: its retyped text or its page cut out. */
  const pastViews = (qs: PaperQuestion[]): Record<string, PastQuestionView> => {
    const out: Record<string, PastQuestionView> = {}
    for (const pq of qs) {
      const q = pq.pastQuestionId === null ? null : papers.getPastQuestion(pq.pastQuestionId)
      const from = q ? papers.getPastPaper(q.pastPaperId) : null
      if (!q || !from) continue
      out[pq.id] = {
        pastQuestionId: q.id,
        fileId: from.fileId,
        picture: showsAsPicture(q),
        chosen: q.showAs,
        crop: q.crop ?? []
      }
    }
    return out
  }

  /**
   * The page bands of the real questions that show as pictures, as JPEG data addresses, so the
   * printed paper shows each one as the paper page and the sitting screen do. A question whose
   * band cannot be drawn keeps its retyped text.
   */
  const pictures = async (qs: PaperQuestion[]): Promise<Record<string, string[]>> => {
    const out: Record<string, string[]> = {}
    if (!deps.drawBand) return out
    for (const [id, view] of Object.entries(pastViews(qs))) {
      if (!view.picture) continue
      const bands = await Promise.all(view.crop.map((c) => deps.drawBand!(view.fileId, c)))
      if (bands.length && bands.every((b) => b !== null))
        out[id] = bands.map((b) => `data:image/jpeg;base64,${b!.toString('base64')}`)
    }
    return out
  }

  handle('papers:list', () => {
    const pastPapers = papers.listPastPapers().map((p) => {
      const qs = papers.pastQuestions(p.id)
      return {
        ...p,
        name: basename(library.getFile(p.fileId)?.path ?? tMain('main.app.papers.past_paper')),
        questions: qs.length,
        marks: qs.reduce((n, q) => n + q.marks, 0),
        done: qs.filter((q) => q.doneAt).length,
        toCheck: qs.filter((q) => q.needsCheck).length
      }
    })
    return {
      papers: papers.listPapers().map((p) => {
        const attempts = papers.attemptsFor(p.id)
        const last = attempts.find((a) => a.confirmed)
        const marks = papers.paperMarks(p.id)
        return {
          ...p,
          marks,
          waiting: attempts.some((a) => a.status === 'draft' || a.status === 'read'),
          latest: last
            ? { awarded: last.confirmed!.reduce((n, m) => n + m.awarded, 0), marks }
            : null
        }
      }),
      pastPapers,
      trackerFolder: papers.trackerFolder(),
      trackerError: tracker.lastError,
      subjects: [...new Set(pastPapers.map((p) => p.subject))]
    }
  })

  handle('papers:get', (p) => {
    if (!isObject(p) || typeof p.id !== 'string')
      throw new Error(tMain('main.app.papers.missing_paper'))
    const paper = papers.getPaper(p.id)
    if (!paper) return null
    const open = schemeOpen(paper.id)
    const qs = papers.paperQuestions(paper.id)
    return {
      paper,
      marks: papers.paperMarks(paper.id),
      questions: open ? qs : hideSchemes(qs),
      attempts: papers.attemptsFor(paper.id),
      schemeOpen: open,
      schemePrintable: schemePrintable(paper.id),
      past: pastViews(qs)
    }
  })

  handle('papers:show-as', (p) => {
    const choice = isObject(p) ? p.showAs : undefined
    if (
      !isObject(p) ||
      typeof p.id !== 'number' ||
      !(choice === 'text' || choice === 'picture' || choice === null) ||
      !papers.getPastQuestion(p.id)
    )
      throw new Error(tMain('main.app.papers.question_gone'))
    papers.setShowAs(p.id, choice)
  })

  handle('papers:create', (p) => {
    if (!isObject(p)) throw new Error(tMain('main.app.papers.describe_first'))
    const subject = text(p.subject, 80, 'subject')
    const paperName = text(p.paper, 40, 'paper')
    const minutes = Number(p.minutes)
    if (!Number.isInteger(minutes) || minutes < 5 || minutes > 240)
      throw new Error(tMain('main.app.papers.time_range'))
    const topics = Array.isArray(p.topics)
      ? p.topics
          .filter((t): t is string => typeof t === 'string' && !!t.trim())
          .map((t) => t.trim().slice(0, 60))
          .slice(0, 12)
      : []
    const mix = p.mix === 'mixed' || p.mix === 'past' ? p.mix : 'new'
    // A weak-spots or one-topic paper needs its topics; without them it is a full mock.
    const scope = (p.scope === 'weak' || p.scope === 'topic') && topics.length ? p.scope : 'full'
    const options = parseLessonOptions(p, parseLessonOptions(deps.defaults()))
    const description = typeof p.description === 'string' ? p.description.trim().slice(0, 1000) : ''
    const title =
      (typeof p.title === 'string' && p.title.trim().slice(0, 100)) ||
      `${subject} ${paperName}${topics.length ? `: ${topics.slice(0, 3).join(', ')}` : ''}`
    const created = papers.createPaper({
      title,
      description,
      subject,
      paper: paperName,
      topics,
      minutes,
      calculator: p.calculator === true,
      mix,
      scope,
      model: options.model,
      effort: options.effort
    })
    void writer.write(created.id).catch(() => undefined)
    deps.count?.('paper-written')
    return created
  })

  handle('papers:from-past', (p) => {
    if (!isObject(p) || typeof p.pastPaperId !== 'number')
      throw new Error(tMain('main.app.papers.choose_past_paper'))
    const minutes = Number(p.minutes)
    if (!Number.isInteger(minutes) || minutes < 5 || minutes > 240)
      throw new Error(tMain('main.app.papers.time_range'))
    const options = parseLessonOptions(deps.defaults())
    return papers.paperFromPast(p.pastPaperId, {
      minutes,
      calculator: p.calculator === true,
      model: options.model,
      effort: options.effort
    })
  })

  handle('papers:retry', (p) => {
    if (!isObject(p) || typeof p.id !== 'string')
      throw new Error(tMain('main.app.papers.missing_paper'))
    void writer.write(p.id).catch(() => undefined)
  })

  handle('papers:print', async (p) => {
    if (!isObject(p) || typeof p.id !== 'string')
      throw new Error(tMain('main.app.papers.missing_paper'))
    const paper = papers.getPaper(p.id)
    if (!paper || paper.status !== 'ready') throw new Error(tMain('main.app.papers.not_ready'))
    const withScheme = p.which === 'markscheme'
    if (withScheme && !schemePrintable(paper.id))
      throw new Error(tMain('main.app.papers.scheme_locked'))
    const path = join(deps.dir, `${paper.id}-${withScheme ? 'markscheme' : 'paper'}.pdf`)
    const qs = papers.paperQuestions(paper.id)
    await printHtmlToPdf(paperHtml(paper, qs, { withScheme, pictures: await pictures(qs) }), path)
    await shell.openPath(path)
    return { path }
  })

  handle('papers:remove-past', (p) => {
    const past = isObject(p) && typeof p.id === 'number' ? papers.getPastPaper(p.id) : null
    if (!past) return
    // One the file pipeline is still filling is left alone; a failed one can go.
    if (past.status === 'pending') throw new Error(tMain('main.app.papers.still_reading'))
    papers.removePastPaper(past.id)
    tracker.refresh()
    deps.emit({ sessionId: '', kind: 'paper', data: { pastPaperId: past.id } })
  })

  handle('papers:tracker-folder', async (p) => {
    if (isObject(p) && p.pick) {
      const r = await dialog.showOpenDialog({
        title: tMain('main.app.papers.tracker_folder_title'),
        properties: ['openDirectory', 'createDirectory']
      })
      if (!r.canceled && r.filePaths[0]) {
        papers.setTrackerFolder(r.filePaths[0])
        const w = tracker.refresh()
        if (!w.ok) throw new Error(w.error)
      }
    }
    return papers.trackerFolder()
  })

  const cleanAnswers = (v: unknown): Record<string, Answer> => {
    if (!isObject(v)) return {}
    const out: Record<string, Answer> = {}
    for (const [k, a] of Object.entries(v).slice(0, 200)) {
      if (!isObject(a)) continue
      const clean: Answer = {}
      if (typeof a.text === 'string') clean.text = a.text.slice(0, 5000)
      if (typeof a.latex === 'string') clean.latex = a.latex.slice(0, 2000)
      out[k.slice(0, 120)] = clean
    }
    return out
  }
  const cleanPhotos = (v: unknown): Record<string, string[]> => {
    if (!isObject(v)) return {}
    const out: Record<string, string[]> = {}
    for (const [k, ps] of Object.entries(v).slice(0, 60))
      if (Array.isArray(ps))
        out[k.slice(0, 120)] = ps.filter((p): p is string => typeof p === 'string').slice(0, 8)
    return out
  }
  const sitting = (id: unknown): PaperAttempt => {
    const a = typeof id === 'string' ? papers.getAttempt(id) : null
    if (!a) throw new Error(tMain('main.app.papers.attempt_gone'))
    if (a.status !== 'sitting') throw new Error(tMain('main.app.papers.already_handed_in'))
    return a
  }

  handle('papers:start', (p) => {
    if (!isObject(p) || typeof p.id !== 'string')
      throw new Error(tMain('main.app.papers.missing_paper'))
    const paper = papers.getPaper(p.id)
    if (!paper || paper.status !== 'ready') throw new Error(tMain('main.app.papers.not_ready'))
    // An attempt he left part-way is picked up again rather than started twice.
    const open = papers.attemptsFor(paper.id).find((a) => a.status === 'sitting')
    if (open) return open
    return papers.startAttempt(paper.id, p.mode === 'print' ? 'print' : 'app')
  })

  handle('papers:attempt', (p) => {
    if (!isObject(p) || typeof p.id !== 'string')
      throw new Error(tMain('main.app.papers.missing_attempt'))
    const attempt = papers.getAttempt(p.id)
    if (!attempt) return null
    const paper = papers.getPaper(attempt.paperId)!
    const qs = papers.paperQuestions(paper.id)
    return {
      attempt,
      paper,
      questions: schemesVisible(schemeOpen(paper.id), attempt.status) ? qs : hideSchemes(qs),
      topics: (deps.topicsFor?.(paper.subject) ?? []).map((t) => ({ id: t.id, name: t.name })),
      past: pastViews(qs)
    }
  })

  /** Keeps the marks he typed, when he sent any. */
  const keepSelfMarks = (a: PaperAttempt, v: unknown): void => {
    if (v !== undefined)
      papers.saveSelfMarks(a.id, cleanSelfMarks(v, papers.paperQuestions(a.paperId)))
  }

  handle('papers:save-answers', (p) => {
    if (!isObject(p)) throw new Error(tMain('main.app.papers.missing_attempt'))
    const a = sitting(p.id)
    keepSelfMarks(a, p.selfMarks)
    papers.saveAttempt(a.id, {
      answers: cleanAnswers(p.answers),
      photos: cleanPhotos(p.photos),
      ...(typeof p.secondsUsed === 'number'
        ? { secondsUsed: Math.max(0, Math.round(p.secondsUsed)) }
        : {})
    })
  })

  handle('papers:submit', (p) => {
    if (!isObject(p)) throw new Error(tMain('main.app.papers.missing_attempt'))
    const a = sitting(p.id)
    papers.saveAttempt(a.id, {
      answers: cleanAnswers(p.answers),
      photos: cleanPhotos(p.photos),
      secondsUsed: typeof p.secondsUsed === 'number' ? Math.max(0, Math.round(p.secondsUsed)) : 0
    })
    keepSelfMarks(a, p.selfMarks)
    papers.setAttemptStatus(a.id, 'submitted')
    deps.emit({ sessionId: '', kind: 'paper', data: { attemptId: a.id } })
    // Photos are read first and wait for his check; the rest is marked at once. He reviews the
    // draft when it is ready, and nothing counts before he confirms it.
    readOrMark(papers.getAttempt(a.id)!)
    deps.count?.('paper-marked')
    return papers.getAttempt(a.id)!
  })

  const attemptOf = (p: unknown): PaperAttempt => {
    const a = isObject(p) && typeof p.id === 'string' ? papers.getAttempt(p.id) : null
    if (!a) throw new Error(tMain('main.app.papers.attempt_gone'))
    return a
  }

  handle('papers:mark', (p) => {
    const a = attemptOf(p)
    if (a.status === 'sitting') throw new Error(tMain('main.app.papers.hand_in_first'))
    if (a.status === 'confirmed') throw new Error(tMain('main.app.papers.already_confirmed'))
    if (a.status === 'read') throw new Error(tMain('main.app.papers.check_reading_first'))
    readOrMark(a)
    deps.count?.('paper-marked')
  })

  handle('papers:mark-question', (p) => {
    const a = attemptOf(p)
    const questionId = (p as Record<string, unknown>).questionId
    if (a.status !== 'sitting' || a.mode !== 'app' || typeof questionId !== 'string') return
    void deps.marker.markQuestion(a.id, questionId)
  })

  /** His version of each part he checked: only parts of the reading, text kept short. */
  const cleanReading = (
    a: PaperAttempt,
    v: unknown
  ): Array<{ questionId: string; label: string; text: string }> => {
    const read = a.reading ?? []
    if (!Array.isArray(v)) return []
    return v.flatMap((r) =>
      isObject(r) &&
      typeof r.questionId === 'string' &&
      typeof r.label === 'string' &&
      typeof r.text === 'string' &&
      read.some((x) => x.questionId === r.questionId && x.label === r.label)
        ? [{ questionId: r.questionId, label: r.label, text: r.text.slice(0, 4000) }]
        : []
    )
  }

  handle('papers:approve-reading', (p) => {
    const a = attemptOf(p)
    if (a.status !== 'read' || !a.reading) throw new Error(tMain('main.app.papers.no_reading'))
    const paper = papers.getPaper(a.paperId)!
    const mine = new Map(
      cleanReading(a, (p as Record<string, unknown>).reading).map((r) => [
        `${r.questionId}:${r.label}`,
        r.text.trim()
      ])
    )
    const before = a.reading
    const checked = before.map((r) => {
      const text = mine.get(`${r.questionId}:${r.label}`)
      // A part he rewrote is no longer in doubt.
      return text === undefined || text === r.text ? r : { ...r, text, unsure: [] }
    })
    // What he changed stays on his Mac and shows the reader how his writing reads next time.
    papers.addReadingCorrections(paper.subject, readingCorrections(before, checked))
    papers.setReading(a.id, checked, 'submitted')
    deps.emit({ sessionId: '', kind: 'paper', data: { attemptId: a.id } })
    void deps.marker.mark(a.id).catch(() => undefined)
  })

  handle('papers:report-reading', (p) => {
    const a = attemptOf(p)
    const r = p as Record<string, unknown>
    const read = a.reading?.find((x) => x.questionId === r.questionId && x.label === r.label)
    if (!read || typeof r.text !== 'string') throw new Error(tMain('main.app.papers.no_reading'))
    const paper = papers.getPaper(a.paperId)!
    papers.addReadingCorrections(
      paper.subject,
      [
        {
          readAs: read.text.slice(0, CORRECTION_MAX),
          corrected: r.text.trim().slice(0, CORRECTION_MAX)
        }
      ],
      true
    )
  })

  handle('papers:edit-mark', (p) => {
    const a = attemptOf(p)
    if (a.status !== 'draft') throw new Error(tMain('main.app.papers.only_draft_editable'))
    const r = p as Record<string, unknown>
    if (
      typeof r.questionId !== 'string' ||
      typeof r.label !== 'string' ||
      typeof r.awarded !== 'number'
    )
      throw new Error(tMain('main.app.papers.missing_mark'))
    const extra: { topicId?: string | null; pattern?: MistakePattern | null } = {}
    if (r.topicId === null || typeof r.topicId === 'string') extra.topicId = r.topicId || null
    if (r.pattern === null) extra.pattern = null
    else if (r.pattern !== undefined) {
      if (!isPattern(r.pattern)) throw new Error(tMain('main.app.papers.choose_pattern'))
      extra.pattern = r.pattern
    }
    papers.editDraftMark(a.id, r.questionId, r.label, r.awarded, extra)
  })

  handle('papers:confirm', (p) => {
    const a = attemptOf(p)
    if (a.status !== 'draft') throw new Error(tMain('main.app.papers.no_draft'))
    const r = confirmMarking(papers, tracker, a.id, deps.recordAttempt)
    deps.emit({ sessionId: '', kind: 'paper', data: { attemptId: a.id } })
    return r
  })

  handle('papers:practise-lost', async (p) => {
    const a = attemptOf(p)
    if (!a.confirmed) throw new Error(tMain('main.app.papers.confirm_first'))
    const paper = papers.getPaper(a.paperId)!
    const topics = lostTopics(papers.paperQuestions(paper.id), a.confirmed)
    if (!topics.length) throw new Error(tMain('main.app.papers.no_marks_lost'))
    const sessionId = await deps.startPractice(
      lostMarksGoal(paper.subject, topics, paper.title, tMain),
      topics
    )
    return { sessionId }
  })

  handle('papers:open-tracker', async () => {
    const w = tracker.refresh()
    if (!w.ok) throw new Error(w.error)
    const err = await shell.openPath(w.path)
    if (err) throw new Error(tMain('main.app.papers.tracker_open_failed', { reason: err }))
  })
}

export { TRACKER_NAME }
