/**
 * The colour of a confidence at a place on its bar (0 to 1): red when he is not sure at all,
 * amber halfway, green when he is sure, and a smooth mix in between. The three ends are CSS
 * variables the slider sets from the app's own tokens (`--danger`, `--warning-line`, `--success`),
 * so the colours follow the dark and light themes; the in-between colours are mixed in oklch,
 * where a mix keeps its brightness even instead of going muddy.
 */
export const CONFIDENCE_LOW = 'var(--conf-low)'
export const CONFIDENCE_MID = 'var(--conf-mid)'
export const CONFIDENCE_HIGH = 'var(--conf-high)'

export function confidenceColour(at: number): string {
  const u = Math.min(1, Math.max(0, Number.isFinite(at) ? at : 0))
  // Two halves: red to amber up to the middle, amber to green after it.
  const [from, to, t] =
    u < 0.5 ? [CONFIDENCE_LOW, CONFIDENCE_MID, u * 2] : [CONFIDENCE_MID, CONFIDENCE_HIGH, u * 2 - 1]
  const share = Math.round(t * 1000) / 10
  if (share <= 0) return from
  if (share >= 100) return to
  return `color-mix(in oklch, ${from}, ${to} ${share}%)`
}
