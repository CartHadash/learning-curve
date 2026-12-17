import { useEffect, useState, type DragEvent, type JSX, type KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'
import type { AiView } from '../../../core/ai/providers'
import type { Answer, Check, Message, Session } from '../../../core/types'
import type { ProfileView } from '../../../shared/ipc'
import { onClaudeLogin } from '../ai/AiContext'
import { AppMark } from '../components/AppMark'
import { usePersonas } from '../components/usePersonas'
import { CheckCard } from '../lesson/CheckCard'
import { MarkdownMath } from '../lesson/MarkdownMath'
import { TeacherText } from '../lesson/TeacherText'
import { TurnStatus } from '../lesson/TurnStatus'
import { useSession } from '../lesson/useSession'
import { useStickToBottom } from '../lesson/useStickToBottom'
import { clean } from '../subjects/errors'
import { SetupSummary } from './SetupSummary'
import { lessonStyle } from '../../../core/personas/persona'

/** A file read into his library during setup, not yet mentioned to Claude. */
interface Added {
  fileId: number
  name: string
}

/** Holds a drag that carries files (not text or a link dragged from the page). */
const carriesFiles = (e: DragEvent): boolean => [...(e.dataTransfer?.types ?? [])].includes('Files')

/**
 * Screen 2 of first-run setup (design 2026-12-04, §3): a conversation with Claude on a page of
 * its own. Claude's words stream in as plain prose, a question offers its answers to tap, and his
 * own words sit on the right in the reading face. Below is the start screen's box, where Enter
 * sends. A syllabus dropped anywhere on the page (or chosen with the paperclip) goes into his
 * library, and the next message tells Claude so it can ask which subject it is for. When Claude
 * finishes, the summary card (screen 3) appears under the last message.
 */
export function SetupConversation({
  session,
  finished = false,
  onDone,
  onSignIn
}: {
  session: Session
  /** It had already finished (back from the welcome page): the summary card shows at once. */
  finished?: boolean
  /** Into the app: after Start learning, or Skip for now. */
  onDone: () => void
  /**
   * Back to the welcome page, to sign in again or check the plan; says if the card showed, and
   * whether to open on the AI chooser (the chosen AI refused its key).
   */
  onSignIn: (finished: boolean, chooseAi?: boolean) => void
}): JSX.Element {
  const { t } = useTranslation()
  const { view, error, answer, send, retry, stop, queued } = useSession(session.id)
  const { list: personas } = usePersonas()
  const [summary, setSummary] = useState<ProfileView | null>(null)
  const [text, setText] = useState('')
  const [added, setAdded] = useState<Added[]>([])
  const [reading, setReading] = useState<string | null>(null)
  const [fileError, setFileError] = useState<string | null>(null)
  const [skipError, setSkipError] = useState<string | null>(null)
  const [dragging, setDragging] = useState(false)
  // Which AI teaches him (setup runs outside the app's AiContext); null counts as Claude on his
  // login, as until the first answer.
  const [ai, setAi] = useState<AiView | null>(null)

  useEffect(() => {
    let live = true
    const load = (): void =>
      void Promise.resolve(window.lc.invoke('ai:get', undefined)).then(
        (v) => live && setAi(v ?? null),
        () => live && setAi(null)
      )
    load()
    const off = window.lc.on('turn:update', (u) => {
      if (u.kind === 'ai') load()
    })
    return () => {
      live = false
      off()
    }
  }, [])

  // Each time Claude finishes (the first time, and after every correction) the card is drawn
  // from the profile as it now stands.
  useEffect(() => {
    let live = true
    const load = (): void =>
      void window.lc.invoke('profile:get', undefined).then(
        (p) => live && p && setSummary(p),
        () => undefined
      )
    if (finished) load()
    const off = window.lc.on('turn:update', (u) => {
      if (u.sessionId === session.id && u.kind === 'setup-done') load()
    })
    return () => {
      live = false
      off()
    }
  }, [session.id, finished])

  const messages = view?.messages ?? []
  const checks = view?.checks ?? []
  const turn = view?.turn
  const running = turn?.status === 'running'
  const last = messages.at(-1)
  const anchorRef = useStickToBottom(
    `${messages.length}:${last?.markdown.length}:${checks.length}:${turn?.status}:${summary ? 1 : 0}`,
    '.setup-page'
  )

  /** The line that tells Claude about files added since his last message. */
  const withFiles = (body: string): string => {
    const lead = added.map((f) => t('setup.conversation.added_file', { name: f.name })).join('\n')
    return [lead, body.trim()].filter(Boolean).join('\n\n')
  }

  const canSend = (text.trim().length > 0 || added.length > 0) && reading === null
  const submit = (): void => {
    if (!canSend) return
    send(withFiles(text))
    setText('')
    setAdded([])
  }
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>): void => {
    // Enter sends; Shift+Enter is a new line. Not while an IME is composing a character.
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault()
      submit()
    }
  }
  const tap = (c: Check, a: Answer): Promise<boolean> => {
    const sent = answer(c.id, { text: withFiles(a.text ?? '') })
    setAdded([])
    return sent
  }

  const addPaths = async (paths: string[]): Promise<void> => {
    setFileError(null)
    for (const path of paths) {
      setReading(path.split('/').pop() ?? path)
      try {
        const got = await window.lc.invoke('setup:add-file', { path })
        setAdded((all) => [...all.filter((f) => f.fileId !== got.fileId), got])
      } catch (e) {
        setFileError(clean(e))
      }
    }
    setReading(null)
  }
  const pick = (): void =>
    void window.lc.invoke('files:pick-sources', undefined).then(
      (paths) => {
        if (paths?.length) void addPaths(paths)
      },
      (e: unknown) => setFileError(clean(e))
    )
  const drop = (e: DragEvent): void => {
    e.preventDefault()
    setDragging(false)
    const paths = [...(e.dataTransfer?.files ?? [])]
      .map((f) => window.lc.pathFor(f))
      .filter(Boolean)
    if (paths.length) void addPaths(paths)
  }

  const skip = (): void =>
    void window.lc.invoke('setup:skip', undefined).then(onDone, (e: unknown) => {
      setSkipError(clean(e))
    })

  // Once Claude's reply has begun to appear, the reply itself shows progress.
  const lastChecks = last ? checks.filter((c) => c.messageSeq === last.seq) : []
  const replyStreaming =
    running && last?.role === 'teacher' && last.markdown.trim() !== '' && !lastChecks.length
  // Signed out, out of usage or on the Free plan: the welcome page is where that is put right
  // (a resumed setup never passed its check, so this can happen on any turn).
  const claudePlan = onClaudeLogin(ai)
  const accountProblem =
    turn?.status === 'error' && (turn.errorCode === 'signed-out' || turn.errorCode === 'quota')
  const planProblem = accountProblem && claudePlan
  // With another AI, its own words say what happened; Retry, or choose the AI again.
  const otherAiProblem = accountProblem && !claudePlan
  // The chosen AI refused its key: the welcome page's AI chooser is where that is put right.
  const keyRefused = turn?.status === 'error' && turn.errorCode === 'key-refused'

  const said = (key: string, words: string): JSX.Element => (
    <p key={key} className="setup-said">
      {words}
    </p>
  )

  const renderMessage = (m: Message): JSX.Element[] => {
    if (m.role === 'learner') return [said(m.id, m.markdown)]
    if (m.role !== 'teacher') return []
    const out: JSX.Element[] = []
    if (m.markdown.trim())
      out.push(
        <div key={m.id} className="setup-claude">
          <TeacherText markdown={m.markdown} live={replyStreaming && m.seq === last?.seq} />
        </div>
      )
    for (const c of checks.filter((x) => x.messageSeq === m.seq)) {
      if (!c.answer)
        out.push(
          <CheckCard
            key={c.id}
            check={c}
            tapToAnswer
            disabled={running}
            onSubmit={(a) => tap(c, a)}
          />
        )
      else {
        // Answered: the question joins Claude's words, his answer joins his.
        out.push(
          <div key={c.id} className="setup-claude setup-asked">
            <MarkdownMath markdown={c.prompt} />
          </div>
        )
        if (c.answer.text) out.push(said(`${c.id}-a`, c.answer.text))
      }
    }
    return out
  }

  const personaName = ((): string | null => {
    const id = summary?.persona ?? lessonStyle(personas?.defaultId).voice
    return personas?.entries.find((e) => e.id === id)?.name ?? null
  })()

  return (
    <div
      className="setup-conversation"
      data-session-id={session.id}
      onDragOver={(e) => {
        if (!carriesFiles(e)) return
        e.preventDefault()
        setDragging(true)
      }}
      onDragLeave={(e) => {
        const to = e.relatedTarget as Node | null
        if (!to || !e.currentTarget.contains(to)) setDragging(false)
      }}
      onDrop={drop}
    >
      <button className="setup-link setup-skip" onClick={skip}>
        {t('setup.conversation.skip')}
      </button>
      <header className="setup-top">
        <AppMark size={30} />
      </header>

      <div className="setup-thread">
        {messages.flatMap(renderMessage)}
        {summary && (
          <div className="setup-finish" data-stale={running || undefined}>
            <SetupSummary profile={summary} personaName={personaName} onStart={onDone} />
          </div>
        )}
        {error && <p className="error-text">{error}</p>}
        {skipError && (
          <p className="error-text" role="alert">
            {skipError}
          </p>
        )}
        {keyRefused ? (
          <div className="setup-stopped" role="alert">
            <p className="setup-lead">{t('setup.conversation.key_refused')}</p>
            <button
              className="btn btn-ink setup-action"
              onClick={() => onSignIn(summary !== null, true)}
            >
              {t('setup.conversation.change_ai')}
            </button>
          </div>
        ) : planProblem ? (
          <div className="setup-stopped" role="alert">
            <p className="setup-lead">{t('setup.plan_needed')}</p>
            <button className="btn btn-ink setup-action" onClick={() => onSignIn(summary !== null)}>
              {t('setup.conversation.check_sign_in')}
            </button>
          </div>
        ) : (
          turn &&
          !replyStreaming && (
            <div className="setup-retry">
              <TurnStatus turn={turn} onRetry={retry} firstTurn={messages.length === 0} />
              {otherAiProblem && (
                <button className="btn" onClick={() => onSignIn(summary !== null, true)}>
                  {t('setup.conversation.change_ai')}
                </button>
              )}
            </div>
          )
        )}
        <div ref={anchorRef} />
      </div>

      <div className="setup-composer">
        {added.length > 0 && (
          <ul className="source-strip setup-files" aria-label={t('setup.conversation.files')}>
            {added.map((f) => (
              <li key={f.fileId} className="source-chip">
                <span className="source-name">{f.name}</span>
              </li>
            ))}
          </ul>
        )}
        {reading && (
          <p className="setup-note" role="status">
            {t('setup.conversation.reading', { name: reading })}
          </p>
        )}
        {queued.length > 0 && (
          <p className="setup-note" role="status">
            {t('setup.conversation.queued', { count: queued.length })}
          </p>
        )}
        <div className="start-box setup-box" data-glow={dragging || undefined}>
          <textarea
            className="goal-input"
            aria-label={t('setup.conversation.label')}
            placeholder={
              dragging ? t('setup.conversation.drop_here') : t('setup.conversation.placeholder')
            }
            rows={1}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={onKeyDown}
          />
          <div className="start-box-actions">
            <button
              className="icon-button"
              aria-label={t('setup.conversation.add_file')}
              title={t('setup.conversation.add_file_title')}
              disabled={reading !== null}
              onClick={pick}
            >
              <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
                <path
                  d="M12.5 7.5 8 12a2.1 2.1 0 0 1-3-3l5.2-5.2a3.2 3.2 0 0 1 4.5 4.5L9.5 13.5a4.4 4.4 0 0 1-6.2-6.2L8 2.6"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                />
              </svg>
            </button>
            {running && (
              <button className="btn btn-quiet" onClick={stop}>
                {t('setup.conversation.stop')}
              </button>
            )}
            <button className="btn btn-primary" disabled={!canSend} onClick={submit}>
              {t('setup.conversation.send')}
            </button>
          </div>
        </div>
        {fileError && (
          <p className="error-text" role="alert">
            {fileError}
          </p>
        )}
      </div>
    </div>
  )
}
