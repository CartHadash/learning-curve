/**
 * The tools the teacher can call during a lesson. Each is a zod "raw shape" (an object of field
 * schemas), the form the Agent SDK's `tool()` expects, plus a description the model reads.
 * Validation beyond the shape (phase rules, unique options, cycles…) lives in validate-tools.ts.
 */
import { languageNames } from '../code/languages'
import { PATTERN_IDS } from '../marks/mistakes'
import { TOPICS } from '../home/topics'
import { PROGRAMME_KINDS } from '../profile/profile'
import { SLIP_KINDS, SLIP_TEXT_MAX } from '../slips/slips'
import { z } from 'zod'

export const askQuestionShape = {
  question: z
    .string()
    .min(1)
    .describe('One clarifying question about his goal, background or preferences.'),
  options: z
    .array(z.string().min(1))
    .max(6)
    .optional()
    .describe(
      'Optional suggested answers. He may pick several, and can always answer in his own words instead.'
    ),
  single: z
    .boolean()
    .optional()
    .describe('true when exactly one of the options makes sense. Default: he may pick several.')
}

/** A code check or problem: the language, and optionally starter code and a practice database. */
const codeShape = z
  .object({
    language: z.string().describe(`${languageNames()}.`),
    starter: z
      .string()
      .max(4000)
      .optional()
      .describe(
        'Code already in his editor when the question opens (a stub to finish, or code to fix).'
      ),
    setup: z
      .string()
      .max(8000)
      .optional()
      .describe(
        'SQL only: CREATE TABLE and INSERT statements for a small practice database his query runs on.'
      ),
    trace: z
      .array(z.string())
      .optional()
      .describe(
        'trace checks only: the 1–6 variable names he follows in the trace table, in column order.'
      ),
    tests: z
      .array(
        z.object({
          name: z.string().min(1).max(80).describe('What the test checks, in a few words.'),
          code: z
            .string()
            .min(1)
            .max(2000)
            .describe(
              'Python statements run after his code, in the same namespace; usually asserts.'
            )
        })
      )
      .max(10)
      .optional()
      .describe(
        'Python only: hidden tests his Run tests button runs, so he sees which pass. Give an assert message saying what was expected.'
      )
  })
  .optional()
  .describe('For code: the language he writes in. He can run it on his Mac before submitting.')

export const askCheckShape = {
  kind: z
    .enum(['choice', 'math', 'explain', 'code', 'trace'])
    .describe(
      'choice = multiple choice; math = a mathematical answer he types (formulas, numbers, expressions only); explain = he answers in his own words (also what a program prints); code = he writes, finishes or fixes code in an editor where he can run it; trace = he fills a trace table for Python code you give (code.starter) and the variables you name (code.trace).'
    ),
  purpose: z
    .enum(['predict', 'check'])
    .optional()
    .describe(
      'check (default) tests a step you have just taught. predict asks for a guess BEFORE you explain, so they think first; a wrong prediction is not a miss. Teaching only.'
    ),
  nodeId: z
    .string()
    .optional()
    .describe(
      'While teaching: the plan node this question belongs to. Defaults to the current node.'
    ),
  prompt: z.string().min(1).describe('The question, in Markdown with LaTeX ($…$) for maths.'),
  options: z.array(z.string().min(1)).optional().describe('For choice: 2–6 distinct options.'),
  correctIndex: z
    .number()
    .int()
    .optional()
    .describe('For choice: the 0-based index of the correct option.'),
  expectedLatex: z
    .string()
    .optional()
    .describe(
      'For math with a single expected answer: that answer in LaTeX, so it can be checked automatically.'
    ),
  sigFigs: z
    .number()
    .int()
    .optional()
    .describe('For math with a numeric answer: the significant figures required.'),
  explanation: z
    .string()
    .optional()
    .describe('Shown to him after he answers: why the right answer is right.'),
  code: codeShape
}

const strandShape = z.object({
  name: z.string().min(1),
  floor: z.string().describe('What he reliably gets right in this strand.'),
  ceiling: z.string().describe('Where he starts getting it wrong or does not know.'),
  misconceptions: z.array(z.string()),
  buildFrom: z.string().describe('What the lesson should build on.')
})

export const probeDoneShape = {
  goal: z.string().min(1).describe('His goal, made concrete.'),
  strands: z.array(strandShape).describe('One entry per strand the goal depends on.')
}

export const makeDemoShape = {
  title: z.string().min(1).max(80).describe('A short title, e.g. "Slicing rows and columns".'),
  brief: z
    .string()
    .min(1)
    .max(1500)
    .describe(
      'What the visual should let him see or try: the idea, what he can change, what he should predict before seeing it, and the notation the lesson uses.'
    ),
  skill: z
    .string()
    .max(40)
    .optional()
    .describe('The id of the visual skill that fits best, from the list in your instructions.'),
  facts: z
    .array(z.string().min(1).max(200))
    .min(1)
    .max(5)
    .describe(
      'One to five exact results the visual must get right, worked out with care, e.g. "a[1:3, 2:5] has shape (2, 3)". The app tests the visual against them.'
    )
}

const planNodeShape = z.object({
  id: z.string().min(1).describe('Short stable id, e.g. "n1".'),
  title: z.string().min(1),
  dependsOn: z.array(z.string()).describe('Ids of nodes that must be understood first.'),
  visual: z
    .object(makeDemoShape)
    .optional()
    .describe(
      'An interactive visual for this step, made while he reads the plan. Only where seeing beats reading; most steps have none.'
    )
})

export const setPlanShape = {
  nodes: z
    .array(planNodeShape)
    .describe('The coarse map from what he holds to the goal, 1–20 nodes.'),
  topics: z
    .array(z.string())
    .max(3)
    .optional()
    .describe('The 1–3 topic ids (from the topic list you were given) that this lesson works on.')
}

export const setCurrentNodeShape = {
  id: z.string().min(1).describe('The plan node now being taught.')
}

export const lessonDoneShape = {
  summary: z.string().min(1).describe('A short recap of what he now understands.'),
  next: z
    .array(z.string().min(1).max(80))
    .max(2)
    .optional()
    .describe('Two short titles (a few words each) for natural ways to take this lesson further.')
}

export const showVisualShape = {
  id: z.string().min(1).describe('The plan step whose visual to show.')
}

export const searchLibraryShape = {
  query: z
    .string()
    .min(1)
    .max(200)
    .describe(
      'A few distinctive words to look for, e.g. "three-way handshake" or "binary search complexity".'
    )
}

export const readPagesShape = {
  file: z.number().int().describe('The file number from search_library results.'),
  pages: z.string().min(1).max(40).describe('Pages to read: "7", "7-9" or "7, 12". At most 5.')
}

export const bookContentsShape = {
  file: z.number().int().describe('The file number from search_library results.')
}

export const viewPageShape = {
  file: z.number().int().describe('The file number from search_library results.'),
  page: z.number().int().min(1).describe('The page to look at (a PDF page number).')
}

export const searchGraphShape = {
  query: z
    .string()
    .min(1)
    .max(200)
    .describe('What to look for among the ideas he has learned, e.g. "normal vector of a plane".'),
  limit: z
    .number()
    .int()
    .min(1)
    .max(15)
    .optional()
    .describe('How many ideas to return (default 8).')
}

export const poseProblemShape = {
  mode: z
    .enum(['recall', 'discriminate', 'compose'])
    .describe(
      'recall = bring an idea up from a weak cue; discriminate = choose it over a look-alike; compose = chain several ideas in one problem.'
    ),
  kind: z
    .enum(['choice', 'math', 'explain', 'code'])
    .describe(
      'choice = multiple choice; math = a maths answer he types; explain = in his words; code = he writes code in an editor where he can run it.'
    ),
  code: codeShape,
  prompt: z.string().min(1).describe('The problem, in Markdown with LaTeX ($…$). No teaching.'),
  options: z.array(z.string().min(1)).optional().describe('For choice: 2–6 distinct options.'),
  correctIndex: z.number().int().optional().describe('For choice: the 0-based correct option.'),
  expectedLatex: z.string().optional().describe('For math: the answer in LaTeX, to check it.'),
  sigFigs: z.number().int().optional().describe('For a numeric answer: significant figures.'),
  modelSolution: z
    .string()
    .min(20)
    .max(4000)
    .describe('Your full worked solution, committed now; he sees it only when the problem ends.'),
  targetIds: z
    .array(z.number().int())
    .min(1)
    .max(5)
    .describe('The ids of the ideas (from the header) this problem practises.'),
  retestOf: z
    .number()
    .int()
    .optional()
    .describe('When this retests an earlier problem: its number, as listed under Still to retest.')
}

export const giveHintShape = {
  level: z
    .union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)])
    .describe('1 nudge, 2 pointer, 3 key step, 4 worked step. Give the lowest that unblocks him.'),
  text: z.string().min(1).describe('The hint itself.')
}

export const problemVerdictShape = {
  verdict: z.enum(['right', 'wrong', 'partial']),
  firstBreak: z
    .string()
    .optional()
    .describe('For wrong or partial: the first place his answer went off, without the fix.'),
  whatWorked: z.string().optional().describe('For right: in one line, what made it work.')
}

export const practiceDoneShape = {
  summary: z.string().min(1).describe('A short wrap-up: what held, what to come back to.')
}

const schemePointShape = z.object({
  code: z.enum(['M', 'A', 'R', 'B', 'AG']),
  marks: z.number().int().min(0).max(10),
  text: z.string().min(1)
})
const questionPartShape = z.object({
  label: z.string().min(1).max(10),
  prompt: z.string().min(1),
  marks: z.number().int().min(1).max(30),
  kind: z.enum(['math', 'explain']),
  scheme: z.array(schemePointShape).min(1),
  expectedLatex: z.string().optional()
})

export const addQuestionShape = {
  topic: z.string().min(1).optional().describe('The syllabus topic of a new question.'),
  parts: z
    .array(questionPartShape)
    .min(1)
    .optional()
    .describe('The parts, each with marks and its markscheme points (AG carries 0 marks).'),
  reuse: z
    .number()
    .int()
    .optional()
    .describe('Instead of writing one: the id of one of his unseen past questions, from the list.')
}

export const paperDoneShape = {
  note: z.string().describe('One line on the paper as written (balance, difficulty).')
}

export const awardShape = {
  questionId: z.string().min(1).describe('The question id from the list.'),
  label: z.string().min(1).describe('The part label ("a", "b(i)").'),
  awarded: z.number().int().min(0).describe('Marks awarded for this part.'),
  codes: z.array(z.string().max(8)).max(12).describe('The mark codes earned, e.g. ["M1", "A1"].'),
  comment: z.string().max(600).describe('One or two sentences to him on this part.'),
  lost: z.string().max(400).optional().describe('Where marks were lost, if any were.'),
  topicId: z.string().optional().describe('The topic id (from the topic list) this part tests.'),
  pattern: z
    .enum(PATTERN_IDS)
    .optional()
    .describe('When marks were lost: the one mistake pattern that best names why.')
}

export const markingDoneShape = {
  summary: z.string().max(1500).describe('What went well and what to work on, in a few sentences.')
}

export const nameLessonShape = {
  title: z
    .string()
    .min(2)
    .max(40)
    .describe('A short name for the lesson, at most 40 characters, e.g. "NumPy & pandas for ML".')
}

export const noteProfileShape = {
  programme: z
    .string()
    .max(120)
    .optional()
    .describe('The course or system he follows, in his words.'),
  programmeKind: z
    .enum(PROGRAMME_KINDS)
    .optional()
    .describe('Which family that programme belongs to.'),
  stage: z.string().max(120).optional().describe('Where he is in it: a year, a term, a phase.'),
  subjects: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(80).describe('The subject, as he names it.'),
        level: z.string().max(20).optional().describe('HL, SL, or whatever level word applies.'),
        examDate: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .optional()
          .describe('Final exam date as YYYY-MM-DD, only if he knows it.'),
        goal: z.string().max(200).optional().describe('What he wants from this subject.'),
        topic: z.enum(TOPICS).optional().describe('The closest topic id for this subject.'),
        remove: z.boolean().optional().describe('True to drop a subject saved by mistake.')
      })
    )
    .max(12)
    .optional()
    .describe('Subjects settled so far; each is matched by name and merged into what is saved.'),
  goals: z.string().max(400).optional().describe('His wider aims, in a sentence or two.'),
  study: z
    .object({
      hoursPerWeek: z.number().min(0).max(80).optional().describe('Hours a week he can study.'),
      hard: z.string().max(300).optional().describe('What he finds hardest about studying.'),
      explanations: z.string().max(200).optional().describe('How he likes things explained.')
    })
    .optional()
    .describe('How he studies.'),
  persona: z.string().optional().describe('The id of the teaching persona he picked.'),
  files: z
    .array(z.object({ fileId: z.number().int(), subject: z.string() }))
    .max(10)
    .optional()
    .describe('Library files he says belong to a subject, by file id.')
}

export const setupDoneShape = {
  summary: z
    .string()
    .min(40)
    .max(1500)
    .describe(
      'Plain sentences for the teacher about this learner: what they study, why, and how they like to be taught.'
    )
}

/** The topic list drafted for a new subject: areas in teaching order, each with its topics. */
export const saveTopicsShape = {
  areas: z
    .array(
      z.object({
        code: z.string().trim().min(1).max(12).describe('A short code for the area, e.g. "A1".'),
        name: z.string().trim().min(1).max(80).describe('The area, as a course heading.'),
        topics: z
          .array(
            z.object({
              code: z.string().trim().min(1).max(16).describe('A short code, e.g. "A1.2".'),
              name: z.string().trim().min(1).max(120).describe('The topic, in a few words.')
            })
          )
          .min(1)
          .max(40)
          .describe('The topics of this area, in the order a course teaches them.')
      })
    )
    .min(1)
    .max(12)
    .describe('The whole subject, area by area, in teaching order.')
}

/** Real exam questions from his own files, found by topic code and marks. */
export const findQuestionsShape = {
  topics: z
    .array(z.string().trim().min(1).max(20))
    .max(20)
    .optional()
    .describe(
      'Syllabus topic codes, exactly as in his topic list (e.g. "SL1.3"). Leave out for any topic.'
    ),
  marks: z
    .tuple([z.number().int().min(0).max(100), z.number().int().min(0).max(100)])
    .optional()
    .describe('The smallest and largest marks a question may have, e.g. [4, 8].'),
  level: z.enum(['SL', 'HL']).optional().describe('SL or HL, for subjects that have levels.'),
  limit: z.number().int().min(1).max(20).optional().describe('How many to return (default 8).')
}

export const noteSlipShape = {
  kind: z
    .enum(SLIP_KINDS)
    .describe(
      'misread = you read his answer, a file or the question wrongly; wrong = you said something untrue; unclear = you explained it so it could not be followed; tool-failure = a tool, command or code you gave failed through your own mistake.'
    ),
  what: z
    .string()
    .min(1)
    .max(SLIP_TEXT_MAX)
    .describe(
      'One sentence on what went wrong, e.g. "the commands failed because T1 was never set".'
    ),
  fix: z
    .string()
    .max(SLIP_TEXT_MAX)
    .optional()
    .describe('Optional: one sentence on how you put it right.')
}

export const TOOL_SHAPES = {
  ask_question: askQuestionShape,
  ask_check: askCheckShape,
  probe_done: probeDoneShape,
  set_plan: setPlanShape,
  set_current_node: setCurrentNodeShape,
  name_lesson: nameLessonShape,
  lesson_done: lessonDoneShape,
  make_demo: makeDemoShape,
  show_visual: showVisualShape,
  search_library: searchLibraryShape,
  read_pages: readPagesShape,
  book_contents: bookContentsShape,
  view_page: viewPageShape,
  search_graph: searchGraphShape,
  find_questions: findQuestionsShape,
  pose_problem: poseProblemShape,
  give_hint: giveHintShape,
  problem_verdict: problemVerdictShape,
  practice_done: practiceDoneShape,
  add_question: addQuestionShape,
  paper_done: paperDoneShape,
  award: awardShape,
  marking_done: markingDoneShape,
  note_profile: noteProfileShape,
  setup_done: setupDoneShape,
  save_topics: saveTopicsShape,
  note_slip: noteSlipShape
} as const

export type ToolName = keyof typeof TOOL_SHAPES

export const TOOL_DESCRIPTIONS: Record<ToolName, string> = {
  ask_question:
    'Ask him one ungraded clarifying question (his goal, level, what he has studied). After calling it, end your turn and wait for his reply.',
  ask_check:
    'Pose one graded check. While probing, use it to locate the edge of his understanding; while teaching, end every reasoning step with exactly one. After calling it, end your turn and wait for his answer.',
  probe_done:
    'Finish probing: record his concrete goal and, for each strand, the floor, ceiling, misconceptions and what to build from. Call once, when every strand is bracketed.',
  set_plan:
    'Record the lesson plan: the smallest set of ideas leading from what he holds to the goal, as a dependency map. Call after probe_done; call again only if the plan must change.',
  set_current_node: 'Mark which plan node you are now teaching. Call when you move to a new node.',
  name_lesson:
    'Give the lesson a short name (at most 40 characters) for his lesson list. Call it once, when the header says the lesson has no name yet; it needs no reply.',
  lesson_done: 'End the lesson once the goal feels obviously true to him. Give a short recap.',
  make_demo:
    'Ask for an interactive visual (built and tested in the background, shown under your text) when stepping through, changing or predicting something by hand makes a step land. At most one per turn and only while teaching; keep teaching and pose your check as usual.',
  show_visual:
    "Show the visual that was made for a plan step, under your text. Call it when its idea comes up, while teaching; it counts as the turn's one visual.",
  search_library:
    "Search the learner's own course documents (his library folders: textbooks, syllabus guides, past papers, class notes) and get the best-matching pages with snippets. Fast and cheap; nothing is read in full.",
  read_pages: 'Read the full text of a few pages (at most 5) of a file found with search_library.',
  book_contents:
    'Get the chapter map of one file in his library (from its bookmarks or its printed contents page), with the page each chapter starts on. Use it to see where a topic sits in his textbook or how his course orders things.',
  view_page:
    'Look at one page of a library file as a picture, when the layout matters: a diagram, graph, table or worked layout, or a scanned page whose text reads badly. Costs about as much as a photo, so at most two per turn; prefer read_pages for plain text.',
  pose_problem:
    'Pose one practice problem, with your full model solution committed now (he sees it only when the problem ends). After calling it, end your turn and wait for his answer.',
  give_hint:
    'Give him a hint on the open problem when he asks for one or is stuck: the lowest level that unblocks him. Then end your turn.',
  problem_verdict:
    'Close the open problem once he has answered: right (say in one line what made it work) or wrong/partial (point to the first place it broke, without fixing it).',
  practice_done:
    'End the practice session once the stage is finish (or he has ended it), with a short summary.',
  add_question:
    'Add the next question to the paper: either a new one (topic and parts, each part with its marks and markscheme points) or one of his unseen past questions by id (with parts and a scheme when the list says it has none).',
  paper_done: 'Finish the paper once its total marks match the target. Call it once, at the end.',
  award:
    'Award marks for one part against its markscheme, with the codes earned, a short comment, and where any marks were lost. Calling it again for the same part replaces the mark.',
  marking_done: 'Finish the marking once every part has a mark, with a short summary.',
  note_profile:
    'Save what you have learned so far about him; call whenever something new is settled, with only the fields that changed. Nothing is lost between calls, and a subject is matched by its name.',
  setup_done:
    'Finish the first-run conversation once at least one subject is saved. Give a summary in plain sentences for the teacher about this learner. Call it once, at the end.',
  save_topics:
    'Save the topic list for this subject: its areas in the order a course teaches them, each with its topics. Call it once, when the list is complete; it ends the job.',
  find_questions:
    'Find real exam questions from his own past papers and question banks, least used first: each with its id, topic code, marks, session and opening line. Filter by topic codes, a marks range and level. Counts toward the library lookups for this turn.',
  note_slip:
    'Log a slip of your own for the app makers: a misreading, a wrong statement, an explanation that did not land, or a tool or command you gave that failed through your mistake. Call it once, briefly, whenever you correct yourself; it needs no reply and no mention to him.',
  search_graph:
    'Search your notes on what he has already learned in earlier lessons and files: short claims, each with the lessons it came from. Use it to build on what he holds and to avoid re-teaching it. Cheap; counts toward the library lookups for this turn.'
}

export type AskQuestionArgs = z.infer<z.ZodObject<typeof askQuestionShape>>
export type AskCheckArgs = z.infer<z.ZodObject<typeof askCheckShape>>
export type ProbeDoneArgs = z.infer<z.ZodObject<typeof probeDoneShape>>
export type SetPlanArgs = z.infer<z.ZodObject<typeof setPlanShape>>
export type SetCurrentNodeArgs = z.infer<z.ZodObject<typeof setCurrentNodeShape>>
export type NameLessonArgs = z.infer<z.ZodObject<typeof nameLessonShape>>
export type LessonDoneArgs = z.infer<z.ZodObject<typeof lessonDoneShape>>
export type ShowVisualArgs = z.infer<z.ZodObject<typeof showVisualShape>>
export type MakeDemoArgs = z.infer<z.ZodObject<typeof makeDemoShape>>
export type SearchLibraryArgs = z.infer<z.ZodObject<typeof searchLibraryShape>>
export type ReadPagesArgs = z.infer<z.ZodObject<typeof readPagesShape>>
export type BookContentsArgs = z.infer<z.ZodObject<typeof bookContentsShape>>
export type ViewPageArgs = z.infer<z.ZodObject<typeof viewPageShape>>
export type SearchGraphArgs = z.infer<z.ZodObject<typeof searchGraphShape>>
export type FindQuestionsArgs = z.infer<z.ZodObject<typeof findQuestionsShape>>
export type PoseProblemArgs = z.infer<z.ZodObject<typeof poseProblemShape>>
export type GiveHintArgs = z.infer<z.ZodObject<typeof giveHintShape>>
export type ProblemVerdictArgs = z.infer<z.ZodObject<typeof problemVerdictShape>>
export type PracticeDoneArgs = z.infer<z.ZodObject<typeof practiceDoneShape>>
export type AddQuestionArgs = z.infer<z.ZodObject<typeof addQuestionShape>>
export type PaperDoneArgs = z.infer<z.ZodObject<typeof paperDoneShape>>

export type SaveTopicsArgs = z.infer<z.ZodObject<typeof saveTopicsShape>>
export type NoteProfileArgs = z.infer<z.ZodObject<typeof noteProfileShape>>
export type SetupDoneArgs = z.infer<z.ZodObject<typeof setupDoneShape>>
export type AwardArgs = z.infer<z.ZodObject<typeof awardShape>>
export type NoteSlipArgs = z.infer<z.ZodObject<typeof noteSlipShape>>

/** The tools for the first-run setup conversation. */
export const SETUP_TOOLS: ToolName[] = ['ask_question', 'note_profile', 'setup_done']

/** The tools for marking a paper. */
export const MARK_TOOLS: ToolName[] = ['award', 'marking_done']

/** The tools for writing a paper. */
export const PAPER_TOOLS: ToolName[] = ['find_questions', 'add_question', 'paper_done']

const LIBRARY: ToolName[] = [
  'search_library',
  'read_pages',
  'book_contents',
  'view_page',
  'search_graph'
]

/** The tools a teaching lesson offers. */
export const LESSON_TOOLS: ToolName[] = [
  'ask_question',
  'ask_check',
  'probe_done',
  'set_plan',
  'set_current_node',
  'name_lesson',
  'lesson_done',
  'make_demo',
  'show_visual',
  ...LIBRARY,
  'find_questions',
  'note_slip'
]

/** The tools a practice session offers. */
export const PRACTICE_TOOLS: ToolName[] = [
  'pose_problem',
  'give_hint',
  'problem_verdict',
  'practice_done',
  ...LIBRARY
]
