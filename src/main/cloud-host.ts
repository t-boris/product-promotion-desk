// What the cloud copy needs of this Mac: its name as the owner knows it, and the cloud's addresses (the built-in ones, or a file named by
// PPD_CLOUD_CONFIG for a test project).

import { noteProblem } from '../shared/problems'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { hostname } from 'node:os'
import { CLOUD_CONFIG, CLOUD_CONFIG_ENV, parseCloudConfig, type CloudConfig } from '../shared/cloud-config'
import { configInvalid, configUnreadable } from '../core/cloud/words'

/** The computer's name from System Settings (General → Sharing), else the network name. */
export function computerName(): string {
  if (process.platform === 'darwin') {
    try {
      const name = execFileSync('/usr/sbin/scutil', ['--get', 'ComputerName'], { encoding: 'utf8', timeout: 2_000 }).trim()
      if (name) return name
    } catch (error) {
      noteProblem('cloud', 'The name of this Mac was not read, so its network name is used', error)
    }
  }
  return hostname().replace(/\.local$/, '') || 'This computer'
}

/** The cloud's addresses; a file that cannot be read or holds no valid addresses is reported and the built-in ones are used. */
export function cloudConfig(report: (message: string) => void): CloudConfig {
  const path = process.env[CLOUD_CONFIG_ENV]
  if (!path) return CLOUD_CONFIG
  try {
    const parsed = parseCloudConfig(readFileSync(path, 'utf8'))
    if (parsed) return parsed
    report(configInvalid(path))
  } catch {
    report(configUnreadable(path))
  }
  return CLOUD_CONFIG
}
