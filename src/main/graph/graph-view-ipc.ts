/** IPC for the graph view's settings (look and physics), stored as one JSON value. */
import { ipcMain } from 'electron'
import type { Channel, Req, Res } from '../../shared/ipc'
import { parseViewSettings } from '../../core/graph/view-settings'

type Settings = { get(key: string): string | null; set(key: string, value: string | null): void }

const KEY = 'graph_view'
const PINS_KEY = 'graph_pins'
const MAX_PINS = 2000

/** Stored as a list of [id, x, y] in the order pinned, so the cap can drop the oldest. */
type PinList = Array<[number, number, number]>

function readPins(raw: string | null): PinList {
  try {
    const v: unknown = JSON.parse(raw ?? '[]')
    if (!Array.isArray(v)) return []
    return v.filter(
      (e): e is [number, number, number] =>
        Array.isArray(e) &&
        e.length === 3 &&
        Number.isInteger(e[0]) &&
        Number.isFinite(e[1]) &&
        Number.isFinite(e[2])
    )
  } catch {
    return []
  }
}

function handle<C extends Channel>(channel: C, fn: (p: Req<C>) => Res<C> | Promise<Res<C>>): void {
  ipcMain.handle(channel, (_e, p: Req<C>) => fn(p))
}

export function registerGraphViewHandlers(deps: { settings: Settings }): void {
  const { settings } = deps
  handle('graph:view-get', () => parseViewSettings(settings.get(KEY)))
  handle('graph:view-set', (p) => {
    // Merge over the stored values, then validate and snap everything through the parser.
    const merged = { ...parseViewSettings(settings.get(KEY)), ...(p ?? {}) }
    const next = parseViewSettings(JSON.stringify(merged))
    settings.set(KEY, JSON.stringify(next))
    return next
  })
  handle('graph:pins-get', () =>
    Object.fromEntries(readPins(settings.get(PINS_KEY)).map(([id, x, y]) => [String(id), { x, y }]))
  )
  handle('graph:pins-set', (p) => {
    if ('clear' in p) {
      settings.set(PINS_KEY, null)
      return
    }
    const { id, x, y } = p
    if (!Number.isInteger(id) || !Number.isFinite(x) || !Number.isFinite(y))
      throw new Error('A pin needs a whole id and finite x and y')
    // Re-pinning an idea makes it the newest; past the cap the oldest pins go.
    const pins = readPins(settings.get(PINS_KEY)).filter(([other]) => other !== id)
    pins.push([id, x, y])
    settings.set(PINS_KEY, JSON.stringify(pins.slice(-MAX_PINS)))
  })
}
