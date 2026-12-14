import { describe, expect, it } from 'vitest'
import { runsInBackground, showsDevDockIcon } from '../../src/core/app/launch-mode'

describe('runsInBackground', () => {
  it('is on for a development run started with --background', () => {
    expect(runsInBackground(['electron', '.', '--background'], false)).toBe(true)
  })
  it('is off for a normal development run', () => {
    expect(runsInBackground(['electron', '.'], false)).toBe(false)
  })
  it('is never on in the installed app, even with the flag', () => {
    expect(runsInBackground(['Learning Curve', '--background'], true)).toBe(false)
  })
})

describe('showsDevDockIcon', () => {
  it('puts the app icon in the Dock for a normal development run on the Mac', () => {
    expect(showsDevDockIcon('darwin', false, false)).toBe(true)
  })
  it('leaves the installed app to its bundle icon', () => {
    expect(showsDevDockIcon('darwin', true, false)).toBe(false)
  })
  it('gives a hidden background check no Dock icon at all', () => {
    expect(showsDevDockIcon('darwin', false, true)).toBe(false)
  })
  it('does nothing off the Mac, where there is no Dock', () => {
    expect(showsDevDockIcon('linux', false, false)).toBe(false)
  })
})
