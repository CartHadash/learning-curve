import { lazy, Suspense, useCallback, useEffect, useRef, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import type { ProjectFile, ProjectTest } from '../../../core/project/project'
import type { CodeRun } from '../../../core/code/languages'
import { TestList } from './CodeAnswer'
import './code.css'

const CodeEditor = lazy(() => import('./CodeEditor'))

/** How long after his last keystroke a file is saved. */
const SAVE_AFTER_MS = 600

const errorText = (e: unknown): string =>
  String(e instanceof Error ? e.message : e).replace(
    /^Error invoking remote method '[^']+': (Error: )?/,
    ''
  )

/**
 * A code project's panel (12-16 design, "The project panel"): a quiet glass strip on the right,
 * closed until he opens it from the top bar. Its files ("given" ones labelled, a dot on each
 * changed since the last run), one open in the editor, Run, Run tests, his own tests and the last
 * output. A run that builds shows "Building…" with Stop.
 */
export function ProjectPanel({
  sessionId,
  language,
  onClose
}: {
  sessionId: string
  /** The project's language. */
  language: string
  onClose: () => void
}): JSX.Element {
  const { t } = useTranslation()
  const [files, setFiles] = useState<ProjectFile[]>([])
  const [tests, setTests] = useState<ProjectTest[]>([])
  const [openPath, setOpenPath] = useState<string | null>(null)
  const [running, setRunning] = useState(false)
  const [last, setLast] = useState<CodeRun | null>(null)
  /** Each file's contents at the last run: a file that differs now carries a dot. */
  const [ranWith, setRanWith] = useState<Map<string, string> | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  /** Save as folder: a folder that holds something waits for his yes; then where it went. */
  const [notEmpty, setNotEmpty] = useState<string | null>(null)
  const [savedTo, setSavedTo] = useState<string | null>(null)
  /** What Run types into the program. */
  const [input, setInput] = useState('')
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pending = useRef<{ path: string; content: string } | null>(null)
  /** His edits, per file, as they stand in the editor (saved a moment later). */
  const [drafts, setDrafts] = useState<Record<string, string>>({})

  const load = useCallback(() => {
    void Promise.resolve(window.lc.invoke('project:files', { sessionId }))
      .then((p) => {
        if (!p) return
        setFiles(p.files)
        setTests(p.tests)
        // Saved edits are already in the files just read, which may have changed since (a
        // practice problem's starter, say): only what he typed and isn't saved yet stays on top.
        const unsaved = pending.current
        setDrafts(unsaved ? { [unsaved.path]: unsaved.content } : {})
        setOpenPath((cur) => cur ?? p.files[0]?.path ?? null)
      })
      .catch((e) => setError(errorText(e)))
  }, [sessionId])

  useEffect(() => {
    load()
    // The tutor gave files: read them again.
    return window.lc.on('turn:update', (u) => {
      if (u.sessionId === sessionId && u.kind === 'project-files') load()
    })
  }, [load, sessionId])

  const open = files.find((f) => f.path === openPath) ?? null
  const draft = openPath ? (drafts[openPath] ?? open?.content ?? '') : ''

  /** Saves his edit now (before a run, or when another file is opened). */
  const flush = useCallback(async (): Promise<void> => {
    if (saveTimer.current) clearTimeout(saveTimer.current)
    saveTimer.current = null
    const p = pending.current
    pending.current = null
    if (!p) return
    try {
      const saved = await window.lc.invoke('project:save-file', { sessionId, ...p })
      setFiles((fs) => fs.map((f) => (f.path === saved.path ? saved : f)))
    } catch (e) {
      // Kept for the next save (a keystroke, a run, another file), unless he has typed since.
      pending.current ??= p
      setError(errorText(e))
    }
  }, [sessionId])

  useEffect(() => () => void flush(), [flush])

  const edit = (content: string): void => {
    if (!openPath) return
    setDrafts((d) => ({ ...d, [openPath]: content }))
    pending.current = { path: openPath, content }
    if (saveTimer.current) clearTimeout(saveTimer.current)
    saveTimer.current = setTimeout(() => void flush(), SAVE_AFTER_MS)
  }

  async function run(withTests: boolean): Promise<void> {
    if (running) return
    setRunning(true)
    setError(null)
    await flush()
    const now = files.map((f) => ({ ...f, content: drafts[f.path] ?? f.content }))
    try {
      const r = await window.lc.invoke('project:run', {
        sessionId,
        language,
        tests: withTests,
        ...(!withTests && input ? { input } : {}),
        ...(openPath ? { open: { path: openPath, content: draft } } : {})
      })
      setLast({
        output: r.output,
        ok: r.ok,
        timedOut: r.timedOut,
        ...(r.tests ? { tests: r.tests } : {}),
        ...(r.missing ? { missing: true } : {})
      })
      setRanWith(new Map(now.map((f) => [f.path, f.content])))
    } catch (e) {
      setError(errorText(e))
    } finally {
      setRunning(false)
    }
  }

  async function saveFolder(again = false): Promise<void> {
    setError(null)
    setSavedTo(null)
    setNotEmpty(null)
    await flush()
    try {
      const r = await window.lc.invoke('project:save-folder', { sessionId, again })
      if (r.status === 'not-empty') setNotEmpty(r.folder ?? '')
      else if (r.status === 'saved') setSavedTo(r.folder ?? '')
    } catch (e) {
      setError(errorText(e))
    }
  }

  const changed = (f: ProjectFile): boolean => {
    if (!ranWith) return false
    return ranWith.get(f.path) !== (drafts[f.path] ?? f.content)
  }

  return (
    <aside className="project-panel" aria-label={t('lesson.project.title')}>
      <header className="project-panel-head">
        <h2 className="pop-title">{t('lesson.project.title')}</h2>
        <button
          type="button"
          className="project-panel-close"
          aria-label={t('lesson.project.close')}
          title={t('lesson.project.close')}
          onClick={onClose}
        >
          ×
        </button>
      </header>

      {files.length === 0 ? (
        <p className="muted project-empty">{t('lesson.project.empty')}</p>
      ) : (
        <ul className="project-files">
          {files.map((f) => (
            <li key={f.path}>
              <button
                type="button"
                className="project-file"
                aria-current={f.path === openPath || undefined}
                onClick={() => {
                  void flush()
                  setOpenPath(f.path)
                }}
              >
                <span className="project-file-name">{f.path}</span>
                {f.given && <span className="project-file-given">{t('lesson.project.given')}</span>}
                {changed(f) && (
                  <span
                    className="project-file-changed"
                    role="img"
                    aria-label={t('lesson.project.changed')}
                    title={t('lesson.project.changed')}
                  />
                )}
              </button>
            </li>
          ))}
        </ul>
      )}

      {open && (
        <Suspense fallback={<div className="code-editor code-editor-loading" aria-busy="true" />}>
          <CodeEditor
            value={draft}
            onChange={edit}
            language={language}
            onRun={() => void run(false)}
            disabled={false}
          />
        </Suspense>
      )}

      <div className="project-actions">
        {running ? (
          <>
            <span className="muted" role="status">
              {t('lesson.project.building')}
            </span>
            <button
              type="button"
              className="btn"
              onClick={() => void window.lc.invoke('project:stop', { sessionId })}
            >
              {t('lesson.project.stop')}
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              className="btn code-run"
              disabled={files.length === 0}
              onClick={() => void run(false)}
            >
              {t('lesson.code.run')}
            </button>
            <button
              type="button"
              className="btn code-run"
              disabled={files.length === 0}
              onClick={() => void run(true)}
            >
              {t('lesson.code.run_tests')}
            </button>
          </>
        )}
      </div>

      <details className="project-input">
        <summary>{t('lesson.project.run_input')}</summary>
        <textarea
          aria-label={t('lesson.project.run_input')}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          rows={3}
        />
        <p className="muted small">{t('lesson.project.run_input_note')}</p>
      </details>

      {error && <div className="error-text">{error}</div>}
      {last && (
        <div className="code-output" data-ok={String(last.ok)}>
          <span className="field-label">
            {last.timedOut
              ? t('lesson.code.stopped')
              : last.tests
                ? t('lesson.code.tests')
                : last.ok
                  ? t('lesson.code.output')
                  : t('lesson.code.error')}
          </span>
          {(last.output.trim() || !last.tests) && (
            <pre>{last.output.replace(/\n+$/, '') || t('lesson.code.nothing_printed')}</pre>
          )}
          {last.tests && <TestList tests={last.tests} />}
        </div>
      )}

      <div className="project-save">
        <button
          type="button"
          className="btn"
          disabled={files.length === 0}
          onClick={() => void saveFolder()}
        >
          {t('lesson.project.save_folder')}
        </button>
        {notEmpty !== null && (
          <div
            role="alertdialog"
            aria-label={t('lesson.project.save_folder')}
            className="project-ask"
          >
            <p>{t('lesson.project.not_empty', { folder: notEmpty })}</p>
            <div className="project-actions">
              <button type="button" className="btn" onClick={() => setNotEmpty(null)}>
                {t('lesson.project.cancel')}
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => void saveFolder(true)}
              >
                {t('lesson.project.save_anyway')}
              </button>
            </div>
          </div>
        )}
        {savedTo && (
          <p className="muted" role="status">
            {t('lesson.project.saved_to', { folder: savedTo })}
          </p>
        )}
      </div>

      <section className="project-tests">
        <h3 className="field-label">{t('lesson.project.your_tests')}</h3>
        <ul>
          {tests
            .filter((x) => x.source === 'student')
            .map((x) => (
              <li key={x.id}>{x.name}</li>
            ))}
        </ul>
        {adding ? (
          <AddTest
            onCancel={() => setAdding(false)}
            onAdd={async (test) => {
              try {
                const saved = await window.lc.invoke('project:add-test', { sessionId, test })
                setTests((ts) => [...ts, saved])
                setAdding(false)
              } catch (e) {
                setError(errorText(e))
              }
            }}
          />
        ) : (
          <button type="button" className="btn" onClick={() => setAdding(true)}>
            {t('lesson.project.add_test')}
          </button>
        )}
      </section>
    </aside>
  )
}

/** His own test: a name, what is typed in, and what it should print. */
function AddTest({
  onAdd,
  onCancel
}: {
  onAdd: (t: { name: string; input: string; expected: string }) => Promise<void>
  onCancel: () => void
}): JSX.Element {
  const { t } = useTranslation()
  const [name, setName] = useState('')
  const [input, setInput] = useState('')
  const [expected, setExpected] = useState('')
  return (
    <form
      className="project-add-test"
      onSubmit={(e) => {
        e.preventDefault()
        if (name.trim()) void onAdd({ name: name.trim(), input, expected })
      }}
    >
      <label>
        <span className="field-label">{t('lesson.project.test_name')}</span>
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
      </label>
      <label>
        <span className="field-label">{t('lesson.project.test_input')}</span>
        <textarea value={input} onChange={(e) => setInput(e.target.value)} rows={2} />
      </label>
      <label>
        <span className="field-label">{t('lesson.project.test_expected')}</span>
        <textarea value={expected} onChange={(e) => setExpected(e.target.value)} rows={2} />
      </label>
      <div className="project-actions">
        <button type="submit" className="btn btn-primary" disabled={!name.trim()}>
          {t('lesson.project.add')}
        </button>
        <button type="button" className="btn" onClick={onCancel}>
          {t('lesson.project.cancel')}
        </button>
      </div>
    </form>
  )
}
