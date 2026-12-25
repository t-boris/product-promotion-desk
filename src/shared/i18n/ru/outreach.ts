import type { PatternRule } from '../patterns'
import { RU_OUTREACH_ANSWERS } from './outreach-answers'
import { RU_OUTREACH_CAMPAIGN } from './outreach-campaign'
import { RU_OUTREACH_COMPANIES } from './outreach-companies'
import { RU_OUTREACH_CORE } from './outreach-core'
import { RU_OUTREACH_LETTERS } from './outreach-letters'
import { RU_OUTREACH_MARKET } from './outreach-market'
import { RU_OUTREACH_RESULTS } from './outreach-results'

/** Russian for the work with companies: the screen, its part of the Inbox, and what the core says about it. */
export const RU_OUTREACH: Record<string, string> = {
  ...RU_OUTREACH_CAMPAIGN,
  ...RU_OUTREACH_MARKET,
  ...RU_OUTREACH_COMPANIES,
  ...RU_OUTREACH_LETTERS,
  ...RU_OUTREACH_ANSWERS,
  ...RU_OUTREACH_RESULTS,
  ...RU_OUTREACH_CORE
}

const FIELD: Record<string, string> = { 'The expected sender address': 'Адрес отправителя', 'The sender address': 'Адрес отправителя', 'The Gmail account': 'Аккаунт Gmail', 'The address': 'Адрес' }

const GROUP: Record<string, string> = { proposed: 'предложенные', first: 'первая', reserve: 'резерв', excluded: 'исключённые', later: 'отложенные' }

const say = (text: string): string => RU_OUTREACH[text] ?? text

export const RU_OUTREACH_PATTERNS: readonly PatternRule[] = [
  [/^Search: (\d+)$/, (_, n) => `Искать: ${n}`],
  [/^Found: (\d+)$/, (_, n) => `Найдено: ${n}`],
  [/^Write letters: (\d+)$/, (_, n) => `Написать писем: ${n}`],
  [/^Link letters: (\d+)$/, (_, n) => `Привязать писем: ${n}`],
  [/^Letters linked: (\d+)\. Whether they were delivered is not known\.$/, (_, n) => `Привязано писем: ${n}. Доставлены ли они, неизвестно.`],
  [/^Save drafts: (\d+)$/, (_, n) => `Сохранить черновиков: ${n}`],
  [/^To correct: (\d+)$/, (_, n) => `Исправить: ${n}`],
  [/^Offer, version (\d+)$/, (_, n) => `Предложение, версия ${n}`],
  [/^Every (\d+) h while the application is open and the computer is awake$/, (_, n) => `Каждые ${n} ч, пока приложение открыто и компьютер не спит`],
  [/^After (\d+) working days without an answer\. Only you see it: no letter is prepared or sent\.$/, (_, n) => `Рабочих дней без ответа: ${n}. Напоминание видите только вы: письмо не готовится и не отправляется.`],
  [/^Came back within 30 days: (\d+) of (\d+) companies whose 30 days are over\.$/, (_, a, b) => `Вернулись за 30 дней: ${a} из ${b} компаний, у которых 30 дней уже прошли.`],
  [/^The address of "(.+)" is not public\. Mark it as local, or give its public address\.$/, (_, name) => `Адрес материала «${name}» не публичный. Отметьте его как локальный или укажите публичный адрес.`],
  [/^(.+) has this domain already\. One company is counted once\.$/, (_, name) => `Этот домен уже у компании ${name}. Одна компания считается один раз.`],
  [/^This address is on the card of (.+) already\.$/, (_, name) => `Этот адрес уже есть в карточке ${name}.`],
  [/^Another mailbox is open: (.+)\. Expected (.+)\. No correspondence was read\.$/, (_, seen, expected) => `Открыт другой ящик: ${seen}. Ожидался ${expected}. Переписка не читалась.`],
  [/^Answers were checked: (\d+) new message\(s\)\.$/, (_, n) => `Ответы проверены, новых сообщений: ${n}.`],
  [/^(.+): how it is known$/, (_, label) => `${say(label)}: откуда известно`],
  [/^Group: (proposed|first|reserve|excluded|later)$/, (_, g) => `Группа: ${GROUP[g!]}`],
  [/^Approve: (\d+)$/, (_, n) => `Одобрить: ${n}`],
  [/^(The expected sender address|The sender address|The Gmail account|The address) does not look like an e-mail address\.$/, (_, what) => `${FIELD[what]} не похож на адрес почты.`],
  [/^(The expected sender address|The sender address|The Gmail account|The address) is missing\.$/, (_, what) => `Не заполнено поле «${FIELD[what]}».`]
]
