/** Russian strings of the cloud copy (one copy of the work in the cloud, one active computer): the log, its problems and its refusals. */
import { pluralRu } from '../../language'
import type { PatternRule } from '../patterns'

/** The holder's name when the cloud does not say it (src/core/cloud/words.ts). */
const ANOTHER = 'another computer'

export const RU_CLOUD: Record<string, string> = {
  'The cloud did not answer: there is no connection, or it took too long.': 'Облако не ответило: нет соединения, или ответ занял слишком много времени.',
  'The session with the cloud ended. Sign in again so the work keeps being saved.': 'Сеанс с облаком закончился. Войдите снова, чтобы работа продолжала сохраняться.',
  'The cloud session kept on this Mac cannot be opened. Sign in again.': 'Сеанс облака, сохранённый на этом Mac, не удаётся открыть. Войдите снова.',
  'The password vault of this Mac is not available, so the cloud session cannot be kept here.': 'Хранилище паролей этого Mac недоступно, поэтому сеанс облака нельзя сохранить здесь.',
  'The email or the password is wrong.': 'Неверный адрес почты или пароль.',
  'An account with this email already exists. Sign in instead.': 'Аккаунт с этим адресом почты уже существует. Войдите в него.',
  'The password must have at least 8 characters.': 'Пароль должен содержать не меньше 8 символов.',
  'This is not an email address.': 'Это не адрес электронной почты.',
  'New accounts cannot be made any more. Sign in with the account you have.': 'Новые аккаунты больше создавать нельзя. Войдите в аккаунт, который у вас есть.',
  'The cloud let you in but gave no session. Try again.': 'Облако впустило вас, но не выдало сеанс. Попробуйте ещё раз.',
  'Another computer holds the work now.': 'Работу теперь держит другой компьютер.',
  'The copy in the cloud is damaged: a file did not arrive whole.': 'Копия в облаке повреждена: файл пришёл не целиком.',
  'The cloud has no saved copy of the work.': 'В облаке нет сохранённой копии работы.',
  'This computer is already signed in to the cloud copy.': 'Этот компьютер уже вошёл в облачную копию.',
  'Sign in to the cloud copy first.': 'Сначала войдите в облачную копию.',
  'The cloud copy is not available in this window.': 'Облачная копия недоступна в этом окне.',
  'This computer does not hold the work.': 'Этот компьютер не держит работу.',
  'This computer already holds the work.': 'Этот компьютер уже держит работу.',
  'This computer can take the work only when another one holds it or nobody does.': 'Этот компьютер может взять работу, только когда её держит другой компьютер или никто.',
  'The cloud copy is busy with another step. Try again in a moment.': 'Облачная копия занята другим шагом. Попробуйте через минуту.',
  'The work is on another computer, so nothing is sent from this one.': 'Работа на другом компьютере, поэтому с этого ничего не отправляется.',
  'This computer is handing the work over to another one, so nothing new is started on it.': 'Этот компьютер передаёт работу другому, поэтому на нём ничего нового не запускается.',
  'Signed in to the cloud copy: this computer holds the work.': 'Вход в облачную копию выполнен: работу держит этот компьютер.',
  'Signed in to the cloud copy: no computer holds the work now.': 'Вход в облачную копию выполнен: сейчас работу не держит ни один компьютер.',
  'There is no cloud copy yet: switch it on on the computer where your work is.': 'Облачной копии ещё нет: включите её на компьютере, где ваша работа.',
  'Signed out of the cloud copy: this computer works on its own.': 'Выход из облачной копии выполнен: этот компьютер работает сам по себе.',
  'Leaving this computer: finishing what is running, then saving and letting go.': 'Ухожу с этого компьютера: завершаю то, что выполняется, затем сохраняю и отпускаю работу.',
  'Something was still running after 10 minutes of waiting; the work was saved and handed over without waiting longer.':
    'Через 10 минут ожидания что-то ещё выполнялось; работа сохранена и передана без дальнейшего ожидания.',
  'This computer let go of the work.': 'Этот компьютер отпустил работу.',
  'This computer holds the work now; downloading it.': 'Теперь работу держит этот компьютер; загружаю её.',
  'This computer holds the work now; the cloud had no saved copy, so the work on this computer is the one.':
    'Теперь работу держит этот компьютер; в облаке не было сохранённой копии, поэтому работа на этом компьютере и есть та самая.',
  'The work was downloaded; the application starts again to open it.': 'Работа загружена; приложение запускается заново, чтобы открыть её.',
  'The passwords and keys saved in the cloud could not be opened with this password; enter them again on this computer.':
    'Пароли и ключи, сохранённые в облаке, не удалось открыть этим паролем; введите их снова на этом компьютере.',
  'The passwords and keys were not copied to the cloud: sign in again with the password.': 'Пароли и ключи не скопированы в облако: войдите снова с паролем.',
  'The last changes could not be saved before quitting; they are saved at the next start.': 'Последние изменения не удалось сохранить до выхода; они сохранятся при следующем запуске.',
  'The session with the cloud ended; the work is not saved until you sign in again.': 'Сеанс с облаком закончился; работа не сохраняется, пока вы снова не войдёте.',
  [ANOTHER]: 'другой компьютер',
  'The work moved from another computer: sign in again on this one': 'Работа перенесена с другого компьютера: войдите снова на этом',

  // The screens (src/renderer/src/pages/cloud): the card in the Settings, the window of a computer that does not hold the work, a fresh computer's line.
  'Cloud copy': 'Облачная копия',
  'Keep a copy of all your work in the cloud, so you can continue on another computer. One computer works at a time.':
    'Храните копию всей своей работы в облаке, чтобы продолжить на другом компьютере. Одновременно работает только один компьютер.',
  Email: 'Эл. почта',
  'Create the cloud copy': 'Создать облачную копию',
  'Working on this computer': 'Работает на этом компьютере',
  'The work is on another computer.': 'Работа на другом компьютере.',
  'Signed in as': 'Вход выполнен как',
  'Not saved to the cloud yet · next check within 15 minutes': 'В облако ещё не сохранялось · следующая проверка в течение 15 минут',
  'asked for the work; finishing and saving…': 'попросил работу; завершаю и сохраняю…',
  'You can keep working; the copy finishes in the background.': 'Можно продолжать работать; копия завершится в фоне.',
  'Sign in again to keep saving to the cloud': 'Войдите снова, чтобы работа продолжала сохраняться в облако',
  'Save now': 'Сохранить сейчас',
  'Leave this computer': 'Уйти с этого компьютера',
  'Sign out': 'Выйти',
  'Preparing the copy…': 'Готовлю копию…',
  'Getting ready to download…': 'Готовлюсь к загрузке…',
  'Uploading your work': 'Отправка работы в облако',
  'Downloading your work': 'Загрузка работы из облака',
  'Promotion Desk is working on': 'Promotion Desk работает на компьютере',
  'No computer holds the work now': 'Сейчас работу не держит ни один компьютер',
  'Nothing is saved in the cloud yet': 'В облаке пока ничего не сохранено',
  'Move the work here': 'Перенести работу сюда',
  'It checks every 15 minutes; if it is in the middle of publishing, it finishes first.':
    'Он проверяет облако каждые 15 минут; если в это время идёт публикация, сначала он её закончит.',
  'Take over now': 'Забрать работу сейчас',
  'Take the work over without waiting? What was changed there after its last save stays there and is not merged.':
    'Забрать работу, не дожидаясь? То, что изменено там после его последнего сохранения, останется там и не будет объединено.',
  'Changes made there after its last save will not come over.': 'Изменения, сделанные там после его последнего сохранения, сюда не перейдут.',
  'What was changed here after its last save is kept aside in a file and was not moved.':
    'То, что изменено здесь после последнего сохранения, отложено в отдельный файл и не перенесено.',
  'Moving the work to this computer': 'Работа переносится на этот компьютер',
  'Promotion Desk starts again by itself when the work is here.': 'Promotion Desk перезапустится сам, когда работа будет здесь.',
  'Sign out? This computer will then work on its own older copy, without what was done on the other computer, and what is scheduled in that copy can go out from here.':
    'Выйти? Тогда этот компьютер будет работать со своей более старой копией, без того, что сделано на другом компьютере, и запланированное в этой копии может отправиться отсюда.',
  'Already use Promotion Desk on another computer?': 'Уже пользуетесь Promotion Desk на другом компьютере?',
  'Sign in to your cloud copy': 'Войти в свою облачную копию'
}

const UNITS: Record<string, string> = { GB: 'ГБ', MB: 'МБ', KB: 'КБ', B: 'Б' }
/** "4.2 MB" → "4,2 МБ". */
const ruSize = (size: string): string => size.replace(/^([\d.]+) (GB|MB|KB|B)$/, (_, n: string, unit: string) => `${n.replace('.', ',')} ${UNITS[unit] ?? unit}`)
/** "2 min 5 s" → "2 мин 5 с". */
const ruDuration = (text: string): string => text.replace(/\bmin\b/g, 'мин').replace(/\bs\b/g, 'с')
const n = (raw: string): number => Number(raw) || 0

/** The lines that carry a reason inside: the reason is one of the cloud's own lines, translated the same way. */
const INNER: readonly PatternRule[] = [
  [/^The cloud refused the request \(HTTP (\d+)\)\.$/, (_, status) => `Облако отклонило запрос (HTTP ${status}).`],
  [/^The cloud did not let you in \(HTTP (\d+)\)\.$/, (_, status) => `Облако не выполнило вход (HTTP ${status}).`],
  [/^A file could not be moved to or from the cloud \(HTTP (\d+)\)\.$/, (_, status) => `Файл не удалось передать в облако или из него (HTTP ${status}).`],
  [
    /^The copy in the cloud was saved by a newer version of the application \((.+)\)\. Update the application on this computer first\.$/,
    (_, version) => `Копия в облаке сохранена более новой версией приложения (${version}). Сначала обновите приложение на этом компьютере.`
  ]
]

function ruReason(reason: string): string {
  const exact = RU_CLOUD[reason]
  if (exact) return exact
  for (const [regex, replace] of INNER) {
    const match = regex.exec(reason)
    if (match) return replace(...(match as unknown as string[]))
  }
  return reason
}

/** "компьютер «MacBook Air»" in the case the sentence needs, or "другой компьютер" in it. */
const computer = (name: string, named: (quoted: string) => string, other: string): string => (name === ANOTHER ? other : named(`«${name}»`))

/** "212.5" → "212,5". */
const ruNumber = (value: string): string => value.replace('.', ',')

/** The lines of the screens that hold a time, a size or a computer's name (src/renderer/src/pages/cloud/cloud-view.ts). */
const SCREENS: readonly PatternRule[] = [
  [/^Last saved: (.+) · next check within 15 minutes$/, (_, time) => `Последнее сохранение: ${time} · следующая проверка в течение 15 минут`],
  [/^Last saved there: (.+)$/, (_, time) => `Последнее сохранение там: ${time}`],
  [/^Last saved: (.+)$/, (_, time) => `Последнее сохранение: ${time}`],
  [/^Uploading your work: ([\d.]+) of ([\d.]+) MB$/, (_, done, total) => `Отправляю работу в облако: ${ruNumber(done)} из ${ruNumber(total)} МБ`],
  [/^Downloading your work: ([\d.]+) of ([\d.]+) MB$/, (_, done, total) => `Загружаю работу из облака: ${ruNumber(done)} из ${ruNumber(total)} МБ`],
  [/^\(asked (.+)\)$/, (_, time) => `(запрошено ${time})`],
  [/^Waiting for (.+) to hand over the work…$/, (_, name) => `Жду, пока ${computer(name, (q) => `компьютер ${q}`, 'другой компьютер')} передаст работу…`],
  [/^Is (.+) switched off\?$/, (_, name) => `${computer(name, (q) => `Компьютер ${q}`, 'Другой компьютер')} выключен?`],
  [/^Changes made there after (.+) will not come over\.$/, (_, time) => `Изменения, сделанные там после ${time}, сюда не перейдут.`],
  // A name may hold " at "; the time always holds a digit.
  [/^The work was taken over by (.+) at (.*\d.*)\.$/, (_, name, time) => `Работу забрал ${computer(name, (q) => `компьютер ${q}`, 'другой компьютер')} (${time}).`],
  [/^The work was taken over by (.+)\.$/, (_, name) => `Работу забрал ${computer(name, (q) => `компьютер ${q}`, 'другой компьютер')}.`],
  [/^What was changed here after (.+) is kept aside in a file and was not moved\.$/, (_, time) => `То, что изменено здесь после ${time}, отложено в отдельный файл и не перенесено.`]
]

export const RU_CLOUD_PATTERNS: readonly PatternRule[] = [
  ...INNER,
  ...SCREENS,
  [
    /^Saved to the cloud: database (\S+ \S+), (?:no new files|(\d+) new files? \((\S+ \S+)\)), in (.+)\.$/,
    (_, database, count, size, time) =>
      `Сохранено в облако: база данных ${ruSize(database)}, ${count === undefined ? 'новых файлов нет' : `${count} ${pluralRu(n(count), 'новый файл', 'новых файла', 'новых файлов')} (${ruSize(size)})`}, за ${ruDuration(time)}.`
  ],
  [
    /^Signed in to the cloud copy: the work is on (.+)\.$/,
    (_, name) => `Вход в облачную копию выполнен: работа ${computer(name, (q) => `на компьютере ${q}`, 'на другом компьютере')}.`
  ],
  [/^(.+) asked for the work: finishing what is running, then saving and letting go\.$/, (_, name) => `Компьютер «${name}» попросил работу: завершаю то, что выполняется, затем сохраняю и отпускаю её.`],
  [/^The work was handed over to (.+)\.$/, (_, name) => `Работа передана компьютеру «${name}».`],
  [
    /^Asked (.+) for the work; it hands it over at its next look at the cloud, within 15 minutes\.$/,
    (_, name) => `Работа запрошена у ${computer(name, (q) => `компьютера ${q}`, 'другого компьютера')}; он передаст её при следующей проверке облака, в течение 15 минут.`
  ],
  [/^Took the work over from (.+); what it changed after its last save is not merged\.$/, (_, name) => `Работа забрана у компьютера «${name}»; то, что он изменил после своего последнего сохранения, не объединяется.`],
  [
    /^This computer no longer holds the work: (.+) took it over\. What this computer changed since its last save is kept in (.+); it is not merged\.$/,
    (_, name, folder) =>
      `Этот компьютер больше не держит работу: её забрал ${computer(name, (q) => `компьютер ${q}`, 'другой компьютер')}. То, что этот компьютер изменил после последнего сохранения, сохранено в ${folder}; оно не объединяется.`
  ],
  [
    /^Restored the work saved by (.+): database (\S+ \S+), (\d+) files?, (\d+) downloaded\.$/,
    (_, name, database, files, downloaded) =>
      `Восстановлена работа, сохранённая компьютером «${name}»: база данных ${ruSize(database)}, ${files} ${pluralRu(n(files), 'файл', 'файла', 'файлов')}, загружено ${downloaded}.`
  ],
  [
    /^Addresses of files were changed to this computer's data folder in (\d+) places?\.$/,
    (_, count) => `Адреса файлов заменены на папку данных этого компьютера в ${count} ${pluralRu(n(count), 'месте', 'местах', 'местах')}.`
  ],
  [
    /^(\d+) accounts? that works? in the browser must be signed in again on this computer\.$/,
    (_, count) =>
      `В ${count} ${pluralRu(n(count), 'аккаунт', 'аккаунта', 'аккаунтов')}, ${pluralRu(n(count), 'работающий', 'работающих', 'работающих')} в браузере, нужно снова войти на этом компьютере.`
  ],
  [/^(\d+) (?:password or key was|passwords and keys were) copied to this Mac\.$/, (_, count) => `На этот Mac скопировано паролей и ключей: ${count}.`],
  [/^This computer's own database was kept in (.+)\.$/, (_, folder) => `Собственная база данных этого компьютера сохранена в ${folder}.`],
  [/^The cloud addresses in (.+) are not valid; the built-in ones are used\.$/, (_, path) => `Адреса облака в ${path} неверны; используются встроенные.`],
  [/^The cloud addresses could not be read from (.+); the built-in ones are used\.$/, (_, path) => `Адреса облака не удалось прочитать из ${path}; используются встроенные.`],
  [/^The cloud copy could not start: (.+)$/, (_, reason) => `Облачная копия не смогла запуститься: ${ruReason(reason)}`],
  [/^The work could not be saved to the cloud: (.+)$/, (_, reason) => `Не удалось сохранить работу в облако: ${ruReason(reason)}`],
  [/^The cloud could not be checked: (.+)$/, (_, reason) => `Не удалось проверить облако: ${ruReason(reason)}`],
  [/^The work could not be downloaded: (.+)$/, (_, reason) => `Не удалось загрузить работу: ${ruReason(reason)}`],
  [/^The downloaded work could not be opened: (.+)$/, (_, reason) => `Не удалось открыть загруженную работу: ${ruReason(reason)}`]
]
