/** Russian strings for the reading of who follows a channel's account and who liked its posts (the state lines the People screen shows). */
import type { PatternRule } from '../patterns'

export const RU_AUDIENCE: Record<string, string> = {
  'Reading who follows and who liked by the AI is turned off in Settings.': 'Чтение подписчиков и лайков с помощью ИИ выключено в настройках.',
  'This channel is not the own page of its account (it is a community, or somebody else\'s page), so there are no followers of yours to read here.':
    'Этот канал — не собственная страница своего аккаунта (это сообщество или чужая страница), поэтому ваших подписчиков здесь читать не у кого.',
  'The application cannot tell that this page is yours: who follows is read only where you publish.': 'Приложение не может убедиться, что эта страница ваша: подписчики читаются только там, где вы публикуете.',
  'No list of followers was found on the page.': 'На странице не найден список подписчиков.',
  'The followers list did not open on Instagram.': 'Список подписчиков в Instagram не открылся.',
  'Opened the list of followers': 'Список подписчиков открыт',
  'The list of followers did not open': 'Список подписчиков не открылся',
  'No list of likes was found under the posts.': 'Под постами не найден список лайков.',
  'The reading was stopped before anybody was read.': 'Чтение остановлено раньше, чем кто-либо был прочитан.',
  'The account of this channel is gone.': 'Аккаунт этого канала удалён.',
  'This channel is paused.': 'Этот канал на паузе.',
  'This channel is not active yet.': 'Этот канал ещё не активен.',
  'It is being read now.': 'Он читается прямо сейчас.',
  'The AI did not get to the list in the time of one reading.': 'ИИ не успел дойти до списка за время одного чтения.',
  'Read who follows and who liked with the AI': 'Читать подписчиков и лайки с помощью ИИ'
}

/** The lines with a name inside them. Each begins with its own words, so they are tried before the general rules. */
const RU_WHAT: Record<string, string> = { 'who follows and who liked': 'подписчиков и лайки', 'who liked a post': 'тех, кто поставил лайк,', 'who follows': 'подписчиков' }
const ruNote = (platform: string, what: string): string => `${platform} показывает ${RU_WHAT[what]} только после нажатия, а ИИ здесь только смотрит: ничего не нажимается.`

export const RU_AUDIENCE_PATTERNS: readonly PatternRule[] = [
  [/^(\S+) shows (who follows and who liked|who liked a post|who follows) only after a press, and the AI only looks here: nothing is pressed\.$/, (_, platform, what) => ruNote(platform, what)],
  [/^Sign in to (.+) in this account[’']s browser window to read who follows and who liked\.$/, (_, platform) => `Войдите в ${platform} в окне браузера этого аккаунта, чтобы читать, кто подписан и кто поставил лайк.`],
  [/^(.+) said to try again later\. The next reading is tried in a day\.$/, (_, platform) => `${platform} просит повторить позже. Следующее чтение будет через сутки.`],
  [
    /^(.+) shows a human check \((.+)\): solve it in this account[’']s browser window\. The next reading is tried in a day\.$/,
    (_, platform, check) => `${platform} показывает проверку «вы человек» (${check}): пройдите её в окне браузера этого аккаунта. Следующее чтение будет через сутки.`
  ],
  [/^The followers of this account are read through (.+)\.$/, (_, channel) => `Подписчики этого аккаунта читаются через канал ${channel}.`],
  [/^The application has no way to read who follows on (.+)\.$/, (_, platform) => `Приложение не может читать подписчиков на ${platform}.`],
  [/^The list of followers could not be read: (.+)$/, (_, why) => `Не удалось прочитать список подписчиков: ${why}`],
  [/^The reading stopped because of an error: (.+)$/, (_, why) => `Чтение остановилось из-за ошибки: ${why}`],
  [/^Nobody was read: (.+)$/, (_, why) => `Никто не прочитан: ${why}`],
  [/^The AI could not read the list: (.+)$/, (_, why) => `ИИ не смог прочитать список: ${why}`],
  [/^The sign-in in this account[’']s browser could not be checked: (.+)$/, (_, why) => `Не удалось проверить вход в браузере этого аккаунта: ${why}`],
  [/^Reading who follows (.+)$/, (_, channel) => `Чтение подписчиков: ${channel}`],
  [/^Reading who liked the posts of (.+)$/, (_, channel) => `Чтение лайков под постами: ${channel}`]
]
