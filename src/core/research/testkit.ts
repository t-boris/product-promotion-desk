// Test stand-ins for the two steps of a research web search: the call that finds addresses and the call that reads one page.
import type { AiTask } from '../ports'
import type { FakeEngine } from '../testing/fakes'
import { canonicalAddress } from './intake'

export const WEB_FIND = 'research.search.web'
export const WEB_PAGE = 'research.search.page'

/** The address of the page a read task was given (the `url` of its data block). */
export function pageOf(task: AiTask): string {
  const data = /<data>\n([\s\S]*)\n<\/data>/.exec(task.prompt)?.[1]
  return data ? (JSON.parse(data) as { url?: string }).url ?? '' : ''
}

/**
 * A web search that finds these stories: the first step returns their addresses, and the read of each page returns the stories at that
 * address. `issue` is what every page read reports beside its stories.
 */
export function webFinds(engine: FakeEngine, finds: readonly unknown[], issue: string | null = null): void {
  const urlOf = (find: unknown): unknown => (find as { url?: unknown } | null)?.url
  engine.on(WEB_FIND, JSON.stringify({ issue: null, links: finds.map((find) => ({ url: urlOf(find) })) }))
  engine.on(WEB_PAGE, (task) => {
    const address = canonicalAddress(pageOf(task))
    return JSON.stringify({ issue, finds: finds.filter((find) => canonicalAddress(urlOf(find)) === address) })
  })
}
