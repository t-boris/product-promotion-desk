import { pluralRu } from '../language'

/** A rule of the dictionary for a text with a value inside: what it looks like in English, and its Russian from the values found. */
export type PatternRule = readonly [RegExp, (...args: string[]) => string]

export function nOf(raw: string): number {
  const cleaned = raw.replace(/[\s,\u00a0]/g, '')
  const parsed = Number(cleaned)
  return Number.isFinite(parsed) ? parsed : 0
}

export function ruCount(raw: string, one: string, few: string, many: string): string {
  return `${raw} ${pluralRu(nOf(raw), one, few, many)}`
}

const CAPABILITY_WORDS: Readonly<Record<string, string>> = {
  verified: 'проверено',
  available: 'доступно',
  'needs verification': 'требует проверки',
  needs_verification: 'требует проверки',
  unavailable: 'недоступно',
  blocked: 'заблокировано',
  unassessed: 'не оценено',
  unknown: 'неизвестно',
  working: 'работает',
  paused: 'на паузе',
  ready: 'готово',
  post: 'пост',
  reply: 'ответ',
  comment: 'комментарий',
  title: 'заголовок',
  text: 'текст',
  caption: 'подпись',
  link: 'ссылку',
  topic: 'тему',
  draft: 'черновик',
  'the draft': 'черновик',
  'the reply': 'ответ',
  'the caption': 'подпись',
  'the title': 'заголовок',
  'the text': 'текст',
  'the suggestion': 'предложение',
  'the rewrite': 'новый вариант'
}

export function ruWord(word: string): string {
  return CAPABILITY_WORDS[word.toLowerCase()] ?? word
}

export const ZODIAC_RU: Readonly<Record<string, string>> = {
  Aries: 'Овен',
  Taurus: 'Телец',
  Gemini: 'Близнецы',
  Cancer: 'Рак',
  Leo: 'Лев',
  Virgo: 'Дева',
  Libra: 'Весы',
  Scorpio: 'Скорпион',
  Sagittarius: 'Стрелец',
  Capricorn: 'Козерог',
  Aquarius: 'Водолей',
  Pisces: 'Рыбы'
}

export const MONTH_NOM_RU: Readonly<Record<string, string>> = {
  January: 'Январь',
  February: 'Февраль',
  March: 'Март',
  April: 'Апрель',
  May: 'Май',
  June: 'Июнь',
  July: 'Июль',
  August: 'Август',
  September: 'Сентябрь',
  October: 'Октябрь',
  November: 'Ноябрь',
  December: 'Декабрь'
}

export const MONTH_GEN_RU: Readonly<Record<string, string>> = {
  January: 'января',
  February: 'февраля',
  March: 'марта',
  April: 'апреля',
  May: 'мая',
  June: 'июня',
  July: 'июля',
  August: 'августа',
  September: 'сентября',
  October: 'октября',
  November: 'ноября',
  December: 'декабря'
}

export const MONTH_SHORT_RU: Readonly<Record<string, string>> = {
  Jan: 'янв.',
  Feb: 'февр.',
  Mar: 'мар.',
  Apr: 'апр.',
  May: 'мая',
  Jun: 'июня',
  Jul: 'июля',
  Aug: 'авг.',
  Sep: 'сент.',
  Oct: 'окт.',
  Nov: 'нояб.',
  Dec: 'дек.'
}

/** "How long ago" inside a longer line of the People screen ("followers read 2 h ago, …"); a day ("Nov 12") is left as the locale wrote it. */
export function ruWhen(when: string): string {
  if (when === 'just now') return 'только что'
  const ago = /^(\d+) (min|h|d) ago$/.exec(when)
  if (!ago) return when
  return ago[2] === 'min' ? `${ruCount(ago[1], 'минуту', 'минуты', 'минут')} назад` : `${ago[1]} ${ago[2] === 'h' ? 'ч' : 'дн.'} назад`
}
