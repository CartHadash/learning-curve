/**
 * How far each plan node has got: answered checks and how many were right. Predictions, open
 * questions and set-aside checks never count, so a wrong guess before an explanation costs nothing.
 */
import type { Check } from '../types'

export type NodeProgress = Record<string, { passed: number; answered: number }>

export function nodeProgress(checks: Check[]): NodeProgress {
  const out: NodeProgress = {}
  for (const c of checks) {
    if (!c.nodeId || !c.answer || c.answer.skipped) continue
    if (c.purpose === 'predict' || c.kind === 'question') continue
    const p = (out[c.nodeId] ??= { passed: 0, answered: 0 })
    p.answered++
    if (c.verdict === 'correct') p.passed++
  }
  return out
}
