(function () {
  'use strict';

  // n: item of the application's menu; s: [state id, label, note for the reviewer, another menu item]
  var SCREENS = [
    { t: 'Стратегия', n: 'setup', s: [
      ['custom', 'Своя активна', 'Собственная стратегия FairBuild со всеми параметрами из запроса и связями. REQ-002, REQ-003.'],
      ['active', 'Agency Partnerships активна', 'Встроенная стратегия с восемью этапами. Кампанию владелец отложил, стратегия осталась активной. REQ-001, REQ-003.'],
      ['second', 'Своя как дополнительная', 'На этом месте стратегия только подсказывает, и экран объясняет почему. REQ-002, REQ-003.'],
      ['other', 'Канал не email', 'Стратегия активна без кампании, причина названа. REQ-002, REQ-003.'],
      ['back', 'Снова активна', 'Параметры, условия, связи и результаты вернулись. REQ-002, REQ-005.'],
      ['del', 'Удаление', 'До подтверждения видно, что пропадёт и что останется. REQ-002.'],
      ['deleted', 'Удалена', 'Удалены только связи, кампании и партнёры на месте. REQ-002, REQ-003.'],
      ['direct', 'Предложен переход', 'Активна старая внешняя стратегия. Без подтверждения ничего не меняется. REQ-001.'],
      ['direct-kept', 'Переход отклонён', 'Старая стратегия осталась активной. REQ-001.'],
      ['none', 'Не выбрана', 'Каталог: «Партнёрства» и «Мои стратегии» — новые группы (предложение превью). REQ-001, REQ-006.'],
      ['nopass', 'Паспорт не одобрен', 'Подбор ИИ отключён, выбор вручную и создание своей стратегии доступны.'],
      ['loading', 'Загрузка', 'Стратегия загружается.'],
      ['error', 'Ошибка', 'Стратегию не удалось прочитать.']] },
    { t: 'Параметры', n: 'setup', s: [
      ['form', 'Пример FairBuild', 'Все 11 параметров. Переключатели «Показатель / Свой текст» и «Email / Другой канал» работают. REQ-002.'],
      ['form-new', 'Новая, пусто', 'Пустые параметры ничем не заполняются.'],
      ['form-err', 'Нет названия', 'Сохранить нельзя, причина стоит у поля.'],
      ['form-text', 'Свой текст', 'Метрику своими словами проверяет владелец. REQ-002, REQ-005.'],
      ['form-part', 'Нет порога и срока', 'Сохранить можно, но показатель не оценивается. REQ-002.'],
      ['form-other', 'Канал не email', 'Приложение различает email и другой канал по выбору, а не по тексту. REQ-002.'],
      ['form-late', 'Правка после писем', 'Отметка «Изменено позже» ставится отдельно для каждой кампании. REQ-005.'],
      ['form-builtin', 'Встроенная для продукта', 'Те же параметры у Agency Partnerships, только для этого продукта. REQ-001.']] },
    { t: 'Запуск кампании', n: 'setup', s: [
      ['start', 'Связать или создать', 'У продукта уже есть кампании. До подтверждения ничего не создаётся. REQ-003.'],
      ['start-running', 'Срок уже вышел', 'Кампания идёт давно, сигнал пересмотра появится сразу. REQ-002, REQ-005.'],
      ['linked', 'Связано', 'Кампания связана без изменений, сигнал уже виден.'],
      ['prep', 'Подготовленная', 'Кампания заполнена из стратегии, все поля можно изменить. REQ-003.', 'outreach'],
      ['prep-gaps', 'Не всё задано', 'Незаданные параметры остаются пустыми.', 'outreach'],
      ['prep-own', 'Критерий не подходит', 'Критерий своим текстом остаётся в стратегии, а в кампании он не задан. REQ-002, REQ-003.', 'outreach']] },
    { t: 'Подбор ИИ', n: 'setup', s: [
      ['ai-compare', 'Подтвердить замену', 'Стратегию выбрал владелец, поэтому замена ждёт его решения. REQ-006.'],
      ['ai-second', 'Заменить дополнительную', 'Основную подобрал ИИ, но дополнительную выбрал владелец. REQ-006.'],
      ['ai-best', 'Текущая лучше', 'ИИ не нашёл варианта лучше, ничего не заменено.'],
      ['ai-prop', 'Предложение', '«Отправить на проверку»: стратегия не меняется, пока владелец её не примет.'],
      ['ai-applied', 'Применено сразу', 'Активной стратегии не было, поэтому результат применён сразу, как сейчас. REQ-006.'],
      ['ai-run', 'Идёт подбор', 'Кнопки отключены на время работы ИИ.'],
      ['ai-fail', 'Ошибка', 'ИИ не ответил, всё осталось прежним.']] },
    { t: 'Ход и экономика', n: 'setup', s: [
      ['prog', 'Есть результаты', 'Этапы, сигналы, партнёры, прибыль; неизвестное время, две валюты и удалённые данные. REQ-004.'],
      ['prog-text', 'Метрика своим текстом', 'Значение не вычисляется, метрику проверяет владелец. REQ-004.'],
      ['prog-out', 'Агентство исключено', 'Запись партнёра удалена, его данные в кампании не учитываются. REQ-004, REQ-037.'],
      ['prog-owner', 'Без кампании', 'Канал не email: результаты проверяет владелец. REQ-004.'],
      ['prog-none', 'Пусто', 'Связанных кампаний ещё нет.']] },
    { t: 'Условия пересмотра', n: 'setup', s: [
      ['rev', 'Сработало', 'Видно, в какой кампании сработало условие. Остин и Денвер не складываются. REQ-005.'],
      ['rev-quiet', 'Не сработало', 'Сигналов нет.'],
      ['rev-gap', 'Недостаточно данных', 'Пробел в почте не считается неудачей. REQ-005.'],
      ['rev-out', 'Агентство исключено', 'Условия оцениваются без исключённых данных. REQ-005.'],
      ['rev-owner', 'Без кампании', 'Условие сохранено, но сигнала не подаёт. REQ-005.'],
      ['rev-none', 'Не заданы', 'У стратегии ещё нет условий.']] },
    { t: 'Работа с компаниями', n: 'outreach', s: [
      ['camps', 'Кампании', 'У каждой кампании видна её стратегия. REQ-003.'],
      ['camp', 'Кампания', 'Связь со стратегией и сработавшее условие во вкладке «Результат».'],
      ['camp-move', 'Изменить связь', 'Кампанию можно перенести на другую стратегию продукта или отвязать. REQ-003, REQ-005.'],
      ['camp-free', 'Отвязана', 'Данные остались, условия стратегии больше не применяются. REQ-003.'],
      ['companies', 'Карточки компаний', 'Сюда ведёт этап «Изучение клиентов и проектов». REQ-004.'],
      ['companies-out', 'Компания исключена', 'Отметка после удаления записи партнёра. REQ-037.'],
      ['close', 'Закрытие', 'До закрытия видно, что удалится, а что останется в записи партнёра. REQ-037.'],
      ['cleaned', 'После очистки', 'Остались итоги и запись партнёра. REQ-004, REQ-037.'],
      ['study', 'Исследование', 'Связь со стратегией видна и со стороны исследования. REQ-003.', 'research']] },
    { t: 'Партнёры', n: 'outreach', s: [
      ['partners', 'Список', 'Активный и постоянный — независимые признаки. REQ-004, REQ-037.'],
      ['partner', 'Запись после очистки', 'Запись пережила очистку кампании; запрет на письма действует. REQ-037.'],
      ['partner-add', 'Поздний заказ', 'Заказ добавляется после очистки и не меняет итоги кампании. REQ-037.'],
      ['partner-live', 'Кампания идёт', 'Время не записано, поэтому прибыль не известна. REQ-004.'],
      ['partner-del', 'Удаление', 'До подтверждения видно, что пропадёт из результатов. REQ-037.'],
      ['partner-gone', 'Удалена', 'Запись удалена и из облачной копии. REQ-037.'],
      ['partners-empty', 'Пусто', 'Подтверждённых оплат ещё нет.']] },
    { t: 'Еженедельный обзор', n: 'review', s: [
      ['week', 'Есть результаты', 'Стратегия оценивается по партнёрам, посты — вспомогательный сигнал. REQ-004.'],
      ['week-none', 'Нет кампаний', 'Без кампании посты не выдаются за результат стратегии.'],
      ['week-owner', 'Проверяет владелец', 'Канал не email: приложение результат не считает.']] }
  ];

  var FAMILIES = [
    ['partner', 'Партнёрства', 'Партнёрства с агентствами', 'Находите партнёров и ведите их от первого письма до постоянной работы в «Работе с компаниями».'],
    ['own', 'Мои', 'Мои стратегии', 'Описаны бизнес-параметрами и принадлежат только FairBuild.'],
    ['trust', 'Доверие', 'Человеческое доверие и диалог', 'Завоёвывайте доверие полезными ответами в сообществах и открытым голосом основателя.'],
    ['pull', 'Поиск и визуал', 'Накопительный поиск и охват', 'Привлекайте постоянный спрос через поиск, ответы ИИ (GEO), визуальный поиск и сезонные пики.'],
    ['loops', 'Циклы и видео', 'Всплески, видео и продуктовые циклы', 'Создавайте волны внимания через запуски, вирусные результаты продукта, короткие видео или собственный канал.'],
    ['external', 'Внешние', 'Внешние рекомендации (вне приложения)', 'Основная работа идёт в рекламных кабинетах или прямом общении; приложение помогает с формулировками и контактами.']
  ];
  var AGENCY = 'Agency Partnerships', OWN = 'FairBuild: агентства США', OTHER = 'FairBuild: конференции';
  var FOUNDER = 'Личный бренд основателя и Build in Public', COMMUNITY = 'Доверие через сообщества';
  var DIRECT = 'Прямые продажи, партнёрства и офлайн (рекомендации)';
  var PULL = '<span class="badge badge-good">Спрос (Pull)</span>', PUSH = '<span class="badge badge-info">Охват (Push)</span>', HYBRID = '<span class="badge">Гибрид</span>';
  // family, name, traits, tagline, growth loop
  var STRATEGIES = [
    ['partner', AGENCY, PUSH + ' <span class="badge badge-info">В приложении</span>', 'Партнёрский канал: одно агентство открывает доступ к задачам многих его клиентов.', ''],
    ['own', OWN, '<span class="badge">Моя стратегия</span>', 'Маркетинговые агентства США · бесплатный прототип одной функции · email', 'Все параметры видны в форме стратегии.'],
    ['trust', COMMUNITY, PULL, 'Отвечайте на реальные вопросы там, где уже собирается ваша аудитория, и вызывайте естественный интерес.', 'Полезный ответ в ветке → апвоуты и уточняющие вопросы → переходы в профиль и на сайт.'],
    ['trust', FOUNDER, PUSH, 'Делитесь реальным путём, компромиссами и уроками от лица живого создателя.', 'Регулярные заметки и демо от первого лица → диалоги → лояльная личная аудитория.'],
    ['pull', 'Видимость в поиске и ответах ИИ (SEO + GEO)', PULL, 'Станьте понятным первоисточником, который цитируют поисковики и ИИ-ассистенты.', 'Вопрос покупателя → разбор из первых рук → цитирование в поиске и LLM → целевой трафик.'],
    ['pull', 'Визуальный поиск и сезонный календарь', PULL, 'Перехватывайте небрендовый визуальный поиск и сезонный спрос за 4–6 недель до пика.', 'Визуальный пин до начала сезона → сохранения и показы → переходы на месяцы вперёд.'],
    ['loops', 'Волна запусков и каталоги', PUSH, 'Проводите сфокусированные запуски на площадках для ранних пользователей и дополняйте их историями разработки.', 'Готовая страница запуска и живое демо → приток ранних пользователей → обратная связь и отзывы.'],
    ['loops', 'Вирусные результаты и бесплатные инструменты (PLG)', HYBRID, 'Превращайте конкретные результаты, шаблоны или бесплатные мини-инструменты в естественное сарафанное радио.', 'Пост показывает результат → читатель пробует инструмент → делится своим результатом.'],
    ['loops', 'Короткие видео и микроавторы', PUSH, 'Цепляйте холодную аудиторию за 2 секунды через Reels/Shorts и сотрудничайте с нано-авторами.', 'Визуальный крючок → холодный охват и обзоры микроавторов → узнаваемость.'],
    ['loops', 'Собственный канал аудитории и редакционный ритм', HYBRID, 'Создайте собственный канал с прямым охватом, предсказуемыми рубриками и живым диалогом.', 'Полезные рубрики → лояльные подписчики → репосты и повторные запуски.'],
    ['external', 'Циклы платного привлечения (рекомендации)', HYBRID, 'Масштабируйте проверенные посылы через платную рекламу, когда сойдётся юнит-экономика.', 'Платная реклама → конверсия на лендинге → прибыльная выручка → реинвестирование.'],
    ['external', DIRECT, PUSH, 'Получайте первые сделки через тёплые знакомства, мероприятия и маркетплейсы. Для работы с агентствами выберите Agency Partnerships.', 'Тёплый контакт → проверка доверия → сделка → рекомендации и кейсы.']
  ];
  var STAGES = ['Поиск подходящих агентств', 'Изучение их клиентов и проектов', 'Персонализированное предложение', 'Бесплатный прототип', 'Демонстрация клиенту агентства', 'Первый оплаченный заказ', 'Повторные заказы', 'Постоянный партнёр'];
  var CYCLE = '<ol class="cycle">' + STAGES.map(function (x) { return '<li>' + x + '</li>'; }).join('') + '</ol>';

  var PER_CAMPAIGN = ['Ответили', 'Дали задачу', 'Дали задачу и дату встречи', 'Показали результат клиенту', 'Заплатили', 'Вернулись с новым платным заказом'];
  var WHOLE = ['Активные платящие партнёры', 'Постоянные партнёры', 'Прибыль на агентство'];

  var $ = function (id) { return document.getElementById(id); };
  var all = function (q, root) { return Array.prototype.slice.call((root || document).querySelectorAll(q)); };
  var family = 'all';
  var now = null;

  function among(id, list) { return list.indexOf(id) >= 0; }

  // Which kind of strategy is the primary one in a state
  function variant(id) {
    if (among(id, ['active', 'ai-applied', 'prog-none', 'rev-none', 'form-builtin'])) return 'agency';
    if (among(id, ['second', 'ai-second'])) return 'post';
    if (among(id, ['direct', 'direct-kept'])) return 'direct';
    if (among(id, ['other', 'prog-owner', 'rev-owner', 'form-other'])) return 'other';
    return 'own';
  }
  var NAMES = { agency: AGENCY, post: FOUNDER, direct: DIRECT, other: OTHER, own: OWN };

  function secondaryOf(id) {
    if (id === 'second') return OWN;
    if (id === 'ai-second') return COMMUNITY;
    return variant(id) === 'own' ? FOUNDER : '';
  }

  function find(id) {
    for (var i = 0; i < SCREENS.length; i++) {
      for (var j = 0; j < SCREENS[i].s.length; j++) {
        if (SCREENS[i].s[j][0] === id) return { screen: SCREENS[i], state: SCREENS[i].s[j], nav: SCREENS[i].s[j][3] || SCREENS[i].n };
      }
    }
    return null;
  }

  // Tokens: name, prefix*, @menu item, +variant, !not
  function hit(token) {
    if (token.charAt(0) === '@') return token.slice(1) === now.nav;
    if (token.charAt(0) === '+') return token.slice(1) === variant(now.state[0]);
    if (token.slice(-1) === '*') return now.state[0].indexOf(token.slice(0, -1)) === 0;
    return token === now.state[0];
  }
  function shown(tokens) {
    var list = tokens.split(/\s+/), wanted = list.filter(function (x) { return x.charAt(0) !== '!'; });
    if (list.some(function (x) { return x.charAt(0) === '!' && hit(x.slice(1)); })) return false;
    return wanted.length === 0 || wanted.some(hit);
  }

  function options(list, chosen) {
    return list.map(function (x) { return '<option' + (x === chosen ? ' selected' : '') + '>' + x + '</option>'; }).join('');
  }
  function select(chosen) {
    return '<select class="input" aria-label="Показатель"><option>Не задано</option><optgroup label="По каждой кампании">' + options(PER_CAMPAIGN, chosen) + '</optgroup><optgroup label="По всей стратегии">' + options(WHOLE, chosen) + '</optgroup></select>';
  }
  function number(label, value) {
    return '<label class="field"><span class="field-label">' + label + '</span><input class="input" value="' + value + '" placeholder="Не задано"></label>';
  }
  function modes(text) {
    return '<div class="segmented"><button type="button" class="segmented-option' + (text ? '' : ' on') + '" data-mode="count">Показатель</button><button type="button" class="segmented-option' + (text ? ' on' : '') + '" data-mode="text">Свой текст</button></div>';
  }
  function ownText(value, visible) {
    return '<div data-part="text"' + (visible ? '' : ' hidden') + '><label class="field"><textarea class="input" rows="2" aria-label="Свой текст" placeholder="Не задано">' + value + '</textarea></label><div class="row gap-top"><span class="badge">Проверяете вы</span><span class="hint">Приложение не покажет это как выполненное или невыполненное.</span></div></div>';
  }
  function measure(m) {
    var part = m.pick && (!m.n || !m.d);
    var whole = WHOLE.indexOf(m.pick) >= 0;
    return '<div class="measure"><div class="row between"><strong>' + m.label + '</strong>' + modes(m.text) + '</div>' +
      '<div data-part="count"' + (m.text ? ' hidden' : '') + '><div class="measure-row"><label class="field"><span class="field-label">Что считать</span>' + select(m.pick) + '</label>' + number('Порог', m.n) + number('Срок, дней', m.d) + '</div>' +
      (part ? '<p class="hint warn gap-top">' + (!m.n && !m.d ? 'Порог и срок не заданы' : !m.n ? 'Порог не задан' : 'Срок не задан') + ': показатель не оценивается.</p>' : '') +
      (whole ? '<p class="hint gap-top">Одно значение на всю стратегию, по кампаниям не делится.</p>' : '') + '</div>' + ownText(m.own || '', m.text) + '</div>';
  }
  function condition(c) {
    return '<div class="measure"><div class="row between"><strong>Условие ' + c.no + '</strong><div class="row">' + modes(c.text) + '<button class="btn btn-quiet" type="button">Убрать</button></div></div>' +
      '<div data-part="count"' + (c.text ? ' hidden' : '') + '><div class="measure-row four"><label class="field"><span class="field-label">Что считать</span>' + select(c.pick) + '</label><label class="field"><span class="field-label">Звать на пересмотр</span><select class="input"><option' + (c.miss ? ' selected' : '') + '>Если порог не достигнут к концу срока</option><option' + (c.miss ? '' : ' selected') + '>Когда порог достигнут</option></select></label>' + number('Порог', c.n) + number('Срок, дней', c.d) + '</div></div>' + ownText(c.own || '', c.text) + '</div>';
  }

  function setChannel(kind) {
    all('[data-ch]').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-ch') === kind); });
    $('channel-hint').textContent = kind === 'email' ? 'Для основной стратегии приложение предложит подготовить или связать кампанию.'
      : kind === 'other' ? 'Кампании не будет: «Работа с компаниями» ведёт переписку по email. Результаты проверяете вы.'
      : 'Не задано. Кампанию приложение предлагает только для email.';
  }

  function drawForm(id) {
    if (id.indexOf('form') !== 0) return;
    var blank = id === 'form-new' || id === 'form-err', builtin = id === 'form-builtin', other = id === 'form-other';
    all('[data-fill]').forEach(function (el) {
      var value = other && el.hasAttribute('data-other') ? el.getAttribute('data-other') : el.getAttribute('data-fill');
      el.value = blank || (builtin && !el.hasAttribute('data-builtin')) ? '' : value;
      el.classList.toggle('bad', id === 'form-err' && el.getAttribute('data-fill') === OWN);
    });
    setChannel(blank ? '' : other ? 'other' : 'email');
    var text = id === 'form-text', part = id === 'form-part', empty = blank || builtin;
    if (other) {
      $('measures').innerHTML = [
        { label: 'Критерий первого успеха', pick: '', n: '', d: '', text: true, own: 'Две договорённости о созвоне после конференции' },
        { label: 'Коммерческий успех', pick: '', n: '', d: '', text: true, own: 'Первый оплаченный заказ от участника' },
        { label: 'Основная метрика', pick: '', n: '', d: '', text: true, own: 'Агентства, пришедшие с конференций' }
      ].map(measure).join('');
      $('conditions').innerHTML = condition({ no: 1, text: true, pick: '', n: '', d: '', own: 'Если после двух конференций никто не согласился на созвон, сменить канал' });
      return;
    }
    $('measures').innerHTML = [
      { label: 'Критерий первого успеха', pick: blank ? '' : 'Дали задачу и дату встречи', n: empty || part ? '' : '1', d: empty || part ? '' : '14' },
      { label: 'Коммерческий успех', pick: empty ? '' : 'Заплатили', n: empty ? '' : '1', d: '' },
      { label: 'Основная метрика', pick: empty ? '' : 'Активные платящие партнёры', n: empty ? '' : '3', d: empty ? '' : '90', text: text, own: text ? 'Агентства сами приносят следующую задачу, без напоминаний' : '' }
    ].map(measure).join('') + (empty || text ? '' : '<p class="pv-ask"><b>Открытый вопрос спецификации.</b> Начало срока для показателя всей стратегии ещё не определено.</p>');
    $('conditions').innerHTML = empty ? '<p class="muted">Не задано</p>' : [
      { no: 1, pick: 'Дали задачу и дату встречи', miss: true, n: '1', d: '14' },
      { no: 2, pick: 'Заплатили', miss: false, n: '2', d: '60' },
      { no: 3, text: true, pick: '', n: '', d: '', own: 'Если агентства просят только правки сайта, сменить первое предложение' }
    ].map(condition).join('');
  }

  function strategiesOf(id) {
    if (id === 'deleted') return STRATEGIES.filter(function (s) { return s[0] !== 'own'; });
    if (variant(id) !== 'other') return STRATEGIES;
    return STRATEGIES.concat([['own', OTHER, '<span class="badge">Моя стратегия</span>', 'Агентства, которые выступают на конференциях · другой канал', 'Все параметры видны в форме стратегии.']]);
  }

  function drawCatalog(id) {
    var none = among(id, ['none', 'nopass', 'deleted']);
    var active = none ? '' : NAMES[variant(id)], second = none ? '' : secondaryOf(id);
    var list = strategiesOf(id);
    $('families').innerHTML = [['all', 'Все (' + list.length + ')']].concat(FAMILIES).map(function (f) {
      return '<button type="button" class="segmented-option' + (f[0] === family ? ' on' : '') + '" data-family="' + f[0] + '">' + f[1] + '</button>';
    }).join('');
    $('catalog').innerHTML = FAMILIES.filter(function (f) { return family === 'all' || f[0] === family; }).map(function (f) {
      var rows = list.filter(function (s) { return s[0] === f[0]; });
      return '<div class="family"><div><strong>' + f[2] + '</strong><div class="muted">' + f[3] + '</div></div>' + (rows.length ? '' : '<p class="muted">Своих стратегий пока нет.</p>') + rows.map(function (s) {
        var on = s[1] === active, side = s[1] === second, agency = s[0] === 'partner', own = s[0] === 'own', outside = s[0] === 'external';
        var kept = s[1] === OWN && !on;
        var primary = own ? '#back' : '#start';
        var choose = agency || own ? (side ? '' : '<a class="btn btn-quiet" href="#second">Сделать дополнительной</a>') + '<a class="btn btn-secondary" href="' + primary + '">Сделать основной</a>' : '<button class="btn btn-secondary" type="button">Выбрать</button>';
        return '<div class="s-card' + (on ? ' active' : '') + '"><div class="row"><div><div class="row"><strong>' + s[1] + '</strong>' + (on ? '<span class="badge badge-good">Активно</span>' : side ? '<span class="badge">Дополнительная</span>' : '') + s[2] + (outside ? '<span class="badge badge-warn">Внешняя рекомендация</span><span class="badge">ИИ не рассматривает</span>' : '') + '</div><span class="muted">' + s[3] + '</span>' + (kept ? '<div class="muted">Сохранены параметры, 3 условия, 5 кампаний и результаты.</div>' : '') + '</div>' + (own ? '<a class="btn" href="' + (s[1] === OTHER ? '#form-other' : '#form') + '">Изменить</a>' : '') + (on ? '' : choose) + '</div>' +
          '<details class="more"' + (agency && none ? ' open' : '') + '><summary>Механика, каналы и сигналы</summary>' + (agency ? '<p>Основная работа идёт в «Работе с компаниями»: исследования, письма, показы и заказы.</p>' + CYCLE + '<p class="gap-top"><strong>Поддержка доверия:</strong> <span class="muted">публикации в LinkedIn. Агентство увидит их, когда проверит вас. Это не основная работа. Лимит каналов и ритм публикаций стратегия не меняет.</span></p>' : '<p><strong>' + (own ? 'Параметры:' : 'Цикл роста:') + '</strong> <span class="muted">' + s[4] + '</span></p>') + '</details></div>';
      }).join('') + '</div>';
    }).join('');
  }

  function drawActive(id) {
    var kind = variant(id), name = NAMES[kind], second = secondaryOf(id);
    var byAi = id === 'ai-applied' || id === 'ai-second';
    $('act-name').textContent = name;
    $('act-second').textContent = 'Дополнительная: ' + second;
    $('act-second').hidden = !second;
    $('act-by').textContent = (byAi ? 'Подобрано ИИ' : 'Выбрано вами') + ' · ' + (kind === 'own' && id !== 'back' ? '20 дек. 2026 г., 11:40' : '20 мар. 2027 г., 10:15');
    $('secondary').innerHTML = '<option>Нет (фокус только на основной)</option>' + options(strategiesOf(id).map(function (s) { return s[1]; }).filter(function (x) { return x !== name; }), second);
  }

  function render() {
    var id = location.hash.slice(1);
    now = find(id) || find('custom');
    id = now.state[0];
    drawForm(id);
    drawCatalog(id);
    all('[data-prep]').forEach(function (el) {
      var blank = (id === 'prep-gaps' && !el.hasAttribute('data-keep')) || (id === 'prep-own' && el.hasAttribute('data-crit'));
      el.value = blank ? '' : el.getAttribute('data-prep');
    });
    all('[data-s]').forEach(function (el) { el.hidden = !shown(el.getAttribute('data-s')); });
    all('[data-tab]').forEach(function (el) { el.classList.toggle('active', shown(el.getAttribute('data-tab'))); });
    all('[data-n]').forEach(function (el) { el.classList.toggle('active', el.getAttribute('data-n') === now.nav); });
    drawActive(id);

    var empty = among(id, ['none', 'nopass', 'deleted', 'loading', 'error', 'form-new', 'form-err']);
    var review = among(id, ['custom', 'back', 'rev', 'rev-out', 'linked']);
    var decide = id === 'ai-compare' || id === 'ai-second';
    $('step-summary').textContent = id === 'loading' ? 'Загрузка…' : id === 'error' ? 'Не удалось прочитать' : empty ? 'Ещё не выбрана' : NAMES[variant(id)] + (id === 'ai-prop' ? ' · ждёт предложение ИИ' : decide ? ' · нужно ваше решение' : id === 'direct' ? ' · предложен переход' : review ? ' · пора пересмотреть' : '');
    $('step-summary').classList.toggle('warn', id === 'ai-prop' || decide || review);
    $('step-strategy').classList.toggle('done', !empty);

    $('pv-screens').innerHTML = SCREENS.map(function (x) { return '<a href="#' + x.s[0][0] + '"' + (x === now.screen ? ' class="on" aria-current="page"' : '') + '>' + x.t + '</a>'; }).join('');
    $('pv-states').innerHTML = now.screen.s.map(function (x) { return '<a href="#' + x[0] + '"' + (x === now.state ? ' class="on" aria-current="true"' : '') + '>' + x[1] + '</a>'; }).join('');
    $('pv-note').textContent = now.state[2] + ' Компании, даты и суммы вымышлены.';

    // The strategy is the fifth step of Setup: bring it to the top of the view.
    var content = $('content');
    content.scrollTop = 0;
    if (now.nav === 'setup') content.scrollTop = $('step-strategy').getBoundingClientRect().top - content.getBoundingClientRect().top - 48;
  }

  document.addEventListener('click', function (event) {
    var pick = event.target.closest('[data-family]');
    if (pick) {
      family = pick.getAttribute('data-family');
      drawCatalog(now.state[0]);
      return;
    }
    var channel = event.target.closest('[data-ch]');
    if (channel) {
      setChannel(channel.getAttribute('data-ch'));
      return;
    }
    var mode = event.target.closest('[data-mode]');
    if (mode) {
      var box = mode.closest('.measure'), kind = mode.getAttribute('data-mode');
      all('[data-mode]', box).forEach(function (b) { b.classList.toggle('on', b === mode); });
      all('[data-part]', box).forEach(function (p) { p.hidden = p.getAttribute('data-part') !== kind; });
    }
  });
  $('pv-theme').addEventListener('click', function () {
    var dark = document.documentElement.getAttribute('data-theme') !== 'graphite';
    document.documentElement.setAttribute('data-theme', dark ? 'graphite' : 'daylight');
    $('pv-theme').textContent = dark ? 'Светлая тема' : 'Тёмная тема';
  });

  all('[data-cycle]').forEach(function (el) { el.innerHTML = CYCLE; });
  window.addEventListener('hashchange', render);
  render();
})();
