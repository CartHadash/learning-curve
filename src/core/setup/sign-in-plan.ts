/** The pieces of signing in that need no Electron: the states and the plan rule. */

export type SignInState =
  | { step: 'idle' }
  | { step: 'waiting'; since: number; url?: string }
  | { step: 'signed-in'; email: string | null }
  | { step: 'free-plan' }
  | { step: 'failed'; reason: 'exited' | 'timed-out' | 'cancelled' }

/** Only a plan that clearly says free is stopped; Pro, Max, Team, Enterprise or no value go through. */
export function isFreePlan(plan: string | undefined): boolean {
  return plan !== undefined && /^(claude[_-])?free$/i.test(plan.trim())
}
