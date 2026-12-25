import { useState } from 'react'
import { PLAUSIBLE_HOST, VISIT_SOURCES, VISIT_SOURCE_LABEL, siteIdOf, visitRowName, type SiteVisitsView, type VisitSource } from '../../../../shared/site-visits'
import type { Product } from '../../../../shared/types'
import { call, useAction, useQuery } from '../../hooks'
import { Button, Card, ErrorNote, Field, Hint, formatTime } from '../../ui'

/**
 * Where the product's site is counted (DEC-073). "No analytics on the site" is the starting answer and a valid one: nothing is asked for and
 * a goal about visitors is simply not offered. With Plausible the application reads the visitors itself, read-only, with a key kept in the
 * vault. Google Analytics is noted as a fact about the product; the application does not read it.
 */
export function SiteVisitsCard({ product }: { product: Product }) {
  const visits = useQuery('visits.get', { productId: product.id }, ['products', 'results'])
  const view = visits.data
  if (!view) return visits.error ? <ErrorNote error={visits.error} /> : null
  return <Body key={`${view.source}|${view.siteId}|${view.host}`} product={product} view={view} />
}

interface VisitsDraft {
  source: VisitSource
  siteId: string
  /** The owner's own Plausible address; '' for Plausible's own. */
  host: string
  key: string
}

function differsFrom(view: SiteVisitsView, { source, siteId, host, key }: VisitsDraft): boolean {
  if (source !== view.source) return true
  return source === 'plausible' && (siteId.trim() !== view.siteId || (host.trim() || PLAUSIBLE_HOST) !== view.host || key.trim() !== '')
}

/** Plausible needs a site and a key, the saved one or a new one; the other answers need nothing. */
function isComplete(view: SiteVisitsView, { source, siteId, key }: VisitsDraft): boolean {
  return source !== 'plausible' || (siteId.trim() !== '' && (view.hasKey || key.trim() !== ''))
}

/** What the form starts from: the stored answer, with the site of the product where none is stored. The key is never shown again. */
const draftOf = (product: Product, view: SiteVisitsView): VisitsDraft => ({
  source: view.source,
  siteId: view.siteId || siteIdOf(product.websiteUrl),
  host: view.host === PLAUSIBLE_HOST ? '' : view.host,
  key: ''
})

function Body({ product, view }: { product: Product; view: SiteVisitsView }) {
  const [draft, setDraft] = useState<VisitsDraft>(() => draftOf(product, view))
  const change = (patch: Partial<VisitsDraft>): void => setDraft((current) => ({ ...current, ...patch }))
  const [save, saving] = useAction(async () => {
    await call('visits.setSource', { productId: product.id, ...draft })
    change({ key: '' })
  })
  const [read, reading] = useAction(() => call('visits.read', { productId: product.id }))
  const busy = saving.busy || reading.busy
  const changed = differsFrom(view, draft)
  const canSave = changed && isComplete(view, draft)
  return (
    <Card title="Site visits">
      <div className="stack" data-testid="site-visits">
        <SourceFields view={view} draft={draft} busy={busy} onChange={change} />
        <div className="row">
          <Button variant={changed ? 'primary' : undefined} onClick={() => void save()} disabled={busy || !canSave} data-testid="visits-save">
            {saving.busy ? 'Saving…' : 'Save'}
          </Button>
          {view.canRead && !changed && <ReadNow busy={busy} reading={reading.busy} onRead={() => void read()} />}
        </div>
        <ErrorNote error={saving.error ?? reading.error} />
        {view.canRead && <VisitNumbers view={view} refused={Boolean(reading.error)} />}
      </div>
    </Card>
  )
}

function ReadNow({ busy, reading, onRead }: { busy: boolean; reading: boolean; onRead: () => void }) {
  return (
    <Button onClick={onRead} disabled={busy} data-testid="visits-read">
      {reading ? 'Reading…' : 'Read now'}
    </Button>
  )
}

interface DraftFieldsProps {
  view: SiteVisitsView
  draft: VisitsDraft
  busy: boolean
  onChange: (patch: Partial<VisitsDraft>) => void
}

/** The choice of the analytics, and what the chosen one means or asks for. */
function SourceFields(props: DraftFieldsProps) {
  const { draft, busy, onChange } = props
  return (
    <>
      <Field label="Analytics on the product’s site">
        <select className="input" value={draft.source} onChange={(e) => onChange({ source: e.target.value as VisitSource })} disabled={busy} data-testid="visits-source">
          {VISIT_SOURCES.map((id) => (
            <option key={id} value={id}>
              {VISIT_SOURCE_LABEL[id]}
            </option>
          ))}
        </select>
      </Field>
      {draft.source === 'none' && <Hint>Nothing is needed. Without analytics the application cannot know who came to the site, so a goal about visitors is not offered; goals about posts, replies, likes and comments are.</Hint>}
      {draft.source === 'google' && <Hint>Noted. The application does not read Google Analytics, so a goal about visitors is not offered for this product.</Hint>}
      {draft.source === 'plausible' && <PlausibleFields {...props} />}
    </>
  )
}

function PlausibleFields({ view, draft, busy, onChange }: DraftFieldsProps) {
  return (
    <>
      <div className="goal-number-fields">
        <Field label="Site, as Plausible lists it" hint="Its domain, like example.com.">
          <input className="input" value={draft.siteId} onChange={(e) => onChange({ siteId: e.target.value })} disabled={busy} data-testid="visits-site" />
        </Field>
        <Field label="Stats API key" hint={view.hasKey ? 'A key is saved. Leave empty to keep it.' : 'In Plausible: account settings, API Keys, New API Key, Stats API.'}>
          <input className="input" type="password" value={draft.key} onChange={(e) => onChange({ key: e.target.value })} disabled={busy} autoComplete="off" data-testid="visits-key" />
        </Field>
        <Field label="Your own Plausible address (optional)" hint="Only when Plausible runs on your own server.">
          <input className="input" value={draft.host} onChange={(e) => onChange({ host: e.target.value })} disabled={busy} placeholder="https://…" data-testid="visits-host" />
        </Field>
      </div>
      <Hint>The key is kept in the vault of this Mac, used only to read numbers, and never shown again or given to the AI. Plausible offers the Stats API on its Business plan.</Hint>
    </>
  )
}

/** What was read last: the visitors, or that nothing was read yet, with the failure of the last reading. */
function VisitNumbers({ view, refused }: { view: SiteVisitsView; /** "Read now" was refused: that is said above, in place of the stored failure. */ refused: boolean }) {
  return (
    <div className="stack" data-testid="visits-numbers">
      {view.error && !refused && <Hint>The last reading failed: {view.error}</Hint>}
      {view.total === null ? <span className="muted">Not read yet. The application reads once a day, or press Read now.</span> : <Visitors view={view} />}
    </div>
  )
}

/** The visitors of the site, and which channel they came from. */
function Visitors({ view }: { view: SiteVisitsView }) {
  return (
    <>
      <span>
        <strong>{view.total}</strong> visitors in the last {view.days} days{view.readAt ? <span className="muted"> · read {formatTime(view.readAt)}</span> : null}
      </span>
      {view.rows.length > 0 ? (
        <ul className="campaigns">
          {view.rows.map((row) => (
            <li key={`${row.source}|${row.campaign}`}>
              {visitRowName(row)}: {row.visitors}
            </li>
          ))}
        </ul>
      ) : (
        <span className="muted">
          {view.tagged ? 'No visitor came by a tagged address in these days.' : 'To see which channel a visitor came from, turn on “Name the platform and the channel in that address” for this product: the application then tags the site’s address in each post.'}
        </span>
      )}
    </>
  )
}
