import type { CodeSpec } from '../../core/code/languages'
import { randomUUID } from 'node:crypto'
import type { Db } from './connection'
import type { Answer } from '../../core/types'
import type { HintLevel, Problem, ProblemVerdict } from '../../core/practice/types'

type Row = Record<string, unknown>

/** What the model supplies when it poses a problem; the repo fills in the rest. */
export type NewProblem = Pick<
  Problem,
  | 'mode'
  | 'kind'
  | 'prompt'
  | 'options'
  | 'correctIndex'
  | 'expectedLatex'
  | 'sigFigs'
  | 'modelSolution'
  | 'targetIds'
  | 'retestOf'
  | 'code'
>

const now = (): string => new Date().toISOString()
const json = <T>(v: unknown): T | undefined =>
  typeof v === 'string' ? (JSON.parse(v) as T) : undefined
const opt = <T>(v: unknown): T | undefined => (v === null || v === undefined ? undefined : (v as T))

function toProblem(r: Row): Problem {
  return {
    id: r.id as string,
    sessionId: r.session_id as string,
    seq: r.seq as number,
    messageSeq: r.message_seq as number,
    mode: r.mode as Problem['mode'],
    kind: r.kind as Problem['kind'],
    prompt: r.prompt as string,
    options: json<string[]>(r.options),
    correctIndex: opt<number>(r.correct_index),
    expectedLatex: opt<string>(r.expected_latex),
    sigFigs: opt<number>(r.sig_figs),
    code: json<CodeSpec>(r.code_spec),
    modelSolution: r.model_solution as string,
    targetIds: json<number[]>(r.target_ids) ?? [],
    retestOf: opt<string>(r.retest_of),
    hints: json<Problem['hints']>(r.hints) ?? [],
    answer: json<Answer>(r.answer),
    verdict: opt<ProblemVerdict>(r.verdict),
    firstBreak: opt<string>(r.first_break),
    whatWorked: opt<string>(r.what_worked),
    createdAt: r.created_at as string,
    endedAt: opt<string>(r.ended_at)
  }
}

/** Problems posed in practice sessions, their hints, his answers and their verdicts. */
export class PracticeRepo {
  constructor(private readonly db: Db) {}

  /** Poses a problem; refused while another is still open in the same session. */
  addProblem(sessionId: string, messageSeq: number, p: NewProblem): Problem {
    if (this.openProblem(sessionId)) throw new Error('A problem is already open in this session.')
    const id = randomUUID()
    const seq =
      ((
        this.db
          .prepare('SELECT MAX(seq) AS m FROM practice_problems WHERE session_id = ?')
          .get(sessionId) as Row
      ).m as number | null) ?? 0
    this.db
      .prepare(
        `INSERT INTO practice_problems (id, session_id, seq, message_seq, mode, kind, prompt, options,
           correct_index, expected_latex, sig_figs, model_solution, target_ids, retest_of, hints, created_at,
           code_spec)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '[]', ?, ?)`
      )
      .run(
        id,
        sessionId,
        seq + 1,
        messageSeq,
        p.mode,
        p.kind,
        p.prompt,
        p.options ? JSON.stringify(p.options) : null,
        p.correctIndex ?? null,
        p.expectedLatex ?? null,
        p.sigFigs ?? null,
        p.modelSolution,
        JSON.stringify(p.targetIds),
        p.retestOf ?? null,
        now(),
        p.code ? JSON.stringify(p.code) : null
      )
    return this.get(id)!
  }

  get(id: string): Problem | null {
    const r = this.db.prepare('SELECT * FROM practice_problems WHERE id = ?').get(id) as
      Row | undefined
    return r ? toProblem(r) : null
  }

  openProblem(sessionId: string): Problem | null {
    const r = this.db
      .prepare('SELECT * FROM practice_problems WHERE session_id = ? AND ended_at IS NULL')
      .get(sessionId) as Row | undefined
    return r ? toProblem(r) : null
  }

  addHint(problemId: string, level: HintLevel, text: string): void {
    const p = this.get(problemId)
    if (!p) return
    this.db
      .prepare('UPDATE practice_problems SET hints = ? WHERE id = ?')
      .run(JSON.stringify([...p.hints, { level, text }]), problemId)
  }

  answer(problemId: string, answer: Answer): void {
    this.db
      .prepare('UPDATE practice_problems SET answer = ? WHERE id = ?')
      .run(JSON.stringify(answer), problemId)
  }

  endProblem(
    problemId: string,
    verdict: ProblemVerdict,
    notes: { firstBreak?: string; whatWorked?: string } = {}
  ): void {
    this.db
      .prepare(
        'UPDATE practice_problems SET verdict = ?, first_break = ?, what_worked = ?, ended_at = ? WHERE id = ?'
      )
      .run(verdict, notes.firstBreak ?? null, notes.whatWorked ?? null, now(), problemId)
  }

  listProblems(sessionId: string): Problem[] {
    return (
      this.db
        .prepare('SELECT * FROM practice_problems WHERE session_id = ? ORDER BY seq')
        .all(sessionId) as Row[]
    ).map(toProblem)
  }

  /** Undoes a failed turn: problems it posed go. */
  rollbackTo(sessionId: string, messageSeq: number): void {
    this.db
      .prepare('DELETE FROM practice_problems WHERE session_id = ? AND message_seq > ?')
      .run(sessionId, messageSeq)
  }

  /** Puts a problem back as it was before a failed turn (its hints and verdict). */
  restore(p: Problem): void {
    this.db
      .prepare(
        `UPDATE practice_problems SET hints = ?, answer = ?, verdict = ?, first_break = ?,
           what_worked = ?, ended_at = ? WHERE id = ?`
      )
      .run(
        JSON.stringify(p.hints),
        p.answer ? JSON.stringify(p.answer) : null,
        p.verdict ?? null,
        p.firstBreak ?? null,
        p.whatWorked ?? null,
        p.endedAt ?? null,
        p.id
      )
  }
}
