// The report of what a page of Chrome shows and did (DEC-016): its readable text, the messages the site shows, a picture, and what the recorder kept.
// Read-only: nothing is clicked or typed, and the value of a form field is never read.

import type { Page } from 'puppeteer-core'
import type { PageReport } from '../shared/types'
import type { PageRecorder } from './page-recorder'
import { addressOf } from './page-report'
import { pageReadingScript, type PageReading } from './page-scripts'

/** The width of the picture kept in a report: the same as the built-in browser's. */
const REPORT_PICTURE_WIDTH = 1000

type ReadPage = <T>(script: string) => Promise<T>

/** The page a report is about, whose it is, and how its scripts are run. */
export interface ReportedPage {
  page: Page
  where: PageReport['where']
  read: ReadPage
}

/** The report, not saved yet, and the picture in its full size, which is saved next to it. */
export async function takeReport({ page, where, read }: ReportedPage, recorder: PageRecorder): Promise<{ report: PageReport; png: Buffer | null }> {
  const reading = await readWords(read)
  const png = await picture(page)
  const small = png ? await scaledPicture(read, page, REPORT_PICTURE_WIDTH) : null
  const report: PageReport = {
    takenAt: new Date().toISOString(),
    where,
    address: addressOf(page.url()),
    title: reading.title,
    alerts: reading.alerts,
    text: reading.text,
    requests: recorder.recentRequests(),
    consoleErrors: recorder.consoleErrors(),
    screenshot: small ? `data:image/png;base64,${small.toString('base64')}` : null,
    savedAs: null
  }
  return { report, png }
}

/** What the page says; empty when it does not answer. */
async function readWords(read: ReadPage): Promise<Pick<PageReport, 'title' | 'alerts' | 'text'>> {
  const reading = await read<PageReading>(pageReadingScript()).catch(() => null)
  return { title: reading?.title ?? '', alerts: reading?.alerts ?? [], text: reading?.text ?? '' }
}

/** A picture of the visible part of the page; null when it cannot be taken. */
async function picture(page: Page): Promise<Buffer | null> {
  try {
    return Buffer.from(await page.screenshot({ type: 'png' }))
  } catch {
    return null
  }
}

/** The same picture, scaled to `width` when the page is wider. */
async function scaledPicture(read: ReadPage, page: Page, width: number): Promise<Buffer | null> {
  try {
    const [innerWidth, innerHeight] = await read<[number, number]>('[window.innerWidth, window.innerHeight]')
    if (innerWidth <= width) return await picture(page)
    const bytes = await page.screenshot({ type: 'png', clip: { x: 0, y: 0, width: innerWidth, height: innerHeight, scale: width / innerWidth } })
    return Buffer.from(bytes)
  } catch {
    return null
  }
}
