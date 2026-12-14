/**
 * Areas and tags on the graph (knowledge graph design 2026-12-02). An area is a broad field Claude
 * names and reuses ("Programming"); it sets an idea's colour and cloud. A tag is narrower
 * ("numpy"). Pure, for tests.
 */

/** What makes two area names the same: "Data & AI" and " data and ai " are one area. */
export function areaKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^\p{L}\p{N}]/gu, '')
}

/** Area colours, given once when an area is created and kept after (the first six are the
 * subject catalog's, so the graph's look stays familiar). */
export const AREA_PALETTE = [
  '#A78BFA',
  '#60A5FA',
  '#34D399',
  '#FB923C',
  '#FBBF24',
  '#F87171',
  '#F472B6',
  '#22D3EE',
  '#A3E635',
  '#C084FC'
]

/** The palette slot used least by the existing areas, the lowest first on a tie. */
export function nextColour(used: number[]): number {
  const counts = AREA_PALETTE.map((_, i) => used.filter((u) => u === i).length)
  const least = Math.min(...counts)
  return counts.indexOf(least)
}

const MAX_TAG = 30

/** A tag as stored: trimmed, lower case, at most 30 characters; null when empty. */
export function cleanTag(t: string | undefined | null): string | null {
  const s = (t ?? '').replace(/\s+/g, ' ').trim().toLowerCase().slice(0, MAX_TAG).trim()
  return s || null
}
