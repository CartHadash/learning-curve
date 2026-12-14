/** Library lookups allowed in one turn, so a confused turn can't run up his usage. */
export const MAX_LIBRARY_CALLS = 6

/** The lookups one turn has made so far: graph, exam questions and library tools share it. */
export interface LookupBudget {
  calls: number
}

/** The answer once a turn has used up its lookups. */
export const ENOUGH_LOOKUPS =
  'That is enough library lookups for this turn. Teach from what you have found.'
