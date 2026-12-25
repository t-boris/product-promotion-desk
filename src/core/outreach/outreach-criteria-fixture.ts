// Shared set-up of outreach-criteria*.test.ts: a campaign with a site to look at, and the AI’s answers. Not imported by production code.
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { CampaignRef, CampaignView, SentCandidate } from '../../shared/outreach'
import { AiError } from '../ports'
import { seedProduct } from '../pipeline/scheduler-seed'
import type { SiteProbe } from './site'
import { at, call, connect, freshMail, ME, run, startCore, t, view, workWith } from './outreach-fixture'

export const BODY = 'Hello,\n\nI looked at the selector you built and can build a prototype of one function for your next meeting, free of charge.\n\nWhich meeting comes next?'
/** The eight agencies of the first campaign as the study names them (SRC-003); the addresses are invented. */
export const EIGHT = ['EchoSurge', 'Second Agency', 'Revel', 'Sun City Marketing', 'Creoa', 'WebologyWORX', 'FUZE', 'Matt Deo Creative'].map((name) => ({ name, domain: `${name.toLowerCase().replace(/\W/g, '')}.test` }))

export let dir: string, probe: SiteProbe
export const pages = new Map<string, { status?: number; finalUrl?: string; html: string }>()
export const dns = { records: async (_name: string, _type: string): Promise<string[]> => [] }
export async function link(domains: string[], names: Record<string, string> = {}, first = 3): Promise<CampaignView> {
  const found: SentCandidate[] = await call('outreach.sent.find', { input: { from: '2026-12-24', to: '2026-12-26', domains, words: '' } })
  await call('outreach.sent.link', { choices: found.filter((f) => f.state !== 'linked').map((f, i) => ({ key: f.key, companyId: f.companyId, companyName: names[f.to] ?? f.to, group: i < first ? 'first' : 'reserve', offerVersion: null })) })
  return view()
}
export const make = async (productId: string, title = 'Pilot', more: object = {}): Promise<CampaignRef> => ({ productId, campaignId: ((await at({ productId }, 'outreach.create', { input: { title, question: 'Will an agency give a task?', decision: 'Whether to go on', ...more } })) as CampaignView).campaign.id })
export const add = async (input: object): Promise<string> => ((await call('outreach.company.save', { id: null, input })) as CampaignView).companies.at(-1)!.id
export const person = (companyId: string, email: string, more: object = {}): Promise<CampaignView> => call('outreach.contact.save', { companyId, input: { name: '', role: '', email, kind: 'personal', source: 'https://alpha.test/team', ...more } })
export const finding = (more: object): object => ({ url: 'https://forum.test/a', title: 'A', sourceType: 'discussion', summary: 'A story.', facts: ['unknown'], stance: 'unclear', read: 'full', ...more })
export const finds = (...list: object[]): void => void t.engine.on('outreach.search', () => JSON.stringify({ findings: list.map(finding) }))
export const plans = (...directions: string[]): void => void t.engine.on('outreach.plan', () => JSON.stringify({ queries: directions.map((direction, i) => ({ direction, question: `Who pays for ${direction}?`, query: `query ${i}`, sourceTypes: ['discussion', 'job'] })) }))
export const writes = (body = BODY): void => {
  t.engine.on('outreach.letters', () => JSON.stringify({ subject: 'A prototype', body, facts: [], reasons: {} }))
  t.engine.on('outreach.tone', () => JSON.stringify({ subject: 'A prototype', body, statements: [] }))
}
/** A search that is under way until it is cut off, as the engine cuts off its work when it is told to stop. */
export function endless(): () => void {
  let cut = (_: Error): void => undefined
  t.engine.on('outreach.search', () => new Promise<string>((_, fail) => { cut = fail }) as never)
  return () => cut(new AiError('cancelled', 'cancelled'))
}
/** One approved letter to Alpha; with `drafts` it may be written into the mailbox. */
export async function letter(): Promise<{ id: string; company: string }> {
  writes()
  await connect()
  await call('outreach.offer', { input: { promise: 'A prototype', action: 'Name the meeting' } })
  await call('outreach.brand', { input: { signature: 'Boris', sender: ME, site: 'https://studio.test', postal: '100 Example Street' } })
  const company = await add({ name: 'Alpha Studio', domain: 'alpha.test' })
  const v = await person(company, 'ann@alpha.test')
  await call('outreach.contact', { companyId: company, contactId: v.companies.at(-1)!.contactId, action: 'confirm' })
  const { id } = (await run('outreach.letters.write', { companyIds: [company] })).letters[0]!
  await call('outreach.letters.approve', { letterIds: [id] })
  await call('outreach.mailbox.drafts', { enabled: true })
  return { id, company }
}

export async function startCampaign(): Promise<void> {
  freshMail()
  pages.clear()
  dns.records = async () => []
  probe = { open: async (url) => { const page = pages.get(url); if (!page) throw new Error('does not open'); return { status: page.status ?? 200, finalUrl: page.finalUrl ?? url, html: page.html } }, records: (name, type) => dns.records(name, type) }
  dir = mkdtempSync(join(tmpdir(), 'ppd-outreach-'))
  startCore({ siteProbe: probe, dbPath: join(dir, 'ppd.sqlite'), dataDir: dir })
  workWith(await make(seedProduct(t.core, { name: 'FairBuild' })))
}
