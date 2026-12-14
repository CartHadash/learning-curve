import { describe, expect, it, vi } from 'vitest'
import { pathToFileURL } from 'node:url'
import {
  guardContents,
  guardIpc,
  isAppUrl,
  opensExternally,
  type GuardedContents
} from '../../src/main/app/app-guard'

const indexFile = '/Applications/Learning Curve.app/Contents/Resources/app/out/renderer/index.html'
const prod = { indexFile }
const dev = { devUrl: 'http://localhost:5173', indexFile }

describe('isAppUrl', () => {
  it("accepts the app's own page, with any hash or query", () => {
    const own = pathToFileURL(indexFile).href
    expect(isAppUrl(own, prod)).toBe(true)
    expect(isAppUrl(`${own}#/papers`, prod)).toBe(true)
    expect(isAppUrl('http://localhost:5173/', dev)).toBe(true)
    expect(isAppUrl('http://localhost:5173/#/lesson/1', dev)).toBe(true)
  })

  it('refuses a dropped file, another page and other addresses', () => {
    expect(isAppUrl('file:///Users/someone/Downloads/evil.html', prod)).toBe(false)
    expect(isAppUrl(pathToFileURL(indexFile.replace('index', 'other')).href, prod)).toBe(false)
    expect(isAppUrl('https://example.com/', prod)).toBe(false)
    expect(isAppUrl('http://localhost:5173/', prod)).toBe(false)
    expect(isAppUrl('http://localhost:5174/', dev)).toBe(false)
    expect(isAppUrl('lc-demo://abc/', dev)).toBe(false)
    expect(isAppUrl('not a url', dev)).toBe(false)
    expect(isAppUrl('', dev)).toBe(false)
  })
})

describe('opensExternally', () => {
  it('opens only https links', () => {
    expect(opensExternally('https://en.wikipedia.org/wiki/Vector')).toBe(true)
    expect(opensExternally('http://example.com/')).toBe(false)
    expect(opensExternally('file:///etc/passwd')).toBe(false)
    expect(opensExternally('javascript:alert(1)')).toBe(false)
    expect(opensExternally('smb://server/share')).toBe(false)
    expect(opensExternally('nonsense')).toBe(false)
  })
})

describe('guardIpc', () => {
  const trusted = (url: string): boolean => url === 'app://page'
  const setup = (): {
    ipc: { handle: (c: string, l: (e: unknown, ...a: unknown[]) => unknown) => void }
    registered: Map<string, (e: unknown, ...a: unknown[]) => unknown>
  } => {
    const registered = new Map<string, (e: unknown, ...a: unknown[]) => unknown>()
    const ipc = {
      handle: (c: string, l: (e: unknown, ...a: unknown[]) => unknown) => void registered.set(c, l)
    }
    guardIpc(ipc, trusted)
    return { ipc, registered }
  }

  it("runs a handler only for a request from the app's own top frame", async () => {
    const { ipc, registered } = setup()
    const fn = vi.fn(() => 'ok')
    ipc.handle('papers:list', fn)
    const call = registered.get('papers:list')!
    expect(await call({ senderFrame: { url: 'app://page', parent: null } }, { a: 1 })).toBe('ok')
    expect(fn).toHaveBeenCalledWith({ senderFrame: { url: 'app://page', parent: null } }, { a: 1 })
  })

  it('refuses a request from another page, a frame inside the page, or no frame', () => {
    const { ipc, registered } = setup()
    const fn = vi.fn()
    ipc.handle('settings:language', fn)
    const call = registered.get('settings:language')!
    expect(() => call({ senderFrame: { url: 'file:///tmp/evil.html', parent: null } })).toThrow()
    expect(() => call({ senderFrame: { url: 'app://page', parent: {} } })).toThrow()
    expect(() => call({ senderFrame: null })).toThrow()
    expect(() => call({})).toThrow()
    expect(fn).not.toHaveBeenCalled()
  })
})

describe('guardContents', () => {
  const setup = (): {
    contents: GuardedContents
    navigate: (url: string) => boolean
    open: (url: string) => { action: string }
    openExternal: ReturnType<typeof vi.fn>
  } => {
    let onNavigate: ((e: { preventDefault: () => void }, url: string) => void) | null = null
    let handler: ((d: { url: string }) => { action: 'deny' | 'allow' }) | null = null
    const contents: GuardedContents = {
      on: (_event, listener) => {
        onNavigate = listener
      },
      setWindowOpenHandler: (h) => {
        handler = h
      }
    }
    const openExternal = vi.fn()
    guardContents(contents, (url) => url === 'app://page', openExternal)
    return {
      contents,
      navigate: (url) => {
        let stopped = false
        onNavigate!({ preventDefault: () => (stopped = true) }, url)
        return stopped
      },
      open: (url) => handler!({ url }),
      openExternal
    }
  }

  it('stops every navigation away from the app', () => {
    const g = setup()
    expect(g.navigate('file:///Users/someone/Downloads/evil.html')).toBe(true)
    expect(g.navigate('https://example.com/')).toBe(true)
    expect(g.navigate('app://page')).toBe(false)
  })

  it('opens https links in the browser and refuses every other new window', () => {
    const g = setup()
    expect(g.open('https://example.com/a')).toEqual({ action: 'deny' })
    expect(g.openExternal).toHaveBeenCalledWith('https://example.com/a')
    expect(g.open('file:///etc/hosts')).toEqual({ action: 'deny' })
    expect(g.open('http://example.com/')).toEqual({ action: 'deny' })
    expect(g.openExternal).toHaveBeenCalledTimes(1)
  })
})
