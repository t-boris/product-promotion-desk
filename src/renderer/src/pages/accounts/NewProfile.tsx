import { useState, type FormEvent, type ReactNode } from 'react'
import type { Account, PlatformInfo, Product, Profile, ProfileKind } from '../../../../shared/types'
import { call, useAction } from '../../hooks'
import { Button, ErrorNote, Field, Hint, SegmentedControl, useOpenForm } from '../../ui'
import { platformLabel } from '../channels/model'
import { productLabels } from '../products/product-labels'

/** What the form says for a brand and for a person. */
const WORDS: Record<
  ProfileKind,
  { note: ReactNode; nameHint: string; nameExample: string; product: string; purposeHint: string; accountsHint: string; platformsHint: string; make: string; after: string }
> = {
  business: {
    note: (
      <>
        <strong>Business profile.</strong> Official brand identity for your product (brand name, handle, bio, website, logo — no fictional human details). Accounts created here default to <strong>Platform API</strong> where supported (Facebook Page, Instagram Professional, Threads, Pinterest, X, Telegram) and do not schedule personal-life posts.
      </>
    ),
    nameHint: 'Only for you, e.g. Natal Mystic (official brand).',
    nameExample: 'Natal Mystic',
    product: 'Product',
    purposeHint: 'In your words. The AI plans the official brand identity around it.',
    accountsHint: 'Brand accounts or Pages you already added. They join this business profile; one account per platform.',
    platformsHint: 'Where this brand will have official Pages or API accounts. You can change it later.',
    make: 'Make business profile',
    after: 'After making it, the AI proposes the brand identity (name, handle, bio, logo idea), and you decide.'
  },
  personal: {
    note: (
      <>
        <strong>Personal profile.</strong> An individual human person (you as founder/co-founder or a persona). On Facebook you can run a separate <strong>Public Founder Page (Platform API)</strong> managed under your one real Facebook login — or use <strong>Web browser</strong> for personal groups. <strong>Instagram Creator &amp; Threads</strong> also work via <strong>Platform API</strong>.
      </>
    ),
    nameHint: 'Only for you, e.g. Boris or the astrologer.',
    nameExample: 'Boris',
    product: 'Product (optional)',
    purposeHint: 'In your words. The AI plans the person around it.',
    accountsHint:
      'Logins you already made for this person (an Instagram account, any other). They join the profile, and the AI plans the person to fit them: their names and e-mail addresses. One account per platform.',
    platformsHint: 'Where this person will have accounts. You can change it later.',
    make: 'Make personal profile',
    after: 'After making it, the AI proposes the person, and you decide.'
  }
}

interface NewProfileProps {
  platforms: PlatformInfo[]
  products: Product[]
  /** The product the Accounts screen is open for: the new profile speaks for it unless the owner changes it. */
  startProduct?: string | null
  freeAccounts: Account[]
  onCreated: (profile: Profile) => void
  onCancel?: () => void
}

/** What is typed for the new profile, and the making of it. */
function useProfileDraft({ startProduct, products, onCreated }: { startProduct: string | null; products: Product[]; onCreated: (profile: Profile) => void }) {
  const [kind, setKind] = useState<ProfileKind>(startProduct !== null ? 'business' : 'personal')
  const [label, setLabel] = useState('')
  const [purpose, setPurpose] = useState('')
  const [chosen, setChosen] = useState<string[]>([])
  const [productId, setProductId] = useState(startProduct !== null && products.some((p) => p.id === startProduct) ? startProduct : '')
  const [taken, setTaken] = useState<string[]>([])
  const [create, creating] = useAction((args: { kind: ProfileKind; label: string; purpose?: string; platforms: string[]; productId: string | null; accountIds: string[] }) => call('profiles.create', args))
  const unnamed = !label.trim()

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault()
    if (unnamed) return
    const profile = await create({ kind, label: label.trim(), purpose: purpose.trim() || undefined, platforms: chosen, productId: productId || null, accountIds: taken })
    if (profile) onCreated(profile)
  }
  return { kind, setKind, label, setLabel, purpose, setPurpose, chosen, setChosen, productId, setProductId, taken, setTaken, unnamed, creating, submit }
}

/** Names a profile, picks Business vs Personal, and says what it is for; the AI proposes the identity afterwards. */
export function NewProfile({ platforms, products, startProduct = null, freeAccounts, onCreated, onCancel }: NewProfileProps) {
  // The form is the next step of the screen while it is open: "Make the profile" is its one filled button unless a form opened after it owns it.
  const submitVariant = useOpenForm()
  const draft = useProfileDraft({ startProduct, products, onCreated })
  const { unnamed, creating } = draft
  const words = WORDS[draft.kind]

  return (
    <form onSubmit={(e) => void draft.submit(e)} data-testid="create-profile-form">
      <KindField kind={draft.kind} onChange={draft.setKind} />
      <div className="note" data-testid="new-profile-kind-note">
        {words.note}
      </div>
      <div className="form-row">
        <Field label="Name of the profile" hint={words.nameHint}>
          <input className="input" value={draft.label} maxLength={80} placeholder={words.nameExample} onChange={(e) => draft.setLabel(e.target.value)} data-testid="new-profile-label" />
        </Field>
        <ProductField label={words.product} products={products} value={draft.productId} onChange={draft.setProductId} />
      </div>
      <Field label="What is this profile for? (optional)" hint={words.purposeHint}>
        <textarea className="input short" value={draft.purpose} maxLength={400} onChange={(e) => draft.setPurpose(e.target.value)} data-testid="new-profile-purpose" />
      </Field>
      {freeAccounts.length > 0 && <OwnAccountsField hint={words.accountsHint} accounts={freeAccounts} platforms={platforms} taken={draft.taken} onTaken={draft.setTaken} />}
      <PlatformsField hint={words.platformsHint} platforms={platforms} chosen={draft.chosen} onChosen={draft.setChosen} />
      <div className="row">
        <Button variant={submitVariant} type="submit" disabled={unnamed || creating.busy} data-testid="profile-create">
          {creating.busy ? 'Making…' : words.make}
        </Button>
        {onCancel && <Button onClick={onCancel}>Cancel</Button>}
        {unnamed && <Hint data-testid="profile-create-reason">Name the profile first.</Hint>}
      </div>
      <p className="muted small">{words.after}</p>
      <ErrorNote error={creating.error} />
    </form>
  )
}

function KindField({ kind, onChange }: { kind: ProfileKind; onChange: (kind: ProfileKind) => void }) {
  return (
    <Field label="Profile type" hint="Choose whether this profile represents your product/brand itself or an individual human person.">
      <SegmentedControl<ProfileKind>
        label="Profile type"
        name="new-profile-kind"
        testIdPrefix="new-profile-kind-"
        value={kind}
        onChange={onChange}
        options={[
          { value: 'business', label: 'Business profile (for a product)' },
          { value: 'personal', label: 'Personal profile (human)' }
        ]}
      />
    </Field>
  )
}

function ProductField({ label, products, value, onChange }: { label: string; products: Product[]; value: string; onChange: (productId: string) => void }) {
  const labels = productLabels(products)
  return (
    <Field label={label} hint="Its approved passport feeds the proposal.">
      <select className="input" value={value} onChange={(e) => onChange(e.target.value)} data-testid="new-profile-product">
        <option value="">No product</option>
        {products.map((p) => (
          <option key={p.id} value={p.id}>
            {labels.get(p.id) ?? p.name}
          </option>
        ))}
      </select>
    </Field>
  )
}

type ChangeList = (change: (list: string[]) => string[]) => void

/** The accounts that already exist and join the profile; one account per platform. */
function OwnAccountsField({ hint, accounts, platforms, taken, onTaken }: { hint: string; accounts: Account[]; platforms: PlatformInfo[]; taken: string[]; onTaken: ChangeList }) {
  const takenPlatforms = new Set(accounts.filter((a) => taken.includes(a.id)).map((a) => a.platform))
  return (
    <Field label="Accounts it already has (optional)" hint={hint}>
      <div className="toggle-group" data-testid="new-profile-accounts">
        {accounts.map((a) => {
          const on = taken.includes(a.id)
          const blocked = !on && takenPlatforms.has(a.platform)
          return (
            <Button key={a.id} disabled={blocked} onClick={() => onTaken((t) => (on ? t.filter((x) => x !== a.id) : [...t, a.id]))} aria-pressed={on} data-testid={`new-profile-account-${a.id}`}>
              {a.label} · {platformLabel(a.platform, platforms)}
            </Button>
          )
        })}
      </div>
    </Field>
  )
}

function PlatformsField({ hint, platforms, chosen, onChosen }: { hint: string; platforms: PlatformInfo[]; chosen: string[]; onChosen: ChangeList }) {
  return (
    <Field label="Platforms (optional)" hint={hint}>
      <div className="toggle-group">
        {platforms.map((p) => (
          <Button key={p.platform} onClick={() => onChosen((c) => (c.includes(p.platform) ? c.filter((x) => x !== p.platform) : [...c, p.platform]))} aria-pressed={chosen.includes(p.platform)} data-testid={`new-profile-platform-${p.platform}`}>
            {p.label}
          </Button>
        ))}
      </div>
    </Field>
  )
}
