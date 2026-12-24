/**
 * Master English -> Russian UI dictionary assembled from all 11 domain modules.
 * Also adds HTML-entity-decoded aliases (e.g. `&amp;` -> `&`, `&rsquo;` -> `’`) so both JSX
 * source strings and live browser DOM text nodes match identically.
 */

import { RU_ACCOUNT_CHECK } from './account-check'
import { RU_ASSISTANT } from './assistant'
import { RU_CLOUD } from './cloud'
import { RU_LOCATION } from './location'
import { RU_ACCOUNTS } from './accounts'
import { RU_AUDIENCE } from './audience'
import { RU_STUDIO } from './studio'
import { RU_AI_ACTIVITY } from './ai-activity'
import { RU_CHANNELS } from './channels'
import { RU_FEED } from './feed'
import { RU_LOGS } from './logs'
import { RU_OVERVIEW } from './overview'
import { RU_POSTS } from './posts'
import { RU_PRODUCTS } from './products'
import { RU_REVIEW } from './review'
import { RU_RESEARCH } from './research'
import { RU_OUTREACH } from './outreach'
import { RU_REEL } from './reel'
import { RU_REEL_CORE } from './reel-core'
import { RU_SETTINGS } from './settings'
import { RU_SHARED } from './shared'
import { RU_SHELL } from './shell'

const RU_EXTRA: Record<string, string> = {
  // Language switcher & Settings language card
  Language: 'Язык',
  'Interface language': 'Язык интерфейса',
  'Switch interface language (English / Russian)': 'Переключить язык интерфейса (English / Русский)',
  'Switches the application interface, menus, tray and account browser toolbars immediately. Your product data, posts, drafts and AI prompts are never modified.':
    'Мгновенно переключает язык интерфейса, меню, значка в строке меню и панели браузера аккаунтов. Данные о продуктах, посты, черновики и запросы ИИ не изменяются.',
  'AI engine, video generation, voice-over, language, notifications, appearance, publishing, base mailbox, local web access and version':
    'ИИ-движок, генерация видео, озвучка, язык, уведомления, оформление, публикация, базовый почтовый ящик, локальный веб-доступ и версия',

  // Concise topbar action labels (prevent clipping at standard desktop widths)
  'Pause automation': 'Пауза',
  'Resume automation': 'Возобновить',
  'None connected': 'Не подключены',

  // Single-word tabs, statuses, badges, categories, themes, colours & languages
  Ahead: 'Впереди',
  Allow: 'Разрешить',
  Analyzed: 'Проанализировано',
  Analyzing: 'Анализ…',
  Approval: 'Одобрение',
  Asked: 'Запрошено',
  Assumption: 'Предположение',
  Aubergine: 'Баклажан',
  Audience: 'Аудитория',
  Automatic: 'Автоматически',
  Banned: 'Заблокирован',
  Berry: 'Ягодный',
  Bold: 'Жирный',
  Calendar: 'Календарь',
  Cancelled: 'Отменено',
  Card: 'Карточка',
  Christmas: 'Рождество',
  Code: 'Код',
  Communication: 'Коммуникация',
  Complaint: 'Жалоба',
  Confirmed: 'Подтверждено',
  Connected: 'Подключён',
  Connection: 'Подключение',
  Contradiction: 'Противоречие',
  Criticism: 'Критика',
  Daylight: 'Дневной свет',
  Decide: 'Решения',
  Deferred: 'Отложено',
  Deleted: 'Удалено',
  Document: 'Документ',
  Drafted: 'Черновик готов',
  Drafts: 'Черновики',
  Easter: 'Пасха',
  Events: 'События',
  External: 'Внешняя',
  Fact: 'Факт',
  Fading: 'Спадает',
  Failed: 'Ошибка',
  Female: 'Женский',
  Forest: 'Лесной',
  French: 'Французский',
  German: 'Немецкий',
  Given: 'Получено',
  Goal: 'Цель',
  Goals: 'Цели',
  Graphite: 'Графит',
  Growing: 'Растёт',
  Halloween: 'Хэллоуин',
  Heading: 'Заголовок',
  Headline: 'Заголовок',
  Hybrid: 'Гибридная',
  Identity: 'Суть продукта',
  'In 1 hour': 'Через 1 час',
  Indigo: 'Индиго',
  Internal: 'Встроенный',
  Italian: 'Итальянский',
  Lagoon: 'Лагуна',
  List: 'Список',
  Longer: 'Длиннее',
  Mail: 'Почта',
  Male: 'Мужской',
  Materials: 'Материалы',
  Member: 'Участник',
  Mention: 'Упоминание',
  Mentions: 'Упоминания',
  Midnight: 'Полночь',
  Minimal: 'Минимализм',
  None: 'Нет',
  Noted: 'Замечено',
  Notes: 'Заметки',
  Objection: 'Возражение',
  Observe: 'Наблюдение',
  Ocean: 'Океан',
  Offer: 'Предложение',
  'On a schedule': 'По расписанию',
  Orchid: 'Орхидея',
  Other: 'Другой',
  Over: 'Завершена',
  Passport: 'Паспорт',
  Paused: 'На паузе',
  Photo: 'Фото',
  Pictures: 'Изображения',
  Place: 'Место',
  Plan: 'План',
  Polish: 'Польский',
  Portrait: 'Портрет',
  Portuguese: 'Португальский',
  Preparing: 'Подготовка',
  Problem: 'Проблема',
  Prohibited: 'Запрещено',
  Publication: 'Публикации',
  Question: 'Вопрос',
  Quote: 'Цитата',
  Reached: 'Достигнуто',
  Rejected: 'Отклонено',
  Replaced: 'Заменено',
  Restricted: 'Ограничено',
  Results: 'Результаты',
  Retrying: 'Повтор',
  Rewrite: 'Переписать',
  Runs: 'Запуски',
  'S3 bucket (R2 / AWS / B2)': 'S3-бакет (R2 / AWS / B2)',
  Say: 'Сказать',
  Scheduled: 'Запланировано',
  Sending: 'Отправка',
  Short: 'Короткий',
  Shorter: 'Короче',
  Shot: 'Кадр',
  Showcase: 'Витрина',
  Simpler: 'Проще',
  Slide: 'Слайд',
  Soon: 'Скоро',
  Spam: 'Спам',
  Spanish: 'Испанский',
  Spoiler: 'Спойлер',
  Square: 'Квадрат',
  Starred: 'Избранное',
  Story: 'История',
  Strategy: 'Стратегия',
  Strikethrough: 'Зачёркнутый',
  Sunset: 'Закат',
  Superscript: 'Надстрочный',
  Table: 'Таблица',
  Tags: 'Теги',
  Tall: 'Высокий',
  Testimonials: 'Отзывы',
  Thanks: 'Благодарность',
  Thanksgiving: 'День благодарения',
  Themes: 'Темы',
  Trust: 'Доверие',
  Turkish: 'Турецкий',
  Ukrainian: 'Украинский',
  Updated: 'Обновлено',
  Verified: 'Проверено',
  Videos: 'Видео',
  Views: 'Просмотры',
  Waiting: 'Ожидание',
  Warmer: 'Теплее',
  Wide: 'Широкий',
  'change it with Edit details above': 'измените через «Редактировать» выше',

  // Zodiac signs & short months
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
  Pisces: 'Рыбы',
  Jan: 'Янв',
  Feb: 'Фев',
  Mar: 'Мар',
  Apr: 'Апр',
  Jun: 'Июн',
  Jul: 'Июл',
  Aug: 'Авг',
  Sep: 'Сен',
  Oct: 'Окт',
  Nov: 'Ноя',
  Dec: 'Дек',

  // Calendar weekdays, months & date helpers
  Sun: 'Вс',
  Mon: 'Пн',
  Tue: 'Вт',
  Wed: 'Ср',
  Thu: 'Чт',
  Fri: 'Пт',
  Sat: 'Сб',
  Sunday: 'Воскресенье',
  Monday: 'Понедельник',
  Tuesday: 'Вторник',
  Wednesday: 'Среда',
  Thursday: 'Четверг',
  Friday: 'Пятница',
  Saturday: 'Суббота',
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
  December: 'Декабрь',
  Today: 'Сегодня',
  today: 'сегодня',
  Yesterday: 'Вчера',
  yesterday: 'вчера',
  Tomorrow: 'Завтра',
  tomorrow: 'завтра',
  Earlier: 'Ранее',
  now: 'сейчас',
  'just now': 'только что',
  'prepare now': 'подготовить сейчас',

  // Common inline fragments & form defaults
  'In use': 'Используется',
  'Open this link on this Mac:': 'Откройте эту ссылку на этом Mac:',
  'Saved in the keychain vault · login name': 'Сохранено в связке ключей · логин',
  'Notes: what’s new': 'Заметки: что нового',
  'Will be posted to': 'Будет опубликовано в',
  '“Next free time” uses the channel’s posting times.': '«Ближайший свободный слот» использует расписание канала.',
  'No promotion goals set.': 'Цели продвижения не заданы.',
  'No website yet': 'Сайта пока нет',
  'Fix it on the': 'Исправьте на экране',
  'Choose English or Russian for the interface language.': 'Выберите английский или русский язык интерфейса.',
  optional: 'необязательно',

  // Inline-element sentence fragments (around <strong>/<code>/<a>)
  'cannot be tested without publishing something, and this application never publishes test messages to a real community. They show “Needs verification” until the first message you authorize is sent and confirmed on the platform.':
    'нельзя проверить без публикации, а это приложение никогда не публикует тестовые сообщения в реальном сообществе. Они отмечены как «Требуется проверка», пока первое одобренное вами сообщение не будет отправлено и подтверждено на платформе.',
  'Run the analysis to draft it from your sources, or add the first statement yourself.':
    'Запустите анализ, чтобы собрать черновик из ваших источников, или добавьте первое утверждение вручную.',
  'No promotion strategy selected yet. Press': 'Стратегия продвижения пока не выбрана. Нажмите',
  'to let the app choose and apply the best fit from your passport, or pick one below.':
    ', чтобы приложение выбрало и применило лучший вариант по паспорту, или выберите её ниже.',
  'Analysis needs one. You can still fill in the passport by hand on the Passport tab, or':
    'Он нужен для анализа. Вы всё равно можете заполнить паспорт вручную на вкладке «Паспорт» или',
  'New comments, drafts to approve and connection problems appear here.':
    'Здесь появляются новые комментарии, черновики на одобрение и проблемы с подключением.',
  'Instagram and Threads take a picture or a video through their API only from an address on the internet. Connect a small storage store of your own (':
    'Instagram и Threads принимают изображения и видео через API только по ссылке из интернета. Подключите собственное небольшое хранилище (',
  ', or any S3-compatible bucket): each file is uploaded for the minutes of a send and deleted right afterwards. Posts sent through a browser do not need this.':
    ' или любой S3-совместимый бакет): файл загружается только на время отправки и сразу удаляется. Для публикации через браузер это не требуется.',
  '(put/get/delete inside': '(put/get/delete внутри',
  'only):': 'и только там):',
  '. The read-write token is in the keychain vault.': '. Токен чтения и записи хранится в связке ключей.',
  '. The secret access key is in the keychain vault.': '. Секретный ключ доступа хранится в связке ключей.',
  '. Non-promotional personal posts are scheduled automatically every 10 days.': '. Личные посты без рекламы планируются автоматически каждые 10 дней.',
  'Facebook, Instagram, Threads, and LinkedIn ask for a public': 'Facebook, Instagram, Threads и LinkedIn требуют публичную',
  '(and Meta also asks for a': '(а Meta также требует',
  ') when creating or taking live a developer app. Publish both directly to your Public Vercel Blob store as plain-text pages (Vercel Blob serves':
    ') при создании или публикации приложения разработчика. Опубликуйте обе страницы в публичном хранилище Vercel Blob как текстовые файлы (Vercel Blob отдаёт',
  'inline with HTTP 200 OK, whereas': 'встроенно с кодом HTTP 200 OK, тогда как',
  'on Vercel Blob forces a file download).': 'в Vercel Blob вызывает скачивание файла).',
  'If you prefer hosting a styled HTML page on your own domain (for example':
    'Если вы предпочитаете разместить оформленную HTML-страницу на собственном домене (например,',
  'on Vercel or your product site), copy the generated standalone HTML files below:':
    'на Vercel или сайте вашего продукта), скопируйте готовые автономные HTML-файлы ниже:',
  'Your own mailbox (Gmail, iCloud, Fastmail…). From it the app proposes a separate address for each account, for example':
    'Ваш собственный почтовый ящик (Gmail, iCloud, Fastmail…). На его основе приложение предложит отдельный адрес для каждого аккаунта, например',
  '. Optionally connect read-only IMAP with an app password to read account mail and verification codes in':
    '. При желании подключите IMAP в режиме чтения с паролем приложения, чтобы читать письма аккаунтов и коды подтверждения в разделе',
  'From': 'От',

  // Facebook Page Studio, Cover banner & Founder Public Page UI
  'Facebook Page studio (AI)': 'Студия Facebook-страницы (ИИ)',
  'Create a Facebook Page, generate avatar & cover banner, and fill in Page details with AI':
    'Создайте страницу Facebook, сгенерируйте аватар и обложку и заполните профиль страницы с ИИ',
  'Managed via': 'Управляется через',
  'Uses this account’s browser:': 'Используется браузер этого аккаунта:',
  '· create or fill in the Page with AI': '· создание или заполнение страницы с ИИ',
  'Facebook browser for AI:': 'Браузер Facebook для ИИ:',
  'Facebook browser for AI': 'Браузер Facebook для ИИ',
  'This account': 'Этот аккаунт',
  'Personal login': 'Личный вход',
  'Connect separate personal Facebook login': 'Подключить отдельный личный вход Facebook',
  'Uses this account’s own browser session. Make sure you are signed in to your personal Facebook account in this browser before running the AI.':
    'Использует собственную браузерную сессию этого аккаунта. Перед запуском ИИ убедитесь, что в этом браузере выполнен вход в ваш личный аккаунт Facebook.',
  'You stopped the AI. Its window was closed; open the browser to continue yourself.':
    'Вы остановили ИИ. Его окно закрыто — откройте браузер, чтобы продолжить самостоятельно.',
  'Choose a signed-in personal Facebook browser account (or a Facebook account’s browser) to create or fill a Facebook Page.':
    'Выберите личный браузерный аккаунт Facebook с выполненным входом (или браузер аккаунта Facebook), чтобы создать или заполнить страницу Facebook.',
  'Public Facebook Page for this founder': 'Публичная страница Facebook для сооснователя',
  'Facebook Page for this product': 'Страница Facebook для этого продукта',
  'Facebook requires one real personal account, and lets you create a separate Public Page (Entrepreneur / Public Figure) under it. The AI can create this Page, fill in your bio, website, avatar and cover banner, and then publish through the official Page API.':
    'Facebook требует один настоящий личный аккаунт и позволяет создать под ним отдельную публичную страницу (Entrepreneur / Public Figure). ИИ может создать эту страницу, заполнить био, сайт, аватар и обложку, а затем публиковать через официальный Page API.',
  'A Facebook Page has no separate email or password — you create and manage it from your existing personal Facebook account. One personal account can manage Pages for all your products and founder profiles.':
    'У страницы Facebook нет отдельного e-mail и пароля — она создаётся и управляется из вашего настоящего личного аккаунта Facebook. Один личный аккаунт может вести страницы всех ваших продуктов и профилей сооснователя.',
  Category: 'Категория',
  'Entrepreneur / Public Figure': 'Entrepreneur / Public Figure (Предприниматель / Публичная личность)',
  'Software / App / Product': 'Software / App / Product (ПО / Приложение / Продукт)',
  'Profile avatar': 'Аватар профиля',
  'Page cover': 'Обложка страницы',
  'No Page cover yet': 'Обложки пока нет',
  'Ready for upload': 'Готово к загрузке',
  'Not created yet': 'Ещё не создано',
  'Create Page cover': 'Создать обложку страницы',
  'Create new cover': 'Создать новую обложку',
  'Making cover…': 'Создаём обложку…',
  'Use my own cover…': 'Выбрать свою обложку…',
  'Save cover file…': 'Сохранить файл обложки…',
  'Page cover banner idea (optional)': 'Идея для обложки страницы (необязательно)',
  'Propose or describe the avatar in the profile first': 'Сначала предложите профиль или опишите аватар в карточке профиля',
  'Connect your real personal Facebook login once in the app browser — then the AI can create and fill Pages for both your products and your founder profile.':
    'Подключите свой настоящий личный вход Facebook один раз во встроенном браузере — после этого ИИ сможет создавать и заполнять страницы для ваших продуктов и профиля сооснователя.',
  'Connect personal Facebook login': 'Подключить личный вход Facebook',
  'Opening…': 'Открытие…',
  'Sign in to your personal Facebook account in its browser window first, then press “Check sign-in” to unlock AI Page creation and filling.':
    'Сначала войдите в свой личный аккаунт Facebook в окне его браузера, затем нажмите «Проверить вход», чтобы открыть создание и заполнение страниц с ИИ.',
  'Sign in to personal Facebook': 'Войти в личный Facebook',
  'Check sign-in': 'Проверить вход',
  'Open my Facebook Pages': 'Открыть мои страницы Facebook',
  'Fill / update Page with AI': 'Заполнить / обновить страницу с ИИ',
  'Filling Page…': 'Заполнение страницы…',
  'Make Public Page (API)': 'Создать публичную страницу (API)',
  'Make personal login (Browser)': 'Создать личный вход (Браузер)',
  'Public Page (API) or personal login (Browser)': 'Публичная страница (API) или личный вход (Браузер)',
  'Personal profile · On Facebook you can create a Public Founder Page (Platform API) under your real Facebook login or connect your personal login (Web browser). Threads connects via Platform API directly.':
    'Личный профиль · На Facebook можно создать публичную страницу сооснователя (Platform API) через ваш реальный вход Facebook или подключить личный вход (Веб-браузер). Threads подключается через Platform API напрямую.',
  'Individual human person (e.g. you as founder/co-founder). On Facebook you can run a Public Founder Page (Platform API) under your real Facebook login or use Web browser for personal groups; Instagram Creator and Threads also support Platform API.':
    'Живой человек (например, вы как основатель/сооснователь). На Facebook можно вести публичную страницу сооснователя (Platform API) из своего настоящего входа Facebook или использовать веб-браузер для личных групп; Instagram Creator и Threads также поддерживают Platform API.',
  'An individual human person (you as founder/co-founder or a persona). On Facebook you can run a separate':
    'Живой человек (вы как основатель/сооснователь или персона). На Facebook можно вести отдельную',
  'Public Founder Page (Platform API)': 'Публичную страницу сооснователя (Platform API)',
  'managed under your one real Facebook login — or use': 'через ваш единственный реальный вход Facebook — или использовать',
  'for personal groups.': 'для личных групп.',
  'also work via': 'также работают через',
  'Facebook API works for Facebook Pages — both product/brand Pages and personal founder/public-figure Pages managed under your personal Facebook login. Personal timelines and Groups stay in Web browser mode.':
    'Facebook API работает со страницами Facebook — как со страницами продуктов/брендов, так и с личными публичными страницами сооснователя под вашим личным входом Facebook. Личная лента и группы остаются в режиме веб-браузера.',
  'Personal Facebook': 'Личный Facebook',
  'Choose a signed-in personal Facebook browser account to create or fill a Facebook Page.':
    'Выберите личный браузерный аккаунт Facebook с выполненным входом, чтобы создать или заполнить страницу Facebook.',
  'Fill in the profile name (or link a product) first so the AI knows what Page name to enter.':
    'Сначала укажите имя профиля (или привяжите продукт), чтобы ИИ знал, какое название страницы ввести.',
  'The Facebook Page details were updated. Open the Facebook browser to review the Page.':
    'Данные страницы Facebook обновлены. Откройте браузер Facebook, чтобы проверить страницу.',
  'The AI could not finish updating the Page.': 'ИИ не смог завершить обновление страницы.',
  'The AI ended without confirming the Page updates. Open the Facebook browser to check the Page.':
    'ИИ завершил работу без подтверждения обновления страницы. Откройте браузер Facebook, чтобы проверить её.'
}

function decodeHtmlEntities(key: string): string {
  if (!key.includes('&')) return key
  return key
    .replace(/&amp;/g, '&')
    .replace(/&rsquo;/g, '’')
    .replace(/&lsquo;/g, '‘')
    .replace(/&ldquo;/g, '“')
    .replace(/&rdquo;/g, '”')
    .replace(/&mdash;/g, '—')
    .replace(/&ndash;/g, '–')
    .replace(/&hellip;/g, '…')
    .replace(/&times;/g, '×')
    .replace(/&rarr;/g, '→')
    .replace(/&middot;/g, '·')
    .replace(/&nbsp;/g, ' ')
    .replace(/&#10;/g, '\n')
}

const MODULES: readonly Record<string, string>[] = [
  // First, so that words other screens already have keep their Russian: a later module wins.
  RU_REEL,
  RU_REEL_CORE,
  RU_OUTREACH,
  RU_SHARED,
  RU_LOGS,
  RU_OVERVIEW,
  RU_ACCOUNTS,
  RU_POSTS,
  RU_FEED,
  RU_PRODUCTS,
  RU_CHANNELS,
  RU_REVIEW,
  RU_RESEARCH,
  RU_SETTINGS,
  RU_SHELL,
  RU_AUDIENCE,
  RU_STUDIO,
  RU_AI_ACTIVITY,
  RU_ACCOUNT_CHECK,
  RU_CLOUD,
  RU_ASSISTANT,
  RU_LOCATION,
  RU_EXTRA
]

function buildDictionary(): Readonly<Record<string, string>> {
  const dict: Record<string, string> = {}
  for (const mod of MODULES) {
    for (const [key, value] of Object.entries(mod)) {
      dict[key] = value
      const decoded = decodeHtmlEntities(key)
      if (decoded !== key && dict[decoded] === undefined) {
        dict[decoded] = value
      }
      // Also allow matching straight-apostrophe vs curly-apostrophe variants seamlessly.
      if (key.includes('’')) {
        const straight = key.replace(/’/g, "'")
        if (dict[straight] === undefined) dict[straight] = value
      } else if (key.includes("'")) {
        const curly = key.replace(/'/g, '’')
        if (dict[curly] === undefined) dict[curly] = value
      }
    }
  }
  return dict
}

export const RU_EXACT: Readonly<Record<string, string>> = buildDictionary()
