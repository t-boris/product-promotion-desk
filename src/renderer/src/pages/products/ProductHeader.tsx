import { useState } from 'react'
import type { PassportView, Product } from '../../../../shared/types'
import { productHref, setupHref } from '../../route'
import { AiField } from '../../assist/AiField'
import { useAssistBlock } from '../../assist/useAssistBlock'
import { call, useAction, useQuery } from '../../hooks'
import { DEFAULT_POST_LOCATION, MAX_LOCATION_LENGTH } from '../../../../shared/post-location'
import { Badge, Button, Card, ConfirmAction, ErrorNote, Field, ObjectHeader, Switch, useOpenForm } from '../../ui'
import { ClampedText } from './ClampedText'
import { ANALYSIS_LABELS, ANALYSIS_TONES } from './labels'
import { deleteBlocker, NOT_ANALYZED_HINT, passportStatus } from './product-status'

function EditDetails({ product, onDone }: { product: Product; onDone: () => void }) {
  const saveVariant = useOpenForm()
  const [name, setName] = useState(product.name)
  const [websiteUrl, setWebsiteUrl] = useState(product.websiteUrl ?? '')
  const [description, setDescription] = useState(product.description ?? '')
  // The product's own place of posts (DEC-005): empty means the one of Settings, which the hint names.
  const [location, setLocation] = useState(product.location ?? '')
  const appLocation = useQuery('app.settings.get', undefined, ['settings']).data?.postLocation ?? DEFAULT_POST_LOCATION
  const [save, state] = useAction(() =>
    call('products.update', { id: product.id, name: name.trim(), websiteUrl: websiteUrl.trim() || null, description: description.trim() || null, location: location.trim() || null })
  )
  const valid = name.trim() !== '' && (websiteUrl.trim() !== '' || description.trim() !== '')
  const { blocked } = useAssistBlock({ productId: product.id })

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        void save().then((saved) => saved && onDone())
      }}
      data-testid="edit-product-form"
    >
      <Field label="Name">
        <input className="input" value={name} onChange={(e) => setName(e.target.value)} data-testid="edit-product-name" />
      </Field>
      <Field label="Website address">
        <input className="input" value={websiteUrl} onChange={(e) => setWebsiteUrl(e.target.value)} data-testid="edit-product-url" />
      </Field>
      <Field label="Location of posts" hint={`Empty: ${appLocation} (Settings). Posts on Instagram and Facebook are published with this place; a channel can have its own.`}>
        <input className="input" value={location} maxLength={MAX_LOCATION_LENGTH} placeholder={appLocation} onChange={(e) => setLocation(e.target.value)} data-testid="edit-product-location" />
      </Field>
      <AiField
        label="Description"
        hint="Keep a website address or a description: the product needs something to be analyzed from."
        field="product.description"
        productId={product.id}
        value={description}
        onChange={setDescription}
        around={[
          { label: 'Name', text: name },
          { label: 'Website address', text: websiteUrl }
        ]}
        blocked={blocked}
        testId="edit-product-description-ai"
      >
        {(inputId) => <textarea id={inputId} className="input" value={description} onChange={(e) => setDescription(e.target.value)} data-testid="edit-product-description" />}
      </AiField>
      <ErrorNote error={state.error} />
      <div className="row">
        <Button variant={saveVariant} type="submit" disabled={!valid || state.busy} data-testid="edit-product-save">
          {state.busy ? 'Saving…' : 'Save'}
        </Button>
        <Button type="button" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  )
}

export function ProductHeader({ view, channels, onDeleted, onOpenAnalysis }: { view: PassportView; channels: number; onDeleted: () => void; onOpenAnalysis: () => void }) {
  const { product } = view
  const passport = passportStatus(product, view.version, view.claims)
  const [editing, setEditing] = useState(false)
  // A connected channel stands in the way of a delete (BUG-046). Pressing Delete says so before any question; the note is worked out from the
  // channel count on every render, so it goes with the last channel and is never left on screen after its cause is gone.
  const [asked, setAsked] = useState(false)
  if (asked && channels === 0) setAsked(false)
  const blocker = asked ? deleteBlocker(channels) : null
  const [remove, removing] = useAction(async () => {
    await call('products.delete', { id: product.id })
    onDeleted()
  })
  // The site's address at the end of every new post (DEC-044): one switch that takes effect at once, like the settings switches.
  const [setSiteLink, switching] = useAction((next: boolean) => call('products.update', { id: product.id, addSiteLink: next }))
  const [setTagged, tagging] = useAction((next: boolean) => call('products.update', { id: product.id, tagSiteLink: next }))
  const appLocation = useQuery('app.settings.get', undefined, ['settings']).data?.postLocation ?? DEFAULT_POST_LOCATION

  return (
    <div className="obj">
      <ObjectHeader
        title={product.name}
        actions={
          <>
            <Button onClick={() => setEditing((v) => !v)} data-testid="edit-product">
              {editing ? 'Close' : 'Edit details'}
            </Button>
            {channels > 0 ? (
              <Button variant="danger" onClick={() => setAsked(true)} data-testid="delete-product">
                Delete
              </Button>
            ) : (
              <ConfirmAction
                label="Delete"
                question={`Delete "${product.name}" with its sources, passport and version history? This cannot be undone.`}
                confirmLabel="Delete product"
                busyLabel="Deleting…"
                onConfirm={() => remove()}
                testId="delete-product"
                confirmTestId="delete-product-confirm"
              />
            )}
          </>
        }
      />
      {editing ? (
        <Card title="Edit details">
          <EditDetails product={product} onDone={() => setEditing(false)} />
        </Card>
      ) : (
        <dl className="kv" data-testid="product-details">
          <dt>Website</dt>
          <dd>
            {product.websiteUrl ?? (
              <span className="muted">
                No website yet{' '}
                <button type="button" className="link-btn" onClick={() => setEditing(true)} data-testid="add-website">
                  Add website
                </button>
              </span>
            )}
          </dd>
          {product.websiteUrl && (
            <>
              <dt>In posts</dt>
              <dd>
                <Switch
                  checked={product.addSiteLink}
                  disabled={switching.busy}
                  onChange={(next) => void setSiteLink(next)}
                  label="Put the website address at the end of every new post"
                  note="On Instagram the post ends with “Link in bio” instead, because a link in a caption does not work: keep the address in your profile."
                  testId="site-link-switch"
                />
                {product.addSiteLink && (
                  <Switch
                    checked={product.tagSiteLink}
                    disabled={tagging.busy}
                    onChange={(next) => void setTagged(next)}
                    label="Name the platform and the channel in that address"
                    note="The address gets utm tags (for example ?utm_source=telegram&utm_medium=social&utm_campaign=yourchannel), so the analytics of your site can tell which channel a visit came from. The address in the post becomes longer."
                    testId="site-link-tag-switch"
                  />
                )}
                <ErrorNote error={switching.error ?? tagging.error} />
              </dd>
            </>
          )}
          <dt>Description</dt>
          {/* Two lines and "Show full text": the full text is also a source on the Sources tab, and the tabs stay near the top (BUG-037). */}
          <dd>
            {product.description ? (
              <ClampedText text={product.description} lines={2} testId="product-description" toggleTestId="product-description-toggle" />
            ) : (
              <span className="muted">No description yet</span>
            )}
          </dd>
          <dt>Location of posts</dt>
          <dd data-testid="product-location">{product.location ?? <span className="muted">{appLocation} (Settings)</span>}</dd>
          <dt>Status</dt>
          <dd className="row">
            <Badge tone={passport.tone}>{passport.label}</Badge>
            {/* Statements waiting for the owner: a link to the Passport tab, where they are reviewed (BUG-037). */}
            {passport.detail && (
              <a className="badge badge-warn" href={setupHref('passport')} title="Review them on the Passport tab" data-testid="passport-review-link">
                {passport.detail}
              </a>
            )}
            {product.analysisStatus === 'idle' ? (
              // Amber and clickable: it is a step still to do, not a quiet caption (QA findings 42, 48).
              <>
                <Badge tone="warn">{ANALYSIS_LABELS.idle}</Badge>
                <button type="button" className="link-btn" onClick={onOpenAnalysis} title={NOT_ANALYZED_HINT} data-testid="open-analysis">
                  Open Analysis
                </button>
              </>
            ) : (
              <Badge tone={ANALYSIS_TONES[product.analysisStatus]}>{ANALYSIS_LABELS[product.analysisStatus]}</Badge>
            )}
          </dd>
        </dl>
      )}
      {blocker && (
        <div className="note" role="status" data-testid="delete-product-blocked">
          {blocker}{' '}
          <a href={productHref(product.id, 'channels')} data-testid="delete-product-open-channels">
            Open Channels
          </a>
        </div>
      )}
      <ErrorNote error={removing.error} />
    </div>
  )
}
