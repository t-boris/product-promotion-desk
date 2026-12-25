import type { Product } from '../../../../shared/types'
import { call, useAction } from '../../hooks'
import { setupHref } from '../../route'
import { Badge, ErrorNote, Switch } from '../../ui'
import { ClampedText } from './ClampedText'
import { ANALYSIS_LABELS, ANALYSIS_TONES } from './labels'
import { NOT_ANALYZED_HINT, type StatusLine } from './product-status'

/** The site's address at the end of every new post (DEC-044): one switch that takes effect at once, like the settings switches. */
export function useSiteLink(productId: string) {
  const [setSiteLink, switching] = useAction((next: boolean) => call('products.update', { id: productId, addSiteLink: next }))
  const [setTagged, tagging] = useAction((next: boolean) => call('products.update', { id: productId, tagSiteLink: next }))
  return { setSiteLink, switching, setTagged, tagging }
}

type SiteLink = ReturnType<typeof useSiteLink>

function SiteLinkSwitches({ product, siteLink }: { product: Product; siteLink: SiteLink }) {
  const { setSiteLink, switching, setTagged, tagging } = siteLink
  return (
    <>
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
    </>
  )
}

function AnalysisStatus({ status, onOpenAnalysis }: { status: Product['analysisStatus']; onOpenAnalysis: () => void }) {
  if (status !== 'idle') return <Badge tone={ANALYSIS_TONES[status]}>{ANALYSIS_LABELS[status]}</Badge>
  // Amber and clickable: it is a step still to do, not a quiet caption (QA findings 42, 48).
  return (
    <>
      <Badge tone="warn">{ANALYSIS_LABELS.idle}</Badge>
      <button type="button" className="link-btn" onClick={onOpenAnalysis} title={NOT_ANALYZED_HINT} data-testid="open-analysis">
        Open Analysis
      </button>
    </>
  )
}

interface ProductDetailsProps {
  product: Product
  passport: StatusLine
  siteLink: SiteLink
  /** The place of posts in Settings, shown while the product has none of its own. */
  appLocation: string
  onAddWebsite: () => void
  onOpenAnalysis: () => void
}

/** What is known about the product, at rest. */
export function ProductDetails({ product, passport, siteLink, appLocation, onAddWebsite, onOpenAnalysis }: ProductDetailsProps) {
  return (
    <dl className="kv" data-testid="product-details">
      <dt>Website</dt>
      <dd>
        {product.websiteUrl ?? (
          <span className="muted">
            No website yet{' '}
            <button type="button" className="link-btn" onClick={onAddWebsite} data-testid="add-website">
              Add website
            </button>
          </span>
        )}
      </dd>
      {product.websiteUrl && (
        <>
          <dt>In posts</dt>
          <dd>
            <SiteLinkSwitches product={product} siteLink={siteLink} />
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
        <AnalysisStatus status={product.analysisStatus} onOpenAnalysis={onOpenAnalysis} />
      </dd>
    </dl>
  )
}
