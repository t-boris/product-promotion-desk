import type { Core } from '../core'
import { ResearchStudies } from './studies'

export function register(core: Core): void {
  const studies = new ResearchStudies(core)
  core.services.research = studies
  core.router.register({
    'research.list': ({ productId }) => studies.list(productId),
    'research.get': (ref) => studies.get(ref),
    'research.create': (input) => studies.create(input),
    'research.update': (ref) => studies.update(ref, ref.version, ref.changes),
    'research.setPaused': (ref) => studies.setPaused(ref, ref.paused),
    'research.cancelScheduled': (ref) => studies.cancelScheduled(ref, ref.opportunityId, ref.scheduledAt)
  })
}
