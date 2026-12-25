// Feeds what a page of Chrome did to the page recorder (DEC-016), in the words the recorder knows.

import type { ConsoleMessage, HTTPRequest, Page } from 'puppeteer-core'
import type { PageRecorder } from './page-recorder'

/** What a request is, in the words the page recorder knows. Pure: a document is the page itself or a frame in it. */
export function requestKind(resourceType: string, inMainFrame: boolean): string {
  if (resourceType === 'document') return inMainFrame ? 'mainFrame' : 'subFrame'
  return resourceType === 'fetch' ? 'xhr' : resourceType
}

/** Chrome says "warn" where the recorder knows "warning". */
export function consoleLevel(type: string): string {
  return type === 'warn' ? 'warning' : type
}

/** What a request of this page is, in the words the page recorder knows. */
export function kindOf(page: Page, request: HTTPRequest): string {
  return requestKind(request.resourceType(), request.frame() === page.mainFrame())
}

/** Feeds what a page did to the recorder (DEC-016). */
export function recordPage(recorder: PageRecorder, page: Page): void {
  page.on('response', (response) => {
    const request = response.request()
    recorder.completed({ method: request.method(), resourceType: kindOf(page, request), url: response.url(), statusCode: response.status() })
  })
  page.on('requestfailed', (request) => {
    recorder.failed({ method: request.method(), resourceType: kindOf(page, request), url: request.url(), error: request.failure()?.errorText })
  })
  page.on('console', (message: ConsoleMessage) => recorder.logged(consoleLevel(message.type()), message.text()))
}
