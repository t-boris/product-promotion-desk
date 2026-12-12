// The cloud copy's screens (layouts approved by the owner on 2026-12-12): the card in the Settings in each state of this computer, the window of
// a computer that does not hold the work (elsewhere, waiting, taking, lost), a fresh computer's way in, and the choice of the window between
// the application and that screen. Rendered to markup (the renderer has no test runner of its own, and effects do not run in a static render);
// the presses of the buttons drawn are kept and pressed, and what they send is read. Names and addresses are data and never translated.

import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CloudProgress, CloudView } from '../shared/cloud'
import { translateText } from '../shared/i18n'
import { inRussian } from '../shared/i18n/markup-fixture'
import type * as Hooks from '../renderer/src/hooks'
import type * as Ui from '../renderer/src/ui'
import type { App as AppComponent } from '../renderer/src/App'
import type { CloudAwayScreen as CloudAwayScreenComponent } from '../renderer/src/pages/cloud/CloudAwayScreen'
import type { CloudCard as CloudCardComponent } from '../renderer/src/pages/cloud/CloudCard'
import type { CloudFirstRunLine as CloudFirstRunLineComponent } from '../renderer/src/pages/cloud/CloudFirstRun'
import { awayRole, maskEmail, megabytes, progressOf, takenOverLine, windowChoice, type AwayRole } from '../renderer/src/pages/cloud/cloud-view'

/** What the core answers, the presses of the buttons and of the confirming buttons drawn, and the calls sent. */
const { answers, action, presses, confirms, invoked } = vi.hoisted(() => {
  const invoked: { method: string; args: unknown }[] = []
  vi.stubGlobal('window', {
    ppd: {
      invoke: (method: string, args: unknown) => {
        invoked.push({ method, args })
        return Promise.resolve({ ok: true, result: null })
      },
      onEvent: () => () => {}
    },
    location: { search: '', hash: '' },
    history: { replaceState: () => undefined },
    addEventListener: () => undefined,
    removeEventListener: () => undefined
  })
  return {
    answers: new Map<string, { data: unknown; error: string | null }>(),
    action: { busy: false, error: null as string | null },
    presses: new Map<string, (event?: unknown) => void>(),
    confirms: new Map<string, { question: unknown; onConfirm: () => unknown }>(),
    invoked
  }
})
vi.mock('../renderer/src/hooks', async (importOriginal) => {
  const real = await importOriginal<typeof Hooks>()
  return {
    ...real,
    useQuery: (method: string) => {
      const answer = answers.get(method)
      return { data: answer?.data, error: answer?.error ?? null, loading: false, reload: () => undefined }
    },
    useAction: (fn: (...args: unknown[]) => Promise<unknown>) => [fn, { ...action }]
  }
})
vi.mock('../renderer/src/ui', async (importOriginal) => {
  const real = await importOriginal<typeof Ui>()
  const Button = (props: Parameters<typeof real.Button>[0]) => {
    const id = (props as Record<string, unknown>)['data-testid']
    if (typeof id === 'string' && props.onClick) presses.set(id, props.onClick as (event?: unknown) => void)
    return real.Button(props)
  }
  const ConfirmAction = (props: Parameters<typeof real.ConfirmAction>[0]) => {
    if (props.testId) confirms.set(props.testId, { question: props.question, onConfirm: props.onConfirm })
    return real.ConfirmAction(props)
  }
  return { ...real, Button, ConfirmAction }
})

let CloudCard: typeof CloudCardComponent
let CloudAwayScreen: typeof CloudAwayScreenComponent
let CloudFirstRunLine: typeof CloudFirstRunLineComponent
let App: typeof AppComponent
beforeAll(async () => {
  ;({ CloudCard } = await import('../renderer/src/pages/cloud/CloudCard'))
  ;({ CloudAwayScreen } = await import('../renderer/src/pages/cloud/CloudAwayScreen'))
  ;({ CloudFirstRunLine } = await import('../renderer/src/pages/cloud/CloudFirstRun'))
  ;({ App } = await import('../renderer/src/App'))
})
beforeEach(() => {
  answers.clear()
  presses.clear()
  confirms.clear()
  invoked.length = 0
  action.busy = false
  action.error = null
})

const OFF: CloudView = {
  available: true,
  signedIn: false,
  email: null,
  role: 'off',
  active: true,
  computerName: 'Mac Studio',
  holderName: null,
  savedAt: null,
  checkedAt: null,
  request: null,
  handover: null,
  progress: null,
  sessionEnded: false,
  secretsNotOpened: false,
  askedAt: null,
  lostAt: null,
  lostSavedAt: null,
  leftBehind: null,
  problem: null
}
const SAVED = '2026-12-12T15:30:00.000Z'
const HOLDER: CloudView = { ...OFF, signedIn: true, email: 'boris@gmail.com', role: 'holder', savedAt: SAVED, checkedAt: SAVED }
const ELSEWHERE: CloudView = { ...HOLDER, role: 'elsewhere', active: false, computerName: 'MacBook Air', holderName: 'Mac Studio' }
const UPLOAD: CloudProgress = { kind: 'save', step: 'files', doneBytes: 212 * 1024 * 1024, totalBytes: 450 * 1024 * 1024, doneFiles: 120, totalFiles: 250 }
const LEFT = '/Users/x/Library/Application Support/Product Promotion Desk/left-behind/2026-12-12T16-45-00'

const card = (view: CloudView | undefined): string => renderToStaticMarkup(createElement(CloudCard, { view }))
const away = (view: CloudView, role: AwayRole): string => renderToStaticMarkup(createElement(CloudAwayScreen, { view, role }))
const press = (id: string): void => {
  const pressed = presses.get(id)
  if (!pressed) throw new Error(`no button ${id}`)
  pressed({ preventDefault: () => undefined })
}
/** The tag of a button (or another element) by its test id. */
const tagOf = (markup: string, id: string): string => new RegExp(`<[a-z]+[^>]*data-testid="${id}"[^>]*>`).exec(markup)?.[0] ?? ''
const textOf = (markup: string, id: string): string => new RegExp(`data-testid="${id}"[^>]*>(.*?)</`).exec(markup)?.[1] ?? ''

describe('what the window shows', () => {
  it('is the cloud copy\'s screen only while another computer holds the work, or the work is on its way here', () => {
    expect(awayRole(undefined)).toBeNull()
    expect(awayRole({ ...ELSEWHERE, available: false })).toBeNull()
    expect(awayRole(OFF)).toBeNull()
    expect(awayRole(HOLDER)).toBeNull()
    for (const role of ['elsewhere', 'waiting', 'taking', 'lost'] as const) expect(awayRole({ ...ELSEWHERE, role })).toBe(role)
    // A role kept from before a sign-out is not a reason to hide the application.
    expect(awayRole({ ...ELSEWHERE, signedIn: false })).toBeNull()
  })

  it('draws nothing until the first answer, the screen while the work is elsewhere, and the application otherwise', () => {
    expect(windowChoice(undefined, null)).toBe('wait')
    expect(windowChoice(ELSEWHERE, null)).toBe('elsewhere')
    expect(windowChoice({ ...ELSEWHERE, role: 'taking' }, null)).toBe('taking')
    expect(windowChoice(HOLDER, null)).toBe('application')
    expect(windowChoice(OFF, null)).toBe('application')
    expect(windowChoice({ ...ELSEWHERE, available: false }, null)).toBe('application')
    // A failed answer shows the application, as before the cloud copy.
    expect(windowChoice(undefined, 'no answer')).toBe('application')
    // The window itself (the application's own frame cannot be drawn outside a window, so only these two are drawn here).
    expect(renderToStaticMarkup(createElement(App))).toBe('')
    answers.set('cloud.state', { data: { ...ELSEWHERE, role: 'lost' }, error: null })
    const lost = renderToStaticMarkup(createElement(App))
    expect(lost).toContain('data-testid="cloud-away" data-role="lost"')
    expect(lost).not.toContain('data-testid="shell"')
    expect(lost).not.toContain('data-testid="sidebar"')
  })
})

describe('the words of the screens', () => {
  it('mask the address, count megabytes and the percent', () => {
    expect(maskEmail('boris@gmail.com')).toBe('b•••@gmail.com')
    expect(maskEmail('b@x.io')).toBe('b•••@x.io')
    expect(maskEmail(null)).toBe('')
    expect(megabytes(450 * 1024 * 1024)).toBe('450')
    expect(megabytes(2.54 * 1024 * 1024)).toBe('2.5')
    expect(megabytes(0)).toBe('0')
    expect(progressOf(UPLOAD)).toEqual({ line: 'Uploading your work: 212 of 450 MB', percent: 47 })
    expect(progressOf({ ...UPLOAD, kind: 'download' }).line).toBe('Downloading your work: 212 of 450 MB')
    // The database is copied before the sizes are known: no "0 of 0 MB".
    expect(progressOf({ ...UPLOAD, step: 'database', doneBytes: 0, totalBytes: 0 })).toEqual({ line: 'Preparing the copy…', percent: 0 })
    expect(progressOf({ ...UPLOAD, kind: 'download', doneBytes: 0, totalBytes: 0 }).line).toBe('Getting ready to download…')
    expect(progressOf({ ...UPLOAD, doneBytes: UPLOAD.totalBytes + 10 }).percent).toBe(100)
  })

  it('read in Russian, with the names as they are and every number kept', () => {
    const ru = (text: string): string => translateText(text, 'ru')
    expect(ru('Uploading your work: 212 of 450 MB')).toBe('Отправляю работу в облако: 212 из 450 МБ')
    expect(ru('Downloading your work: 2.5 of 9.1 MB')).toBe('Загружаю работу из облака: 2,5 из 9,1 МБ')
    expect(ru('Last saved: 12 дек. 2026 г., 09:30 · next check within 15 minutes')).toBe('Последнее сохранение: 12 дек. 2026 г., 09:30 · следующая проверка в течение 15 минут')
    expect(ru('Last saved there: 12 дек. 2026 г., 09:30')).toBe('Последнее сохранение там: 12 дек. 2026 г., 09:30')
    expect(ru('Last saved: 12 дек. 2026 г., 09:30')).toBe('Последнее сохранение: 12 дек. 2026 г., 09:30')
    expect(ru('Waiting for Mac Studio to hand over the work…')).toBe('Жду, пока компьютер «Mac Studio» передаст работу…')
    expect(ru('Waiting for another computer to hand over the work…')).toBe('Жду, пока другой компьютер передаст работу…')
    expect(ru('Is Mac Studio switched off?')).toBe('Компьютер «Mac Studio» выключен?')
    expect(ru('(asked 12 дек. 2026 г., 09:30)')).toBe('(запрошено 12 дек. 2026 г., 09:30)')
    expect(ru('Changes made there after 12 дек. 2026 г., 09:30 will not come over.')).toBe('Изменения, сделанные там после 12 дек. 2026 г., 09:30, сюда не перейдут.')
    expect(ru(takenOverLine('MacBook Air', '12 дек. 2026 г., 10:45'))).toBe('Работу забрал компьютер «MacBook Air» (12 дек. 2026 г., 10:45).')
    expect(ru(takenOverLine('Mac at home', null))).toBe('Работу забрал компьютер «Mac at home».')
    expect(ru(takenOverLine(null, null))).toBe('Работу забрал другой компьютер.')
    expect(ru('What was changed here after 12 дек. 2026 г., 09:30 is kept aside in a file and was not moved.')).toBe(
      'То, что изменено здесь после 12 дек. 2026 г., 09:30, отложено в отдельный файл и не перенесено.'
    )
  })
})

describe('the Cloud copy card in the Settings', () => {
  it('is not drawn without the cloud copy', () => {
    expect(card(undefined)).toBe('')
    expect(card({ ...OFF, available: false })).toBe('')
  })

  it('signed out: says what it is for and offers to create the copy or sign in, with the email and the password', () => {
    const out = card(OFF)
    expect(out).toContain('<h2>Cloud copy</h2>')
    expect(out).toContain('Keep a copy of all your work in the cloud, so you can continue on another computer. One computer works at a time.')
    expect(out).toContain('data-testid="cloud-start-email"')
    expect(tagOf(out, 'cloud-start-email')).toContain('type="email"')
    expect(tagOf(out, 'cloud-start-password')).toContain('type="password"')
    expect(textOf(out, 'cloud-create')).toBe('Create the cloud copy')
    expect(textOf(out, 'cloud-start-sign-in')).toBe('Sign in')
    // Enter presses "Sign in" (the default button), never "Create the cloud copy".
    expect(tagOf(out, 'cloud-start-sign-in')).toContain('type="submit"')
    expect(tagOf(out, 'cloud-create')).toContain('type="button"')
    press('cloud-create')
    press('cloud-start-sign-in')
    expect(invoked.map((sent) => sent.method)).toEqual(['cloud.createAccount', 'cloud.signIn'])
    expect(invoked[1]?.args).toEqual({ email: '', password: '' })
    expect(out).not.toContain('cloud-save-now')
  })

  it('shows the cloud\'s refusal in words under the buttons', () => {
    action.error = 'The email or the password is wrong.'
    const out = card(OFF)
    expect(out).toContain('role="alert">The email or the password is wrong.<')
    expect(inRussian(out)).toContain('Неверный адрес почты или пароль.')
  })

  it('the holder: works here, who is signed in (masked), the last save and the next check, and its three presses', () => {
    const out = card(HOLDER)
    expect(out).toContain('data-role="holder"')
    expect(out).toContain('<span class="dot good" aria-hidden="true"></span>')
    expect(out).toContain('<span>Working on this computer</span> <span class="muted" data-no-i18n="true">(Mac Studio)</span>')
    expect(out).toContain('<span>Signed in as</span> <span data-no-i18n="true">b•••@gmail.com</span>')
    expect(out).not.toContain('boris@gmail.com')
    expect(textOf(out, 'cloud-saved')).toMatch(/^Last saved: .*2026.* · next check within 15 minutes$/)
    for (const id of ['cloud-save-now', 'cloud-leave', 'cloud-sign-out']) expect(tagOf(out, id)).not.toContain('disabled')
    press('cloud-save-now')
    press('cloud-leave')
    press('cloud-sign-out')
    expect(invoked.map((sent) => sent.method)).toEqual(['cloud.saveNow', 'cloud.leave', 'cloud.signOut'])
    expect(card({ ...HOLDER, savedAt: null })).toContain('Not saved to the cloud yet · next check within 15 minutes')
  })

  it('the first upload: how much of how much, the bar, the percent, and that the work goes on; Save now waits for it', () => {
    const out = card({ ...HOLDER, savedAt: null, progress: UPLOAD })
    expect(textOf(out, 'cloud-progress-line')).toBe('Uploading your work: 212 of 450 MB')
    expect(textOf(out, 'cloud-progress-percent')).toBe('47%')
    expect(out).toContain('role="progressbar" aria-label="Uploading your work" aria-valuemin="0" aria-valuemax="100" aria-valuenow="47"')
    expect(out).toContain('style="width:47%"')
    expect(out).toContain('You can keep working; the copy finishes in the background.')
    expect(tagOf(out, 'cloud-save-now')).toContain('disabled')
    expect(tagOf(out, 'cloud-leave')).not.toContain('disabled')
  })

  it('a hand-over asked by another computer is said with its name, and nothing else can be pressed meanwhile', () => {
    const out = card({ ...HOLDER, request: { computerName: 'MacBook Air', at: SAVED }, handover: { to: 'MacBook Air', phase: 'saving' } })
    expect(out).toContain('<span data-no-i18n="true">MacBook Air</span> <span>asked for the work; finishing and saving…</span>')
    for (const id of ['cloud-save-now', 'cloud-leave', 'cloud-sign-out']) expect(tagOf(out, id)).toContain('disabled')
    expect(card({ ...HOLDER, handover: { to: null, phase: 'finishing' } })).toContain('Leaving this computer: finishing what is running, then saving and letting go.')
  })

  it('an ended session asks for the password again and signs in with the address of this computer', () => {
    const out = card({ ...HOLDER, sessionEnded: true, problem: 'The session with the cloud ended. Sign in again so the work keeps being saved.' })
    expect(out).toContain('Sign in again to keep saving to the cloud')
    expect(out).toContain('data-testid="cloud-again-password"')
    expect(out).not.toContain('cloud-again-email')
    // The ended session is said once, not also as the problem.
    expect(out).not.toContain('The session with the cloud ended.')
    expect(tagOf(out, 'cloud-save-now')).toContain('disabled')
    press('cloud-again-sign-in')
    expect(invoked).toEqual([{ method: 'cloud.signIn', args: { email: 'boris@gmail.com', password: '' } }])
  })

  it('says when the passwords and keys could not be opened, and the cloud\'s last problem', () => {
    expect(card({ ...HOLDER, secretsNotOpened: true })).toContain(
      'The passwords and keys saved in the cloud could not be opened with this password; enter them again on this computer.'
    )
    expect(card({ ...HOLDER, problem: 'The cloud could not be checked: The cloud did not answer: there is no connection, or it took too long.' })).toContain(
      'role="alert">The cloud could not be checked: The cloud did not answer'
    )
  })

  it('reads in Russian in the Russian window, with the name and the address as they are', () => {
    const shown = inRussian(card({ ...HOLDER, progress: UPLOAD, handover: { to: 'MacBook Air', phase: 'saving' }, secretsNotOpened: true }))
    expect(shown).toContain('Облачная копия')
    expect(shown).toContain('Работает на этом компьютере')
    expect(shown).toContain('(Mac Studio)')
    expect(shown).toContain('Вход выполнен как')
    expect(shown).toContain('b•••@gmail.com')
    expect(shown).toMatch(/Последнее сохранение: .* · следующая проверка в течение 15 минут/)
    expect(shown).toContain('попросил работу; завершаю и сохраняю…')
    expect(shown).toContain('Отправляю работу в облако: 212 из 450 МБ')
    expect(shown).toContain('Отправка работы в облако')
    expect(shown).toContain('Можно продолжать работать; копия завершится в фоне.')
    expect(shown).toContain('Пароли и ключи, сохранённые в облаке, не удалось открыть этим паролем')
    expect(shown).toContain('Сохранить сейчас')
    expect(shown).toContain('Уйти с этого компьютера')
    expect(shown).toContain('Выйти')
    const signedOut = inRussian(card(OFF))
    for (const words of ['Храните копию всей своей работы в облаке', 'Эл. почта', 'Пароль', 'Создать облачную копию', 'Войти']) expect(signedOut).toContain(words)
    expect(inRussian(card({ ...HOLDER, sessionEnded: true }))).toContain('Войдите снова, чтобы работа продолжала сохраняться в облако')
    expect(shown + signedOut).not.toMatch(/Working on|Signed in as|Save now|Leave this computer|Sign out|Create the cloud copy|Uploading/)
  })
})

describe('the window of a computer that does not hold the work', () => {
  it('elsewhere: which computer works, its last save, "Move the work here", and who is signed in with Sign out asked first', () => {
    const out = away(ELSEWHERE, 'elsewhere')
    expect(out).toContain('data-role="elsewhere"')
    expect(out).toContain('<span>Promotion Desk is working on</span> <span data-no-i18n="true">Mac Studio</span>')
    expect(textOf(out, 'cloud-saved-there')).toMatch(/^Last saved there: .*2026/)
    expect(textOf(out, 'cloud-move-here')).toBe('Move the work here')
    expect(tagOf(out, 'cloud-move-here')).toContain('btn-primary')
    expect(out).toContain('<span data-no-i18n="true">b•••@gmail.com</span>')
    // Nothing of the application is on this screen: no menu, no editing.
    expect(out).not.toContain('nav-item')
    press('cloud-move-here')
    expect(invoked.map((sent) => sent.method)).toEqual(['cloud.moveHere'])
    const signOut = confirms.get('cloud-away-sign-out')
    expect(signOut?.question).toBe(
      'Sign out? This computer will then work on its own older copy, without what was done on the other computer, and what is scheduled in that copy can go out from here.'
    )
    void signOut?.onConfirm()
    expect(invoked.at(-1)?.method).toBe('cloud.signOut')
  })

  it('elsewhere with no computer holding the work: says so, with the last save', () => {
    const out = away({ ...ELSEWHERE, holderName: null }, 'elsewhere')
    expect(textOf(out, 'cloud-away-title')).toBe('No computer holds the work now')
    expect(textOf(out, 'cloud-saved-there')).toMatch(/^Last saved: .*2026/)
    expect(away({ ...ELSEWHERE, savedAt: null }, 'elsewhere')).toContain('Nothing is saved in the cloud yet')
  })

  it('waiting: for which computer, how it hands over, when this one asked, and "Take over now" asked first', () => {
    const out = away({ ...ELSEWHERE, role: 'waiting', askedAt: '2026-12-12T16:00:00.000Z' }, 'waiting')
    expect(textOf(out, 'cloud-away-title')).toBe('Waiting for Mac Studio to hand over the work…')
    expect(out).toContain('It checks every 15 minutes; if it is in the middle of publishing, it finishes first.')
    expect(textOf(out, 'cloud-asked-at')).toMatch(/^\(asked .*2026.*\)$/)
    expect(out).toContain('<span>Is Mac Studio switched off?</span>')
    expect(textOf(out, 'cloud-not-coming')).toMatch(/^Changes made there after .*2026.* will not come over\.$/)
    expect(out).not.toContain('cloud-move-here')
    const take = confirms.get('cloud-take-over')
    expect(take?.question).toBe('Take the work over without waiting? What was changed there after its last save stays there and is not merged.')
    expect(invoked).toEqual([])
    void take?.onConfirm()
    expect(invoked.map((sent) => sent.method)).toEqual(['cloud.takeOver'])
    expect(away({ ...ELSEWHERE, role: 'waiting', savedAt: null }, 'waiting')).toContain('Changes made there after its last save will not come over.')
  })

  it('taking: the download with its progress and that the application starts again by itself; no Sign out in the middle of it', () => {
    const out = away({ ...ELSEWHERE, role: 'taking', progress: { ...UPLOAD, kind: 'download' } }, 'taking')
    expect(textOf(out, 'cloud-away-title')).toBe('Moving the work to this computer')
    expect(textOf(out, 'cloud-progress-line')).toBe('Downloading your work: 212 of 450 MB')
    expect(out).toContain('aria-label="Downloading your work"')
    expect(out).toContain('Promotion Desk starts again by itself when the work is here.')
    expect(out).not.toContain('cloud-away-sign-out')
    expect(out).not.toContain('cloud-retry')
    expect(away({ ...ELSEWHERE, role: 'taking' }, 'taking')).toContain('Getting ready to download…')
    // A download that failed says why and offers to try again.
    const failed = away({ ...ELSEWHERE, role: 'taking', problem: 'The work could not be downloaded: The copy in the cloud is damaged: a file did not arrive whole.' }, 'taking')
    expect(failed).toContain('role="alert">The work could not be downloaded: The copy in the cloud is damaged')
    expect(failed).not.toContain('Getting ready to download…')
    press('cloud-retry')
    expect(invoked.map((sent) => sent.method)).toEqual(['cloud.moveHere'])
  })

  it('lost: the elsewhere screen, who took the work and when, and what of this computer\'s work was kept aside', () => {
    const view: CloudView = { ...ELSEWHERE, role: 'lost', computerName: 'Mac Studio', holderName: 'MacBook Air', lostAt: '2026-12-12T16:45:00.000Z', lostSavedAt: SAVED, leftBehind: LEFT }
    const out = away(view, 'lost')
    expect(out).toContain('<span>Promotion Desk is working on</span> <span data-no-i18n="true">MacBook Air</span>')
    expect(out).toMatch(/<p>The work was taken over by MacBook Air at .*2026.*\.<\/p>/)
    expect(out).toMatch(/<p>What was changed here after .*2026.* is kept aside in a file and was not moved\.<\/p>/)
    expect(textOf(out, 'cloud-left-behind')).toBe(LEFT)
    expect(textOf(out, 'cloud-move-here')).toBe('Move the work here')
    const unknown = away({ ...view, holderName: null, lostAt: null, lostSavedAt: null, leftBehind: null }, 'lost')
    expect(unknown).toContain('The work was taken over by another computer.')
    expect(unknown).toContain('What was changed here after its last save is kept aside in a file and was not moved.')
    expect(unknown).not.toContain('cloud-left-behind')
  })

  it('reads in Russian in the Russian window, with the names, the address and the folder as they are', () => {
    const elsewhere = inRussian(away(ELSEWHERE, 'elsewhere'))
    expect(elsewhere).toContain('Promotion Desk работает на компьютере')
    expect(elsewhere).toContain('Mac Studio')
    expect(elsewhere).toMatch(/Последнее сохранение там: /)
    expect(elsewhere).toContain('Перенести работу сюда')
    expect(elsewhere).toContain('Вход выполнен как')
    expect(elsewhere).toContain('b•••@gmail.com')
    expect(elsewhere).toContain('Выйти')
    const waiting = inRussian(away({ ...ELSEWHERE, role: 'waiting', askedAt: SAVED }, 'waiting'))
    expect(waiting).toContain('Жду, пока компьютер «Mac Studio» передаст работу…')
    expect(waiting).toContain('Он проверяет облако каждые 15 минут; если в это время идёт публикация, сначала он её закончит.')
    expect(waiting).toMatch(/\(запрошено .+\)/)
    expect(waiting).toContain('Компьютер «Mac Studio» выключен?')
    expect(waiting).toContain('Забрать работу сейчас')
    expect(waiting).toMatch(/Изменения, сделанные там после .+, сюда не перейдут\./)
    const taking = inRussian(away({ ...ELSEWHERE, role: 'taking', progress: { ...UPLOAD, kind: 'download' } }, 'taking'))
    expect(taking).toContain('Работа переносится на этот компьютер')
    expect(taking).toContain('Загружаю работу из облака: 212 из 450 МБ')
    expect(taking).toContain('Promotion Desk перезапустится сам, когда работа будет здесь.')
    const lost = inRussian(away({ ...ELSEWHERE, role: 'lost', holderName: 'MacBook Air', lostAt: SAVED, lostSavedAt: SAVED, leftBehind: LEFT }, 'lost'))
    expect(lost).toMatch(/Работу забрал компьютер «MacBook Air» \(.+\)\./)
    expect(lost).toMatch(/То, что изменено здесь после .+, отложено в отдельный файл и не перенесено\./)
    expect(lost).toContain(LEFT)
    expect(elsewhere + waiting + taking + lost).not.toMatch(/working on|Last saved|Move the work|Waiting for|switched off|Take over|Downloading|taken over|kept aside|Signed in as/)
    expect(translateText(confirms.get('cloud-away-sign-out')?.question as string, 'ru')).toBe(
      'Выйти? Тогда этот компьютер будет работать со своей более старой копией, без того, что сделано на другом компьютере, и запланированное в этой копии может отправиться отсюда.'
    )
    expect(translateText(confirms.get('cloud-take-over')?.question as string, 'ru')).toBe(
      'Забрать работу, не дожидаясь? То, что изменено там после его последнего сохранения, останется там и не будет объединено.'
    )
  })
})

describe('a fresh computer\'s way to its work in the cloud', () => {
  const line = (view: CloudView | undefined, initiallyOpen = false): string => renderToStaticMarkup(createElement(CloudFirstRunLine, { view, initiallyOpen }))

  it('is offered only while this computer is not signed in, and only with the cloud copy', () => {
    expect(line(undefined)).toBe('')
    expect(line({ ...OFF, available: false })).toBe('')
    expect(line(HOLDER)).toBe('')
    expect(line(ELSEWHERE)).toBe('')
    const closed = line(OFF)
    expect(closed).toContain('Already use Promotion Desk on another computer?')
    expect(textOf(closed, 'cloud-first-run-open')).toBe('Sign in to your cloud copy')
    expect(closed).not.toContain('cloud-signIn-form')
  })

  it('opens a sign-in form only: an email, a password and Sign in, no new account', () => {
    const open = line(OFF, true)
    expect(open).toContain('data-testid="cloud-signIn-email"')
    expect(open).toContain('data-testid="cloud-signIn-password"')
    expect(textOf(open, 'cloud-signIn-sign-in')).toBe('Sign in')
    expect(open).not.toContain('cloud-create')
    expect(open).not.toContain('cloud-first-run-open')
    press('cloud-signIn-sign-in')
    expect(invoked.map((sent) => sent.method)).toEqual(['cloud.signIn'])
  })

  it('reads in Russian', () => {
    const shown = inRussian(line(OFF))
    expect(shown).toContain('Уже пользуетесь Promotion Desk на другом компьютере?')
    expect(shown).toContain('Войти в свою облачную копию')
  })
})
