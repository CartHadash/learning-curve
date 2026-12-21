import type { JSX, ReactNode } from 'react'

/**
 * The app's own icons ("line and dot", start screen build 2026-12-12). One rule, taken from the
 * mark: an icon is a line drawing of a thing plus exactly one solid dot, and the dot is the
 * learner (where you stand, what you hold, what is being looked at). Icons for places and people
 * carry the dot; plain actions (attach, send) are line only.
 *
 * Drawn on a 16 grid with a 1.5 line, round ends and joins. The dot is a circle of radius 1.5 with
 * the class `ic-dot`, kept at least 0.7 away from any line so the two never smudge together at
 * 16 px. The dot takes the dot colour where the icon is "on" (see `.glyph` in base.css) and
 * swells a little under the pointer.
 */
const dot = (cx: number, cy: number, r = 1.5): JSX.Element => (
  <circle className="ic-dot" cx={cx} cy={cy} r={r} stroke="none" />
)

export const GLYPHS = {
  /* ---- Places (the rail) ---- */
  /** Learn: a learning curve, and you at its tip. */
  learn: (
    <>
      <path d="M2.4 12.8h1.9c3.6 0 2.7-7 5.9-7.7" />
      {dot(12.5, 4.1, 1.6)}
    </>
  ),
  /** Deadlines: a calendar leaf with one day marked. */
  deadlines: (
    <>
      <rect x="2.5" y="3.6" width="11" height="9.9" rx="2.2" />
      <path d="M5.6 2.1v2.2M10.4 2.1v2.2" />
      {dot(10.2, 9.9)}
    </>
  ),
  /** Graph: three ideas, one of them yours now. */
  graph: (
    <>
      <circle cx="3.9" cy="11.6" r="1.6" />
      <circle cx="12.1" cy="11.6" r="1.6" />
      <path d="M4.8 9.9 6.9 5.9M11.2 9.9 9.1 5.9M6.1 11.6h3.8" />
      {dot(8, 3.9, 1.7)}
    </>
  ),
  /** Papers: a sheet with a turned corner and the mark it earned. */
  papers: (
    <>
      <path d="M4 2.5h4.9l3.1 3.1v7.9H4z" />
      <path d="M8.9 2.5v3.1H12M6.2 8.4h2.6" />
      {dot(9.6, 11.1, 1.3)}
    </>
  ),
  /** Your week: three days as bars, and today above its own. */
  week: (
    <>
      <path d="M3.6 12.8V9M8 12.8V5.4M12.4 12.8v-2" />
      {dot(12.4, 7.3)}
    </>
  ),
  /** Subjects: a stack of books, one pulled out. */
  subjects: (
    <>
      <path d="M2.5 13.5h11M4 13.5V4.2h2.6v9.3M6.6 13.5V6h2.6v7.5" />
      {dot(11.8, 10.6)}
    </>
  ),
  /** Settings: two sliders, one being moved. */
  settings: (
    <>
      <path d="M2.5 5h3M9.3 5h4.2M2.5 11h5.9M12.3 11h1.2" />
      <circle cx="7.2" cy="5" r="1.7" />
      {dot(10.3, 11)}
    </>
  ),
  /** The sidebar: a window with its side strip. */
  panel: (
    <>
      <rect x="2" y="3" width="12" height="10" rx="2.2" />
      <path d="M6.6 3v10" />
      {dot(4.3, 5.9, 1)}
    </>
  ),

  /** Context: what the tutor holds for this lesson, and the line you are on. */
  context: (
    <>
      <path d="M2.8 4.2h10.4M2.8 8h10.4M2.8 11.8h4.9" />
      {dot(11, 11.8, 1.4)}
    </>
  ),

  /** Project: two sheets of a project's files, and you at work in the front one. */
  project: (
    <>
      <path d="M3.4 10.9V4.1c0-.9.7-1.6 1.6-1.6h5.2" />
      <rect x="5.9" y="5" width="7.6" height="8.6" rx="1.6" />
      {dot(9.7, 9.3, 1.3)}
    </>
  ),

  /* ---- Settings sections ---- */
  /** AI model: the tutor's speech bubble, and you in the talk. */
  ai: (
    <>
      <path d="M2.6 3.6h10.8v7.2H8.2l-3 2.4v-2.4H2.6z" />
      {dot(8, 7.2, 1.4)}
    </>
  ),
  /** Appearance: a disc, half in light and half in dark. */
  appearance: (
    <>
      <circle cx="8" cy="8" r="5.6" />
      <path d="M8 2.4v11.2" />
      {dot(10.7, 8, 1.4)}
    </>
  ),
  /** Sound: a speaker, and the sound it makes as the dot. */
  sound: (
    <>
      <path d="M2.6 6.4h2.2L8 3.7v8.6L4.8 9.6H2.6z" />
      {dot(11.7, 8, 1.4)}
    </>
  ),
  /** Personas: shoulders, and the dot as the head. */
  personas: (
    <>
      <path d="M3 13.3c.6-2.9 2.5-4.3 5-4.3s4.4 1.4 5 4.3" />
      {dot(8, 4.9, 1.9)}
    </>
  ),
  /** Inbox: a tray, and one thing dropped in. */
  inbox: (
    <>
      <path d="M2.5 9.4 4.3 4.6M13.5 9.4l-1.8-4.8M2.5 9.4v3.2h11V9.4h-3.1l-.8 1.5H6.4l-.8-1.5z" />
      {dot(8, 6.2, 1.4)}
    </>
  ),
  /** Connections: something outside, linked to you. */
  connections: (
    <>
      <circle cx="4.5" cy="11.5" r="2" />
      <path d="M6.2 9.8 9.9 6.1" />
      {dot(11.6, 4.4, 1.8)}
    </>
  ),
  /** Daily brief: the sun coming up over a line. */
  brief: (
    <>
      <path d="M2 12.8h12M8 3v1.5M3.5 5.4l1.1 1.1M12.5 5.4l-1.1 1.1" />
      {dot(8, 9.3, 1.9)}
    </>
  ),
  /** Library folders: a folder with one thing in it. */
  folders: (
    <>
      <path d="M2 4.7c0-.6.4-1 1-1h3l1.4 1.6H13c.6 0 1 .4 1 1v5.9c0 .6-.4 1-1 1H3c-.6 0-1-.4-1-1z" />
      {dot(10.4, 9.6, 1.3)}
    </>
  ),
  /** Your data: a store, and what is yours inside. */
  data: (
    <>
      <ellipse cx="8" cy="4.1" rx="5" ry="1.9" />
      <path d="M3 4.1v7.7c0 1 2.2 1.9 5 1.9s5-.9 5-1.9V4.1" />
      {dot(8, 9.6, 1.4)}
    </>
  ),
  /** Guide: a question, with the dot as its point. */
  guide: (
    <>
      <path d="M5.4 5.6a2.7 2.7 0 1 1 3.9 2.4c-.8.4-1.3 1-1.3 1.9v.3" />
      {dot(8, 13, 1.5)}
    </>
  ),

  /* ---- Actions (line only) ---- */
  attach: (
    <path d="M11.2 6.8 7.3 10.7a1.9 1.9 0 0 1-2.7-2.7l4.6-4.6a2.85 2.85 0 0 1 4 4l-4.7 4.7a3.9 3.9 0 0 1-5.5-5.5L7.2 2.4" />
  ),
  send: <path d="M8 13V3.2M3.9 7.2 8 3.1l4.1 4.1" />,
  close: <path d="m4 4 8 8M12 4l-8 8" />,
  /** Open over the whole window: two corners pulled outwards. */
  expand: <path d="M9.4 2.6h4v4M13.4 2.6 9.3 6.7M6.6 13.4h-4v-4M2.6 13.4l4.1-4.1" />,
  /** Copy: a sheet, and its copy lifted off behind it. */
  copy: (
    <>
      <rect x="5.6" y="5.6" width="7.9" height="7.9" rx="1.8" />
      <path d="M10.4 3.6v-.2a.9.9 0 0 0-.9-.9H3.4a.9.9 0 0 0-.9.9v6.1a.9.9 0 0 0 .9.9h.2" />
    </>
  ),
  /** A reply marked as wrong: a small pennant on its pole. */
  flag: <path d="M4.2 13.8V2.6M4.2 3h7.6l-1.9 2.7 1.9 2.7H4.2" />,
  /** Done: a tick. */
  check: <path d="m3.2 8.4 3 3 6.6-6.8" />,
  /** More: three points in a row. */
  more: <path strokeWidth="2.3" d="M3.4 8h.01M8 8h.01M12.6 8h.01" />,
  /** A step that comes with something to try: a frame with a curve in it. */
  visual: (
    <>
      <rect x="2.2" y="3.2" width="11.6" height="9.6" rx="2.2" />
      <path d="M4.9 10.2c2.4 0 2.2-4.1 6.2-4.1" />
    </>
  ),

  /* ---- People (the tutor's ways; the dot is the learner) ---- */
  /** Guided: a signpost, and you at its foot. */
  'persona-guided': (
    <>
      <path d="M8.6 14V2.4M8.6 3.6h3.6l1.4 1.5-1.4 1.5H8.6" />
      {dot(4.2, 12.3)}
    </>
  ),
  /** Socratic: a question, and its dot is yours to answer. */
  'persona-socratic': (
    <>
      <path d="M5.3 5.6a2.75 2.75 0 1 1 4.1 2.4c-.9.5-1.4 1.1-1.4 2.2" />
      {dot(8, 13.1)}
    </>
  ),
  /** Quick: speed lines behind you. */
  'persona-quick': (
    <>
      <path d="M2.4 5.2h5.4M2.4 8h3.2M2.4 10.8h5.4" />
      {dot(11.4, 8, 1.9)}
    </>
  ),
  /** Step by step: stairs, and you on the top one. */
  'persona-step-by-step': (
    <>
      <path d="M2.4 13.4h3.7v-3.3h3.7V6.8h3.8" />
      {dot(11.7, 3.9)}
    </>
  ),
  /** Examples first: two cases above, the rule drawn under them. */
  'persona-examples-first': (
    <>
      <rect x="2.6" y="2.7" width="4.2" height="4.2" rx="1" />
      <path d="m11.3 2.7 2.3 4.2H9zM2.6 12.4h6.6" />
      {dot(12.2, 12.4)}
    </>
  ),
  /** Big picture: a wide frame around you. */
  'persona-big-picture': (
    <>
      <path d="M2.5 5.4V3.3h2.6M10.9 3.3h2.6v2.1M13.5 10.6v2.1h-2.6M5.1 12.7H2.5v-2.1" />
      {dot(8, 8, 1.7)}
    </>
  ),
  /** Exam coach: a stopwatch, its hand starting from you. */
  'persona-exam-coach': (
    <>
      <circle cx="8" cy="9.1" r="4.7" />
      <path d="M6.5 2.2h3M8 2.2v2.2M9.3 7.8l1.2-1.2" />
      {dot(8, 9.1, 1.3)}
    </>
  ),
  /** Hands-on: two hands holding the thing. */
  'persona-hands-on': (
    <>
      <path d="M5.6 3.3C3.6 4.5 2.5 6.1 2.5 8s1.1 3.5 3.1 4.7M10.4 3.3c2 1.2 3.1 2.8 3.1 4.7s-1.1 3.5-3.1 4.7" />
      {dot(8, 8, 1.8)}
    </>
  ),
  /** Feynman technique: the idea turns round and comes back to you. */
  'persona-teach-it-back': (
    <>
      <path d="M12.6 4.4H6.7a3.3 3.3 0 0 0 0 6.6h1.9M6.9 8.8 9.1 11l-2.2 2.2" />
      {dot(12.3, 11)}
    </>
  ),
  /** Spot the mistake: a lens, and the thing under it. */
  'persona-spot-the-mistake': (
    <>
      <circle cx="6.9" cy="6.9" r="4.4" />
      <path d="m10.1 10.1 3.4 3.4" />
      {dot(6.9, 6.9, 1.4)}
    </>
  ),
  /* ---- Project roles (project roles design 2026-12-21; Mentor uses Guided's signpost) ---- */
  /** Supervisor: an eye that looks in now and then, at what you made. */
  'role-supervisor': (
    <>
      <path d="M2 8c1.6-2.8 3.6-4.2 6-4.2s4.4 1.4 6 4.2c-1.6 2.8-3.6 4.2-6 4.2S3.6 10.8 2 8Z" />
      {dot(8, 8, 1.5)}
    </>
  ),
  /** Client: the order slip, and your work on it. */
  'role-client': (
    <>
      <path d="M4 2.5h8v11l-2-1.2-2 1.2-2-1.2-2 1.2z" />
      <path d="M6.2 5.6h3.6" />
      {dot(8, 9, 1.3)}
    </>
  ),
  /** Rubber duck: the duck that listens, and its eye on you. */
  'role-rubber-duck': (
    <>
      <circle cx="9.8" cy="5.2" r="2.4" />
      <path d="M12.2 5.6h1.6M7.6 6.6c-.9.6-1.5 1.5-1.5 2.4H2.6c0 2.6 2 4.5 5 4.5h2.8c1.9 0 3.2-1.4 3.2-3.2 0-.9-.4-1.6-1-2.1" />
      {dot(9.8, 5.2, 0.9)}
    </>
  ),

  /* ---- Lesson shapes and practice's marking and pace without a voice's icon (2026-12-21) ---- */
  /** Balanced: a level beam, and you above its middle. */
  'style-balanced': (
    <>
      <path d="M2.6 6.4h10.8M8 6.4v6.4M5.6 12.8h4.8" />
      {dot(8, 3.4, 1.3)}
    </>
  ),
  /** Detailed: a page full of lines, and you at the end of the last. */
  'style-detailed': (
    <>
      <path d="M2.6 3.6h10.8M2.6 6.5h10.8M2.6 9.4h10.8M2.6 12.3h5.4" />
      {dot(11, 12.3, 1.3)}
    </>
  ),
  /** Coach: a ladder of hints, and you on its lowest rung. */
  'style-coach': (
    <>
      <path d="M5 2.5v11M11 2.5v11M5 5.4h6M5 8.4h6" />
      {dot(8, 11.4, 1.3)}
    </>
  ),
  /** Examiner: the mark, and your answer under it. */
  'style-examiner': (
    <>
      <path d="m2.8 7.8 3 3 7.4-7.4" />
      {dot(12, 12, 1.3)}
    </>
  ),
  /** Calm: a still sea, and the sun over it. */
  'style-calm': (
    <>
      <path d="M2.5 10.6c1.8-1.5 3.7-1.5 5.5 0s3.7 1.5 5.5 0" />
      {dot(8, 5, 1.5)}
    </>
  ),
  /** Drill: short questions one after another, and you on the next. */
  'style-drill': (
    <>
      <path d="M2.5 4.6h3M2.5 8h3M2.5 11.4h3M8 4.6h3M8 8h3" />
      {dot(9.5, 11.4, 1.3)}
    </>
  ),

  /** One of his own personas: a voice, with you in it. */
  'persona-own': (
    <>
      <path d="M4.9 2.7h6.2a2.2 2.2 0 0 1 2.2 2.2v3.6a2.2 2.2 0 0 1-2.2 2.2H7.7l-3 2.6v-2.7a2.2 2.2 0 0 1-2-2.1V4.9a2.2 2.2 0 0 1 2.2-2.2Z" />
      {dot(8, 6.7, 1.4)}
    </>
  )
} satisfies Record<string, ReactNode>

export type GlyphName = keyof typeof GLYPHS

/** The icon for a persona id: a built-in's own, or the "voice" for one of his files. */
export function personaGlyph(id: string): GlyphName {
  const name = `persona-${id}`
  return name in GLYPHS ? (name as GlyphName) : 'persona-own'
}

/** The icon for a project role: Mentor shares Guided's signpost, his own file gets the voice. */
export function roleGlyph(id: string): GlyphName {
  if (id === 'mentor') return 'persona-guided'
  const name = `role-${id}`
  return name in GLYPHS ? (name as GlyphName) : 'persona-own'
}

/**
 * The icon for a lesson shape, a marking or a pace: a voice's own where one fits (Quick, Step by
 * step), else its own; Exam pace shares Exam coach's stopwatch.
 */
export function styleGlyph(id: string): GlyphName {
  if (id === 'exam-pace') return 'persona-exam-coach'
  for (const name of [`persona-${id}`, `style-${id}`]) if (name in GLYPHS) return name as GlyphName
  return 'persona-own'
}

/** Every icon's name, for the review sheet and tests. */
export const GLYPH_NAMES = Object.keys(GLYPHS) as GlyphName[]
