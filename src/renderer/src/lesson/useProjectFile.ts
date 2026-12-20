import { useCallback, useEffect, type Dispatch, type SetStateAction } from 'react'
import type { CodeRun } from '../../../core/code/languages'

/**
 * A code project's check or practice problem on one of its files (v0.3.0): the editor opens on
 * the file as it stands in the project, and Run builds and runs the whole project with the
 * editor's text in place of that file.
 */
export function useProjectFile(opts: {
  projectId?: string
  file?: string
  starter?: string
  language: string
  setText: Dispatch<SetStateAction<string>>
}): ((code: string, withTests: boolean) => Promise<CodeRun>) | null {
  const { projectId, file, starter, language, setText } = opts
  useEffect(() => {
    if (!file || !projectId) return
    let live = true
    void Promise.resolve(window.lc.invoke('project:files', { sessionId: projectId }))
      .then((p) => {
        const saved = p?.files.find((f) => f.path === file)
        // Only into an editor he hasn't typed in yet.
        if (live && saved) setText((now) => (now === (starter ?? '') ? saved.content : now))
      })
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [file, projectId, starter, setText])
  const run = useCallback(
    async (code: string, withTests: boolean): Promise<CodeRun> => {
      const r = await window.lc.invoke('project:run', {
        sessionId: projectId!,
        language,
        tests: withTests,
        open: { path: file!, content: code }
      })
      return {
        output: r.output,
        ok: r.ok,
        timedOut: r.timedOut,
        ...(r.tests ? { tests: r.tests } : {}),
        ...(r.missing ? { missing: true } : {})
      }
    },
    [projectId, language, file]
  )
  return file && projectId ? run : null
}
