// The rows of the work with companies. Every read and write of a campaign goes through its product, so an id of another product finds nothing
// (REQ-024). What a record holds is JSON of the shared types; what must be unique or go away together is a column.
import type {
  Brand, Campaign, CampaignBrief, CampaignRef, CampaignState, Company, Criterion, Draft, Kept, Letter, LetterFact, LetterVersion, MailEvent, MailboxView, NoContact, RecordData, RecordKind, ResearchBasis, Send, Watch, Aggregate, NextStep
} from '../../shared/outreach'
import { EMPTY_BRAND } from '../../shared/outreach'
import { ApiError } from '../../shared/api'
import type { Id } from '../../shared/types'
import type { Core } from '../core'
import { newId, parseJson } from '../db/database'

export interface CampaignData extends CampaignBrief {
  research: ResearchBasis | null
  researchHistory?: ResearchBasis[]
  /** The version of the study the owner chose to stay with, or null. */
  researchKept: string | null
  criterion: Criterion | null
  watch: Watch
  aggregate: Aggregate | null
  /** Shown in the list when the campaign is cleaned; kept nowhere else. */
  lastNext?: NextStep
}
export interface MailboxData {
  state: MailboxView['state']
  expected: string
  connected: string
  alias: string
  drafts: boolean
  missing: string[]
  error: string | null
  since: string | null
  /** The access error the owner was told of; one unresolved error is told once. */
  told?: string | null
}
const NO_MAILBOX: MailboxData = { state: 'none', expected: '', connected: '', alias: '', drafts: false, missing: [], error: null, since: null }

export interface LetterData {
  versions: LetterVersion[]
  facts: LetterFact[]
  reasons: Letter['reasons']
  replyTo?: Id | null
}
/** The draft as the program remembers it: the message it looks for, and the one it still has to take away. */
export interface DraftData extends Draft {
  messageId: string
  threadId: string | null
  mailbox: string
  /** The exact text last seen in Gmail and known to be this program's. */
  savedText: string
  savedSubject: string
  /** The Message-ID of the draft this one replaces, until it is gone. */
  replaces: string | null
}
export type StoredLetter = Omit<Letter, 'problems' | 'draft'> & { draft: DraftData | null; replyTo: Id | null }

const DEFAULT_WATCH: Watch = {
  enabled: false, external: false, intervalHours: 2, timezone: 'America/Chicago', checkedTo: null, checkedFrom: null, lastAttemptAt: null, lastSuccessAt: null, nextAt: null, error: null, failures: 0,
  remind: false, remindDays: 4, daysOff: []
}
export const newWatch = (timezone?: string): Watch => ({ ...DEFAULT_WATCH, ...(timezone ? { timezone } : {}) })

interface CampaignSql { id: Id; product_id: Id; state: CampaignState; data_json: string; created_at: string; closed_at: string | null; cleanup_at: string | null }

export class OutreachStore {
  constructor(private readonly core: Core) {}
  private get db(): Core['db'] { return this.core.db }
  now(): string { return this.core.clock.now().toISOString() }

  // ── the product ──
  private productRow(productId: Id): { brand: Brand; mailbox: MailboxData } {
    const row = this.db.prepare('SELECT brand_json AS b, mailbox_json AS m FROM outreach_products WHERE product_id = ?').get(productId) as { b: string; m: string } | undefined
    return { brand: { ...EMPTY_BRAND, ...parseJson<Partial<Brand>>(row?.b, {}) }, mailbox: { ...NO_MAILBOX, ...parseJson<Partial<MailboxData>>(row?.m, {}) } }
  }
  brand(productId: Id): Brand { return this.productRow(productId).brand }
  mailbox(productId: Id): MailboxData { return this.productRow(productId).mailbox }
  private saveProduct(productId: Id, column: 'brand_json' | 'mailbox_json', value: unknown): void {
    this.db.prepare(`INSERT INTO outreach_products (product_id, ${column}) VALUES (?, ?) ON CONFLICT(product_id) DO UPDATE SET ${column} = excluded.${column}`).run(productId, JSON.stringify(value))
  }
  setBrand(productId: Id, brand: Brand): void { this.saveProduct(productId, 'brand_json', brand) }
  setMailbox(productId: Id, patch: Partial<MailboxData>): MailboxData {
    const next = { ...this.mailbox(productId), ...patch }
    this.saveProduct(productId, 'mailbox_json', next)
    return next
  }

  // ── campaigns ──
  private asCampaign(row: CampaignSql): Campaign & Pick<CampaignData, 'researchKept'> {
    const data = parseJson<CampaignData>(row.data_json, {} as CampaignData)
    return { ...data, watch: { ...DEFAULT_WATCH, ...data.watch }, id: row.id, productId: row.product_id, state: row.state, createdAt: row.created_at, closedAt: row.closed_at, cleanupAt: row.cleanup_at }
  }
  campaigns(productId: Id): (Campaign & Pick<CampaignData, 'researchKept'>)[] {
    return (this.db.prepare('SELECT * FROM outreach_campaigns WHERE product_id = ? ORDER BY created_at DESC').all(productId) as CampaignSql[]).map((row) => this.asCampaign(row))
  }
  everyActive(): Campaign[] {
    return (this.db.prepare("SELECT * FROM outreach_campaigns WHERE state = 'active' ORDER BY created_at").all() as CampaignSql[]).map((row) => this.asCampaign(row))
  }
  campaign(ref: CampaignRef): Campaign & Pick<CampaignData, 'researchKept'> {
    const row = this.db.prepare('SELECT * FROM outreach_campaigns WHERE id = ? AND product_id = ?').get(ref.campaignId, ref.productId) as CampaignSql | undefined
    if (!row) throw new ApiError('not_found', 'This campaign is not part of this product.')
    return this.asCampaign(row)
  }
  addCampaign(productId: Id, data: CampaignData): Id {
    const id = newId()
    this.db.prepare('INSERT INTO outreach_campaigns (id, product_id, data_json, created_at) VALUES (?, ?, ?, ?)').run(id, productId, JSON.stringify(data), this.now())
    return id
  }
  setCampaign(ref: CampaignRef, patch: Partial<CampaignData>): void {
    const row = this.db.prepare('SELECT data_json AS d FROM outreach_campaigns WHERE id = ? AND product_id = ?').get(ref.campaignId, ref.productId) as { d: string } | undefined
    if (!row) return
    this.db.prepare('UPDATE outreach_campaigns SET data_json = ? WHERE id = ?').run(JSON.stringify({ ...parseJson<object>(row.d, {}), ...patch }), ref.campaignId)
  }
  setWatch(ref: CampaignRef, patch: Partial<Watch>): void {
    this.setCampaign(ref, { watch: { ...this.campaign(ref).watch, ...patch } })
  }
  setState(ref: CampaignRef, state: CampaignState, closedAt: string | null, cleanupAt: string | null): void {
    this.db.prepare('UPDATE outreach_campaigns SET state = ?, closed_at = ?, cleanup_at = ? WHERE id = ? AND product_id = ?').run(state, closedAt, cleanupAt, ref.campaignId, ref.productId)
  }
  removeCampaign(ref: CampaignRef): void {
    this.db.prepare('DELETE FROM outreach_campaigns WHERE id = ? AND product_id = ?').run(ref.campaignId, ref.productId)
  }

  // ── companies ──
  companies(campaignId: Id): Company[] {
    return (this.db.prepare('SELECT id, data_json AS d, created_at AS c FROM outreach_companies WHERE campaign_id = ? ORDER BY created_at, rowid').all(campaignId) as { id: Id; d: string; c: string }[])
      .map((row) => ({ ...parseJson<Omit<Company, 'id' | 'createdAt'>>(row.d, {} as Company), id: row.id, createdAt: row.c }))
  }
  company(campaignId: Id, id: Id): Company {
    const found = this.companies(campaignId).find((c) => c.id === id)
    if (!found) throw new ApiError('not_found', 'This company is not part of the campaign.')
    return found
  }
  saveCompany(campaignId: Id, company: Omit<Company, 'id' | 'createdAt'> & { id?: Id; createdAt?: string }): Id {
    const { id = newId(), createdAt = this.now(), ...data } = company
    this.db.prepare('INSERT INTO outreach_companies (id, campaign_id, data_json, created_at) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET data_json = excluded.data_json').run(id, campaignId, JSON.stringify(data), createdAt)
    return id
  }
  removeCompany(campaignId: Id, id: Id): void {
    this.db.prepare('DELETE FROM outreach_companies WHERE id = ? AND campaign_id = ?').run(id, campaignId)
  }

  // ── records ──
  records<K extends RecordKind>(campaignId: Id, kind: K): Kept<K>[] {
    return (this.db.prepare('SELECT id, company_id AS companyId, data_json AS d, created_at AS createdAt FROM outreach_records WHERE campaign_id = ? AND kind = ? ORDER BY created_at, rowid').all(campaignId, kind) as { id: Id; companyId: Id | null; d: string; createdAt: string }[])
      .map(({ d, ...row }) => ({ ...parseJson<RecordData[K]>(d, {} as RecordData[K]), ...row }))
  }
  record<K extends RecordKind>(campaignId: Id, kind: K, id: Id): Kept<K> {
    const found = this.records(campaignId, kind).find((r) => r.id === id)
    if (!found) throw new ApiError('not_found', 'This record is no longer in the campaign.')
    return found
  }
  addRecord<K extends RecordKind>(campaignId: Id, kind: K, data: RecordData[K], companyId: Id | null = null): Id {
    const id = newId()
    this.db.prepare('INSERT INTO outreach_records (id, campaign_id, company_id, kind, data_json, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(id, campaignId, companyId, kind, JSON.stringify(data), this.now())
    return id
  }
  setRecord<K extends RecordKind>(campaignId: Id, kind: K, id: Id, patch: Partial<RecordData[K]>, companyId?: Id | null): void {
    const { id: _id, companyId: kept, createdAt: _at, ...data } = this.record(campaignId, kind, id)
    this.db.prepare('UPDATE outreach_records SET data_json = ?, company_id = ? WHERE id = ?').run(JSON.stringify({ ...data, ...patch }), companyId === undefined ? kept : companyId, id)
  }
  removeRecord(campaignId: Id, kind: RecordKind, id: Id): void {
    this.db.prepare('DELETE FROM outreach_records WHERE id = ? AND campaign_id = ? AND kind = ?').run(id, campaignId, kind)
  }

  // ── letters ──
  letters(campaignId: Id): StoredLetter[] {
    return (this.db.prepare('SELECT * FROM outreach_letters WHERE campaign_id = ? ORDER BY created_at, rowid').all(campaignId) as { id: Id; company_id: Id; contact_id: Id; kind: 'first' | 'reply'; data_json: string; draft_json: string | null }[])
      .map((row) => { const data = parseJson<LetterData>(row.data_json, {} as LetterData); return { ...data, replyTo: data.replyTo ?? null, id: row.id, companyId: row.company_id, contactId: row.contact_id, kind: row.kind, draft: parseJson<DraftData | null>(row.draft_json, null) } })
  }
  letter(campaignId: Id, id: Id): StoredLetter {
    const found = this.letters(campaignId).find((l) => l.id === id)
    if (!found) throw new ApiError('not_found', 'This letter is no longer in the campaign.')
    return found
  }
  addLetter(campaignId: Id, letter: { companyId: Id; contactId: Id; kind: 'first' | 'reply' }, data: LetterData): Id {
    const id = newId()
    this.db.prepare('INSERT INTO outreach_letters (id, campaign_id, company_id, contact_id, kind, data_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(id, campaignId, letter.companyId, letter.contactId, letter.kind, JSON.stringify(data), this.now())
    return id
  }
  setLetter(id: Id, data: LetterData): void {
    this.db.prepare('UPDATE outreach_letters SET data_json = ? WHERE id = ?').run(JSON.stringify(data), id)
  }
  setDraft(id: Id, draft: DraftData | null): void {
    this.db.prepare('UPDATE outreach_letters SET draft_json = ? WHERE id = ?').run(draft && JSON.stringify(draft), id)
  }
  removeLetter(campaignId: Id, id: Id): void {
    this.db.prepare('DELETE FROM outreach_letters WHERE id = ? AND campaign_id = ?').run(id, campaignId)
  }

  // ── sent and received ──
  sends(campaignId: Id): Send[] {
    return (this.db.prepare('SELECT id, company_id AS companyId, sent_at AS sentAt, data_json AS d FROM outreach_sends WHERE campaign_id = ? ORDER BY sent_at, rowid').all(campaignId) as { id: Id; companyId: Id; sentAt: string; d: string }[])
      .map(({ d, ...row }) => ({ ...parseJson<Send>(d, {} as Send), ...row }))
  }
  /** False when this message is linked to the campaign already: it stays one send. */
  addSend(campaignId: Id, key: string, send: Omit<Send, 'id'>): boolean {
    const { companyId, sentAt, ...data } = send
    return this.db.prepare('INSERT OR IGNORE INTO outreach_sends (id, campaign_id, company_id, message_key, sent_at, data_json) VALUES (?, ?, ?, ?, ?, ?)').run(newId(), campaignId, companyId, key, sentAt, JSON.stringify(data)).changes > 0
  }
  sendKeys(campaignId: Id): Set<string> {
    return new Set((this.db.prepare('SELECT message_key AS k FROM outreach_sends WHERE campaign_id = ?').all(campaignId) as { k: string }[]).map((r) => r.k))
  }
  removeSend(campaignId: Id, id: Id): void {
    this.db.prepare('DELETE FROM outreach_sends WHERE id = ? AND campaign_id = ?').run(id, campaignId)
  }
  events(campaignId: Id): (MailEvent & { notifiedAt: string | null })[] {
    return (this.db.prepare('SELECT id, company_id AS companyId, received_at AS receivedAt, data_json AS d, notified_at AS notifiedAt FROM outreach_events WHERE campaign_id = ? ORDER BY received_at DESC, rowid DESC').all(campaignId) as { id: Id; companyId: Id | null; receivedAt: string; d: string; notifiedAt: string | null }[])
      .map(({ d, ...row }) => ({ ...parseJson<MailEvent>(d, {} as MailEvent), ...row }))
  }
  event(campaignId: Id, id: Id): MailEvent & { notifiedAt: string | null } {
    const found = this.events(campaignId).find((e) => e.id === id)
    if (!found) throw new ApiError('not_found', 'This message is no longer in the campaign.')
    return found
  }
  /** The new event's id, or null when this message was read before. */
  addEvent(campaignId: Id, key: string, event: Omit<MailEvent, 'id'>): Id | null {
    const id = newId()
    const { companyId, receivedAt, ...data } = event
    return this.db.prepare('INSERT OR IGNORE INTO outreach_events (id, campaign_id, company_id, message_key, received_at, data_json) VALUES (?, ?, ?, ?, ?, ?)').run(id, campaignId, companyId, key, receivedAt, JSON.stringify(data)).changes ? id : null
  }
  setEvent(campaignId: Id, id: Id, patch: Partial<MailEvent>): void {
    const { id: _id, companyId, receivedAt: _at, notifiedAt: _told, ...data } = this.event(campaignId, id)
    const { companyId: moved, ...rest } = patch
    this.db.prepare('UPDATE outreach_events SET data_json = ?, company_id = ? WHERE id = ?').run(JSON.stringify({ ...data, ...rest }), moved === undefined ? companyId : moved, id)
  }
  told(id: Id): void {
    this.db.prepare('UPDATE outreach_events SET notified_at = ? WHERE id = ?').run(this.now(), id)
  }

  // ── who must not be written to ──
  noContact(productId: Id): (NoContact & { eventId: Id | null })[] {
    return this.db.prepare('SELECT id, address, event_id AS eventId, created_at AS createdAt FROM outreach_no_contact WHERE product_id = ? ORDER BY created_at').all(productId) as (NoContact & { eventId: Id | null })[]
  }
  blocked(productId: Id, address: string): boolean {
    const at = address.trim().toLowerCase()
    const domain = at.slice(at.lastIndexOf('@') + 1)
    return this.noContact(productId).some((n) => n.address === at || (n.address.startsWith('@') && (domain === n.address.slice(1) || domain.endsWith(`.${n.address.slice(1)}`))))
  }
  /** The owner's own word stands by itself: correcting a message later does not lift it. */
  addNoContact(productId: Id, address: string, eventId: Id | null): void {
    this.db.prepare(`INSERT INTO outreach_no_contact (id, product_id, address, event_id, created_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(product_id, address) DO ${eventId === null ? 'UPDATE SET event_id = NULL' : 'NOTHING'}`).run(newId(), productId, address.trim().toLowerCase(), eventId, this.now())
  }
  removeNoContact(productId: Id, where: { id: Id } | { eventId: Id }): void {
    if ('id' in where) this.db.prepare('DELETE FROM outreach_no_contact WHERE product_id = ? AND id = ?').run(productId, where.id)
    else this.db.prepare('DELETE FROM outreach_no_contact WHERE product_id = ? AND event_id = ?').run(productId, where.eventId)
  }
}
