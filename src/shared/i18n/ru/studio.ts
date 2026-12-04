/** Russian strings for the Studio: the ideas a product keeps for its posts, and the post form opened for one of them. */
import { pluralRu } from '../../language'
import type { PatternRule } from '../patterns'

export const RU_STUDIO: Record<string, string> = {
  'Studio': 'Студия',
  'Ideas for posts: ask, keep, mix, make a post': 'Идеи для постов: попросить, сохранить, смешать, сделать пост',
  'Loading the ideas': 'Загрузка идей',

  // The ask row.
  'What should the ideas be about?': 'О чём должны быть идеи?',
  'Leave empty and the AI looks at what it knows.': 'Оставьте пустым — и ИИ посмотрит на то, что уже знает.',
  'How many': 'Сколько',
  'Ask the AI for ideas': 'Попросить идеи у ИИ',
  'Add my own idea': 'Добавить свою идею',
  'Your idea': 'Ваша идея',
  'A short name: for example, a proposal on a yacht': 'Короткое название: например, предложение руки и сердца на яхте',
  'What the post would say (optional)': 'О чём будет пост (необязательно)',
  'What the post would say': 'О чём будет пост',
  'Keep the idea': 'Сохранить идею',
  '1 idea the AI proposed was left out: you already keep it.': 'Одна идея, предложенная ИИ, не добавлена: она у вас уже есть.',

  // What the application already knows.
  'Can also come from:': 'Идеи можно взять также из:',
  'Add as an idea': 'Добавить как идею',
  'Feed themes': 'Темы ленты',
  'Audience questions': 'Вопросы аудитории',
  'Dates ahead': 'Ближайшие даты',
  'Your notes': 'Ваши заметки',

  // The controls.
  'Starred': 'Со звездой',
  'Rejected': 'Отклонённые',
  'Search ideas': 'Поиск по идеям',
  'Most appealing first': 'Сначала самые привлекательные',
  'Most honest first': 'Сначала самые честные',
  'No idea matches the search.': 'Поиску не соответствует ни одна идея.',
  'No new ideas. Ask the AI for more, or add your own.': 'Новых идей нет. Попросите ещё у ИИ или добавьте свою.',
  'No starred ideas yet. Star the ones worth a post.': 'Идей со звездой пока нет. Отметьте звездой те, что достойны поста.',
  'No post was made from an idea yet.': 'Из идей пока не сделано ни одного поста.',
  'Nothing rejected.': 'Отклонённых идей нет.',
  'Every idea you keep is rejected. Ask the AI for more, or add your own.': 'Все ваши идеи отклонены. Попросите ещё у ИИ или добавьте свою.',
  'No ideas yet': 'Идей пока нет',
  'Ideas for posts are kept here: ask the AI, add your own, or take one from what the app already knows. Star the good ones, mix them, and make a post from any of them; nothing is posted from here.':
    'Здесь хранятся идеи для постов: попросите ИИ, добавьте свою или возьмите из того, что приложение уже знает. Отмечайте хорошие звездой, смешивайте их и делайте пост из любой; отсюда ничего не публикуется.',

  // A card.
  'Select for mixing': 'Выбрать для смешивания',
  'Star': 'Отметить звездой',
  'Remove the star': 'Снять звезду',
  'Not for me': 'Не подходит',
  'Make a post': 'Сделать пост',
  'Delete this idea for good?': 'Удалить эту идею навсегда?',
  'From the AI': 'От ИИ',
  'Your own': 'Ваша',
  'A mix': 'Смесь',
  'From the Feed': 'Из ленты',
  "From the audience's words": 'Из слов аудитории',
  'From a date ahead': 'Из ближайшей даты',
  'from:': 'из:',
  'your wish': 'ваше пожелание',
  'Scores': 'Оценки',
  'Suits': 'Подходит для',
  'Appeal': 'Привлекательность',
  'Clickbait': 'Кликбейт',
  'Honesty': 'Честность',
  'Effort': 'Трудоёмкость',
  'Promises more than the post gives': 'Обещает больше, чем даёт пост',
  '1 post made': 'Сделан 1 пост',

  // Mixing.
  'Mix ideas': 'Смешать идеи',
  'Optional: what the mix should be like': 'Необязательно: какой должна быть смесь',
  'What the mix should be like': 'Какой должна быть смесь',
  'Mixing…': 'Смешивает…',
  'Clear selection': 'Снять выбор',
  'Select one more idea to mix.': 'Выберите ещё одну идею, чтобы смешать.',
  'Five ideas at most go into one mix.': 'В одну смесь входит не больше пяти идей.',

  // The post form opened for an idea.
  'From your idea': 'Из вашей идеи',

  'The AI here is told about it, and the post you save is remembered on the idea in the Studio.': 'ИИ в этой форме знает об этом, а пост, который вы сохраните, будет отмечен у идеи в Студии.',
  'Chosen angle': 'Выбранный угол подачи',

  // The workbench: the ways in.
  'Develop': 'Развить',
  'Show the whole idea': 'Показать идею целиком',
  'Develop a topic in the workbench': 'Развить тему в мастерской',
  'Workbench: 1 recent session': 'Мастерская: 1 недавняя сессия',
  'A topic to develop with the AI, without an idea': 'Тема, которую вы хотите развить с ИИ, без идеи',
  'A topic to develop': 'Тема для развития',
  'Develop the topic': 'Развить тему',
  'Recent sessions': 'Недавние сессии',
  'Nothing said yet': 'Пока ничего не сказано',
  'Chosen:': 'Выбрано:',
  'Opening the workbench': 'Открываем мастерскую',

  // The workbench: the header and the views.
  'Back to ideas': 'Назад к идеям',
  'Developing the topic': 'Развитие темы',
  'Make the post': 'Сделать пост',
  'No angle is chosen: “Make the post” takes the idea alone. Press “Use this angle” on a card to give the post form the angle too.':
    'Угол подачи не выбран: «Сделать пост» возьмёт только идею. Нажмите «Взять этот угол» на карточке, чтобы форма поста получила и его.',
  'Conversation': 'Разговор',
  'Kept angles': 'Оставленные углы подачи',
  'Nothing was said yet. Ask for angles, or write what you think about the idea: the AI answers with ways to make the post, each scored honestly.':
    'Пока ничего не сказано. Попросите углы подачи или напишите, что думаете об идее: ИИ ответит способами сделать пост, каждый с честной оценкой.',
  'No angle is kept yet. Press Keep on the ones worth a second look: they are shown here side by side.': 'Пока ни один угол подачи не оставлен. Нажмите «Оставить» на тех, что стоит рассмотреть ещё раз: здесь они показаны рядом.',
  'You': 'Вы',
  'AI': 'ИИ',

  // The workbench: what the owner says.
  'Quick asks': 'Быстрые просьбы',
  'Give me angles': 'Дай углы подачи',
  'Sharper': 'Острее',
  'Safer': 'Осторожнее',
  'Another side': 'С другой стороны',
  'Compare the kept': 'Сравни оставленные',
  'Cross the selected': 'Скрести выбранные',
  'Ask for angles first: there is nothing to work on yet.': 'Сначала попросите углы подачи: пока не над чем работать.',
  'Keep at least two angles to compare them.': 'Оставьте хотя бы два угла подачи, чтобы сравнить их.',
  'Write to the AI: what you think, what to change, what to look at': 'Напишите ИИ: что вы думаете, что изменить, на что посмотреть',
  'Write to the AI': 'Написать ИИ',
  'Cmd+Enter or Ctrl+Enter sends. A quick ask sends what is typed with it.': 'Cmd+Enter или Ctrl+Enter отправляет. Быстрая просьба отправляет вместе с собой то, что напечатано.',
  'Cross angles': 'Скрестить углы подачи',
  'Select one more angle to cross.': 'Выберите ещё один угол подачи, чтобы скрестить.',
  'Three angles at most go into one cross.': 'В одно скрещивание входит не больше трёх углов подачи.',
  'What you type below goes with it as your wish.': 'То, что вы напечатаете ниже, пойдёт вместе с этим как ваше пожелание.',

  // An angle card.
  'Select for crossing': 'Выбрать для скрещивания',
  'For whom': 'Для кого',
  'Risks': 'Риски',
  'You need': 'Вам понадобится',
  'Fit per platform': 'Насколько подходит каждой площадке',
  'Fits': 'Подходит для',
  'Keep': 'Оставить',
  'Drop': 'Отбросить',
  'Dropped': 'Отброшен',
  'Use this angle': 'Взять этот угол',
  'Stop using it': 'Больше не брать',
  'Text post': 'Текстовый пост',
  'Picture post': 'Пост с картинкой',
  'Carousel': 'Карусель',
  'Story': 'История',
  'Question to the audience': 'Вопрос аудитории',

  // What the core refuses.
  'That session is not kept any more.': 'Этой сессии больше нет.',
  'That angle is not kept any more.': 'Этого угла подачи больше нет.',
  'Say what to develop: choose an idea or type a topic.': 'Скажите, что развивать: выберите идею или напечатайте тему.',
  'An angle is new, kept or dropped.': 'Угол подачи бывает новым, оставленным или отброшенным.',
  'This angle belongs to another session.': 'Этот угол подачи относится к другой сессии.',
  'This session belongs to another product.': 'Эта сессия относится к другому продукту.',
  'That is not something the workbench can ask.': 'Такой просьбы в мастерской нет.',
  'Write something to the AI, or press one of the quick asks.': 'Напишите что-нибудь ИИ или нажмите одну из быстрых просьб.',
  'The angles to cross must be angles of this session.': 'Скрещивать можно только углы подачи этой сессии.',
  'That idea is not kept any more.': 'Этой идеи больше нет.',
  'Give the idea a title.': 'Дайте идее название.',
  'What the post would say must be text.': 'Описание поста должно быть текстом.',
  "An idea you add is your own, or comes from the Feed, the audience's words or a date ahead.": 'Идея, которую вы добавляете, — ваша собственная либо взята из ленты, из слов аудитории или из ближайшей даты.',
  'You already keep an idea with this title.': 'Идея с таким названием у вас уже есть.',
  'An idea is new, starred or rejected.': 'Идея бывает новой, со звездой или отклонённой.',
  'The idea of a post is named by its id.': 'Идея поста указывается по её идентификатору.',
  'This idea belongs to another product.': 'Эта идея относится к другому продукту.',
  'The ideas to mix must belong to this product.': 'Идеи для смешивания должны относиться к этому продукту.'
}

/** What the owner typed, as the refusals of the core name it. */
const OWNER_LINE: Record<string, string> = {
  'The topic': 'Тема',
  'What you write to the AI': 'То, что вы пишете ИИ',
  'What the cross should be like': 'Пожелание к скрещиванию',
  'What the ideas should be about': 'О чём должны быть идеи',
  'What the mix should be like': 'Пожелание к смеси'
}

const ideas = (n: number): string => pluralRu(n, 'идея', 'идеи', 'идей')
const count = (text: string): number => Number(text)

/** The lines of the Studio with a number inside them. Each begins or ends with its own words. */
export const RU_STUDIO_PATTERNS: readonly PatternRule[] = [
  [/^Workbench: (\d+) recent sessions$/, (_, n) => `Мастерская: ${n} ${pluralRu(count(n), 'недавняя сессия', 'недавние сессии', 'недавних сессий')}`],
  [/^(\d+) exchanges?$/, (_, n) => `${n} ${pluralRu(count(n), 'обмен репликами', 'обмена репликами', 'обменов репликами')}`],
  [/^(\d+) kept$/, (_, n) => `оставлено: ${n}`],
  [/^Kept angles \((\d+)\)$/, (_, n) => `Оставленные углы подачи (${n})`],
  [/^Cross selected \((\d+)\)$/, (_, n) => `Скрестить выбранные (${n})`],
  [/^Choose (\d+) or (\d+) angles to cross\.$/, (_, a, b) => `Выберите ${a} или ${b} угла подачи для скрещивания.`],
  [/^(The topic|What you write to the AI|What the cross should be like|What the ideas should be about|What the mix should be like) must be text\.$/, (_, what) => `${OWNER_LINE[what as string]} — это должен быть текст.`],
  [/^(The topic|What you write to the AI|What the cross should be like|What the ideas should be about|What the mix should be like) is longer than (\d+) characters\. Shorten it\.$/, (_, what, n) => `${OWNER_LINE[what as string]} — не длиннее ${n} символов. Сократите.`],
  [/^The AI answered in a session of the workbench with (\d+) angle\(s\)( from a cross)?$/, (_, n, cross) => `ИИ ответил в сессии мастерской, углов подачи: ${n}${cross ? ' (из скрещивания)' : ''}`],
  [/^(\d+) Feed themes?$/, (_, n) => `${n} ${pluralRu(count(n), 'тема ленты', 'темы ленты', 'тем ленты')}`],
  [/^(\d+) audience questions?$/, (_, n) => `${n} ${pluralRu(count(n), 'вопрос аудитории', 'вопроса аудитории', 'вопросов аудитории')}`],
  [/^(\d+) dates? ahead$/, (_, n) => `${n} ${pluralRu(count(n), 'ближайшая дата', 'ближайшие даты', 'ближайших дат')}`],
  [/^(\d+) notes?$/, (_, n) => `${n} ${pluralRu(count(n), 'заметка', 'заметки', 'заметок')}`],
  [/^(\d+) posts made$/, (_, n) => `${pluralRu(count(n), 'Сделан', 'Сделано', 'Сделано')} ${n} ${pluralRu(count(n), 'пост', 'поста', 'постов')}`],
  [/^Mix selected \((\d+)\)$/, (_, n) => `Смешать выбранные (${n})`],
  [/^(\d+) ideas the AI proposed were left out: you already keep them\.$/, (_, n) => `${n} ${ideas(count(n))}, предложенных ИИ, не добавлено: они у вас уже есть.`],
  [/^(\d+) idea\(s\) for posts were proposed( from a mix)?$/, (_, n, mix) => `Предложено идей для постов: ${n}${mix ? ' (из смеси)' : ''}`],
  [/^The title of an idea is at most (\d+) characters\. Put the rest into what the post would say\.$/, (_, n) => `Название идеи — не длиннее ${n} символов. Остальное перенесите в описание поста.`],
  [/^What the post would say is at most (\d+) characters\. Shorten it\.$/, (_, n) => `Описание поста — не длиннее ${n} символов. Сократите его.`],
  [/^Choose (\d+) to (\d+) ideas to mix\.$/, (_, a, b) => `Выберите от ${a} до ${b} идей для смешивания.`]
]
