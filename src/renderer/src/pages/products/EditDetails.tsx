import { useState } from 'react'
import type { Product } from '../../../../shared/types'
import { DEFAULT_POST_LOCATION, MAX_LOCATION_LENGTH } from '../../../../shared/post-location'
import { AiField } from '../../assist/AiField'
import type { Blocked } from '../../assist/block'
import { useAssistBlock } from '../../assist/useAssistBlock'
import { call, useAction, useQuery } from '../../hooks'
import { Button, ErrorNote, Field, useOpenForm } from '../../ui'

interface Details {
  name: string
  websiteUrl: string
  description: string
  /** The product's own place of posts (DEC-005): empty means the one of Settings, which the hint names. */
  location: string
}

const detailsOf = (product: Product): Details => ({ name: product.name, websiteUrl: product.websiteUrl ?? '', description: product.description ?? '', location: product.location ?? '' })

/** The details as they are typed, and the save. */
function useDetailsForm(product: Product) {
  const [details, setDetails] = useState<Details>(() => detailsOf(product))
  const name = details.name.trim()
  const websiteUrl = details.websiteUrl.trim()
  const description = details.description.trim()
  const [save, saving] = useAction(() =>
    call('products.update', { id: product.id, name, websiteUrl: websiteUrl || null, description: description || null, location: details.location.trim() || null })
  )
  const change = (patch: Partial<Details>): void => setDetails((current) => ({ ...current, ...patch }))
  return { details, change, valid: name !== '' && (websiteUrl !== '' || description !== ''), save, saving }
}

export function EditDetails({ product, onDone }: { product: Product; onDone: () => void }) {
  const saveVariant = useOpenForm()
  const { details, change, valid, save, saving } = useDetailsForm(product)
  const appLocation = useQuery('app.settings.get', undefined, ['settings']).data?.postLocation ?? DEFAULT_POST_LOCATION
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
        <input className="input" value={details.name} onChange={(e) => change({ name: e.target.value })} data-testid="edit-product-name" />
      </Field>
      <Field label="Website address">
        <input className="input" value={details.websiteUrl} onChange={(e) => change({ websiteUrl: e.target.value })} data-testid="edit-product-url" />
      </Field>
      <Field label="Location of posts" hint={`Empty: ${appLocation} (Settings). Posts on Instagram and Facebook are published with this place; a channel can have its own.`}>
        <input className="input" value={details.location} maxLength={MAX_LOCATION_LENGTH} placeholder={appLocation} onChange={(e) => change({ location: e.target.value })} data-testid="edit-product-location" />
      </Field>
      <DescriptionField productId={product.id} details={details} onChange={(description) => change({ description })} blocked={blocked} />
      <ErrorNote error={saving.error} />
      <div className="row">
        <Button variant={saveVariant} type="submit" disabled={!valid || saving.busy} data-testid="edit-product-save">
          {saving.busy ? 'Saving…' : 'Save'}
        </Button>
        <Button type="button" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  )
}

/** The description, with the AI beside it; the AI is shown the name and the address so the text fits them. */
function DescriptionField({ productId, details, onChange, blocked }: { productId: string; details: Details; onChange: (description: string) => void; blocked: Blocked | null }) {
  return (
    <AiField
      label="Description"
      hint="Keep a website address or a description: the product needs something to be analyzed from."
      field="product.description"
      productId={productId}
      value={details.description}
      onChange={onChange}
      around={[
        { label: 'Name', text: details.name },
        { label: 'Website address', text: details.websiteUrl }
      ]}
      blocked={blocked}
      testId="edit-product-description-ai"
    >
      {(inputId) => <textarea id={inputId} className="input" value={details.description} onChange={(e) => onChange(e.target.value)} data-testid="edit-product-description" />}
    </AiField>
  )
}
