import { useMemo } from 'react'
import type { PlanNode } from '../../../core/types'
import { openSteps, planShape, type PlanShape } from '../../../core/lesson/plan-shape'

/** How a step stands on the curve: the plan's own status, with "to do" split in two. */
export type StepStand = 'done' | 'current' | 'open' | 'later'

export function stepStands(plan: readonly PlanNode[]): Map<string, StepStand> {
  const open = openSteps(plan)
  return new Map(
    plan.map((p) => [p.id, p.status === 'todo' ? (open.has(p.id) ? 'open' : 'later') : p.status])
  )
}

/** A plan's shape, worked out once per plan (its steps and what each builds on). */
export function usePlanShape(plan: readonly PlanNode[]): PlanShape {
  const key = plan.map((p) => `${p.id}<${p.dependsOn.join(',')}`).join('|')
  // The key says everything about the shape; the plan array is a new object on every render.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => planShape(plan), [key])
}
