/**
 * The contract between the window (renderer) and the main process.
 * Every request the UI can make is listed here with its payload and result type, so both sides
 * are type-checked against the same definition.
 */
import type { LookChoice } from './look'
import type { EffortId, ModelId } from '../core/lesson/lesson-options'
import type { ProblemView } from '../core/practice/types'
import type { SignInState } from '../core/setup/sign-in-plan'
import type { ProfileOrigin, ProgrammeKind } from '../core/profile/profile'
import type {
  Paper,
  PaperAttempt,
  PaperQuestion,
  PaperScope,
  PastPaper,
  PastQuestionView
} from '../core/papers/types'
import type { GraphRun, Proposition, Provenance } from '../core/graph/types'
export type { ChainIdea, ChainSource, GraphMapData, MapIdea } from '../core/graph/types'
export type { SessionTag, Subject, Topic, SubjectWithTopics } from '../core/subjects/types'
export type { ProficiencyLevel, TopicProficiency } from '../core/subjects/proficiency'
import type { Job } from '../core/processes/claude-processes'
import type { DictationEvent } from '../core/dictation/words'
import type { KitStatus } from '../core/code/kit-status'
import type { Topic as HomeTopic } from '../core/home/topics'
export type { DeadlineRow } from '../core/today/deadlines'
export type { TodayView } from '../core/today/view'
export type { Rec } from '../core/today/recommend'
export type { InboxItem } from '../core/inbox/types'
export type {
  Assessment,
  Boundary,
  RecurringMistake,
  ResultWithTopics,
  TopicNote,
  TopicRow
} from '../core/marks/types'
import type {
  Check,
  Message,
  Session,
  SideThread,
  Demo,
  LessonSource,
  PageRef,
  TurnState
} from '../core/types'

import type { LessonChannels } from './ipc/lesson'
import type { GraphChannels } from './ipc/graph'
import type { LibraryChannels } from './ipc/library'
import type { PapersChannels } from './ipc/papers'
import type { SubjectsChannels } from './ipc/subjects'
import type { TodayChannels } from './ipc/today'
import type { HomeChannels } from './ipc/home'
import type { SetupChannels } from './ipc/setup'
import type { AiChannels } from './ipc/ai'
import type { AppChannels, UpdateState } from './ipc/app'
export type { UpdateState } from './ipc/app'
import type { ProjectView } from '../core/project/project'
export type { ProjectView } from '../core/project/project'

/** Everything the lesson screen needs to draw one session. */
export interface SessionView {
  session: Session
  messages: Message[]
  checks: Check[]
  turn: TurnState
  sideThreads: SideThread[]
  demos: Demo[]
  /** Files he attached to this lesson. */
  sources: LessonSource[]
  /** Library pages the teacher read or looked at, shown as cards under their messages. */
  pageRefs: PageRef[]
  /** Adding this lesson's ideas to his graph, once it has started (null before). */
  graphRun: GraphRun | null
  /** A practice session's problems (model solutions only on ended ones). */
  problems: ProblemView[]
  /** The lesson's project, if it is one (v0.3.0); null for practice. */
  project: ProjectView | null
}

/** What the Library screen shows. */
export interface LibraryView {
  folders: Array<{ path: string; files: number; indexed: number; errors: number; pages: number }>
  status: {
    state:
      | 'idle'
      | 'scanning'
      | 'indexing'
      | 'reading-scans'
      | 'paused-battery'
      | 'paused-low-power'
      | 'paused-heat'
    current?: string
    files: number
    indexed: number
    pending: number
    errors: number
    pages: number
    scansPending: number
    scansDone: number
  }
  /** Files that could not be read, most recent first (at most 50). */
  errors: Array<{ name: string; path: string; error: string }>
}

/** The two exam-tool tabs, each shown or hidden on its own. */
export type ExtraTab = 'deadlines' | 'papers'
/** A part of the start screen he can hide: the Continue line, or the week mark at the bottom left. */
export type HomePart = 'resume' | 'corner'
/**
 * A thing he can switch on or off in Settings: a tab, the grade boundaries on a subject's page, a
 * part of the start screen, or study time (the clock, the sitting and the minutes) as a whole.
 */
export type ExtraSwitch = ExtraTab | 'boundaries' | HomePart | 'time'

/** The first-time tour and the exam tools (first-time tour design 2026-12-05). */
export interface FirstRunState {
  /** The tour should run now. */
  tour: boolean
  /** The Deadlines tab is shown. */
  deadlines: boolean
  /** The Papers tab is shown. */
  papers: boolean
  /** Grade boundaries are shown on a subject's page (off until he switches them on). */
  boundaries: boolean
  /** The start screen's Continue line is shown (on until he switches it off). */
  resume: boolean
  /** The start screen's week mark at the bottom left is shown (on until he switches it off). */
  corner: boolean
  /**
   * Study time is on (until he switches it off): the study clock counts, the lesson shows its sand
   * clock and the sitting screen, the tutor hears about the sitting, and the week shows minutes.
   */
  time: boolean
}

export interface ProfileView {
  origin: ProfileOrigin | null
  programmeKind: ProgrammeKind | null
  /** True for an IB learner (or an install that predates setup): IB-only features show. */
  ib: boolean
  subjects: Array<{
    name: string
    level: string | null
    subjectId: string | null
    colour: string | null
  }>
  /** The earliest exam date among his live subjects. */
  examDate: string | null
  persona: string | null
}

/** Every channel: request and response types, one map per feature in ./ipc/. */
export interface IpcContract
  extends
    LessonChannels,
    GraphChannels,
    LibraryChannels,
    PapersChannels,
    SubjectsChannels,
    TodayChannels,
    HomeChannels,
    SetupChannels,
    AiChannels,
    AppChannels {}

export type IdeaListItem = Proposition & { from: Provenance[] }

export interface IdeaDetail {
  idea: Proposition
  /** The idea's area by name (knowledge graph design 2026-12-02); null when unsorted. */
  areaName?: string | null
  from: Provenance[]
  chains: Array<{
    id: number
    premises: Proposition[]
    conclusion: Proposition
    note: string | null
  }>
}

/** Light, dark, or whatever the Mac is set to. */
export type ThemeChoice = 'system' | 'light' | 'dark'

/** Settings › Appearance (start screen design 2026-12-04, goal 7). */
export interface Appearance {
  /** Margin notes on the start screen. */
  notes: boolean
  /** Whether they wander and lean. */
  motion: boolean
  /** The topics questions come from; null is every topic. */
  topics: HomeTopic[] | null
  /** Light, dark or the Mac's own setting (controls and polish design 2026-12-05). */
  theme: ThemeChoice
  /** "Your look": gradient, fonts and sand amount (new look design 2026-12-10). */
  look: LookChoice
  /** Solid surfaces: glass off, pop-ups and panels opaque (run 7, 2026-12-13). */
  solid: boolean
  /** Button sounds on or off (v0.3.0 design §5); on unless he turned them off. */
  sounds: boolean
  /** How loud they are, 0 to 100 (30 unless he changed it). */
  soundVolume: number
}

/** What `appearance:set` takes: only what changed, down to one field of the look. */
export type AppearanceChange = Partial<Omit<Appearance, 'look'>> & { look?: Partial<LookChoice> }

export type Channel = keyof IpcContract
export type Req<C extends Channel> = IpcContract[C]['req']
export type Res<C extends Channel> = IpcContract[C]['res']

/** Every channel, once. A Record keyed by Channel makes TypeScript refuse to build when a
 * channel added to IpcContract is missing here, so the preload never blocks a real channel. */
const ALLOWED: Record<Channel, true> = {
  'sessions:list': true,
  'sessions:archive': true,
  'sessions:delete': true,
  'sessions:colours': true,
  'claude:jobs': true,
  'claude:stop': true,
  'claude:leftovers': true,
  'sessions:create': true,
  'lesson-options:defaults': true,
  'projects:suggest-code': true,
  'projects:set-suggest-code': true,
  'personas:list': true,
  'personas:set-default': true,
  'profile:get': true,
  'firstrun:get': true,
  'firstrun:tour-done': true,
  'firstrun:set-tab': true,
  'setup:sign-in-check': true,
  'setup:sign-in-start': true,
  'setup:sign-in-cancel': true,
  'setup:sign-in-code': true,
  'setup:status': true,
  'setup:begin': true,
  'setup:rerun': true,
  'setup:skip': true,
  'setup:add-file': true,
  'setup:open': true,
  'personas:open-folder': true,
  'visual-skills:list': true,
  'visual-skills:open-folder': true,
  'settings:lesson-size': true,
  'code:run': true,
  'code:kits': true,
  'code:kit': true,
  'code:install': true,
  'code:remove': true,
  'code:prepare': true,
  'project:files': true,
  'project:save-file': true,
  'project:add-test': true,
  'project:run': true,
  'project:stop': true,
  'project:save-folder': true,
  'settings:set-lesson-size': true,
  'settings:language': true,
  'settings:set-language': true,
  'practice:answer': true,
  'practice:hint': true,
  'practice:skip': true,
  'practice:next': true,
  'practice:end': true,
  'sessions:set-options': true,
  'files:pick-pdfs': true,
  'files:pick-sources': true,
  'files:pick-photos': true,
  'lesson-sources:add': true,
  'lesson-sources:remove': true,
  'library:open-file': true,
  'search:all': true,
  'usage:get': true,
  'slips:list': true,
  'slips:delete': true,
  'slips:flagged': true,
  'slips:flag': true,
  'slips:unflag': true,
  'usage:report': true,
  'usage:save': true,
  'countdown:fading': true,
  'sheet:get': true,
  'sheet:make': true,
  'sheet:pdf': true,
  'sessions:get': true,
  'claude:status': true,
  'turn:start': true,
  'turn:answer': true,
  'turn:retry': true,
  'turn:message': true,
  'turn:jump': true,
  'turn:plan': true,
  'lesson:style-tip': true,
  'lesson:directions': true,
  'lesson:extend': true,
  'turn:stop': true,
  'demo:retry': true,
  'demo:activity': true,
  'side:ask': true,
  'uploads:save': true,
  'library:get': true,
  'library:add-folder': true,
  'library:remove-folder': true,
  'library:read-now': true,
  'library:stop-reading': true,
  'graph:list': true,
  'graph:chains': true,
  'graph:idea': true,
  'graph:update': true,
  'graph:delete': true,
  'graph:runs': true,
  'graph:retry': true,
  'graph:auto': true,
  'graph:map': true,
  'graph:view-get': true,
  'graph:view-set': true,
  'graph:pins-get': true,
  'graph:pins-set': true,
  'graph:next-dismiss': true,
  'graph:area-rename': true,
  'graph:tidy-preview': true,
  'graph:tidy-apply': true,
  'graph:tidy-available': true,
  'graph:add-file': true,
  'graph:earlier': true,
  'graph:add-earlier': true,
  'papers:list': true,
  'papers:get': true,
  'papers:create': true,
  'papers:retry': true,
  'papers:print': true,
  'pipeline:add': true,
  'pipeline:pick': true,
  'pipeline:list': true,
  'pipeline:set': true,
  'pipeline:approve': true,
  'pipeline:retry': true,
  'pipeline:remove': true,
  'pipeline:import-history': true,
  'pipeline:vision': true,
  'pipeline:set-vision': true,
  'papers:remove-past': true,
  'papers:tracker-folder': true,
  'papers:open-tracker': true,
  'papers:start': true,
  'papers:attempt': true,
  'papers:save-answers': true,
  'papers:submit': true,
  'papers:mark': true,
  'papers:mark-question': true,
  'papers:approve-reading': true,
  'papers:report-reading': true,
  'papers:edit-mark': true,
  'papers:confirm': true,
  'papers:practise-lost': true,
  'subjects:list': true,
  'subjects:rename-topic': true,
  'subjects:add-topic': true,
  'subjects:remove-topic': true,
  'subjects:add': true,
  'subjects:remove': true,
  'subjects:redraft': true,
  'subjects:proficiency': true,
  'boundaries:get': true,
  'boundaries:set': true,
  'marks:subject': true,
  'marks:add-school': true,
  'marks:delete-result': true,
  'marks:topics': true,
  'marks:recurring': true,
  'papers:from-past': true,
  'papers:show-as': true,
  'inbox:list': true,
  'inbox:status': true,
  'inbox:subject': true,
  'inbox:to-paper': true,
  'inbox:use': true,
  'telegram:status': true,
  'telegram:set-token': true,
  'telegram:link': true,
  'telegram:unlink': true,
  'deadlines:list': true,
  'deadlines:add': true,
  'deadlines:update': true,
  'deadlines:remove': true,
  'deadlines:hide': true,
  'deadlines:unhide': true,
  'deadlines:set-subject': true,
  'review:status': true,
  'review:start': true,
  'cards:list': true,
  'cards:grade': true,
  'today:get': true,
  'home:notes': true,
  'home:throw': true,
  'study:state': true,
  'study:beat': true,
  'study:set-sitting': true,
  'dictation:prefs': true,
  'dictation:set-prefs': true,
  'dictation:start': true,
  'dictation:sound': true,
  'dictation:stop': true,
  'sound:sample': true,
  'appearance:get': true,
  'appearance:set': true,
  'graph:seen': true,
  'today:set': true,
  'toddle:connect': true,
  'toddle:disconnect': true,
  'toddle:refresh': true,
  'brief:get': true,
  'brief:set': true,
  'brief:send-now': true,
  'app:identity': true,
  'app:data-info': true,
  'app:privacy-info': true,
  'app:show-data': true,
  'app:start-fresh': true,
  'update:state': true,
  'update:install': true,
  'update:dismiss': true,
  'update:checks': true,
  'update:set-checks': true,
  'tags:get': true,
  'tags:set': true,
  'tags:confirm': true,
  'tracks:add': true,
  'ai:get': true,
  'ai:chatgpt-models': true,
  'ai:choose': true,
  'ai:set': true,
  'ai:save-key': true,
  'ai:remove-key': true,
  'ai:check': true,
  'ai:add': true,
  'ai:remove': true,
  'ai:open-key-page': true,
  'chatgpt:status': true,
  'chatgpt:connect': true,
  'chatgpt:cancel': true,
  'chatgpt:open': true
}

export const CHANNELS: readonly Channel[] = Object.keys(ALLOWED) as Channel[]

/** An attempt with its paper and questions (schemes hidden until a marking is confirmed). */
export interface AttemptDetail {
  attempt: PaperAttempt
  paper: Paper
  questions: PaperQuestion[]
  /** The subject's topics, for choosing each part's topic in the review. */
  topics?: Array<{ id: string; name: string }>
  /** Questions taken from his files, by paper question id: text or a picture of the page. */
  past?: Record<string, PastQuestionView>
}

export interface PapersOverview {
  papers: Array<
    Paper & {
      marks: number
      latest: { awarded: number; marks: number } | null
      /** Marks were read and wait for his OK. */
      waiting?: boolean
    }
  >
  /** toCheck: questions that may have been cut off when read (see their pages). */
  pastPapers: Array<
    PastPaper & {
      name: string
      questions: number
      marks: number
      done: number
      toCheck?: number
    }
  >
  trackerFolder: string | null
  /** Why the tracker could not be written last time, if it could not. */
  trackerError?: string | null
  /** Subjects he has past papers for (suggestions for a new paper). */
  subjects: string[]
}

/** A paper for the window: questions without their markscheme until a marking is confirmed. */
export interface PaperDetail {
  paper: Paper
  marks: number
  questions: PaperQuestion[]
  attempts: PaperAttempt[]
  /** Whether the markscheme can be shown (after a confirmed marking). */
  schemeOpen: boolean
  /** Whether its markscheme can be printed: once marked, or once he chose to sit it on paper. */
  schemePrintable?: boolean
  /** Questions taken from his files, by paper question id: text or a picture of the page. */
  past: Record<string, PastQuestionView>
}

export interface NewPaperRequest {
  title?: string
  description: string
  subject: string
  paper: string
  topics: string[]
  minutes: number
  calculator: boolean
  mix: 'new' | 'mixed' | 'past'
  /** Full mock, weak spots or one topic (absent: full). */
  scope?: PaperScope
  model?: ModelId
  effort?: EffortId
}

/** ⌘K search results, grouped (study tools design §2). */
export interface SearchResults {
  lessons: Array<{ id: string; title: string; snippet: string | null }>
  ideas: Array<{ id: number; text: string }>
  files: Array<{ id: number; name: string; path: string }>
}

/** Live updates pushed from main to the window while a turn runs. */
export interface TurnUpdate {
  sessionId: string
  kind:
    | 'text-delta'
    | 'message'
    | 'check'
    | 'phase'
    | 'plan'
    | 'state'
    | 'queued'
    | 'side'
    | 'side-delta'
    | 'graph'
    | 'problem'
    | 'paper'
    | 'demo'
    | 'page'
    | 'library'
    | 'inbox'
    | 'today'
    | 'claude'
    /** The AI provider choice, a key or an address changed. */
    | 'ai'
    /** A start-screen or tab switch changed (firstrun:set-tab): ask firstrun:get again. */
    | 'first-run'
    /** ChatGPT's sign-in moved a step (data: ChatGptState). */
    | 'chatgpt'
    /** The setup conversation finished (sent once its turn is saved): show the summary card. */
    | 'setup-done'
    /** A file pipeline job moved (data: FileJob). */
    | 'file-job'
    /** A lesson's project changed: its flag, card, scope or offer (data: ProjectView). */
    | 'project'
    /** A project's files or tests changed (the tutor gave files): read them again. */
    | 'project-files'
  data: unknown
}

/** One Claude run, as the sidebar lists it. */
export interface ClaudeJob {
  id: string
  job: Job
}

export const TURN_UPDATE_EVENT = 'turn:update'

/** Sent to the window whenever the sign-in changes step. */
export const SIGN_IN_EVENT = 'setup:sign-in'

/** What the preload script exposes on `window.lc`. */
/** Words heard while he dictates, sent to the window that is listening. */
export const DICTATION_EVENT = 'dictation:words'

/** Sent to every window while a language kit installs, and when it is done. */
export const KIT_EVENT = 'code:kit-status'

/** Sent to every window when the in-app update changes step. */
export const UPDATE_EVENT = 'update:changed'

export interface LcApi {
  invoke<C extends Channel>(channel: C, payload: Req<C>): Promise<Res<C>>
  on(event: typeof TURN_UPDATE_EVENT, cb: (u: TurnUpdate) => void): () => void
  on(event: typeof SIGN_IN_EVENT, cb: (s: SignInState) => void): () => void
  on(event: typeof DICTATION_EVENT, cb: (e: DictationEvent) => void): () => void
  on(event: typeof KIT_EVENT, cb: (s: KitStatus) => void): () => void
  on(event: typeof UPDATE_EVENT, cb: (s: UpdateState) => void): () => void
  /** Where a file he dropped on the window lives on his Mac ('' when it has no path). */
  pathFor(file: File): string
}

/** Longest lesson goal accepted, in characters. */
export const MAX_GOAL_LENGTH = 2000

/** Longest passage that can be quoted in a side question, in characters. */
export const MAX_QUOTE_LENGTH = 1200

/** Longest free message accepted, in characters. */
export const MAX_MESSAGE_LENGTH = 4000
