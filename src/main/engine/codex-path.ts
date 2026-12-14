/**
 * Where the packaged app finds the `codex` program. The Codex SDK's package pulls in one
 * platform package (@openai/codex-darwin-arm64 and its siblings) that holds the program under
 * vendor/<target triple>/bin; packed into app.asar it can't be run, so electron-builder unpacks
 * it to app.asar.unpacked and the SDK is told to use that copy.
 */
import { dirname, join } from 'node:path'
import { unpackedPath } from './claude-path'

const TRIPLES: Record<string, string> = {
  'darwin-arm64': 'aarch64-apple-darwin',
  'darwin-x64': 'x86_64-apple-darwin',
  'linux-arm64': 'aarch64-unknown-linux-musl',
  'linux-x64': 'x86_64-unknown-linux-musl',
  'win32-arm64': 'aarch64-pc-windows-msvc',
  'win32-x64': 'x86_64-pc-windows-msvc'
}

/** The platform package's own `codex`: unpacked when packaged, the node_modules one in dev. */
export function bundledCodex(packaged: boolean, resolve: (id: string) => string): string {
  const key = `${process.platform}-${process.arch}`
  const pkg = resolve(`@openai/codex-${key}/package.json`)
  const dir = dirname(pkg)
  const name = process.platform === 'win32' ? 'codex.exe' : 'codex'
  return join(packaged ? unpackedPath(dir) : dir, 'vendor', TRIPLES[key] ?? key, 'bin', name)
}

/** The program to run when packaged; undefined while developing (the SDK finds its own). */
export function codexExecutable(
  packaged: boolean,
  resolve: (id: string) => string
): string | undefined {
  return packaged ? bundledCodex(true, resolve) : undefined
}
