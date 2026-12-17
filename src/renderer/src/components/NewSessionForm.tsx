import { useContext, useEffect, useRef, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { MAX_GOAL_LENGTH } from '../../../shared/ipc'
import { DEFAULT_LESSON_OPTIONS, type LessonOptions } from '../../../core/lesson/lesson-options'
import type { Session } from '../../../core/types'
import { LessonOptionsPicker } from './LessonOptionsPicker'
import { DictationDot } from '../dictation/DictationDot'
import { Glyph } from './icons'
import { HomeCorner, type HomeReview } from '../home/HomeCorner'
import { displayTitle } from '../../../core/lesson/lesson-name'
import { AttachPopover } from './AttachPopover'
import { localDate } from '../../../core/common/dates'
import type { DeadlineRow } from '../../../shared/ipc'
import { GraphPicker } from '../practice/GraphPicker'
import { clearDraft, readDraft, saveDraft } from './new-chat-draft'
import { usePersonas } from './usePersonas'
import { motion } from 'motion/react'
import { MarginNotes, type PickedNote } from '../home/MarginNotes'
import { fly } from '../home/flight'
import { useHomeNotes } from '../home/useHomeNotes'
import { useWindowCentre } from '../home/useWindowCentre'
import { SetupLine } from '../setup/RunSetupAgain'
import { FirstRunContext } from '../first-run/FirstRunContext'

/** How long Undo stays offered after a note replaced his text. */
const UNDO_MS = 8000
/** The gap between words as a picked prompt types itself in. */
const WORD_MS = 16

const reducedMotion = (): boolean =>
  window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false

/** What a picked note replaced, so Undo can put it back. */
interface Replaced {
  goal: string
  mode: 'teach' | 'practice'
  targets: number[]
  targetTexts: Record<number, string>
}

/** The start of every lesson: what he wants to understand, in his own words. */
export function NewSessionForm({
  onCreate,
  resume = null,
  onResume,
  nextDue = null,
  onDeadlines,
  review,
  initialMode,
  focusSignal,
  autoFocus,
  paused = false,
  pulse
}: {
  onCreate: (
    goal: string,
    sources: string[],
    options: LessonOptions,
    practice?: { targets: number[] }
  ) => Promise<void>
  /** His most recent unfinished lesson, offered under the box. */
  resume?: Session | null
  onResume?: (id: string) => void
  /** The most urgent upcoming deadline, offered under the box. */
  nextDue?: DeadlineRow | null
  onDeadlines?: () => void
  /** Fading ideas to review (final-version part 4), and their flashcards. */
  review?: HomeReview
  /** Teach or practice to start in (the sidebar's Practice asks for practice). */
  initialMode?: 'teach' | 'practice'
  /** Each change puts the cursor in the goal box (the sidebar's New lesson). */
  focusSignal?: number
  /** Puts the cursor in the goal box when home opens (New lesson from another screen). */
  autoFocus?: boolean
  /** Slows the margin notes, as a menu does (the first-time tour is showing this screen). */
  paused?: boolean
  /** Each new value gives the option pills one small pulse (the tour's first stop). */
  pulse?: number
}): JSX.Element {
  const { t } = useTranslation()
  // Settings › General › What's shown can hide the Continue line and the week mark.
  const shown = useContext(FirstRunContext)
  // What he left unsent last time he was here (while the app has been open).
  const [draft] = useState(readDraft)
  const [options, setOptions] = useState<LessonOptions>(draft?.options ?? DEFAULT_LESSON_OPTIONS)
  // Shown at his default until he picks another; the main process fills the default in too.
  const { list: personas } = usePersonas()
  const [mode, setMode] = useState<'teach' | 'practice'>(initialMode ?? draft?.mode ?? 'teach')
  // Each time the sidebar asks again (Practice clicked), switch to the mode it asks for.
  const [asked, setAsked] = useState({ mode: initialMode, signal: focusSignal })
  if (asked.mode !== initialMode || asked.signal !== focusSignal) {
    setAsked({ mode: initialMode, signal: focusSignal })
    if (initialMode) setMode(initialMode)
  }
  const startMode = useRef(initialMode)
  const goalRef = useRef<HTMLTextAreaElement>(null)
  const lastFocus = useRef(focusSignal)
  const focusOnArrival = useRef(autoFocus)
  useEffect(() => {
    if (focusOnArrival.current) goalRef.current?.focus()
  }, [])
  useEffect(() => {
    if (focusSignal !== undefined && focusSignal !== lastFocus.current) goalRef.current?.focus()
    lastFocus.current = focusSignal
  }, [focusSignal])
  // Start from whatever he chose last time, unless his unsent draft already says.
  useEffect(() => {
    if (draft) return
    let live = true
    void window.lc
      .invoke('lesson-options:defaults', undefined)
      .then((o) => {
        if (!live || !o) return
        setOptions(o)
        if (o.mode === 'practice' && !startMode.current) setMode('practice')
      })
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [draft])
  const [targets, setTargets] = useState<number[]>(draft?.targets ?? [])
  const [targetTexts, setTargetTexts] = useState<Record<number, string>>(draft?.targetTexts ?? {})
  const [picking, setPicking] = useState(false)
  const practice = mode === 'practice'
  const [goal, setGoal] = useState(draft?.goal ?? '')
  const [files, setFiles] = useState<string[]>(draft?.files ?? [])
  useEffect(() => {
    saveDraft({ goal, files, targets, targetTexts, mode, options })
  }, [goal, files, targets, targetTexts, mode, options])
  const [attaching, setAttaching] = useState(false)
  const clipRef = useRef<HTMLButtonElement>(null)
  const home = useHomeNotes()
  // A picked margin note: what it replaced, the box's brief glow, and whether the box is in use.
  const column = useRef<HTMLDivElement>(null)
  const boxRef = useRef<HTMLDivElement>(null)
  useWindowCentre(boxRef, column)
  const [replaced, setReplaced] = useState<Replaced | null>(null)
  const [glow, setGlow] = useState(false)
  const [focused, setFocused] = useState(false)
  const [landed, setLanded] = useState(0)
  // The prompt a note typed in, until he edits it (then ⌘Z is ordinary typing undo again).
  const filled = useRef<string | null>(null)
  // Whether a note is on its way in (flying or typing), so his own keys can stop it.
  const filling = useRef(false)
  // Each pick (or Undo, or his own typing) ends the one before.
  const run = useRef(0)
  const undoTimer = useRef(0)
  useEffect(() => () => clearTimeout(undoTimer.current), [])
  // When a prompt has landed: the cursor at its end, ready for him to edit or press Start.
  useEffect(() => {
    if (!landed) return
    const area = goalRef.current
    if (!area) return
    area.focus()
    area.setSelectionRange(area.value.length, area.value.length)
  }, [landed])
  // The pulse last played, so each new one plays once and is then taken off.
  const [pulsed, setPulsed] = useState<number | undefined>(undefined)
  const pulsing = pulse !== undefined && pulse !== pulsed
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const trimmed = goal.trim()

  const ready = practice ? !!trimmed || targets.length > 0 : !!trimmed

  async function submit(): Promise<void> {
    if (!ready || busy) return
    setBusy(true)
    setError(null)
    try {
      if (practice) await onCreate(trimmed, [], options, { targets })
      else await onCreate(trimmed, files, options)
      // Starting a lesson usually swaps home away before this line, so the state below never
      // lands; the draft itself must be forgotten here.
      clearDraft()
      setGoal('')
      setFiles([])
      setTargets([])
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
          : String(e)
      )
    } finally {
      setBusy(false)
    }
  }

  /** A margin note was picked: its prompt flies into the box and types itself in. */
  async function takeNote(n: PickedNote): Promise<void> {
    if (busy) return
    const mine = ++run.current
    clearTimeout(undoTimer.current)
    // A note's prompt still in the box (landed or typing in) is not his: keep what the first
    // pick replaced, so Undo still brings back his own text.
    const noteInBox = filling.current || filled.current !== null
    const had = noteInBox ? !!replaced : !!goal.trim() || (practice && targets.length > 0)
    if (!noteInBox) setReplaced(had ? { goal, mode, targets, targetTexts } : null)
    filling.current = true
    const area = goalRef.current
    if (area) {
      const r = area.getBoundingClientRect()
      const cs = getComputedStyle(area)
      const to = new DOMRect(
        r.left + (parseFloat(cs.paddingLeft) || 0),
        r.top + (parseFloat(cs.paddingTop) || 0),
        r.width,
        r.height
      )
      await fly(n.from, to, n.title, n.font, parseFloat(cs.fontSize) || 15).catch(() => undefined)
    }
    if (mine !== run.current) return
    setMode(n.mode)
    setTargets([])
    setGlow(true)
    filled.current = n.prompt
    const done = (): void => {
      filling.current = false
      setLanded((k) => k + 1)
      window.setTimeout(() => setGlow(false), 900)
      if (had) undoTimer.current = window.setTimeout(() => setReplaced(null), UNDO_MS)
    }
    const words = n.prompt.split(' ')
    if (reducedMotion()) {
      setGoal(n.prompt)
      done()
      return
    }
    let i = 0
    const step = (): void => {
      if (mine !== run.current) return
      i += 1
      setGoal(words.slice(0, i).join(' '))
      if (i < words.length) window.setTimeout(step, WORD_MS)
      else done()
    }
    step()
  }

  /** His own typing or Undo ends a note on its way in: no glow, no Undo left behind. */
  function stopFilling(): void {
    run.current += 1
    filling.current = false
    filled.current = null
    clearTimeout(undoTimer.current)
    setReplaced(null)
    setGlow(false)
  }

  function undo(): void {
    if (!replaced) return
    stopFilling()
    setGoal(replaced.goal)
    setMode(replaced.mode)
    setTargets(replaced.targets)
    setTargetTexts(replaced.targetTexts)
    setLanded((k) => k + 1)
  }

  const names = files.map((f) => f.split('/').pop() ?? f)

  return (
    <div className="start-screen">
      <div className="start-column" ref={column}>
        <h1 className="start-title">{t('app.home.title')}</h1>
        <div className="start-composer">
          {practice && targets.length > 0 && (
            <div className="source-strip" aria-label={t('app.home.targets_label')}>
              {targets.map((id) => (
                <span key={id} className="source-chip">
                  <span className="source-name">
                    {targetTexts[id] ?? t('app.home.idea_fallback', { id })}
                  </span>
                  <button
                    className="source-remove"
                    aria-label={
                      targetTexts[id]
                        ? t('app.home.remove', { name: targetTexts[id] })
                        : t('app.home.remove_this_idea')
                    }
                    onClick={() => setTargets((all) => all.filter((x) => x !== id))}
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          )}
          {!practice && files.length > 0 && (
            <div className="source-strip">
              {files.map((f, i) => (
                <span key={f} className="source-chip">
                  <span className="source-name" title={f}>
                    {names[i]}
                  </span>
                  <button
                    className="source-remove"
                    aria-label={t('app.home.remove', { name: names[i] })}
                    onClick={() => setFiles((all) => all.filter((x) => x !== f))}
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          )}
          {/* The message box with its menus: what the tour's first stop frames. */}
          <div className="start-core" data-tour="composer">
            <div className="start-box" ref={boxRef} data-glow={glow || undefined}>
              <AttachPopover
                anchor={clipRef}
                open={attaching}
                prefer="below"
                onPickFiles={(picked) => setFiles((all) => [...new Set([...all, ...picked])])}
                onClose={() => setAttaching(false)}
              />
              <textarea
                ref={goalRef}
                className="goal-input"
                aria-label={practice ? t('app.home.goal_practice_label') : t('app.home.goal_label')}
                value={goal}
                rows={2}
                maxLength={MAX_GOAL_LENGTH}
                onChange={(e) => {
                  // His own typing: a note on its way in stops, Undo goes (it would throw his edit
                  // away), and ⌘Z is his again.
                  if (filling.current || filled.current !== null) stopFilling()
                  setGoal(e.target.value)
                }}
                onFocus={() => setFocused(true)}
                onBlur={() => setFocused(false)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void submit()
                  // ⌘Z right after a note replaced his text puts his text back.
                  const z = e.key.toLowerCase() === 'z' && (e.metaKey || e.ctrlKey) && !e.shiftKey
                  if (z && replaced && filled.current !== null) {
                    e.preventDefault()
                    undo()
                  }
                }}
              />
              <div className="start-box-actions">
                <DictationDot
                  text={goal}
                  onText={(said) => setGoal(said.slice(0, MAX_GOAL_LENGTH))}
                />
                {practice && (
                  <button className="btn btn-quiet" onClick={() => setPicking(true)}>
                    {t('app.home.choose_ideas')}
                  </button>
                )}
                <button
                  ref={clipRef}
                  hidden={practice}
                  className="icon-button"
                  aria-label={t('app.home.attach_label')}
                  title={t('app.home.attach_title')}
                  aria-haspopup="menu"
                  aria-expanded={attaching}
                  onClick={() => setAttaching((a) => !a)}
                >
                  <Glyph name="attach" size={18} />
                </button>
                <button
                  className="btn btn-primary"
                  title={t('app.home.hint')}
                  disabled={!ready || busy}
                  onClick={() => void submit()}
                >
                  {busy
                    ? files.length && !practice
                      ? t('app.home.reading_files')
                      : t('app.home.starting')
                    : practice
                      ? t('app.home.start_practice')
                      : t('app.home.start_lesson')}
                </button>
              </div>
            </div>
            <p className="visually-hidden" role="status">
              {replaced && !error ? t('home.replaced') : ''}
            </p>
            <div
              className="start-foot"
              data-pulse={pulsing || undefined}
              onAnimationEnd={(e) => {
                if (pulsing && e.animationName === 'tour-pill-pulse') setPulsed(pulse)
              }}
            >
              <div className="mode-switch" role="radiogroup" aria-label={t('app.home.mode_label')}>
                {(['teach', 'practice'] as const).map((m) => (
                  <label key={m} className="mode-option" data-on={mode === m || undefined}>
                    {/* The thumb slides between the two on a spring (Motion's shared layout). */}
                    {mode === m && (
                      <motion.span
                        layoutId="start-mode-thumb"
                        className="mode-thumb"
                        aria-hidden="true"
                        transition={{ type: 'spring', stiffness: 520, damping: 40 }}
                      />
                    )}
                    <input
                      type="radio"
                      name="start-mode"
                      aria-label={t(`app.home.modes.${m}`)}
                      checked={mode === m}
                      onChange={() => setMode(m)}
                    />
                    <span className="mode-name">{t(`app.home.modes.${m}`)}</span>
                  </label>
                ))}
              </div>
              <LessonOptionsPicker
                value={options}
                onChange={setOptions}
                disabled={busy}
                personas={personas}
                mode={practice ? 'practice' : 'lesson'}
              />
              {replaced && !error ? (
                <button className="btn btn-quiet start-undo" onClick={undo}>
                  {t('home.undo')}
                </button>
              ) : (
                error && <p className="error-text">{error}</p>
              )}
            </div>
          </div>
          {/* The one line under the box: back into the lesson he left (fix run B). */}
          {resume && shown.resume && (
            <div className="home-lines cascade">
              <button className="home-line home-continue" onClick={() => onResume?.(resume.id)}>
                <span className="home-key">{t('app.home_lines.continue')}</span>
                <span className="home-what">{displayTitle(resume)}</span>
              </button>
            </div>
          )}
          <SetupLine />
        </div>
      </div>
      {/* After the column, so Tab reaches the box before the notes; they still draw behind it. */}
      <MarginNotes
        column={column as React.RefObject<HTMLElement>}
        onPick={(n) => void takeNote(n)}
        paused={paused || (focused && !!trimmed)}
      />
      {shown.corner && (
        <HomeCorner
          week={home?.week}
          studying={home?.studying}
          nextDue={nextDue ?? null}
          today={localDate()}
          onDeadlines={() => onDeadlines?.()}
          review={review}
          inert={paused}
        />
      )}
      {picking && (
        <GraphPicker
          selected={targets}
          onChange={(ids, texts) => {
            setTargets(ids)
            setTargetTexts((prev) => ({ ...prev, ...texts }))
          }}
          onClose={() => setPicking(false)}
        />
      )}
    </div>
  )
}
