/**
 * A long file name cut in the middle, so its start and its ending (often the part that tells
 * papers apart, like "paper 1" or "markscheme") both stay readable. The full path is on hover.
 */
export function middleCut(name: string, max = 28): string {
  if (name.length <= max) return name
  const dot = name.lastIndexOf('.')
  const ext = dot > 0 && name.length - dot <= 6 ? name.slice(dot) : ''
  const stem = ext ? name.slice(0, dot) : name
  const room = max - ext.length - 1
  const head = Math.ceil(room / 2)
  return `${stem.slice(0, head)}…${stem.slice(stem.length - (room - head))}${ext}`
}
