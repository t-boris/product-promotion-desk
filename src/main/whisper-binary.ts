// Where the program that transcribes speech is (Studio, DEC-103). It is built for a Mac with Apple silicon only (scripts/make-whisper.sh): in the
// installed application it lies in Contents/Resources/bin, in a development run in the repository's resources folder. On any other computer
// there is none, and transcription says so.

import { existsSync } from 'node:fs'
import { join } from 'node:path'

export interface WhisperPlace {
  platform: string
  arch: string
  packaged: boolean
  /** Electron's `process.resourcesPath`. */
  resourcesPath: string
  /** Electron's `app.getAppPath()`: the repository in a development run. */
  appPath: string
}

export function whisperBinary(place: WhisperPlace, exists: (path: string) => boolean = existsSync): string | null {
  if (place.platform !== 'darwin' || place.arch !== 'arm64') return null
  const path = place.packaged ? join(place.resourcesPath, 'bin', 'whisper-cli') : join(place.appPath, 'resources', 'bin', 'darwin-arm64', 'whisper-cli')
  return exists(path) ? path : null
}
