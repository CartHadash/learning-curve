/**
 * Calls `cb` when the colour scheme the page sees changes (macOS at sunset, or his Theme choice in
 * Settings, which moves Electron's theme source). Script colour readers use it to draw again.
 * Returns the unsubscribe; does nothing where matchMedia is missing.
 */
export function onSchemeChange(cb: () => void): () => void {
  if (typeof matchMedia !== 'function') return () => undefined
  const query = matchMedia('(prefers-color-scheme: dark)')
  query.addEventListener?.('change', cb)
  return () => query.removeEventListener?.('change', cb)
}
