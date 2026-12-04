/**
 * Russian strings of who goes first on an account (2026-12-04): a look of the AI that gave way to the owner's post or task, a post that waits for the AI to
 * finish with its account, and why a post or a look did not go on. Each has a name inside it, so they are rules, tried before the general ones.
 */
import type { PatternRule } from '../patterns'

/** What the AI was busy with, as the agent service names it: said after a colon, so in the nominative. */
const RU_BUSY_WITH: Record<string, string> = {
  'creating the account': 'создание аккаунта',
  'filling in the profile': 'заполнение профиля',
  'signing in': 'вход в аккаунт',
  'joining a community': 'вступление в сообщество',
  'creating a Facebook Page': 'создание страницы Facebook',
  'filling in a Facebook Page': 'заполнение страницы Facebook',
  'publishing another post': 'публикация другого поста',
  'looking at a channel': 'просмотр канала',
  'searching for trends': 'поиск трендов',
  'the account check you asked for': 'проверка аккаунта, которую вы запросили',
  'another task': 'другая задача'
}

const stillBusy = (what: string, account: string): string => `После 15 минут ожидания ИИ всё ещё был занят в аккаунте ${account}: ${RU_BUSY_WITH[what] ?? what}.`
const justWorked = (account: string): string => `ИИ только что работал в аккаунте ${account}: его каналы будут просмотрены снова через несколько минут.`

export const RU_ACCOUNT_TURNS_PATTERNS: readonly PatternRule[] = [
  // A look that gave way: the run's summary and the log
  [/^Stopped looking at (.+) so that the owner's post could be sent\.$/, (_, channel) => `Просмотр ${channel} остановлен, чтобы отправить ваш пост.`],
  [/^Stopped looking at (.+) so that the owner's task could start\.$/, (_, channel) => `Просмотр ${channel} остановлен, чтобы запустить вашу задачу.`],
  [/^Stopped the search for trends so that the owner's post could be sent\.$/, () => 'Поиск трендов остановлен, чтобы отправить ваш пост.'],
  [/^Stopped the search for trends so that the owner's task could start\.$/, () => 'Поиск трендов остановлен, чтобы запустить вашу задачу.'],
  [/^A look stopped on (.+) had not ended after a minute; the owner's task goes on\.$/, (_, account) => `Просмотр, остановленный в аккаунте ${account}, не закончился за минуту; ваша задача продолжается.`],
  // A post that waits its turn, and one that waited too long (the sending flow's words around the agent service's own)
  [/^Waiting for the AI to finish with (.+)\.$/, (_, account) => `Ждёт, пока ИИ закончит работу с ${account}.`],
  [
    /^Not sent: The AI browser could not start: The AI was still busy with (.+?) on (.+) after 15 minutes of waiting\. The approval is kept; press Send to try again\.$/,
    (_, what, account) => `Не отправлено: браузер ИИ не смог начать работу. ${stillBusy(what, account)} Одобрение сохранено; нажмите «Отправить», чтобы попробовать снова.`
  ],
  [/^The AI was still busy with (.+?) on (.+) after 15 minutes of waiting\.$/, (_, what, account) => stillBusy(what, account)],
  // A look the schedule keeps off an account right after the owner's post or task (the channel's state, and the reason alone)
  [/^The channel was not looked at: The AI has just worked on (.+): its channels are looked at again in a few minutes\.$/, (_, account) => `Канал не просмотрен: ${justWorked(account)}`],
  [/^The AI has just worked on (.+): its channels are looked at again in a few minutes\.$/, (_, account) => justWorked(account)]
]
