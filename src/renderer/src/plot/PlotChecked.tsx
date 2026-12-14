import type { JSX } from 'react'
import type { PlotSpec } from '../../../core/plot/spec'
import { compileExpression } from '../../../core/plot/evaluate'
import { PlotCard } from './PlotCard'
import { PlotNote } from './PlotBlock'

/** Draws the plot only when every expression can be read; otherwise the quiet note. */
export default function PlotChecked({
  spec,
  source
}: {
  spec: PlotSpec
  source: string
}): JSX.Element {
  const names = Object.keys(spec.params)
  const readable = spec.fn.every((f) => compileExpression(f, names).ok)
  return readable ? <PlotCard spec={spec} /> : <PlotNote source={source} />
}
