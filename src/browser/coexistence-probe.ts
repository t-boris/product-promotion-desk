// A probe of the owner's windows next to the AI's page on ONE session (DEC-038), for a REAL browser back end (the owner's Google Chrome, or the
// built-in browser under Electron). A local site on 127.0.0.1 gives every browser session a cookie of its own, so a page can show which session
// it belongs to, and it sees every request. The probe opens a window for the owner while the AI has a page of its own, and checks what the decision
// promises: the two are two pages of ONE session, neither takes control from the other, a turn of the AI in progress is not interrupted by the
// owner's window or by what the owner does in it, an owner's window that goes to a sign-out address (as a page or as a request in the background)
// is noticed, a write of a turn that began before that is refused before it reaches the site, and the AI's own page going to a sign-out address
// is not taken for the owner's doing. Used by the opt-in real-browser test (coexistence-real.test.ts, Chrome) and by a probe script under Electron.
// Never opens a site that is not on 127.0.0.1. Not imported by production code.

import { randomBytes } from 'node:crypto'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { SessionChangedError, TakeoverError, type BrowserService, type BrowserSession } from '../core/ports'
import type { TicketAuthority } from '../core/tickets'
import type { Account } from '../shared/types'
import type { ProbeCheck } from './post-picture-probe'

/** The title carries the session the page belongs to: the site gives each browser session one id, in a cookie. */
const page = (title: string, extra: string): string =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title></head><body><h1>${title}</h1>${extra}</body></html>`

const AI_BODY = `<input id="work" aria-label="Work field" autocomplete="off"><button id="send" type="button">Send</button><p id="result"></p>
<script>
  document.getElementById('send').addEventListener('click', async () => {
    const r = await fetch('/api/work', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ value: document.getElementById('work').value }) })
    document.getElementById('result').textContent = 'Sent ' + r.status
  })
</script>`

/** The owner's page does by itself, a moment after it loads, what the owner does by hand: `?go=` changes the page, `?fetch=` asks for an address in the background. */
const OWNER_BODY = `<input id="own" aria-label="Owner field" autocomplete="off">
<script>
  const q = new URLSearchParams(location.search)
  if (q.get('go')) setTimeout(() => { location.href = q.get('go') }, 500)
  if (q.get('fetch')) setTimeout(() => { fetch(q.get('fetch'), { method: 'POST' }).catch(() => undefined) }, 500)
</script>`

export interface CoexistenceSite {
  server: Server
  base: string
  /** Every request the site saw: "METHOD path" and the session id it came with. */
  hits: { line: string; session: string }[]
  /** What the AI's page sent with its Send button. */
  work: { value: string; session: string }[]
  close(): Promise<void>
}

/** The page the site shows at an address: the AI's, the signed-out one, or (anything else) the owner's. */
function pageAt(path: string, session: string): string {
  if (path === '/ai') return page(`AI page ${session}`, AI_BODY)
  if (path === '/logout') return page(`Signed out ${session}`, '')
  return page(`Owner window ${session}`, OWNER_BODY)
}

/** The session id the browser brought in its cookie, if it has one. */
const sessionCookie = (request: IncomingMessage): string | undefined => /(?:^|;\s*)probe_sid=([0-9a-f]+)/.exec(request.headers.cookie ?? '')?.[1]

/** What the AI's page sent in the body of its request. */
const workValue = (body: string): string => (JSON.parse(body || '{}') as { value?: string }).value ?? ''

/** Answers one request, whose body is `text`, and writes down what the site saw. A browser session that brings no cookie is given one. */
function answer(request: IncomingMessage, text: string, response: ServerResponse, { hits, work }: Pick<CoexistenceSite, 'hits' | 'work'>): void {
  const path = (request.url ?? '').split('?')[0] ?? ''
  const isApi = path.startsWith('/api/')
  const sent = sessionCookie(request)
  const session = sent ?? randomBytes(4).toString('hex')
  hits.push({ line: `${request.method} ${path}`, session })
  const headers: Record<string, string> = { 'content-type': isApi ? 'application/json' : 'text/html' }
  if (!sent) headers['set-cookie'] = `probe_sid=${session}; Path=/`
  if (request.method === 'POST' && path === '/api/work') work.push({ value: workValue(text), session })
  response.writeHead(200, headers).end(isApi ? '{}' : pageAt(path, session))
}

export async function startCoexistenceSite(): Promise<CoexistenceSite> {
  const hits: CoexistenceSite['hits'] = []
  const work: CoexistenceSite['work'] = []
  const server = createServer((request, response) => {
    let text = ''
    request.on('data', (chunk) => (text += chunk))
    request.on('end', () => answer(request, text, response, { hits, work }))
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  return { server, base, hits, work, close: () => new Promise<void>((resolve) => server.close(() => resolve())) }
}

/** What the probe uses of a back end: the port, and what both back ends have besides it. */
export type ProbeService = BrowserService & { hasUserWindow(account: Account): boolean; closeUserWindow(account: Account): void; showUserWindow(account: Account): boolean }

const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

async function until(condition: () => boolean | Promise<boolean>, ms = 15_000): Promise<boolean> {
  for (let waited = 0; waited < ms; waited += 100) {
    if (await condition()) return true
    await pause(100)
  }
  return false
}

const sessionOf = (title: string | undefined): string => /([0-9a-f]{8})$/.exec(title ?? '')?.[1] ?? ''

/** What every part of the probe works with. */
interface Probe {
  service: ProbeService
  account: Account
  site: CoexistenceSite
  base: string
  session: BrowserSession
  /** The AI's page: one for all the turns of the probe, as a mission has. */
  aiTask: ReturnType<BrowserSession['task']>
  /** What the back end said about the owner's windows, in order. */
  events: string[]
  ticket(): ReturnType<TicketAuthority['issue']>
  check(name: string, ok: boolean, detail?: string): void
  closeOwner(): Promise<void>
}

/** The AI has a page of its own, and the site gave the session an id. */
async function aiHasItsOwnPage(probe: Probe): Promise<string> {
  const { base, aiTask, check } = probe
  const ai = await aiTask.withAgentControl(async (p) => {
    await p.goto(`${base}/ai`)
    return { title: await p.read<string>('document.title'), url: await p.url() }
  })
  const sid = sessionOf(ai.title)
  check('the AI works in a page of its own, which carries the session the site gave it', sid.length === 8 && ai.url === `${base}/ai`, ai.title)
  return sid
}

/** A window for the owner: one more window, nothing taken. */
async function ownerWindowTakesNothing(probe: Probe, sid: string): Promise<void> {
  const { service, account, base, session, events, check } = probe
  const opened = await service.openForUser(account, `${base}/owner`)
  check('a window opens for the owner', typeof opened.tabId === 'string' && opened.tabId !== '' && service.hasUserWindow(account), opened.tabId)
  check('...and says so once', events.join() === `${account.id}:opened`, events.join())
  check('...and nobody holds the browser: the AI was not stopped and the owner took nothing', session.control().holder === 'none', JSON.stringify(session.control()))
  const shown = await until(async () => sessionOf((await service.ownerPage?.(account))?.title) !== '')
  const owner = await service.ownerPage?.(account)
  check('the owner window shows its page', shown && owner?.url === `${base}/owner`, JSON.stringify(owner))
  check('the owner window and the AI\'s page are two pages of ONE session (the same cookie)', sessionOf(owner?.title) === sid && sid !== '', `${sessionOf(owner?.title)} vs ${sid}`)
}

/** The AI keeps working in its own page, behind the owner's window. */
async function aiWorksBesideTheOwner(probe: Probe, sid: string): Promise<void> {
  const { service, account, site, base, aiTask, ticket, check } = probe
  const typed = await aiTask.withAgentControl(async (p) => {
    const title = await p.read<string>('document.title')
    await p.fill('#work', 'typed beside the owner', ticket())
    await p.click('#send', ticket())
    let result = ''
    for (let i = 0; i < 40 && !result.startsWith('Sent'); i++) {
      result = await p.read<string>("document.getElementById('result').textContent")
      if (!result.startsWith('Sent')) await pause(150)
    }
    return { title, result, url: await p.url() }
  })
  check('the AI types and sends in its own page while the owner\'s window is open', typed.result === 'Sent 200' && typed.url === `${base}/ai`, JSON.stringify(typed))
  check('...and the site saw it under the same session', site.work.at(-1)?.value === 'typed beside the owner' && site.work.at(-1)?.session === sid, JSON.stringify(site.work.at(-1)))
  check('...and the owner\'s window is where it was', (await service.ownerPage?.(account))?.url === `${base}/owner`)
}

/** Pressing "Open browser" again for the same address brings that window forward and opens nothing more. */
async function sameAddressOpensNoSecondWindow(probe: Probe): Promise<void> {
  const { service, account, base, events, check } = probe
  await service.openForUser(account, `${base}/owner`)
  check('opening the same address again opens no second window and says "opened" no second time', events.join() === `${account.id}:opened`, events.join())
  check('...and the window can be brought to the front', service.showUserWindow(account))
}

/** The owner moves around in their window: the AI is not disturbed and nothing is noticed that does not touch who is signed in. */
async function ownerMovesAround(probe: Probe): Promise<number> {
  const { service, account, base, session, aiTask, check, closeOwner } = probe
  await closeOwner()
  const quiet = session.identityEpoch()
  await service.openForUser(account, `${base}/owner?go=/owner/next`)
  const moved = await until(async () => (await service.ownerPage?.(account))?.url === `${base}/owner/next`)
  check('the owner goes to another page in their window', moved, JSON.stringify(await service.ownerPage?.(account)))
  const title2 = await aiTask.withAgentControl((p) => p.read<string>('document.title'))
  check('...the AI still reads its own page', title2.startsWith('AI page'), title2)
  check('...and an ordinary page is not taken for a change of who is signed in', session.identityEpoch() === quiet, String(session.identityEpoch() - quiet))
  return quiet
}

/** The AI's own page may go to a sign-out address: that is its mission, not the owner's doing. */
async function aiSignOutIsNotCounted(probe: Probe, quiet: number): Promise<void> {
  const { base, session, aiTask, check } = probe
  await aiTask.withAgentControl(async (p) => {
    await p.goto(`${base}/logout`)
    await p.goto(`${base}/ai`)
  })
  check('the AI\'s own page going to a sign-out address is not counted', session.identityEpoch() === quiet, String(session.identityEpoch() - quiet))
}

/** A turn is in progress and the owner opens a window and moves around in it: the turn is not interrupted. */
async function turnIsNotInterrupted(probe: Probe): Promise<void> {
  const { service, account, base, aiTask, check, closeOwner } = probe
  await closeOwner()
  const inTurn = await aiTask.withAgentControl(async (p) => {
    const seen: string[] = []
    await p.goto(`${base}/ai`)
    seen.push((await p.read<string>('document.title')).split(' ')[0] ?? '')
    await service.openForUser(account, `${base}/owner?go=/owner/elsewhere`)
    await pause(1500)
    seen.push((await p.read<string>('document.title')).split(' ')[0] ?? '')
    seen.push(await p.url())
    return seen
  })
  check('a turn of the AI goes on while the owner opens a window and goes to another page in it', inTurn.join() === `AI,AI,${base}/ai`, inTurn.join())
}

/** The owner's window goes to a sign-out address. */
async function ownerSignOutPageIsNoticed(probe: Probe, sid: string): Promise<void> {
  const { service, account, base, session, aiTask, check, closeOwner } = probe
  await closeOwner()
  const beforeOut = session.identityEpoch()
  await service.openForUser(account, `${base}/owner?go=/logout`)
  const sawOut = await until(() => session.identityEpoch() > beforeOut)
  check('the owner\'s window going to a sign-out page is noticed', sawOut, String(session.identityEpoch() - beforeOut))
  const aiAfter = await aiTask.withAgentControl((p) => p.read<string>('document.title'))
  check('...and the AI\'s page is not touched by it', aiAfter.startsWith('AI page') && sessionOf(aiAfter) === sid, aiAfter)
}

/** A sign-out that is a request in the background. */
async function backgroundSignOutIsNoticed(probe: Probe): Promise<void> {
  const { service, account, base, session, check, closeOwner } = probe
  await closeOwner()
  const beforeFetch = session.identityEpoch()
  await service.openForUser(account, `${base}/owner?fetch=/api/accounts/logout/`)
  const sawFetch = await until(() => session.identityEpoch() > beforeFetch)
  check('the owner\'s window asking for a sign-out address in the background is noticed', sawFetch, String(session.identityEpoch() - beforeFetch))
}

/** A write of a turn that began before the owner's window used a sign-out page is refused, and nothing reaches the site. */
async function staleWriteIsRefused(probe: Probe): Promise<void> {
  const { service, account, site, base, session, aiTask, ticket, check, closeOwner } = probe
  await closeOwner()
  const workBefore = site.work.length
  let refused: unknown = null
  try {
    await aiTask.withAgentControl(async (p) => {
      await p.goto(`${base}/ai`)
      const epoch = session.identityEpoch()
      await service.openForUser(account, `${base}/owner?go=/logout`)
      await until(() => session.identityEpoch() > epoch)
      await p.fill('#work', 'must not be typed', ticket())
      await p.click('#send', ticket())
    })
  } catch (error) {
    refused = error
  }
  check('a write of a turn that began before the owner\'s window used a sign-out page is refused', refused instanceof SessionChangedError, refused instanceof Error ? refused.name : String(refused))
  check('...and nothing was sent to the site', site.work.length === workBefore, `${site.work.length - workBefore} sent`)
  const typedInPage = await aiTask.withAgentControl((p) => p.read<string>("document.getElementById('work').value"))
  check('...and nothing was typed in the page', typedInPage !== 'must not be typed', JSON.stringify(typedInPage))
  // The next turn is a new one: the mission itself decides, from the sign-in it reads, whether it may write.
  const next = await aiTask.withAgentControl(async (p) => {
    await p.fill('#work', 'a new turn', ticket())
    return p.read<string>("document.getElementById('work').value")
  })
  check('the next turn can write again', next === 'a new turn', next)
}

/** The app closes the owner's windows: "closed" once, the AI goes on. */
async function closingIsToldOnce(probe: Probe): Promise<void> {
  const { service, account, aiTask, events, check, closeOwner } = probe
  const closedBefore = events.filter((event) => event.endsWith(':closed')).length
  await closeOwner()
  await pause(300)
  check('the owner\'s window is closed and the screen is told once', !service.hasUserWindow(account) && events.filter((event) => event.endsWith(':closed')).length === closedBefore + 1, events.join())
  check('...and there is no window to bring to the front', service.showUserWindow(account) === false)
  const stillAi = await aiTask.withAgentControl((p) => p.read<string>('document.title'))
  check('...and the AI still works in its own page', stillAi.startsWith('AI page'), stillAi)
}

/** The explicit take-over of the AI's own page keeps its lock. */
async function takeOverKeepsItsLock(probe: Probe): Promise<void> {
  const { session, aiTask, check } = probe
  session.takeControl()
  let blocked: unknown = null
  try {
    await aiTask.withAgentControl(async () => 'ran')
  } catch (error) {
    blocked = error
  }
  check('while the owner has taken the AI\'s own page, the AI is stopped', blocked instanceof TakeoverError, blocked instanceof Error ? blocked.name : String(blocked))
  session.releaseControl()
  const resumed = await aiTask.withAgentControl((p) => p.read<string>('document.title')).catch((error: Error) => error.message)
  check('...and works again when it is given back', resumed.startsWith('AI page'), resumed)
}

export async function exerciseCoexistence(service: ProbeService, tickets: TicketAuthority, account: Account, site: CoexistenceSite): Promise<ProbeCheck[]> {
  const checks: ProbeCheck[] = []
  const { base } = site
  const events: string[] = []
  const previous = service.onUserWindowChange
  service.onUserWindowChange = (id, change) => void events.push(`${id}:${change}`)
  const session = service.session(account)
  const aiTask = session.task('probe')
  const probe: Probe = {
    service,
    account,
    site,
    base,
    session,
    aiTask,
    events,
    ticket: () => tickets.issue({ actionId: `probe-${Math.random()}`, contentHash: 'probe', accountId: account.id, destination: `${base}/ai` }),
    check: (name, ok, detail = '') => void checks.push({ name, ok, detail }),
    closeOwner: async () => {
      service.closeUserWindow(account)
      await until(() => !service.hasUserWindow(account))
    }
  }
  // Each part goes on from where the one before it left the pages.
  try {
    const sid = await aiHasItsOwnPage(probe)
    await ownerWindowTakesNothing(probe, sid)
    await aiWorksBesideTheOwner(probe, sid)
    await sameAddressOpensNoSecondWindow(probe)
    const quiet = await ownerMovesAround(probe)
    await aiSignOutIsNotCounted(probe, quiet)
    await turnIsNotInterrupted(probe)
    await ownerSignOutPageIsNoticed(probe, sid)
    await backgroundSignOutIsNoticed(probe)
    await staleWriteIsRefused(probe)
    await closingIsToldOnce(probe)
    await takeOverKeepsItsLock(probe)
  } finally {
    service.onUserWindowChange = previous
    service.closeUserWindow(account)
    await aiTask.close()
  }
  return checks
}
