// Shared set-up of outreach-mail-criteria*.test.ts: letters sent, written and approved, with a mailbox in memory. Not imported by production code.
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { CampaignRef, CampaignView, DraftPlanRow, Letter, SentCandidate } from '../../shared/outreach'
import { seedProduct } from '../pipeline/scheduler-seed'
import type { FakeMessage } from '../testing/fake-outreach-mail'
import type { TestCore } from '../testing/fakes'
import { at, call, clock, connect, freshMail, hearNotifications, ME, run, SENT_AT, sent, startCore, t, view, workWith } from './outreach-fixture'

export const POSTAL = '100 Example Street'
export const NAMES = ['Alpha', 'Bravo', 'Charlie', 'Delta', 'Echo', 'Foxtrot', 'Golf', 'Hotel']
/** What every letter says of its own company: its example, the scope of the trial and the condition. */
export const SAYS = (name: string): string[] => [`I looked at the selector number ${NAMES.indexOf(name)} that ${name} Studio built.`, `The trial is one function of ${name} on invented data.`, 'It is free of charge.']
export const BODY = (name: string, tone = 'Hello,'): string => `${tone}\n\n${SAYS(name).join(' ')}\n\nWhich meeting comes next?`

export let dir: string
export const boot = (secrets?: TestCore['secrets']): void => {
  startCore({ dbPath: join(dir, 'ppd.sqlite'), dataDir: dir, ...(secrets ? { secrets } : {}) })
  hearNotifications()
}
export const restart = async (): Promise<void> => { const { secrets } = t; await t.core.shutdown(); boot(secrets) }
export const look = (domains: string[]): Promise<SentCandidate[]> => call('outreach.sent.find', { input: { from: '2026-12-24', to: clock.now().toISOString().slice(0, 10), domains, words: '' } })
export async function link(domains: string[]): Promise<CampaignView> {
  await call('outreach.sent.link', { choices: (await look(domains)).filter((f) => f.state !== 'linked').map((f) => ({ key: f.key, companyId: f.companyId, companyName: f.to, group: 'first', offerVersion: null })) })
  return view()
}
/** Letters to the first `n` people, linked, with the mailbox connected. */
export async function linked(n: number): Promise<{ letters: FakeMessage[]; ids: string[] }> {
  const some = NAMES.slice(0, n).map((x) => x.toLowerCase()), letters = some.map((x, i) => sent(`person@${x}.test`, { at: new Date(Date.parse(SENT_AT) + i * 1000).toISOString() }))
  await connect()
  return { letters, ids: (await link(some.map((x) => `${x}.test`))).companies.map((c) => c.id) }
}
export const make = async (productId: string, title = 'Pilot'): Promise<CampaignRef> => ({ productId, campaignId: ((await at({ productId }, 'outreach.create', { input: { title, question: 'Will an agency give a task?', decision: 'Whether to go on', criterion: { event: 'task_and_meeting', threshold: 1, windowDays: 14 } } })) as CampaignView).campaign.id })
export const nameIn = (prompt: string): string => NAMES.find((n) => prompt.includes(`${n} Studio`))!
export function writers(): void {
  t.engine.on('outreach.letters', (task) => { const name = nameIn(task.prompt); return JSON.stringify({ subject: `A prototype for ${name} Studio`, body: BODY(name), facts: SAYS(name).map((text, i) => ({ text, source: i === 0 ? `https://${name.toLowerCase()}.test/work` : 'offer' })), reasons: { useful: 'KEEPNOTE', now: 'n', never: 'v', ask: 'a' } }) })
  t.engine.on('outreach.tone', (task) => { const name = nameIn(task.prompt); return JSON.stringify({ subject: `A prototype for ${name} Studio`, body: BODY(name, 'Dear team,'), statements: SAYS(name).map((text, index) => ({ index, text })) }) })
}
/** Letters to the first `n` companies, written and approved, with drafts allowed. */
export async function prepared(n: number): Promise<Letter[]> {
  writers()
  await connect()
  await call('outreach.mailbox.drafts', { enabled: true })
  await call('outreach.offer', { input: { promise: 'One function', action: 'Name the meeting', test: 'One function on invented data, free of charge', internal: 'KEEPNOTE the floor' } })
  await call('outreach.brand', { input: { signature: 'Boris', sender: ME, site: 'https://studio.test', postal: POSTAL } })
  const ids: string[] = []
  for (const [i, name] of NAMES.slice(0, n).entries()) {
    const domain = `${name.toLowerCase()}.test`
    let v: CampaignView = await call('outreach.company.save', { id: null, input: { name: `${name} Studio`, domain, signal: `The selector number ${i} that ${name} Studio built`, signalUrl: `https://${domain}/work`, feature: `One function of ${name}` } })
    const { id } = v.companies.at(-1)!
    v = await call('outreach.contact.save', { companyId: id, input: { name: '', role: '', email: `person@${domain}`, kind: 'shared', source: `https://${domain}/team` } })
    await call('outreach.contact', { companyId: id, contactId: v.companies.at(-1)!.contactId, action: 'confirm' })
    ids.push(id)
  }
  const { letters } = await run('outreach.letters.write', { companyIds: ids })
  return ((await call('outreach.letters.approve', { letterIds: letters.map((l) => l.id) })) as CampaignView).letters
}
export const last = (l: Letter): Letter['versions'][number] => l.versions.at(-1)!
export const plan = (letterIds: string[]): Promise<DraftPlanRow[]> => call('outreach.drafts.plan', { letterIds })
export const label = (id: string, labels: string[], more: object = {}): Promise<CampaignView> => call('outreach.event.label', { id, input: { kind: 'human', labels, returnAt: null, ...more } })

export async function startCampaign(): Promise<void> {
  freshMail()
  dir = mkdtempSync(join(tmpdir(), 'ppd-outreach-'))
  boot()
  workWith(await make(seedProduct(t.core, { name: 'FairBuild' })))
}
