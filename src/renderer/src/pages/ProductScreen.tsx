import type { ReactNode } from 'react'
import type { Product } from '../../../shared/types'
import { useCurrentProduct } from '../product-context'
import { NEW_PRODUCT_HREF, type ProductTab } from '../route'
import { EmptyState, ErrorNote, Loading, OpenFormsScope, Page } from '../ui'
import { CloudFirstRun } from './cloud/CloudFirstRun'
import { NextStage } from './products/LaunchPath'
import { websiteHost } from './products/product-status'
import { ProductScope } from './products/ProductScope'

/** What a screen of the current product shows while there is none: the list loading, its error, or the way to add the first product. */
export function NoProduct({ loading, error }: { loading: boolean; error: string | null }) {
  if (error) return <ErrorNote error={error} />
  if (loading) return <Loading what="Loading products" />
  return (
    <EmptyState
      fill
      art="product"
      title="No products yet"
      action={
        <>
          <a className="btn btn-primary" href={NEW_PRODUCT_HREF} data-testid="add-first-product">
            Add your first product
          </a>
          {/* A fresh computer of an owner who already works on another one: the way to the work in the cloud copy. */}
          <CloudFirstRun />
        </>
      }
    >
      A name plus a website address or a short description is enough to start. The app builds a passport from it for you to approve. Nothing is sent anywhere until you approve it.
    </EmptyState>
  )
}

/** The body built for one product: inside the product's launch path when the screen is a place of it, on its own otherwise. */
function ProductBody({ product, tab, nextStage, children }: { product: Product; tab: ProductTab | undefined; nextStage: boolean; children: (product: Product) => ReactNode }) {
  if (!tab) return children(product)
  return (
    <ProductScope productId={product.id}>
      {() => (
        <>
          {nextStage && <NextStage tab={tab} />}
          {children(product)}
        </>
      )}
    </ProductScope>
  )
}

/**
 * A screen that shows the current product's work (DEC-037): the page header names the product, the body is built for it and is
 * rebuilt when another product is chosen, so nothing typed for one product is carried to the next. With a `tab` the screen is a place of
 * the launch path: it reads the path, so that the path decides whether the screen or the next stage holds the filled button.
 */
export function ProductScreen({ title, subtitle, tab, actions, fill = false, withWebsite = false, nextStage = true, children }: { title: string; subtitle: string; tab?: ProductTab; /** False on a screen whose own work is the page (Channels): the link to the path's next stage is not drawn above it. */ nextStage?: boolean; /** The page is as tall as the window and its panes scroll on their own (a list with a page beside it). */ fill?: boolean; /** The header names the product's website after its name (the Overview does). */ withWebsite?: boolean; /** The page header's buttons and controls (a period, a refresh), on the right. */ actions?: ReactNode; children: (product: Product) => ReactNode }) {
  const { current, loading, error } = useCurrentProduct()
  return (
    // One scope for the page: a form opened on demand owns the screen's filled button while it is open.
    <OpenFormsScope>
      <Page title={title} fill={fill} subtitle={current ? [current.name, withWebsite && current.websiteUrl ? websiteHost(current.websiteUrl) : null, subtitle].filter(Boolean).join(' · ') : subtitle} actions={current ? actions : undefined}>
        {current ? (
          <ProductBody key={current.id} product={current} tab={tab} nextStage={nextStage}>
            {children}
          </ProductBody>
        ) : (
          <NoProduct loading={loading} error={error} />
        )}
      </Page>
    </OpenFormsScope>
  )
}
