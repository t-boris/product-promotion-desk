import { useState, type FormEvent } from 'react'
import type { Account, PlatformInfo, Product, Profile, ProfileKind } from '../../../../shared/types'
import { call, useAction } from '../../hooks'
import { Button, ErrorNote, Field, Hint, SegmentedControl, useOpenForm } from '../../ui'
import { platformLabel } from '../channels/model'
import { productLabels } from '../products/product-labels'

/** Names a profile, picks Business vs Personal, and says what it is for; the AI proposes the identity afterwards. */
export function NewProfile({
  platforms,
  products,
  startProduct = null,
  freeAccounts,
  onCreated,
  onCancel
}: {
  platforms: PlatformInfo[]
  products: Product[]
  /** The product the Accounts screen is open for: the new profile speaks for it unless the owner changes it. */
  startProduct?: string | null
  freeAccounts: Account[]
  onCreated: (profile: Profile) => void
  onCancel?: () => void
}) {
  // The form is the next step of the screen while it is open: "Make the profile" is its one filled button unless a form opened after it owns it.
  const submitVariant = useOpenForm()
  const [kind, setKind] = useState<ProfileKind>(startProduct !== null ? 'business' : 'personal')
  const [label, setLabel] = useState('')
  const [purpose, setPurpose] = useState('')
  const [chosen, setChosen] = useState<string[]>([])
  const [productId, setProductId] = useState(startProduct !== null && products.some((p) => p.id === startProduct) ? startProduct : '')
  const [taken, setTaken] = useState<string[]>([])
  const [create, state] = useAction((args: { kind: ProfileKind; label: string; purpose?: string; platforms: string[]; productId: string | null; accountIds: string[] }) => call('profiles.create', args))
  const takenPlatforms = new Set(freeAccounts.filter((a) => taken.includes(a.id)).map((a) => a.platform))
  const labels = productLabels(products)
  const isBusiness = kind === 'business'

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault()
    if (!label.trim()) return
    const profile = await create({ kind, label: label.trim(), purpose: purpose.trim() || undefined, platforms: chosen, productId: productId || null, accountIds: taken })
    if (profile) onCreated(profile)
  }

  return (
    <form onSubmit={(e) => void submit(e)} data-testid="create-profile-form">
      <Field label="Profile type" hint="Choose whether this profile represents your product/brand itself or an individual human person.">
        <SegmentedControl<ProfileKind>
          label="Profile type"
          name="new-profile-kind"
          testIdPrefix="new-profile-kind-"
          value={kind}
          onChange={setKind}
          options={[
            { value: 'business', label: 'Business profile (for a product)' },
            { value: 'personal', label: 'Personal profile (human)' }
          ]}
        />
      </Field>
      <div className="note" data-testid="new-profile-kind-note">
        {isBusiness ? (
          <>
            <strong>Business profile.</strong> Official brand identity for your product (brand name, handle, bio, website, logo — no fictional human details). Accounts created here default to <strong>Platform API</strong> where supported (Facebook Page, Instagram Professional, Threads, Pinterest, X, Telegram) and do not schedule personal-life posts.
          </>
        ) : (
          <>
            <strong>Personal profile.</strong> An individual human person (you or a persona with name, age, place, portrait). Personal Facebook and Instagram accounts use <strong>Web browser</strong> mode (Meta has no API for personal profiles), while <strong>Threads</strong> connects directly via <strong>Platform API</strong>. Non-promotional personal posts are scheduled automatically every 10 days.
          </>
        )}
      </div>
      <div className="form-row">
        <Field label="Name of the profile" hint={isBusiness ? 'Only for you, e.g. Natal Mystic (official brand).' : 'Only for you, e.g. Boris or the astrologer.'}>
          <input className="input" value={label} maxLength={80} placeholder={isBusiness ? 'Natal Mystic' : 'Boris'} onChange={(e) => setLabel(e.target.value)} data-testid="new-profile-label" />
        </Field>
        <Field label={isBusiness ? 'Product' : 'Product (optional)'} hint="Its approved passport feeds the proposal.">
          <select className="input" value={productId} onChange={(e) => setProductId(e.target.value)} data-testid="new-profile-product">
            <option value="">No product</option>
            {products.map((p) => (
              <option key={p.id} value={p.id}>
                {labels.get(p.id) ?? p.name}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <Field label="What is this profile for? (optional)" hint={isBusiness ? 'In your words. The AI plans the official brand identity around it.' : 'In your words. The AI plans the person around it.'}>
        <textarea className="input short" value={purpose} maxLength={400} onChange={(e) => setPurpose(e.target.value)} data-testid="new-profile-purpose" />
      </Field>
      {freeAccounts.length > 0 && (
        <Field label="Accounts it already has (optional)" hint={isBusiness ? 'Brand accounts or Pages you already added. They join this business profile; one account per platform.' : 'Logins you already made for this person (an Instagram account, any other). They join the profile, and the AI plans the person to fit them: their names and e-mail addresses. One account per platform.'}>
          <div className="toggle-group" data-testid="new-profile-accounts">
            {freeAccounts.map((a) => {
              const on = taken.includes(a.id)
              const blocked = !on && takenPlatforms.has(a.platform)
              return (
                <Button key={a.id} disabled={blocked} onClick={() => setTaken((t) => (on ? t.filter((x) => x !== a.id) : [...t, a.id]))} aria-pressed={on} data-testid={`new-profile-account-${a.id}`}>
                  {a.label} · {platformLabel(a.platform, platforms)}
                </Button>
              )
            })}
          </div>
        </Field>
      )}
      <Field label="Platforms (optional)" hint={isBusiness ? 'Where this brand will have official Pages or API accounts. You can change it later.' : 'Where this person will have accounts. You can change it later.'}>
        <div className="toggle-group">
          {platforms.map((p) => (
            <Button key={p.platform} onClick={() => setChosen((c) => (c.includes(p.platform) ? c.filter((x) => x !== p.platform) : [...c, p.platform]))} aria-pressed={chosen.includes(p.platform)} data-testid={`new-profile-platform-${p.platform}`}>
              {p.label}
            </Button>
          ))}
        </div>
      </Field>
      <div className="row">
        <Button variant={submitVariant} type="submit" disabled={!label.trim() || state.busy} data-testid="profile-create">
          {state.busy ? 'Making…' : isBusiness ? 'Make business profile' : 'Make personal profile'}
        </Button>
        {onCancel && <Button onClick={onCancel}>Cancel</Button>}
        {!label.trim() && <Hint data-testid="profile-create-reason">Name the profile first.</Hint>}
      </div>
      <p className="muted small">{isBusiness ? 'After making it, the AI proposes the brand identity (name, handle, bio, logo idea), and you decide.' : 'After making it, the AI proposes the person, and you decide.'}</p>
      <ErrorNote error={state.error} />
    </form>
  )
}
