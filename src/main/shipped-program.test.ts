// Where a program shipped with the application is looked for: inside the installed application, in the repository in a development run, and nowhere on a
// computer it was not built for.

import { existsSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { shippedProgram } from './shipped-program'

const place = { platform: 'darwin', arch: 'arm64', packaged: false, resourcesPath: '/Applications/App.app/Contents/Resources', appPath: '/repo' }
const there = (): boolean => true

describe('the shipped programs', () => {
  it('lies in the resources of the installed application, and in the repository in a development run', () => {
    expect(shippedProgram('whisper-cli', { ...place, packaged: true }, there)).toBe('/Applications/App.app/Contents/Resources/bin/whisper-cli')
    expect(shippedProgram('whisper-cli', place, there)).toBe('/repo/resources/bin/darwin-arm64/whisper-cli')
  })

  it('is not there on a Mac with an Intel processor, on another system, or when the file is missing', () => {
    expect(shippedProgram('whisper-cli', { ...place, arch: 'x64' }, there)).toBeNull()
    expect(shippedProgram('whisper-cli', { ...place, platform: 'win32' }, there)).toBeNull()
    expect(shippedProgram('whisper-cli', { ...place, platform: 'linux' }, there)).toBeNull()
    expect(shippedProgram('whisper-cli', place, () => false)).toBeNull()
  })

  it.each([['whisper-cli', 'WHISPER-LICENSE.txt'], ['ffmpeg', 'FFMPEG-LICENSE.txt']])('%s is in the repository with its licence, and may be run', (name, licence) => {
    const root = join(__dirname, '..', '..')
    const binary = join(root, 'resources', 'bin', 'darwin-arm64', name)
    expect(existsSync(binary)).toBe(true)
    expect(statSync(binary).mode & 0o111).not.toBe(0)
    expect(existsSync(join(root, 'resources', 'bin', licence))).toBe(true)
  })
})
