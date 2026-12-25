import type { Account, PlatformInfo, Product, Profile } from '../../../../shared/types'
import { AiProgressPanel } from '../../AiProgress'
import { call, useAction } from '../../hooks'
import { ConfirmAction, ErrorNote } from '../../ui'
import { ProfileAccounts } from './ProfileAccounts'
import { ProfileForm } from './ProfileForm'
import { ProfileHead } from './ProfileHead'
import { platformLabel } from './model'
import { useProfileEditor } from './useProfileEditor'

export { PURPOSE_LIMIT } from './profile-draft'

/**
 * One profile (DEC-019): a person made once, for a purpose. The AI proposes the whole person as a strategy (name, age, place, about-text,
 * picture), every choice with its reason; the owner edits and approves it once. The accounts of this profile are its logins on platforms
 * (one per platform); a mission types only what is approved here.
 */
export function ProfileDetail({
  profile,
  accounts,
  platforms,
  products,
  onOpenAccount
}: {
  profile: Profile
  accounts: Account[]
  platforms: PlatformInfo[]
  products: Product[]
  onOpenAccount: (accountId: string) => void
}) {
  const editor = useProfileEditor(profile)
  const [remove, removing] = useAction(async () => {
    // The list drops the profile on its next answer and the screen shows the row that took its place.
    await call('profiles.remove', { id: profile.id })
  })

  return (
    <div className="pane" data-testid={`profile-${profile.id}`}>
      <ProfileHead profile={profile} stage={editor.stage} onChange={editor.startEditing} />

      {editor.stage.open && <ProfileForm editor={editor} platforms={platforms} products={products} />}
      <AiProgressPanel subject={profile.id} />
      <ErrorNote error={editor.error ?? removing.error} />

      <ProfileAccounts profile={profile} accounts={accounts} platforms={platforms} onOpenAccount={onOpenAccount} main={!editor.stage.formFilled} />

      <div className="row">
        <ConfirmAction
          label="Remove this profile"
          variant="ghost"
          question="Removes this profile with its strategy and picture. This cannot be undone."
          confirmLabel="Remove profile"
          busyLabel="Removing…"
          onConfirm={() => remove()}
          disabled={accounts.length > 0}
          testId={`profile-remove-${profile.id}`}
          confirmTestId={`profile-remove-confirm-${profile.id}`}
        />
        {accounts.length > 0 && <span className="muted small">It has {accounts.length} account{accounts.length === 1 ? '' : 's'}: take them out of the profile first ({accounts.map((a) => platformLabel(a.platform, platforms)).join(', ')}).</span>}
      </div>
    </div>
  )
}
