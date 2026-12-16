import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { isPickedSource } from '../../src/main/app/picked-path'

let root = ''
let data = ''
beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'lc-picked-'))
  data = join(root, 'Learning Curve')
  mkdirSync(join(root, 'Documents'))
  mkdirSync(join(root, '.ssh'))
  mkdirSync(data)
  writeFileSync(join(root, 'Documents', 'vectors notes.pdf'), '%PDF-1.4 made up')
  writeFileSync(join(root, 'Documents', 'loops.py'), 'print(1)\n')
  writeFileSync(join(root, '.ssh', 'config.txt'), 'made up')
  writeFileSync(join(data, 'export.json'), '{}')
  writeFileSync(join(root, 'Documents', 'clip.gif'), 'x')
  symlinkSync(join(data, 'export.json'), join(root, 'Documents', 'innocent.json'))
})
afterAll(() => rmSync(root, { recursive: true, force: true }))

const ok = (p: unknown): boolean => isPickedSource(p, [data])

describe('isPickedSource', () => {
  it('accepts an existing PDF or code file at an absolute path', () => {
    expect(ok(join(root, 'Documents', 'vectors notes.pdf'))).toBe(true)
    expect(ok(join(root, 'Documents', 'loops.py'))).toBe(true)
  })

  it('refuses relative, missing, folder, unsupported or non-string paths', () => {
    expect(ok('Documents/loops.py')).toBe(false)
    expect(ok(join(root, 'Documents', 'gone.pdf'))).toBe(false)
    expect(ok(join(root, 'Documents'))).toBe(false)
    expect(ok(join(root, 'Documents', 'clip.gif'))).toBe(false)
    expect(ok(`${root}/Documents/../Documents/loops.py`)).toBe(false)
    expect(ok(42)).toBe(false)
    expect(ok('')).toBe(false)
  })

  it("refuses hidden folders and the app's own data folder, even through a link", () => {
    expect(ok(join(root, '.ssh', 'config.txt'))).toBe(false)
    expect(ok(join(data, 'export.json'))).toBe(false)
    expect(ok(join(root, 'Documents', 'innocent.json'))).toBe(false)
  })

  it("passes the inbox's own files in the app's data folder, and nothing else there", () => {
    mkdirSync(join(data, 'telegram'), { recursive: true })
    const sent = join(data, 'telegram', 'Made-up notes.pdf')
    writeFileSync(sent, '%PDF-1.4 made up')
    const inbox = (p: string): boolean => p === sent || p === join(data, 'telegram', 'gone.pdf')
    expect(isPickedSource(sent, [data], inbox)).toBe(true)
    expect(isPickedSource(join(data, 'export.json'), [data], inbox)).toBe(false)
    // Still an existing source file.
    expect(isPickedSource(join(data, 'telegram', 'gone.pdf'), [data], inbox)).toBe(false)
  })
})
