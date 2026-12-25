import { ruCount, ruWord, type PatternRule } from './patterns-words'

/** The carousel of cards in the post form. */
export const RU_CAROUSEL_PATTERNS: readonly PatternRule[] = [
  [/^Slide (\d+) of (\d+)$/, (_, n, of) => `Слайд ${n} из ${of}`],
  [/^Slide (\d+) has no headline\. Write one, or remove the slide\.$/, (_, n) => `У слайда ${n} нет заголовка. Напишите его или удалите слайд.`],
  [/^Slide (\d+) is too long: a headline holds (\d+) characters and a text (\d+)\. Shorten it before saving\.$/, (_, n, h, t) => `Слайд ${n} слишком длинный: заголовок вмещает ${ruCount(h, 'символ', 'символа', 'символов')}, текст — ${t}. Сократите его перед сохранением.`],
  [/^A carousel has at least (\d+) slides\. For one picture choose “Card”\.$/, (_, n) => `В карусели не меньше ${ruCount(n, 'слайда', 'слайдов', 'слайдов')}. Для одного изображения выберите «Карточка».`],
  [/^A carousel has at least (\d+) slides\. Add a slide, or choose one card\.$/, (_, n) => `В карусели не меньше ${ruCount(n, 'слайда', 'слайдов', 'слайдов')}. Добавьте слайд или выберите одну карточку.`],
  [/^A carousel has at most (\d+) slides\. Remove a slide before saving\.$/, (_, n) => `В карусели не больше ${ruCount(n, 'слайда', 'слайдов', 'слайдов')}. Удалите слайд перед сохранением.`],
  [/^A carousel has at most (\d+) slides$/, (_, n) => `В карусели не больше ${ruCount(n, 'слайда', 'слайдов', 'слайдов')}`],
  [/^([\d,\s\u00a0]+) \/ ([\d,\s\u00a0]+) characters$/, (_, a, b) => `${a} / ${b} символов`],
  [/^(.+) takes no pictures with a post: a carousel cannot go there\.$/, (_, p) => `${p} не принимает изображения в постах: карусель туда отправить нельзя.`],
  [/^(.+) takes one picture with a post: a carousel cannot go there\. Untick it, or choose one card instead\.$/, (_, p) => `${p} принимает одно изображение в посте: карусель туда отправить нельзя. Снимите отметку с этого канала или выберите одну карточку.`],
  [/^(.+) takes at most (\d+) pictures in a post; this carousel has (\d+)\. Remove (a slide|(\d+) slides)\.$/, (_, p, max, cur, _what, extra) => `${p} принимает не более ${ruCount(max, 'изображения', 'изображений', 'изображений')} в посте; в этой карусели ${cur}. Удалите ${extra ? ruCount(extra, 'слайд', 'слайда', 'слайдов') : 'один слайд'}.`],
  [/^(.+) shows the (\d+) slides as a carousel: one at a time, the reader swipes \(up to (\d+)\)\.$/, (_, p, n, max) => `${p} показывает ${ruCount(n, 'слайд', 'слайда', 'слайдов')} каруселью: по одному, читатель листает (до ${max}).`],
  [/^(.+) shows the (\d+) slides together as a set of photos, not as a swipe: the reader opens them one by one \(up to (\d+)\)\.$/, (_, p, n, max) => `${p} показывает ${ruCount(n, 'слайд', 'слайда', 'слайдов')} вместе, набором фотографий, а не листаемой каруселью: читатель открывает их по одной (до ${max}).`],
  [/^(.+) takes the (\d+) slides as (\d+) pictures of one post \(up to (\d+)\)\.$/, (_, p, n, _m, max) => `${p} принимает ${ruCount(n, 'слайд', 'слайда', 'слайдов')} как изображения одного поста (до ${max}).`],
  [/^A carousel has one picture for each slide: it has (\d+) slides and (\d+) pictures\.$/, (_, n, m) => `В карусели по одному изображению на слайд: слайдов ${n}, изображений ${m}.`],
  [/^The carousel is not valid: it has (\d+) to (\d+) slides, each with a headline of at most (\d+) characters and a text of at most (\d+)\.$/, (_, a, b, h, t) => `Карусель некорректна: в ней от ${a} до ${b} слайдов, у каждого заголовок до ${h} символов и текст до ${t}.`],
  [/^The caption is too long for the AI to read whole \(up to ([\d,\s\u00a0]+) characters\)\.$/, (_, n) => `Подпись слишком длинная, чтобы ИИ прочитал её целиком (до ${n} символов).`],
  [/^The words on the card are longer than ([\d,\s\u00a0]+) characters and cannot be checked whole\.$/, (_, n) => `Слова на карточке длиннее ${n} символов, проверить их целиком нельзя.`]
]

/** The shape words of a video's line ("Vertical video, 9:16 · 1080 × 1920"). */
const VIDEO_ORIENTATION: Readonly<Record<string, string>> = { Vertical: 'Вертикальное видео', Square: 'Квадратное видео', Wide: 'Горизонтальное видео' }

/** Why a file could not be attached, the words after `Attachment "name": ` (core/pipeline/attachments.ts). */
const ATTACHMENT_REASONS: readonly PatternRule[] = [
  [/^give the absolute path of the file\.$/, () => 'укажите полный путь к файлу.'],
  [/^the path is not a file\.$/, () => 'по этому пути нет файла.'],
  [/^the file cannot be read \((.+)\)\.$/, (_, why) => `файл не читается (${why}).`],
  [/^the file is empty\.$/, () => 'файл пустой.'],
  [/^the (video|file) is larger than (\d+) MB\.$/, (_, what, mb) => `${what === 'video' ? 'видео' : 'файл'} больше ${mb} МБ.`],
  [/^only PNG, JPEG, GIF and WebP pictures and MP4, MOV, M4V and WebM videos are supported\.$/, () => 'поддерживаются только изображения PNG, JPEG, GIF и WebP и видео MP4, MOV, M4V и WebM.'],
  [/^declared type (\S+) does not match a (\S+) file\.$/, (_, declared, mime) => `заявленный тип ${declared} не совпадает с файлом ${mime}.`],
  [/^the content is not a valid (\S+) (video|image)\.$/, (_, mime, kind) => `содержимое не является ${kind === 'video' ? 'видео' : 'изображением'} ${mime}.`]
]

function attachmentReason(why: string): string | null {
  const rule = ATTACHMENT_REASONS.find(([regex]) => regex.test(why))
  return rule ? why.replace(rule[0], (...groups) => rule[1](...(groups as string[]))) : null
}

/** The buttons that add a file, named in a notice about a video that could not be added from where it was dropped. */
const CHOOSE_BUTTONS: Readonly<Record<string, string>> = {
  'Choose files…': 'Выбрать файлы…',
  'Choose a video…': 'Выбрать видео…',
  'Choose a file…': 'Выбрать файл…'
}

/** Publishing, posts, approvals and work in several channels. */
export const RU_PUBLISHING_PATTERNS: readonly PatternRule[] = [
  [/^user approval ([^;]+); published by the AI in the account's browser$/, (_, id) => `одобрение пользователя ${id}; опубликовано ИИ в браузере аккаунта`],
  [/^user approval ([^;]+); sent by the connector$/, (_, id) => `одобрение пользователя ${id}; отправлено через коннектор`],
  [/^user approval (.+)$/, (_, id) => `одобрение пользователя ${id}`],
  // The wait after the press (the application waits for the site to finish sending) and its results.
  [/^Waiting for (.+?) to finish sending the post( \(video uploads take a while\))?…(?: (?:(\d+) min )?(\d+) s)?$/, (_, site, video, min, sec) => `Ждём, пока ${site} закончит отправку поста${video ? ' (видео загружается долго)' : ''}…${sec === undefined ? '' : ` ${min ? `${min} мин ` : ''}${sec} с`}`],
  [/^The site was still sending the post after (\d+) minutes; the browser window was left open so it can finish\. Look at the page and say whether it was published\.(?: The AI says: (.+))?$/, (_, n, msg) => `Через ${n} мин сайт всё ещё отправлял пост; окно браузера оставлено открытым, чтобы отправка завершилась. Посмотрите страницу и скажите, опубликован ли пост.${msg ? ` Ответ ИИ: ${msg}` : ''}`],
  [/^The AI browser pressed the control\. The application did not find the text on the site afterwards, so it is not known whether it was published\. A video can take a few minutes to appear, and a site may show it only under its video or Reels tab, where the application does not look: it checks again by itself, and you can look at the page and say whether it was published\.(?: The AI says: (.+))?$/, (_, msg) => `ИИ-браузер нажал кнопку публикации. Приложение не нашло текст на сайте после этого, поэтому неизвестно, опубликован ли пост. Видео может появиться через несколько минут, а сайт может показывать его только на вкладке видео или Reels, куда приложение не смотрит: оно проверит ещё раз само, а вы можете посмотреть страницу и сказать, опубликован ли пост.${msg ? ` Ответ ИИ: ${msg}` : ''}`],
  [/^The AI browser pressed the control\. The application did not find the text on the site afterwards, so it is not known whether it was published\. The AI says: (.+)$/, (_, msg) => `ИИ-браузер нажал кнопку публикации. Приложение не нашло текст на сайте после этого, поэтому неизвестно, опубликован ли пост. Ответ ИИ: ${msg}`],
  [/^The AI could not publish\. Nothing was submitted\. The AI says: (.+)$/, (_, msg) => `ИИ не смог опубликовать. Ничего не было отправлено. Ответ ИИ: ${msg}`],
  [/^The AI could not publish\. Nothing was submitted\.$/, () => 'ИИ не смог опубликовать. Ничего не было отправлено.'],
  [/^Looks for the (post|reply|comment) on the platform\. It is never sent a second time before the result is known\.(.*)$/, (_, item, rest) => `Ищет ${ruWord(item)} на платформе. Повторная отправка никогда не выполняется, пока результат неизвестен.${rest}`],
  [/^An earlier check did not spot this (post|reply|comment) and returned it to draft\. If it is already live on the platform, check it again or mark it published instead of sending a duplicate\.(.*)$/, (_, item, rest) => `Предыдущая проверка не нашла этот ${ruWord(item)} и вернула его в черновики. Если он уже опубликован на платформе, проверьте снова или отметьте его опубликованным, чтобы не отправить дубликат.${rest}`],
  [/^Approve all (\d+) proposed$/, (_, n) => `Одобрить все предложенные (${n})`],
  [/^Approve all (\d+)$/, (_, n) => `Одобрить все (${n})`],
  [/^Schedule all \((\d+)\)$/, (_, n) => `Запланировать все (${n})`],
  [/^Send all now \((\d+)\)$/, (_, n) => `Отправить все сейчас (${n})`],
  [/^Next free time each \((\d+)\)$/, (_, n) => `Ближайший свободный слот для каждого (${n})`],
  [/^Save for (\d+) channels$/, (_, n) => `Сохранить для ${ruCount(n, 'канала', 'каналов', 'каналов')}`],
  [/^Save for (\d+) more channels?$/, (_, n) => `Сохранить ещё для ${ruCount(n, 'канала', 'каналов', 'каналов')}`],
  [/^Save your changes to (.+) first\.$/, (_, ch) => `Сначала сохраните изменения для ${ch}.`],
  [/^Sending to (.+)… one after another, with a pause between$/, (_, list) => `Отправка в ${list}… по очереди, с паузой между публикациями`],
  [/^Placing (.+) on their channels' posting times…$/, (_, list) => `Распределение ${list} по расписанию каналов…`],
  [/^(.+) cannot be part of a post for several channels now\. Untick it\.$/, (_, ch) => `${ch} сейчас нельзя включить в публикацию для нескольких каналов. Снимите отметку.`],
  [/^No posting times set for (.+): “Next free time each” skips (.+)\.$/, (_, a, b) => `Не задано время публикаций для ${a}: «Ближайший свободный слот» пропустит ${b}.`],
  [/^No posting times set for (.+): add them on each channel's page, or choose one time\.$/, (_, a) => `Не задано время публикаций для ${a}: добавьте его на странице каждого канала или выберите одно время.`],
  [/^Saved as a draft without the planned time\. (.+)$/, (_, rest) => `Сохранено как черновик без запланированного времени. ${rest}`],
  [/^Saved\. The planned time is set on (\d+) of (\d+) versions; the others stay drafts without it\. (.*)$/, (_, a, b, rest) => `Сохранено. Запланированное время задано для ${a} из ${b} версий; остальные остались черновиками без времени. ${rest}`],
  [/^(.+) · Personal post \(no promo\)$/, (_, ch) => `${ch} · Личный пост (без промо)`],
  [/^Publishing posts is (.+?) in (.+?)(?:: (.+?))?\. You can still prepare drafts\.$/, (_, st, ch, detail) => `Публикация постов в ${ch} имеет статус «${ruWord(st)}»${detail ? `: ${detail}` : ''}. Вы всё равно можете готовить черновики.`],
  [/^The content mix of (.+) could not be read, so the faint lines for its days are missing\.$/, (_, what) => `Не удалось прочитать микс контента (${ruWord(what)}), поэтому фоновые линии для этих дней скрыты.`],
  [/^The post as (.+) shows it$/, (_, p) => `Как пост будет выглядеть на ${p}`],
  [/^The words as (.+) receives them, to publish by hand\.$/, (_, p) => `Текст в том виде, в котором его примет ${p} для публикации вручную.`],
  [/^A sketch of how (.+) lays the post out, made from the words that will be sent\.$/, (_, p) => `Предпросмотр того, как ${p} оформит пост из подготовленного текста.`],
  [/^How the same post would read on (.+)\. This channel is on (.+), so it is sent there as the sketch above shows\.$/, (_, p1, p2) => `Как этот же пост выглядел бы на ${p1}. Этот канал находится на ${p2}, поэтому туда он отправится в виде, показанном выше.`],
  [/^How the same post would read on (.+)\. You have not chosen a (.+) channel for it: this is only a look, nothing is sent there\.$/, (_, p1, p2) => `Как этот же пост выглядел бы на ${p1}. Канал на ${p2} не выбран: это только предпросмотр, туда ничего не отправляется.`],
  [/^The AI wrote this title and text from your material(.*)\. Check them before you save\.$/, (_, s) => `ИИ написал этот заголовок и текст по вашим материалам${s}. Проверьте перед сохранением.`],
  [/^The text could not be checked \((.+)\)\. Nothing is approved yet; you can still approve it\.$/, (_, err) => `Не удалось проверить текст (${err}). Пока ничего не одобрено; вы всё равно можете одобрить пост.`],
  [/^Custom accessibility description sent to Instagram \((\d+)\/(\d+)\)\.$/, (_, a, b) => `Описание для доступности (alt-текст) для Instagram (${a}/${b}).`],
  [/^Tag up to (\d+) public Instagram accounts with optional X\/Y position \(0–100%\)\.$/, (_, n) => `Отметьте до ${n} публичных аккаунтов Instagram с необязательными координатами X/Y (0–100%).`],
  [/^The community's flairs could not be read now \((.+)\)\.(.*)$/, (_, err, rest) => `Сейчас не удалось загрузить теги сообщества (${err}).${rest ? ' Пост всё равно можно отправить без тега.' : ''}`],
  [/^(.+) takes the least of the channels you chose\.$/, (_, p) => `Ограничение по самому строгому из выбранных каналов (${p}).`],
  [/^The headline is longer than (\d+) characters\. Shorten it before saving\.$/, (_, n) => `Заголовок длиннее ${ruCount(n, 'символа', 'символов', 'символов')}. Сократите его перед сохранением.`],
  [/^That is more than (\d+) characters\. Select a smaller part\.$/, (_, n) => `Больше ${ruCount(n, 'символа', 'символов', 'символов')}. Выделите фрагмент поменьше.`],
  [/^The topic is longer than (\d+) characters\.$/, (_, n) => `Тема длиннее ${ruCount(n, 'символа', 'символов', 'символов')}.`],
  [/^The text is ([\d,\s\u00a0]+) characters; (.+) allows ([\d,\s\u00a0]+)\.$/, (_, a, p, b) => `В тексте ${ruCount(a, 'символ', 'символа', 'символов')}; ${p} допускает до ${b}.`],
  [/^The title is ([\d,\s\u00a0]+) characters; (.+) allows ([\d,\s\u00a0]+)\.$/, (_, a, p, b) => `В заголовке ${ruCount(a, 'символ', 'символа', 'символов')}; ${p} допускает до ${b}.`],
  [/^Alt text is ([\d,\s\u00a0]+) characters; Instagram allows ([\d,\s\u00a0]+)\.$/, (_, a, b) => `В alt-тексте ${ruCount(a, 'символ', 'символа', 'символов')}; Instagram допускает до ${b}.`],
  [/^Instagram allows at most (\d+) tagged people on a picture\.$/, (_, n) => `Instagram допускает не более ${n} отмеченных пользователей на фото.`],
  [/^“(.+)” is not a valid Instagram username \(letters, numbers, dots and underscores, up to 30 characters\)\.$/, (_, h) => `«${h}» — некорректное имя пользователя Instagram (буквы, цифры, точки и подчёркивания, до 30 символов).`],
  [/^Tag position for @(.+) must be between 0 and 1 \(0% to 100%\)\.$/, (_, h) => `Координаты отметки для @${h} должны быть от 0 до 1 (0%–100%).`],
  [/^Tagging (.+) on the picture\.$/, (_, names) => `Отметки на фото: ${names}.`]
]

/** What a platform takes in a post, and notes about files. */
export const RU_MEDIA_PATTERNS: readonly PatternRule[] = [
  [/^(.+) has no title: the title is left out\.$/, (_, p) => `На ${p} нет отдельного заголовка: поле заголовка пропускается.`],
  [/^(.+) has no link field: a link is added at the end of the text, and counts against the text limit\.$/, (_, p) => `На ${p} нет отдельного поля для ссылки: ссылка добавляется в конец текста и учитывается в лимите символов.`],
  [/^(.+) has no link field: the link is added at the end of the text\.$/, (_, p) => `На ${p} нет отдельного поля для ссылки: ссылка добавляется в конец текста.`],
  [/^(.+) does not make an address in a caption clickable: put the link in the profile\.$/, (_, p) => `${p} не делает адрес в подписи кликабельным: поставьте ссылку в профиль.`],
  [/^(.+) does not make a link in a post clickable and has no field for it: the caption ends with "(.+)", and the link belongs in the profile\.$/, (_, p, ending) => `${p} не делает ссылки в посте кликабельными и не имеет поля для них: подпись завершается строкой «${ending}», а саму ссылку стоит разместить в профиле.`],
  [/^(.+) shows no formatting: the marks are removed and the words stay\.$/, (_, p) => `${p} не поддерживает форматирование: разметка убирается, остаётся чистый текст.`],
  [/^(.+) cannot cross words out: they show as they are\.$/, (_, p) => `${p} не поддерживает зачёркивание: слова отображаются обычным текстом.`],
  [/^(.+) has no spoilers: the hidden words show as they are\.$/, (_, p) => `${p} не поддерживает спойлеры: скрытый текст отображается открыто.`],
  [/^(.+) has no tables: the rows are shown as lines, the cells apart by a bar\.$/, (_, p) => `${p} не поддерживает таблицы: строки выводятся построчно, а ячейки разделяются вертикальной чертой.`],
  [/^(.+) takes the pictures beside the text, not inside it: they are shown after the text, in order\.$/, (_, p) => `${p} прикрепляет изображения отдельно от текста: они показываются после текста по порядку.`],
  [/^(.+) takes the video beside the text, not inside it: it is shown after the text\.$/, (_, p) => `${p} прикрепляет видео отдельно от текста: оно показывается после текста.`],
  [/^(.+) takes no pictures with a post\.$/, (_, p) => `${p} не принимает изображения в постах.`],
  [/^(.+) takes no videos with a post\.$/, (_, p) => `${p} не принимает видео в постах.`],
  [/^(.+) needs a picture(.*): add one\.$/, (_, p, extra) => `Для публикации на ${p} нужно изображение${extra}: добавьте его.`],
  [/^(.+) needs a video: add one\.$/, (_, p) => `Для публикации на ${p} нужно видео: добавьте его.`],
  [/^(.+) takes a video or pictures with a post, not both: take one kind out\.$/, (_, p) => `${p} принимает либо видео, либо изображения, но не оба сразу: уберите один из типов.`],
  [/^(.+) takes pictures or one video in a post through its API, not both\. Take one of them off, or publish the post on (.+) yourself\.$/, (_, p1, p2) => `Через API ${p1} принимает либо изображения, либо одно видео, но не оба вместе. Уберите лишнее или опубликуйте пост на ${p2} самостоятельно.`],
  [/^(.+) takes at most (\d+) pictures?; this post has (\d+)\.$/, (_, p, max, cur) => `${p} принимает не более ${ruCount(max, 'изображения', 'изображений', 'изображений')}; в этом посте ${cur}.`],
  [/^(.+) takes at most ([\d,\s\u00a0]+) characters with a picture or a video; this post has ([\d,\s\u00a0]+)\. Shorten the words, or send them without the picture\.$/, (_, p, max, cur) => `${p} допускает до ${max} символов с изображением или видео; сейчас ${cur}. Сократите текст или отправьте без медиа.`],
  [/^(.+) takes a picture or a video through its API only from an address on the internet\. Set up “A place for files” in Settings \(a storage bucket of your own\), or take it off the post, or publish the post on (.+) yourself\.$/, (_, p1, p2) => `Через API ${p1} принимает изображения и видео только по публичной ссылке. Настройте «Хранилище файлов» в Настройках, уберите медиа или опубликуйте пост на ${p2} самостоятельно.`],
  [/^(.+) takes a picture through its API only as a JPEG file\. The application makes one from a PNG by itself, and “(.+)” is neither\. Save it as JPEG or PNG and put that one on the post, or publish the post on (.+) yourself\.$/, (_, p1, file, p2) => `Через API ${p1} принимает изображения только в формате JPEG (приложение само конвертирует PNG, но «${file}» не JPEG и не PNG). Сохраните файл как JPEG или PNG или опубликуйте пост на ${p2} самостоятельно.`],
  [/^(.+) takes (.+) pictures; this one is (.+)\. Use one of those\.$/, (_, p, allowed, got) => `${p} принимает изображения в формате ${allowed}; этот файл — ${got}. Используйте поддерживаемый формат.`],
  [/^(.+) takes (.+) with a post; this post has (.+)\.$/, (_, p, allowed, got) => `${p} принимает ${allowed}; в этом посте ${got}.`],
  [/^(.+) only takes pictures from (.+) \(tall\) to (.+) \(wide\); anything else is cropped\.$/, (_, p, tall, wide) => `${p} принимает изображения с соотношением сторон от ${tall} (вертикальное) до ${wide} (широкое); всё остальное будет обрезано.`],
  [/^The picture is (\d+) × (\d+) pixels, taller than (.+) takes \(down to (.+)\), which would crop it\. Use a picture inside that shape\.$/, (_, w, h, p, lim) => `Изображение ${w} × ${h} пикс. выше, чем допускает ${p} (предел ${lim}), и будет обрезано. Выберите изображение с подходящими пропорциями.`],
  [/^The picture is (\d+) × (\d+) pixels, wider than (.+) takes \(up to (.+)\), which would crop it\. Use a picture inside that shape\.$/, (_, w, h, p, lim) => `Изображение ${w} × ${h} пикс. шире, чем допускает ${p} (предел ${lim}), и будет обрезано. Выберите изображение с подходящими пропорциями.`],
  [/^The picture is (.+); (.+) takes up to (.+)\. Use a smaller one\.$/, (_, sz, p, max) => `Размер изображения — ${sz}; ${p} допускает до ${max}. Выберите файл поменьше.`],
  [/^A video is not sent to (.+) through its API by this application\. Take the video off, or publish it on (.+) yourself\.$/, (_, p1, p2) => `Это приложение не отправляет видео на ${p1} через API. Уберите видео или опубликуйте его на ${p2} самостоятельно.`],
  [/^From this application Reddit takes one picture as a post by itself; this post has (\d+)\. The AI browser can send more: choose it in the settings and press Send yourself\.$/, (_, n) => `Из этого приложения Reddit принимает одно изображение в посте; сейчас их ${n}. ИИ-браузер может отправить больше: выберите его в настройках и нажмите «Отправить» самостоятельно.`],
  [/^The video goes out as a Reel on (.+)\.$/, (_, p) => `Видео будет опубликовано как Reel на ${p}.`],
  [/^The frame at ([\d:]+)$/, (_, t) => `Кадр на ${t}`],
  [/^The cover: the frame at ([\d:]+)$/, (_, t) => `Обложка: кадр на ${t}`],
  [/^The cover of the video (.+)$/, (_, n) => `Обложка видео ${n}`],
  [/^(.+) chooses the cover of the video itself: the application cannot set your frame there\.$/, (_, p) => `${p} выбирает обложку видео сам: приложение не может задать там ваш кадр.`],
  [/^(.+) go to (.+) only through the AI browser, on a send of your own \(a press of Send, or a time you set\): choose it in the settings and send this by hand, or use “Copy post” and publish it by hand\.$/, (_, what, p) => `${what} отправляются на ${p} только через ИИ-браузер по вашему действию (кнопка «Отправить» или заданное время): выберите его в настройках и отправьте вручную либо воспользуйтесь «Копировать пост».`],
  [/^(.+) go to (.+) only through the AI browser, on a send of your own \(a press of Send, or a time you set\)\. It is not available in this build: use “Copy post” and publish it by hand\.$/, (_, what, p) => `${what} отправляются на ${p} только через ИИ-браузер. В этой сборке он недоступен: используйте «Копировать пост» и опубликуйте вручную.`],
  [/^(.+): larger than (\d+) MB\.$/, (_, f, mb) => `${f}: больше ${mb} МБ.`],
  [/^(.+) could not be read\.$/, (_, f) => `Не удалось прочитать ${f}.`],
  [
    /^(.+): drop it from the Finder, or press “(Choose files…|Choose a video…|Choose a file…)”; a video cannot be added from here\.$/,
    (_, f, button) => `${f}: перетащите файл из Finder или нажмите «${CHOOSE_BUTTONS[button]}»; видео нельзя добавить отсюда.`
  ],
  [/^(.+): drop it from the Finder into the application's window; a video cannot be added from here\.$/, (_, f) => `${f}: перетащите файл из Finder в окно приложения; видео нельзя добавить отсюда.`],
  [/^(.+) is not a video: only MP4, MOV, M4V and WebM videos can be chosen here\.$/, (_, f) => `${f} — не видео: здесь можно выбрать только видео MP4, MOV, M4V и WebM.`],
  [/^(.+): only a video \(MP4, MOV, M4V or WebM\) can be chosen here\.$/, (_, f) => `${f}: здесь можно выбрать только видео (MP4, MOV, M4V или WebM).`],
  [/^(Vertical|Square|Wide) video, (\d+(?:\.\d+)?:\d+) · (\d+) × (\d+)$/, (_, o, r, w, h) => `${VIDEO_ORIENTATION[o]}, ${r} · ${w} × ${h}`],
  [/^(Vertical|Square|Wide) video · (\d+) × (\d+)$/, (_, o, w, h) => `${VIDEO_ORIENTATION[o]} · ${w} × ${h}`],
  [/^The file of "(.+)" is not in the library folder any more\.$/, (_, f) => `Файла «${f}» больше нет в папке медиатеки.`],
  // `[\s\S]+`, not `.+`: a long text with no `": ` is given up at once instead of tried from every place (a stranger's words reach this list).
  [/^Attachment "(.+?)": ([\s\S]+)$/, (whole, name, why) => {
    const reason = attachmentReason(why)
    return reason ? `Вложение «${name}»: ${reason}` : whole
  }],
  [/^The size of (\d+) videos? of the library was read\.$/, (_, n) => `Прочитан размер ${ruCount(n, 'видео', 'видео', 'видео')} медиатеки.`],
  [/^Play the video: (.+)$/, (_, f) => `Воспроизвести видео: ${f}`],
  [/^Facebook refuses a Reel smaller than 540 × 960; this video is (\d+) × (\d+)\.$/, (_, w, h) => `Facebook не принимает Reel меньше 540 × 960; это видео — ${w} × ${h}.`],
  [/^(.+) charges your developer app (.+), and (.+)\. This is (.+)'s price list of (.+); today's prices are in its Developer Console\.$/, (_, p, c1, c2, p2, date) => `${p} списывает с вашего developer-приложения ${c1} и ${c2}. Это тарифы ${p2} от ${date}; актуальные цены — в Developer Console.`],
  [/^(.+) charges your developer app about (.+) for this answer\. This is (.+)'s price list of (.+); today's prices are in its Developer Console\.$/, (_, p, c, p2, date) => `${p} списывает с вашего developer-приложения около ${c} за этот ответ. Это тарифы ${p2} от ${date}; актуальные цены — в Developer Console.`],
  [/^at most (\d+) videos?$/, (_, n) => `не более ${ruCount(n, 'видео', 'видео', 'видео')}`],
  [/^up to (.+)$/, (_, x) => `до ${x}`]
]
