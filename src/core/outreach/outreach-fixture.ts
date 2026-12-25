// The state and the calls shared by the tests of the work with companies. The variables are set anew before every test by the fixture of each file;
// a test reads them as they are, and changes them only through the functions here. Not imported by production code.
import type { ApiMethod, ApiResult } from '../../shared/api'
import type { CampaignRef, CampaignView } from '../../shared/outreach'
import type { AppNotification } from '../pipeline/attention-notify'
import { FakeOutreachMail, type FakeMessage } from '../testing/fake-outreach-mail'
import { FakeClock, makeTestCore, type TestCore } from '../testing/fakes'

export const ME = 'boris@studio.test', PASSWORD = 'abcd efgh ijkl mnop', SENT_AT = '2026-12-24T17:32:00.000Z', HOUR = 3_600_000, DAY = 24 * HOUR

export let t: TestCore, mail: FakeOutreachMail, clock: FakeClock, ref: CampaignRef, told: AppNotification[]

/** The clock at the start of the day of the letters, an empty mailbox, and nothing told yet. */
export function freshMail(): void {
  clock = new FakeClock(new Date('2026-12-24T17:58:00.000Z'))
  mail = new FakeOutreachMail(() => clock.now().toISOString())
  told = []
}
/** Starts the application with the clock and the mailbox of the test. */
export function startCore(options: Parameters<typeof makeTestCore>[0] = {}): void {
  t = makeTestCore({ clock, outreachMail: mail, ...options })
}
export const hearNotifications = (): void => t.core.services.outreach!.notifyThrough({ notify: (n) => void told.push(n) })
/** The campaign that the calls below are about from now on. */
export const workWith = (campaign: CampaignRef): void => { ref = campaign }

export const at = <M extends ApiMethod>(r: object, method: M, args: object = {}): Promise<ApiResult<M>> => t.core.router.call(method, { ...r, ...args } as never)
export const call = <M extends ApiMethod>(method: M, args: object = {}): Promise<ApiResult<M>> => at(ref, method, args)
export const view = (r: CampaignRef = ref): Promise<CampaignView> => at(r, 'outreach.get')
export const settled = async (): Promise<CampaignView> => {
  for (let i = 0; i < 400; i += 1) { const v = await view(); if (!v.job) return v; await new Promise((done) => setTimeout(done, 1)) }
  throw new Error('still running')
}
export const run = async (method: ApiMethod, args: object = {}): Promise<CampaignView> => { await call(method, args); return settled() }
export const sent = (to: string, more: object = {}): FakeMessage => mail.put('sent', { from: ME, to: [to], subject: `To ${to}`, at: SENT_AT, text: 'Hello', ...more })
export const save = (kind: string, companyId: string | null, input: object, id: string | null = null): Promise<CampaignView> => call('outreach.record.save', { kind, id, companyId, input })
export const connect = (r: object = ref, account = ME): Promise<unknown> => at(r, 'outreach.mailbox.connect', { input: { expected: account, account, password: PASSWORD, alias: false } })
