// What the electron-browser-service*.test.ts files share. Each of them mocks 'electron' itself. Not part of the application: only tests import this file.

import type { Account } from '../shared/types'
import { FakeClock } from '../core/testing/fakes'
import { TicketAuthority } from '../core/tickets'
import { created, type FakeWebContents } from './fake-electron'
import { ElectronBrowserService } from './electron-browser-service'

export const account = (id: string, partition = `persist:ppd-${id}`): Account => ({
  id,
  platform: 'reddit',
  browser: 'internal',
  access: 'browser', signsInVia: null, kind: null,
  label: `Account ${id}`,
  identity: 'natal_bot',
  partition,
  status: 'ready',
  createdAt: '2026-11-08T00:00:00.000Z',
  productId: null,
  role: null,
  loginName: null, email: null, mailboxId: null, profileId: null,
  lastCheckedAt: null, lastCheckSignal: null, identityUrl: null
})

export function setup() {
  const clock = new FakeClock()
  const tickets = new TicketAuthority(clock)
  return { service: new ElectronBrowserService(tickets), tickets }
}

export const agentContents = (): FakeWebContents => {
  const view = created.views[0]
  if (!view) throw new Error('no view created')
  return view.webContents
}
