import { KIND_NOT_SAID } from '../../../../shared/connection-guide'
import { keyNameOf, type Mailbox, type PlatformInfo } from '../../../../shared/types'
import { Button, Field } from '../../ui'
import { viaOption } from './account-link'
import { platformAccessGuidance } from './AccountAccess'
import { profileChange, type AccountDraft, type AccountForm, type SignInThrough } from './create-account'
import { ROLE_NAME_LIMIT, ROLE_VOICE_LIMIT } from './RoleEditor'

interface FieldsProps {
  draft: AccountDraft
  onEdit: (change: Partial<AccountDraft>) => void
}

export function PlatformAndName({ draft, info, platforms, onEdit }: FieldsProps & { info: PlatformInfo | undefined; platforms: PlatformInfo[] }) {
  return (
    <div className="form-row">
      <Field label="Platform" hint={info?.note ?? 'The site this account is on. It cannot be changed later.'}>
        <select className="input" value={draft.platform} onChange={(e) => onEdit({ platform: e.target.value, viaId: '', kind: '' })} disabled={platforms.length === 0} data-testid="account-platform">
          <option value="">Choose a platform…</option>
          {platforms.map((p) => (
            <option key={p.connectorId} value={p.platform}>
              {p.label}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Name for this account" hint="Only for you, e.g. the brand account.">
        <input className="input" value={draft.label} onChange={(e) => onEdit({ label: e.target.value })} placeholder="Brand account" data-testid="account-label" />
      </Field>
    </div>
  )
}

/** For a platform that can be worked through its own API: that, or the account's browser. */
export function AccessField({ info, api, viaApi, onEdit }: { info: PlatformInfo; api: NonNullable<PlatformInfo['api']>; viaApi: boolean; onEdit: FieldsProps['onEdit'] }) {
  const about = viaApi
    ? `The app posts, reads comments and answers through a ${api.accountKind} of yours, by itself and with no browser. You paste its ${keyNameOf(api)} on the account's page.`
    : `In the account's own browser, signed in as you. Choose the ${api.accountKind} to post on a schedule and read comments without a browser.`
  return (
    <Field label="How the app works with it" hint={[about, platformAccessGuidance(info.platform)].filter(Boolean).join(' ')}>
      <select className="input" value={viaApi ? 'api' : 'browser'} onChange={(e) => onEdit({ access: e.target.value === 'api' ? 'api' : 'browser' })} data-testid="account-access">
        <option value="browser">In the account's browser</option>
        <option value="api">{`Through a ${api.accountKind} (${info.label}${info.label.endsWith('s') ? '’' : '’s'} own API)`}</option>
      </select>
    </Field>
  )
}

export function KindField({ draft, kinds, onEdit }: FieldsProps & { kinds: AccountForm['kinds'] }) {
  return (
    <Field label="Kind of account" hint={kinds.find((k) => k.id === draft.kind)?.hint ?? 'The steps to connect it depend on the kind. If you are not sure, the account’s page tells you how to find out.'}>
      <select className="input" value={draft.kind} onChange={(e) => onEdit({ kind: e.target.value })} data-testid="account-kind">
        <option value="">{KIND_NOT_SAID}</option>
        {kinds.map((k) => (
          <option key={k.id} value={k.id}>
            {k.label}
          </option>
        ))}
      </select>
    </Field>
  )
}

/** The account of another platform this one signs in through. */
export function ThroughField({ through, platformName, onEdit }: { through: SignInThrough; platformName: string | undefined; onEdit: FieldsProps['onEdit'] }) {
  const { platformLabel, candidates } = through
  return (
    <Field label={`Signs in with ${platformLabel}`} hint={`${platformName ?? 'This platform'} has no password of its own: the AI signs in through this ${platformLabel} account, and you are never asked for ${platformName ?? 'platform'} credentials.`}>
      <select className="input" value={through.chosen} onChange={(e) => onEdit({ viaId: e.target.value })} disabled={candidates.length === 0} data-testid="account-via">
        <option value="">{candidates.length === 0 ? `No ${platformLabel} account yet` : `Choose the ${platformLabel} account…`}</option>
        {candidates.map((a) => (
          <option key={a.id} value={a.id}>
            {viaOption(a)}
          </option>
        ))}
      </select>
    </Field>
  )
}

/** The e-mail address: typed, or proposed from one of the owner's mailboxes. */
export function EmailFields({ draft, mailboxes, mailboxId, proposing, onPropose, onEdit }: FieldsProps & { mailboxes: Mailbox[]; mailboxId: string; proposing: boolean; onPropose: () => void }) {
  return (
    <div className="form-row">
      <Field label="E-mail address (optional)" hint={mailboxes.length > 0 ? 'What the account signs up with (or uses in its browser window). You can also set it later.' : 'What the account signs up with (or uses in its browser window). To get proposed addresses, add your own mailbox in Settings.'}>
        <input className="input" value={draft.email} onChange={(e) => onEdit({ email: e.target.value, fromMailbox: null })} autoComplete="off" data-testid="account-email" />
      </Field>
      {mailboxes.length > 0 && (
        <Field label="Or propose one from your mailbox" hint="A separate address for this account, made from the mailbox.">
          <div className="pick-row">
            <select className="input" value={mailboxId} onChange={(e) => onEdit({ mailboxId: e.target.value })} aria-label="Base mailbox" data-testid="account-mailbox">
              {mailboxes.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.address}
                </option>
              ))}
            </select>
            <Button variant="secondary" onClick={onPropose} disabled={proposing || draft.platform === ''} data-testid="account-propose-email">
              Propose
            </Button>
          </div>
        </Field>
      )}
    </div>
  )
}

export function ProfileField({ draft, form, onEdit }: FieldsProps & { form: AccountForm }) {
  return (
    <Field label="Profile (optional)" hint="The business brand or human person behind this login. It speaks with the profile's role; a profile has one login per platform.">
      <select className="input" value={form.profile?.id ?? ''} onChange={(e) => onEdit(profileChange(e.target.value, form))} disabled={draft.platform === ''} data-testid="account-profile">
        <option value="">{draft.platform === '' ? 'Choose a platform first' : 'No profile'}</option>
        {form.freeProfiles.map((p) => (
          <option key={p.id} value={p.id}>
            {p.label} ({p.kind === 'business' ? 'Business' : 'Personal'})
          </option>
        ))}
      </select>
    </Field>
  )
}

/** The account's own role, for an account that belongs to no profile. */
export function RoleFields({ draft, onEdit }: FieldsProps) {
  return (
    <div className="form-row">
      <Field label="Role (optional)" hint="For example astrologer or developer.">
        <input className="input" value={draft.roleName} maxLength={ROLE_NAME_LIMIT} onChange={(e) => onEdit({ roleName: e.target.value })} data-testid="account-role-name" />
      </Field>
      <Field label="Voice (optional)" hint={`How this account writes and what it may talk about. Up to ${ROLE_VOICE_LIMIT} characters.`}>
        <textarea className="input short" value={draft.roleVoice} maxLength={ROLE_VOICE_LIMIT} onChange={(e) => onEdit({ roleVoice: e.target.value })} data-testid="account-role-voice" />
      </Field>
    </div>
  )
}
