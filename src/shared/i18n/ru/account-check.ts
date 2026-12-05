/** Russian strings of the account check before every mission in an account's browser (DEC-105): the run's lines, its verdicts, the channel's rows and the log. */
import type { PatternRule } from '../patterns'

export const RU_ACCOUNT_CHECK: Record<string, string> = {
  // The channel's Status rows
  'Also opens as': 'Также открывается как',
  'Posts as': 'Публикует от имени',
  'Not this one': 'Не этот',
  'Last account check': 'Последняя проверка аккаунта',
  Passed: 'Пройдена',
  'Did not pass': 'Не пройдена',
  'Check the account now': 'Проверить аккаунт сейчас',
  'Account check': 'Проверка аккаунта',
  'This page is only watched: nothing is posted here, so there is no profile to check.': 'За этой страницей только наблюдают: здесь ничего не публикуется, поэтому проверять профиль не нужно.',
  // The lines of the run
  'Opening the channel to check the account': 'Открываю канал, чтобы проверить аккаунт',
  'Signing in with the saved password': 'Вхожу с сохранённым паролем',
  'Reading who the browser acts as': 'Смотрю, от чьего имени действует браузер',
  'Opening the channel again to look once more': 'Открываю канал ещё раз, чтобы посмотреть снова',
  'Erasing this site’s data in the account’s browser': 'Удаляю данные этого сайта в браузере аккаунта',
  'Pressed the account menu': 'Нажато меню аккаунта',
  'Recorded who the browser acts as': 'Записано, от чьего имени действует браузер',
  'Pressed the switch to the profile this channel posts as': 'Нажато переключение на профиль, от имени которого публикует этот канал',
  'Confirmed the switch to the profile this channel posts as': 'Подтверждено переключение на профиль, от имени которого публикует этот канал',
  'You have the browser. The check stops and is made again later.': 'Браузер у вас. Проверка останавливается и будет сделана позже.',
  // How a check ends
  'CAPTCHA required: the site asks for a human check before the account can be checked.': 'Нужна CAPTCHA: сайт просит подтвердить, что вы человек, прежде чем аккаунт можно проверить.',
  "The application could not tell which profile the browser is acting as: the AI did not find it in the site's top bar or account menu.":
    'Приложение не смогло определить, от имени какого профиля действует браузер: ИИ не нашёл его ни в верхней панели сайта, ни в меню аккаунта.',
  'The account check did not finish in time, so it is not known which profile the browser is acting as.': 'Проверка аккаунта не успела закончиться, поэтому неизвестно, от имени какого профиля действует браузер.',
  'The browser acts as the profile this channel posts as.': 'Браузер действует от имени профиля, от которого публикует этот канал.',
  // "Check the account now"
  "You stopped the account check. Nothing more was done in the account's browser.": 'Вы остановили проверку аккаунта. Больше ничего в браузере аккаунта не делалось.',
  'The account check is not available in this build.': 'Проверка аккаунта недоступна в этой сборке.'
}

/** The reasons a wrong identity could not be put right, as `wrongWords` ends them. */
const RU_REASONS: Record<string, string> = {
  'it pressed a control that names that profile once, and the browser still acts as the other one.': 'оно один раз нажало элемент с именем этого профиля, а браузер по-прежнему действует от имени другого.',
  'the AI did not open the account menu, so nothing was switched.': 'ИИ не открыл меню аккаунта, поэтому ничего не переключено.',
  'the page shows a profile of the same name at another address, so nothing was changed.': 'на странице показан профиль с тем же именем по другому адресу, поэтому ничего не изменено.',
  "the account menu offers no switch to it, and the site names the acting profile without a link, so the application did not sign the site out on a name alone. Open the account's browser and switch there once.":
    'в меню аккаунта нет переключения на него, а сайт показывает действующий профиль только именем, без ссылки, поэтому приложение не стало выходить из сайта из-за одного имени. Откройте браузер аккаунта и переключитесь там один раз.',
  "it signed this site out of the account's browser and in again with the saved password, and the browser still acts as the other one.":
    'оно вышло из этого сайта в браузере аккаунта и снова вошло с сохранённым паролем, а браузер по-прежнему действует от имени другого.'
}

/** Why the saved password was not tried, as `automaticRefusal` says it. */
const RU_REFUSALS: readonly PatternRule[] = [
  [/^(.+) is connected through its key, and its browser is signed in by you$/, (_, label) => `${label} подключён через ключ, и вход в его браузере выполняете вы`],
  [/^(.+) has no password of its own: it signs in through another account$/, (_, label) => `у ${label} нет своего пароля: он входит через другой аккаунт`],
  [/^no password is saved for (.+)$/, (_, label) => `для ${label} не сохранён пароль`],
  [/^the keychain refused the application$/, () => 'связка ключей отказала приложению'],
  [/^it was tried less than an hour ago, and it is tried at most once an hour$/, () => 'его пробовали меньше часа назад, а пробуют не чаще раза в час'],
  [/^(.+) is being signed in already$/, (_, label) => `вход в ${label} уже выполняется`],
  [/^the saved password was used in this check already$/, () => 'сохранённый пароль в этой проверке уже использован']
]

function ruBy(rules: readonly PatternRule[], text: string): string {
  for (const [regex, replace] of rules) if (regex.test(text)) return text.replace(regex, (...args) => replace(...(args as string[])))
  return text
}

/** What the sign-in said, after "Sign-in required: …": the check's own sentences in Russian; the site's own words stay as they are. */
function ruDetail(detail: string): string {
  const refused = /^The saved password was not tried: (.+)\.$/.exec(detail)
  if (refused) return `Сохранённый пароль не пробовали: ${ruBy(RU_REFUSALS, refused[1] as string)}.`
  if (detail === 'The saved password was tried once, and the site still asks to sign in.') return 'Сохранённый пароль попробовали один раз, а сайт всё ещё просит войти.'
  if (detail === 'The site still asks to sign in.') return 'Сайт всё ещё просит войти.'
  return detail
}

function ruReason(reason: string): string {
  const known = RU_REASONS[reason]
  if (known) return known
  const noSignIn = /^signing in again needs the saved password, and (.+)\.$/.exec(reason)
  if (noSignIn) return `для повторного входа нужен сохранённый пароль, а ${ruBy(RU_REFUSALS, noSignIn[1] as string)}.`
  const notCleared = /^erasing this site's data in the account's browser failed \((.+)\)\.$/.exec(reason)
  if (notCleared) return `не удалось удалить данные этого сайта в браузере аккаунта (${notCleared[1]}).`
  return reason
}

const VERDICTS: readonly PatternRule[] = [
  [
    /^The browser is acting as "(.+)", and this channel posts as "(.+)"\. The application could not switch: (.+)$/,
    (_, seen, expected, reason) => `Браузер действует от имени «${seen}», а этот канал публикует от имени «${expected}». Приложению не удалось переключиться: ${ruReason(reason)}`
  ],
  [
    /^The browser is acting as "(.+)", which you said this channel does not post as\. Open the account's browser, switch to the profile this channel posts as once, then try again\.$/,
    (_, seen) => `Браузер действует от имени «${seen}», а вы сказали, что этот канал публикует не от него. Откройте браузер аккаунта, один раз переключитесь на профиль, от имени которого публикует этот канал, и попробуйте снова.`
  ],
  [
    /^Sign-in required: the application signed this site out of the account's browser because it was acting as "(.+)", and the saved password did not sign it in again\.(?: (.+))?$/,
    (_, seen, detail) => `Требуется вход: приложение вышло из этого сайта в браузере аккаунта, потому что он действовал от имени «${seen}», а сохранённый пароль не выполнил вход снова.${detail ? ` ${ruDetail(detail)}` : ''}`
  ],
  [/^Sign-in required: the account is signed out on the site\.(?: (.+))?$/, (_, detail) => `Требуется вход: на сайте выполнен выход из аккаунта.${detail ? ` ${ruDetail(detail)}` : ''}`],
  [/^The channel's address names (@\S+), but this account is (@\S+)\. Check the channel's address, or press Correct the channel's address on the channel's card\.$/, (_, named, account) => `Адрес канала называет ${named}, а этот аккаунт — ${account}. Проверьте адрес канала или нажмите «Исправить адрес канала» на карточке канала.`],
  [/^The browser acts as "(.+)", the profile this channel posts as\.$/, (_, seen) => `Браузер действует от имени «${seen}» — профиля, от которого публикует этот канал.`],
  [/^The browser acts as "(.+)": kept as the profile this channel posts as\.$/, (_, seen) => `Браузер действует от имени «${seen}»: он запомнен как профиль, от которого публикует этот канал.`]
]

/** How a check ended, in Russian: the sentences the channel's row, the run and the post's hold show. */
function ruVerdict(text: string): string {
  return RU_ACCOUNT_CHECK[text] ?? ruBy(VERDICTS, text)
}

/** The lines with a name or an address inside them. Each begins with its own words, so they are tried before the general rules. */
export const RU_ACCOUNT_CHECK_PATTERNS: readonly PatternRule[] = [
  ...VERDICTS,
  [/^Recorded who the browser acts as \((.+)\)$/, (_, where) => `Записано, от чьего имени действует браузер (${where})`],
  // Why "Check the account now" cannot run, and how a check the owner asked for ended without a verdict
  [/^(.+) is connected through its key, not through a browser, so there is no browser to check\.$/, (_, label) => `${label} подключён через ключ, а не через браузер, поэтому браузера для проверки нет.`],
  [/^The address of (.+) is not a web page, so there is no page to check\.$/, (_, target) => `Адрес ${target} — не веб-страница, поэтому страницы для проверки нет.`],
  [/^The account check stopped because of an error: (.+)$/, (_, reason) => `Проверка аккаунта остановилась из-за ошибки: ${reason}`],
  [
    /^The account check of (.+?) on (.+?) ended without a verdict: (.+)$/,
    (_, channel, account, why) => `Проверка аккаунта для ${channel} (${account}) закончилась без вывода: ${RU_ACCOUNT_CHECK[why] ?? why}`
  ],
  // A post the check held: the sending flow's words around the check's own (any other hold is left as it is).
  [
    /^Not sent: (.+) The approval is kept; press Send to try again\.$/,
    (whole, verdict) => {
      const ru = ruVerdict(verdict)
      return ru === verdict ? whole : `Не отправлено: ${ru} Одобрение сохранено; нажмите «Отправить», чтобы попробовать снова.`
    }
  ],
  // The log
  [/^Account check of (.+?) \((.+?)\): stopped\. (.+)$/, (_, channel, account, verdict) => `Проверка аккаунта для ${channel} (${account}): остановлена. ${ruVerdict(verdict)}`],
  [/^Account check of (.+?) \((.+?)\): passed\. (.+)$/, (_, channel, account, verdict) => `Проверка аккаунта для ${channel} (${account}): пройдена. ${ruVerdict(verdict)}`],
  [
    /^Account check of (.+?) \((.+?)\): passed less than half an hour ago; the channel was opened and nothing asked to sign in\.$/,
    (_, channel, account) => `Проверка аккаунта для ${channel} (${account}): пройдена меньше получаса назад; канал открыт, и вход не потребовался.`
  ],
  [
    /^Account check of (.+?) \((.+?)\): The channel's address opened as (.+): kept as the same place of the channel\.$/,
    (_, channel, account, address) => `Проверка аккаунта для ${channel} (${account}): адрес канала открылся как ${address} — запомнен как то же место канала.`
  ],
  [
    /^Account check of (.+?) \((.+?)\): The AI recorded no profile the browser acts as: the channel is opened again and looked at once more\.$/,
    (_, channel, account) => `Проверка аккаунта для ${channel} (${account}): ИИ не записал, от имени какого профиля действует браузер — канал открывается ещё раз, и ИИ смотрит снова.`
  ],
  [
    /^Account check of (.+?) \((.+?)\): The account is signed out on the site \((.+)\): the saved password is tried\.$/,
    (_, channel, account, signal) => `Проверка аккаунта для ${channel} (${account}): на сайте выполнен выход из аккаунта (${signal}) — пробуется сохранённый пароль.`
  ],
  [
    /^Account check of (.+?) \((.+?)\): The browser acts as "(.+)" and no control of its account menu names "(.+)": the site's data is erased in the account's browser and the saved password signs in again\.$/,
    (_, channel, account, seen, expected) =>
      `Проверка аккаунта для ${channel} (${account}): браузер действует от имени «${seen}», и ни один элемент меню аккаунта не называет «${expected}» — данные сайта в браузере аккаунта удаляются, и сохранённый пароль снова выполняет вход.`
  ],
  [
    /^The owner said (.+) does not post as "(.+)": the next account check looks again\.$/,
    (_, channel, seen) => `Владелец указал, что ${channel} публикует не от имени «${seen}»: следующая проверка аккаунта посмотрит снова.`
  ],
  [/^Sign-in of (.+) for the account check: signed in$/, (_, account) => `Вход в ${account} для проверки аккаунта: выполнен`],
  [/^Sign-in of (.+) for the account check: (.+)$/, (_, account, detail) => `Вход в ${account} для проверки аккаунта: ${detail}`],
  [
    /^The account is signed out on the site: the account check of the AI browser signs it in with its saved password first\.$/,
    () => 'На сайте выполнен выход из аккаунта: проверка аккаунта в браузере ИИ сначала выполнит вход с сохранённым паролем.'
  ]
]
