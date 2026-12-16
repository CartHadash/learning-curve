import { useEffect, useRef, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'

/**
 * Adding files: one button that picks papers, question banks and their markschemes, notes,
 * slides and photos (several at once) and hands them to the file pipeline, which guesses the rest.
 */
export function AddPastPaper({
  onAdded,
  initialPaperPath
}: {
  onAdded: () => void
  /** A PDF chosen already (from the inbox): added at once. */
  initialPaperPath?: string
}): JSX.Element {
  const { t } = useTranslation()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const add = (paths: string[]): void => {
    if (!paths.length) return
    setBusy(true)
    setError(null)
    void window.lc.invoke('pipeline:add', { paths }).then(
      () => {
        setBusy(false)
        onAdded()
      },
      (e: unknown) => {
        setBusy(false)
        setError(
          String(e instanceof Error ? e.message : e).replace(
            /^Error invoking remote method '[^']+': (Error: )?/,
            ''
          )
        )
      }
    )
  }
  const initial = useRef(initialPaperPath)
  useEffect(() => {
    if (initial.current) add([initial.current])
    initial.current = undefined
    // Only once, for the file he came here with.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <>
      <button
        className="btn"
        disabled={busy}
        onClick={() => void window.lc.invoke('pipeline:pick', undefined).then(add)}
      >
        {t('papers.screen.add_past')}
      </button>
      {error && <p className="error-text">{error}</p>}
    </>
  )
}
