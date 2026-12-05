/**
 * Russian for what the AI is doing: the titles of its runs (the core's `AI_TITLES`), as the progress panel and the pill of the top bar show them, and
 * the one-word states beside them. A title inside a longer line ("AI: <title> finished") is found here by the rules of `translate.ts`.
 */
export const RU_AI_ACTIVITY: Record<string, string> = {
  'Proposing a profile': 'Предложение профиля',
  'Making the picture': 'Создание картинки',
  'Creating the account on the site': 'Создание аккаунта на сайте',
  'Filling in the profile on the site': 'Заполнение профиля на сайте',
  'Suggesting channels': 'Подбор каналов',
  'Suggesting a goal': 'Подбор цели',
  'Writing a text': 'Написание текста',
  'Improving a text': 'Улучшение текста',
  'Reading the site to propose the product': 'Чтение сайта для описания продукта',
  'Suggesting roles': 'Подбор ролей',
  'Planning the channel': 'Планирование канала',
  'Reading the site to prepare its profile': 'Чтение сайта для подготовки его профиля',
  'Writing the product passport': 'Написание паспорта продукта',
  'Looking for contradictions in the passport': 'Поиск противоречий в паспорте',
  'Reading the code': 'Чтение кода',
  'Reading the documents': 'Чтение документов',
  'Writing a draft text': 'Написание черновика',
  'Improving a draft text': 'Улучшение черновика',
  'Drafting a reply': 'Подготовка ответа',
  'Drafting a publication': 'Подготовка публикации',
  'Judging the titles of new posts': 'Оценка заголовков новых постов',
  'Reading a post': 'Чтение поста',
  'Searching the platform for what people talk about': 'Поиск на платформе: о чём сейчас говорят',
  'Looking at the channel in the browser': 'Просмотр канала в браузере',
  'Checking the account in the browser': 'Проверка аккаунта в браузере',
  'Writing the caption': 'Написание подписи',
  'Cutting the caption into slides': 'Разбивка подписи на слайды',
  'Planning the picture': 'Планирование картинки',
  'Choosing an angle from the trends': 'Выбор угла подачи по трендам',
  'Assessing the post': 'Оценка поста',
  'Proposing post ideas': 'Предложение идей для постов',
  'Mixing ideas': 'Смешивание идей',
  'Developing the idea': 'Развитие идеи',
  'Crossing angles': 'Скрещивание углов подачи',
  'Translating': 'Перевод',

  // The state of a run, beside its time in the panel.
  'working': 'работает',
  'finished': 'готово',
  'stopped': 'остановлено',
  'failed': 'ошибка'
}
