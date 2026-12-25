// Shared set-up of outreach.test.ts and outreach-drafts.test.ts: one campaign and eight agencies. Not imported by production code.
import type { CampaignView, SentCandidate } from '../../shared/outreach'
import type { FakeMessage } from '../testing/fake-outreach-mail'
import { seedProduct } from '../pipeline/scheduler-seed'
import { call, freshMail, hearNotifications, mail, ME, PASSWORD, SENT_AT, startCore, t, workWith } from './outreach-fixture'

export const AGENCIES = ['Alpha', 'Bravo', 'Charlie', 'Delta', 'Echo', 'Foxtrot', 'Golf', 'Hotel'].map((name) => ({ name: `${name} Studio`, domain: `${name.toLowerCase()}.test`, person: `${name} Person`, email: `person@${name.toLowerCase()}.test` }))
export const BODY = (company: string, tone = ''): string => `Hello,\n\nI looked at the selector ${company} built for a tool maker. ${tone}It shows a main tool and a spare one, and a buyer can compare them.\n\nI can build a working prototype of one function for your next client presentation, free of charge.\n\nWhich meeting comes next?`

export let productId: string
export const connect = (input: object = {}): Promise<unknown> => call('outreach.mailbox.connect', { input: { expected: ME, account: ME, password: PASSWORD, alias: false, ...input } })
export const eightSent = (): FakeMessage[] => AGENCIES.map((a, i) => mail.put('sent', { from: ME, to: [a.email], toNames: [a.person], subject: `Prototype for ${a.name}`, at: new Date(Date.parse(SENT_AT) + i * 1000).toISOString(), text: BODY(a.name) }))
export const SEARCH = { from: '2026-12-24', to: '2026-12-24', domains: AGENCIES.map((a) => a.domain), words: '' }
export async function importEight(): Promise<FakeMessage[]> {
  const sent = eightSent()
  await connect()
  const found: SentCandidate[] = await call('outreach.sent.find', { input: SEARCH })
  await call('outreach.sent.link', { choices: found.map((f, i) => ({ key: f.key, companyId: null, companyName: AGENCIES[i]!.name, group: i < 3 ? 'first' : 'reserve', offerVersion: null })) })
  return sent
}

export async function startCampaign(): Promise<void> {
  freshMail()
  startCore()
  hearNotifications()
  productId = seedProduct(t.core, { name: 'FairBuild' })
  workWith({ productId, campaignId: '' })
  const made: CampaignView = await t.core.router.call('outreach.create', { productId, input: { title: 'Prototype for a meeting', question: 'Will an agency give a task?', decision: 'Whether to go on', criterion: { event: 'task_and_meeting', threshold: 1, windowDays: 14 } } })
  workWith({ productId, campaignId: made.campaign.id })
  await call('outreach.watch', { input: { timezone: 'America/Chicago' } })
}
