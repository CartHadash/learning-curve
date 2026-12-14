import { describe, expect, it } from 'vitest'
import { bundledCodex, codexExecutable } from '../../src/main/engine/codex-path'

const platformPackage = `@openai/codex-${process.platform}-${process.arch}`
const triple = 'aarch64-apple-darwin'

describe('codex path', () => {
  const packed = (): string =>
    `/A.app/Contents/Resources/app.asar/node_modules/${platformPackage}/package.json`

  it('is only set for the packaged app, at the unpacked program', () => {
    expect(codexExecutable(false, packed)).toBeUndefined()
    expect(codexExecutable(true, packed)).toBe(
      `/A.app/Contents/Resources/app.asar.unpacked/node_modules/${platformPackage}/vendor/${triple}/bin/codex`
    )
  })

  it('finds the plain node_modules program while developing', () => {
    const dev = (): string => `/repo/node_modules/${platformPackage}/package.json`
    expect(bundledCodex(false, dev)).toBe(
      `/repo/node_modules/${platformPackage}/vendor/${triple}/bin/codex`
    )
    expect(bundledCodex(true, packed)).toContain('app.asar.unpacked')
  })
})
