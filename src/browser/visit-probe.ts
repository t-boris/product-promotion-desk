// The page of a visit and its camera on the real Electron (REQ-012): run by visit-real.test.ts as an Electron program of its own, with its data in a
// folder it is given and every window out of sight. Checks what cannot be shown with fakes: the size of what is captured in each shape, that the page is
// drawn while nobody sees it and while another window covers it, and that no picture shows a password field. Not imported by production code.

import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { app, BaseWindow } from 'electron'
import { runProcess } from '../ai/process'
import { BrowserToolbox } from '../core/browser-agent/toolbox'
import { visitSite } from '../core/browser-agent/visit'
import { encodeRecording } from '../core/reel/recording'
import type { VisitPage } from '../core/ports'
import { FakeClock } from '../core/testing/fakes'
import { TicketAuthority } from '../core/tickets'
import { VISIT_WINDOW } from '../shared/reel'
import { ElectronBrowserService } from './electron-browser-service'
import { SITE_PASSWORD, startVisitSite, type VisitSite } from './visit-probe-site'

const [folder, ffmpeg] = [process.env.PPD_PROBE_DIR ?? '', process.env.PPD_PROBE_FFMPEG ?? '']
const checks: { name: string; ok: boolean; detail: string }[] = []
const check = (name: string, ok: boolean, detail = ''): void => void checks.push({ name, ok, detail })
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

interface Look {
  width: number
  height: number
  /** The points in the colour of a password field, and how many greys there are (a blank picture has one). */
  secret: number
  shades: number
  /** The blue strip at the right edge of the page stands at the right edge of the picture, from the top to the bottom: the page fills it. */
  whole: boolean
}

function look(path: string): Look {
  const log = spawnSync(ffmpeg, ['-hide_banner', '-i', path], { encoding: 'utf8' }).stderr
  const size = /Video:.*?\b(\d{2,5})x(\d{2,5})\b/.exec(log)
  const { stdout } = spawnSync(ffmpeg, ['-v', 'error', '-i', path, '-frames:v', '1', '-vf', 'scale=iw/4:ih/4:flags=neighbor', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 1 << 28 })
  let secret = 0
  const [w, h] = [Math.floor(Number(size?.[1]) / 4), Math.floor(Number(size?.[2]) / 4)]
  const blue = (x: number, y: number): boolean => {
    const i = (y * w + x) * 3
    return (stdout[i + 2] as number) > 150 && (stdout[i] as number) < 90 && (stdout[i + 1] as number) < 90
  }
  const whole = [2, h >> 1, h - 3].every((y) => blue(w - 2, y) && !blue(w - 14, y))
  const shades = new Set<number>()
  for (let i = 0; i < stdout.length; i += 3) {
    const [r, g, b] = [stdout[i] as number, stdout[i + 1] as number, stdout[i + 2] as number]
    if (r > 180 && g < 90 && b > 180) secret += 1
    shades.add((r + g + b) >> 4)
  }
  return { width: Number(size?.[1]), height: Number(size?.[2]), secret, shades: shades.size, whole }
}

const js = (page: VisitPage, script: string): Promise<unknown> => page.withPage((p) => p.read(script))

/** One visit under the eyes of the probe: its page, and what its pictures must be. */
interface Stage {
  name: string
  dir: string
  page: VisitPage
  origin: string
  /** The size of what is captured. */
  width: number
  height: number
}

/** The page as it opens, and a screenshot of it. */
async function checkHome({ name, dir, page, origin, width, height }: Stage, window: { width: number; height: number }): Promise<void> {
  await page.withPage((p) => p.goto(`${origin}/`))
  check(`${name}: the page has the size of the shape`, (await js(page, '[innerWidth, innerHeight].join("x")')) === `${window.width}x${window.height}`)
  await page.record(join(dir, 'frames'))
  await sleep(700)
  const home = join(dir, 'home.png')
  const size = await page.screenshot(home)
  const seen = look(home)
  check(`${name}: a screenshot has the captured size`, size?.width === width && size.height === height && seen.width === width && seen.height === height, `${seen.width}x${seen.height}`)
  check(`${name}: a screenshot shows the page`, seen.whole && seen.shades > 10, `shades ${seen.shades}`)
  await js(page, 'scrollTo({top: 500, behavior: "smooth"})')
  await sleep(600)
}

/** Covered by another window, and then a page of another process: the case in which a window stops drawing. */
async function checkCovered({ name, page, origin }: Stage, cover: BaseWindow): Promise<void> {
  cover.setFocusable(false)
  cover.showInactive()
  await sleep(500)
  await page.withPage((p) => p.goto(`${origin}/services`))
  await sleep(400)
  check(`${name}: a page of another process is drawn in a covered window`, Number(await js(page, 'new Promise((done) => { let n = 0; const t = () => { n += 1; requestAnimationFrame(t) }; t(); setTimeout(() => done(n), 500) })')) > 15)
  cover.hide()
}

/** The entry of a password, shown and hidden again, while the recording runs. */
async function checkPassword({ name, dir, page, origin }: Stage): Promise<void> {
  await sleep(400)
  const before = page.recordedMs()
  await page.withPage((p) => p.goto(`${origin}/signin`))
  await js(page, `(() => { const p = document.getElementById('pw'); p.focus(); p.value = ${JSON.stringify(SITE_PASSWORD)}; })()`)
  await sleep(300)
  check(`${name}: a password field is noticed`, await page.passwordShown())
  await js(page, `document.getElementById('show').click()`)
  check(`${name}: a password that is being shown is noticed`, (await page.passwordShown()) && (await js(page, `document.getElementById('pw').type`)) === 'text')
  check(`${name}: no screenshot and no picture then`, (await page.screenshot(join(dir, 'secret.png'))) === null && (await page.picture(400)) === null && !existsSync(join(dir, 'secret.png')))
  await sleep(1_500)
  const waited = page.recordedMs() - before
  check(`${name}: the recording stands still meanwhile`, waited < 700, `${waited} ms of more than 1800`)
  await js(page, `document.querySelector('form').submit()`)
  await sleep(1_500)
  check(`${name}: a screenshot right after the sign-in`, (await page.screenshot(join(dir, 'inside.png'))) !== null && look(join(dir, 'inside.png')).secret === 0 && look(join(dir, 'inside.png')).whole)
  const picture = await page.picture(400)
  check(`${name}: a small picture for the screen`, picture !== null && picture.startsWith('data:image/jpeg;base64,') && picture.length < 200_000, `${picture?.length ?? 0} characters`)
}

/** As when the owner has the window open: the page is drawn at the size of the window. (Without showing it: nobody asked to see a probe.) */
async function checkWatched({ name, dir, page, origin, width }: Stage): Promise<void> {
  const fit = (seen: boolean): void => (page as unknown as { fit(seen: boolean): void }).fit(seen)
  fit(true)
  await page.withPage((p) => p.goto(`${origin}/`))
  await sleep(900)
  check(`${name}: a screenshot of a page the owner looks at`, (await page.screenshot(join(dir, 'seen.png')))?.width === width && look(join(dir, 'seen.png')).whole)
  await sleep(600)
  fit(false)
  await sleep(600)
}

/** A pause of the recording, and what follows it. */
async function checkPause({ name, page, origin }: Stage): Promise<void> {
  await page.pause()
  const paused = page.recordedMs()
  await js(page, 'scrollTo(0, 0)')
  await sleep(500)
  check(`${name}: a pause stops the clock`, page.recordedMs() === paused)
  await page.resume()
  await page.withPage((p) => p.goto(`${origin}/`))
  await sleep(700)
  await page.pause()
}

/** The eye of the probe is tried on a picture that does show the field, taken past the rules. */
async function checkEye({ name, dir, page, origin }: Stage): Promise<void> {
  const eye = join(dir, 'eye.png')
  await page.withPage((p) => p.goto(`${origin}/signin`))
  await sleep(400)
  const raw = (await (page as unknown as { cdp(method: string, params: object): Promise<{ data: string }> }).cdp('Page.captureScreenshot', { format: 'png' })).data
  writeFileSync(eye, Buffer.from(raw, 'base64'))
  check(`${name}: the probe sees a password field where there is one`, look(eye).secret > 200, `${look(eye).secret} points`)
}

/** Every picture of the recording, and the video made of them. */
async function checkRecording(stage: Stage): Promise<void> {
  const { name, dir, page, width, height } = stage
  const frames = page.frames()
  const looks = [...new Set(frames.map((frame) => frame.path))].map((path) => ({ path, ...look(path) }))
  const wrong = looks.filter((one) => one.width !== width || one.height !== height)
  check(`${name}: every picture of the recording has the captured size`, looks.length > 20 && wrong.length === 0, `${looks.length} pictures, ${wrong.length} of another size`)
  const part = looks.filter((one) => !one.whole || one.shades < 7)
  check(`${name}: the page fills every picture`, part.length === 0, part.map((one) => one.path.split('/').at(-1)).join(', '))
  await checkEye(stage)
  const bad = looks.filter((one) => one.secret > 0)
  check(`${name}: no picture of the recording shows a password field`, bad.length === 0, bad.map((one) => one.path).join(', '))
  const video = join(dir, 'recording.mp4')
  const made = await encodeRecording({ ffmpeg, run: runProcess }, frames, video)
  check(`${name}: the recording`, made.width === width && made.height === height && Math.abs(made.seconds * 1000 - page.recordedMs()) < 80, `${made.width}x${made.height}, ${made.seconds.toFixed(2)} s for ${page.recordedMs()} ms`)
}

async function shape(service: ElectronBrowserService, site: VisitSite, name: string, window: { width: number; height: number; scale: number }): Promise<void> {
  const dir = join(folder, name.replace(':', 'x'))
  mkdirSync(dir, { recursive: true })
  const width = Math.round(window.width * window.scale)
  const height = Math.round(window.height * window.scale)
  const page = await service.openVisit({ partition: `persist:reel-probe-${name.replace(':', 'x')}`, window, title: 'Probe' })
  const cover = new BaseWindow({ show: false, width: 1600, height: 1300, x: 0, y: 0, backgroundColor: '#101014' })
  const stage: Stage = { name, dir, page, origin: site.origin, width, height }
  try {
    await checkHome(stage, window)
    await checkCovered(stage, cover)
    await checkPassword(stage)
    await checkWatched(stage)
    await checkPause(stage)
    await checkRecording(stage)
  } finally {
    cover.destroy()
    await page.close()
  }
}

/** An AI at work on one page of the site: what it was made to ask, what it does and what it sees. */
interface Desk {
  /** The questions about a press: "submit: Continue". */
  asked: string[]
  signIns(): number
  act(tool: string, name: string, more?: object): Promise<string>
  see(): Promise<string>
}

/** Opens a page of the site for an AI whose every question about a press is answered with `allow`. */
async function openDesk(page: VisitPage, site: VisitSite, path: string, allow: boolean): Promise<Desk> {
  const asked: string[] = []
  let signIns = 0
  await page.withPage((p) => p.goto(`${site.origin}${path}`))
  const toolbox = new BrowserToolbox({
    withPage: (work) => page.withPage(work), hosts: ['127.0.0.1'], values: {}, sleep, say: () => undefined, ask: async () => '', note: () => undefined, report: () => undefined,
    visit: {
      site: visitSite(site.origin), language: 'en', titles: ['One'], minGapMs: 0, planned: () => undefined, stepStarted: async () => undefined, stepDone: async () => undefined, at: () => undefined, ended: () => undefined,
      askSignIn: async () => ((signIns += 1), true),
      askPermission: async ({ press, kind }) => (asked.push(`${kind}: ${press}`), allow)
    }
  })
  const see = async (): Promise<string> => (await toolbox.call('browser_snapshot', {})).text
  const act = async (tool: string, name: string, more: object = {}): Promise<string> => {
    const line = (await see()).split('\n').find((one) => /^\W*e\d+/.test(one) && one.includes(name))
    return (await toolbox.call(tool, { ref: /e\d+/.exec(line ?? '')?.[0] ?? `no ${name}`, ...more })).text
  }
  await toolbox.call('visit_step', { step: 1 })
  return { asked, signIns: () => signIns, see, act }
}

type OpenDesk = (path: string, allow: boolean) => Promise<Desk>

/** Which controls are asked about, and that none of those is pressed after a no. */
async function checkPresses(open: OpenDesk, site: VisitSite): Promise<void> {
  for (const [name, wanted] of [
    ['"Continue"', 'submit: Continue'], ['"Next step"', 'submit: Next step'], ['Оплатить', 'buy: Оплатить'], ['"Show more"', 'buy: Buy now'], ['"14"', 'submit: 14'], ['"15"', 'submit: 15'],
    ['"Exit"', 'submit: Exit'], ['"Delete"', 'delete: Delete'], ['"Subscribe"', 'submit: Subscribe'], ['"Say hello"', ''], ['"Pick a time"', ''], ['"Order history"', ''], ['"Search"', '']
  ] as const) {
    const before = site.sent.length
    const desk = await open('/controls', false)
    const said = await desk.act('browser_click', name)
    await sleep(200)
    check(`rules: ${name} ${wanted ? 'asks and is not pressed' : 'is pressed without a question'}`, desk.asked.join() === wanted && site.sent.length === before && (wanted !== '' || said.startsWith('Clicked')), `${desk.asked.join()} ${said.slice(0, 90)}`)
  }
}

/** A form goes once after a yes, and never after a no. */
async function checkSending(open: OpenDesk, site: VisitSite): Promise<void> {
  const no = await open('/controls', false)
  const before = site.sent.length
  await no.act('browser_select', '"Day"', { option: 'Monday' })
  check('rules: a choice that sends its form asks, and nothing is sent after a no', no.asked.join() === 'submit: Monday' && site.sent.length === before, no.asked.join())
  const yes = await open('/controls', true)
  await yes.act('browser_select', '"Day"', { option: 'Monday' })
  await sleep(400)
  check('rules: after a yes the form goes once', site.sent.length === before + 1 && site.sent.at(-1) === 'POST /send day=Monday', site.sent.slice(before).join())
  const pressed = await open('/controls', true)
  await pressed.act('browser_click', '"Continue"')
  await sleep(400)
  check('rules: a press the owner allowed is made once', site.sent.length === before + 2 && site.sent.at(-1) === 'POST /send who=Anna', site.sent.slice(before).join())
}

/** A sign-in is the owner's: the AI neither types there nor sees the password. */
async function checkSignIn(open: OpenDesk, page: VisitPage): Promise<void> {
  const door = await open('/signin', true)
  await door.act('browser_type', '"Email"', { value: 'anna@mail.example' })
  check('rules: a field beside a password asks for the sign-in, and nothing is typed', door.signIns() === 1 && (await js(page, `document.querySelector('[name=email]').value`)) === '')
  await js(page, `(() => { document.getElementById('pw').value = ${JSON.stringify(SITE_PASSWORD)}; document.getElementById('show').click() })()`)
  check('rules: the AI is not shown a password whose text is showing', !(await door.see()).includes(SITE_PASSWORD))
}

/** The rules of what may be pressed, on a real page: what the page says about its controls, and the forms that are sent without looking like it. */
async function rules(service: ElectronBrowserService, site: VisitSite): Promise<void> {
  const page = await service.openVisit({ partition: 'persist:reel-probe-rules', window: VISIT_WINDOW['16:9'], title: 'Probe' })
  const open: OpenDesk = (path, allow) => openDesk(page, site, path, allow)
  try {
    await checkPresses(open, site)
    await checkSending(open, site)
    await checkSignIn(open, page)
  } finally {
    await page.close()
  }
}

app.setPath('userData', join(folder, 'electron'))
app.setActivationPolicy('accessory')
app.on('window-all-closed', () => undefined)
void app.whenReady().then(async () => {
  const site = await startVisitSite()
  const service = new ElectronBrowserService(new TicketAuthority(new FakeClock()))
  let took = false
  app.on('browser-window-focus', () => (took = true))
  app.on('did-become-active', () => (took = true))
  try {
    for (const [name, window] of Object.entries(VISIT_WINDOW)) await shape(service, site, name, window)
    // Higher than any screen it can be on.
    await shape(service, site, 'higher', { width: 540, height: 1800, scale: 1 })
    await rules(service, site)
    const refused = await service.openVisit({ partition: 'persist:account-1', window: VISIT_WINDOW['1:1'], title: 'Probe' }).then(() => false, () => true)
    check('a visit cannot use the session of an account', refused)
    const page = await service.openVisit({ partition: 'persist:reel-probe-9x16', window: VISIT_WINDOW['9:16'], title: 'Probe' })
    await page.withPage((p) => p.goto(`${site.origin}/`))
    const local = await page.withPage((p) => p.goto('http://localhost:1/')).then(() => false, () => true)
    check('another address of this computer is not opened', local)
    await js(page, `(() => { document.cookie = 'kept=1; max-age=9999' })()`)
    await service.forgetVisit('persist:reel-probe-9x16')
    const again = await service.openVisit({ partition: 'persist:reel-probe-9x16', window: VISIT_WINDOW['9:16'], title: 'Probe' })
    await again.withPage((p) => p.goto(`${site.origin}/`))
    check('a forgotten visit leaves no cookie', (await js(again, 'document.cookie')) === '')
    await again.close()
    check('no window is left', BaseWindow.getAllWindows().length === 0, `${BaseWindow.getAllWindows().length}`)
    check('the owner kept the focus', !took)
  } catch (error) {
    check('the probe ran to its end', false, error instanceof Error ? (error.stack ?? error.message) : String(error))
  }
  await site.close()
  writeFileSync(join(folder, 'checks.json'), JSON.stringify(checks))
  app.exit()
})
