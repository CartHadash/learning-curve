/** One row of grade boundaries as the IB prints them: a subject's component and its grade steps. */

export interface BoundaryRow {
  /** The subject name as printed, without level or time zone ("PHYSICS"). */
  subject: string
  /** 'HL', 'SL' or 'core'. */
  level: string
  /** 1–3, or 0 for core subjects (one set for every time zone). */
  timezone: number
  /** As printed ("OVERALL", "PAPER TWO"). */
  component: string
  /** The top mark (the last "To"). */
  max: number
  /** The lowest mark for each grade, lowest grade first: 7 values (1→7) or 5 (E→A). */
  lower: number[]
}
