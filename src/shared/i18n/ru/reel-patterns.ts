import { pluralRu } from '../../language'
import type { PatternRule } from '../patterns'

/** "scene 4", "scenes 1, 2 and 3" in the case a sentence needs. */
type Case = 'who' | 'of' | 'to' | 'in'
const SCENE: Record<Case, [one: string, many: string]> = { who: ['сцена', 'сцены'], of: ['сцены', 'сцен'], to: ['сцену', 'сцены'], in: ['сцене', 'сценах'] }
const numbers = (text: string): string => text.replace(' and ', ' и ')
const scenes = (text: string, form: Case): string => {
  const list = text.replace(/^scenes? /i, '')
  return `${SCENE[form][/\D/.test(list) ? 1 : 0]} ${numbers(list)}`
}
const upperFirst = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1)
const decimal = (text: string): string => text.replace('.', ',')
const scenesWord = (n: string): string => pluralRu(Number(n), 'сцена', 'сцены', 'сцен')
const SHAPES: Record<string, string> = { Vertical: 'Вертикальное', Horizontal: 'Горизонтальное', Square: 'Квадрат', Portrait: 'Портрет' }
const STAGES: Record<string, string> = { Request: 'Запрос', Site: 'Сайт', Script: 'Сценарий', Visuals: 'Визуалы', 'Sign-off': 'Согласование', Video: 'Видео' }
const PRESSES: Record<string, string> = { 'sending a form': 'отправка формы', 'a purchase': 'покупка', publishing: 'публикация', deleting: 'удаление' }
const WHY: Record<string, string> = { 'you did not allow it': 'вы не дали разрешения', 'you did not sign in': 'вы не вошли в аккаунт', 'you stopped the AI': 'вы остановили ИИ', 'the application was closed': 'приложение было закрыто' }
const GENDERS: Record<string, string> = { female: 'женский', male: 'мужской', neutral: 'нейтральный' }
const TONES: Record<string, string> = {
  warm: 'тёплый', gentle: 'мягкий', soft: 'тихий', youthful: 'молодой', upbeat: 'бодрый', firm: 'твёрдый', friendly: 'дружелюбный', informative: 'деловой', clear: 'чёткий', smooth: 'плавный'
}
const KINDS: Record<string, string> = { Character: 'Персонаж', Backdrop: 'Фон', Object: 'Предмет', 'From the site': 'С сайта', Screenshot: 'Скриншот', 'Screen recording': 'Запись экрана' }
const MADE: Record<string, string> = { 'made from your picture': 'на основе вашего изображения', 'made by the AI': 'создано ИИ', 'captured on the site': 'снято на сайте' }
const serviceIn = (name: string): string => ({ 'the video service': 'видеосервиса', 'the voice service': 'сервиса озвучки' })[name] ?? name
const serviceWho = (name: string): string => ({ 'The video service': 'Видеосервис', 'The voice service': 'Сервис озвучки' })[name] ?? name
const SHAPE = '(\\d+:\\d+)'
const LIST = '(scenes? \\d+(?:, \\d+)*(?: and \\d+)?)'
const NUMBERS = '(\\d+(?:, \\d+)*(?: and \\d+)?)'
const rule = (source: string): RegExp => new RegExp(`^${source}$`)

export const RU_REEL_PATTERNS: readonly PatternRule[] = [
  // The list and the head
  [/^([\d.]+) s · in the product's library$/, (_, s) => `${decimal(s)} с · в библиотеке продукта`],
  [/^Stage: (Request|Site|Script|Visuals|Sign-off|Video) · approved (\d+) of (\d+)$/, (_, stage, n, of) => `Этап «${STAGES[stage]}» · одобрено ${n} из ${of}`],
  [/^Stage: (Request|Site|Script|Visuals|Sign-off|Video)$/, (_, stage) => `Этап «${STAGES[stage]}»`],
  [rule(`${SHAPE} · up to (\\d+) s`), (_, shape, s) => `${shape} · до ${s} с`],
  [/^Shape not chosen · up to (\d+) s$/, (_, s) => `Форма не выбрана · до ${s} с`],
  [/^Use the idea, the chosen angle and the material of the session \((\d+)\)$/, (_, n) => `Взять идею, выбранный угол и материал сессии (${n})`],

  // The shape
  [rule(`(Vertical|Horizontal|Square|Portrait), ${SHAPE}, with cropped edges`), (_, name, shape) => `${SHAPES[name]}, ${shape}, с обрезкой краёв`],
  [rule(`(Vertical|Horizontal|Square|Portrait),? ${SHAPE}`), (all, name, shape) => `${SHAPES[name]}${all.includes(',') ? ',' : ''} ${shape}`],
  [rule(`The site was captured in ${SHAPE} and will be cropped\\.`), (_, shape) => `Материал сайта снят в форме ${shape} и будет обрезан.`],
  [rule(`The browser window opens in ${SHAPE}\\.`), (_, shape) => `Окно браузера откроется в форме ${shape}.`],
  [rule(`The service does not make ${SHAPE} videos directly: the edges of the animated scenes will be cropped\\. You will see what stays in the frame before you approve the visuals\\.`), (_, shape) => `Сервис не создаёт видео ${shape} напрямую: края оживлённых сцен будут обрезаны. Что останется в кадре, вы увидите до одобрения визуалов.`],
  [rule(`Change the shape to ${SHAPE}\\?`), (_, shape) => `Сменить форму на ${shape}?`],
  [rule(`What stays in ${SHAPE}`), (_, shape) => `Что останется в форме ${shape}`],
  [rule(`was captured in ${SHAPE}\\. In ${SHAPE} only the bright part stays:`), (_, from, to) => `снят в форме ${from}. В форме ${to} останется только светлая часть:`],
  [rule(`The site can be captured again in ${SHAPE}\\.`), (_, shape) => `Можно снять сайт заново в форме ${shape}.`],
  [rule(`The window is open in ${SHAPE}\\.`), (_, shape) => `Окно открыто в форме ${shape}.`],
  [rule(`The service makes scenes in ${SHAPE}, and the video is ${SHAPE}\\.`), (_, from, to) => `Сервис создаёт сцены в форме ${from}, а ролик выбран ${to}.`],
  [rule(`The site was captured in ${SHAPE}\\.`), (_, shape) => `Сайт снят в форме ${shape}.`],
  [rule(`Captured in ${SHAPE}: in ${SHAPE} the bright part stays\\.`), (_, from, to) => `Снято в ${from}: в форме ${to} останется светлая часть.`],
  [rule(`The visuals are made in ${SHAPE}\\. The paid video service is not used at this stage\\.`), (_, shape) => `Визуалы готовятся в форме ${shape}. Платный видеосервис на этом этапе не используется.`],

  // The voice
  [/^(\S+) · (female|male|neutral), ([a-z]+)$/, (_, name, gender, tone) => `${name} · ${GENDERS[gender]}, ${TONES[tone] ?? tone}`],

  // The visit
  [/^(.+) will read the pages of the site$/, (_, engine) => `${engine === 'The AI engine' ? 'ИИ-движок' : engine} прочитает страницы сайта`],
  [/^Later you can delete a screenshot or a part of the recording from this Mac, but not what (.+) has already read\.$/, (_, engine) => `Позже вы сможете удалить скриншот или фрагмент записи с этого Mac, но не то, что ${engine === 'the AI engine' ? 'ИИ-движок' : engine} уже прочитал.`],
  [/^Step (\d+) was not done: (you did not allow it|you did not sign in|you stopped the AI|the application was closed)\.$/, (_, n, why) => `Шаг ${n} не выполнен: ${WHY[why]}.`],
  [/^Step (\d+) was not done\.$/, (_, n) => `Шаг ${n} не выполнен.`],
  [/^Try step (\d+) again$/, (_, n) => `Повторить шаг ${n}`],
  [/^Step (\d+) of (\d+)$/, (_, n, of) => `Шаг ${n} из ${of}`],
  [/^Step (\d+): the description was deleted$/, (_, n) => `Шаг ${n}: описание удалено`],
  [/^(\d+)\. The description of the step was deleted$/, (_, n) => `${n}. Описание шага удалено`],
  [/^Step (\d+)$/, (_, n) => `Шаг ${n}`],
  [/^Kept: (\d+) screenshots?, a screen recording of (\d+:\d\d) and what happened at the steps that were done\.$/, (_, n, time) => `Сохранено: ${n} ${pluralRu(Number(n), 'скриншот', 'скриншота', 'скриншотов')}, запись экрана ${time} и описание выполненных шагов.`],
  [/^The AI waits for your decision: step (\d+), (sending a form|a purchase|publishing|deleting)\.$/, (_, n, press) => `ИИ ждёт вашего решения: шаг ${n}, ${PRESSES[press]}.`],
  [/^Recording the screen (\d+:\d\d)$/, (_, time) => `Запись экрана ${time}`],
  [/^The AI did all (\d+) steps? on$/, (_, n) => (Number(n) === 1 ? 'ИИ выполнил единственный шаг на' : `ИИ выполнил все ${n} ${pluralRu(Number(n), 'шаг', 'шага', 'шагов')} на`)],
  [/^The AI did (\d+) of (\d+) steps on$/, (_, n, of) => `ИИ выполнил ${n} ${pluralRu(Number(n), 'шаг', 'шага', 'шагов')} из ${of} на`],

  // The script
  [/^The script is written from (\d+) of (\d+) steps\.$/, (_, n, of) => `Сценарий написан по ${n} ${Number(n) % 10 === 1 && Number(n) % 100 !== 11 ? 'выполненному шагу' : 'выполненным шагам'} из ${of}.`],
  [rule(`In a screenshot only the frame moves, so scene ${NUMBERS} looks like a slide\\.`), (_, list) => `Скриншот движется только за счёт кадра, поэтому сцена ${numbers(list)} похожа на слайд.`],
  [rule(`In screenshots only the frame moves, so scenes ${NUMBERS} look like slides\\.`), (_, list) => `Скриншоты движутся только за счёт кадра, поэтому сцены ${numbers(list)} похожи на слайды.`],
  [rule(`Scene ${NUMBERS} shows a screenshot as it is, only the frame moves\\.`), (_, list) => `Сцена ${numbers(list)} показывает скриншот без изменений, движется только кадр.`],
  [rule(`Scenes ${NUMBERS} show screenshots as they are, only the frame moves\\.`), (_, list) => `Сцены ${numbers(list)} показывают скриншоты без изменений, движется только кадр.`],
  [rule(`Scene ${NUMBERS} is the screen recording itself\\.`), (_, list) => `Сцена ${numbers(list)} — сама запись экрана.`],
  [rule(`Scenes ${NUMBERS} are the screen recording itself\\.`), (_, list) => `Сцены ${numbers(list)} — сама запись экрана.`],
  [/^([\d.]+) of (\d+) s$/, (_, n, of) => `${decimal(n)} из ${of} с`],
  [/^The script is ([\d.]+) s longer than 30 seconds\. Shorten the scenes, or ask the AI to make it shorter\.$/, (_, n) => `Сценарий длиннее 30 секунд на ${decimal(n)} с. Сократите сцены или попросите ИИ сделать его короче.`],
  [/^Scene (\d+) must last from (\d+) to (\d+) whole seconds\.$/, (_, n, from, to) => `Сцена ${n} должна длиться от ${from} до ${to} целых секунд.`],
  [/^Remove scene (\d+)$/, (_, n) => `Удалить сцену ${n}`],
  [/^Scene (\d+) of (\d+)$/, (_, n, of) => `Сцена ${n} из ${of}`],
  [/^Scene (\d+)$/, (_, n) => `Сцена ${n}`],

  // The visuals
  [/^Visuals in the script: (\d+)$/, (_, n) => `Визуалов из сценария: ${n}`],
  [/^Approved (\d+) of (\d+)\. The video is made only from approved visuals\.$/, (_, n, of) => `Одобрено ${n} из ${of}. Видео создаётся только из одобренных визуалов.`],
  [rule(`(Character|Backdrop|Object|From the site|Screenshot|Screen recording) · ${LIST} · (made from your picture|made by the AI|captured on the site)`), (_, kind, list, made) => `${KINDS[kind]} · ${scenes(list, 'who')} · ${MADE[made]}`],
  [rule(`(Character|Backdrop|Object|From the site|Screenshot|Screen recording) · ${LIST}`), (_, kind, list) => `${KINDS[kind]} · ${scenes(list, 'who')}`],
  [rule(LIST), (_, list) => scenes(list, 'who')],
  [/^\d+(?:, \d+)* and \d+$/, (list) => numbers(list)],
  [rule(LIST.replace('scenes?', 'Scenes?')), (_, list) => upperFirst(scenes(list, 'who'))],
  [rule(`Other material is needed for ${LIST}\\.`), (_, list) => `Для ${scenes(list, 'of')} нужна замена.`],
  [rule(`Used in ${LIST}: other material will be needed there\\.`), (_, list) => `Используется в ${scenes(list, 'in')}: там понадобится замена.`],
  [rule(`It is used in ${LIST}: other material will be needed there\\.`), (_, list) => `Она используется в ${scenes(list, 'in')}: там понадобится замена.`],
  [rule(`${LIST.replace('scenes?', 'Scenes?')} needs? other material: a screenshot or a picture\\.`), (_, list) => `Для ${scenes(list, 'of')} нужен другой материал: скриншот или изображение.`],

  // The recording
  [/^Part for scene (\d+)$/, (_, n) => `Фрагмент для сцены ${n}`],
  [/^Where the part for scene (\d+) starts$/, (_, n) => `Где начинается фрагмент для сцены ${n}`],
  [/^Scene (\d+) lasts ([\d.]+) s\. The recording is put in as it is, without the video service\.$/, (_, n, s) => `Сцена ${n} длится ${decimal(s)} с. Запись вставляется как есть, без видеосервиса.`],
  [/^Delete the part (\d+:\d\d–\d+:\d\d)$/, (_, part) => `Удалить фрагмент ${part}`],
  [/^The part (\d+:\d\d–\d+:\d\d) was deleted\.$/, (_, part) => `Фрагмент ${part} удалён.`],

  // The approval
  [rule(`It is needed for ${LIST}: they have to be animated\\. The script and the visuals are kept\\. Choose a service and enter its key to go on\\.`), (_, list) => `Он нужен для ${scenes(list, 'of')}: ${/^scene /.test(list) ? 'её' : 'их'} надо оживить. Сценарий и визуалы сохранены. Выберите сервис и введите его ключ, чтобы продолжить.`],
  [rule(`It is needed for ${LIST}\\. The script and the visuals are kept\\. Enter the key in Settings: the steps to get it are beside the field\\.`), (_, list) => `Он нужен для ${scenes(list, 'of')}. Сценарий и визуалы сохранены. Введите ключ в настройках: рядом с полем есть инструкция, как его получить.`],
  [/^There is no working key for the voice-over: (.+)\.$/, (_, service) => `Для озвучки нет рабочего ключа: ${service === 'the voice service' ? 'сервис озвучки' : service}.`],
  [/^There is no working key for (.+)\.$/, (_, service) => `Для ${serviceIn(service)} нет рабочего ключа.`],
  [/^Script · ([\d.]+) s$/, (_, s) => `Сценарий · ${decimal(s)} с`],
  [/^(\d+) · ([\d.]+) s$/, (_, n, s) => `${n} · ${decimal(s)} с`],

  // The confirmation and the money
  [/^Make scene (\d+) again\?$/, (_, n) => `Переделать сцену ${n}?`],
  [/^Make (\d+) scenes again\?$/, (_, n) => `Повторить ${n} ${scenesWord(n)}?`],
  [rule(`(\\d+) scenes?, ([\\d.]+) s, ${SHAPE}`), (_, n, s, shape) => `${n} ${scenesWord(n)}, ${decimal(s)} с, ${shape}`],
  [/^(\d+) approved pictures? and the text of the script$/, (_, n) => `${n} ${pluralRu(Number(n), 'одобренное изображение', 'одобренных изображения', 'одобренных изображений')} и текст сценария`],
  [rule(`The approved pictures of ${LIST}, its text and your remark`), (_, list) => `Одобренные изображения ${scenes(list, 'of')}, её текст и ваше замечание`],
  [rule(`The approved pictures and the text of ${LIST}`), (_, list) => `Одобренные изображения и текст ${scenes(list, 'of')}`],
  [rule(`Finished ${LIST}`), (_, list) => (/^scene /.test(list) ? `Готовая ${scenes(list, 'who')}` : `Готовые ${scenes(list, 'who')}`)],
  [rule(`Screenshots of the site \\(${LIST}\\)\\.`), (_, list) => `Скриншоты сайта (${scenes(list, 'who')}).`],
  [rule(`The screen recording \\(${LIST}\\)\\.`), (_, list) => `Запись экрана (${scenes(list, 'who')}).`],
  [/^The text of the script: the words of all (\d+) scenes\. No pictures$/, (_, n) => `Текст сценария: слова всех сцен (${n}). Без изображений`],
  [rule(`The words of ${LIST}\\. No pictures`), (_, list) => `Слова ${scenes(list, 'of')}. Без изображений`],
  [/^The other scenes do not change and are not paid for again\. The previous version of scene (\d+) is kept\.$/, (_, n) => `Остальные сцены не изменятся и не оплачиваются снова. Прежняя версия сцены ${n} сохранится.`],
  [/^about \$([\d.]+)$/, (_, usd) => `около ${decimal(usd)}\u00a0$`],
  [/^\$0$/, () => '0\u00a0$'],
  [/^\$([\d.]+) and the price of the video$/, (_, usd) => `${decimal(usd)}\u00a0$ и цена видео`],
  [/^\$([\d.]+) and the price of the voice-over$/, (_, usd) => `${decimal(usd)}\u00a0$ и цена озвучки`],

  // The making
  [/^(.+) refused to voice scene (\d+)\.$/, (_, service, n) => `${serviceWho(service)} отказался озвучивать сцену ${n}.`],
  [/^(.+) refused to voice the script\.$/, (_, service) => `${serviceWho(service)} отказался озвучивать сценарий.`],
  [/^(.+) refused to make scene (\d+)\.$/, (_, service, n) => `${serviceWho(service)} отказался создавать сцену ${n}.`],
  [/^The video was not made: scene (\d+) failed\.$/, (_, n) => `Видео не создано: сцена ${n} не удалась.`],
  [rule(`Make ${LIST} again…`), (_, list) => `Повторить ${scenes(list, 'to')}…`],
  [/^(\d+) of (\d+) scenes are ready$/, (_, n, of) => `Готово ${n} из ${of} сцен`],

  // The finished video
  [rule(`([\\d.]+) s · ${SHAPE} · (\\d+×\\d+)`), (_, s, shape, size) => `${decimal(s)} с · ${shape} · ${size}`],
  [/^· ([\d.]+) s$/, (_, s) => `· ${decimal(s)} с`],
  [/^What to change in scene (\d+)$/, (_, n) => `Что изменить в сцене ${n}`],
  [/^The new version of scene (\d+) is ready\.$/, (_, n) => `Новая версия сцены ${n} готова.`],
  [/^Making scene (\d+) again\. The other scenes do not change\.$/, (_, n) => `Переделываем сцену ${n}, затем заново соберём ролик. Остальные сцены не меняются.`],
  [/^Making scene (\d+) with the new part of the recording\. It is free, and the other scenes do not change\.$/, (_, n) => `Собираем сцену ${n} с новым фрагментом записи. Это бесплатно, остальные сцены не меняются.`],
  [/^Making scene (\d+) with the new movement of the frame\. It is free, and the other scenes do not change\.$/, (_, n) => `Собираем сцену ${n} с новым движением кадра. Это бесплатно, остальные сцены не меняются.`]
]
