import type { Product } from '../../../shared/types'
import { useQuery } from '../hooks'
import { RESEARCH_NEW_HREF, parseResearchHash, researchHref } from '../route'
import { useHash } from '../use-hash'
import { ProductScreen } from './ProductScreen'
import { StudyForm } from './research/StudyForm'
import { StudyList } from './research/StudyList'
import { StudyWorkspace } from './research/StudyWorkspace'
import './research.css'

export function ResearchPage() {
  return (
    <ProductScreen title="Research" subtitle="Ask a question about your buyers, collect their stories and record what you decide" nextStage={false}>
      {(product) => <Studies product={product} />}
    </ProductScreen>
  )
}

// ProductScreen keys the entire subtree by product. Switching products unmounts the previous study,
// loads only the product-scoped study and resets all filters, drill-downs and forms.
function Studies({ product }: { product: Product }) {
  const route = parseResearchHash(useHash())
  const studies = useQuery('research.list', { productId: product.id }, ['research'])

  if (route.creating) {
    return (
      <StudyForm
        productId={product.id}
        onCancel={() => (window.location.hash = researchHref())}
        onSaved={(id) => { studies.reload(); window.location.hash = researchHref(id, 'assumptions') }}
      />
    )
  }

  if (route.studyId) {
    // The product-scoped detail route is authoritative. The list may be stale immediately after creation.
    return <StudyWorkspace key={`${product.id}:${route.studyId}`} product={product} studyId={route.studyId} tab={route.tab} />
  }

  return (
    <StudyList
      studies={studies.data}
      error={studies.error}
      onOpen={(id) => (window.location.hash = researchHref(id, 'assumptions'))}
      onNew={() => (window.location.hash = RESEARCH_NEW_HREF)}
    />
  )
}
