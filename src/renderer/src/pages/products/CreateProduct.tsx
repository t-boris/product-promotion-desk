import { useId } from 'react'
import type { Product } from '../../../../shared/types'
import type { Blocked } from '../../assist/block'
import { useAssistBlock } from '../../assist/useAssistBlock'
import { Button, Card, ErrorNote, Field, Hint, useOpenForm } from '../../ui'
import { useNewProduct, type NewProductState } from './use-new-product'

/** The website address with the AI beside it: it reads the site and fills the fields that are empty. */
function WebsiteField({ product, blocked }: { product: NewProductState; blocked: Blocked | null }) {
  const websiteId = useId()
  const { form, change, fillFromSite, filling, siteNote } = product
  return (
    <div className="field ai-field">
      <div className="field-head">
        <label className="field-label" htmlFor={websiteId}>
          Website address
        </label>
        <Button variant="secondary" onClick={() => void fillFromSite()} disabled={form.websiteUrl.trim() === '' || blocked !== null || filling.busy} data-testid="product-fill-from-site">
          {filling.busy ? 'Reading the site…' : 'Fill from the website'}
        </Button>
      </div>
      <input id={websiteId} className="input" value={form.websiteUrl} onChange={(e) => change({ websiteUrl: e.target.value })} placeholder="https://example.com" data-testid="product-url" autoFocus />
      <span className="hint">The AI can read the site and fill the name and the description. The application also reads the site (and its pricing or about pages) when you run the analysis.</span>
      {blocked && (
        <Hint tone="warn" data-testid="product-fill-blocked">
          {blocked.text} <a href={blocked.fix.href}>{blocked.fix.label}</a>
        </Hint>
      )}
      <ErrorNote error={filling.error} />
      {siteNote && (
        <p className="hint" role="status" data-testid="product-fill-note">
          {siteNote}
        </p>
      )}
    </div>
  )
}

/**
 * A product starts from a website address and/or a description, and a name. The AI can read the site and fill the name and the description
 * (only the fields that are empty: what is typed stays). Everything else is added later.
 */
export function CreateProduct({ onCreated, onCancel }: { onCreated: (product: Product) => void; onCancel: () => void }) {
  const submitVariant = useOpenForm()
  const { blocked } = useAssistBlock()
  const product = useNewProduct(onCreated)
  const { form, change, creating } = product

  return (
    <Card title="New product">
      <form onSubmit={(e) => void product.submit(e)} data-testid="create-product-form">
        <WebsiteField product={product} blocked={blocked} />
        <Field label="Name">
          <input className="input" value={form.name} onChange={(e) => change({ name: e.target.value })} placeholder="Natal Mystic" data-testid="product-name" />
        </Field>
        <Field label="Description" hint="Your own words about what the product does. You can use this instead of a website.">
          <textarea className="input" value={form.description} onChange={(e) => change({ description: e.target.value })} data-testid="product-description" />
        </Field>
        {product.needsSource && (
          <p className="muted small" data-testid="create-product-hint">
            Enter a website address or a description so there is something to start from.
          </p>
        )}
        <ErrorNote error={creating.error} />
        <div className="row">
          <Button variant={submitVariant} type="submit" disabled={!product.canSubmit} data-testid="create-product-submit">
            {creating.busy ? 'Creating…' : 'Create product'}
          </Button>
          <Button type="button" onClick={onCancel} data-testid="create-product-cancel">
            Cancel
          </Button>
        </div>
      </form>
    </Card>
  )
}
