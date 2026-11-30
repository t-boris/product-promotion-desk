import type { MetricSnapshot } from '../../../../shared/types'
import { getLocaleTag } from '../../i18n'

const formatters = {
  'en-US': new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }),
  'ru-RU': new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 })
}

/** The only place that decides how a metric reads: a number, or null meaning "Unavailable" (never "0"). */
export function metricDisplay(metric: Pick<MetricSnapshot, 'available' | 'value'>): string | null {
  return metric.available && metric.value !== null ? formatters[getLocaleTag()].format(metric.value) : null
}
