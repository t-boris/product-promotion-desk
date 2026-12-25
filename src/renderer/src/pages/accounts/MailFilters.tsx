import { useEffect, useMemo, useState } from 'react'
import type { Account, Id, Mailbox, PlatformInfo } from '../../../../shared/types'
import { Button, Field } from '../../ui'
import { platformLabel } from '../channels/model'

/** What narrows the mail, and the question for the core that follows from it. An account the owner came from is taken once and handed back. */
export function useMailFilters(initialAccountId: Id | null, onClearInitialAccount?: () => void) {
  const [accountId, setAccountId] = useState<Id | null>(initialAccountId)
  const [platform, setPlatform] = useState<string | null>(null)
  const [mailboxId, setMailboxId] = useState<Id | null>(null)
  const [unreadOnly, setUnreadOnly] = useState(false)

  useEffect(() => {
    if (initialAccountId) {
      setAccountId(initialAccountId)
      onClearInitialAccount?.()
    }
  }, [initialAccountId])

  const query = useMemo(
    () => ({
      ...(accountId ? { accountId } : {}),
      ...(platform ? { platform } : {}),
      ...(mailboxId ? { mailboxId } : {}),
      unreadOnly
    }),
    [accountId, platform, mailboxId, unreadOnly]
  )
  const narrowed = Boolean(unreadOnly || accountId || platform || mailboxId)
  return { accountId, setAccountId, platform, setPlatform, mailboxId, setMailboxId, unreadOnly, setUnreadOnly, query, narrowed }
}
export type MailFilterState = ReturnType<typeof useMailFilters>

export function MailFilters({
  filters,
  accounts,
  mailboxes,
  platforms,
  sync
}: {
  filters: MailFilterState
  accounts: Account[]
  mailboxes: Mailbox[]
  platforms: PlatformInfo[]
  sync: { busy: boolean; possible: boolean; run: () => void }
}) {
  const platformsInUse = [...new Set(accounts.map((a) => a.platform))]
  return (
    <div className="toolbar" style={{ flexWrap: 'wrap', gap: 'var(--space-2)', alignItems: 'flex-end' }}>
      <FilterSelect label="Account" all="All accounts" value={filters.accountId} options={accounts.map((a) => ({ value: a.id, label: a.label }))} onChange={filters.setAccountId} testId="mail-filter-account" />
      <FilterSelect label="Platform" all="All platforms" value={filters.platform} options={platformsInUse.map((p) => ({ value: p, label: platformLabel(p, platforms) }))} onChange={filters.setPlatform} testId="mail-filter-platform" />
      {mailboxes.length > 1 && (
        <FilterSelect label="Mailbox" all="All mailboxes" value={filters.mailboxId} options={mailboxes.map((m) => ({ value: m.id, label: m.address }))} onChange={filters.setMailboxId} testId="mail-filter-mailbox" />
      )}
      <label style={{ display: 'inline-flex', alignItems: 'center', gap: 'var(--space-1)', height: 32, padding: '0 var(--space-1)' }}>
        <input type="checkbox" checked={filters.unreadOnly} onChange={(e) => filters.setUnreadOnly(e.target.checked)} data-testid="mail-filter-unread" />
        <span>Unread only</span>
      </label>
      <Button variant="secondary" onClick={sync.run} disabled={sync.busy || !sync.possible} data-testid="mail-sync-all">
        {sync.busy ? 'Syncing…' : 'Sync mail'}
      </Button>
    </div>
  )
}

/** A dropdown whose first choice narrows nothing. */
function FilterSelect({
  label,
  all,
  value,
  options,
  onChange,
  testId
}: {
  label: string
  all: string
  value: string | null
  options: { value: string; label: string }[]
  onChange: (value: string | null) => void
  testId: string
}) {
  return (
    <Field label={label}>
      <select className="input" value={value ?? ''} onChange={(e) => onChange(e.target.value || null)} data-testid={testId}>
        <option value="">{all}</option>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </Field>
  )
}
