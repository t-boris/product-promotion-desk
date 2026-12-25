import { useEffect, useRef } from 'react'
import type { Account, PlatformInfo, Profile } from '../../../../shared/types'
import { Badge } from '../../ui'
import { OTHER_LOGINS, accountKey, accountRow, personaRow, profileKey, type AccountGroup, type RowTone } from './accounts-groups'

const dotClass = (tone: RowTone): string => (tone === '' ? 'dot' : `dot ${tone}`)

/**
 * The left pane of Accounts (DEC-037, phase C5): one list of every login, grouped by the person behind it. A profile is a row of its own
 * with its logins beneath it, one line each (the platform and where the sign-in stands); the logins that belong to no profile are listed
 * last under "Other logins". The list is a listbox: the owner moves through it with the arrow keys (the screen handles them) and the
 * selected row is the one shown beside it.
 */
export function AccountsList({
  groups,
  platforms,
  selectedKey,
  tabKey,
  onSelect
}: {
  groups: AccountGroup[]
  platforms: PlatformInfo[]
  /** The row shown as chosen; null while a form beside the list is open and no row is. */
  selectedKey: string | null
  /** The one row in the Tab order (roving tabindex): the chosen row, or the row that would be chosen while a form hides the choice. */
  tabKey: string | null
  onSelect: (key: string) => void
}) {
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const row = list.current?.querySelector<HTMLElement>('[aria-selected="true"]')
    if (!row) return
    if (list.current?.contains(document.activeElement)) row.focus()
    row.scrollIntoView({ block: 'nearest' })
  }, [selectedKey])
  const now = new Date()
  return (
    <div className="accounts-list" role="listbox" aria-label="Accounts" ref={list} data-testid="account-list">
      {groups.map((group) => (
        <GroupRows key={group.id} group={group} platforms={platforms} now={now} choice={{ selectedKey, tabKey, onSelect }} />
      ))}
    </div>
  )
}

/** Which row is chosen, which one the Tab key reaches, and what a press on a row does. */
interface RowChoice {
  selectedKey: string | null
  tabKey: string | null
  onSelect: (key: string) => void
}

/** A person with their logins beneath, or the logins of nobody. */
function GroupRows({ group, platforms, now, choice }: { group: AccountGroup; platforms: PlatformInfo[]; now: Date; choice: RowChoice }) {
  const { profile, accounts } = group
  return (
    <div className="accounts-group" role="group" aria-label={profile ? profile.label : OTHER_LOGINS} data-testid={`accounts-group-${profile?.id ?? 'other'}`}>
      {profile ? (
        <ProfileRow profile={profile} accounts={accounts.length} now={now} choice={choice} />
      ) : (
        <div className="accounts-group-head" aria-hidden="true">
          {OTHER_LOGINS}
        </div>
      )}
      {accounts.map((account) => (
        <LoginRow key={account.id} account={account} platforms={platforms} under={profile !== null} choice={choice} />
      ))}
    </div>
  )
}

function ProfileRow({ profile, accounts, now, choice }: { profile: Profile; accounts: number; now: Date; choice: RowChoice }) {
  const persona = personaRow(profile, accounts, now)
  const key = profileKey(profile.id)
  const selected = choice.selectedKey === key
  return (
    <button
      type="button"
      role="option"
      aria-selected={selected}
      tabIndex={choice.tabKey === key ? 0 : -1}
      className={`accounts-row persona${selected ? ' selected' : ''}`}
      onClick={() => choice.onSelect(key)}
      data-testid={`profile-row-${profile.id}`}
      data-state={persona.state}
    >
      <span className="accounts-row-top">
        <span className="accounts-row-title">{persona.title}</span>
        <Badge tone={profile.kind === 'business' ? 'info' : 'neutral'}>{profile.kind === 'business' ? 'Business' : 'Personal'}</Badge>
        {/* Only a proposal waiting for the owner is a tag; a new or an approved profile is a dot and its word. */}
        {persona.state === 'proposed' && <Badge tone="warn">Proposed</Badge>}
      </span>
      <span className="accounts-row-line">{persona.line}</span>
      <span className="accounts-row-line">
        {persona.accounts}
        {persona.state !== 'proposed' && (
          <>
            {' · '}
            <span className="dot-line">
              <span className={dotClass(persona.tone)} aria-hidden="true" />
              {persona.state === 'approved' ? 'Approved' : 'New'}
            </span>
          </>
        )}
      </span>
    </button>
  )
}

function LoginRow({ account, platforms, under, choice }: { account: Account; platforms: PlatformInfo[]; /** It stands beneath its person. */ under: boolean; choice: RowChoice }) {
  const row = accountRow(account, platforms)
  const key = accountKey(account.id)
  const selected = choice.selectedKey === key
  return (
    <button
      type="button"
      role="option"
      aria-selected={selected}
      tabIndex={choice.tabKey === key ? 0 : -1}
      className={`accounts-row login${under ? ' under' : ''}${selected ? ' selected' : ''}`}
      onClick={() => choice.onSelect(key)}
      data-testid={`account-row-${account.id}`}
    >
      <span className="accounts-row-title">{row.title}</span>
      <span className="accounts-row-line">
        <span className="dot-line">
          <span className={dotClass(row.tone)} aria-hidden="true" />
          {row.line}
        </span>
      </span>
    </button>
  )
}
