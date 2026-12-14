/**
 * A file dragged over the window but dropped outside a drop zone does nothing. Left alone, the
 * browser would open the file in the window itself (main also refuses that navigation). Drop
 * zones handle their own events first and call preventDefault; this only catches the rest.
 */
export function guardDrops(target: Window): () => void {
  const over = (e: DragEvent): void => {
    if (e.defaultPrevented) return
    e.preventDefault()
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'none'
  }
  const drop = (e: DragEvent): void => {
    if (!e.defaultPrevented) e.preventDefault()
  }
  target.addEventListener('dragover', over)
  target.addEventListener('drop', drop)
  return () => {
    target.removeEventListener('dragover', over)
    target.removeEventListener('drop', drop)
  }
}
