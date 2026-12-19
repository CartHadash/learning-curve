/** One plain word for where a file is: missing beats everything, since nothing can be read. */
export function importStatus(j: {
  missing: boolean
  stage: string
  error: string | null
}): 'missing' | 'failed' | 'waiting' | 'ready' | 'working' {
  if (j.missing) return 'missing'
  if (j.stage === 'failed' || (j.error && j.error !== 'no-subject' && j.error !== 'no-paper'))
    return 'failed'
  if (j.stage === 'done') return 'ready'
  if (j.stage === 'waiting' || j.error === 'no-subject' || j.error === 'no-paper') return 'waiting'
  return 'working'
}
