import { describe, expect, it } from 'vitest'
import { PRIVATE_HOME, sandboxProfile, sbplString } from '../../src/core/code/sandbox-profile'

describe('sbplString', () => {
  it('quotes a path, escaping backslashes and double quotes', () => {
    expect(sbplString('/Users/a/b c')).toBe('"/Users/a/b c"')
    expect(sbplString('/x/we"ird\\dir')).toBe('"/x/we\\"ird\\\\dir"')
  })

  it('refuses a path that could end the string early or is not absolute', () => {
    expect(() => sbplString('/x/a\n(allow default)')).toThrow()
    expect(() => sbplString('/x/\u0000')).toThrow()
    expect(() => sbplString('relative/path')).toThrow()
  })
})

describe('sandboxProfile', () => {
  const profile = sandboxProfile({
    home: '/Users/sam/',
    writable: [
      '/private/var/folders/x/T/lc-run-1',
      '/Users/sam/Library/Application Support/Learning Curve/toolchains/dotnet-home'
    ],
    appData: '/Users/sam/Library/Application Support/Learning Curve',
    readable: ['/Users/sam/Library/Application Support/Learning Curve/toolchains']
  })
  const lines = profile.trim().split('\n')
  const at = (needle: string): number => lines.findIndex((l) => l.includes(needle))

  it('starts open, then shuts the network, private folders and writing', () => {
    expect(lines.slice(0, 3)).toEqual(['(version 1)', '(allow default)', '(deny network*)'])
    expect(profile).toContain('(deny appleevent-send)')
    expect(profile).toContain(
      '(deny mach-lookup (global-name-regex #"^com\\.apple\\.coreservices\\.")'
    )
    for (const rel of PRIVATE_HOME) expect(profile).toContain(`(subpath "/Users/sam/${rel}")`)
    expect(profile).toContain('(prefix "/Users/sam/Library/Application Support/Learning Curve")')
  })

  it('puts each exception after the rule it narrows (the last matching rule wins)', () => {
    expect(at('(allow network* (local unix-socket')).toBeGreaterThan(at('(deny network*)'))
    expect(at('(allow file-read*')).toBeGreaterThan(at('(prefix'))
    expect(at('(allow file-write*')).toBeGreaterThan(at('(deny file-write*)'))
    expect(lines.at(-1)).toMatch(/^\(allow file-write\* /)
  })

  it('lets a run write only into its own folders and the harmless devices', () => {
    const writes = lines.at(-1) ?? ''
    expect(writes).toContain('(subpath "/private/var/folders/x/T/lc-run-1")')
    expect(writes).toContain('dotnet-home")')
    expect(writes).toContain('(literal "/dev/null")')
    expect(writes).not.toContain('"/Users/sam")')
  })

  it('reads back only the folders asked for inside the app data', () => {
    expect(profile).toContain(
      '(allow file-read* (subpath "/Users/sam/Library/Application Support/Learning Curve/toolchains"))'
    )
    expect(sandboxProfile({ home: '/Users/sam', writable: ['/t'] })).not.toContain(
      '(allow file-read*'
    )
  })

  it('refuses to build a profile from an unsafe path', () => {
    expect(() =>
      sandboxProfile({ home: '/Users/sam', writable: ['/t")(allow default'.replace('"', '\n')] })
    ).toThrow()
  })

  it('lets runs look at (not read) the folders above a readable one, which Java and .NET need', () => {
    const profile = sandboxProfile({
      home: '/Users/a',
      writable: ['/tmp/run'],
      appData: '/Users/a/Library/Application Support/LC',
      readable: ['/Users/a/Library/Application Support/LC/toolchains']
    })
    const line = profile.split('\n').find((l) => l.startsWith('(allow file-read-metadata'))!
    expect(line).toContain('(literal "/Users/a/Library/Application Support/LC")')
    expect(line).toContain('(literal "/Users")')
    expect(line).not.toContain('toolchains')
    expect(profile).not.toMatch(
      /allow file-read\* \(subpath "\/Users\/a\/Library\/Application Support\/LC"\)/
    )
  })
})
