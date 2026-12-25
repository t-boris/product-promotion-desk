import { useState } from 'react'
import { DEFAULT_POST_LOCATION } from '../../../../shared/post-location'
import type { PassportView, Product } from '../../../../shared/types'
import { call, useAction, useQuery } from '../../hooks'
import { productHref } from '../../route'
import { Button, Card, ConfirmAction, ErrorNote, ObjectHeader } from '../../ui'
import { EditDetails } from './EditDetails'
import { ProductDetails, useSiteLink } from './ProductDetails'
import { deleteBlocker, passportStatus } from './product-status'

/**
 * A connected channel stands in the way of a delete (BUG-046). Pressing Delete says so before any question; the note is worked out from the
 * channel count on every render, so it goes with the last channel and is never left on screen after its cause is gone.
 */
function useDeleteBlocker(channels: number): { blocker: string | null; ask: () => void } {
  const [asked, setAsked] = useState(false)
  if (asked && channels === 0) setAsked(false)
  return { blocker: asked ? deleteBlocker(channels) : null, ask: () => setAsked(true) }
}

/** Delete: with a connected channel the press only says what stands in the way; without one it asks and deletes. */
function DeleteProduct({ product, channels, onBlocked, onDelete }: { product: Product; channels: number; onBlocked: () => void; onDelete: () => Promise<unknown> }) {
  if (channels > 0) {
    return (
      <Button variant="danger" onClick={onBlocked} data-testid="delete-product">
        Delete
      </Button>
    )
  }
  return (
    <ConfirmAction
      label="Delete"
      question={`Delete "${product.name}" with its sources, passport and version history? This cannot be undone.`}
      confirmLabel="Delete product"
      busyLabel="Deleting…"
      onConfirm={onDelete}
      testId="delete-product"
      confirmTestId="delete-product-confirm"
    />
  )
}

function DeleteBlocked({ productId, reason }: { productId: string; reason: string }) {
  return (
    <div className="note" role="status" data-testid="delete-product-blocked">
      {reason}{' '}
      <a href={productHref(productId, 'channels')} data-testid="delete-product-open-channels">
        Open Channels
      </a>
    </div>
  )
}

export function ProductHeader({ view, channels, onDeleted, onOpenAnalysis }: { view: PassportView; channels: number; onDeleted: () => void; onOpenAnalysis: () => void }) {
  const { product } = view
  const [editing, setEditing] = useState(false)
  const { blocker, ask: askBlocked } = useDeleteBlocker(channels)
  const [remove, removing] = useAction(async () => {
    await call('products.delete', { id: product.id })
    onDeleted()
  })
  // Kept here and not in the details: a refusal of a switch is still said after the edit form was open.
  const siteLink = useSiteLink(product.id)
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
            <DeleteProduct product={product} channels={channels} onBlocked={askBlocked} onDelete={() => remove()} />
          </>
        }
      />
      {editing ? (
        <Card title="Edit details">
          <EditDetails product={product} onDone={() => setEditing(false)} />
        </Card>
      ) : (
        <ProductDetails
          product={product}
          passport={passportStatus(product, view.version, view.claims)}
          siteLink={siteLink}
          appLocation={appLocation}
          onAddWebsite={() => setEditing(true)}
          onOpenAnalysis={onOpenAnalysis}
        />
      )}
      {blocker && <DeleteBlocked productId={product.id} reason={blocker} />}
      <ErrorNote error={removing.error} />
    </div>
  )
}
