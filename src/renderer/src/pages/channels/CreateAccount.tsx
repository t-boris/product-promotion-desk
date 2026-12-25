import { useState, type FormEvent } from 'react'
import { keyNameOf, type Account, type AccountRole, type Mailbox, type PlatformInfo, type Profile } from '../../../../shared/types'
import { call, useAction } from '../../hooks'
import { Button, ErrorNote, Hint, useOpenForm } from '../../ui'
import { accountForm, createArgs, createBlocker, startDraft, type AccountDraft, type AccountForm, type AccountLibrary } from './create-account'
import { AccessField, EmailFields, KindField, PlatformAndName, ProfileField, RoleFields, ThroughField } from './CreateAccountFields'
import { afterCreateNote } from './next-step'

interface CreateAccountProps {
  platforms: PlatformInfo[]
  mailboxes: Mailbox[]
  /** The profiles a new login may belong to (DEC-019). */
  profiles: Profile[]
  /** Every account, to leave out the profiles that already have a login on the chosen platform. */
  accounts: Account[]
  /** A role to start from ("Use this role" on Setup). */
  role: AccountRole | null
  /** The product whose Channels screen opened the form: the account is made for it (`name` is absent until the products have loaded). */
  product: { id: string; name: string | undefined } | null
  /** The product the Accounts screen is open for: the new login is recorded as made for it, so it is listed there (ignored when `product` is set). */
  madeFor?: string | null
  /** The platform the form starts on ("Add a Reddit account" on a product's Channels screen); the owner can still change it. */
  startPlatform?: string | null
  onCreated: (account: Account) => void
  /** Absent while there is no account yet and no product to go back to: the form is then the only thing to do. */
  onCancel?: () => void
}

interface AccountFieldsProps {
  draft: AccountDraft
  form: AccountForm
  library: AccountLibrary
  proposing: boolean
  onPropose: () => void
  onEdit: (change: Partial<AccountDraft>) => void
}

/** The fields the chosen platform and profile call for. */
function AccountFields({ draft, form, library: { platforms, mailboxes, profiles }, proposing, onPropose, onEdit }: AccountFieldsProps) {
  const { info, api, kinds, through } = form
  return (
    <>
      <PlatformAndName draft={draft} info={info} platforms={platforms} onEdit={onEdit} />
      {info?.api && <AccessField info={info} api={info.api} viaApi={api !== null} onEdit={onEdit} />}
      {kinds.length > 0 && <KindField draft={draft} kinds={kinds} onEdit={onEdit} />}
      {through ? (
        <ThroughField through={through} platformName={info?.label} onEdit={onEdit} />
      ) : (
        <EmailFields draft={draft} mailboxes={mailboxes} mailboxId={form.mailboxId} proposing={proposing} onPropose={onPropose} onEdit={onEdit} />
      )}
      {profiles.length > 0 && <ProfileField draft={draft} form={form} onEdit={onEdit} />}
      {!form.profile && <RoleFields draft={draft} onEdit={onEdit} />}
      {form.roleIncomplete && <p className="muted small">Give the role a name, or clear the voice.</p>}
    </>
  )
}

/** What happens after "Add account", in the words of how the account will work. */
const noteAfter = (product: CreateAccountProps['product'], { through, api }: AccountForm): string => afterCreateNote(product, through !== null, api ? keyNameOf(api) : null, api?.signIn?.label ?? null)

/**
 * Adds an account to the library (DEC-015): a platform, a name for the owner, and optionally an e-mail address and a role.
 * The account belongs to no product (opened from a product's Channels screen it only records that product, DEC-015). Nothing is registered
 * anywhere: the account gets its own empty browser.
 */
export function CreateAccount({ role, product, madeFor = null, startPlatform = null, onCreated, onCancel, ...library }: CreateAccountProps) {
  // The form is the next step of the screen and owns its one filled button unless a form opened after it does; the account behind it keeps bezels meanwhile.
  const submitVariant = useOpenForm()
  const [draft, setDraft] = useState<AccountDraft>(() => startDraft(role, startPlatform, library.platforms))
  const edit = (change: Partial<AccountDraft>): void => setDraft((current) => ({ ...current, ...change }))
  const form = accountForm(draft, library)
  const blocker = createBlocker(draft, form)
  const [create, state] = useAction((args: ReturnType<typeof createArgs>) => call('accounts.create', args))
  const [propose, proposing] = useAction(async () => {
    const { mailboxId } = form
    const result = await call('accounts.proposeEmail', { mailboxId, platform: draft.platform })
    edit({ email: result.address, fromMailbox: mailboxId })
  })

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault()
    if (blocker !== null) return
    const account = await create(createArgs(draft, form, product ? product.id : madeFor))
    if (account) onCreated(account)
  }

  return (
    <form onSubmit={(e) => void submit(e)} data-testid="create-account-form">
      <AccountFields draft={draft} form={form} library={library} proposing={proposing.busy} onPropose={() => void propose()} onEdit={edit} />
      <div className="row">
        <Button variant={submitVariant} type="submit" disabled={blocker !== null || state.busy} data-testid="account-create">
          {state.busy ? 'Adding…' : 'Add account'}
        </Button>
        {onCancel && <Button onClick={onCancel}>Cancel</Button>}
        {blocker && <Hint data-testid="account-create-reason">{blocker}</Hint>}
      </div>
      <p className="muted small" data-testid="account-create-note">
        {noteAfter(product, form)}
      </p>
      <ErrorNote error={state.error ?? proposing.error} />
    </form>
  )
}
