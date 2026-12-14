import type { LcApi } from '../shared/ipc'

declare global {
  interface Window {
    lc: LcApi
  }
}
