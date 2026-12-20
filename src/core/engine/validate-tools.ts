/**
 * Checks every tool call the teacher makes before it can change the lesson or reach the screen.
 * A failed call is returned to the model as an error message so it can try again; nothing broken
 * is ever shown to the learner (Review Focus 3 in the plan).
 */
import { isLanguage, languageNames, type CodeSpec } from '../code/languages'
import { z } from 'zod'
import { BUILT_IN_PERSONA_IDS } from '../personas/persona'
import { repairLatexEscapes } from './latex-escapes'
import type { Problem } from '../practice/types'
import type { Phase } from '../types'
import {
  TOOL_SHAPES,
  type AskCheckArgs,
  type AskQuestionArgs,
  type LessonDoneArgs,
  type MakeDemoArgs,
  type ShowVisualArgs,
  type ReadPagesArgs,
  type BookContentsArgs,
  type ViewPageArgs,
  type SearchGraphArgs,
  type FindQuestionsArgs,
  type FindSectionsArgs,
  type PoseProblemArgs,
  type GiveHintArgs,
  type ProblemVerdictArgs,
  type PracticeDoneArgs,
  LESSON_TOOLS,
  PRACTICE_TOOLS,
  type SearchLibraryArgs,
  type ProbeDoneArgs,
  type SetCurrentNodeArgs,
  type NameLessonArgs,
  type SuggestStyleArgs,
  type NoteSlipArgs,
  type RegradeArgs,
  type SetPlanArgs,
  type SetDoneCardArgs,
  type ProjectFilesArgs,
  type NoteProfileArgs,
  type SaveTopicsArgs,
  type SetupDoneArgs,
  SETUP_TOOLS,
  WORDS_MISSING,
  type ToolName
} from './tool-schemas'

export interface ToolContext {
  phase: Phase
  /**
   * The plan waits: he is choosing the time for this sitting after the probe (sittings,
   * 2026-12-15), so set_plan is refused until his go starts the next turn.
   */
  holdPlan?: boolean
  /**
   * Present when the tutor may suggest another voice (a lesson he started in his own words, in
   * the turn that plans it): the voice he is in now.
   */
  styleFrom?: string
  /** The check waiting for his answer, if any. */
  pendingCheckId: string | null
  /** Whether probe_done has already been recorded. */
  hasProbe: boolean
  /** Ids of the current plan's nodes (empty before set_plan). */
  planIds: string[]
  /** Plan steps still to do, other than the one being taught (lesson_done waits for them). */
  openSteps?: readonly string[]
  /** Visuals already asked for or shown in this turn. */
  demosThisTurn?: number
  /** The visuals plan steps already have, shown or still waiting. */
  visuals?: ReadonlyArray<{ nodeId: string; shown: boolean }>
  /** His topic ids, which set_plan's topics must come from. */
  topicIds?: Set<string>
  /**
   * His last few answers the app marked on its own (choice, and maths with one expected answer),
   * which the tutor may re-mark once each (regrade).
   */
  regradable?: ReadonlyArray<{ id: string; verdict: 'correct' | 'incorrect'; regraded: boolean }>
  /**
   * Present in a project lesson: whether its "done" card has been agreed (v0.3.0), and for a
   * code project its language (code: true).
   */
  project?: { cardAgreed: boolean; code?: boolean; language?: string }
  /** Present in practice sessions: the open problem, the problems owed a retest, and whether
   * he has ended the session himself. */
  /** Present in the first-run setup conversation: how many subjects are saved, and the ids of
   * the personas he can pick. */
  setup?: { subjects: number; personaIds: readonly string[] }
  practice?: {
    open: Problem | null
    /** Problems owed a retest: the id, and the number he and the model see. */
    owed: Array<{ id: string; seq: number }>
    heEnded: boolean
    /** This turn answers his request for a hint. */
    hintAsked: boolean
    hintsThisTurn?: number
    stage: 'warm-up' | 'mixed' | 'retest' | 'review' | 'finish'
    /** A review: one short problem per idea, no hints. */
    review?: boolean
    /** The session has already finished. */
    done: boolean
    /** Practice on a copy of a finished code project (v0.3.0): its language. */
    project?: { cardAgreed: boolean; code?: boolean; language?: string }
  }
}

export type ValidatedCall =
  | { name: 'ask_question'; args: AskQuestionArgs }
  | { name: 'ask_check'; args: AskCheckArgs }
  | { name: 'probe_done'; args: ProbeDoneArgs }
  | { name: 'set_plan'; args: SetPlanArgs }
  | { name: 'set_done_card'; args: SetDoneCardArgs }
  | { name: 'project_files'; args: ProjectFilesArgs }
  | { name: 'set_current_node'; args: SetCurrentNodeArgs }
  | { name: 'name_lesson'; args: NameLessonArgs }
  | { name: 'suggest_style'; args: SuggestStyleArgs }
  | { name: 'note_slip'; args: NoteSlipArgs }
  | { name: 'regrade'; args: RegradeArgs }
  | { name: 'lesson_done'; args: LessonDoneArgs }
  | { name: 'make_demo'; args: MakeDemoArgs }
  | { name: 'show_visual'; args: ShowVisualArgs }
  | { name: 'search_library'; args: SearchLibraryArgs }
  | { name: 'read_pages'; args: ReadPagesArgs }
  | { name: 'book_contents'; args: BookContentsArgs }
  | { name: 'view_page'; args: ViewPageArgs }
  | { name: 'search_graph'; args: SearchGraphArgs }
  | { name: 'find_questions'; args: FindQuestionsArgs }
  | { name: 'find_sections'; args: FindSectionsArgs }
  | { name: 'pose_problem'; args: PoseProblemArgs }
  | { name: 'give_hint'; args: GiveHintArgs }
  | { name: 'problem_verdict'; args: ProblemVerdictArgs }
  | { name: 'practice_done'; args: PracticeDoneArgs }
  | { name: 'note_profile'; args: NoteProfileArgs }
  | { name: 'setup_done'; args: SetupDoneArgs }
  | { name: 'save_topics'; args: SaveTopicsArgs }

export type ValidationResult = { ok: true; value: ValidatedCall } | { ok: false; error: string }

/** A recap is words he can read: at least three of them, never a stray mark like "x". */
const isRecap = (text: string): boolean => (text.match(/\p{L}{2,}/gu) ?? []).length >= 3

/** A project plans only once the learner has agreed what the finished thing should be like. */
export const CARD_FIRST_ERROR =
  'Agree the done card with the learner first. Propose it with set_done_card, ask whether it fits, and call it again with agreed: true once they accept it or ask you to skip it. Then plan.'

export const CHECK_WAITING_ERROR = 'A check is already waiting for the learner; end your turn.'

const MAX_PLAN_NODES = 20
/** A few are usual and none is fine; this only stops a plan that asks for one on every step. */
const MAX_PLAN_VISUALS = 6

const fail = (error: string): ValidationResult => ({ ok: false, error })

/** Rough structural check on LaTeX: balanced braces and no stray $ delimiters. Task 8 adds a real parse. */
export function latexLooksValid(latex: string): boolean {
  if (!latex.trim() || latex.includes('$')) return false
  let depth = 0
  for (let i = 0; i < latex.length; i++) {
    const ch = latex[i]
    if (ch === '\\') {
      i++ // skip the escaped character, e.g. \{ or \}
      continue
    }
    if (ch === '{') depth++
    if (ch === '}' && --depth < 0) return false
  }
  return depth === 0
}

/** The text fields of a check or practice problem that can hold LaTeX. */
interface LatexFields {
  /** A check's words; a practice problem has none. */
  words?: string
  prompt: string
  options?: string[]
  explanation?: string
  expectedLatex?: string
}

/** Puts back backslashes that JSON turned into control characters (see latex-escapes.ts). */
function repairLatexFields<T extends LatexFields>(a: T): T {
  return {
    ...a,
    ...(a.words !== undefined && { words: repairLatexEscapes(a.words) }),
    prompt: repairLatexEscapes(a.prompt),
    ...(a.options && { options: a.options.map((o) => repairLatexEscapes(o)) }),
    ...(a.explanation !== undefined && { explanation: repairLatexEscapes(a.explanation) }),
    ...(a.expectedLatex !== undefined && {
      expectedLatex: repairLatexEscapes(a.expectedLatex, { math: true })
    })
  }
}

/** A question's text with the backslashes JSON swallowed put back, like a check's. */
function questionArgs(data: unknown): AskQuestionArgs {
  const a = data as AskQuestionArgs
  return {
    ...a,
    words: repairLatexEscapes(a.words),
    question: repairLatexEscapes(a.question),
    ...(a.options && { options: a.options.map((o) => repairLatexEscapes(o)) })
  }
}

function hasCycle(nodes: SetPlanArgs['nodes']): boolean {
  const deps = new Map(nodes.map((n) => [n.id, n.dependsOn]))
  const state = new Map<string, 'visiting' | 'done'>()
  const visit = (id: string): boolean => {
    const s = state.get(id)
    if (s === 'visiting') return true
    if (s === 'done') return false
    state.set(id, 'visiting')
    for (const d of deps.get(id) ?? []) if (visit(d)) return true
    state.set(id, 'done')
    return false
  }
  return nodes.some((n) => visit(n.id))
}

function validateSetup(
  tool: ToolName,
  data: unknown,
  setup: NonNullable<ToolContext['setup']>
): ValidationResult {
  if (!SETUP_TOOLS.includes(tool)) return fail(`${tool} is not used in the first-run setup.`)
  switch (tool) {
    case 'note_profile': {
      const a = data as NoteProfileArgs
      if (a.persona !== undefined && !setup.personaIds.includes(a.persona))
        return fail(`"${a.persona}" is not a persona. The ids are: ${setup.personaIds.join(', ')}.`)
      return { ok: true, value: { name: tool, args: a } }
    }
    case 'setup_done':
      if (setup.subjects === 0)
        return fail(
          'Not yet: no subject is saved. Find out what they study, save it with note_profile, then call setup_done.'
        )
      return { ok: true, value: { name: tool, args: data as SetupDoneArgs } }
    default:
      return { ok: true, value: { name: 'ask_question', args: questionArgs(data) } }
  }
}

export function validateToolCall(
  name: string,
  rawArgs: unknown,
  ctx: ToolContext
): ValidationResult {
  if (!(name in TOOL_SHAPES)) return fail(`Unknown tool "${name}".`)
  const tool = name as ToolName
  const parsed = z.object(TOOL_SHAPES[tool]).safeParse(rawArgs)
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    if (issue.message === WORDS_MISSING) return fail(WORDS_MISSING)
    return fail(`Invalid ${tool} arguments: ${issue.path.join('.') || 'input'}: ${issue.message}.`)
  }

  // The setup conversation has its own small set of tools, and they belong nowhere else.
  if (ctx.setup) return validateSetup(tool, parsed.data, ctx.setup)
  if (tool === 'note_profile' || tool === 'setup_done')
    return fail(`${tool} is only used in the first-run setup.`)
  // Topic drafting runs in its own background job (SubjectDrafter), never in a lesson.
  if (tool === 'save_topics') return fail('save_topics is only used when drafting a subject.')

  // Each kind of session has its own tools; the shared library tools belong to both.
  if (
    tool === 'add_question' ||
    tool === 'paper_done' ||
    tool === 'award' ||
    tool === 'marking_done' ||
    tool === 'read_answer' ||
    tool === 'reading_done'
  )
    return fail(`${tool} is only used for exam papers.`)
  if (ctx.practice && !PRACTICE_TOOLS.includes(tool))
    return fail(`${tool} is not used in practice sessions.`)
  if (!ctx.practice && !LESSON_TOOLS.includes(tool))
    return fail(`${tool} is only used in practice sessions.`)
  if (ctx.practice) return validatePractice(tool, parsed.data, ctx.practice)

  switch (tool) {
    case 'ask_question': {
      if (ctx.pendingCheckId) return fail(CHECK_WAITING_ERROR)
      if (ctx.phase === 'done') return fail('The lesson is finished.')
      return { ok: true, value: { name: tool, args: questionArgs(parsed.data) } }
    }

    case 'ask_check': {
      const a = repairLatexFields(parsed.data as unknown as AskCheckArgs)
      if (ctx.pendingCheckId) return fail(CHECK_WAITING_ERROR)
      if (ctx.phase === 'done') return fail('The lesson is finished.')
      if (ctx.phase === 'planning')
        return fail('Record the plan with set_plan before posing checks.')
      if (a.kind === 'choice') {
        const opts = a.options ?? []
        if (opts.length < 2 || opts.length > 6) return fail('A choice check needs 2–6 options.')
        const norm = opts.map((o) => o.trim().toLowerCase())
        if (new Set(norm).size !== norm.length) return fail('Choice options must all be different.')
        if (a.correctIndex === undefined || a.correctIndex < 0 || a.correctIndex >= opts.length)
          return fail(`correctIndex must be between 0 and ${opts.length - 1}.`)
      } else {
        if (a.options || a.correctIndex !== undefined)
          return fail('Only choice checks take options and correctIndex.')
      }
      if (a.kind === 'math') {
        if (a.expectedLatex !== undefined && !latexLooksValid(a.expectedLatex))
          return fail(
            'expectedLatex is not valid LaTeX (check braces; do not include $ delimiters).'
          )
        if (a.sigFigs !== undefined && (a.sigFigs < 1 || a.sigFigs > 10))
          return fail('sigFigs must be between 1 and 10.')
      } else if (a.expectedLatex !== undefined || a.sigFigs !== undefined) {
        return fail('Only math checks take expectedLatex and sigFigs.')
      }
      const codeProblem = codeSpecProblem(a.kind, a.code, ctx.project)
      if (codeProblem) return fail(codeProblem)
      if (a.purpose === 'predict' && ctx.phase !== 'teaching')
        return fail(
          'Predictions are for teaching, before you explain a step. While probing, use check.'
        )
      if (a.nodeId !== undefined && !ctx.planIds.includes(a.nodeId))
        return fail(
          `"${a.nodeId}" is not a node in the current plan. Its ids are: ${ctx.planIds.join(', ')}.`
        )
      if (a.kind === 'explain' && ctx.phase === 'probing')
        return fail(
          'While probing, use choice or math checks so each answer clearly moves the bracket.'
        )
      return { ok: true, value: { name: tool, args: a } }
    }

    case 'probe_done': {
      const a = parsed.data as unknown as ProbeDoneArgs
      if (ctx.phase !== 'probing')
        return fail('probe_done is only used once, at the end of probing.')
      if (a.strands.length === 0) return fail('Record at least one strand.')
      return { ok: true, value: { name: tool, args: a } }
    }

    case 'set_plan': {
      const a = parsed.data as unknown as SetPlanArgs
      if (!ctx.hasProbe || ctx.phase === 'probing')
        return fail('Finish probing with probe_done before planning.')
      if (ctx.holdPlan)
        return fail(
          'He is choosing the time for this sitting. End your turn now; the next turn asks you to plan.'
        )
      if (ctx.phase === 'done') return fail('The lesson is finished.')
      if (ctx.project && !ctx.project.cardAgreed) return fail(CARD_FIRST_ERROR)
      if (a.nodes.length === 0 || a.nodes.length > MAX_PLAN_NODES)
        return fail(`A plan has 1–${MAX_PLAN_NODES} nodes.`)
      const ids = a.nodes.map((n) => n.id)
      if (new Set(ids).size !== ids.length) return fail('Plan node ids must be unique.')
      const known = new Set(ids)
      for (const n of a.nodes)
        for (const d of n.dependsOn)
          if (!known.has(d)) return fail(`Node "${n.id}" depends on unknown node "${d}".`)
      if (hasCycle(a.nodes)) return fail('The plan has a dependency cycle.')
      const has = new Set((ctx.visuals ?? []).map((v) => v.nodeId))
      if (a.nodes.filter((n) => n.visual || has.has(n.id)).length > MAX_PLAN_VISUALS)
        return fail(
          `A plan has at most ${MAX_PLAN_VISUALS} visuals, counting those its steps already have. Keep the ones that beat words by most.`
        )
      if (a.codeLanguage !== undefined && !isLanguage(a.codeLanguage))
        return fail(
          `"${a.codeLanguage}" isn't a language the editor knows: use ${languageNames()}, or leave codeLanguage out.`
        )
      const unknown = (a.topics ?? []).filter((t) => !ctx.topicIds?.has(t))
      if (unknown.length)
        return fail(
          `Unknown topic id(s): ${unknown.join(', ')}. Use ids from the topic list, or leave topics out.`
        )
      return { ok: true, value: { name: tool, args: a } }
    }

    case 'project_files': {
      const a = parsed.data as unknown as ProjectFilesArgs
      if (!ctx.project?.code)
        return fail(
          'project_files is only used in code projects, once set_plan names the language.'
        )
      if (ctx.phase === 'done') return fail('The lesson is finished.')
      const bad = a.files.find((f) => !isProjectPath(f.path))
      if (bad) return fail(`"${bad.path}" is not a file path inside the project, like "data.csv".`)
      const paths = a.files.map((f) => f.path)
      if (new Set(paths).size !== paths.length) return fail('Each file is given once.')
      return { ok: true, value: { name: tool, args: a } }
    }

    case 'set_done_card': {
      const a = parsed.data as unknown as SetDoneCardArgs
      if (!ctx.project) return fail('set_done_card is only used in projects.')
      if (ctx.phase === 'done') return fail('The lesson is finished.')
      const title = a.title.trim()
      const points = a.points.map((p) => p.trim())
      if (!title || points.some((p) => !p))
        return fail('Give the card a title and points he can read, none of them empty.')
      return { ok: true, value: { name: tool, args: { ...a, title, points } } }
    }

    case 'set_current_node': {
      const a = parsed.data as unknown as SetCurrentNodeArgs
      if (ctx.phase === 'planning')
        return fail(
          'The plan waits for his reply before teaching starts. End your turn now; set the first node after he replies.'
        )
      if (!ctx.planIds.includes(a.id))
        return fail(
          `"${a.id}" is not a node in the current plan. Its ids are: ${ctx.planIds.join(', ')}.`
        )
      return { ok: true, value: { name: tool, args: a } }
    }

    case 'name_lesson':
      return { ok: true, value: { name: tool, args: parsed.data as unknown as NameLessonArgs } }

    case 'suggest_style': {
      const a = parsed.data as unknown as SuggestStyleArgs
      if (ctx.styleFrom === undefined || ctx.phase !== 'planning')
        return fail('No style suggestion is wanted here. Carry on without it.')
      if (!(BUILT_IN_PERSONA_IDS as readonly string[]).includes(a.voice))
        return fail(`Unknown voice "${a.voice}". Use one of: ${BUILT_IN_PERSONA_IDS.join(', ')}.`)
      if (a.voice === ctx.styleFrom)
        return fail('That is the voice he is already in, so say nothing about it.')
      return { ok: true, value: { name: tool, args: a } }
    }

    // A slip can be noted at any moment of a lesson, even after a check is posed.
    case 'note_slip': {
      const a = parsed.data as unknown as NoteSlipArgs
      if (!a.what.trim()) return fail('Say in one sentence what went wrong.')
      return { ok: true, value: { name: tool, args: a } }
    }

    // A wrong automatic mark is put right once, on one of his last few answers, never flipped back.
    case 'regrade': {
      const a = parsed.data as unknown as RegradeArgs
      if (ctx.phase === 'done') return fail('The lesson is finished.')
      const target = (ctx.regradable ?? []).find((c) => c.id === a.checkId.trim())
      if (!target)
        return fail(
          `No recent automatically marked answer has the id "${a.checkId}". Only his last few choice and maths answers can be re-marked, by the id on their "Graded" line.`
        )
      if (target.regraded)
        return fail('That answer has already been re-marked once. Leave the mark as it is.')
      if (target.verdict === a.verdict)
        return fail(`That answer is already marked ${a.verdict}, so there is nothing to change.`)
      if (!isRecap(a.reason))
        return fail('Give the reason in one sentence he can read on the check.')
      return {
        ok: true,
        value: { name: tool, args: { ...a, checkId: target.id, reason: a.reason.trim() } }
      }
    }

    // The lesson ends only when nothing waits for him: no check he hasn't answered, no step left,
    // and a recap he can read (a real lesson once ended on "x" right after posing a new check).
    case 'lesson_done': {
      if (ctx.phase !== 'teaching') return fail('lesson_done is only used at the end of teaching.')
      if (ctx.pendingCheckId)
        return fail(
          'A check is waiting for the learner, so the lesson cannot end now. End your turn and read his answer first.'
        )
      if (ctx.openSteps?.length)
        return fail(
          `Plan steps still to do: ${ctx.openSteps.join(', ')}. Teach them first; if he already knows one, move through it with set_current_node.`
        )
      const a = parsed.data as unknown as LessonDoneArgs
      if (!isRecap(a.summary))
        return fail('Write the recap: a sentence or two on what he now understands.')
      return { ok: true, value: { name: tool, args: { ...a, summary: a.summary.trim() } } }
    }

    case 'search_library':
    case 'read_pages':
    case 'book_contents':
    case 'view_page':
    case 'search_graph':
    case 'find_questions':
    case 'find_sections': {
      if (ctx.phase === 'done') return fail('The lesson is finished.')
      if (ctx.pendingCheckId) return fail(CHECK_WAITING_ERROR)
      // zod has already checked the arguments against this tool's shape.
      return { ok: true, value: { name: tool, args: parsed.data } as unknown as ValidatedCall }
    }

    case 'pose_problem':
    case 'give_hint':
    case 'problem_verdict':
    case 'practice_done':
      return fail(`${tool} is only used in practice sessions.`)

    case 'make_demo': {
      if (ctx.phase !== 'teaching') return fail('Visuals are only for teaching.')
      if (ctx.pendingCheckId) return fail(CHECK_WAITING_ERROR)
      if ((ctx.demosThisTurn ?? 0) >= 1) return fail('One visual per turn is enough.')
      return { ok: true, value: { name: tool, args: parsed.data as unknown as MakeDemoArgs } }
    }

    case 'show_visual': {
      const a = parsed.data as unknown as ShowVisualArgs
      if (ctx.phase !== 'teaching') return fail('Visuals are only for teaching.')
      if (ctx.pendingCheckId) return fail(CHECK_WAITING_ERROR)
      if ((ctx.demosThisTurn ?? 0) >= 1) return fail('One visual per turn is enough.')
      const own = (ctx.visuals ?? []).filter((v) => v.nodeId === a.id)
      if (!own.length) return fail(`Step "${a.id}" has no visual. Carry on without one.`)
      if (own.every((v) => v.shown))
        return fail(`The visual for "${a.id}" is already in the lesson. Refer him back to it.`)
      return { ok: true, value: { name: tool, args: a } }
    }
  }
}

/** The rules for practice tools: one open problem at a time, verdicts only after an answer,
 * and no finishing while retests are owed (unless he ended it). */
function validatePractice(
  tool: ToolName,
  data: unknown,
  p: NonNullable<ToolContext['practice']>
): ValidationResult {
  switch (tool) {
    case 'pose_problem': {
      const a = repairLatexFields(data as PoseProblemArgs)
      if (p.done) return fail('This practice session has finished.')
      if (p.open) return fail('A problem is still open. Wait for his answer, or give a verdict.')
      if (p.review && p.stage === 'finish')
        return fail('Every idea in this review has had its question: call practice_done.')
      if (a.kind === 'choice') {
        const n = a.options?.length ?? 0
        if (n < 2 || n > 6) return fail('A choice problem needs 2 to 6 options.')
        if (new Set(a.options).size !== n) return fail('The options must all be different.')
        if (a.correctIndex === undefined || a.correctIndex < 0 || a.correctIndex >= n)
          return fail('correctIndex must point at one of the options.')
      }
      if (a.kind === 'math' && a.expectedLatex !== undefined && !latexLooksValid(a.expectedLatex))
        return fail('expectedLatex is not valid LaTeX.')
      const codeProblem = codeSpecProblem(a.kind, a.code, p.project)
      if (codeProblem) return fail(codeProblem)
      if (a.retestOf !== undefined && !p.owed.some((o) => o.seq === a.retestOf))
        return fail('retestOf must be the number of a problem listed under Still to retest.')
      return { ok: true, value: { name: tool, args: a } }
    }
    case 'give_hint': {
      if (p.review) return fail('There are no hints in a review; give a verdict once he answers.')
      if (!p.open) return fail('There is no open problem to hint at.')
      if (p.open.answer) return fail('He has answered; give a verdict instead.')
      if (!p.hintAsked)
        return fail(
          'Give a hint only when he has asked for one. Answer his question in plain text; explaining what the question means is not a hint.'
        )
      if ((p.hintsThisTurn ?? 0) >= 1) return fail('One hint per request; end your turn.')
      return { ok: true, value: { name: tool, args: data as GiveHintArgs } }
    }
    case 'problem_verdict': {
      const a = data as ProblemVerdictArgs
      if (!p.open?.answer) return fail('Give a verdict only once he has answered the open problem.')
      if (a.verdict === 'right' && !a.whatWorked?.trim())
        return fail('For a right answer, say in one line what made it work (whatWorked).')
      if (a.verdict !== 'right' && !a.firstBreak?.trim())
        return fail('For a wrong or partial answer, point to where it first broke (firstBreak).')
      return { ok: true, value: { name: tool, args: a } }
    }
    case 'practice_done': {
      if (p.done) return fail('This practice session has already finished.')
      if (p.open) return fail('Close the open problem first.')
      if (!p.heEnded && p.owed.length)
        return fail(`Retest these first: ${p.owed.map((o) => `problem ${o.seq}`).join(', ')}.`)
      if (!p.heEnded && p.stage !== 'finish')
        return fail('Keep going: the session is not at its finish stage yet (see the header).')
      return { ok: true, value: { name: tool, args: data as PracticeDoneArgs } }
    }
    default:
      // The library tools: zod has checked the arguments.
      return { ok: true, value: { name: tool, args: data } as unknown as ValidatedCall }
  }
}

/** What is wrong with a check's or problem's code spec, if anything. */
const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/

function codeSpecProblem(
  kind: string,
  code: CodeSpec | undefined,
  project?: ToolContext['project']
): string | null {
  if (kind === 'trace') {
    if (!code || code.language !== 'python' || !code.starter?.trim())
      return 'A trace check needs code.language "python" and the code to trace in code.starter.'
    const vars = code.trace ?? []
    if (vars.length < 1 || vars.length > 6)
      return 'A trace check needs code.trace: the 1–6 variable names he follows.'
    if (!vars.every((v) => IDENTIFIER.test(v)))
      return 'Each code.trace entry is a variable name, like "total" or "i", with no spaces.'
    if (vars.some((v) => v.toLowerCase() === 'output'))
      return 'The table already has an Output column: rename that variable in the code.'
    return null
  }
  if (code?.trace) return 'Only trace checks take code.trace.'
  if (kind !== 'code') return code ? 'Only code checks take code.' : null
  if (!code) return `A code check needs code.language (${languageNames()}).`
  if (!isLanguage(code.language))
    return `"${code.language}" isn't a language the editor knows: use ${languageNames()}.`
  if (code.setup !== undefined && code.language !== 'sql')
    return 'Only SQL checks take setup (the practice database).'
  if (code.tests?.length && code.language !== 'python') return 'Only Python checks take tests.'
  if ((code.file !== undefined || code.io_tests?.length) && !project?.code)
    return 'code.file and code.io_tests are only for code projects.'
  if (code.file !== undefined) {
    if (!isProjectPath(code.file))
      return `"${code.file}" is not a file path inside the project, like "report.py".`
    if (project && code.language !== project.language)
      return `This project is in ${project.language}: a check's file is in that language too.`
  }
  return null
}

/** A relative path inside the project folder: no leading /, no .. or empty parts, no backslash. */
export const isProjectPath = (p: string): boolean =>
  p.length > 0 &&
  p.length <= 200 &&
  !p.startsWith('/') &&
  !p.includes('\\') &&
  !p.includes('\0') &&
  p.split('/').every((x) => x !== '' && x !== '.' && x !== '..')
