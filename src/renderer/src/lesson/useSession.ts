import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { GraphRun } from '../../../core/graph/types'
import type { LessonOptions } from '../../../core/lesson/lesson-options'
import type {
  Answer,
  Check,
  Demo,
  Message,
  PageRef,
  SideThread,
  TurnState
} from '../../../core/types'
import type { ProjectView, SessionView } from '../../../shared/ipc'
import { completeView } from './sessionView'
import type { ProblemView } from '../../../core/practice/types'

const isTurnState = (d: unknown): d is TurnState =>
  typeof d === 'object' && d !== null && 'status' in d && 'sessionId' in d

/**
 * Keeps one lesson's view in sync with the main process: loads it, patches streaming teacher text
 * as it arrives, and re-reads everything on any other change (checks, plan, phase, state).
 */
export function useSession(sessionId: string): {
  view: SessionView | null
  error: string | null
  /** Resolves false when the answer was refused, so the card can be used again. */
  answer: (checkId: string, answer: Answer) => Promise<boolean>
  retry: () => void
  send: (text: string, photoPaths?: string[]) => void
  /** He picked an open step on the lesson map. */
  jump: (nodeId: string) => void
  /** He pressed go on the sitting screen: the plan is made now. */
  plan: () => void
  /** His answer to a suggested voice; the lesson then starts with his start message. */
  answerTip: (choice: 'switch' | 'stay', start: string) => void
  stop: () => void
  /** Messages waiting for the current answer to finish. */
  queued: string[]
  askSide: (a: { threadId?: string; anchorSeq: number; quote: string; question: string }) => void
  /** Picks PDFs and attaches them to the lesson. */
  attachFiles: () => void
  /** Attaches files already chosen (from the composer's menu); a refusal shows as the lesson error. */
  attachPaths: (paths: string[]) => void
  detachFile: (fileId: number) => void
  /** Practice actions on the open problem, and ending the session. */
  practice: {
    /** Resolves false when sending failed, so the card can be used again. */
    answer: (problemId: string, a: Answer) => Promise<boolean>
    hint: () => void
    skip: () => void
    next: () => void
    end: () => void
  }
  /** Switches the lesson's model or effort; it applies from the next turn. */
  setOptions: (o: LessonOptions) => void
} {
  const { t } = useTranslation()
  const [view, setView] = useState<SessionView | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [queued, setQueued] = useState<string[]>([])
  const reloadTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const reload = useCallback(() => {
    void window.lc.invoke('sessions:get', { id: sessionId }).then((v) => {
      if (v && v.session.id === sessionId) setView(completeView(v))
    })
  }, [sessionId])

  useEffect(() => {
    reload()
    const scheduleReload = (): void => {
      // Coalesce bursts of updates (a turn can post a probe, a plan and a check at once).
      if (reloadTimer.current) clearTimeout(reloadTimer.current)
      reloadTimer.current = setTimeout(reload, 30)
    }
    const off = window.lc.on('turn:update', (u) => {
      if (u.sessionId !== sessionId) return
      // Streaming text, new messages, checks and turn status are applied in place, so the
      // lesson never flashes or reloads while Claude is writing.
      if (u.kind === 'problem') {
        const p = u.data as ProblemView
        setView((v) => {
          if (!v) return v
          const has = v.problems.some((x) => x.id === p.id)
          return {
            ...v,
            problems: has ? v.problems.map((x) => (x.id === p.id ? p : x)) : [...v.problems, p]
          }
        })
      } else if (u.kind === 'project') {
        // The card, flag or offer changed: shown in place, like a check.
        const project = u.data as ProjectView
        setView((v) => (v ? { ...v, project } : v))
      } else if (u.kind === 'graph') {
        const run = u.data as GraphRun
        setView((v) => (v ? { ...v, graphRun: run } : v))
      } else if (u.kind === 'demo') {
        const demo = u.data as Demo
        setView((v) => {
          if (!v) return v
          const exists = v.demos.some((d) => d.id === demo.id)
          return {
            ...v,
            demos: exists ? v.demos.map((d) => (d.id === demo.id ? demo : d)) : [...v.demos, demo]
          }
        })
      } else if (u.kind === 'page') {
        const ref = u.data as PageRef
        setView((v) =>
          v && !v.pageRefs.some((r) => r.id === ref.id)
            ? { ...v, pageRefs: [...v.pageRefs, ref] }
            : v
        )
      } else if (u.kind === 'side') {
        const thread = u.data as SideThread | null
        if (!thread) return
        setView((v) => {
          if (!v) return v
          const exists = v.sideThreads.some((t) => t.id === thread.id)
          return {
            ...v,
            sideThreads: exists
              ? v.sideThreads.map((t) => (t.id === thread.id ? thread : t))
              : [...v.sideThreads, thread]
          }
        })
      } else if (u.kind === 'side-delta') {
        const { threadId, exchangeId, answer } = u.data as {
          threadId: string
          exchangeId: string
          answer: string
        }
        setView(
          (v) =>
            v && {
              ...v,
              sideThreads: v.sideThreads.map((t) =>
                t.id !== threadId
                  ? t
                  : {
                      ...t,
                      exchanges: t.exchanges.map((e) =>
                        e.id === exchangeId ? { ...e, answer } : e
                      )
                    }
              )
            }
        )
      } else if (u.kind === 'queued') {
        setQueued(Array.isArray(u.data) ? (u.data as string[]) : [])
      } else if (u.kind === 'text-delta') {
        const { messageId, markdown } = u.data as { messageId: string; markdown: string }
        setView(
          (v) =>
            v && {
              ...v,
              messages: v.messages.map((m) => (m.id === messageId ? { ...m, markdown } : m))
            }
        )
      } else if (u.kind === 'message') {
        const msg = u.data as Message
        setView((v) =>
          v && !v.messages.some((m) => m.id === msg.id)
            ? { ...v, messages: [...v.messages, msg] }
            : v
        )
      } else if (u.kind === 'check') {
        const check = u.data as Check
        setView((v) => {
          if (!v) return v
          const exists = v.checks.some((c) => c.id === check.id)
          return {
            ...v,
            checks: exists
              ? v.checks.map((c) => (c.id === check.id ? check : c))
              : [...v.checks, check]
          }
        })
      } else if (u.kind === 'state' && isTurnState(u.data) && u.data.status === 'running') {
        const turn = u.data
        setView((v) => v && { ...v, turn })
      } else {
        // Phase and plan changes, a rollback, or the end of a turn: re-read everything once.
        scheduleReload()
      }
    })
    return () => {
      off()
      if (reloadTimer.current) clearTimeout(reloadTimer.current)
    }
  }, [sessionId, reload])

  /**
   * Runs an action, shows its error if any, then reloads; resolves whether it worked. `benign` are
   * refusals that only mean the action already happened (a second press of Retry, an answer to a
   * check another click already answered): they are not shown as failures.
   */
  const call = useCallback(
    (p: Promise<void>, benign: readonly string[] = []): Promise<boolean> => {
      setError(null)
      return p
        .then(
          () => true,
          (e: unknown) => {
            const message = String(e instanceof Error ? e.message : e).replace(
              /^Error invoking remote method '[^']+': (Error: )?/,
              ''
            )
            if (!benign.includes(message)) setError(message)
            return false
          }
        )
        .finally(reload)
    },
    [reload]
  )

  return {
    view,
    error,
    answer: (checkId, answer) =>
      call(window.lc.invoke('turn:answer', { sessionId, checkId, answer }), [
        t('main.engine.turn.check_gone')
      ]),
    retry: () =>
      call(window.lc.invoke('turn:retry', { sessionId }), [t('main.engine.turn.nothing_to_retry')]),
    send: (text, photoPaths) =>
      call(window.lc.invoke('turn:message', { sessionId, text, photoPaths })),
    jump: (nodeId) => call(window.lc.invoke('turn:jump', { sessionId, nodeId })),
    plan: () => call(window.lc.invoke('turn:plan', { sessionId })),
    answerTip: (choice, start) =>
      call(
        window.lc
          .invoke('lesson:style-tip', { sessionId, choice })
          .then(() => window.lc.invoke('turn:message', { sessionId, text: start }))
      ),
    stop: () => call(window.lc.invoke('turn:stop', { sessionId })),
    queued,
    askSide: (a) => call(window.lc.invoke('side:ask', { sessionId, ...a })),
    practice: {
      answer: (problemId, answer) =>
        call(window.lc.invoke('practice:answer', { sessionId, problemId, answer })),
      hint: () => call(window.lc.invoke('practice:hint', { sessionId })),
      skip: () => call(window.lc.invoke('practice:skip', { sessionId })),
      next: () => call(window.lc.invoke('practice:next', { sessionId })),
      end: () => call(window.lc.invoke('practice:end', { sessionId }))
    },
    setOptions: (o) =>
      call(
        window.lc
          .invoke('sessions:set-options', { sessionId, ...o })
          .then((session) => setView((v) => (v ? { ...v, session } : v)))
      ),
    attachFiles: () =>
      call(
        window.lc.invoke('files:pick-sources', undefined).then(async (paths) => {
          if (paths.length) await window.lc.invoke('lesson-sources:add', { sessionId, paths })
        })
      ),
    attachPaths: (paths) =>
      void call(window.lc.invoke('lesson-sources:add', { sessionId, paths }).then(() => undefined)),
    detachFile: (fileId) =>
      call(window.lc.invoke('lesson-sources:remove', { sessionId, fileId }).then(() => undefined))
  }
}
