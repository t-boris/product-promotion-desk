(function () {
  'use strict';

  // Parts of the preview; each state: [id, label, what the reviewer sees, screen, study tab]
  var GROUPS = [
    ['1. Первое слово', [
      ['open', 'Предложение', 'Новое: ассистент ещё и учитель. На начальном уровне он объясняет термин простыми словами, на примере VIVAA. Предложение и вопрос по-прежнему по одному. Все данные в превью вымышлены.', 'overview'],
      ['preparing', 'Готовит', 'Продукт изменился с прошлого раза: один запрос к ИИ без нажатия, не чаще раза в день. Иначе сразу видно сохранённое предложение.', 'overview'],
      ['early', 'Шаг преждевременный', 'Ассистент говорит, что рано, и объясняет почему. Продолжить всё равно можно.', 'overview'],
      ['closed', 'Панель закрыта', 'Точка на кнопке «Ассистент» означает новое предложение. Сама панель не открывается. Системное уведомление показано в части 3.', 'overview'],
      ['narrow', 'Узкое окно', 'В узком окне панель ложится поверх страницы и закрывается крестиком.', 'overview'],
      ['new', 'Новый продукт', 'У каждого продукта свой разговор. Здесь ассистент ничего не знает и начинает с описания продукта.', 'overview']
    ]],
    ['2. Учитель', [
      ['check', 'Проверка знаний', 'Новое: проверка стоит вместо обычного вопроса, её можно пропустить, и кнопка шага доступна сразу. Знакомое «позиционирование» объяснено коротко. Когда именно проверять, ещё не решено.', 'overview'],
      ['checkok', 'Вспомнили', 'Новое: ассистент отмечает, что вы помните понятие, и дальше говорит о нём коротко.', 'overview'],
      ['checkno', 'Не вспомнили', 'Новое: ассистент объясняет снова, подробно и на другом примере, и отмечает, что понятие стоит повторить.', 'overview'],
      ['checkskip', 'Пропустили', 'Новое: пропуск ничего не блокирует и не меняет.', 'overview'],
      ['know', 'Ваши знания', 'Новое: что объяснено, что вы помните и что стоит повторить. Список один на все продукты, его можно исправить. Место рядом с памятью предложено в превью.', 'overview'],
      ['knowempty', 'Знаний пока нет', 'Новое: так список выглядит в самом начале. Ассистент начинает с начального уровня.', 'overview']
    ]],
    ['3. Уведомления', [
      ['nprop', 'Новое предложение', 'Новое: уведомление macOS называет продукт и что появилось. Нажмите на него, и откроется предложение. Панель сама не открылась, на кнопке точка.', 'posts'],
      ['nsearch', 'Поиск закончен', 'Новое: одно уведомление на один результат. Нажатие открывает итог в исследовании и сам продукт, если открыт другой.', 'posts'],
      ['nstop', 'Поиск ждёт вас', 'Новое: поиск остановился из-за сбоя. Уведомление называет причину, нажатие открывает это исследование.', 'posts'],
      ['nbg', 'Предложение не готово', 'Новое: фоновая работа остановилась, и нужны вы. Нажатие открывает причину и кнопку «Повторить».', 'posts'],
      ['noff', 'Уведомления выключены', 'Новое: ассистент соблюдает существующую настройку. Поиск закончился, но уведомления нет, осталась только точка на кнопке.', 'settings']
    ]],
    ['4. Не сейчас', [
      ['later', 'Готовит следующее', '«Не сейчас» откладывает предложение и сразу запускает один запрос к ИИ. Он не входит в дневной лимит. Ожидание видно и в панели, и на «Обзоре».', 'overview'],
      ['next', 'Следующее предложение', 'Следующее по важности дело лежит вне исследований. Есть причина и кнопка на существующий экран, карточки нет. Новое: термин «позиционирование» объяснён простыми словами.', 'overview'],
      ['noscreen', 'Экрана нет', 'Отложены уже два предложения. Для третьего в приложении нет подходящего экрана, и ассистент говорит об этом прямо.', 'overview'],
      ['laterfail', 'Сбой', 'Следующее предложение подготовить не удалось. Сбой виден и в панели, и на «Обзоре», повтор только по кнопке.', 'overview']
    ]],
    ['5. Карточка', [
      ['thinking', 'Готовит карточку', 'Вы ответили, ассистент готовит исследование.', 'overview'],
      ['card', 'Карточка', 'До нажатия ничего не создано. На карточке видно, где искать, где не искать и что заставит передумать. Новое: перед карточкой объяснено, что такое предположение.', 'overview'],
      ['changed', 'После правки', '«Только не Reddit» стало запретом reddit.com, который соблюдает сама программа. Старый вариант свёрнут. Дальше превью идёт по этому варианту.', 'overview']
    ]],
    ['6. Исследование', [
      ['created', 'Создано, план поиска', 'Места с карточки лежат в плане поиска, условие видно в шапке. Вкладки «Предположения» и «Ответы» переключаются.', 'research', 'answers'],
      ['plan', 'Правка мест', 'Исключение должно быть адресом сайта, иначе программа не сможет его соблюсти.', 'research', 'answers'],
      ['studyedit', 'Правка условия', 'Условие, которое заставит передумать, хранится отдельным необязательным полем исследования.', 'research', 'answers'],
      ['search', 'Поиск идёт', 'Пока поиск идёт, план изменить нельзя. Новое: ассистент предупреждает, что пришлёт уведомление. Поиск работает на модели для фона.', 'research', 'answers'],
      ['stopped', 'Поиск остановлен', 'Вы остановили поиск. Найденное сохранено, об условии судить рано.', 'research', 'answers'],
      ['failed', 'Сбой поиска', 'Поиск прервался. Причина названа, сам он не повторяется.', 'research', 'answers']
    ]],
    ['7. Итог', [
      ['result', 'Условие не выполнено', 'В том же сообщении ассистент судит об условии и показывает основание. Ссылка на историю открывает её. Числа те же, что на экране.', 'research', 'assumptions'],
      ['met', 'Условие выполнено', 'Исследование меняет решение. Основание видно, чтобы вы могли проверить.', 'research', 'assumptions'],
      ['tooearly', 'Судить рано', 'По каждому предположению историй меньше минимума, поэтому вывода нет, а об условии судить рано.', 'research', 'assumptions'],
      ['nocond', 'Условие не указано', 'Исследование создано вручную, условие пустое. Сообщение полное, но без суждения об условии.', 'research', 'assumptions'],
      ['none', 'Ничего не нашёл', 'Поиск закончился без историй. Нового нет, поэтому уведомление не приходило: сообщение просто ждёт в панели.', 'research', 'answers']
    ]],
    ['8. Ответы клиентов', [
      ['ask', 'После нажатия', '«Спросить клиентов» ведёт к ответам клиентов в том же исследовании. Само нажатие ничего не записывает.', 'research', 'answers'],
      ['askform', 'Запись ответа', 'Кто ответил (без личных данных), когда, что сказал и к какому предположению это относится.', 'research', 'answers'],
      ['asked', 'Два ответа', 'Ответы клиентов считаются отдельно. Публичных историй по-прежнему 8.', 'research', 'answers'],
      ['again', 'Итог нового поиска', 'Ассистент называет ответы клиентов отдельным числом и напоминает, что их внесли вы.', 'research', 'assumptions']
    ]],
    ['9. Шаг вне исследований', [
      ['resoutside', 'После поиска', 'Самый важный шаг после поиска лежит вне исследований. Причина и кнопка на экран есть, карточки нет.', 'research', 'assumptions'],
      ['outside', 'Открытый экран', 'Кнопка открывает существующий экран, здесь «Настройка». Сама она ничего не создаёт и не меняет, шаг делаете вы.', 'setup'],
      ['resnoscreen', 'После поиска, экрана нет', 'Подходящего экрана нет. Ассистент говорит об этом прямо и не показывает кнопку на экран.', 'research', 'assumptions']
    ]],
    ['10. Память', [
      ['memory', 'Что помнит', 'Записи о продукте VIVAA, у каждой ссылка на исходное сообщение. Новое: рядом отдельная вкладка «Ваши знания», общая для всех продуктов.', 'overview'],
      ['source', 'Откуда запись', 'Ссылка из памяти открывает разговор и выделяет исходное сообщение.', 'overview'],
      ['memedit', 'Правка записи', 'Запись памяти открыта для изменения.', 'overview'],
      ['forgotten', 'После «Забыть»', 'Запись о Reddit удалена. Ассистент объясняет, что стало с сообщениями.', 'overview'],
      ['forgottenchat', 'Забытое в разговоре', 'Ваше сообщение и ответ ассистента с тем же фактом остались с прежним текстом и помечены. ИИ не получает их целиком.', 'overview']
    ]],
    ['11. Настройки и сбои', [
      ['settings', 'Модели', 'Новое: второе поле действует на всю фоновую работу ИИ, включая поиск и исследования. У Codex оба поля пустые, значит берётся общая модель.', 'settings'],
      ['setgone', 'Модель пропала', 'Движок больше не предлагает выбранную модель для фоновой работы. Она отмечена и не подменяется молча.', 'settings'],
      ['bgerror', 'Сбой в фоне', 'Не удался запрос без нажатия: модель для фоновой работы недоступна. Повтор только по кнопке.', 'overview'],
      ['error', 'Сбой ответа', 'ИИ не ответил. Причина названа, сообщение не потеряно.', 'overview']
    ]],
    ['Следующая версия', [
      ['argue', 'Спорит о посте', 'Не первая версия: на «Постах» ассистент возражает и объясняет почему. Решение за вами.', 'posts']
    ]]
  ];
  // Where Send leads in the walk-through.
  var NEXT = { open: 'thinking', narrow: 'thinking', thinking: 'card', card: 'changed', early: 'card', error: 'thinking', check: 'checkok' };
  // States with the panel closed, and what the Assistant button opens there.
  var CLOSED = { closed: 'open', nprop: 'open', nsearch: 'result', nstop: 'failed', nbg: 'bgerror', noff: 'result' };
  // States whose new part is at the end of the conversation.
  var AT_BOTTOM = ['card', 'changed', 'ask', 'askform', 'asked', 'resoutside', 'resnoscreen', 'checkok', 'checkno', 'checkskip'];

  var ASSUMPTIONS = ['Больше всего родителей утомляет день праздника и уборка', 'За помощь на месте готовы платить отдельно', 'Декор выбирают первым и по фотографиям'];
  var STORIES = {
    f1: ['Убирала до ночи после праздника и почти не помнит сам праздник.', 'Отзыв о площадке · venues.example', 'за'],
    f2: ['Двое взрослых весь день следили за столами, на ребёнка сил не осталось.', 'Блог родителей · blog.example', 'за'],
    a1: ['Убрали всей семьёй за полчаса, это не было трудностью.', 'Местный форум · forum.example', 'против'],
    a2: ['Гости помогли убрать, переживали только за торт.', 'Местный форум · forum.example', 'против'],
    a3: ['Праздник был в парке, убирать почти не пришлось.', 'Блог родителей · blog.example', 'против'],
    a4: ['Уборка входила в аренду зала, о ней не думали.', 'Отзыв о площадке · venues.example', 'против'],
    p1: ['Наняла помощницу на четыре часа и заплатила ей отдельно.', 'Отзыв об организаторе · reviews.example', '']
  };
  // stories = public stories; rows = [for, against] per assumption; list = the stories shown in the mock-up.
  var EMPTY = { stories: 0, rows: [[0, 0], [0, 0], [0, 0]], list: [] };
  var PARTIAL = { stories: 2, rows: [[2, 0], [0, 0], [0, 0]], list: ['f1', 'f2'] };
  var FULL = { stories: 8, rows: [[5, 1], [2, 0], [1, 1]], list: ['f1', 'f2', 'a1'] };
  var SECOND = { stories: 9, rows: [[5, 1], [3, 0], [1, 1]], list: ['f1', 'f2', 'a1', 'p1'] };
  var DATA = {
    search: PARTIAL, stopped: PARTIAL,
    failed: { stories: 3, rows: [[2, 0], [1, 0], [0, 0]], list: ['f1', 'f2', 'p1'] },
    result: FULL, nocond: FULL, ask: FULL, askform: FULL, asked: FULL,
    met: { stories: 7, rows: [[1, 4], [2, 0], [1, 1]], list: ['a1', 'a2', 'a3', 'a4'] },
    tooearly: { stories: 4, rows: [[2, 0], [1, 0], [0, 1]], list: ['f1', 'f2'] },
    again: SECOND, resoutside: SECOND, resnoscreen: SECOND
  };
  var TWO = [1, 1, 0];
  var CUSTOMERS = { asked: TWO, again: TWO, resoutside: TWO, resnoscreen: TWO };

  var current = 'open';
  var tab = '';
  var panelOff = false;
  var marked = 'm2';

  function el(id) { return document.getElementById(id); }
  function all(selector) { return Array.prototype.slice.call(document.querySelectorAll(selector)); }
  function make(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }
  function inStates(rule) {
    if (!rule) return true;
    return rule.charAt(0) === '!' ? rule.slice(1).split(' ').indexOf(current) < 0 : rule.split(' ').indexOf(current) >= 0;
  }
  function find(id) {
    var hit = null;
    GROUPS.forEach(function (group) {
      group[1].forEach(function (state) { if (state[0] === id) hit = { group: group, state: state }; });
    });
    return hit;
  }

  // What the stories for and against say about an assumption; fewer than three say nothing yet.
  function verdict(pro, con) {
    if (pro + con === 0) return { label: 'Нет данных', tone: '' };
    if (pro + con < 3) return { label: 'Недостаточно данных', tone: '' };
    return con > pro ? { label: 'Оспорено', tone: ' badge-warn' } : { label: 'Подтверждено', tone: ' badge-good' };
  }
  function assumptionRow(text, sides, customers) {
    var says = verdict(sides[0], sides[1]);
    var tr = make('tr');
    tr.appendChild(make('td', '', text));
    tr.appendChild(make('td', '', String(sides[0])));
    tr.appendChild(make('td', '', String(sides[1])));
    var state = make('td');
    state.appendChild(make('span', 'badge' + says.tone, says.label));
    tr.appendChild(state);
    tr.appendChild(make('td', '', String(customers)));
    return tr;
  }
  function storyRow(story, number) {
    var row = make('div', 'record');
    row.id = 'story-' + number;
    var title = make('p');
    title.appendChild(make('b', '', 'История ' + number + '. '));
    title.appendChild(document.createTextNode(story[0]));
    row.appendChild(title);
    row.appendChild(make('p', 'muted', story[1] + (story[2] ? ' · ' + story[2] + ' предположение об уборке' : ' · о помощи на месте')));
    return row;
  }
  function shownNote(data) {
    if (data.stories === 0) return 'Истории пока не собраны.';
    return data.list.length < data.stories ? 'В превью показано ' + data.list.length + ' из ' + data.stories + '.' : '';
  }

  function drawStudy() {
    var data = DATA[current] || EMPTY;
    var customers = CUSTOMERS[current] || [0, 0, 0];
    all('[data-num]').forEach(function (node) {
      node.textContent = String(node.getAttribute('data-num') === 'stories' ? data.stories : customers[0] + customers[1] + customers[2]);
    });
    var body = el('assume-rows');
    body.textContent = '';
    ASSUMPTIONS.forEach(function (text, i) { body.appendChild(assumptionRow(text, data.rows[i], customers[i])); });
    var list = el('story-rows');
    list.textContent = '';
    data.list.forEach(function (key, i) { list.appendChild(storyRow(STORIES[key], i + 1)); });
    el('story-more').textContent = shownNote(data);
    el('plan').open = current === 'created' || current === 'plan';
    el('plan-fields').disabled = current === 'search';
  }

  function link(state, label, on) {
    var a = make('a', on ? 'on' : '', label);
    a.href = '#' + state;
    if (on) a.setAttribute('aria-current', 'true');
    return a;
  }

  function paint(screen) {
    all('[data-s], [data-p], [data-tab], [data-entry]').forEach(function (node) {
      var page = node.getAttribute('data-p');
      var part = node.getAttribute('data-tab');
      node.hidden = Boolean(page && page !== screen) || Boolean(part && part !== tab) || !inStates(node.getAttribute('data-s'));
    });
    all('.tab[data-go]').forEach(function (node) {
      var on = node.getAttribute('data-go') === tab;
      node.classList.toggle('active', on);
      node.setAttribute('aria-selected', String(on));
    });
    all('[data-msg]').forEach(function (node) {
      node.classList.toggle('sel', current === 'source' && node.getAttribute('data-msg') === marked);
    });
    var open = !CLOSED[current] && !panelOff;
    document.querySelector('.assist').hidden = !open;
    var shell = document.querySelector('.shell');
    shell.classList.toggle('with-panel', open);
    shell.classList.toggle('is-narrow', current === 'narrow');
    el('toggle').classList.toggle('on', open);
    el('toggle').setAttribute('aria-expanded', String(open));
  }

  function show() {
    var hit = find(window.location.hash.slice(1)) || find('open');
    var state = hit.state;
    current = state[0];
    tab = state[4] || '';
    panelOff = false;
    drawStudy();
    paint(state[3]);
    all('[data-n]').forEach(function (node) { node.classList.toggle('active', node.getAttribute('data-n') === state[3]); });
    var groups = el('pv-groups');
    var states = el('pv-states');
    groups.textContent = '';
    states.textContent = '';
    GROUPS.forEach(function (group) { groups.appendChild(link(group[1][0][0], group[0], group === hit.group)); });
    hit.group[1].forEach(function (item) { states.appendChild(link(item[0], item[1], item === state)); });
    el('pv-note').textContent = state[2];
    document.querySelector('.content').scrollTop = 0;
    var log = document.querySelector('.assist-log');
    log.scrollTop = AT_BOTTOM.indexOf(current) >= 0 ? log.scrollHeight : 0;
    if (current === 'ask' || current === 'askform' || current === 'asked') el('customers').scrollIntoView({ block: 'center' });
  }

  function openTab(name) {
    tab = name;
    paint(find(current).state[3]);
  }

  all('[data-go]').forEach(function (button) {
    button.addEventListener('click', function () {
      openTab(button.getAttribute('data-go'));
      if (!button.classList.contains('tab')) el('plan').open = true;
    });
  });
  all('[data-story]').forEach(function (button) {
    button.addEventListener('click', function () {
      openTab('answers');
      all('.record.sel').forEach(function (node) { node.classList.remove('sel'); });
      var row = el('story-' + button.getAttribute('data-story'));
      if (row) {
        row.classList.add('sel');
        row.scrollIntoView({ block: 'center' });
      }
    });
  });
  el('toggle').addEventListener('click', function () {
    if (CLOSED[current]) { window.location.hash = CLOSED[current]; return; }
    panelOff = !panelOff;
    paint(find(current).state[3]);
  });
  el('close').addEventListener('click', function () {
    panelOff = true;
    paint(find(current).state[3]);
    el('toggle').focus();
  });
  document.querySelector('[data-send]').addEventListener('click', function () { if (NEXT[current]) window.location.hash = NEXT[current]; });
  // The link of a memory entry chooses which message the conversation marks.
  all('[data-mark]').forEach(function (node) {
    node.addEventListener('click', function () { marked = node.getAttribute('data-mark'); });
  });
  all('[data-forget]').forEach(function (button) {
    button.addEventListener('click', function () {
      button.closest('[data-entry]').hidden = true;
      el('forget-note').hidden = false;
      document.querySelector('.assist-log').scrollTop = 0;
    });
  });

  function setTheme(dark) {
    document.documentElement.setAttribute('data-theme', dark ? 'graphite' : 'daylight');
    el('pv-theme').textContent = dark ? 'Светлая тема' : 'Тёмная тема';
  }
  el('pv-theme').addEventListener('click', function () { setTheme(document.documentElement.getAttribute('data-theme') !== 'graphite'); });
  setTheme(Boolean(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches));
  window.addEventListener('hashchange', show);
  show();
})();
