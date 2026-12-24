// Where the programs shipped with the application are: the one that transcribes speech (Studio, DEC-103, scripts/make-whisper.sh) and the one that puts
// an AI video together (scripts/make-ffmpeg.sh). They are built for a Mac with Apple silicon only: in the installed application they lie in
// Contents/Resources/bin, in a development run in the repository's resources folder. On any other computer there are none, and what needs them says so.

import { existsSync } from 'node:fs'
import { join } from 'node:path'

export type ShippedProgram = 'whisper-cli' | 'ffmpeg'

export interface ProgramPlace {
  platform: string
  arch: string
  packaged: boolean
  /** Electron's `process.resourcesPath`. */
  resourcesPath: string
  /** Electron's `app.getAppPath()`: the repository in a development run. */
  appPath: string
}

export function shippedProgram(name: ShippedProgram, place: ProgramPlace, exists: (path: string) => boolean = existsSync): string | null {
  if (place.platform !== 'darwin' || place.arch !== 'arm64') return null
  const path = place.packaged ? join(place.resourcesPath, 'bin', name) : join(place.appPath, 'resources', 'bin', 'darwin-arm64', name)
  return exists(path) ? path : null
}
