/**
 * A Markdown table the tutor wrote on ONE line ("| a | b | |---|---| | 1 | 2 |") is split into one
 * row per line so remark-gfm can render it. Only a line that starts and ends with a pipe and holds a
 * delimiter row is touched, and only when every row has the same number of cells; anything else
 * (normal text, maths with |x|, tables already on their own lines) comes back unchanged. The first
 * space between two rows becomes the line break, so source offsets stay the same.
 */
const DELIMITER = /\|(?:\s*:?-{3,}:?\s*\|)+/

export function repairTableLines(markdown: string): string {
  if (!markdown.includes('|')) return markdown
  return markdown
    .split('\n')
    .map((line) => repairLine(line))
    .join('\n')
}

function repairLine(line: string): string {
  const trimmed = line.trim()
  if (!trimmed.startsWith('|') || !trimmed.endsWith('|')) return line
  const delimiter = DELIMITER.exec(line)
  if (!delimiter) return line
  const columns = delimiter[0].split('|').length - 2
  const pipes: number[] = []
  for (let i = 0; i < line.length; i++) if (line[i] === '|' && line[i - 1] !== '\\') pipes.push(i)
  const perRow = columns + 1
  if (pipes.length % perRow !== 0 || pipes.length / perRow < 3) return line
  // The delimiter row must be the second row.
  if (pipes[perRow] !== delimiter.index) return line
  const out = line.split('')
  for (let row = 1; row < pipes.length / perRow; row++) {
    const end = pipes[row * perRow - 1]
    const start = pipes[row * perRow]
    const gap = line.slice(end + 1, start)
    if (gap.trim() !== '') return line
    if (gap.length > 0) out[end + 1] = '\n'
    else out[end] = '|\n'
  }
  return out.join('')
}
