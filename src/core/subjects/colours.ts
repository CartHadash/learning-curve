/** Colours for subjects he adds himself; none is one of the six catalogue colours. */
export const NEW_SUBJECT_COLOURS: readonly string[] = [
  '#F472B6',
  '#22D3EE',
  '#A3E635',
  '#E879F9',
  '#FDE047',
  '#5EEAD4',
  '#FDA4AF',
  '#C084FC'
]

const hex = (n: number): string =>
  Math.round(n * 255)
    .toString(16)
    .padStart(2, '0')

/** HSL (hue in degrees, s and l in 0-1) as #RRGGBB. */
function hsl(h: number, s: number, l: number): string {
  const a = s * Math.min(l, 1 - l)
  const f = (n: number): number => {
    const k = (n + h / 30) % 12
    return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))
  }
  return `#${hex(f(0))}${hex(f(8))}${hex(f(4))}`.toUpperCase()
}

/** The next free colour: the palette first, then a walk round the colour wheel by the golden
 * angle (137.5 degrees), so later colours stay apart. Never a taken one. */
export function nextColour(taken: readonly string[]): string {
  const used = new Set(taken.map((c) => c.toLowerCase()))
  const free = NEW_SUBJECT_COLOURS.find((c) => !used.has(c.toLowerCase()))
  if (free) return free
  for (let i = 0; ; i++) {
    const c = hsl((i * 137.5) % 360, 0.7, 0.65)
    if (!used.has(c.toLowerCase())) return c
  }
}
