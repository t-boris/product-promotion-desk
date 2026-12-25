// The cloud copy's module: one copy of the work in the cloud, one active computer at a time (owner's decision of 2026-12-12).
// The main process makes the pieces before the core (setup.ts) and opens a waiting download before the database (restore.ts); here the
// desk is attached to the core as its gate (`core.isActiveComputer()`), its save on quit, and the API the screens use.

import { ApiError } from '../../shared/api'
import type { CloudView } from '../../shared/cloud'
import type { Core } from '../core'
import { DeskService, asApiError, type DeskPress } from './desk'
import { CLOUD_WORDS } from './words'

const desks = new WeakMap<Core, DeskService>()

/** The core's desk; null when the application runs without the cloud copy. */
export function deskOf(core: Core): DeskService | null {
  return desks.get(core) ?? null
}

/** Called by the main process after the core is up and before automation starts (the holder's first look). */
export async function startDesk(core: Core): Promise<void> {
  await deskOf(core)?.start()
}

const UNAVAILABLE: CloudView = {
  available: false,
  signedIn: false,
  email: null,
  role: 'off',
  active: true,
  computerName: '',
  holderName: null,
  savedAt: null,
  checkedAt: null,
  request: null,
  handover: null,
  progress: null,
  sessionEnded: false,
  secretsNotOpened: false,
  askedAt: null,
  lostAt: null,
  lostSavedAt: null,
  leftBehind: null,
  problem: null
}

export function register(core: Core): void {
  const desk = core.cloud ? new DeskService(core, core.cloud) : null
  if (desk) {
    desks.set(core, desk)
    core.services.desk = desk
    core.onShutdown(() => desk.onQuit())
  }
  const need = (): DeskService => {
    if (!desk) throw new ApiError('unavailable', CLOUD_WORDS.notAvailable)
    return desk
  }
  /** A step that may take minutes (an upload, a hand-over, a download) runs on; the screens follow it through the view and its events. */
  const inBackground = (step: Promise<unknown>): void => void step.catch(() => undefined)
  /** A press that does not fit the role is refused at once; one that does starts its step in the background. */
  const press = (name: DeskPress, step: (d: DeskService) => Promise<unknown>) => (): CloudView => {
    const d = need()
    d.assertCan(name)
    inBackground(step(d))
    return d.view()
  }
  const enter = (step: (d: DeskService, email: string, password: string) => Promise<void>) => async ({ email, password }: { email: string; password: string }): Promise<CloudView> => {
    const d = need()
    await step(d, email, password).catch((error: unknown) => {
      throw asApiError(error)
    })
    return d.view()
  }

  core.router.register({
    'cloud.state': () => desk?.view() ?? UNAVAILABLE,
    'cloud.refresh': async () => {
      const d = need()
      d.assertCan('refresh')
      await d.refresh()
      return d.view()
    },
    'cloud.createAccount': enter((d, email, password) => d.createAccount(email, password)),
    'cloud.signIn': enter((d, email, password) => d.signIn(email, password)),
    'cloud.signOut': () => {
      const d = need()
      inBackground(d.signOut())
      return d.view()
    },
    'cloud.saveNow': press('save', (d) => d.saveNow()),
    'cloud.leave': press('leave', (d) => d.leave()),
    'cloud.moveHere': press('move', (d) => d.moveHere()),
    'cloud.takeOver': press('take', (d) => d.takeOver())
  })
}
