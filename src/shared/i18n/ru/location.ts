// Russian for the place of published posts (feature default-location-on-published-posts-miami-fl): the Settings card, the product's and the channel's field,
// the mark on a post's result and the reasons a place was not put on a post. A place's own name (Miami, Florida) is data and stays as written.

import type { PatternRule } from '../patterns'

export const RU_LOCATION: Record<string, string> = {
  'Location of posts': 'Место в постах',
  'Posts on Instagram and Facebook are published with this place. A product or a channel can have its own.': 'Посты в Instagram и Facebook публикуются с этим местом. У продукта или канала может быть своё.',
  Place: 'Место',
  'How the place is put on a post': 'Как место ставится на пост',
  'In the account’s browser the application types the place into the post’s location field and chooses only the site’s entry of exactly that place. Through the Instagram and Facebook APIs a place is its Facebook page, found below. When the place cannot be put on, the post is published without it, and its result says so.':
    'В браузере аккаунта приложение вводит место в поле местоположения поста и выбирает только ту подсказку сайта, которая точно совпадает с этим местом. Через API Instagram и Facebook место — это его страница в Facebook, она указана ниже. Если место поставить не удалось, пост публикуется без него, и в результате поста это видно.',
  'Facebook place': 'Место в Facebook',
  'No Facebook place': 'Нет места в Facebook',
  Forget: 'Забыть',
  'Look for it': 'Найти',
  'Not looked for yet: posts through the API look for it when they are sent.': 'Ещё не искали: посты через API найдут его при отправке.',
  'Address of its Facebook page': 'Адрес его страницы в Facebook',
  'Open the place on Facebook and copy its address; it must end in the page’s number.': 'Откройте место в Facebook и скопируйте адрес; он должен заканчиваться номером страницы.',
  Location: 'Место',
  'Location:': 'Место:',
  'Not attached': 'Не поставлено',
  // The answers of the API, shown under a field.
  'Write the place posts are published with, like "Miami, Florida".': 'Напишите место, с которым публикуются посты, например «Miami, Florida».',
  'The place of posts must be text.': 'Место в постах должно быть текстом.',
  'Name the place first.': 'Сначала укажите место.',
  'Name the place to look for.': 'Укажите место, которое нужно найти.',
  'Paste the address of the place’s Facebook page.': 'Вставьте адрес страницы места в Facebook.',
  'The Facebook places are found by the application, or given in the "Location of posts" card.': 'Места в Facebook находит приложение, или их указывают в карточке «Место в постах».',
  'This address has no number of a Facebook page in it. Open the place on Facebook and copy an address that ends in its number (facebook.com/pages/…/108…), or paste the number itself.':
    'В этом адресе нет номера страницы Facebook. Откройте место в Facebook и скопируйте адрес, который заканчивается его номером (facebook.com/pages/…/108…), или вставьте сам номер.'
}

/** Why a place was not put on a post, or no Facebook place is known: the application's own reasons. Connectors' and Meta's own words stay as they are. */
const REASONS: readonly PatternRule[] = [
  [/^this way of publishing puts no place on a post\.$/, () => 'этот способ публикации не ставит место на пост.'],
  [/^the place could not be put on the post\.$/, () => 'место не удалось поставить на пост.'],
  [/^the AI browser stopped before it came to the place\.$/, () => 'браузер ИИ остановился раньше, чем дошёл до места.'],
  [/^no channel sends through the Facebook or Instagram API with a key that may ask Facebook for places\.$/, () => 'ни один канал не отправляет через API Facebook или Instagram с ключом, которому можно искать места в Facebook.'],
  [/^Facebook could not be asked \((.+)\)\.$/, (_, why) => `не удалось спросить Facebook (${why}).`],
  [/^the place could not be looked up \((.+)\)\.$/, (_, why) => `место не удалось найти (${why}).`],
  [/^the connector stopped with an error, so it is not known whether the place went on\.$/, () => 'коннектор остановился с ошибкой, поэтому неизвестно, встало ли место.'],
  // The AI browser's step (src/core/browser-agent/toolbox.ts).
  [/^the location step did not run before the post was published\.$/, () => 'шаг с местом не выполнялся до публикации поста.'],
  [/^the form shows no place to add a location\.$/, () => 'в форме нет места, куда добавить местоположение.'],
  [/^the control that adds a location could not be pressed\.$/, () => 'не удалось нажать кнопку добавления места.'],
  [/^the control that adds a location showed no field to search for a place\.$/, () => 'кнопка добавления места не показала поле поиска места.'],
  [/^the location field did not take the place\.$/, () => 'поле местоположения не приняло место.'],
  [/^the site offered no place named "(.+)"\.$/, (_, place) => `сайт не предложил место с названием «${place}».`],
  [/^the site's entry of the place could not be pressed\.$/, () => 'не удалось нажать на подсказку сайта с этим местом.'],
  [/^the site did not show the place as chosen\.$/, () => 'сайт не показал место выбранным.'],
  // The Instagram and Facebook APIs (src/connectors/facebook, src/connectors/instagram). Meta's own words after the colon stay as they are.
  [/^no Facebook place is known for it\.$/, () => 'для него не известно место в Facebook.'],
  [/^Facebook takes no place with a video through its API\.$/, () => 'Facebook не принимает место для видео через свой API.'],
  [/^Instagram takes no place on a Story through its API\.$/, () => 'Instagram не принимает место для истории через свой API.'],
  [/^Facebook refused the post with this place: (.+)$/, (_, why) => `Facebook отклонил пост с этим местом: ${why}`],
  [/^Instagram refused the post with this place: (.+)$/, (_, why) => `Instagram отклонил пост с этим местом: ${why}`],
  [/^Facebook has no place named "(.+)"\.$/, (_, place) => `в Facebook нет места с названием «${place}».`],
  [/^Facebook refused to look the place up: (.+)$/, (_, why) => `Facebook отказался искать место: ${why}`],
  [/^Facebook did not answer \((.+)\), so the place was not looked up\.$/, (_, why) => `Facebook не ответил (${why}), поэтому место не искали.`],
  [/^No Page access token is saved for this account, so Facebook was not asked\.$/, () => 'Для этого аккаунта не сохранён ключ доступа страницы, поэтому Facebook не спрашивали.'],
  [/^No Instagram access token is saved for this account, so Facebook was not asked\.$/, () => 'Для этого аккаунта не сохранён ключ доступа Instagram, поэтому Facebook не спрашивали.'],
  [/^The access token of this account is an Instagram Login token, which talks to Instagram only and cannot look up Facebook places\.$/, () => 'Ключ этого аккаунта — ключ входа через Instagram: он работает только с Instagram и не может искать места в Facebook.']
]

/** A reason in Russian when it is one of the application's own, else as it was said. */
function reason(text: string): string {
  for (const [pattern, render] of REASONS) {
    const hit = pattern.exec(text)
    if (hit) return render(...(hit as unknown as string[]))
  }
  return text
}

export const RU_LOCATION_PATTERNS: readonly PatternRule[] = [
  ...REASONS,
  [/^A place is at most (\d+) characters\.$/, (_, n) => `Место — не длиннее ${n} символов.`],
  [/^Used by (.+)$/, (_, who) => `Используется: ${who.replace(/\bSettings\b/g, 'Настройки')}`],
  [/^Posts through the API go without a place: (.+)$/, (_, why) => `Посты через API уходят без места: ${reason(why)}`],
  [/^Empty: (.+) \(Settings\)\. Posts on Instagram and Facebook are published with this place; a channel can have its own\.$/, (_, place) => `Пусто — ${place} (из настроек). С этим местом публикуются посты в Instagram и Facebook; у канала может быть своё.`],
  [/^Empty: (.+) \(the product['’]s\)\. Posts on this channel are published with this place\.$/, (_, place) => `Пусто — ${place} (у продукта). С этим местом публикуются посты этого канала.`],
  [/^Empty: (.+) \(Settings\)\. Posts on this channel are published with this place\.$/, (_, place) => `Пусто — ${place} (из настроек). С этим местом публикуются посты этого канала.`],
  [/^(.+) \(Settings\)$/, (_, place) => `${place} (из настроек)`],
  // What the AI browser says it did with the place (the mission's log).
  [/^Put the place "(.+)" on the post$/, (_, place) => `Место «${place}» поставлено на пост`],
  [/^The place "(.+?)" was not put on the post: (.+)$/, (_, place, why) => `Место «${place}» не поставлено на пост: ${reason(why)}`],
  [/^Opened "(.+)" to add the place$/, (_, control) => `Открыто «${control}», чтобы добавить место`],
  [/^Typed "(.+?)" into "(.+?)" to find the place "(.+)"$/, (_, query, field, place) => `Введено «${query}» в «${field}», чтобы найти место «${place}»`],
  [/^Chose the place "(.+)"$/, (_, place) => `Выбрано место «${place}»`],
  [/^Cleared the place that was typed$/, () => 'Введённое место стёрто'],
  [/^Pressed "(.+)" to leave the search for a place$/, (_, control) => `Нажато «${control}», чтобы выйти из поиска места`],
]
