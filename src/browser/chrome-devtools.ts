// What the application asks of a page of the owner's Chrome through a DevTools session of its own, opened for the one question and closed again.

import type { Page } from 'puppeteer-core'

/** Runs a script in a page as the page's own code and not as a user's gesture. */
export async function evaluateOn(page: Page, expression: string): Promise<unknown> {
  const cdp = await page.createCDPSession()
  try {
    const reply = (await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, userGesture: false })) as { result?: { value?: unknown }; exceptionDetails?: unknown }
    if (reply.exceptionDetails) throw new Error('The page script failed')
    return reply.result?.value
  } finally {
    await cdp.detach().catch(() => undefined)
  }
}

/** The title Chrome records for the tab: no script runs in the page. */
export async function titleOf(page: Page): Promise<string | null> {
  const cdp = await page.createCDPSession().catch(() => null)
  if (!cdp) return null
  try {
    const info = (await cdp.send('Target.getTargetInfo')) as { targetInfo?: { title?: string } }
    return info.targetInfo?.title ?? null
  } catch {
    return null
  } finally {
    await cdp.detach().catch(() => undefined)
  }
}
