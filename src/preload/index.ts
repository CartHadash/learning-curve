import { contextBridge, ipcRenderer, webUtils } from 'electron'
import {
  CHANNELS,
  DICTATION_EVENT,
  KIT_EVENT,
  UPDATE_EVENT,
  SIGN_IN_EVENT,
  TURN_UPDATE_EVENT,
  type LcApi
} from '../shared/ipc'

/**
 * The only bridge between the window and the main process. The window can call the listed
 * channels, listen for turn updates, sign-in steps and dictated words, and learn where a file he dropped on it
 * lives, and nothing else: no Node, no file system, no Claude.
 */
const api: LcApi = {
  invoke(channel, payload) {
    if (!CHANNELS.includes(channel)) return Promise.reject(new Error(`Unknown channel: ${channel}`))
    return ipcRenderer.invoke(channel, payload)
  },
  on(event, cb) {
    if (
      event !== TURN_UPDATE_EVENT &&
      event !== SIGN_IN_EVENT &&
      event !== DICTATION_EVENT &&
      event !== KIT_EVENT &&
      event !== UPDATE_EVENT
    )
      throw new Error(`Unknown event: ${event}`)
    const handler = (_e: Electron.IpcRendererEvent, u: unknown): void =>
      (cb as (u: unknown) => void)(u)
    ipcRenderer.on(event, handler)
    return () => ipcRenderer.removeListener(event, handler)
  },
  pathFor(file) {
    // Only a file the page holds (one he dropped or chose); '' for anything else.
    return file instanceof File ? webUtils.getPathForFile(file) : ''
  }
}

contextBridge.exposeInMainWorld('lc', api)
