// The cleanup of a closed campaign (REQ-024, REQ-030, DEC-102, DEC-104, DEC-106). After 90 days everything that belongs to a single company goes:
// first the rows here, then a new copy goes to the cloud, then the older copies there, and the copies set aside in `left-behind/`. What was not
// reached is tried again and the owner sees that the cleanup is not finished. The figures of the whole campaign and who asked not to be written to stay.
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import Database from 'better-sqlite3'
import type { Aggregate, Cleanup, CampaignRef, Company, Order, Trial } from '../../shared/outreach'
import type { Id } from '../../shared/types'
import type { Core } from '../core'
import { LEFT_BEHIND_FOLDER } from '../cloud/local'
import { DATABASE_FILE } from '../cloud/restore'
import { parseJson, type Db } from '../db/database'
import type { DeskCopies } from '../services'
import { withoutNames } from './names'
import { newWatch, type CampaignData } from './store'

const PARTS = ['outreach_records', 'outreach_letters', 'outreach_sends', 'outreach_events', 'outreach_companies'] as const
const CLEANED_NOTE = 'cleaned-campaigns'
const doneNote = (computerId: string): string => `cleaned-by-${computerId}`
const RETRY_MS = 15 * 60_000

/** One campaign without its companies: the rows go, and what stays of the campaign itself is written anew. */
function purgeOne(db: Db, id: Id, aggregate: Aggregate | null): void {
  const row = db.prepare('SELECT data_json AS d FROM outreach_campaigns WHERE id = ?').get(id) as { d: string }
  const { title, question, criterion } = parseJson<CampaignData>(row.d, {} as CampaignData)
  // The name and the question stay to tell the campaigns apart; a company or a person named in them goes with the rest (DEC-104).
  const rows = <T>(sql: string): T[] => (db.prepare(sql).all(id) as { d: string }[]).map((r) => parseJson<T>(r.d, {} as T))
  const companies = rows<Company>('SELECT data_json AS d FROM outreach_companies WHERE campaign_id = ?').map((c) => ({ ...c, name: c.name ?? '', domain: c.domain ?? '', otherDomains: c.otherDomains ?? [], contacts: c.contacts ?? [] }))
  const clients = [...rows<Trial>("SELECT data_json AS d FROM outreach_records WHERE campaign_id = ? AND kind = 'trial'").map((t) => t.project), ...rows<Order>("SELECT data_json AS d FROM outreach_records WHERE campaign_id = ? AND kind = 'order'").flatMap((o) => [o.payer, o.project])].filter(Boolean)
  const clean = withoutNames({ companies, people: [], clients })
  const retrospective = Boolean(criterion) && (criterion!.afterSending || db.prepare('SELECT 1 FROM outreach_sends WHERE campaign_id = ? AND sent_at < ? LIMIT 1').get(id, criterion!.setAt) !== undefined)
  db.prepare('UPDATE outreach_no_contact SET event_id = NULL WHERE event_id IN (SELECT id FROM outreach_events WHERE campaign_id = ?)').run(id)
  for (const table of PARTS) db.prepare(`DELETE FROM ${table} WHERE campaign_id = ?`).run(id)
  const kept: CampaignData = {
    title: clean(title ?? ''), question: clean(question ?? ''), criterion: criterion && { ...criterion, success: '', weak: '', insufficient: '', afterSending: retrospective }, decision: '', geography: '', researchLanguage: '', letterLanguage: '', companyType: '', buyerRole: '', trigger: '',
    research: null, researchHistory: [], researchKept: null, watch: newWatch(), aggregate
  }
  db.prepare("UPDATE outreach_campaigns SET state = 'cleaned', data_json = ? WHERE id = ?").run(JSON.stringify(kept), id)
}

/** Deletes what belongs to single companies in one database and rewrites the file, so nothing of it stays in unused pages. */
export function purge(db: Db, campaigns: { id: Id; aggregate: Aggregate | null }[]): number {
  const known = campaigns.filter(({ id }) => (db.prepare("SELECT state FROM outreach_campaigns WHERE id = ?").get(id) as { state: string } | undefined)?.state !== undefined)
    .filter(({ id }) => (db.prepare('SELECT state FROM outreach_campaigns WHERE id = ?').get(id) as { state: string }).state !== 'cleaned')
  if (known.length === 0) return 0
  db.pragma('secure_delete = ON')
  db.transaction(() => {
    for (const { id, aggregate } of known) purgeOne(db, id, aggregate)
  })()
  db.exec('VACUUM')
  db.pragma('wal_checkpoint(TRUNCATE)')
  return known.length
}

interface Row { campaign_id: Id; started_at: string; cloud_at: string | null; computers_json: string; error: string | null; finished_at: string | null }
/** How far the cleanup of one campaign came outside this database; `waiting` are the computers that did not answer yet. */
interface Reached { row: Row; cloudAt: string | null; waiting: string[]; error: string | null }

export class OutreachCleanup {
  private running: Promise<void> | null = null
  private triedAt = -Infinity

  constructor(private readonly core: Core, private readonly aggregate: (ref: CampaignRef) => Aggregate) {
    this.remember()
  }

  /** This computer has the database: it is one of the places a later cleanup has to reach. */
  private remember(): void {
    const { cloud } = this.core
    if (!cloud) return
    const signedIn = cloud.folder.state().email !== null ? 1 : 0
    this.core.db.prepare('INSERT INTO outreach_computers (id, name, cloud, last_at) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET name = excluded.name, cloud = MAX(cloud, excluded.cloud), last_at = excluded.last_at')
      .run(cloud.identity.id, cloud.identity.name, signedIn, this.core.clock.now().toISOString())
  }

  /**
   * Deletes here what is overdue. It runs before anything of the work with companies is shown or any mail is read, also after a copy of the
   * database was restored, so nothing past its 90 days comes back.
   */
  overdue(): void {
    const { db, clock } = this.core
    const now = clock.now().toISOString()
    const due = db.prepare("SELECT id, product_id AS productId, created_at AS createdAt FROM outreach_campaigns WHERE state = 'closed' AND cleanup_at <= ?").all(now) as { id: Id; productId: Id; createdAt: string }[]
    if (due.length === 0) return
    const self = this.core.cloud?.identity.id
    const cleaned = due.map((c) => ({ ...c, aggregate: this.aggregate({ productId: c.productId, campaignId: c.id }) }))
    // Written before the deletion: a closure of the application in between leaves a cleanup that goes on, never a campaign that looks finished.
    for (const c of cleaned) {
      const others = (db.prepare('SELECT id FROM outreach_computers WHERE id IS NOT ? AND last_at >= ?').all(self ?? null, c.createdAt) as { id: string }[]).map((r) => r.id)
      db.prepare('INSERT OR IGNORE INTO outreach_cleanups (campaign_id, started_at, computers_json) VALUES (?, ?, ?)').run(c.id, now, JSON.stringify(others))
    }
    purge(db, cleaned)
    this.triedAt = -Infinity
    this.core.log.info('outreach', `Cleanup: the data of single companies was deleted here for ${due.length} closed campaign(s).`)
    this.core.events.changed('outreach')
  }

  /** The copies in `left-behind/` are cleaned, not removed: the other work in them stays. False when one could not be opened. */
  private cleanAside(ids: Id[]): boolean {
    const root = join(this.core.dataDir, LEFT_BEHIND_FOLDER)
    if (!existsSync(root)) return true
    let all = true
    for (const entry of readdirSync(root, { withFileTypes: true })) {
      const file = join(root, entry.name, DATABASE_FILE)
      if (!entry.isDirectory() || !existsSync(file)) continue
      let db: Db | null = null
      try {
        db = new Database(file)
        db.function('research_privacy_redaction_allowed', () => 0)
        db.pragma('foreign_keys = ON')
        if (!db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'outreach_campaigns'").get()) continue
        const now = this.core.clock.now().toISOString()
        const overdue = (db.prepare("SELECT id FROM outreach_campaigns WHERE state = 'closed' AND cleanup_at <= ?").all(now) as { id: Id }[]).map((r) => r.id)
        purge(db, [...new Set([...ids, ...overdue])].map((id) => ({ id, aggregate: null })))
      } catch {
        all = false
      } finally {
        db?.close()
      }
    }
    return all
  }

  private rows(): Row[] { return this.core.db.prepare('SELECT * FROM outreach_cleanups').all() as Row[] }

  run(force = false): Promise<void> {
    this.overdue()
    const nowMs = this.core.clock.now().getTime()
    if (!force && nowMs - this.triedAt < RETRY_MS && nowMs >= this.triedAt) return this.running ?? Promise.resolve()
    this.triedAt = nowMs
    this.running ??= this.finish().finally(() => { this.running = null })
    return this.running
  }

  private async finish(): Promise<void> {
    const copies = this.core.services.desk?.copies
    const role = copies?.role() ?? 'off'
    this.remember()
    if (copies && role === 'away') return this.finishAway(copies)
    const rows = this.rows(), cleaned = rows.map((r) => r.campaign_id)
    const reached: Reached[] = []
    for (const row of rows.filter((r) => r.finished_at === null)) reached.push(await this.reachCloud(row, cleaned, role === 'holder' ? copies : undefined))
    // The copies set aside come after the cloud (REQ-030), and are cleaned also when it could not be reached. One set aside later (another computer
    // took over) may hold a campaign that was cleaned long ago, so every cleaned one is looked for.
    const aside = this.cleanAside(cleaned)
    this.asideFailed = !aside
    for (const one of reached) this.record(one, aside)
    if (reached.length > 0) this.core.events.changed('outreach')
  }
  /** Goes on with the cloud for one campaign. What was reached before a failure stays reached. `copies` is there only on the computer that holds the work. */
  private async reachCloud(row: Row, cleaned: Id[], copies: DeskCopies | undefined): Promise<Reached> {
    const reached: Reached = { row, cloudAt: row.cloud_at, waiting: parseJson<string[]>(row.computers_json, []), error: null }
    try {
      if (copies) await this.replaceCopies(copies, reached, cleaned)
      else if (reached.cloudAt === null && !this.cloudUsed()) reached.cloudAt = 'none'
    } catch {
      reached.error = 'The cloud could not be reached.'
    }
    return reached
  }
  /** Puts the cleaned copy in place of the older ones, tells the other computers what was cleaned and sees which of them did the same. */
  private async replaceCopies(copies: DeskCopies, reached: Reached, cleaned: Id[]): Promise<void> {
    if (reached.cloudAt === null && (await copies.replace())) reached.cloudAt = this.core.clock.now().toISOString()
    if (reached.cloudAt === null) {
      reached.error = 'The cleaned copy could not be saved to the cloud.'
      return
    }
    await copies.leaveNote(CLEANED_NOTE, cleaned)
    const still: string[] = []
    for (const id of reached.waiting) if (id !== copies.computer().id && !(await this.reached(copies, id, reached.row.campaign_id))) still.push(id)
    reached.waiting = still
  }
  private record({ row, cloudAt, waiting, error }: Reached, aside: boolean): void {
    const finished = aside && cloudAt !== null && waiting.length === 0
    this.core.db.prepare('UPDATE outreach_cleanups SET cloud_at = ?, computers_json = ?, error = ?, finished_at = ? WHERE campaign_id = ?')
      .run(cloudAt, JSON.stringify(waiting), aside ? error : 'A set-aside copy of the database could not be opened.', finished ? this.core.clock.now().toISOString() : null, row.campaign_id)
    if (finished) this.core.log.info('outreach', 'Cleanup: every copy of the campaign was cleaned.')
  }
  private asideFailed = false

  private async reached(copies: DeskCopies, computerId: string, campaignId: Id): Promise<boolean> {
    const note = await copies.note(doneNote(computerId))
    return Array.isArray(note) && note.includes(campaignId)
  }

  /** On a computer that does not hold the work: its own old copies are cleaned of what was cleaned elsewhere, and it says so. */
  private async finishAway(copies: DeskCopies): Promise<void> {
    const note = await copies.note(CLEANED_NOTE)
    const ids = Array.isArray(note) ? note.filter((id): id is string => typeof id === 'string') : []
    purge(this.core.db, ids.map((id) => ({ id, aggregate: null })))
    if (this.cleanAside(ids) && ids.length) await copies.leaveNote(doneNote(copies.computer().id), ids)
  }

  private cloudUsed(): boolean {
    return this.core.db.prepare('SELECT 1 FROM outreach_computers WHERE cloud = 1 LIMIT 1').get() !== undefined
  }

  /** The owner says a computer is gone for good: nothing waits for it any more. */
  forgetComputer(computerId: string): void {
    for (const row of this.rows()) this.core.db.prepare('UPDATE outreach_cleanups SET computers_json = ? WHERE campaign_id = ?').run(JSON.stringify(parseJson<string[]>(row.computers_json, []).filter((id) => id !== computerId)), row.campaign_id)
    this.core.db.prepare('DELETE FROM outreach_computers WHERE id = ?').run(computerId)
  }

  of(campaignId: Id, dueAt: string | null): Cleanup | null {
    const row = this.core.db.prepare('SELECT * FROM outreach_cleanups WHERE campaign_id = ?').get(campaignId) as Row | undefined
    if (!row || !dueAt) return null
    const names = new Map((this.core.db.prepare('SELECT id, name FROM outreach_computers').all() as { id: string; name: string }[]).map((c) => [c.id, c.name]))
    const role = this.core.services.desk?.copies?.role() ?? 'off'
    return {
      dueAt, local: true, aside: !this.asideFailed,
      cloud: row.cloud_at === 'none' ? 'none' : row.cloud_at ? 'done' : role === 'off' ? (this.cloudUsed() ? 'signed_out' : 'none') : 'waiting',
      computers: parseJson<string[]>(row.computers_json, []).map((id) => ({ id, name: names.get(id) ?? 'Mac' })),
      finishedAt: row.finished_at, error: row.error
    }
  }
}
