(function () {
  'use strict';

  // k: key of the screen (also of the campaign tab); s: [state id, label, what the reviewer sees]
  var SCREENS = [
    { k: 'list', t: 'Кампании', s: [
      ['list', 'Список', 'Новый раздел в меню продукта. REQ-024. Три последние кампании вымышлены для показа состояний.'],
      ['list-empty', 'Пусто', 'Новый продукт начинает с пустого списка, импорт доступен сразу. REQ-024, REQ-032.'],
      ['list-loading', 'Загрузка', 'Список загружается.'],
      ['list-foreign', 'Чужой продукт', 'Прямая ссылка не открывает кампанию другого продукта. REQ-024.'],
      ['research', 'Вход из «Исследований»', 'Кнопка на существующем экране выводов. REQ-024.']] },
    { k: 'new', t: 'Новая', s: [
      ['new', 'С нуля', 'Обязательны название, вопрос и решение. REQ-024.'],
      ['new-error', 'Ошибка', 'Вопрос не заполнен.'],
      ['new-research', 'Из вывода', 'Кампания хранит ссылку на версию исследования.']] },
    { k: 'import', t: 'Импорт', s: [
      ['import-connect', '1. Ящик', 'Рекомендованный первый путь для FairBuild. До подключения видно, что переписка попадёт в облачную копию. REQ-030, REQ-032, DEC-106.'],
      ['import-params', '2. Условия', 'Период, адресаты и признаки темы.'],
      ['import-search', 'Поиск', 'Идёт чтение «Отправленных».'],
      ['import-none', 'Не найдено', 'Полная проверка без совпадений.'],
      ['import-matches', '3. Сверка', 'Восемь писем, группы 3 + 5. Ничего не сохраняется до подтверждения. Правило DEC-107 импорт не блокирует.'],
      ['import-ambiguous', 'Неоднозначно', 'Вымышленное расхождение адресата требует решения.'],
      ['import-done', '4. Готово', 'Выбор одного действующего способа наблюдения. REQ-033.'],
      ['import-repeat', 'Повтор', 'Повторный импорт не меняет числа.']] },
    { k: 'mail', t: 'Доступ к почте', s: [
      ['mail-off', 'Не подключён', 'Чтение и черновики включаются отдельно; предупреждение об облачной копии показано до подключения. DEC-101, DEC-106, REQ-030.'],
      ['mail-wrong', 'Не тот ящик', 'Чтение и запись остановлены до начала.'],
      ['mail-read', 'Только чтение', 'Импорт и проверка ответов уже работают.'],
      ['mail-drafts', 'Согласие на черновики', 'Отдельное решение владельца.'],
      ['mail-full', 'Чтение и черновики', 'Оба разрешения включены, отправки нет.'],
      ['mail-disconnected', 'Отключён', 'Локальный доступ удалён, письма не тронуты.']] },
    { k: 'market', t: 'Рынок', s: [
      ['market', 'Готово', 'Доводы за, против и неизвестное. REQ-025, данные SRC-002.'],
      ['market-running', 'Поиск идёт', 'Видны запросы и ход поиска.'],
      ['market-partial', 'Частично', 'Недоступные страницы не превращаются в отрицательный ответ.'],
      ['market-empty', 'Пусто', 'Исследование можно пропустить.'],
      ['market-stale', 'Исследование изменилось', 'Предложено сравнить версии.']] },
    { k: 'offer', t: 'Предложение', s: [
      ['offer', 'Сравнение', 'Три предложения по одинаковым признакам. REQ-026.'],
      ['offer-version', 'Версия и критерий', 'Критерий для восьми писем отмечен как заданный после отправки. DEC-103.'],
      ['offer-site', 'Сайт и бренд', 'Почтовый адрес и текст отказа — образцы: настоящие ещё не выбраны. Ответ 200 с заглушкой не считается готовностью. REQ-028, DEC-107.'],
      ['offer-address', 'Адрес не выбран', 'Адрес выбирает владелец; до этого запись черновиков заблокирована. REQ-028, DEC-107.']] },
    { k: 'companies', t: 'Компании', s: [
      ['companies', 'Список', 'Восемь агентств; фильтр групп работает. REQ-027.'],
      ['company-card', 'Карточка EchoSurge', 'Основание слева, история в центре, действие справа.'],
      ['companies-blocked', 'Запрет, повтор, адрес', 'Причины исключения; события вымышлены. Запрет относится к адресу в пределах продукта: DEC-105.'],
      ['companies-add', 'Добавить', 'Ручное добавление компании.'],
      ['companies-empty', 'Пусто', 'Компаний ещё нет.']] },
    { k: 'letters', t: 'Письма', s: [
      ['letters', 'Подготовка', 'Проверочный сценарий до отправки. Выберите письмо слева. Внизу письма — почтовый адрес и отказ, оба текста — образцы. REQ-029, DEC-107.'],
      ['letters-tone', 'Смена тона', 'Разница видна в каждом письме, согласование нужно повторить.'],
      ['letters-blocked', 'Ошибка в тексте', 'Запись заблокирована только у одного письма.'],
      ['letters-missing', 'Нет отказа', 'Формулировка пропала после правки: письмо не записать, причина названа. DEC-107.'],
      ['letters-address', 'Нет почтового адреса', 'Заблокированы все восемь писем, локальная подготовка доступна. DEC-107.'],
      ['letters-stopped', 'Запрет контакта', 'Письмо на запрещённый адрес не составляется. Событие вымышлено. REQ-029, DEC-105.'],
      ['letters-noaccess', 'Нет права на черновики', 'Локальная подготовка доступна.'],
      ['letters-confirm', 'Подтверждение', 'Ящик, числа и адресаты до записи. REQ-031.'],
      ['letters-confirm-skip', 'Подтверждение с пропусками', 'Два письма пропущены, причина каждого видна до записи. REQ-031.'],
      ['letters-writing', 'Запись', 'Черновики сверяются после записи.'],
      ['letters-partial', 'Обрыв 6 / 1 / 1', 'Шесть подтверждены, один неизвестен, один не записан.'],
      ['letters-conflict', 'Конфликт с Gmail', 'Правка человека не перезаписывается.'],
      ['mailed', 'Отправлено', 'Фактическое состояние пилота FairBuild. Правило DEC-107 к отправленным письмам не применяется.']] },
    { k: 'replies', t: 'Ответы', s: [
      ['replies', 'Срез 11:58', 'Исторический срез: 8 отправок, 0 найденных ответов. REQ-033.'],
      ['replies-events', 'Есть события', 'Вымышленный сценарий из критериев приёмки. REQ-034.'],
      ['replies-review', 'Нужна проверка', 'Неоднозначный ответ не увеличивает счётчик.'],
      ['replies-stop', 'Просьба не писать', 'Без уточнения запрет действует на адрес во всех кампаниях продукта: DEC-105. Событие вымышлено.'],
      ['replies-checking', 'Проверка идёт', 'Показан пройденный охват.'],
      ['replies-offline', 'Нет сети', 'Ошибка не выдаётся за ноль ответов.'],
      ['replies-access', 'Доступ истёк', 'Нужно действие владельца.'],
      ['replies-paused', 'Пауза', 'Все работы кампании остановлены.'],
      ['replies-off', 'Выключено', 'Проверка ещё не включена.']] },
    { k: 'result', t: 'Результат', s: [
      ['result', 'Первый срез', 'Вывод пока невозможен. REQ-037.'],
      ['result-interest', 'Интерес без задачи', 'Просьба о примере не выполняет критерий.'],
      ['result-met', 'Задача и дата есть', 'Критерий выполнен, показ не подтверждён. DEC-103.'],
      ['result-gap', 'Недостаточно данных', 'В наблюдении есть пропуск.'],
      ['result-stale', 'Вывод устарел', 'Поздний ответ сохраняет прежнее решение.'],
      ['result-decision', 'Запись решения', 'Нужны основание и следующий шаг.'],
      ['result-trial', 'Проба', 'Передача и показ — разные события. REQ-036.'],
      ['result-moved', 'Встреча перенесена', 'Записаны причина и новая дата, показ не подтверждён. REQ-037.'],
      ['result-money', 'Заказы и затраты', 'Один повтор одной компании, расчёт из SRC-001.'],
      ['result-export', 'Экспорт', 'Обезличенный Markdown и проверка содержимого.']] },
    { k: 'inbox', t: 'Входящие', s: [
      ['inbox', 'Новый ответ', 'События кампании в существующих «Входящих». REQ-035.'],
      ['inbox-fix', 'Ошибка доступа', 'Одно предупреждение до смены состояния.'],
      ['inbox-notice', 'Уведомление macOS', 'Адрес, тема и текст скрыты.']] },
    { k: 'close', t: 'Закрытие и очистка', s: [
      ['close', 'Подтверждение', 'До закрытия видны дата, состав, копии и последствия очистки. DEC-102, DEC-104, DEC-106, REQ-030.'],
      ['closed', 'Закрыта', 'До очистки все данные доступны и кампанию можно открыть снова.'],
      ['close-early', 'Очистить раньше', 'Ручная очистка: тот же состав, те же копии и порядок.'],
      ['cleanup', 'Очистка идёт', 'Старые облачные копии удаляются только после сохранения новой. DEC-106. Числа и имена компьютеров вымышлены.'],
      ['cleanup-cloud', 'Облако недоступно', 'Очистка не считается завершённой, пока облако не ответит.'],
      ['cleanup-failed', 'Сбой шага', 'Повторяются только незавершённые шаги.'],
      ['cleanup-mac', 'Другой Mac выключен', 'Удаление может завершиться позже 90-го дня. Открытый вопрос: очищать отложенные копии или удалять целиком.'],
      ['cleanup-restore', 'После восстановления', 'Просроченная очистка идёт до показа данных и проверки почты. Открытый вопрос: как вернуть запрет контакта, созданный после старой копии.'],
      ['cleaned', 'Данные удалены', 'Остались сводные показатели и запрет контакта. DEC-104, DEC-106. Открытый вопрос: сохранять ли обезличенный текст решения владельца; здесь он не показан.'],
      ['cleaned-export', 'Экспорт после очистки', 'В файл попадает только то, что осталось. REQ-037.']] }
  ];

  // Only EchoSurge repeats the source; the other texts are samples written for this preview.
  var LETTERS = [
    ['EchoSurge', 'Jay Weeks', 'Dear Mr. Weeks,', 'I was particularly interested in how the MILLHOG selector your team developed for Esco presents both a recommended tool and an alternative. That choice is an excellent example of a feature a prospective client could evaluate during a presentation.', 'For example, a prospect could adjust two specifications and compare matching products from a sample catalog.', 'Повод: публичный кейс MILLHOG для Esco.'],
    ['Stifel Marcin', 'Andrew Stifel', 'Dear Andrew Stifel,', 'Your mobile application for a wire manufacturer shows how product selection can work on a phone.', 'For example, a prospect could choose two parameters and see matching sample products.', 'Повод: кейс мобильного приложения. Текст письма — образец.'],
    ['Revel', 'Andy Maciejewski', 'Dear Andy Maciejewski,', 'I read your eDiscover case and your published AI policy with interest.', 'For example, a client could test one rule before development is estimated. We would agree on any use of AI with you first.', 'Повод: eDiscover и политика ИИ. Нужно согласие. Текст письма — образец.'],
    ['Sun City Marketing', 'Dan, через команду', 'Dear Dan,', 'Your article about showing a contractor a website early in the process caught my attention.', 'For example, a visitor could enter a ZIP code and see the available services.', 'Повод: статья о быстром показе сайта. Текст письма — образец.'],
    ['Creoa', 'Logan Bilodeau', 'Dear Logan Bilodeau,', 'Your Home Value Tool shows how a visitor request can begin with one useful action.', 'For example, a client could submit a sample request and switch to the agent’s view.', 'Повод: Home Value Tool. Текст письма — образец.'],
    ['WebologyWORX', 'Karl Mueller', 'Dear Karl Mueller,', 'I was interested in MenuWORX and your approach to industry-specific solutions.', 'For example, a restaurant could enter a guest count and see a sample catering estimate.', 'Повод: MenuWORX. Текст письма — образец.'],
    ['FUZE', 'Цифровая команда', 'Dear FUZE digital team,', 'I read your position on competitive pitches and would respect the stage at which you prefer to begin.', 'For example, once a need is clear, a client could compare sample equipment before the work is estimated.', 'Имя неизвестно, поэтому письмо обращено к команде. Текст — образец.'],
    ['Matt Deo Creative', 'Matt', 'Dear Matt,', 'Your work for Walnut Ridge Venue suggests a useful way to discuss a space with a client.', 'For example, a guest count could determine which sample seating layouts are available.', 'Повод: Walnut Ridge Venue. Текст письма — образец.']
  ];

  // States where the problem belongs to one letter: state -> index of that letter.
  var ONE_LETTER = { 'letters-blocked': 2, 'letters-conflict': 0, 'letters-missing': 0, 'letters-stopped': 4 };

  function el(id) { return document.getElementById(id); }
  function all(sel) { return Array.prototype.slice.call(document.querySelectorAll(sel)); }
  function matches(token, state) {
    return token.slice(-1) === '*' ? state.indexOf(token.slice(0, -1)) === 0 : token === state;
  }
  function visible(spec, state) {
    var positive = false, hit = false, tokens = spec.split(/\s+/);
    for (var i = 0; i < tokens.length; i++) {
      if (tokens[i].charAt(0) === '!') {
        if (matches(tokens[i].slice(1), state)) return false;
      } else {
        positive = true;
        if (matches(tokens[i], state)) hit = true;
      }
    }
    return hit || !positive;
  }
  function find(state) {
    for (var i = 0; i < SCREENS.length; i++) {
      for (var j = 0; j < SCREENS[i].s.length; j++) {
        if (SCREENS[i].s[j][0] === state) return { screen: SCREENS[i], state: SCREENS[i].s[j] };
      }
    }
    return null;
  }
  function link(href, text, on) {
    var a = document.createElement('a');
    a.href = '#' + href;
    a.textContent = text;
    if (on) { a.className = 'on'; a.setAttribute('aria-current', 'page'); }
    return a;
  }

  var picked = 0;
  // [state, index of the letter or null for every letter, words, tone]; the first line that fits is used.
  var LETTER_STATUS = [
    ['mailed', null, 'Отправлено', ''],
    ['letters-tone', null, 'Проверить снова', 'warn'],
    ['letters-address', null, 'Нет почтового адреса', 'bad'],
    ['letters-blocked', 2, 'Есть ошибки', 'bad'],
    ['letters-missing', 0, 'Нет отказа', 'bad'],
    ['letters-stopped', 4, 'Не писать', 'bad'],
    ['letters-confirm-skip', 0, 'Нет отказа', 'bad'],
    ['letters-confirm-skip', 4, 'Не писать', 'bad'],
    ['letters-conflict', 0, 'Изменено в Gmail', 'warn'],
    ['letters-conflict', null, 'Черновик совпадает', '']
  ];
  function letterStatus(index, state) {
    for (var i = 0; i < LETTER_STATUS.length; i++) {
      var line = LETTER_STATUS[i];
      if (line[0] === state && (line[1] === null || line[1] === index)) return [line[2], line[3]];
    }
    return ['Согласовано', ''];
  }
  function showLetters(state) {
    var box = el('letter-list');
    box.textContent = '';
    LETTERS.forEach(function (letter, index) {
      var button = document.createElement('button');
      var small = document.createElement('small');
      var status = letterStatus(index, state);
      button.type = 'button';
      button.className = 'letter-pick' + (index === picked ? ' on' : '');
      button.textContent = letter[0];
      small.textContent = status[0];
      small.className = status[1];
      button.appendChild(small);
      // A problem of one letter stays with it; the others open in the ordinary view.
      button.addEventListener('click', function () {
        if (ONE_LETTER[state] === index) return;
        picked = index;
        if (ONE_LETTER[state] !== undefined) window.location.hash = 'letters';
        else showLetters(state);
      });
      box.appendChild(button);
    });
    var current = LETTERS[picked];
    el('l-to').textContent = current[1] + ', ' + current[0];
    el('l-subj').textContent = 'Complimentary prototype for ' + current[0] + '’s next client presentation';
    el('l-hi').textContent = current[2];
    el('l-hook').textContent = current[3];
    el('l-ex').textContent = current[4];
    el('l-why').textContent = current[5];
    all('.l-co').forEach(function (node) { node.textContent = current[0]; });
    all('.l-name').forEach(function (node) { node.textContent = picked === 6 ? 'FUZE team' : current[1].split(/[ ,]/)[0]; });
    document.body.classList.toggle('tone', state === 'letters-tone');
  }

  // States without a tab of their own: tab -> the state it also stands for.
  var ALSO_UNDER = { 'result-trial': 'result-moved', 'offer-site': 'offer-address', 'inbox': 'inbox-notice' };
  // States of the result that do not belong to its first tab.
  var RESULT_ASIDE = ['result-trial', 'result-moved', 'result-money'];
  function isTabOn(target, state, key) {
    if (target === 'result' && key === 'result') return RESULT_ASIDE.indexOf(state) === -1;
    return target === state || ALSO_UNDER[target] === state;
  }
  function markTabs(state, key) {
    all('[data-t]').forEach(function (node) { node.classList.toggle('active', node.getAttribute('data-t') === key); });
    all('[data-x]').forEach(function (node) {
      var on = isTabOn(node.getAttribute('data-x'), state, key);
      node.classList.toggle(node.classList.contains('segmented-option') ? 'on' : 'active', on);
    });
  }
  function markMenu(state, key) {
    var area = state === 'research' ? 'research' : key === 'inbox' ? 'inbox' : 'companies';
    all('[data-n]').forEach(function (node) { node.classList.toggle('active', node.getAttribute('data-n') === area); });
  }

  // Step of the import each of its states belongs to.
  var IMPORT_STEPS = { 'import-connect': 1, 'import-params': 2, 'import-search': 2, 'import-none': 2, 'import-matches': 3, 'import-ambiguous': 3, 'import-done': 4, 'import-repeat': 4 };
  function markImportSteps(state) {
    all('[data-step]').forEach(function (node) {
      var step = Number(node.getAttribute('data-step'));
      node.className = step === IMPORT_STEPS[state] ? 'cur' : step < IMPORT_STEPS[state] ? 'done' : '';
    });
  }

  // The reviewer's own bar: the screens, the states of the open one, and the note about the state.
  function fillSwitcher(found) {
    var screens = el('pv-screens'), states = el('pv-states');
    screens.textContent = '';
    states.textContent = '';
    SCREENS.forEach(function (screen) { screens.appendChild(link(screen.s[0][0], screen.t, screen === found.screen)); });
    found.screen.s.forEach(function (item) { states.appendChild(link(item[0], item[1], item === found.state)); });
    el('pv-note').textContent = found.state[2];
  }

  function show() {
    var state = window.location.hash.slice(1) || 'list';
    var found = find(state);
    if (!found) { state = 'list'; found = find(state); }
    var key = found.screen.k;

    all('[data-s]').forEach(function (node) { node.hidden = !visible(node.getAttribute('data-s'), state); });
    markTabs(state, key);
    markMenu(state, key);
    markImportSteps(state);

    if (ONE_LETTER[state] !== undefined) picked = ONE_LETTER[state];
    showLetters(state);

    fillSwitcher(found);
    el('switcher-pop').hidden = true;
    el('switcher').setAttribute('aria-expanded', 'false');
    document.querySelector('.content').scrollTop = 0;
  }

  all('#group-filter button').forEach(function (button) {
    button.addEventListener('click', function () {
      var group = button.getAttribute('data-f');
      all('#group-filter button').forEach(function (other) { other.classList.toggle('on', other === button); });
      all('#company-rows tr[data-g]').forEach(function (row) { row.hidden = group !== 'all' && row.getAttribute('data-g') !== group; });
    });
  });
  el('switcher').addEventListener('click', function () {
    var pop = el('switcher-pop');
    pop.hidden = !pop.hidden;
    this.setAttribute('aria-expanded', String(!pop.hidden));
  });

  function setTheme(dark) {
    document.documentElement.setAttribute('data-theme', dark ? 'graphite' : 'daylight');
    el('pv-theme').textContent = dark ? 'Светлая тема' : 'Тёмная тема';
  }
  el('pv-theme').addEventListener('click', function () {
    setTheme(document.documentElement.getAttribute('data-theme') !== 'graphite');
  });
  setTheme(Boolean(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches));

  window.addEventListener('hashchange', show);
  show();
})();
