import type { ResearchDrilldownOptions } from '../../../../shared/research-filters'
import type { Id } from '../../../../shared/types'

/** Opens the stories behind a number: what they are, which they are, and what the number belongs to. */
export type OnDrilldown = (label: string, evidenceIds: Id[], options?: ResearchDrilldownOptions) => void
