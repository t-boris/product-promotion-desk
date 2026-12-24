import { createContext, useContext, useState, type ReactNode } from 'react'
import type { ApiArgs, ApiMethod } from '../../../../shared/api'
import type { CampaignRef, CampaignView, Company } from '../../../../shared/outreach'
import { getLocaleTag } from '../../i18n'
import { call, useAction } from '../../hooks'
import { Button, Field, useOpenForm } from '../../ui'
import { AddressLink } from '../AddressLink'

/** Everything a tab of a campaign works with: what is known, one way to change it, and whether it may be changed now. */
export interface Desk {
  view: CampaignView
  campaign: CampaignRef
  /** Does one thing and says whether it was done; the refusal is shown above the tabs. */
  run: <M extends ApiMethod>(method: M, args?: Omit<ApiArgs<M>, 'productId' | 'campaignId'>) => Promise<boolean>
  busy: boolean
  /** The campaign is closed: everything can be read, nothing changed. */
  locked: boolean
  /** Paused, closed or something is already running: no new work of the AI or of the mailbox. */
  idle: boolean
}
export const DeskContext = createContext<Desk | null>(null)
export function useDesk(): Desk {
  const desk = useContext(DeskContext)
  if (!desk) throw new Error('A tab of a campaign outside of a campaign')
  return desk
}

export function useRun(ref: CampaignRef): { run: Desk['run']; busy: boolean; error: string | null } {
  const [act, { busy, error }] = useAction(async (method: ApiMethod, args: object) => {
    await call(method, { ...args, ...ref } as never)
    return true
  })
  return { run: async (method, args) => (await act(method, args ?? {})) === true, busy, error }
}

export function nameOf(companies: Company[], id: string | null): string {
  return companies.find((c) => c.id === id)?.name ?? '—'
}

/** A moment in the calendar of the campaign, whose time zone is named once on the screen. */
export function moment(iso: string | null | undefined, timezone: string): string {
  if (!iso) return '—'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  // A day without an hour stays that day everywhere.
  if (iso.length === 10) return date.toLocaleDateString(getLocaleTag(), { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' })
  return date.toLocaleString(getLocaleTag(), { timeZone: timezone, day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}

export function Text({ label, value, onChange, hint, rows, type = 'text', placeholder, testId }: { label: string; value: string; onChange: (next: string) => void; hint?: string; rows?: number; type?: string; placeholder?: string; testId?: string }) {
  return (
    <Field label={label} hint={hint}>
      {rows ? (
        <textarea className="input" rows={rows} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} data-testid={testId} />
      ) : (
        <input className="input" type={type} value={value} placeholder={placeholder} autoComplete="off" onChange={(e) => onChange(e.target.value)} data-testid={testId} />
      )}
    </Field>
  )
}
export function Choice<T extends string>({ label, value, onChange, options, hint, own, testId }: { label: string; value: T; onChange: (next: T) => void; options: readonly (readonly [T, string])[]; hint?: string; /** The options are the owner's own words. */ own?: boolean; testId?: string }) {
  return (
    <Field label={label} hint={hint}>
      <select className="input" value={value} onChange={(e) => onChange(e.target.value as T)} data-testid={testId}>
        {options.map(([id, text]) => <option key={id} value={id} translate={own ? 'no' : undefined}>{text}</option>)}
      </select>
    </Field>
  )
}
export const entries = <K extends string>(labels: Record<K, string>): (readonly [K, string])[] => Object.entries(labels) as [K, string][]

/** A form opened by a button and closed when it was saved. What is typed is kept while it is open. */
export function FormBox({ onSubmit, onCancel, saveLabel = 'Save', disabled, children, testId }: { onSubmit: () => Promise<boolean>; onCancel: () => void; saveLabel?: string; disabled?: boolean; children: ReactNode; testId?: string }) {
  const variant = useOpenForm()
  const [saving, setSaving] = useState(false)
  return (
    <form
      className="outreach-form"
      data-testid={testId}
      onSubmit={(event) => {
        event.preventDefault()
        if (saving || disabled) return
        setSaving(true)
        void onSubmit().then((done) => { setSaving(false); if (done) onCancel() })
      }}
    >
      {children}
      <div className="row outreach-form-actions">
        <Button onClick={onCancel}>Cancel</Button>
        <Button type="submit" variant={variant} disabled={saving || disabled} data-testid={testId && `${testId}-save`}>{saveLabel}</Button>
      </div>
    </form>
  )
}

/** One fact of a card: its name, and the owner's or the AI's own words, which are never translated. */
export function Fact({ label, children, own = true }: { label: string; children: ReactNode; own?: boolean }) {
  const empty = children === '' || children === null || children === undefined
  return (
    <>
      <dt>{label}</dt>
      <dd>{empty ? <span className="muted">Not known</span> : own ? <span translate="no">{children}</span> : children}</dd>
    </>
  )
}

/** A table; `own` says that its head holds the owner's words, not those of the interface. */
export function Table({ label, head, own, children, testId }: { label: string; head: string[]; own?: boolean; children: ReactNode; testId?: string }) {
  return (
    <div className="outreach-table-wrap" tabIndex={0} role="region" aria-label={label}>
      <table className="table outreach-table" data-testid={testId}>
        <thead translate={own ? 'no' : undefined}><tr>{head.map((h) => <th key={h}>{h}</th>)}</tr></thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  )
}

export function Note({ tone, children, actions, testId }: { tone?: 'warn' | 'good'; children: ReactNode; actions?: ReactNode; testId?: string }) {
  return (
    <div className={`note${tone ? ` ${tone}` : ''}`} role="status" data-testid={testId}>
      <div>{children}</div>
      {actions && <div className="row outreach-note-actions">{actions}</div>}
    </div>
  )
}

/** The message in the web page of Gmail, opened in the account it is in. */
export const messageLink = (mailbox: string, gmailId: string | null): string | null => (gmailId && /^\d+$/.test(gmailId) && mailbox ? `https://mail.google.com/mail/?authuser=${encodeURIComponent(mailbox)}#all/${BigInt(gmailId).toString(16)}` : null)
export const gmailLink = (view: CampaignView, gmailId: string | null): string | null => messageLink(view.mailbox.connected, gmailId)
export function OutLink({ href, children }: { href: string; children: ReactNode }) {
  return <AddressLink url={href}>{children}</AddressLink>
}
