// DEC-105: the rows of the account check in the channel's Status list, rendered to markup (the renderer has no test runner of its own; this file is
// compiled with the renderer). The other addresses of the channel's place, who the channel posts as with "Not this one" when a check kept it, and the last
// check with "Check the account now". Addresses and names are the site's data and are never translated; the application's own words are, in the Russian
// window.
// The component imports the application's transport, which wants a window with the bridge of the preload script: it is stubbed before it is loaded.

import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import type { ChannelAccountView } from '../shared/channel-account'
import { translateText } from '../shared/i18n'
import { inRussian } from '../shared/i18n/markup-fixture'
import type { AccountCheckRows as AccountCheckRowsComponent } from '../renderer/src/pages/channels/ChannelAccountCheck'

let AccountCheckRows: typeof AccountCheckRowsComponent
let shownPlace: (address: string) => string

beforeAll(async () => {
  vi.stubGlobal('window', { ppd: { invoke: () => new Promise(() => {}), onEvent: () => () => {} }, location: { search: '', hash: '' } })
  ;({ AccountCheckRows, shownPlace } = await import('../renderer/src/pages/channels/ChannelAccountCheck'))
})

const KEPT: ChannelAccountView = {
  places: [{ address: 'https://facebook.com/profile.php?id=61596875050054', how: 'redirect', learnedAt: '2026-12-04T10:00:00.000Z' }],
  postsAs: { label: 'Boris Marenko', profileUrl: 'https://facebook.com/boris.marenko', how: 'first_check' },
  canReject: true,
  onlyWatched: false,
  cannotCheck: null,
  lastCheck: { at: '2026-12-04T10:00:00.000Z', passed: true, result: 'The browser acts as "Boris Marenko": kept as the profile this channel posts as.', seenName: 'Boris Marenko', seenUrl: 'https://facebook.com/boris.marenko' }
}

const rows = (view: ChannelAccountView, over: { rejecting?: boolean; error?: string | null; checking?: boolean; checkError?: string | null } = {}): string =>
  renderToStaticMarkup(
    createElement(
      'dl',
      null,
      createElement(AccountCheckRows, {
        view,
        onReject: () => undefined,
        rejecting: over.rejecting ?? false,
        error: over.error ?? null,
        onCheck: () => undefined,
        checking: over.checking ?? false,
        checkError: over.checkError ?? null
      })
    )
  )

/** The "Check the account now" button's own tag. */
const checkButton = (markup: string): string => /<button[^>]*data-testid="channel-check-now"[^>]*>[^<]*<\/button>/.exec(markup)?.[0] ?? ''

const API_REFUSAL = 'Vivaa Page is connected through its key, not through a browser, so there is no browser to check.'

describe('the account check rows of a channel', () => {
  it('show the other addresses as the site\'s data, who the channel posts as with "Not this one", and the last check', () => {
    const out = rows(KEPT)
    expect(out).toContain('<dt>Also opens as</dt>')
    expect(out).toContain('<span data-no-i18n="true">facebook.com/profile.php?id=61596875050054</span>')
    expect(out).toContain('<dt>Posts as</dt>')
    expect(out).toContain('<span data-no-i18n="true">Boris Marenko</span>')
    expect(out).toContain('·')
    expect(out).toMatch(/data-testid="channel-not-this-identity"[^>]*>Not this one</)
    expect(out).toContain('<dt>Last account check</dt>')
    expect(out).toContain('data-passed="true"')
    expect(out).toContain('Passed')
    expect(out).toContain('kept as the profile this channel posts as.')
  })

  it('offers no "Not this one" for the profile the channel\'s own address names, and holds the button while it works', () => {
    const target = rows({ ...KEPT, postsAs: { label: 'VIVAA', profileUrl: 'https://facebook.com/1486598477868133', how: 'target' }, canReject: false })
    expect(target).toContain('<span data-no-i18n="true">VIVAA</span>')
    expect(target).not.toContain('channel-not-this-identity')
    expect(target).not.toContain('·')
    expect(rows(KEPT, { rejecting: true })).toMatch(/data-testid="channel-not-this-identity"[^>]*disabled|disabled[^>]*data-testid="channel-not-this-identity"/)
  })

  it('shows a check that stopped as one that did not pass, with its words', () => {
    const message = 'The browser is acting as "Someone Else", and this channel posts as "VIVAA". The application could not switch: the AI did not open the account menu, so nothing was switched.'
    const out = rows({ ...KEPT, lastCheck: { at: '2026-12-04T10:00:00.000Z', passed: false, result: message, seenName: 'Someone Else', seenUrl: null } })
    expect(out).toContain('data-passed="false"')
    expect(out).toContain('Did not pass')
    expect(out).toContain('this channel posts as &quot;VIVAA&quot;')
  })

  it('before anything is known, says the channel was not checked yet and offers the check', () => {
    const out = rows({ places: [], postsAs: null, canReject: false, onlyWatched: false, cannotCheck: null, lastCheck: null })
    expect(out).not.toContain('Also opens as')
    expect(out).not.toContain('Posts as')
    expect(out).toContain('<dt>Last account check</dt>')
    expect(out).toContain('Not checked yet')
    expect(out).not.toContain('data-passed')
    expect(checkButton(out)).toContain('>Check the account now<')
    expect(checkButton(out)).not.toContain('disabled')
  })

  it('"Check the account now" is busy while the check runs, and its result line is the last check', () => {
    const idle = checkButton(rows(KEPT))
    expect(idle).toContain('>Check the account now<')
    expect(idle).not.toContain('disabled')
    expect(idle).toContain('aria-busy="false"')
    const busy = checkButton(rows(KEPT, { checking: true }))
    expect(busy).toContain('>Checking…<')
    expect(busy).toContain('disabled')
    expect(busy).toContain('aria-busy="true"')
    // The answer of the press is the view after the check: the row shows that check's verdict and words.
    const after = rows({ ...KEPT, lastCheck: { at: '2026-12-04T11:30:00.000Z', passed: false, result: 'CAPTCHA required: the site asks for a human check before the account can be checked.', seenName: null, seenUrl: null } })
    expect(after).toContain('data-passed="false"')
    expect(after).toMatch(/data-testid="channel-account-check-result">CAPTCHA required: the site asks for a human check before the account can be checked\.</)
  })

  it('"Check the account now" is off for an account connected through its key, with the reason as its tooltip', () => {
    const button = checkButton(rows({ ...KEPT, cannotCheck: API_REFUSAL }))
    expect(button).toContain('disabled')
    expect(button).toContain(`title="${API_REFUSAL}"`)
    expect(checkButton(rows(KEPT))).not.toContain('title=')
  })

  it('a page that is only watched shows one plain line: no "Posts as", no last check and no button, even when an old check is kept', () => {
    const line = 'This page is only watched: nothing is posted here, so there is no profile to check.'
    const failed = { at: '2026-12-05T01:24:38.000Z', passed: false, result: "The application could not tell which profile the browser is acting as: the AI did not find it in the site's top bar or account menu.", seenName: null, seenUrl: null }
    const out = rows({ ...KEPT, onlyWatched: true, cannotCheck: line, lastCheck: failed })
    expect(out).toContain('<dt>Account check</dt>')
    expect(out).toMatch(new RegExp(`data-testid="channel-only-watched"[^>]*>${line}<`))
    expect(out).toContain('<dt>Also opens as</dt>')
    expect(out).not.toContain('Posts as')
    expect(out).not.toContain('Last account check')
    expect(out).not.toContain('Did not pass')
    expect(out).not.toContain('could not tell')
    expect(checkButton(out)).toBe('')
    const shown = inRussian(out)
    expect(shown).toContain('Проверка аккаунта')
    expect(shown).toContain('За этой страницей только наблюдают: здесь ничего не публикуется, поэтому проверять профиль не нужно.')
    expect(shown).not.toContain('only watched')
  })

  it('says under the button why a check the owner asked for ended without a verdict', () => {
    const out = rows(KEPT, { checkError: "You stopped the account check. Nothing more was done in the account's browser." })
    expect(out).toContain('You stopped the account check.')
  })

  it('names an address by its host, its path and the number of a profile.php', () => {
    expect(shownPlace('https://www.facebook.com/profile.php?id=61596875050054&sk=about')).toBe('facebook.com/profile.php?id=61596875050054')
    expect(shownPlace('https://www.instagram.com/natalmystic/')).toBe('instagram.com/natalmystic')
    expect(shownPlace('not an address')).toBe('not an address')
  })

  it('reads in Russian in the Russian window, with the names and the addresses as the site shows them', () => {
    const shown = inRussian(rows(KEPT))
    expect(shown).toContain('Также открывается как')
    expect(shown).toContain('facebook.com/profile.php?id=61596875050054')
    expect(shown).toContain('Публикует от имени')
    expect(shown).toContain('Boris Marenko')
    expect(shown).toContain('Не этот')
    expect(shown).toContain('Последняя проверка аккаунта')
    expect(shown).toContain('Пройдена')
    expect(shown).toContain('Браузер действует от имени «Boris Marenko»: он запомнен как профиль, от которого публикует этот канал.')
    expect(shown).toContain('Проверить аккаунт сейчас')
    expect(shown).not.toMatch(/Also opens as|Posts as|Not this one|Last account check|Check the account now/)
    expect(inRussian(rows(KEPT, { checking: true }))).toContain('Проверка…')
    expect(inRussian(rows({ places: [], postsAs: null, canReject: false, onlyWatched: false, cannotCheck: null, lastCheck: null }))).toContain('Ещё не проверялось')
    expect(inRussian(rows({ ...KEPT, cannotCheck: API_REFUSAL }))).toContain('Vivaa Page подключён через ключ, а не через браузер, поэтому браузера для проверки нет.')
  })
})

describe('the Russian words of the account check', () => {
  const ru = (text: string): string => translateText(text, 'ru')

  it('translates the lines of the run', () => {
    expect(ru('Opening the channel to check the account')).toBe('Открываю канал, чтобы проверить аккаунт')
    expect(ru('Signing in with the saved password')).toBe('Вхожу с сохранённым паролем')
    expect(ru('Reading who the browser acts as')).toBe('Смотрю, от чьего имени действует браузер')
    expect(ru('Erasing this site’s data in the account’s browser')).toBe('Удаляю данные этого сайта в браузере аккаунта')
    expect(ru('Pressed the account menu')).toBe('Нажато меню аккаунта')
    expect(ru('Recorded who the browser acts as (the top bar)')).toBe('Записано, от чьего имени действует браузер (the top bar)')
    expect(ru('Pressed the switch to the profile this channel posts as')).toBe('Нажато переключение на профиль, от имени которого публикует этот канал')
    expect(ru('Confirmed the switch to the profile this channel posts as')).toBe('Подтверждено переключение на профиль, от имени которого публикует этот канал')
    expect(ru('Checking the account in the browser')).toBe('Проверка аккаунта в браузере')
  })

  it('translates how a check ended, keeping names as the site shows them', () => {
    expect(ru('The browser is acting as "Someone Else", and this channel posts as "VIVAA". The application could not switch: the AI did not open the account menu, so nothing was switched.')).toBe(
      'Браузер действует от имени «Someone Else», а этот канал публикует от имени «VIVAA». Приложению не удалось переключиться: ИИ не открыл меню аккаунта, поэтому ничего не переключено.'
    )
    expect(ru('The browser is acting as "Boris Marenko", and this channel posts as "VIVAA". The application could not switch: signing in again needs the saved password, and no password is saved for Main.')).toBe(
      'Браузер действует от имени «Boris Marenko», а этот канал публикует от имени «VIVAA». Приложению не удалось переключиться: для повторного входа нужен сохранённый пароль, а для Main не сохранён пароль.'
    )
    expect(ru("The browser is acting as \"Boris Marenko\", which you said this channel does not post as. Open the account's browser, switch to the profile this channel posts as once, then try again.")).toBe(
      'Браузер действует от имени «Boris Marenko», а вы сказали, что этот канал публикует не от него. Откройте браузер аккаунта, один раз переключитесь на профиль, от имени которого публикует этот канал, и попробуйте снова.'
    )
    expect(ru('Sign-in required: the account is signed out on the site. The saved password was not tried: it was tried less than an hour ago, and it is tried at most once an hour.')).toBe(
      'Требуется вход: на сайте выполнен выход из аккаунта. Сохранённый пароль не пробовали: его пробовали меньше часа назад, а пробуют не чаще раза в час.'
    )
    expect(ru('CAPTCHA required: the site asks for a human check before the account can be checked.')).toBe('Нужна CAPTCHA: сайт просит подтвердить, что вы человек, прежде чем аккаунт можно проверить.')
    expect(ru('The browser acts as "VIVAA", the profile this channel posts as.')).toBe('Браузер действует от имени «VIVAA» — профиля, от которого публикует этот канал.')
  })

  it('translates a post held by the check, and leaves other holds to their own rules', () => {
    expect(ru('Not sent: The browser is acting as "Someone Else", and this channel posts as "VIVAA". The application could not switch: the AI did not open the account menu, so nothing was switched. The approval is kept; press Send to try again.')).toBe(
      'Не отправлено: Браузер действует от имени «Someone Else», а этот канал публикует от имени «VIVAA». Приложению не удалось переключиться: ИИ не открыл меню аккаунта, поэтому ничего не переключено. Одобрение сохранено; нажмите «Отправить», чтобы попробовать снова.'
    )
  })

  it('translates the words of "Check the account now"', () => {
    expect(ru(API_REFUSAL)).toBe('Vivaa Page подключён через ключ, а не через браузер, поэтому браузера для проверки нет.')
    expect(ru('The address of @vivaa is not a web page, so there is no page to check.')).toBe('Адрес @vivaa — не веб-страница, поэтому страницы для проверки нет.')
    expect(ru("You stopped the account check. Nothing more was done in the account's browser.")).toBe('Вы остановили проверку аккаунта. Больше ничего в браузере аккаунта не делалось.')
    expect(ru('The account check stopped because of an error: boom')).toBe('Проверка аккаунта остановилась из-за ошибки: boom')
    expect(ru("The account check of VIVAA on Main ended without a verdict: You stopped the account check. Nothing more was done in the account's browser.")).toBe(
      'Проверка аккаунта для VIVAA (Main) закончилась без вывода: Вы остановили проверку аккаунта. Больше ничего в браузере аккаунта не делалось.'
    )
  })

  it('translates the log lines of a check', () => {
    expect(ru('Account check of VIVAA (Main): stopped. The account check did not finish in time, so it is not known which profile the browser is acting as.')).toBe(
      'Проверка аккаунта для VIVAA (Main): остановлена. Проверка аккаунта не успела закончиться, поэтому неизвестно, от имени какого профиля действует браузер.'
    )
    expect(ru("Account check of VIVAA (Main): The channel's address opened as facebook.com/profile.php?id=61596875050054: kept as the same place of the channel.")).toBe(
      'Проверка аккаунта для VIVAA (Main): адрес канала открылся как facebook.com/profile.php?id=61596875050054 — запомнен как то же место канала.'
    )
    expect(ru('The owner said c/astrology does not post as "Boris Marenko": the next account check looks again.')).toBe('Владелец указал, что c/astrology публикует не от имени «Boris Marenko»: следующая проверка аккаунта посмотрит снова.')
  })
})
