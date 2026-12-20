import { lazy, Suspense, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import {
  LANGUAGES,
  isRunnable,
  languageOf,
  type CodeRun,
  type CodeTest
} from '../../../core/code/languages'
import { KitProgress } from './KitProgress'
import { useKitStatus } from './useKitStatus'
import './code.css'

const CodeEditor = lazy(() => import('./CodeEditor'))

/** The last run: what it printed, and the code it ran (so an edit afterwards marks it as old). */
export interface LastRun {
  code: string
  result: CodeRun
}

/**
 * A code answer: the language, the editor, Run (⌘↵), and what the last run printed. The code runs
 * on his Mac when he presses Run; Claude never runs it.
 */
export function CodeAnswer({
  code,
  onCode,
  language,
  onLanguage,
  setup,
  tests,
  run,
  onRun,
  disabled,
  runWith,
  file
}: {
  code: string
  onCode: (c: string) => void
  language: string
  onLanguage: (l: string) => void
  /** SQL: the practice database the question set up. */
  setup?: string
  /** Python: hidden tests; adds a Run tests button (study tools design §9). */
  tests?: CodeTest[]
  run: LastRun | null
  onRun: (r: LastRun) => void
  disabled: boolean
  /**
   * Runs it another way: a code project runs the whole project with this file in it, and its
   * tests are the project's (v0.3.0). Run tests is then always offered.
   */
  runWith?: (code: string, withTests: boolean) => Promise<CodeRun>
  /** The project file this editor holds, named in place of the language menu. */
  file?: string
}): JSX.Element {
  const { t } = useTranslation()
  const [running, setRunning] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Git answers are terminal commands: never run, so no Run control (the tutor reads them).
  const runnable = isRunnable(language)
  const kit = runnable ? languageOf(language).kit : null
  const kitStatus = useKitStatus(kit)

  async function runIt(withTests = false): Promise<void> {
    if (!runnable || running || disabled || !code.trim()) return
    setRunning(true)
    setError(null)
    const ran = code
    try {
      const r = runWith
        ? await runWith(ran, withTests)
        : await window.lc.invoke('code:run', {
            language,
            code: ran,
            setup: language === 'sql' ? setup : undefined,
            ...(withTests && tests?.length ? { tests } : {})
          })
      onRun({
        code: ran,
        result: {
          output: r.output,
          ok: r.ok,
          timedOut: r.timedOut,
          ...(r.tests ? { tests: r.tests } : {}),
          ...(r.missing ? { missing: true } : {})
        }
      })
    } catch (e) {
      setError(
        String(e instanceof Error ? e.message : e).replace(
          /^Error invoking remote method '[^']+': (Error: )?/,
          ''
        )
      )
    } finally {
      setRunning(false)
    }
  }

  const old = run !== null && run.code !== code
  return (
    <div className="code-answer">
      <div className="code-bar">
        {file ? (
          <span className="code-file">{file}</span>
        ) : (
          <label className="code-language">
            <span className="visually-hidden">{t('lesson.code.language')}</span>
            <select
              aria-label={t('lesson.code.language')}
              value={language}
              disabled={disabled}
              onChange={(e) => onLanguage(e.target.value)}
            >
              {LANGUAGES.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.label}
                </option>
              ))}
            </select>
          </label>
        )}
        {runnable && (
          <>
            <span className="code-hint muted">{t('lesson.code.run_hint')}</span>
            <button
              type="button"
              className="btn code-run"
              disabled={disabled || running || !code.trim()}
              onClick={() => void runIt()}
            >
              {running ? t('lesson.code.running') : t('lesson.code.run')}
            </button>
          </>
        )}
        {((tests && tests.length > 0 && language === 'python') || (runWith && runnable)) && (
          <button
            type="button"
            className="btn code-run"
            disabled={disabled || running || !code.trim()}
            onClick={() => void runIt(true)}
          >
            {t('lesson.code.run_tests')}
          </button>
        )}
      </div>
      <Suspense fallback={<div className="code-editor code-editor-loading" aria-busy="true" />}>
        <CodeEditor
          value={code}
          onChange={onCode}
          language={language}
          onRun={() => void runIt()}
          disabled={disabled}
        />
      </Suspense>
      {kitStatus?.state === 'installing' && (
        <p className="code-kit muted" role="status">
          <KitProgress status={kitStatus} language={languageOf(language).label} />
        </p>
      )}
      {error && <div className="error-text">{error}</div>}
      {runnable && run && (
        <div className="code-output" data-ok={String(run.result.ok)} data-old={old || undefined}>
          <span className="field-label">
            {old
              ? t('lesson.code.output_old')
              : run.result.timedOut
                ? t('lesson.code.stopped')
                : run.result.tests
                  ? t('lesson.code.tests')
                  : run.result.ok
                    ? t('lesson.code.output')
                    : t('lesson.code.error')}
          </span>
          {(run.result.output.trim() || !run.result.tests) && (
            <pre>{run.result.output.replace(/\n+$/, '') || t('lesson.code.nothing_printed')}</pre>
          )}
          {run.result.tests && <TestList tests={run.result.tests} />}
          {run.result.missing && kit === 'xcode' && !old && (
            <button
              type="button"
              className="btn code-run code-kit-install"
              onClick={() => void window.lc.invoke('code:install', { kit: 'xcode' })}
            >
              {t('lesson.code.install_apple')}
            </button>
          )}
        </div>
      )}
    </div>
  )
}

/** Each hidden test's result: a tick, or a cross with why it failed. */
export function TestList({ tests }: { tests: NonNullable<CodeRun['tests']> }): JSX.Element {
  const { t } = useTranslation()
  const passed = tests.filter((x) => x.ok).length
  return (
    <div className="code-tests">
      <span className="field-label">
        {t('lesson.code.tests_passed', { passed, count: tests.length })}
      </span>
      <ul>
        {tests.map((x, i) => (
          <li key={i} data-ok={x.ok}>
            <span aria-hidden="true">{x.ok ? '✓' : '✗'}</span> {x.name}
            {!x.ok && x.message && <span className="code-test-why">: {x.message}</span>}
          </li>
        ))}
      </ul>
    </div>
  )
}
