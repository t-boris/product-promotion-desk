// What the chrome-browser-service*.test.ts files share. Not part of the application: only tests import this file.

import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach } from 'vitest'
import type { Browser, Page } from 'puppeteer-core'
import type { Account } from '../shared/types'
import { ChromeBrowserService } from './chrome-browser-service'
import type { LaunchChrome } from './chrome-launcher'
import { fakeBrowser, type FakeBrowser, type FakePage } from './chrome-fakes'

export const account = (id: string, partition = `persist:ppd-${id}`): Account => ({ id, platform: 'facebook', browser: 'chrome', access: 'browser', signsInVia: null, label: id, identity: null, partition, status: 'login_required', createdAt: '2026-01-01T00:00:00.000Z', productId: null, role: null, loginName: null, email: null, mailboxId: null, profileId: null }) as Account

export const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'

export let dataDir: string
export let launches: Array<{ executable: string; args: string[]; browser: FakeBrowser & Browser }>

/** Starts a fake browser and notes how it was started; the start is over when `gate` is. */
const launchFake = (gate?: Promise<void>): LaunchChrome => async (executable, args) => {
  const browser = fakeBrowser()
  launches.push({ executable, args, browser })
  await gate
  return browser
}

/** Makes services on fake browsers; `chrome` says where Chrome is on the Mac at that moment, or null when it is not there. */
export function serviceMaker(chrome: () => string | null = () => CHROME_PATH) {
  return function make(options: { diagnostics?: boolean; launchGate?: Promise<void> } = {}) {
    const events: string[] = []
    const notes: string[] = []
    const service = new ChromeBrowserService(
      { assertValid: () => undefined },
      {
        dataDir,
        diagnosticsDir: options.diagnostics ? join(dataDir, 'diagnostics') : undefined,
        find: chrome,
        launch: launchFake(options.launchGate),
        env: {}
      }
    )
    service.onUserWindowChange = (id, change) => void events.push(`${id}:${change}`)
    service.onPageNote = (id, note) => void notes.push(`${id}:${note}`)
    return { service, events, notes }
  }
}

export const pageOf = (index = 0): FakePage & Page => launches[index].browser.pageList[0]

/** Gives every test of the file that calls it a data folder of its own and an empty list of launches. */
export function useChromeDataDir(): void {
  beforeEach(async () => {
    dataDir = await mkdtemp(join(tmpdir(), 'ppd-chrome-service-'))
    launches = []
  })
  afterEach(async () => {
    await rm(dataDir, { recursive: true, force: true })
  })
}
