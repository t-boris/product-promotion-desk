import { useState, type ReactNode } from 'react'
import type { SavedSiteProfile, SiteProfileDraft } from '../../../../shared/types'
import { call, useAction } from '../../hooks'
import { Badge, Button, ErrorNote, useOpenForm } from '../../ui'

interface SiteProfileProps {
  productId: string
  accountId: string
  url: string
}

/** The draft the AI prepares and the profile saved from it; preparing again starts from nothing. */
function useSiteProfile({ productId, accountId, url }: SiteProfileProps) {
  const [draft, setDraft] = useState<SiteProfileDraft | null>(null)
  const [saved, setSaved] = useState<SavedSiteProfile | null>(null)
  const [prepare, preparing] = useAction(() => call('channels.draftProfile', { productId, accountId, url }))
  const [save, saving] = useAction((d: SiteProfileDraft) => call('channels.saveProfile', { host: d.host, definition: d.definition }))

  async function run(): Promise<void> {
    setSaved(null)
    setDraft(null)
    const result = await prepare()
    if (result) setDraft(result)
  }

  async function keep(d: SiteProfileDraft): Promise<void> {
    const result = await save(d)
    if (result) setSaved(result)
  }
  return { draft, saved, preparing, saving, run, keep, discard: () => setDraft(null) }
}

/**
 * "Prepare a site profile with AI" for a site the app has no prepared support for. The app only looks at the site (it
 * opens pages in this login's browser; it types and clicks nothing). The AI drafts a profile, which is shown here in plain
 * lines and saved only when the owner says so. A saved profile proves nothing: abilities stay "Needs verification".
 */
export function PrepareSiteProfile(props: SiteProfileProps) {
  const { draft, saved, preparing, saving, run, keep, discard } = useSiteProfile(props)
  const reviewable = canBeSaved(draft)
  // A draft waiting to be saved owns the filled button while it is the form opened last; the channel's own next step steps back until it is saved or discarded.
  const saveVariant = useOpenForm(reviewable && saved === null)

  return (
    <div className="site-profile" data-testid="site-profile">
      <div className="row">
        <Button variant="secondary" onClick={() => void run()} disabled={preparing.busy || saving.busy} data-testid="profile-prepare">
          {preparing.busy ? 'Reading the site…' : 'Prepare a site profile with AI'}
        </Button>
        <span className="muted small row-note">
          A site profile tells the app how to read this kind of site. The app only looks at the site in this account’s browser: it does not type, click or send anything. It can take up to a minute.
        </span>
      </div>
      <ErrorNote error={preparing.error} />

      {draft && reviewable && (
        <DraftToSave draft={draft} saved={saved} error={saving.error}>
          <div className="row">
            <Button variant={saveVariant} onClick={() => void keep(draft)} disabled={saving.busy} data-testid="profile-save">
              {saving.busy ? 'Saving…' : 'Save this profile'}
            </Button>
            <Button onClick={discard} disabled={saving.busy} data-testid="profile-discard">
              Discard
            </Button>
          </div>
        </DraftToSave>
      )}
      {draft && !reviewable && <NoProfile draft={draft} onClose={discard} />}
    </div>
  )
}

/** A draft with instructions for the owner is not a profile yet: they are shown instead of it. */
const canBeSaved = (draft: SiteProfileDraft | null): boolean => draft !== null && draft.valid && draft.instructions.length === 0

/** What the drafted profile says, in plain lines, to be checked against the site. The children are its buttons; they give way to the saved note. */
function DraftToSave({ draft, saved, error, children }: { draft: SiteProfileDraft; saved: SavedSiteProfile | null; error: string | null; children: ReactNode }) {
  return (
    <div className="stack well" data-testid="profile-draft">
      <div>
        <strong>Profile for {draft.host}</strong>{' '}
        {saved ? <Badge tone="good">Saved, version {saved.version}</Badge> : <Badge tone="info">Draft, not saved</Badge>}
      </div>
      <div className="muted small">What this profile says. Check that it matches the site:</div>
      <ul className="plain-lines" data-testid="profile-summary">
        {draft.summary.map((line, index) => (
          <li key={index}>{line}</li>
        ))}
      </ul>
      <div className="muted small">Saving does not prove that anything works. Abilities stay “Needs verification” until the app checks them in the channel.</div>
      {saved ? (
        <div className="note" data-testid="profile-saved">
          Saved as version {saved.version} for {saved.host}. Connect the channel now; the app then checks what works.
        </div>
      ) : (
        children
      )}
      <ErrorNote error={error} />
    </div>
  )
}

/** The AI could not draft a profile that can be saved: what is wrong with it and what the owner can do. */
function NoProfile({ draft, onClose }: { draft: SiteProfileDraft; onClose: () => void }) {
  return (
    <div className="note warn" data-testid="profile-instructions">
      <strong>The app could not prepare a profile for {draft.host}.</strong>
      {draft.problems.length > 0 && (
        <ul className="plain-lines" data-testid="profile-problems">
          {draft.problems.map((problem, index) => (
            <li key={index}>{problem}</li>
          ))}
        </ul>
      )}
      {draft.instructions.map((line, index) => (
        <p key={index} className={index === 0 ? '' : 'small'}>
          {line}
        </p>
      ))}
      <Button onClick={onClose} data-testid="profile-discard">
        Close
      </Button>
    </div>
  )
}
