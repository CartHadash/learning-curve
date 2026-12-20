/**
 * The tools the teacher can call during a lesson. Each is a zod "raw shape" (an object of field
 * schemas), the form the Agent SDK's `tool()` expects, plus a description the model reads.
 * Validation beyond the shape (phase rules, unique options, cycles…) lives in validate-tools.ts.
 */
import { languageNames } from '../code/languages'
import { MAX_IO_TESTS } from '../project/io-test'
import { PATTERN_IDS } from '../marks/mistakes'
import { TOPICS } from '../home/topics'
import { PROGRAMME_KINDS } from '../profile/profile'
import { SLIP_KINDS, SLIP_TEXT_MAX } from '../slips/slips'
import { z } from 'zod'

/**
 * Refused when a check or question comes without words (token fix round 2, 2026-12-15): the call
 * then shows nothing, and the tutor sends it again with them.
 */
export const WORDS_MISSING =
  'Nothing was shown: words is empty. Put everything he reads with this in words (your reply to his last answer, any teaching, then the lead-in) and call it again.'

/**
 * What he reads with a check or question, sent inside the call (token fix round 2): it becomes
 * the tutor's message above it, exactly like text written outside the call, and the turn ends
 * with the call.
 */
const wordsField = z
  .string({ error: WORDS_MISSING })
  .trim()
  .min(1, WORDS_MISSING)
  .describe(
    'Everything he reads with it, in Markdown: your reply to his last answer, any teaching, then the lead-in. Shown as your message.'
  )

export const askQuestionShape = {
  words: wordsField,
  question: z.string().min(1).describe('The question itself.'),
  options: z
    .array(z.string().min(1))
    .max(6)
    .optional()
    .describe('Suggested answers; he may pick several, or answer in his own words.'),
  single: z.boolean().optional().describe('true when exactly one option can be right.')
}

/** A code check or problem: the language, and optionally starter code and a practice database. */
const codeShape = z
  .object({
    language: z.string().describe(`${languageNames()}.`),
    starter: z
      .string()
      .max(4000)
      .optional()
      .describe('Code already in his editor (a stub to finish, or code to fix).'),
    setup: z
      .string()
      .max(8000)
      .optional()
      .describe('SQL only: CREATE TABLE and INSERT statements for his practice database.'),
    trace: z
      .array(z.string())
      .optional()
      .describe('trace only: the 1–6 variables he follows, in column order.'),
    tests: z
      .array(
        z.object({
          name: z.string().min(1).max(80).describe('What it checks, in a few words.'),
          code: z
            .string()
            .min(1)
            .max(2000)
            .describe('Python run after his code, in the same namespace; usually asserts.')
        })
      )
      .max(10)
      .optional()
      .describe(
        'Python only: hidden tests his Run tests button runs; each assert says what was expected.'
      ),
    file: z
      .string()
      .max(200)
      .optional()
      .describe(
        'Code projects: the project file this check opens in his editor (a path like "report.py"); his answer is that file.'
      ),
    io_tests: z
      .array(
        z.object({
          name: z.string().min(1).max(80).describe('What it checks, in a few words.'),
          input: z.string().max(2000).describe('Typed into the program (stdin); "" for none.'),
          expected: z.string().max(4000).describe('What it should print.'),
          match: z
            .enum(['exact', 'contains'])
            .describe('exact: the whole output; contains: this text appears in it.')
        })
      )
      .max(MAX_IO_TESTS)
      .optional()
      .describe(
        'Code projects, any language: hidden tests that run the whole project with this input and compare its output.'
      )
  })
  .optional()
  .describe('For code: the language he writes in.')

export const askCheckShape = {
  words: wordsField,
  kind: z
    .enum(['choice', 'math', 'explain', 'code', 'trace'])
    .describe(
      'choice: multiple choice; math: a typed maths answer (formulas, numbers, expressions); explain: his own words (also what a program prints); code: he writes, finishes or fixes code he can run; trace: he fills a trace table for the Python in code.starter, following code.trace.'
    ),
  purpose: z
    .enum(['predict', 'check'])
    .optional()
    .describe(
      'check (default) tests a step just taught; predict asks for a guess before you explain, and a wrong guess is no miss. Teaching only.'
    ),
  nodeId: z
    .string()
    .optional()
    .describe('Teaching: the plan node it belongs to (default: the current one).'),
  prompt: z.string().min(1).describe('The question, in Markdown with LaTeX ($…$).'),
  options: z.array(z.string().min(1)).optional().describe('choice: 2–6 distinct options.'),
  correctIndex: z.number().int().optional().describe('choice: the 0-based right option.'),
  expectedLatex: z
    .string()
    .optional()
    .describe('math with one expected answer: it in LaTeX, checked automatically.'),
  sigFigs: z.number().int().optional().describe('math with a number: significant figures.'),
  explanation: z.string().optional().describe('Shown after he answers: why the answer is right.'),
  code: codeShape
}

const strandShape = z.object({
  name: z.string().min(1),
  floor: z.string().describe('What he reliably gets right.'),
  ceiling: z.string().describe('Where he starts going wrong or not knowing.'),
  misconceptions: z.array(z.string())
})

export const probeDoneShape = {
  goal: z.string().min(1).describe('His goal, made concrete.'),
  strands: z.array(strandShape).describe('One per strand the goal depends on.'),
  minutes: z
    .number()
    .int()
    .min(5)
    .max(600)
    .optional()
    .describe(
      'Only when the header has a "Lesson length:" line: your rough guess of the whole lesson\'s minutes (teaching and checks, not the probe).'
    )
}

export const suggestStyleShape = {
  voice: z.string().min(1).max(40).describe('The built-in voice id, e.g. "exam-coach".'),
  reason: z.string().min(1).max(200).describe('One short sentence to him on why, in his language.')
}

export const makeDemoShape = {
  title: z.string().min(1).max(80).describe('Short title, e.g. "Slicing rows and columns".'),
  brief: z
    .string()
    .min(1)
    .max(1500)
    .describe(
      "What it lets him see or try: the idea, what he changes (or what a watch plays), what to predict first, the lesson's notation."
    ),
  skill: z
    .string()
    .max(80)
    .optional()
    .describe('The best-fitting visual skill id from your instructions.'),
  facts: z
    .array(z.string().min(1).max(200))
    .min(1)
    .max(5)
    .describe(
      '1–5 exact results it must get right, worked out with care (e.g. "a[1:3, 2:5] has shape (2, 3)"); it is tested against them.'
    )
}

const planNodeShape = z.object({
  id: z.string().min(1).describe('Short stable id, e.g. "n1".'),
  title: z.string().min(1),
  dependsOn: z.array(z.string()).describe('Ids of nodes to understand first.'),
  visual: z
    .object(makeDemoShape)
    .optional()
    .describe(
      'A visual for this step, built while he reads the plan; only where seeing beats reading.'
    )
})

const scopeItem = z.object({
  name: z.string().min(1).max(80),
  why: z.string().max(160).optional().describe('needed only: why this project needs it.')
})

export const setPlanShape = {
  nodes: z.array(planNodeShape).describe('The coarse map to the goal, 1–20 nodes.'),
  topics: z
    .array(z.string())
    .max(3)
    .optional()
    .describe('The 1–3 topic ids (from your topic list) this lesson works on.'),
  codeLanguage: z
    .string()
    .optional()
    .describe(
      `When the lesson teaches a programming language: its id (${languageNames()}); every code box opens in it.`
    ),
  scope: z
    .object({
      needed: z.array(scopeItem).max(12),
      later: z.array(scopeItem).max(12),
      skip: z.array(scopeItem).max(12)
    })
    .optional()
    .describe(
      'Code projects: the language sorted for this project. needed (each with why this project needs it), later, skip.'
    )
}

/** Project files the tutor gives: setup, sample data, the parts the learner doesn't write. */
export const projectFilesShape = {
  files: z
    .array(
      z.object({
        path: z
          .string()
          .min(1)
          .max(200)
          .describe('A relative path inside the project, like "main.py" or "data/sales.csv".'),
        content: z
          .string()
          .max(64 * 1024)
          .describe('The whole file.')
      })
    )
    .min(1)
    .max(12)
    .describe('Given files to write or replace. Never his own files.')
}

/** The most points a project's "done" card may list, and the fewest. */
export const DONE_CARD_POINTS = { min: 3, max: 6 } as const

export const setDoneCardShape = {
  title: z.string().min(1).max(120).describe('What the finished project is, in one line.'),
  points: z
    .array(z.string().min(1).max(160))
    .min(DONE_CARD_POINTS.min)
    .max(DONE_CARD_POINTS.max)
    .describe('3 to 6 plain points on what the finished thing is like. No marks or levels.'),
  agreed: z
    .boolean()
    .optional()
    .describe('True once the learner has accepted this version (or asked you to skip it).')
}

export const setCurrentNodeShape = {
  id: z.string().min(1).describe('The plan node now taught.')
}

export const lessonDoneShape = {
  summary: z.string().min(1).describe('Short recap of what he now understands.'),
  next: z
    .array(z.string().min(1).max(80))
    .max(2)
    .optional()
    .describe('Two short titles for ways to take it further.')
}

export const showVisualShape = {
  id: z.string().min(1).describe('The plan step whose visual to show.')
}

export const searchLibraryShape = {
  query: z.string().min(1).max(200).describe('A few distinctive words, e.g. "three-way handshake".')
}

export const readPagesShape = {
  file: z.number().int().describe('File number from search_library.'),
  pages: z.string().min(1).max(40).describe('Pages: "7", "7-9" or "7, 12"; at most 5.')
}

export const bookContentsShape = {
  file: z.number().int().describe('File number from search_library.')
}

export const viewPageShape = {
  file: z.number().int().describe('File number from search_library.'),
  page: z.number().int().min(1).describe('The PDF page number.')
}

export const searchGraphShape = {
  query: z.string().min(1).max(200).describe('What to look for, e.g. "normal vector of a plane".'),
  limit: z.number().int().min(1).max(15).optional().describe('How many (default 8).')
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

/** One part of a photographed answer, written out as he wrote it (read first, mark second). */
export const readAnswerShape = {
  questionId: z.string().min(1).describe('The question id from the list.'),
  label: z.string().min(1).describe('The part label ("a", "b(i)").'),
  text: z
    .string()
    .max(4000)
    .describe(
      'His answer to this part exactly as written, line by line, maths in $…$. Empty when the part is blank.'
    ),
  unsure: z
    .array(z.string().max(200))
    .max(8)
    .optional()
    .describe('Bits of your text you could not read for certain, each copied exactly from it.')
}

export const readingDoneShape = {}

export const nameLessonShape = {
  title: z
    .string()
    .min(2)
    .max(40)
    .describe('Short name, at most 40 characters, e.g. "NumPy & pandas for ML".')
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
    .describe('Topic codes exactly as in his topic list (e.g. "SL1.3"); leave out for any.'),
  marks: z
    .tuple([z.number().int().min(0).max(100), z.number().int().min(0).max(100)])
    .optional()
    .describe('Smallest and largest marks, e.g. [4, 8].'),
  level: z.enum(['SL', 'HL']).optional().describe('SL or HL, where levels exist.'),
  limit: z.number().int().min(1).max(20).optional().describe('How many (default 8).')
}

/** Sections of his notes, slides and photos, found by topic code and title words. */
export const findSectionsShape = {
  topics: z
    .array(z.string().trim().min(1).max(20))
    .max(20)
    .optional()
    .describe('Topic codes exactly as in his topic list; leave out for any.'),
  query: z
    .string()
    .trim()
    .max(100)
    .optional()
    .describe('Words that must all be in a section title.'),
  limit: z.number().int().min(1).max(20).optional().describe('How many (default 8).')
}

export const noteSlipShape = {
  kind: z
    .enum(SLIP_KINDS)
    .describe(
      'misread: you read his answer, a file or the question wrongly; wrong: you said something untrue; unclear: your explanation could not be followed; tool-failure: a tool, command or code you gave failed through your mistake.'
    ),
  what: z.string().min(1).max(SLIP_TEXT_MAX).describe('One sentence on what went wrong.'),
  fix: z.string().max(SLIP_TEXT_MAX).optional().describe('One sentence on how you put it right.')
}

/** The most a re-mark's reason may run to: one sentence he reads on the check. */
export const REGRADE_REASON_MAX = 300

export const regradeShape = {
  checkId: z.string().min(1).describe('The id from the "Graded" line of his answer.'),
  verdict: z.enum(['correct', 'incorrect']).describe('The mark his answer really deserves.'),
  reason: z
    .string()
    .min(1)
    .max(REGRADE_REASON_MAX)
    .describe('One sentence for him on why the automatic mark was wrong, shown on the check.')
}

export const TOOL_SHAPES = {
  ask_question: askQuestionShape,
  ask_check: askCheckShape,
  probe_done: probeDoneShape,
  set_plan: setPlanShape,
  set_done_card: setDoneCardShape,
  project_files: projectFilesShape,
  set_current_node: setCurrentNodeShape,
  name_lesson: nameLessonShape,
  suggest_style: suggestStyleShape,
  lesson_done: lessonDoneShape,
  make_demo: makeDemoShape,
  show_visual: showVisualShape,
  search_library: searchLibraryShape,
  read_pages: readPagesShape,
  book_contents: bookContentsShape,
  view_page: viewPageShape,
  search_graph: searchGraphShape,
  find_questions: findQuestionsShape,
  find_sections: findSectionsShape,
  pose_problem: poseProblemShape,
  give_hint: giveHintShape,
  problem_verdict: problemVerdictShape,
  practice_done: practiceDoneShape,
  add_question: addQuestionShape,
  paper_done: paperDoneShape,
  award: awardShape,
  marking_done: markingDoneShape,
  read_answer: readAnswerShape,
  reading_done: readingDoneShape,
  note_profile: noteProfileShape,
  setup_done: setupDoneShape,
  save_topics: saveTopicsShape,
  note_slip: noteSlipShape,
  regrade: regradeShape
} as const

export type ToolName = keyof typeof TOOL_SHAPES

export const TOOL_DESCRIPTIONS: Record<ToolName, string> = {
  ask_question:
    'Ask one ungraded question to clarify his goal, level or background, with everything he reads in words. Your turn ends with it.',
  ask_check:
    'Pose one graded check, with everything he reads in words. Your turn ends with it. Probing: find the edge of his understanding. Teaching: end every reasoning step with exactly one.',
  probe_done:
    'Finish probing once every strand is bracketed: his concrete goal and, per strand, its floor, ceiling and misconceptions. Call once.',
  set_plan:
    'Record the plan: the smallest set of ideas from what he holds to the goal, as a dependency map. After probe_done; again only if the route must change.',
  set_done_card:
    'Projects only. Show the learner what the finished project should be like, as a card; again whenever it changes. Before set_plan it must be agreed.',
  project_files:
    'Code projects only. Write the given files of the project (setup, sample data, the parts he does not write). It never replaces a file he has edited.',
  set_current_node: 'Mark the plan node you now teach, whenever you move to a new one.',
  name_lesson:
    'Name the lesson for his list (at most 40 characters), once, when the header says it has no name. Needs no reply.',
  suggest_style:
    'Suggest a voice that clearly fits this lesson better, only when the turn allows it, at most once; he answers Switch or Stay.',
  lesson_done: 'End the lesson once the goal feels obviously true to him, with a short recap.',
  make_demo:
    'Ask for an interactive visual, built and tested in the background and shown under your words, when changing, stepping through or predicting something by hand makes a step land. Teaching only, at most one per turn; keep teaching and pose your check as usual.',
  show_visual:
    "Show the visual made for a plan step under your words when its idea comes up, while teaching. It is the turn's one visual.",
  search_library:
    'Search his own course documents (textbooks, syllabus guides, past papers, class notes) for the best-matching pages, with snippets. Cheap; reads nothing in full.',
  read_pages: 'Read the full text of up to 5 pages of a file found with search_library.',
  book_contents:
    "A file's chapter map (from its bookmarks or contents page) with each chapter's first page: where a topic sits or how his course orders things.",
  view_page:
    'See one library page as a picture when its layout matters (a diagram, graph, table, worked layout or badly read scan). Costs about a photo: at most two per turn; read_pages for plain text.',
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
  read_answer:
    'Write out one part of his photographed answer exactly as he wrote it, without judging it, and name any bit you could not read for certain. Calling it again for the same part replaces it.',
  reading_done: 'Finish once every part of every photographed question has been written out.',
  note_profile:
    'Save what you have learned so far about him; call whenever something new is settled, with only the fields that changed. Nothing is lost between calls, and a subject is matched by its name.',
  setup_done:
    'Finish the first-run conversation once at least one subject is saved. Give a summary in plain sentences for the teacher about this learner. Call it once, at the end.',
  save_topics:
    'Save the topic list for this subject: its areas in the order a course teaches them, each with its topics. Call it once, when the list is complete; it ends the job.',
  find_questions:
    'Find real exam questions from his past papers and question banks, least used first, each with id, topic code, marks, session and opening line. Filter by topic codes, marks range and level. Counts toward the library lookups.',
  find_sections:
    'Find sections of his own notes, slides and photos (files and inbox) by topic code or title words, each with file number, pages, title and topic. Read one with read_pages, or see a photo or PDF page with view_page. Counts toward the library lookups.',
  note_slip:
    "Log your own slip for the app makers (a misreading, a wrong statement, an explanation that didn't land, a tool or command that failed through your mistake). Once, briefly, whenever you correct yourself; needs no reply and no mention to him.",
  regrade:
    'Overrule the automatic mark of one of his last few choice or maths answers when it is wrong, with one sentence why that he sees on the check. Once per answer, only when sure.',
  search_graph:
    "Search your notes on what he learned in earlier lessons and files: short claims with the lessons they came from, to build on and not re-teach. Cheap; counts toward this turn's library lookups."
}

export type AskQuestionArgs = z.infer<z.ZodObject<typeof askQuestionShape>>
export type AskCheckArgs = z.infer<z.ZodObject<typeof askCheckShape>>
export type ProbeDoneArgs = z.infer<z.ZodObject<typeof probeDoneShape>>
export type SetPlanArgs = z.infer<z.ZodObject<typeof setPlanShape>>
export type SetDoneCardArgs = z.infer<z.ZodObject<typeof setDoneCardShape>>
export type ProjectFilesArgs = z.infer<z.ZodObject<typeof projectFilesShape>>
export type SetCurrentNodeArgs = z.infer<z.ZodObject<typeof setCurrentNodeShape>>
export type NameLessonArgs = z.infer<z.ZodObject<typeof nameLessonShape>>
export type SuggestStyleArgs = z.infer<z.ZodObject<typeof suggestStyleShape>>
export type LessonDoneArgs = z.infer<z.ZodObject<typeof lessonDoneShape>>
export type ShowVisualArgs = z.infer<z.ZodObject<typeof showVisualShape>>
export type MakeDemoArgs = z.infer<z.ZodObject<typeof makeDemoShape>>
export type SearchLibraryArgs = z.infer<z.ZodObject<typeof searchLibraryShape>>
export type ReadPagesArgs = z.infer<z.ZodObject<typeof readPagesShape>>
export type BookContentsArgs = z.infer<z.ZodObject<typeof bookContentsShape>>
export type ViewPageArgs = z.infer<z.ZodObject<typeof viewPageShape>>
export type SearchGraphArgs = z.infer<z.ZodObject<typeof searchGraphShape>>
export type FindQuestionsArgs = z.infer<z.ZodObject<typeof findQuestionsShape>>
export type FindSectionsArgs = z.infer<z.ZodObject<typeof findSectionsShape>>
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
export type ReadAnswerArgs = z.infer<z.ZodObject<typeof readAnswerShape>>
export type NoteSlipArgs = z.infer<z.ZodObject<typeof noteSlipShape>>
export type RegradeArgs = z.infer<z.ZodObject<typeof regradeShape>>

/** The tools for the first-run setup conversation. */
export const SETUP_TOOLS: ToolName[] = ['ask_question', 'note_profile', 'setup_done']

/** The tools for marking a paper. */
export const MARK_TOOLS: ToolName[] = ['award', 'marking_done']

/** The tools for reading his photographed answers before marking. */
export const READ_TOOLS: ToolName[] = ['read_answer', 'reading_done']

/** The tools for writing a paper. */
export const PAPER_TOOLS: ToolName[] = ['find_questions', 'add_question', 'paper_done']

const LIBRARY: ToolName[] = [
  'search_library',
  'read_pages',
  'book_contents',
  'view_page',
  'search_graph',
  'find_sections'
]

/** The tools a teaching lesson offers. */
export const LESSON_TOOLS: ToolName[] = [
  'ask_question',
  'ask_check',
  'probe_done',
  'set_plan',
  'set_done_card',
  'project_files',
  'set_current_node',
  'name_lesson',
  'suggest_style',
  'lesson_done',
  'make_demo',
  'show_visual',
  ...LIBRARY,
  'find_questions',
  'note_slip',
  'regrade'
]

/** The lesson tools only a project offers; its own instructions describe them (v0.3.0). */
export const PROJECT_TOOLS: ToolName[] = ['set_done_card', 'project_files']

/** The tools a practice session offers. */
export const PRACTICE_TOOLS: ToolName[] = [
  'pose_problem',
  'give_hint',
  'problem_verdict',
  'practice_done',
  ...LIBRARY
]
