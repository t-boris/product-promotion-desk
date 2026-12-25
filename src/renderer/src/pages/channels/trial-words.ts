// The name of a trial's number as the screen writes it at the start of a line.

import { metricName } from '../../../../shared/channel-trial'

export function metricTitle(...of: Parameters<typeof metricName>): string {
  const name = metricName(...of)
  return name.charAt(0).toUpperCase() + name.slice(1)
}
