import { describe, expect, it } from 'vitest'
// @ts-expect-error: a plain .mjs build script, without type declarations
import { builderArgs } from '../../scripts/build-mac.mjs'

describe('the trial build', () => {
  it('changes the app id and product name only for the trial', () => {
    expect(builderArgs(null)).toEqual(['electron-builder', '--mac'])
    expect(builderArgs(null, { trial: false })).toEqual(['electron-builder', '--mac'])
    const trial = builderArgs('Learning Curve Local', { trial: true })
    expect(trial).toContain('-c.appId=app.learningcurve.trial')
    expect(trial).toContain('-c.productName=Learning Curve Trial')
    expect(trial).toContain('-c.directories.output=dist-trial')
    expect(trial).toContain('-c.mac.identity=Learning Curve Local')
    expect(builderArgs('Learning Curve Local')).not.toContain('-c.appId=app.learningcurve.trial')
  })
})
