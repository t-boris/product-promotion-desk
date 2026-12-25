import type { PlatformInfo, Product, ProfileKind } from '../../../../shared/types'
import { Button, Card, Field, SegmentedControl } from '../../ui'
import { productLabels } from '../products/product-labels'
import { PURPOSE_LIMIT } from './profile-draft'
import { PROFILE_WORDS } from './profile-words'
import { ProfilePerson } from './ProfilePerson'
import { ROLE_NAME_LIMIT, ROLE_VOICE_LIMIT } from './RoleEditor'
import type { ProfileEditor } from './useProfileEditor'

/** The form of a profile: what it is for, the person or brand the AI proposed for that, and the owner's decision. */
export function ProfileForm({ editor, platforms, products }: { editor: ProfileEditor; platforms: PlatformInfo[]; products: Product[] }) {
  const { profile, draft } = editor
  return (
    <Card>
      <div className="stack" data-testid={`profile-form-${profile.id}`}>
        <KindField editor={editor} />
        <NameAndProduct editor={editor} products={products} />
        <PurposeAndPlatforms editor={editor} platforms={platforms} />
        <RoleFields editor={editor} />
        {editor.roleIncomplete && <p className="muted small">Give the role a name, or clear the voice.</p>}
        {profile.strategy && (
          <div className="note" data-testid={`profile-strategy-${profile.id}`}>
            <strong>Strategy of the AI.</strong> {profile.strategy}
          </div>
        )}
        {editor.stage.hasPerson && <ProfilePerson editor={editor} />}
        <FormButtons editor={editor} />
        <p className="muted small">{PROFILE_WORDS[draft.kind].proposeAgainNote}</p>
      </div>
    </Card>
  )
}

function KindField({ editor: { profile, draft, edit } }: { editor: ProfileEditor }) {
  return (
    <Field label="Profile type" hint={PROFILE_WORDS[draft.kind].kindHint}>
      <SegmentedControl<ProfileKind>
        label="Profile type"
        name={`profile-kind-${profile.id}`}
        testIdPrefix={`profile-kind-${profile.id}-`}
        value={draft.kind}
        onChange={(next) => edit({ kind: next })}
        options={[
          { value: 'business', label: 'Business profile' },
          { value: 'personal', label: 'Personal profile' }
        ]}
      />
    </Field>
  )
}

function NameAndProduct({ editor: { profile, draft, edit }, products }: { editor: ProfileEditor; products: Product[] }) {
  const labels = productLabels(products)
  return (
    <div className="form-row">
      <Field label="Name of the profile" hint="Only for you.">
        <input className="input" value={draft.label} maxLength={80} onChange={(e) => edit({ label: e.target.value })} data-testid={`profile-label-${profile.id}`} />
      </Field>
      <Field label={PROFILE_WORDS[draft.kind].product} hint="Its approved passport feeds the proposal.">
        <select className="input" value={draft.productId} onChange={(e) => edit({ productId: e.target.value })} data-testid={`profile-product-${profile.id}`}>
          <option value="">No product</option>
          {products.map((p) => (
            <option key={p.id} value={p.id}>
              {labels.get(p.id) ?? p.name}
            </option>
          ))}
        </select>
      </Field>
    </div>
  )
}

function PurposeAndPlatforms({ editor: { profile, draft, edit, togglePlatform }, platforms }: { editor: ProfileEditor; platforms: PlatformInfo[] }) {
  const words = PROFILE_WORDS[draft.kind]
  return (
    <>
      <Field label="What this profile is for" hint={words.purposeHint}>
        <textarea className="input short" value={draft.purpose} maxLength={PURPOSE_LIMIT} onChange={(e) => edit({ purpose: e.target.value })} data-testid={`profile-purpose-${profile.id}`} />
      </Field>
      <Field label="Platforms (optional)" hint={words.platformsHint}>
        <div className="toggle-group" data-testid={`profile-platforms-${profile.id}`}>
          {platforms.map((p) => (
            <Button key={p.platform} onClick={() => togglePlatform(p.platform)} aria-pressed={draft.platforms.includes(p.platform)} data-testid={`profile-platform-${p.platform}-${profile.id}`}>
              {p.label}
            </Button>
          ))}
        </div>
      </Field>
    </>
  )
}

function RoleFields({ editor: { profile, draft, edit } }: { editor: ProfileEditor }) {
  const words = PROFILE_WORDS[draft.kind]
  return (
    <div className="form-row">
      <Field label="Role (optional)" hint={words.roleHint}>
        <input className="input" value={draft.roleName} maxLength={ROLE_NAME_LIMIT} onChange={(e) => edit({ roleName: e.target.value })} data-testid={`profile-role-name-${profile.id}`} />
      </Field>
      <Field label="Voice (optional)" hint={`How this ${words.who} writes and what it may talk about. Up to ${ROLE_VOICE_LIMIT} characters.`}>
        <textarea className="input short" value={draft.roleVoice} maxLength={ROLE_VOICE_LIMIT} onChange={(e) => edit({ roleVoice: e.target.value })} data-testid={`profile-role-voice-${profile.id}`} />
      </Field>
    </div>
  )
}

function FormButtons({ editor }: { editor: ProfileEditor }) {
  const { profile, stage, decisions, roleIncomplete } = editor
  const blocked = editor.busy || roleIncomplete
  return (
    <div className="row">
      <ProposeButton editor={editor} disabled={blocked} />
      <Button onClick={() => void decisions.save()} disabled={blocked || !editor.dirty} data-testid={`profile-save-${profile.id}`}>
        {decisions.saving.busy ? 'Saving…' : 'Save changes'}
      </Button>
      {stage.hasPerson && stage.approved && (
        <Button onClick={editor.cancel} disabled={editor.busy} data-testid={`profile-cancel-${profile.id}`}>
          Cancel
        </Button>
      )}
      {stage.showApprove && (
        <Button variant="primary" onClick={() => void decisions.approve()} disabled={blocked} data-testid={`profile-approve-${profile.id}`}>
          {decisions.approving.busy ? 'Approving…' : 'Approve'}
        </Button>
      )}
    </div>
  )
}

/** The first proposal is the next step of the screen; proposing again is one choice among others. */
function ProposeButton({ editor: { profile, draft, stage, decisions }, disabled }: { editor: ProfileEditor; disabled: boolean }) {
  const label = stage.hasPerson ? 'Propose again' : PROFILE_WORDS[draft.kind].propose
  return (
    <Button variant={stage.hasPerson ? 'secondary' : 'primary'} onClick={() => void decisions.propose()} disabled={disabled} data-testid={`profile-propose-${profile.id}`}>
      {decisions.proposing.busy ? 'The AI is thinking…' : label}
    </Button>
  )
}
