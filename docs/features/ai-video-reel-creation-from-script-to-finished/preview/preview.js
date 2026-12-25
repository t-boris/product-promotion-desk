(function () {
  'use strict'

  // ───────── Sample material ─────────
  // `from` is the shape the scenes are generated in when the service does not make the chosen shape itself.
  // `view` is the drawing area of a website page captured in a window of that shape.
  const SHAPES = {
    '9:16': { w: 9, h: 16, name: 'Вертикальное', px: '1080 × 1920', view: [90, 160] },
    '16:9': { w: 16, h: 9, name: 'Горизонтальное', px: '1920 × 1080', view: [160, 90] },
    '1:1': { w: 1, h: 1, name: 'Квадратное', px: '1080 × 1080', from: [16, 9], view: [110, 110] },
    '4:5': { w: 4, h: 5, name: 'Портрет', px: '1080 × 1350', from: [9, 16], view: [96, 120] }
  }
  // Placeholder: the first voice service is not decided yet (DEC-110).
  const VOICE = 'Сервис озвучки А'
  // `pic`: drawing of a scene animated by the video service; `page`: website page of a screenshot or recording scene.
  const SCENES = [
    { d: 5, pic: 0, see: 'Анна в гостиной, вокруг коробки', act: 'Анна оглядывает комнату и вздыхает', say: 'Завтра у сына день рождения, а дома ещё ничего не готово?' },
    { d: 5, pic: 1, see: 'Помощница VIVAA в гостиной с шарами', act: 'Помощница входит, шары покачиваются', say: 'Команда VIVAA приедет утром и сама украсит дом и двор.' },
    { d: 5, pic: 2, see: 'Двор с аркой из шаров, двое детей', act: 'Дети прыгают и смеются под аркой', say: 'Пока дети играют, мы следим за столом и шарами.' },
    { d: 4, page: 1, shot: true, see: 'Страница «Услуги» на vivaa.party', act: 'Кадр плавно приближается к карточке услуги', say: 'Все услуги собраны на одной странице.' },
    { d: 5, page: 2, rec: true, see: 'Выбор даты на vivaa.party', act: 'Запись экрана: нажата кнопка «Выбрать дату», открылся календарь', say: 'Дату выбираете на сайте: свободные дни видны сразу.' },
    { d: 5, pic: 3, see: 'Вечерний двор, помощница', act: 'Помощница машет рукой на прощание', say: 'После праздника уберём всё сами. Напишите нам, и обсудим дату.' }
  ]
  const SHOT = 3 // index of the screenshot scene
  const REC = 4 // index of the recording scene
  // A video made only of website material (DEC-115).
  const SITE_SCENES = [
    { d: 5, page: 0, shot: true, see: 'Главная страница vivaa.party', act: 'Кадр приближается к кнопке «Выбрать дату»', say: 'Праздник дома начинается с одной страницы.' },
    { d: 5, page: 1, shot: true, see: 'Страница «Услуги»', act: 'Кадр медленно идёт по трём услугам', say: 'Украшение, помощь или уборка: выбирайте, что нужно.' },
    { d: 7, page: 2, rec: true, see: 'Выбор даты', act: 'Запись экрана: открылся календарь', say: 'Откройте календарь: свободные дни видны сразу.' },
    { d: 6, page: 3, rec: true, see: 'Заявка на сайте', act: 'Запись экрана: форма заполнена', say: 'Оставьте заявку, и мы обсудим детали.' }
  ]
  // The same video after an animated scene was added: the video service becomes required.
  const MIXED_SCENES = SITE_SCENES.concat([SCENES[5]])
  // Replaces scenes 4 and 5 when no website was visited.
  const SCENE_NO_SITE = { d: 6, see: 'Анна во дворе с гостями', act: 'Анна разговаривает и улыбается', say: 'А вы проводите этот день с гостями, а не на кухне.' }
  const VISUALS = [
    { name: 'Анна, мама', kind: 'Персонаж', scenes: 'сцена 1', alone: 'сцены 1, 4', ask: 'Перерисовать в стиле ролика, жёлтое платье', own: 'anna.jpg', person: true },
    { name: 'Помощница VIVAA', kind: 'Персонаж', scenes: 'сцены 2, 6', alone: 'сцены 2, 5', ask: 'Девушка с рыжими волосами, фиолетовая форма без надписей' },
    { name: 'Гостиная', kind: 'Фон', scenes: 'сцены 1, 2', alone: 'сцены 1, 2', ask: 'Светлая гостиная с диваном и большим окном' },
    { name: 'Двор с аркой', kind: 'Фон', scenes: 'сцены 3, 6', alone: 'сцены 3, 4, 5', ask: 'Добавить арку из шаров, остальное не менять', own: 'dvor.jpg' },
    { name: 'Связка шаров', kind: 'Предмет', scenes: 'сцена 2', alone: 'сцена 2', ask: 'Розовые, голубые и жёлтые шары' },
    { name: 'Услуги на сайте', kind: 'Скриншот', scenes: 'сцена 4', shot: 1 },
    { name: 'Выбор даты на сайте', kind: 'Запись экрана', scenes: 'сцена 5', rec: true }
  ]
  const USED = VISUALS[5].shot // the screenshot used in scene 4
  // `sec`: how long the step lasts in the screen recording.
  const VISITS = [
    { plan: 'Открыть главную страницу', saw: 'Открылась главная: двор с аркой из шаров и кнопка «Выбрать дату».', url: 'vivaa.party', sec: 8 },
    { plan: 'Открыть «Услуги»', saw: 'Показаны три услуги: украшение, помощь на празднике, уборка.', url: 'vivaa.party/uslugi', sec: 6 },
    { plan: 'Нажать «Выбрать дату»', saw: 'Открылся календарь, свободные дни выделены цветом.', url: 'vivaa.party/data', sec: 10 },
    { plan: 'Отправить пробную заявку', saw: 'Форма заполнена и отправлена с вашего разрешения. Сайт показал, что заявка принята.', url: 'vivaa.party/zayavka', sec: 14 }
  ]
  const seconds = (list) => list.reduce((n, v) => n + v.sec, 0)
  const REC_LENGTH = seconds(VISITS)
  // The fragment with personal data that is cut out of the recording.
  const CUT = [28, 33]

  let chosen = '9:16' // the shape the reviewer picked
  let shape = chosen // the shape of the state on screen; a state may replace it for itself
  let captured = '9:16' // the shape of the browser window during the website visit
  let film = SCENES
  let at = 0
  let timer = null
  let recs = [] // recording players on the screen
  let recOn = -1
  let recTimer = null
  let target = USED // the screenshot asked to be deleted
  const removed = new Set()
  const filmLength = () => film.reduce((n, s) => n + s.d, 0)
  const siteFilm = () => film !== SCENES
  const isCut = () => shape !== captured

  // ───────── Drawings ─────────
  const COLOURS = ['#ef7fa5', '#69b7e8', '#f6c955']
  const person = (x, y, hair, dress, k) => `<g transform="translate(${x} ${y}) scale(${k || 1})"><g class="mv"><path d="M-15 46Q-14 9 0 9 14 9 15 46Z" fill="${dress}"/><circle cy="-4" r="11" fill="#e9b995"/><path d="M-12-2Q-14-19 0-19 14-19 12-2 7-11-3-11-9-10-12-2Z" fill="${hair}"/><path d="M-4 1Q0 5 4 1" fill="none" stroke="#7a3b2e" stroke-width="1.4" stroke-linecap="round"/></g></g>`
  const anna = (x) => person(x, 92, '#3b2a24', '#f0b83f')
  const helper = (x) => person(x, 92, '#b9552b', '#7a68c9')
  const living = '<path fill="#f3e6d6" d="M0 0h160v160H0z"/><path fill="#cfa67d" d="M0 122h160v38H0z"/><path fill="#bfe0f2" stroke="#fff" stroke-width="4" d="M50 34h60v40H50z"/><path stroke="#fff" stroke-width="3" d="M80 34v40"/><rect x="34" y="98" width="92" height="28" rx="8" fill="#86a9a4"/>'
  const yard = (evening) => `<path fill="${evening ? '#5c5a92' : '#a9dbf5'}" d="M0 0h160v160H0z"/><circle cx="112" cy="46" r="9" fill="${evening ? '#f7e8c0' : '#ffd968'}"/><path fill="${evening ? '#8b7a77' : '#f4ede0'}" d="M0 84h160v24H0z"/><path fill="${evening ? '#3f6b4c' : '#7fc07a'}" d="M0 106h160v54H0z"/>`
  const arch = () => {
    let s = ''
    for (let i = 0; i <= 12; i++) {
      const a = Math.PI + (Math.PI * i) / 12
      s += `<circle cx="${(80 + 38 * Math.cos(a)).toFixed(1)}" cy="${(108 + 48 * Math.sin(a)).toFixed(1)}" r="6.5" fill="${COLOURS[i % 3]}"/>`
    }
    return s
  }
  const balloons = (x, y) => `<g transform="translate(${x} ${y})"><g class="mv"><path d="M-9 0 0 44 9-2M0-10v54" fill="none" stroke="#8d8d94"/><ellipse cx="-10" cy="-4" rx="9" ry="11" fill="#ef7fa5"/><ellipse cx="10" cy="-5" rx="9" ry="11" fill="#69b7e8"/><ellipse cy="-15" rx="9" ry="11" fill="#f6c955"/></g></g>`
  const svg = (body, label) => `<svg class="art" viewBox="0 0 160 160" preserveAspectRatio="xMidYMid slice" role="img" aria-label="${label}">${body}</svg>`
  const plain = '<path fill="#e8e6f5" d="M0 0h160v160H0z"/>'

  // Pages of the sample website. A wide window shows the desktop layout, the others a mobile one.
  const DARK = '#3d3a5c'
  const bar = (x, y, w, fill, h) => `<rect x="${x}" y="${y}" width="${w}" height="${h || 3}" rx="1.2" fill="${fill || '#c9c9d2'}"/>`
  const input = (x, y, w, h) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="2" fill="#fff" stroke="#b9b9c4"/>`
  const size = () => SHAPES[captured].view
  const isWide = () => size()[0] > size()[1]
  const siteHead = () => {
    const [w, h] = size()
    return bar(0, 0, w, '#fff', h) + bar(0, 0, w, '#7a68c9', 11) + '<circle cx="9" cy="5.5" r="3" fill="#f6c955"/>' + (isWide() ? '<path stroke="#fff" stroke-width="1.6" d="M104 5.5h12M122 5.5h12M140 5.5h12"/>' : `<path stroke="#fff" stroke-width="1.4" d="M${w - 14} 3h8M${w - 14} 5.5h8M${w - 14} 8h8"/>`)
  }
  const grid = () => (isWide() ? { x: 54, y: 32, dx: 7.5, dy: 8, s: 6.5 } : { x: 8, y: 32, dx: (size()[0] - 16) / 7, dy: (size()[0] - 16) / 7, s: (size()[0] - 16) / 7 - 1.4 })
  const day = (i, fill) => {
    const g = grid()
    return bar((g.x + (i % 7) * g.dx).toFixed(1), (g.y + Math.floor(i / 7) * g.dy).toFixed(1), g.s.toFixed(1), fill, g.s.toFixed(1))
  }
  const calendar = () => {
    let s = isWide() ? bar(62, 23, 36, DARK, 4) : bar(8, 20, 46, DARK, 5)
    for (let i = 0; i < 35; i++) s += day(i, [4, 5, 11, 12, 18, 25, 26, 33].includes(i) ? '#58b98a' : '#e6e6ec')
    return s
  }
  const chosenDay = () => day(18, '#7a68c9')
  const yardPicture = (x, y, w, h) => `<svg x="${x}" y="${y}" width="${w}" height="${h}" viewBox="0 0 160 160" preserveAspectRatio="xMidYMid slice">${yard(false) + arch()}</svg>`
  const cardHeight = () => (size()[1] - 29) / 3
  const widePage = [
    () => yardPicture(76, 18, 76, 68) + bar(10, 30, 54, DARK, 6) + bar(10, 40, 40, DARK, 6) + bar(10, 52, 56) + bar(10, 58, 48) + bar(10, 70, 32, '#ef7fa5', 9),
    () => COLOURS.map((c, i) => bar(11 + i * 48, 22, 42, '#f0f0f4', 60) + bar(11 + i * 48, 22, 42, c, 28) + bar(15 + i * 48, 56, 30, DARK, 4) + bar(15 + i * 48, 64, 34) + bar(15 + i * 48, 70, 26)).join(''),
    calendar,
    () => bar(56, 19, 48, DARK, 5) + [29, 43, 57].map((y) => input(48, y, 64, 10) + bar(52, y + 3.5, 26)).join('') + bar(62, 74, 36, '#ef7fa5', 10)
  ]
  const narrowPage = [
    (w, h) => bar(8, 19, w - 26, DARK, 6) + bar(8, 29, w - 44, DARK, 6) + bar(8, 40, w - 20) + bar(8, 48, 36, '#ef7fa5', 10) + yardPicture(8, 64, w - 16, h - 70),
    (w) => COLOURS.map((c, i) => {
      const y = 17 + i * (cardHeight() + 4)
      return bar(8, y, w - 16, '#f0f0f4', cardHeight()) + bar(8, y, 27, c, cardHeight()) + bar(40, y + 6, w - 58, DARK, 4) + bar(40, y + 14, w - 54) + bar(40, y + 20, w - 62)
    }).join(''),
    calendar,
    (w) => bar(8, 19, w - 40, DARK, 5) + [30, 46, 62].map((y) => input(8, y, w - 16, 12) + bar(12, y + 4.5, w - 50)).join('') + bar(8, 82, w - 16, '#ef7fa5', 12)
  ]
  const pageArt = (n) => siteHead() + (isWide() ? widePage : narrowPage)[n](size()[0], size()[1])
  const cursor = (n) => {
    const w = size()[0]
    const g = grid()
    const spot = isWide() ? [[26, 75], [82, 58], [87, 51], [80, 79]][n] : [[28, 53], [w - 26, 17 + cardHeight() * 1.6], [g.x + 4.5 * g.dx, g.y + 2.4 * g.dy], [w / 2, 88]][n]
    return `<g class="cursor" transform="translate(${spot.join(' ')})"><path d="M0 0v9.5l2.6-2.3 1.9 4 1.9-.9-1.9-3.9H8z" fill="#1d1d1f" stroke="#fff" stroke-width=".8"/></g>`
  }
  const siteSvg = (body, label) => `<svg class="art" viewBox="0 0 ${size().join(' ')}" preserveAspectRatio="xMidYMid slice" role="img" aria-label="${label}">${body}</svg>`
  /** A website page filling its frame; a frame of another shape shows the middle of it. */
  const page = (n, label, extra) => siteSvg(`<g class="zoom-host">${pageArt(n)}</g>${extra || ''}`, label)
  const loginPage = () => {
    const x = (size()[0] - 60) / 2
    return siteSvg(siteHead() + bar(x + 12, 25, 36, DARK, 5) + input(x, 36, 60, 10) + input(x, 50, 60, 10) + bar(x + 12, 67, 36, '#7a68c9', 9), 'Страница входа')
  }
  /** The same screenshot, unchanged, seen closer. */
  const closerShot = () => {
    const [w, h] = size()
    return page(1, 'Новая версия: тот же скриншот, карточка крупнее').replace('class="zoom-host"', `transform="translate(${w / 2} ${h / 2}) scale(1.6) translate(${-w / 2} ${-h * 0.56})"`)
  }

  const sceneArt = (i) => {
    const s = film[i]
    const label = 'Сцена ' + (i + 1) + ': ' + s.see
    if (s.shot) return page(s.page, label).replace('zoom-host', 'zoom')
    if (s.rec) return page(s.page, label, cursor(s.page))
    return svg([
      () => living + anna(80),
      () => living + helper(62) + balloons(102, 78),
      () => yard(false) + arch() + person(66, 104, '#6b4327', '#58a7d8', 0.66) + person(96, 104, '#d7a04b', '#e87c9c', 0.66),
      () => yard(true) + arch() + helper(80)
    ][s.pic](), label)
  }
  const visualArt = (i) => i === 5 ? page(1, VISUALS[5].name) : i === 6 ? page(2, VISUALS[6].name, cursor(2)) : svg([plain + anna(80), plain + helper(80), living, yard(false) + arch(), plain + balloons(80, 74)][i], VISUALS[i].name)
  const sourceArt = (v) => svg(v.person ? '<path fill="#cfdcd6" d="M0 0h160v160H0z"/>' + person(80, 88, '#3b2a24', '#6d8fa8', 1.3) : yard(false), 'Исходник ' + v.own)

  // ───────── Small parts ─────────
  const icon = (name) => `<svg class="icon" aria-hidden="true"><use href="#i-${name}"/></svg>`
  const go = (to, words, kind, glyph) => `<a class="btn ${kind || ''}" href="#${to}">${glyph ? icon(glyph) : ''}${words}</a>`
  const btn = (words, kind, extra) => `<button type="button" class="btn ${kind || ''}" ${extra || ''}>${words}</button>`
  const badge = (words, tone) => `<span class="badge ${tone ? 'badge-' + tone : ''}">${words}</span>`
  const ring = '<span class="ai-ring" aria-hidden="true"></span>'
  const clock = (s) => Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0')
  const boxWidth = (height, w, h) => Math.round((w > h ? height * 0.62 : height) * (w / h))
  const box = (inner, height, w, h) => `<span class="frame" style="width:${boxWidth(height, w, h)}px;aspect-ratio:${w}/${h}">${inner}</span>`
  const frame = (inner, height) => box(inner, height, SHAPES[shape].w, SHAPES[shape].h)
  /** The whole picture with the part that stays in the finished video marked. `src`: the picture's own shape, when it is not generated. */
  const cropFrame = (inner, height, src) => {
    const s = SHAPES[shape]
    const from = src || s.from
    if (!from) return frame(inner, height)
    const ratio = (s.w / s.h) / (from[0] / from[1])
    const w = Math.min(1, ratio) * 100
    const h = Math.min(1, 1 / ratio) * 100
    return box(`${inner}<span class="keep" style="left:${(100 - w) / 2}%;top:${(100 - h) / 2}%;width:${w}%;height:${h}%"></span>`, height, from[0], from[1])
  }
  /** Website material as it was captured. */
  const rawFrame = (inner, height) => box(inner, height, SHAPES[captured].w, SHAPES[captured].h)
  /** Website material with the cropping marked, when the video shape was changed after the visit. */
  const siteFrame = (inner, height) => (isCut() ? cropFrame(inner, height, [SHAPES[captured].w, SHAPES[captured].h]) : rawFrame(inner, height))
  const shot = (n, height) => rawFrame(page(n, 'Скриншот: ' + VISITS[n].plan), height)
  const select = (items) => `<select class="input">${items.map((x) => `<option>${x}</option>`).join('')}</select>`
  const field = (label, control, hint) => `<label class="field"><span class="field-label">${label}</span>${control}${hint ? `<span class="hint">${hint}</span>` : ''}</label>`
  /** mode: '' before a visit, 'visit' with the website stage on, 'none' not chosen yet, 'after' when website material exists. */
  const shapePicker = (mode) => {
    const buttons = Object.keys(SHAPES).map((k) => {
      const s = SHAPES[k]
      const m = 12 / Math.max(s.w, s.h)
      const on = mode !== 'none' && k === shape
      const acts = mode === 'after' ? (k === captured ? '' : 'data-go="shape-change"') : `data-cap="${k}" ${mode === 'none' ? 'data-go="site-ask"' : ''}`
      return `<button type="button" class="seg ${on ? 'on' : ''}" aria-pressed="${on}" data-shape="${k}" ${acts}><i style="width:${Math.round(s.w * m)}px;height:${Math.round(s.h * m)}px"></i>${s.name} ${k}</button>`
    }).join('')
    const service = SHAPES[shape].from ? `<span class="hint warn">Сервис не создаёт видео ${shape} напрямую: края оживлённых сцен будут обрезаны. Что останется в кадре, вы увидите до одобрения визуалов.</span>` : ''
    const site = mode === 'none' ? '<span class="hint bad" role="alert">Выберите форму: под неё откроется окно браузера.</span>'
      : mode === 'visit' ? `<span class="hint">Окно браузера откроется в форме ${shape}.${isWide() ? '' : ' В узком окне сайт может показать мобильную версию.'} Форму можно сменить и позже.</span>`
      : mode === 'after' ? (isCut() ? `<span class="hint warn">Материал сайта снят в форме ${captured} и будет обрезан. <a href="#shape-change">Показать, что останется</a></span>` : `<span class="hint">Сайт снят в этой форме. При смене вы увидите, что останется в кадре.</span>`)
      : '<span class="hint">Визуалы и ролик сразу готовятся в этой форме.</span>'
    return `<div class="field"><span class="field-label">Форма видео</span><div class="segmented" role="group" aria-label="Форма видео">${buttons}</div>${site}${mode === 'none' ? '' : service}</div>`
  }
  /** Voices and languages come from the voice service chosen in Settings; without one there is nothing to choose from. */
  const voiceFields = (none) => none
    ? `<div class="field"><label class="field-label" for="voice">Язык и голос озвучки</label><select class="input" id="voice" disabled><option>Сервис озвучки не выбран</option></select><span class="hint warn">Языки и голоса появятся, когда вы выберете сервис озвучки. Сценарий и визуалы можно готовить и сейчас, но видео без озвучки не создаётся.</span></div><div class="row">${go('voice-none', 'Выбрать сервис озвучки')}</div>`
    : field('Язык озвучки', select(['Русский', 'English', 'Español', 'Українська']), 'На этом языке будут написаны слова сценария и субтитры.') +
    `<div class="field"><label class="field-label" for="voice">Голос</label><div class="key-row"><select class="input" id="voice"><option>Мария · женский, спокойный</option><option>Ольга · женский, бодрый</option><option>Илья · мужской, тёплый</option></select>${btn(icon('play') + 'Образец')}</div><span class="hint">Языки и голоса: ${VOICE}. <a href="#voice-ready">Сменить сервис</a></span></div>`
  const modal = (title, body, actions, wide) => `<div class="modal-backdrop"><div class="modal ${wide ? 'wide' : ''}" role="dialog" aria-modal="true" aria-labelledby="sheet-title"><h2 id="sheet-title">${title}</h2>${body}<div class="row end">${actions}</div></div></div>`
  const kv = (rows) => `<dl class="kv">${rows.map((r) => `<dt>${r[0]}</dt><dd>${r[1]}</dd>`).join('')}</dl>`

  // ───────── Website screenshot in a scene: which one, and how the frame moves over it ─────────
  const shotPicker = () => `<div class="field"><span class="field-label">Скриншот с vivaa.party</span><div class="pick">${VISITS.map((x, n) => (removed.has(n) ? '' : `<button type="button" class="${n === USED ? 'on' : ''}" data-source aria-label="${x.plan}">${shot(n, 104)}</button>`)).join('')}</div></div>`
  const shotMove = (pan, words) => `<div class="field"><span class="field-label">Движение кадра</span><div class="segmented" role="group" aria-label="Движение кадра"><button type="button" class="seg ${pan ? '' : 'on'}" data-source>Приближение</button><button type="button" class="seg ${pan ? 'on' : ''}" data-source>Сдвиг</button></div></div>${field('На что навести кадр', `<input class="input" value="${words}">`)}`
  const deleteShot = (n, words) => btn(words || 'Удалить…', 'btn-quiet', `data-target="${n}" data-go="shot-delete"`)

  // ───────── Screen recording ─────────
  const recInner = (id) => {
    const r = recs[id]
    const on = recOn === id
    const n = r.steps[r.at]
    const art = page(n, 'Запись экрана: ' + VISITS[n].plan, (r.day && n === 2 ? chosenDay() : '') + cursor(n))
    return `<div class="screen ${on ? 'playing' : ''}">${siteFrame(art, r.height)}</div><div class="player-bar"><button type="button" class="btn btn-quiet" data-rec="${id}" aria-label="${on ? 'Остановить запись' : 'Смотреть запись'}">${icon(on ? 'pause' : 'play')}</button><div class="length" aria-hidden="true">${r.steps.map((x, i) => `<i class="${on && i <= r.at ? 'on' : ''}" style="flex:${VISITS[x].sec}"></i>`).join('')}</div><span class="muted">${clock(r.start)}–${clock(r.end)}</span></div>`
  }
  const recPlayer = (o) => {
    const id = recs.push(Object.assign({ steps: [0, 1, 2, 3], start: 0, end: REC_LENGTH, at: 0, height: 340 }, o)) - 1
    return `<div id="rec-${id}" class="player rec-player">${recInner(id)}</div>`
  }
  /** The five seconds used in scene 5. */
  const clip = (height, later) => recPlayer({ steps: later ? [2] : [1, 2], start: later ? 17 : 12, end: later ? 22 : 17, at: later ? 0 : 1, height, day: later })
  const track = (from, to, drop) => `<div class="track" aria-hidden="true">${VISITS.map((v, i) => `<i style="flex:${v.sec}">Шаг ${i + 1}</i>`).join('')}<span class="range ${drop ? 'drop' : ''}" style="left:${(from / REC_LENGTH) * 100}%;width:${((to - from) / REC_LENGTH) * 100}%"></span></div>`
  const times = (from, to) => `<div class="times">${field('Начало', `<input class="input" value="${clock(from)}">`)}${field('Конец', `<input class="input" value="${clock(to)}">`)}</div>`
  const clipEditor = (start) => `<div class="stack"><div class="field"><span class="field-label">Фрагмент для сцены 5</span>${track(start, start + 5)}</div>${times(start, start + 5)}<p class="hint">Сцена 5 длится 5 с. Запись вставляется как есть, без видеосервиса.</p></div>`
  /** The whole recording at review: play it, cut a fragment out of it or delete it (DEC-114). */
  const wholeRec = (mode) => {
    const head = (words) => `<div class="card-head"><h2>Вся запись экрана</h2><span class="muted">${words}</span></div>`
    if (mode === 'gone') return `<section class="card">${head('')}<div class="note warn"><b>Запись экрана удалена и в ролик не попадёт.</b><p>Для сцены 5 нужен другой материал: скриншот или изображение. Скриншоты с сайта остались.</p><div class="row">${go('plan', 'Выбрать другой материал', 'btn-primary')}${go('site-consent', 'Снять сайт заново…')}</div></div></section>`
    const player = recPlayer(mode === 'cut' ? { steps: [3], start: CUT[0], end: CUT[1], height: 260 } : { height: 260, end: mode === 'done' ? REC_LENGTH - 5 : REC_LENGTH })
    const side = mode === 'cut'
      ? `<div class="field"><span class="field-label">Что вырезать</span>${track(CUT[0], CUT[1], true)}</div>${times(CUT[0], CUT[1])}<p class="hint">В этом месте на экране видны имя и телефон. Остальную запись можно использовать, но на месте разреза будет заметный скачок.</p><p class="hint warn">То, что ИИ-движок уже получил во время визита, отозвать нельзя.</p><div class="row">${go('rec-cut-done', 'Удалить фрагмент 0:28–0:33', 'btn-danger')}${go('visuals', 'Отмена')}</div>`
      : mode === 'done'
        ? `<div class="note good"><b>Фрагмент 0:28–0:33 удалён.</b><p>В ролик он не попадёт. Сцена 5 использует другую часть записи и не изменилась.</p></div><div class="track" aria-hidden="true"><i style="flex:8">Шаг 1</i><i style="flex:6">Шаг 2</i><i style="flex:10">Шаг 3</i><i style="flex:4">Шаг 4</i><i class="cut"></i><i style="flex:5">Шаг 4</i></div><p class="hint">Красная черта — место разреза, там будет заметный скачок. Оставшуюся запись нужно одобрить.</p><div class="row">${go('visuals-ok', 'Одобрить запись', 'btn-primary')}${go('rec-cut', 'Вырезать ещё…')}${go('rec-delete', 'Удалить всю запись…', 'btn-danger')}</div>`
        : `<p>Посмотрите запись целиком. Личные данные приложение само не ищет: вырежьте такой фрагмент или удалите всю запись.</p><p class="hint">Ввод пароля в запись не попадает.</p><div class="row">${go('rec-cut', 'Вырезать фрагмент…')}${go('rec-delete', 'Удалить всю запись…', 'btn-danger')}</div>`
    return `<section class="card ${mode ? 'sel' : ''}">${head(clock(mode === 'done' ? REC_LENGTH - 5 : REC_LENGTH))}<div class="rec-choice">${player}<div class="stack">${side}</div></div></section>`
  }

  const STEPS = [['Сайт', 'site-done'], ['Сценарий', 'script'], ['Визуалы', 'visuals'], ['Согласование', 'approved'], ['Видео', 'done']]
  /** The Studio page with the video process open on one of its stages. `o.nosite`: the optional website stage was not used. */
  const process = (step, body, o) => {
    const opts = o || {}
    const items = STEPS.map((s, i) => {
      if (i === 0 && opts.nosite) return '<li class="skipped"><a href="#site-ask"><span class="mark">–</span>Сайт · по желанию</a></li>'
      const inner = `<span class="mark">${i < step ? '✓' : i + 1}</span>${s[0]}`
      const to = siteFilm() && (i === 1 || i === 3) ? s[1] + '-site' : s[1]
      return `<li class="${i < step ? 'done' : i === step ? 'current' : ''}" ${i === step ? 'aria-current="step"' : ''}>${i < step ? `<a href="#${to}">${inner}</a>` : `<span>${inner}</span>`}</li>`
    }).join('')
    return `<div class="page">
    <div class="page-head"><h1>Студия</h1><p class="muted">VIVAA · Создание видео</p></div>
    <div class="work-row">${opts.post ? go('post', 'Назад к посту') : go('session', 'Назад к сессии')}<div class="work-what"><span class="muted">${opts.post ? 'Видео для поста' : 'Видео из идеи'}</span><h2>${siteFilm() ? 'Как выбрать дату на сайте' : 'Праздник дома без хлопот'}</h2></div>${badge((opts.noshape ? 'Форма не выбрана' : shape) + ' · до 30 с')}<a class="btn btn-quiet" href="#board" title="Готовое на каждом этапе сохранено">Продолжить позже</a></div>
    <ol class="steps" aria-label="Этапы видео">${items}</ol>${body}</div>`
  }

  // ───────── Studio ─────────
  const ideaCard = (title, detail, starred) => `<article class="card stack"><div class="idea-head"><input type="checkbox" aria-label="Выбрать для смешивания"><h3>${title}</h3>${starred ? icon('star') : ''}</div><p>${detail}</p><p class="muted">От ИИ</p><div class="row">${badge('Instagram')}${badge('Facebook')}</div><div class="row">${go('post', 'Сделать пост')}${go('ask', 'Сделать видео', '', 'video')}${go('session', 'Развить')}${btn('Не подходит', 'btn-quiet')}</div></article>`
  const board = () => `<div class="page"><div class="page-head"><h1>Студия</h1><p class="muted">VIVAA · Идеи для постов и видео: попросить, сохранить, смешать, сделать пост или видео</p></div>
    <div class="row"><input class="input" style="flex:1 1 260px;width:auto" aria-label="О чём должны быть идеи?" placeholder="О чём должны быть идеи?">${btn(icon('sparkles') + 'Попросить идеи у ИИ', 'btn-secondary')}${btn('Добавить свою идею')}</div>
    <section class="card"><div class="card-head"><h2>Видео</h2><span class="muted">2</span></div><div class="rows">
      <div class="video-row">${frame(sceneArt(2), 64)}<div class="grow"><b>Праздник дома без хлопот</b><div class="muted">Этап «Визуалы» · одобрено 4 из 7 · по сайту vivaa.party</div></div>${badge('Не закончено', 'warn')}${go('visuals', 'Продолжить')}</div>
      <div class="video-row">${frame(sceneArt(1), 64)}<div class="grow"><b>Как проходит день с VIVAA</b><div class="muted">24 с · в библиотеке продукта</div></div>${badge('Готово', 'good')}${go('done', 'Открыть')}</div>
    </div></section>
    <div class="idea-grid">${ideaCard('Праздник дома без хлопот', 'Показать день глазами мамы: утром приезжает команда, вечером дом снова чистый.', true)}${ideaCard('Что входит в помощь на празднике', 'Коротко перечислить, что делает помощница, чтобы родители не гадали.', false)}</div></div>`
  const session = () => `<div class="page"><div class="page-head"><h1>Студия</h1><p class="muted">VIVAA · Идеи для постов и видео</p></div><div class="studio-split">
    <div class="stack ideas"><div class="compact open">Праздник дома без хлопот</div><div class="compact">Что входит в помощь на празднике</div><div class="compact">Арка из шаров за час</div></div>
    <section class="stack"><div class="work-row">${go('board', 'Назад к идеям')}<div class="work-what"><span class="muted">Развитие идеи</span><h2>Праздник дома без хлопот</h2></div><div class="row">${go('post', 'Сделать пост', 'btn-primary')}${go('ask', 'Сделать видео', '', 'video')}${btn('Запланировать серию')}</div></div>
    <p>Показать день глазами мамы: утром приезжает команда, вечером дом снова чистый.</p>
    <div class="note good">Выбрано: <b>День мамы, а не день уборки</b></div>
    <section class="card"><h2>Материал (3)</h2><div class="rows"><div>dvor.jpg <span class="muted">· изображение</span></div><div>anna.jpg <span class="muted">· изображение</span></div><div>Ваша заметка <span class="muted">· «Мама должна успеть побыть с гостями»</span></div></div></section>
    <div class="turn mine">Хочу спокойный тон, без рекламных обещаний.</div><div class="turn">Тогда начнём с узнаваемой ситуации: завтра праздник, а дома ничего не готово.</div>
    <div class="card stack"><textarea class="input" aria-label="Написать ИИ" placeholder="Напишите ИИ: что вы думаете, что изменить, на что посмотреть"></textarea><div class="row end">${btn('Отправить', 'btn-secondary')}</div></div></section></div></div>`

  // ───────── Request, with the optional website ─────────
  // site: undefined (not used), 'on', 'bad' (address not valid), 'noshape' (shape not chosen), 'used' (visit finished)
  const siteOpen = (site) => Boolean(site) && site !== 'used'
  /** The address and the plan, shown once the website stage is turned on. */
  const siteForm = (bad) => `
        <label class="field"><span class="field-label">Адрес сайта</span><input class="input ${bad ? 'invalid' : ''}" value="${bad ? 'сайт vivaa' : 'https://vivaa.party'}">${bad ? '<span class="hint bad" role="alert">Это не похоже на адрес сайта. Пример: https://vivaa.party</span>' : ''}</label>
        ${field('Что там сделать', '<textarea class="input" rows="4">Открой главную, потом «Услуги». Нажми «Выбрать дату», покажи календарь и отправь пробную заявку.</textarea>')}
        <p class="hint">ИИ откроет настоящий сайт, выполнит шаги, сделает скриншоты и запишет экран. Сценарий будет основан на увиденном.</p>
        <p class="hint">Перед покупкой, публикацией, удалением или отправкой формы ИИ остановится и спросит вас. Если нужен вход, вы войдёте сами.</p>`
  const siteBox = (site) => {
    if (site === 'used') return `<div class="site-box"><div class="row between"><span class="row">${icon('globe')}<b>vivaa.party</b><span class="muted">скриншоты, запись экрана и описание шагов</span></span>${go('site-done', 'Посмотреть', 'btn-quiet')}</div></div>`
    const open = siteOpen(site)
    return `<div class="site-box ${open ? 'open' : ''}"><label class="check"><input type="checkbox" ${open ? 'checked' : ''} data-go="${open ? 'ask' : 'site-ask'}"><span><b>Сначала зайти на сайт</b> <span class="muted">· по желанию</span></span></label>${open ? siteForm(site === 'bad') : '<span class="hint">ИИ выполнит там ваши шаги, сделает скриншоты, запишет экран и напишет сценарий по увиденному.</span>'}</div>`
  }
  const askAction = (o) => {
    if (o.mode === 'busy') return `<p class="row muted" role="status">${ring}ИИ пишет сценарий…</p><div class="row end">${go('ask', 'Остановить')}</div>`
    if (siteOpen(o.site)) return `<div class="row end">${o.site === 'on' ? go('site-consent', 'Зайти на сайт…', 'btn-primary', 'globe') : btn('Зайти на сайт…', 'btn-primary', 'disabled')}</div>`
    return `<div class="row end">${go('script-busy', o.mode === 'error' ? 'Попробовать ещё раз' : 'Написать сценарий', 'btn-primary', 'sparkles')}</div>`
  }
  const PICKER_MODES = { used: 'after', noshape: 'none', on: 'visit', bad: 'visit' }
  const ask = (o) => process(siteOpen(o.site) ? 0 : 1, `${o.post ? '<div class="note">Открыто из нового поста для Instagram. Его подпись сохранена: готовое видео можно будет вставить туда одним нажатием.</div>' : ''}
    ${o.mode === 'error' ? '<div class="error-note"><b>Не удалось написать сценарий.</b><p>Codex не ответил вовремя. Ваш запрос, материалы с сайта и настройки сохранены.</p></div>' : ''}
    <section class="card stack start-form"><h2>О чём видео</h2>
    ${field('Опишите видео', `<textarea class="input" rows="4" ${o.mode === 'busy' ? 'disabled' : ''}>День рождения дома глазами мамы: утром приезжает команда VIVAA, вечером дом снова чистый. Спокойный тон.</textarea>`)}
    ${o.post ? '' : '<label class="check"><input type="checkbox" checked>Взять идею, выбранный угол и материал сессии (3)</label>'}
    ${shapePicker(PICKER_MODES[o.site] || '')}${siteBox(o.site)}${voiceFields()}
    <p class="hint">Ролик длится до 30 секунд. В нём будут голос за кадром и субтитры, без фоновой музыки.</p>${askAction(o)}</section>`, { post: o.post, nosite: !o.site, noshape: o.site === 'noshape' })

  // ───────── 1. Website visit ─────────
  const consent = () => modal('Codex прочитает страницы сайта', kv([
    ['Сайт', '<b>vivaa.party</b>'],
    ['ИИ-движок', '<b>Codex</b>, выбран в настройках'],
    ['Что он получит', 'Содержимое страниц, которые откроет по вашему плану, <b>в том числе то, что видно после входа в аккаунт</b>'],
    ['Чего не получит', 'Ваш пароль: вы вводите его сами, в запись экрана и скриншоты он не попадает'],
    ['Окно браузера', `${SHAPES[shape].name}, ${shape}`]
  ]) + '<div class="note warn"><b>Полученное движком отозвать нельзя.</b><p>Позже вы сможете удалить скриншот или фрагмент записи с этого Mac, но не то, что Codex уже прочитал.</p></div><p class="hint">Согласие действует на один визит. После входа в аккаунт приложение не спросит снова.</p>',
  go('site-ask', 'Отмена') + go('site-visit', 'Подтвердить и зайти', 'btn-primary'))
  // Visits that stopped (DEC-112). `n`: the step that was not performed, counted from 0; `retry` and `next`: preview states.
  const STOPS = {
    refused: { n: 3, mark: 'Вы отказали', why: 'Вы не разрешили отправить форму. Заявка не отправлена.', title: 'Шаг 4 не выполнен: вы не разрешили отправку.', retry: 'site-action', next: 'script-busy' },
    partial: { n: 3, mark: 'Не удалось', why: 'Форма заявки не открылась за 30 секунд.', title: 'Шаг 4 не выполнен: форма заявки не открылась.', retry: 'site-visit', next: 'script-busy' },
    nologin: { n: 2, mark: 'Нет входа', why: 'Для календаря нужен аккаунт, вход не выполнен.', title: 'Шаг 3 не выполнен: вы не вошли в аккаунт.', retry: 'site-login', next: 'script-partial' },
    halted: { n: 2, mark: 'Остановлено', why: 'Вы остановили ИИ до конца шага.', title: 'Шаг 3 не выполнен: вы остановили ИИ.', retry: 'site-visit', next: 'script-partial' }
  }
  const isRunning = (mode) => mode === 'visit' || mode === 'resumed'
  // State of each step in a visit that has not stopped.
  const VISIT_STATES = {
    visit: ['ok', 'ok', 'busy', 'wait'],
    resumed: ['ok', 'ok', 'busy', 'wait'],
    login: ['ok', 'ok', 'hold', 'wait'],
    action: ['ok', 'ok', 'ok', 'hold'],
    error: ['bad', 'skip', 'skip', 'skip']
  }
  const haltStates = (halt) => VISITS.map((v, i) => (i < halt.n ? 'ok' : i === halt.n ? 'bad' : 'skip'))
  const haltNote = (halt) => `<div class="note warn"><b>${halt.title}</b><p>ИИ остановился и ждёт вас. Сохранены ${halt.n} скриншота, запись экрана ${clock(seconds(VISITS.slice(0, halt.n)))} и описание выполненных шагов. Если продолжить с ними, в сценарии не будет того, чего ИИ не увидел.</p><div class="row">${go(halt.next, 'Продолжить с тем, что снято', 'btn-primary', 'sparkles')}${go(halt.retry, 'Повторить шаг ' + (halt.n + 1))}${go('script-nosite', 'Написать сценарий без сайта')}</div></div>`
  // What is said above the steps of a visit that has not stopped.
  const VISIT_NOTES = {
    visit: '',
    resumed: '<div class="note good"><b>Вы вошли, ИИ продолжает с шага 3.</b><p>Запись экрана снова идёт. Ввода пароля нет ни в ней, ни на скриншотах.</p></div>',
    login: `<div class="note warn"><b>Сайт просит войти в аккаунт.</b><p>Войдите сами в открытом окне. ИИ не видит пароль, а его ввод не попадает ни в запись экрана, ни в скриншоты. После входа ИИ продолжит с этого шага.</p><div class="row">${btn('Открыть окно для входа', 'btn-primary')}${go('site-resumed', 'Я вошёл, продолжить')}${go('site-nologin', 'Не входить', 'btn-quiet')}</div></div>`,
    action: `<div class="note warn"><b>ИИ ждёт вашего решения: шаг 4, отправка формы.</b><p>Следующее нажатие отправит настоящую заявку на vivaa.party. Если вы откажете, форма не будет отправлена и визит остановится на этом шаге.</p><div class="row">${go('site-refused', 'Не разрешать', 'btn-primary')}${go('site-done', 'Разрешить отправку')}</div></div>`,
    error: `<div class="error-note"><b>Шаг 1 не выполнен: сайт не открылся.</b><p>vivaa.party не ответил за 30 секунд. Снять ничего не удалось. Ваш запрос и план сохранены.</p><div class="row">${go('site-visit', 'Повторить шаг 1', 'btn-primary')}${go('site-ask', 'Изменить адрес или план')}${go('script-nosite', 'Написать сценарий без сайта')}</div></div>`
  }
  const visitStep = (v, i, state, mode) => {
    const halt = STOPS[mode]
    const mark = { ok: badge('Готово', 'good'), busy: badge('Выполняется', 'info'), hold: badge('Ждёт вас', 'warn'), bad: badge(halt ? halt.mark : 'Не удалось', mode === 'refused' ? 'warn' : 'bad'), wait: badge('В очереди'), skip: badge('Не выполнялся') }[state]
    const words = { ok: v.saw, busy: 'ИИ нажимает кнопку и ждёт страницу…', hold: mode === 'login' ? 'Нужен вход в аккаунт.' : 'Форма открыта. Следующее нажатие её отправит.', bad: halt ? halt.why : 'Страница не загрузилась.', wait: '', skip: '' }[state]
    return `<div class="scene-line">${state === 'ok' ? shot(i, 84) : ''}<div class="grow"><b>${i + 1}. ${v.plan}</b><div class="${state === 'bad' ? 'hint bad' : 'muted'}">${words}</div></div>${mark}</div>`
  }
  /** The recording made before the visit stopped. */
  const haltedRec = (halt) => {
    const made = VISITS.slice(0, halt.n)
    return `<section class="card stack"><div class="row between"><h2>Запись до остановки</h2><span class="muted">${clock(seconds(made))}</span></div>${recPlayer({ steps: made.map((v, i) => i), end: seconds(made), at: halt.n - 1 })}<p class="hint">В ролик попадёт только то, что вы потом одобрите.</p></section>`
  }
  /** What the browser window shows: its address and its page. */
  const browserPage = (mode) => {
    if (mode === 'error') return ['vivaa.party', '<span class="over">Страница не загрузилась</span>']
    if (mode === 'login') return ['vivaa.party/vhod', loginPage()]
    const now = mode === 'action' ? 3 : 2
    return [VISITS[now].url, page(now, 'Страница: ' + VISITS[now].plan, cursor(now))]
  }
  const recState = (mode) => {
    if (isRunning(mode)) return '<span class="rec-state" role="status"><span class="dot rec"></span>Запись экрана 0:16</span>'
    return mode === 'error' ? '' : `<span class="rec-state muted">${icon('pause')}Запись на паузе</span>`
  }
  const browserCard = (mode) => {
    const [address, view] = browserPage(mode)
    const width = boxWidth(380, SHAPES[captured].w, SHAPES[captured].h) + 2
    return `<section class="card stack"><div class="row between"><h2>Что видит ИИ</h2>${recState(mode)}</div><div class="browser" style="width:${width}px"><div class="browser-bar">${icon('globe')}<span>${address}</span></div>${rawFrame(view, 380)}</div><p class="hint">Окно открыто в форме ${captured}.${isWide() ? '' : ' Сайт показал мобильную версию.'}</p>${isRunning(mode) ? `<div class="row between"><span class="hint">Скриншоты и запись сохраняются сразу.</span>${go('site-halted', 'Остановить')}</div>` : ''}</section>`
  }
  const visit = (mode) => {
    const halt = STOPS[mode]
    const states = halt ? haltStates(halt) : VISIT_STATES[mode]
    return process(0, `${halt ? haltNote(halt) : VISIT_NOTES[mode]}<div class="site-pair"><section class="card"><div class="card-head"><h2>Шаги на сайте</h2>${isRunning(mode) ? `<span class="row muted" role="status">${ring}Шаг 3 из 4</span>` : ''}</div><div class="rows">${VISITS.map((v, i) => visitStep(v, i, states[i], mode)).join('')}</div></section>${halt ? haltedRec(halt) : browserCard(mode)}</div>`)
  }
  const siteDone = () => process(0, `<div class="note good"><b>ИИ выполнил все 4 шага на vivaa.party.</b><p>Заявка отправлена с вашего разрешения. Проверьте, что ИИ увидел: по этому будет написан сценарий.</p></div>
    <div class="site-pair"><section class="card stack"><div class="row between"><h2>Запись экрана</h2><span class="muted">${clock(REC_LENGTH)}</span></div>${recPlayer({})}<p class="hint">Её можно вставить в ролик отдельной сценой.</p></section>
    <section class="card"><div class="card-head"><h2>Что произошло</h2><span class="muted">24 декабря, 14:20</span></div><div class="rows">${VISITS.map((v, i) => `<div class="scene-line"><div class="grow"><b>${i + 1}. ${removed.has(i) ? 'Описание шага удалено' : v.plan}</b><div>${removed.has(i) ? '' : v.saw}</div></div>${removed.has(i) ? badge('Удалено') : badge('Готово', 'good')}</div>`).join('')}</div></section></div>
    <section class="card"><div class="card-head"><h2>Скриншоты</h2><span class="muted">${4 - removed.size}</span></div><div class="shots">${VISITS.map((v, i) => removed.has(i) ? '' : `<div class="stack tight">${shot(i, 240)}<b>${v.plan}</b><span class="muted">${v.url}</span></div>`).join('')}</div></section>
    <div class="foot"><span class="grow hint">В ролик попадёт только то, что вы одобрите. Скриншоты и фрагменты записи с личными данными вы сможете удалить на этапе визуалов.</span>${go('site-consent', 'Зайти ещё раз…')}${go('script-busy', 'Написать сценарий', 'btn-primary', 'sparkles')}</div>`)

  // ───────── 2. Script ─────────
  const scriptScenes = (o) => {
    const base = o.nosite ? [SCENES[0], SCENES[1], SCENES[2], SCENE_NO_SITE, SCENES[5]] : o.partial ? SCENES.filter((s) => !s.rec) : film
    return base.map((s, i) => (o.long && i === 2 ? Object.assign({}, s, { d: 12 }) : s))
  }
  /** What the script is based on. */
  const scriptNote = (o) => {
    if (o.nosite) return ''
    if (siteFilm()) return '<div class="note"><b>Ролик целиком из материалов сайта: видеосервис и его ключ не нужны.</b><p>Скриншоты движутся только за счёт кадра, поэтому сцены 1 и 2 похожи на слайды. Если добавить сцену, которую надо оживить, понадобятся видеосервис и ключ. Озвучка нужна в любом случае.</p></div>'
    if (o.partial) return `<div class="note warn"><b>Сценарий написан по 2 выполненным шагам из 4.</b><p>Календарь и форму заявки ИИ не увидел, поэтому в сценарии их нет.</p><div class="row">${go('site-nologin', 'Вернуться к визиту')}</div></div>`
    return `<div class="note"><b>Сценарий написан по увиденному на vivaa.party.</b><p>Сцена 4 показывает скриншот без изменений, движется только кадр. Сцена 5 — сама запись экрана.</p><div class="row">${go('site-done', 'Открыть материалы с сайта')}</div></div>`
  }
  const scriptScene = (s, i, o) => {
    const lock = o.rewriting ? 'disabled' : ''
    const source = s.shot ? badge('Скриншот', 'info') : s.rec ? badge('Запись экрана', 'info') : ''
    return `<div class="scene"><div class="stack tight scene-no"><b>Сцена ${i + 1}</b><label class="stack tight"><span class="muted">Секунд</span><input class="input ${o.long && i === 2 ? 'invalid' : ''}" value="${s.d}" inputmode="numeric" ${lock}></label>${source}</div>
        ${[['Что видно', s.see], ['Что происходит', s.act], ['Голос и субтитры', s.say]].map((f) => field(f[0], `<textarea class="input" ${lock}>${f[1]}</textarea>`)).join('')}</div>`
  }
  const rewriteBox = (rewriting) => `<section class="card stack"><h2>Попросить ИИ изменить</h2><textarea class="input" aria-label="Что изменить в сценарии" placeholder="Например: короче начало, теплее последняя фраза">${rewriting ? 'Сделай последнюю фразу теплее' : ''}</textarea>${rewriting ? `<p class="row muted" role="status">${ring}ИИ меняет сценарий…</p>` : go('script-change', 'Изменить с ИИ', 'btn-secondary', 'sparkles')}</section>`
  const scriptFoot = (o, total) => {
    const hint = o.long ? `Сценарий длиннее 30 секунд на ${total - 30} с. Сократите сцены или попросите ИИ сделать его короче.` : siteFilm() ? 'После принятия нужно одобрить скриншоты и запись экрана.' : 'После принятия можно готовить персонажей и фоны.'
    const next = siteFilm() ? 'approve-site' : o.nosite ? 'plan-nosite' : 'plan'
    return `<div class="foot"><span class="grow ${o.long ? 'hint bad' : 'hint'}">${hint}</span>${o.long || o.rewriting ? btn('Принять сценарий', 'btn-primary', 'disabled') : go(next, 'Принять сценарий', 'btn-primary')}</div>`
  }
  const script = (o) => {
    const scenes = scriptScenes(o)
    const total = scenes.reduce((n, s) => n + s.d, 0)
    return process(1, `${scriptNote(o)}<div class="with-side"><section class="card"><div class="card-head"><h2>Сценарий</h2><span class="${o.long ? 'hint bad' : 'muted'}"><b>${total}</b> из 30 с</span></div>
      <div class="length ${o.long ? 'over' : ''}" aria-hidden="true">${scenes.map((s) => `<i style="flex:${s.d}"></i>`).join('')}${o.long ? '' : `<i class="rest" style="flex:${30 - total}"></i>`}</div>
      <div class="rows">${scenes.map((s, i) => scriptScene(s, i, o)).join('')}</div></section>
      <aside class="stack">${rewriteBox(o.rewriting)}
      <section class="card stack"><h2>Голос и форма</h2>${shapePicker(o.nosite ? '' : 'after')}${voiceFields(o.novoice)}<p class="hint">Голос и субтитры используют одни и те же слова. До согласования они никуда не отправляются для озвучки.</p></section></aside></div>
      ${scriptFoot(o, total)}`, { nosite: o.nosite })
  }
  /** Opened from the menu without a new shape, this state shows an example of one. */
  const shapeScript = () => {
    if (shape === captured) shape = captured === '16:9' ? '9:16' : '16:9'
    return script({})
  }
  const shapeChange = () => modal(`Сменить форму на ${shape}?`, `<p>Материал с vivaa.party снят в форме ${captured}. В форме ${shape} останется только светлая часть:</p>
    <div class="mini">${VISITS.map((v, n) => (removed.has(n) ? '' : `<div>${siteFrame(page(n, 'Скриншот: ' + v.plan), 190)}<span>${v.plan}</span></div>`)).join('')}<div>${siteFrame(page(2, 'Запись экрана', cursor(2)), 190)}<span>Запись экрана</span></div></div>
    <div class="note"><b>Можно снять сайт заново в форме ${shape}.</b><p>ИИ повторит весь визит: снова понадобится ваше согласие, а если нужно — вход в аккаунт и разрешение на отправку формы.</p></div>`,
  btn('Не менять форму', '', `data-shape="${captured}" data-go="script"`) + btn('Снять заново…', '', `data-shape="${shape}" data-cap="${shape}" data-go="site-consent"`) + btn('Оставить с обрезкой', 'btn-primary', `data-shape="${shape}" data-go="script"`), true)

  // ───────── 3. Visuals ─────────
  /** Consent of the real person on the owner's own image. */
  const personConsent = (unconfirmed) => `<div class="stack tight"><label class="check"><input type="checkbox" ${unconfirmed ? '' : 'checked'} data-go="${unconfirmed ? 'plan' : 'plan-person'}">Это я, или человек дал согласие на это видео</label><span class="hint ${unconfirmed ? 'bad' : ''}">${unconfirmed ? 'Без подтверждения фото не будет отправлено ни одному ИИ-сервису.' : 'Подтверждение сохранено вместе с фото для этого видео.'}</span></div>`
  const ownImage = (v, unconfirmed) => `<div class="origin">${box(sourceArt(v), 72, 1, 1)}<div><b>${v.own}</b><div class="muted">Из материала сессии. Исходный файл не изменится.</div></div>${btn('Добавить ещё…')}</div>
      <div class="field"><span class="field-label">На изображении есть реальный человек?</span><div class="segmented" role="group" aria-label="Есть ли реальный человек на ${v.own}"><button type="button" class="seg ${v.person ? '' : 'on'}" data-source>Нет</button><button type="button" class="seg ${v.person ? 'on' : ''}" data-source>Да</button></div></div>
      ${v.person ? personConsent(unconfirmed) : ''}`
  /** What is chosen about the visual once its source is known: a fragment, a screenshot or a description. */
  const planDetail = (v, famous) => {
    if (v.rec) return `<div class="rec-choice">${clip(260)}${clipEditor(12)}</div>`
    if (v.shot) return `${shotPicker()}${shotMove(false, 'Карточка «Помощь на празднике»')}<p class="hint">Сам скриншот не меняется, текст и кнопки остаются точными. Движение добавит сборка на этом Mac, без видеосервиса и без оплаты.</p>`
    return `<label class="field"><span class="field-label">${v.own ? 'Что изменить' : 'Описание'}</span><input class="input ${famous ? 'invalid' : ''}" value="${famous ? 'Точь-в-точь как известная певица' : v.ask}">${famous ? '<span class="hint bad" role="alert">Образ известного человека использовать нельзя. Опишите вымышленного персонажа: возраст, волосы, одежду.</span>' : ''}</label>`
  }
  const SOURCES = ['Создать с ИИ', 'Из моих изображений', 'Скриншот сайта', 'Запись экрана']
  /** Place of the visual's source in SOURCES. */
  const sourceOf = (v) => (v.own ? 1 : v.shot ? 2 : v.rec ? 3 : 0)
  const planRow = (v, i, mode) => {
    const nosite = mode === 'nosite'
    const sources = nosite ? SOURCES.slice(0, 2) : SOURCES
    const own = v.own ? ownImage(v, mode === 'person' && v.person) : ''
    return `<div class="plan-row"><div><b>${v.name}</b><div class="muted">${v.kind} · ${nosite ? v.alone : v.scenes}</div></div><div class="stack"><div class="segmented" role="group" aria-label="Откуда взять: ${v.name}">${sources.map((x, n) => `<button type="button" class="seg ${n === sourceOf(v) ? 'on' : ''}" data-source>${x}</button>`).join('')}</div>${own}${planDetail(v, mode === 'famous' && i === 1)}</div></div>`
  }
  const plan = (mode) => {
    const list = mode === 'nosite' ? VISUALS.slice(0, 5) : VISUALS
    const stopped = mode === 'person' ? 'Подтвердите согласие человека на anna.jpg или выберите другой источник.' : mode === 'famous' ? 'Измените описание визуала «Помощница VIVAA».' : ''
    return process(2, `<section class="card"><div class="card-head"><h2>Что понадобится для ролика</h2><span class="muted">Визуалов из сценария: ${list.length}</span></div><div class="rows">${list.map((v, i) => planRow(v, i, mode)).join('')}</div></section><div class="foot"><span class="grow hint ${stopped ? 'bad' : ''}">${stopped || `Визуалы готовятся в форме ${shape}. Платный видеосервис на этом этапе не используется.`}</span>${stopped ? btn('Подготовить визуалы', 'btn-primary', 'disabled') : go('visuals-busy', 'Подготовить визуалы', 'btn-primary', 'sparkles')}</div>`, { nosite: mode === 'nosite' })
  }
  // Said in the empty frame of a visual that has no picture yet.
  const NO_PICTURE = { busy: `${ring}Рисуется…`, queue: 'Ожидает', fail: 'Нет изображения' }
  const visualPicture = (i, state, editing) => {
    const v = VISUALS[i]
    if (NO_PICTURE[state]) return frame(`<span class="over">${NO_PICTURE[state]}</span>`, 210)
    if (state === 'gone') return rawFrame(`<span class="over">${v.rec ? 'Запись удалена' : 'Скриншот удалён'}</span>`, 210)
    if (v.rec) return clip(210, editing)
    return v.shot ? siteFrame(visualArt(i), 210) : cropFrame(visualArt(i), 210)
  }
  const visualStatus = (v, state) => ({ ok: badge('Одобрено', 'good'), wait: badge('Ждёт вас', 'warn'), busy: badge('Готовится', 'info'), queue: badge('В очереди'), fail: badge('Не удалось', 'bad'), gone: badge(v.rec ? 'Удалена' : 'Удалён', 'warn') })[state]
  /** The buttons that depend on the source: take another one, and get rid of this one. */
  const sourceButtons = (v) => {
    if (v.rec) return { change: go('visual-rec', 'Другой фрагмент'), drop: go('rec-cut', 'Вырезать…', 'btn-quiet') }
    if (v.shot) return { change: go('plan', 'Другой скриншот'), drop: deleteShot(USED) }
    return { change: go('visual-edit', 'Изменить'), drop: btn('Заменить своим…', 'btn-quiet') }
  }
  const visualActions = (v, state) => {
    const { change, drop } = sourceButtons(v)
    return {
      ok: btn('Снять одобрение', 'btn-quiet') + change,
      wait: go('visuals-ok', 'Одобрить', 'btn-secondary') + change + drop,
      gone: go('plan', 'Выбрать замену', 'btn-secondary'),
      fail: go('visuals-busy', 'Попробовать ещё раз') + btn('Взять своё…')
    }[state] || ''
  }
  const visualOrigin = (v, state) => {
    if (state === 'queue' || state === 'gone' || !v.own) return ''
    return `<div class="origin">${box(sourceArt(v), 48, 1, 1)}<span class="muted">Исходник ${v.own} не изменён${v.person ? '. Согласие подтверждено' : ''}</span></div>`
  }
  /** How website material is used, and what to look for in it before approving. */
  const siteHints = (v, state) => {
    if (state === 'gone' || !(v.shot || v.rec)) return ''
    const check = v.rec ? 'Посмотрите запись целиком ниже: в ней не должно быть личных данных.' : 'Если на скриншоте есть личные данные, удалите его.'
    return `<p class="hint">${isCut() ? `Снято в ${captured}: в форме ${shape} останется светлая часть. ` : ''}${v.rec ? 'В видеосервис запись не отправляется.' : 'Скриншот не меняется, кадр только приближается. В видеосервис он не отправляется.'}</p>${state === 'wait' ? `<p class="hint warn">${check}</p>` : ''}`
  }
  const visualProblem = (v, state) => {
    if (state === 'gone') return `<p class="hint warn">${v.rec ? 'Для сцены 5' : 'Файл и описание шага удалены с этого Mac. Для сцены 4'} нужна замена.</p>`
    return state === 'fail' ? '<p class="hint bad">Движок не вернул изображение. Остальные визуалы сохранены.</p>' : ''
  }
  const visualEditor = (v) => v.rec ? `${clipEditor(17)}<p class="hint">Новый фрагмент нужно одобрить заново.</p><div class="row">${go('visuals', 'Взять этот фрагмент', 'btn-primary')}${go('visuals', 'Отмена')}</div>`
    : `${field('Что изменить', '<textarea class="input">Платье светлее, волосы собраны</textarea>', 'Изменится только этот визуал.')}<div class="row">${go('visual-redraw', 'Изменить с ИИ', 'btn-primary', 'sparkles')}${go('visuals', 'Отмена')}</div>`
  const visualCard = (i, state, editing) => {
    const v = VISUALS[i]
    const made = v.own ? 'на основе вашего изображения' : v.shot || v.rec ? 'снято на vivaa.party' : 'создано ИИ'
    return `<article class="card visual ${editing ? 'sel' : ''}"><div class="pic">${visualPicture(i, state, editing)}</div><div class="row between"><h3>${v.name}</h3>${visualStatus(v, state)}</div><p class="muted">${v.kind} · ${v.scenes} · ${made}</p>
      ${visualOrigin(v, state)}${siteHints(v, state)}${visualProblem(v, state)}
      ${editing ? visualEditor(v) : `<div class="row">${visualActions(v, state)}</div>`}</article>`
  }
  const siteShots = (usedGone) => `<section class="card"><div class="card-head"><h2>Все скриншоты с сайта</h2><span class="muted">Удаление стирает файл и описание шага</span></div><p class="hint">Личные данные приложение само не ищет: проверьте скриншоты и удалите лишние.</p><div class="shots" style="margin-top:12px">${VISITS.map((v, n) => {
    const used = n === USED
    if (used ? usedGone : removed.has(n)) return `<div class="stack tight">${rawFrame('<span class="over">Скриншот удалён</span>', 190)}<span class="muted">Шаг ${n + 1}: описание удалено</span></div>`
    return `<div class="stack tight">${shot(n, 190)}<span>${v.plan}</span><div class="row between">${used ? badge('Сцена 4') : '<span class="muted">Не используется</span>'}${deleteShot(n)}</div></div>`
  }).join('')}</div></section>`
  /** `whole`: state of the whole recording: 'cut' (choosing a fragment), 'done' (fragment deleted), 'gone' (recording deleted). */
  const visuals = (states, editing, whole) => {
    const ok = states.filter((s) => s === 'ok').length
    const all = ok === states.length
    const from = SHAPES[shape].from
    const crop = from || isCut() ? `<div class="note warn"><b>Края кадра будут обрезаны.</b><p>${from ? `Сервис создаёт сцены в форме ${from.join(':')}, а ролик выбран ${shape}. ` : ''}${isCut() ? `Сайт снят в форме ${captured}. ` : ''}В кадре останется светлая часть внутри рамки; субтитры разместятся внутри неё.</p>${isCut() ? `<div class="row">${btn('Снять сайт заново…', '', `data-shape="${shape}" data-cap="${shape}" data-go="site-consent"`)}</div>` : ''}</div>` : ''
    return process(2, `<div class="row between"><div><h2>Персонажи, фоны и материалы с сайта</h2><p class="muted">Одобрено ${ok} из ${states.length}. Видео создаётся только из одобренных визуалов.</p></div>${go('plan', 'Изменить источники')}</div>${crop}${whole ? wholeRec(whole) : ''}<div class="visuals">${states.map((s, i) => visualCard(i, s, editing === i)).join('')}</div>${whole ? '' : wholeRec()}${siteShots(states[5] === 'gone')}<div class="foot"><span class="grow hint">${all ? 'Все визуалы одобрены.' : 'Одобрите все визуалы, чтобы создать видео.'}</span>${go(all ? 'approve' : 'blocked', 'К согласованию', all ? 'btn-primary' : '')}</div>`)
  }
  const WAITING = ['ok', 'ok', 'ok', 'wait', 'ok', 'wait', 'wait']
  /** The cropping notice needs a shape that is cropped: square is used here unless such a shape is already chosen. */
  const cropped = () => {
    if (!SHAPES[shape].from && !isCut()) shape = '1:1'
    return visuals(WAITING)
  }
  const RECALL = '<p class="hint warn">То, что ИИ-движок уже получил во время визита, отозвать нельзя.</p>'
  const shotDelete = () => modal('Удалить скриншот?', `<div class="origin">${shot(target, 150)}<div><b>${VISITS[target].plan}</b><p class="muted">${target === USED ? 'Используется в сцене 4: ей понадобится замена.' : 'В ролике не используется.'}</p></div></div><p>С этого Mac будут удалены файл скриншота и описание его шага. Вернуть их нельзя.</p>${RECALL}`,
    go('visuals', 'Отмена') + btn('Удалить', 'btn-danger', `data-remove="${target}" data-go="${target === USED ? 'visuals-removed' : 'visuals'}"`))
  const recDelete = () => modal('Удалить всю запись экрана?', `<p>Запись не попадёт в ролик. Она используется в сцене 5: ей понадобится замена. Скриншоты останутся.</p><p class="hint">Если мешает один момент, его можно вырезать и сохранить остальное.</p>${RECALL}`,
    go('visuals', 'Отмена') + go('rec-cut', 'Вырезать фрагмент…') + go('rec-removed', 'Удалить запись', 'btn-danger'))

  // ───────── 4. Approval ─────────
  // What is missing for generation: [title, text, settings state, button]
  const LACKS = {
    noservice: ['Не выбран сервис для генерации видео.', 'Он нужен для сцен 1, 2, 3 и 6: их надо оживить. Сценарий и визуалы сохранены. Выберите сервис и введите его ключ, чтобы продолжить.', 'set-none', 'Открыть настройки'],
    nokey: ['Для Google Veo нет рабочего ключа.', 'Он нужен для сцен 1, 2, 3 и 6. Сценарий и визуалы сохранены. Введите ключ в настройках: рядом с полем есть инструкция, как его получить.', 'set-key', 'Ввести ключ'],
    added: ['Теперь для ролика нужен видеосервис.', 'Вы добавили сцену 5, её надо оживить. Выберите сервис и введите его ключ или уберите эту сцену. Материалы сайта сохранены.', 'set-none', 'Открыть настройки'],
    novoice: ['Не выбран сервис озвучки.', 'Озвучка обязательна, поэтому видео без неё не создаётся и платная генерация не начнётся. Сценарий и визуалы сохранены.', 'voice-none', 'Открыть настройки'],
    novoicekey: [`Для озвучки нет рабочего ключа: ${VOICE}.`, 'Озвучка обязательна для любого ролика, поэтому видео без неё не создаётся и платная генерация не начнётся. Ключ видеосервиса для озвучки не используется.', 'voice-key', 'Ввести ключ озвучки']
  }
  /** What stands in the way of the video, or what has been agreed. `only`: the whole video is website material. */
  const approvalNote = (mode, only) => {
    const lack = LACKS[mode]
    if (mode === 'blocked') return `<div class="note warn"><b>Не одобрено: «Двор с аркой», «Услуги на сайте» и запись «Выбор даты на сайте».</b><p>Скриншоты и записи экрана одобряются так же, как остальные визуалы. Пока одобрено не всё, видео создать нельзя.</p><div class="row">${go('visuals', 'Открыть визуалы')}</div></div>`
    if (mode === 'changed') return '<div class="note warn"><b>После согласования изменились слова сцены 6.</b><p>Проверьте сценарий и визуалы и согласуйте их ещё раз. То же нужно после удаления скриншота или фрагмента записи. Готовая раньше версия видео сохранена.</p></div>'
    if (lack) return `<div class="note warn"><b>${lack[0]}</b><p>${lack[1]}</p><div class="row">${go(lack[2], lack[3], 'btn-primary')}${mode === 'added' ? go('approve-site', 'Убрать сцену 5') : ''}</div></div>`
    if (mode === 'approved') return `<div class="note good"><b>Сценарий и все визуалы согласованы вами.</b><p>${only ? 'Видеосервис для этого ролика не нужен. В сервис озвучки пока ничего не отправлено.' : 'Ни в видеосервис, ни в сервис озвучки пока ничего не отправлено.'}</p></div>`
    return only ? '<div class="note"><b>Видеосервис и его ключ не нужны.</b><p>Все сцены сделаны из материалов сайта, ролик соберёт этот Mac. Платной будет только озвучка.</p></div>' : ''
  }
  const videoService = (mode, only) => {
    if (only) return 'Не нужен'
    if (mode === 'noservice' || mode === 'added') return 'Не выбран'
    return 'Google Veo' + (mode === 'nokey' ? ', нет ключа' : '')
  }
  const voiceService = (mode) => (mode === 'novoice' ? 'Сервис не выбран' : `Русский, Мария<div class="muted">${VOICE}${mode === 'novoicekey' ? ', нет ключа' : ''}</div>`)
  const approvalMark = (missing) => (missing ? badge('Не одобрено', 'warn') : badge('Одобрено', 'good'))
  const cutHint = () => (isCut() ? ' В ролике останется светлая часть кадра.' : '')
  const REC_BUTTONS = `<div class="row">${go('rec-cut', 'Вырезать фрагмент…', 'btn-quiet')}${go('rec-delete', 'Удалить запись…', 'btn-quiet')}</div>`
  const siteMaterial = () => `<section class="card stack"><div class="row between"><h2>Скриншоты · сцены 1 и 2</h2>${approvalMark(false)}</div><div class="mini">${[0, 1].map((n) => `<div>${siteFrame(page(n, VISITS[n].plan), 170)}<span>${film[n].see}</span>${deleteShot(n)}</div>`).join('')}</div><p class="hint">Без изменений, движется только кадр.${cutHint()}</p></section>
        <section class="card stack"><div class="row between"><h2>Запись · сцены 3 и 4</h2>${approvalMark(false)}</div>${recPlayer({ steps: [2, 3], start: 14, end: 27, height: 260 })}<p class="hint">Показывается сама запись.${cutHint()}</p>${REC_BUTTONS}</section>
        ${film === MIXED_SCENES ? `<section class="card stack"><div class="row between"><h2>Новая · сцена 5</h2>${approvalMark(false)}</div>${frame(sceneArt(4), 170)}<p class="hint">Это изображение оживляет видеосервис. Показать его неподвижным с одним движением кадра нельзя: так можно только со скриншотами сайта.</p></section>` : ''}`
  /** `blocked`: some of the visuals still wait for the owner. */
  const visualMaterial = (blocked) => {
    const mark = (i) => approvalMark(blocked && WAITING[i] !== 'ok')
    return `<section class="card stack"><div class="row between"><h2>Визуалы</h2>${go('visuals-ok', 'Изменить')}</div><div class="mini">${VISUALS.slice(0, 5).map((v, i) => `<div>${frame(visualArt(i), 96)}<span>${v.name}</span>${mark(i)}</div>`).join('')}</div></section>
        <section class="card stack"><div class="row between"><h2>Скриншот · сцена 4</h2>${mark(5)}</div>${siteFrame(visualArt(5), 260)}<p class="hint">Без изменений, с приближением кадра.${cutHint()}</p><div class="row">${deleteShot(USED, 'Удалить скриншот…')}</div></section>
        <section class="card stack"><div class="row between"><h2>Запись экрана · сцена 5</h2>${mark(6)}</div>${clip(260)}${cutHint() ? `<p class="hint">${cutHint()}</p>` : ''}${REC_BUTTONS}</section>`
  }
  const approvalHint = (mode, only) => {
    if (mode === 'blocked') return 'Согласование станет доступно, когда одобрены все визуалы.'
    if (mode === 'approved') return only ? 'Перед отправкой вы увидите цену озвучки и её получателя.' : 'Перед отправкой вы увидите цену и получателей отдельно для видео и озвучки.'
    if (LACKS[mode]) return only ? 'Видеосервис для этого ролика не нужен, но озвучка обязательна.' : 'Готовить сценарий и визуалы можно и сейчас. Для этого ролика нужны оба сервиса с рабочими ключами.'
    return 'Согласие относится к сценарию, визуалам, скриншотам и записи, которые показаны здесь.'
  }
  /** `end`: ending of the preview states of a video made of website material. */
  const approvalButton = (mode, end) => {
    if (mode === 'blocked') return btn('Согласовать сценарий и визуалы', 'btn-primary', 'disabled')
    if (LACKS[mode]) return btn('Создать видео…', 'btn-primary', 'disabled')
    if (mode === 'approved') return go('confirm' + end, 'Создать видео…', 'btn-primary')
    return go('approved' + end, 'Согласовать сценарий и визуалы', 'btn-primary')
  }
  const approvalScene = (s, i, changed) => `<div class="scene-read"><span class="muted">${i + 1} · ${s.d} с</span><div class="stack tight"><div>${s.see}. ${s.act}.</div><div class="said">${changed && i === 5 ? 'После праздника уберём всё сами. Напишите нам, и вместе выберем дату. ' + badge('Изменено', 'warn') : s.say}</div></div></div>`
  const approval = (mode) => {
    const only = film === SITE_SCENES
    const end = siteFilm() ? '-site' : ''
    const cropNote = (SHAPES[shape].from && !only) || isCut() ? ', с обрезкой краёв' : ''
    return process(3, `${approvalNote(mode, only)}<div class="with-side"><section class="card"><div class="card-head"><h2>Сценарий · ${filmLength()} с</h2>${go('script' + end, 'Изменить')}</div><div class="rows">${film.map((s, i) => approvalScene(s, i, mode === 'changed')).join('')}</div></section>
      <aside class="stack">${siteFilm() ? siteMaterial() : visualMaterial(mode === 'blocked')}
      <section class="card stack"><h2>Ролик</h2>${kv([['Форма', `${SHAPES[shape].name}, ${shape}${cropNote}`], ['Видеосервис', videoService(mode, only)], ['Озвучка', voiceService(mode)], ['Субтитры', 'Те же слова'], ['Музыка', 'Нет']])}</section></aside></div>
      <div class="foot"><span class="grow hint">${approvalHint(mode, only)}</span>${approvalButton(mode, end)}</div>`)
  }

  // ───────── Confirmation of a paid generation: one block per service ─────────
  const bill = (title, price, rows) => `<section class="bill"><div class="row between"><h3>${title}</h3><b>${price}</b></div>${kv(rows)}</section>`
  const sum = (price) => `<div class="row between bill-total"><span>Вместе</span><b>${price}</b></div>`
  const TO_VEO = ['Кто получит', '<b>Google Veo</b>, по вашему ключу Google']
  const TO_VOICE = ['Кто получит', `<b>${VOICE}</b>, по отдельному ключу`]
  const NO_REPEAT = '<p class="hint">Если попытка не удастся, приложение не повторит её без вашего согласия.</p>'
  const ESTIMATE = '<p class="hint">Это оценка. Точную сумму каждый сервис спишет с вашего счёта у него. Сборка ролика на этом Mac бесплатна.</p>'
  /** `unknown`: the service whose cost cannot be estimated, 'video' or 'voice'. */
  const confirmVideo = (unknown) => modal('Создать видео?', `<p class="muted">${film.length} сцен, ${filmLength()} с, ${shape}</p>` +
    bill('Видео', unknown === 'video' ? 'Оценить нельзя' : 'около 3,60 $', [TO_VEO,
      ['Что отправим', '5 одобренных изображений и текст сценария'],
      ['Среди них', 'Изображение по фото реального человека (anna.jpg, согласие подтверждено)'],
      ['Платные сцены', '1, 2, 3 и 6'],
      ['Не отправим', 'Скриншот сайта (сцена 4) и запись экрана (сцена 5): их добавит сборка на этом Mac']]) +
    bill('Озвучка', unknown === 'voice' ? 'Оценить нельзя' : 'около 0,10 $', [TO_VOICE,
      ['Что отправим', 'Текст сценария: слова всех 6 сцен. Без изображений'],
      ['Голос', 'Русский, Мария']]) +
    sum(unknown === 'video' ? '0,10 $ и цена видео' : unknown === 'voice' ? '3,60 $ и цена озвучки' : 'около 3,70 $') +
    (unknown ? `<p class="hint warn">Цену ${unknown === 'video' ? 'видео' : 'озвучки'} заранее узнать не удалось. Сумму вы увидите в кабинете ${unknown === 'video' ? 'Google' : 'сервиса озвучки'} после создания.</p>` : ESTIMATE) + NO_REPEAT,
  go('approved', 'Отмена') + go('making', unknown ? 'Создать без полной оценки' : 'Оплатить и создать', 'btn-primary'))
  const confirmSite = () => modal('Создать видео?', `<p class="muted">${film.length} сцены, ${filmLength()} с, ${shape}</p>` +
    bill('Озвучка', 'около 0,08 $', [TO_VOICE, ['Что отправим', 'Текст сценария: слова всех 4 сцен. Без изображений'], ['Голос', 'Русский, Мария']]) +
    '<p>Скриншоты и запись экрана для создания ролика никуда не отправляются: его соберёт этот Mac, бесплатно.</p><p class="hint">Цена озвучки — оценка. Точную сумму сервис спишет с вашего счёта у него.</p>' + NO_REPEAT,
  go('approved-site', 'Отмена') + go('making-site', 'Оплатить озвучку и создать', 'btn-primary'))
  const confirmRetry = () => modal('Повторить две сцены?',
    bill('Видео', 'около 1,80 $', [TO_VEO, ['Что отправим', 'Одобренные изображения и текст сцен 3 и 6. Фото реальных людей нет'], ['Останутся', 'Готовые сцены 1, 2, 4 и 5']]) +
    bill('Озвучка', '0 $', [['Кто получит', 'Никто: озвучка уже готова']]) + ESTIMATE + NO_REPEAT,
  go('failed', 'Отмена') + go('making', 'Оплатить и повторить', 'btn-primary'))
  const confirmSpeech = () => modal('Повторить озвучку?',
    bill('Видео', '0 $', [['Кто получит', 'Никто: все сцены уже готовы']]) +
    bill('Озвучка', 'около 0,10 $', [TO_VOICE, ['Что отправим', 'Текст сценария: слова всех 6 сцен'], ['Голос', 'Русский, Мария']]) + ESTIMATE + NO_REPEAT,
  go('speech-failed', 'Отмена') + go('assembling', 'Оплатить и повторить', 'btn-primary'))
  const redoConfirm = () => modal('Переделать сцену 3?',
    bill('Видео', 'около 0,90 $', [TO_VEO, ['Что отправим', 'Одобренные изображения сцены 3, её текст и ваше замечание. Фото реальных людей нет']]) +
    bill('Озвучка', '0 $', [['Кто получит', 'Никто: слова не меняются, останется прежняя озвучка']]) +
    '<p class="hint">Остальные пять сцен не изменятся и не оплачиваются снова. Прежняя версия сцены 3 сохранится.</p>',
  go('redo', 'Отмена') + go('redo-busy', 'Оплатить и переделать', 'btn-primary'))

  // ───────── 5. Video ─────────
  // Why the video was not made, and what can be done about it.
  const MAKING_NOTES = {
    failed: `<div class="error-note"><b>Видео не создано: сервис не вернул сцену 3 вовремя.</b><p>Сценарий, визуалы, скриншот, запись экрана, озвучка и готовые сцены сохранены. Сервис мог взять плату за неудачную попытку.</p><div class="row">${go('retry', 'Повторить сцены 3 и 6…', 'btn-primary')}${go('approved', 'Вернуться к согласованию')}</div></div>`,
    refused: `<div class="error-note"><b>Google Veo отказался создавать сцену 1.</b><p>Причина от сервиса: изображение «Анна, мама» не прошло его правила. Остальные сцены, озвучка, сценарий и визуалы сохранены.</p><div class="row">${go('visual-edit', 'Изменить визуал', 'btn-primary')}${go('approved', 'Вернуться к согласованию')}</div></div>`,
    speechfail: `<div class="error-note"><b>Сцены готовы, но озвучка не создана.</b><p>${VOICE} не ответил вовремя. Сценарий, визуалы и все сцены сохранены, платить за них снова не нужно. Без озвучки ролик не собирается.</p><div class="row">${go('speech-retry', 'Повторить озвучку…', 'btn-primary')}${go('voice-ready', 'Открыть настройки озвучки')}</div></div>`,
    speechno: `<div class="error-note"><b>${VOICE} отказался озвучивать сцену 6.</b><p>Причина от сервиса: текст не прошёл его правила. Все сцены и визуалы сохранены. После правки слов сценарий нужно согласовать снова.</p><div class="row">${go('script', 'Изменить слова', 'btn-primary')}${go('voice-ready', 'Открыть настройки озвучки')}</div></div>`,
    asmfail: `<div class="error-note"><b>Сцены готовы, но собрать ролик не удалось.</b><p>На диске не хватило места. Все сцены, скриншот, запись экрана и озвучка сохранены: повторная сборка пройдёт на этом Mac и ничего не стоит.</p><div class="row">${go('assembling', 'Собрать ещё раз бесплатно', 'btn-primary')}</div></div>`
  }
  // Scenes of the animated video that are not all ready in this state.
  const MAKING_SCENES = {
    run: ['ok', 'ok', 'busy', 'ok', 'ok', 'wait'],
    failed: ['ok', 'ok', 'bad', 'ok', 'ok', 'wait'],
    refused: ['bad', 'ok', 'ok', 'ok', 'ok', 'ok']
  }
  const speechMark = (mode) => ({ run: badge('Создаётся', 'info'), speechfail: badge('Ошибка', 'bad'), speechno: badge('Отказ', 'bad') })[mode] || badge('Готова', 'good')
  const assemblyMark = (mode) => ({ assembling: badge('Выполняется', 'info'), asmfail: badge('Ошибка', 'bad') })[mode] || badge('Ожидает')
  const makingScene = (s, i, state, mode) => {
    const picture = state === 'ok' ? sceneArt(i) : `<span class="over">${state === 'busy' ? ring : ''}</span>`
    const maker = s.rec ? ' · запись экрана, без оплаты' : s.shot ? ' · скриншот, без оплаты' : ' · Google Veo'
    const mark = { ok: badge('Готова', 'good'), busy: badge('Создаётся', 'info'), bad: badge('Ошибка', 'bad'), wait: badge(mode === 'failed' ? 'Не начата' : 'В очереди') }[state]
    return `<div class="scene-line">${frame(picture, 72)}<div class="grow"><b>Сцена ${i + 1}</b><div class="muted">${s.see}${maker}</div></div>${mark}</div>`
  }
  const making = (mode) => {
    const rows = (siteFilm() ? null : MAKING_SCENES[mode]) || film.map(() => 'ok')
    const count = `Готово ${rows.filter((r) => r === 'ok').length} из ${rows.length} сцен`
    // Only a video that is still being made has a status beside its title.
    const [title, status] = { run: ['Создаём видео', count], assembling: ['Собираем ролик', 'Последний шаг'] }[mode] || [count, '']
    return process(4, `${MAKING_NOTES[mode] || ''}<section class="card"><div class="card-head"><h2>${title}</h2>${status ? `<span class="row muted" role="status">${ring}${status}</span>` : ''}</div>${status ? '<p class="hint">Можно уйти с этого экрана: видео останется в списке студии.</p>' : ''}<div class="rows">${film.map((s, i) => makingScene(s, i, rows[i], mode)).join('')}<div class="scene-line"><div class="grow"><b>Озвучка</b><div class="muted">Русский, Мария · ${VOICE}</div></div>${speechMark(mode)}</div><div class="scene-line"><div class="grow"><b>Субтитры и сборка</b><div class="muted">Здесь же скриншот получает движение кадра. На этом Mac, без оплаты</div></div>${assemblyMark(mode)}</div></div></section>`)
  }
  const playerInner = () => `<div class="${timer ? 'playing' : ''}" style="max-width:100%">${frame(sceneArt(at) + `<span class="sub"><span>${film[at].say}</span></span>`, 440)}</div><div class="player-bar"><button type="button" class="btn btn-quiet" data-play aria-label="${timer ? 'Пауза' : 'Смотреть'}">${icon(timer ? 'pause' : 'play')}</button><div class="length" aria-hidden="true">${film.map((s, i) => `<i class="${i <= at ? 'on' : ''}" style="flex:${s.d}"></i>`).join('')}</div><span class="muted">Сцена ${at + 1} из ${film.length}</span></div>`
  const versions = (n, before, after) => `<div class="stack"><p><b>Новая версия сцены ${n} готова.</b> Какую оставить в ролике?</p><div class="versions"><div>${frame(before, 170)}<span>Прежняя</span>${go('done', 'Вернуть прежнюю')}</div><div>${frame(after, 170)}<span>Новая ${badge('В ролике', 'info')}</span>${go('done', 'Оставить новую', 'btn-primary')}</div></div><p class="hint">Прежняя версия сохранится. Голос и субтитры в обеих одинаковые.</p></div>`
  const redoBox = (mode) => {
    if (mode === 'busy') return `<p class="row muted" role="status">${ring}Переделываем сцену 3, затем заново соберём ролик. Остальные сцены не меняются.</p>`
    if (mode === 'rec-busy') return `<p class="row muted" role="status">${ring}Собираем ролик с новым фрагментом записи. Это бесплатно, остальные сцены не меняются.</p>`
    if (mode === 'shot-busy') return `<p class="row muted" role="status">${ring}Собираем ролик с новым движением кадра. Это бесплатно, остальные сцены не меняются.</p>`
    if (mode === 'compare') return versions(3, sceneArt(2), svg(yard(false) + arch() + person(58, 104, '#6b4327', '#58a7d8', 0.66) + person(80, 98, '#3b2a24', '#f0b83f', 0.66) + person(102, 104, '#d7a04b', '#e87c9c', 0.66), 'Новая версия: трое детей под аркой'))
    if (mode === 'rec-compare') return versions(5, sceneArt(REC), page(2, 'Новая версия: выбран день в календаре', chosenDay() + cursor(2)))
    if (mode === 'shot-compare') return versions(4, sceneArt(SHOT), closerShot())
    if (mode === 'rec-edit') return `<div class="stack">${field('Что изменить в сцене 5', '<textarea class="input">Показать, как выбирают день, а не как открывается календарь</textarea>')}<div class="rec-choice">${clip(260, true)}${clipEditor(17)}</div><p class="hint">Посмотрите фрагмент перед одобрением. Видеосервис не используется, оплаты нет.</p><div class="row">${go('redo-rec-busy', 'Одобрить фрагмент и собрать', 'btn-primary')}${go('done', 'Отмена')}</div></div>`
    if (mode === 'shot-edit') return `<div class="stack">${field('Что изменить в сцене 4', '<textarea class="input">Показать карточку крупнее и медленно вести кадр вниз</textarea>')}${shotPicker()}${shotMove(true, 'Карточка «Помощь на празднике», сверху вниз')}<p class="hint">Этот скриншот вы уже одобрили. Другой сначала нужно одобрить на этапе визуалов.</p><p class="hint">Содержимое скриншота не меняется. Видеосервис не используется, оплаты нет.</p><div class="row">${go('redo-shot-busy', 'Собрать заново бесплатно', 'btn-primary')}${go('visuals', 'Одобрить другой скриншот')}${go('done', 'Отмена')}</div></div>`
    return `<div class="stack">${mode === 'failed' ? '<div class="error-note"><b>Сцену переделать не удалось.</b><p>Сервис отклонил запрос. В ролике осталась прежняя версия.</p></div>' : ''}${field('Что изменить в сцене 3', '<textarea class="input">Детей трое, движения спокойнее</textarea>', 'Слова сцены останутся прежними. Чтобы изменить их, исправьте сценарий и согласуйте его снова.')}<div class="row">${go('redo-confirm', mode === 'failed' ? 'Попробовать ещё раз…' : 'Переделать сцену…', 'btn-primary')}${go('done', 'Отмена')}</div></div>`
  }
  /** The scene being redone in this mode, or -1. */
  const redoneScene = (mode) => {
    if (!mode) return -1
    if (mode.startsWith('rec')) return REC
    return mode.startsWith('shot') ? SHOT : 2
  }
  const REDO_BUSY = ['busy', 'rec-busy', 'shot-busy']
  // What a scene is made of: the words beside its length, and the state where it is redone.
  const sceneSource = (s) => {
    if (s.rec) return { words: ' · запись экрана', redo: 'redo-rec' }
    return s.shot ? { words: ' · скриншот', redo: 'redo-shot' } : { words: '', redo: 'redo' }
  }
  const doneScene = (s, i, mode) => {
    const redone = i === redoneScene(mode)
    const { words, redo } = sceneSource(s)
    const redoButton = redone ? '' : btn('Переделать', '', REDO_BUSY.includes(mode) ? 'disabled' : `data-go="${redo}"`)
    return `<div><div class="scene-line ${redone ? 'sel' : ''}">${frame(sceneArt(i), 72)}<div class="grow"><b>Сцена ${i + 1}</b> <span class="muted">· ${s.d} с${words}</span><div class="muted">${s.see}</div></div>${btn('Смотреть', 'btn-quiet', `data-at="${i}"`)}${redoButton}</div>${redone ? `<div style="padding-top:12px">${redoBox(mode)}</div>` : ''}</div>`
  }
  const doneNote = () => `<div class="note good"><b>Видео готово и сохранено в библиотеке продукта.</b><p>${siteFilm() ? 'Видеосервис не использовался. ' : ''}Оно не опубликовано: для поста по-прежнему нужно ваше одобрение.</p></div>`
  const done = (mode, post) => {
    if (mode) at = redoneScene(mode)
    return process(4, `${mode ? '' : doneNote()}<div class="video-pair"><section class="card player" id="player">${playerInner()}</section><div class="stack">
      <section class="card"><div class="card-head"><div><h2>${siteFilm() ? 'data-na-saite.mp4' : 'prazdnik-doma.mp4'}</h2><p class="muted">${filmLength()} с · ${shape} · ${SHAPES[shape].px}</p></div>${btn('Показать файл')}</div><div class="row">${post ? go('post-video', 'Вставить в пост', 'btn-primary') : go('post-new', 'Сделать пост с видео', mode ? '' : 'btn-primary')}</div></section>
      <section class="card"><div class="card-head"><h2>Сцены</h2><span class="muted">Можно переделать одну</span></div><div class="rows">${film.map((s, i) => doneScene(s, i, mode)).join('')}</div></section></div></div>`, { post })
  }

  // ───────── Post form ─────────
  const post = (mode) => {
    const video = mode === 'video' || mode === 'new'
    const caption = mode === 'new' ? '' : 'День рождения дома может быть спокойным и для родителей. Рассказываем, как проходит день с нашей командой.'
    return `<div class="page"><div class="page-head"><h1>Посты</h1><p class="muted">VIVAA · Черновики, запланированные и отправленные материалы</p></div>${mode === 'video' ? '<div class="note good">Видео вставлено в пост. Подпись и каналы остались прежними.</div>' : ''}<section class="card stack"><h2>Новая публикация</h2><div class="quick-pair"><div class="stack">
      ${field('Подпись', `<textarea class="input" rows="6" placeholder="Что сказать в посте">${caption}</textarea>`)}
      <section class="quick-picture"><div class="row between"><span class="field-label">Изображение или видео</span><div class="segmented"><span class="seg">Карточка</span><span class="seg">Своё изображение</span><span class="seg on">Видео</span><span class="seg">Карусель</span></div></div>
      <div class="dropzone ${video ? 'filled' : ''}">${video ? `${frame(sceneArt(2) + '<span class="over" style="color:#fff">' + icon('play') + '</span>', 260)}<span>prazdnik-doma.mp4</span><span class="muted">${shape} · ${SHAPES[shape].px} · ${filmLength()} с</span>` : '<span class="muted">Видео ещё не выбрано.</span><span class="muted">Перетащите видео сюда из Finder или выберите его.</span>'}</div>
      <div class="row">${btn('Выбрать видео…')}${go(mode === 'library' ? 'post' : 'post-library', 'Из библиотеки (2)')}${go('ask-post', 'Создать видео с ИИ', 'btn-secondary', 'video')}${video ? go('post', 'Убрать из поста') : ''}</div>
      ${mode === 'library' ? `<div class="library"><a href="#post-video">${frame(sceneArt(2), 150)}<span>prazdnik-doma.mp4</span>${badge('Создано с ИИ', 'info')}</a><a href="#post-video">${frame(sceneArt(1), 150)}<span>den-s-vivaa.mp4</span>${badge('Создано с ИИ', 'info')}</a></div>` : ''}
      <p class="hint">${video ? 'Instagram опубликует видео как Reel.' : 'Создание видео откроется в студии. Этот пост сохранится, и вы вернётесь к нему с готовым роликом.'}</p></section></div>
      <div class="post-preview"><div class="row between"><b>Предпросмотр</b><span class="muted">Instagram</span></div><div class="sketch"><div class="row"><span class="avatar">V</span><b>vivaa.party</b></div>${video ? frame(sceneArt(2), 300) : '<div class="dropzone muted">Нужно изображение или видео</div>'}${caption ? `<p>${caption}</p>` : ''}</div></div></div>
      <div><h3>Куда опубликовать</h3><label class="check"><input type="checkbox" checked>Instagram · vivaa.party</label><label class="check"><input type="checkbox">Facebook · VIVAA</label><label class="check"><input type="checkbox">Threads · vivaa.party</label></div>
      <div class="row end">${video ? '' : '<span class="muted">Сначала добавьте изображение или видео.</span>'}${btn('Отмена')}${btn('Сохранить черновик', 'btn-primary', video ? '' : 'disabled')}</div></section></div>`
  }

  // ───────── Settings ─────────
  // `id` starts the names of the preview states of that service; `of` completes «Ключ …».
  const SERVICES = {
    video: {
      id: 'set', name: 'Google Veo', of: 'Google', about: '',
      steps: ['Откройте Google AI Studio и войдите в свой аккаунт Google.', 'Перейдите в раздел ключей API и создайте ключ.', 'Выберите проект и подключите к нему оплату: видео создаётся платно.', 'Скопируйте ключ и вставьте его в поле рядом.'],
      open: 'Открыть Google AI Studio',
      bad: 'Google не принял ключ. Проверьте, что он скопирован целиком и что оплата подключена.',
      loss: 'Без него можно создавать только ролики целиком из материалов сайта. Ключ озвучки и готовые ролики останутся.'
    },
    voice: {
      id: 'voice', name: VOICE, of: 'сервиса озвучки', about: 'Языки: русский, английский, испанский, украинский.',
      steps: ['Откройте сайт сервиса и войдите в свой аккаунт.', 'Подключите оплату или выберите тариф с доступом к API.', 'Создайте ключ API в настройках аккаунта.', 'Скопируйте ключ и вставьте его в поле рядом.'],
      open: 'Открыть сайт сервиса',
      bad: 'Сервис озвучки не принял ключ. Проверьте, что он скопирован целиком и даёт доступ к озвучке.',
      loss: 'Озвучка обязательна, поэтому без него нельзя создавать видео. Ключ Google и готовые ролики останутся.'
    }
  }
  const serviceRow = (s, inUse, key) => {
    const saved = key === 'ready' || key === 'remove'
    const status = { ready: badge('Ключ работает', 'good'), remove: badge('Ключ работает', 'good'), replace: badge('Ключ работает', 'good'), bad: badge('Ключ не принят', 'bad'), checking: badge('Проверяется', 'info') }[key] || badge('Нет ключа', inUse ? 'warn' : '')
    const entry = key === 'remove' ? `<p>Удалить ключ ${s.of}? ${s.loss}</p><div class="row">${go(s.id + '-key', 'Удалить ключ', 'btn-danger')}${go(s.id + '-ready', 'Отмена')}</div>`
      : saved ? `<div class="field"><span class="field-label">Ключ ${s.of}</span><span>•••••••••••• <span class="muted">Сохранён в Связке ключей</span></span></div><div class="row">${btn('Проверить ещё раз')}${go(s.id + '-replace', 'Заменить')}${go(s.id + '-remove', 'Удалить', 'btn-danger')}</div>`
      : `<div class="field"><label class="field-label" for="key-${s.id}">${key === 'replace' ? 'Новый ключ' : 'Ключ'} ${s.of}</label><div class="key-row"><input class="input ${key === 'bad' ? 'invalid' : ''}" id="key-${s.id}" type="password" autocomplete="off" placeholder="Вставьте ключ" value="${key === 'bad' || key === 'checking' ? 'example-key' : ''}" ${key === 'checking' ? 'disabled' : ''}>${key === 'checking' ? btn('Проверяем…', '', 'disabled') : go(s.id + '-checking', 'Сохранить')}</div>${key === 'bad' ? `<span class="hint bad" role="alert">${s.bad}</span>` : ''}<span class="hint">Хранится в зашифрованном виде в Связке ключей macOS, только на этом Mac. Целиком больше не показывается.</span></div>${key === 'replace' ? `<div class="row">${go(s.id + '-ready', 'Отмена')}</div>` : ''}`
    return `<div class="engine"><div class="engine-body"><div class="engine-name"><strong>${s.name}</strong>${status}</div>${s.about ? `<p class="hint">${s.about}</p>` : ''}<div class="key-pair"><div class="stack">${entry}</div><details class="how" ${saved ? '' : 'open'}><summary><b>Как получить ключ ${s.of}</b></summary><ol>${s.steps.map((x) => `<li>${x}</li>`).join('')}</ol>${btn(s.open)}</details></div></div>${inUse ? `<span class="in-use">${icon('check')}Используется</span>` : go(s.id + '-key', 'Выбрать этот сервис')}</div>`
  }
  /** The state belongs to one service; the other stays chosen with a working key, because the two are independent. */
  const settings = (kind, inUse, key) => {
    const part = (k) => (k === kind ? [inUse, key] : [true, 'ready'])
    const card = (k, title, about) => `<section class="card"><div class="card-head"><h2>${title}</h2>${part(k)[0] ? '' : badge('Сервис не выбран', 'warn')}</div><p class="hint">${about}</p><div class="rows">${serviceRow(SERVICES[k], part(k)[0], part(k)[1])}</div></section>`
    return `<div class="page"><div class="page-head"><h1>Настройки</h1><p class="muted">ИИ-движок, генерация видео, озвучка, язык, уведомления, оформление, публикация и версия</p></div>
    <section class="card"><div class="card-head"><h2>ИИ-движок</h2>${btn('Проверить снова')}</div><div class="engine"><div class="engine-body"><div class="engine-name"><strong>Codex</strong>${badge('Готово', 'good')}</div><p class="hint">Читает сайты по вашему плану, пишет сценарии и рисует визуалы.</p></div><span class="in-use">${icon('check')}Используется</span></div></section>
    ${card('video', 'Генерация видео', 'Выберите сервис, который оживляет согласованные изображения. Он работает по вашему ключу и берёт плату с вашего счёта. Перед каждым созданием приложение покажет ожидаемую цену и спросит согласие. Для ролика целиком из скриншотов и записи экрана сайта он не нужен.')}
    ${card('voice', 'Озвучка видео', 'Выберите сервис, который читает сценарий за кадром. Он не зависит от видеосервиса: у него свой ключ и своя оплата. После вашего согласия он получает текст сценария. Без него не создаётся ни одно видео.')}
    <section class="card"><h2>Речь в текст</h2><p class="hint">Модель речи находится на этом компьютере.</p></section></div>`
  }

  // ───────── States ─────────
  const PRICE = ' Цены — примеры, их нужно проверить у сервисов.'
  const KEY = ' Шаги инструкции — пример, их нужно проверить у Google.'
  const NAME = ' «' + VOICE + '», его языки, голоса и шаги инструкции — заглушки: первый сервис озвучки ещё не выбран.'
  const GUESS = ' — предположение ИИ, вы его ещё не подтвердили.'
  const ALL_OK = ['ok', 'ok', 'ok', 'ok', 'ok', 'ok', 'ok']
  const GROUPS = [
    ['Студия', 'studio', [
      ['board', 'Идеи и видео', 'Новое: кнопка «Сделать видео» у идеи и список видео, где незаконченное можно продолжить.', board],
      ['session', 'Сессия идеи', 'Новое: «Сделать видео» рядом с «Сделать пост». Идея, угол и материал сессии переходят в видео.', session]]],
    ['1. Запрос и сайт', 'studio', [
      ['ask', 'Без сайта', 'Сайт необязателен: отметьте «Сначала зайти на сайт», чтобы включить этап. Форму видео можно переключать, кадры превью перестроятся.', () => ask({})],
      ['ask-post', 'Открыто из поста', 'Тот же процесс, начатый кнопкой в форме поста.', () => ask({ post: true })],
      ['site-ask', 'Сайт и план', 'Форма выбирается до визита: окно браузера откроется под неё. Переключите форму и пройдите дальше. Содержимое сайта в превью вымышлено.', () => ask({ site: 'on' })],
      ['site-noshape', 'Форма не выбрана', 'Пока форма видео не выбрана, визит начать нельзя.', () => ask({ site: 'noshape' })],
      ['site-bad', 'Неверный адрес', 'Причина показана у поля, запуск недоступен.', () => ask({ site: 'bad' })],
      ['site-consent', 'Согласие на движок', 'Новое: до визита видно, какой ИИ прочитает страницы, включая видимое после входа. Без согласия визит не начнётся.', () => ask({ site: 'on' }), consent],
      ['site-visit', 'ИИ на сайте', 'Окно открыто в выбранной форме, идёт запись экрана. Способ записи нужно проверить до разработки.', () => visit('visit')],
      ['site-login', 'Нужен вход', 'Владелец входит сам. Ввод пароля никогда не попадает в запись и скриншоты: это требование, а не предположение.', () => visit('login')],
      ['site-resumed', 'После входа', 'ИИ продолжает с того же места. Второго согласия на движок нет.', () => visit('resumed')],
      ['site-action', 'Стоп перед отправкой', 'Перед покупкой, публикацией, удалением и отправкой формы ИИ ждёт разрешения. Обе кнопки ведут к своему итогу.', () => visit('action')],
      ['site-refused', 'Остановка: отказ', 'После отказа ИИ останавливается. Снятое сохранено, у владельца три варианта.', () => visit('refused')],
      ['site-partial', 'Остановка: сбой шага', 'Показано, какой шаг не выполнен и почему. Те же три варианта.', () => visit('partial')],
      ['site-nologin', 'Остановка: нет входа', 'Следующие шаги не выполняются, пока владелец не выберет, как продолжить.', () => visit('nologin')],
      ['site-halted', 'Остановлено вами', 'Кнопка «Остановить» и такой же экран после неё' + GUESS, () => visit('halted')],
      ['site-error', 'Сайт не открылся', 'Снять ничего не удалось, поэтому варианта «продолжить с тем, что снято» нет. Что предлагать в этом случае, ещё не решено.', () => visit('error')],
      ['site-done', 'Готово', 'Запись экрана можно посмотреть, движение в превью условное. Форма отправлена только после разрешения.', siteDone]]],
    ['2. Сценарий', 'studio', [
      ['script-busy', 'ИИ пишет', 'Ожидание сценария после визита на сайт.', () => ask({ site: 'used', mode: 'busy' })],
      ['script-error', 'Ошибка', 'Запрос и материалы с сайта сохранены, можно повторить.', () => ask({ site: 'used', mode: 'error' })],
      ['script', 'По сайту', 'Три типа сцен: оживлённые картинки, скриншот без изменений (сцена 4) и сама запись экрана (сцена 5). Выберите справа другую форму, чтобы увидеть предупреждение.', () => script({})],
      ['shape-change', 'Смена формы', 'Новое: видно, что останется от материала сайта. Можно снять заново или оставить с обрезкой. Что будет с уже готовыми картинками, сценарием и согласиями, ещё не решено.', shapeScript, shapeChange],
      ['script-partial', 'После остановки', 'В сценарии только выполненные шаги, невыполненные не выдаются за увиденное.', () => script({ partial: true })],
      ['script-nosite', 'Без сайта', 'Сценарий только по описанию: сайт не выбирали или решили писать без него.', () => script({ nosite: true })],
      ['script-novoice', 'Нет сервиса озвучки', 'Выбирать голос не из чего, но сценарий можно править и принять. То, что язык сценария тогда берётся из запроса' + GUESS, () => script({ novoice: true })],
      ['script-change', 'ИИ меняет', 'Правка по просьбе владельца.', () => script({ rewriting: true })],
      ['script-long', 'Длиннее 30 с', 'Принять нельзя, причина указана рядом с кнопкой.', () => script({ long: true })]]],
    ['3. Визуалы', 'studio', [
      ['plan', 'Откуда взять', 'ИИ, свои изображения, скриншоты и запись экрана (в конце списка). У скриншота настраивается только движение кадра. Сам этот выбор и выбор фрагмента записи' + GUESS, () => plan()],
      ['plan-person', 'Нет согласия', 'Фото человека никуда не отправляется, пока владелец не подтвердит согласие.', () => plan('person')],
      ['plan-famous', 'Известный человек', 'Отказ с объяснением прямо у описания.', () => plan('famous')],
      ['plan-nosite', 'Без сайта', 'Скриншотов и записи экрана среди источников нет. Дальше процесс такой же.', () => plan('nosite')],
      ['visuals-busy', 'Готовятся', 'Визуалы появляются по одному. Материалы с сайта уже есть.', () => visuals(['wait', 'wait', 'busy', 'queue', 'queue', 'wait', 'wait'])],
      ['visuals', 'Ждут решения', 'Ниже карточек — вся запись экрана и все скриншоты: личные данные находит и удаляет владелец.', () => visuals(WAITING)],
      ['shot-delete', 'Удаление скриншота', 'Удаляются файл и описание шага. Дополнительный вопрос перед удалением' + GUESS, () => visuals(WAITING), shotDelete],
      ['visuals-removed', 'Скриншот удалён', 'Вернуть его нельзя, сцене нужна замена.', () => visuals(['ok', 'ok', 'ok', 'ok', 'ok', 'gone', 'ok'])],
      ['rec-cut', 'Вырезать из записи', 'Новое: владелец отмечает начало и конец фрагмента с личными данными и удаляет его.', () => visuals(WAITING, -1, 'cut')],
      ['rec-cut-done', 'Фрагмент удалён', 'Остальную запись можно одобрить и использовать, на месте разреза будет скачок. Стирается ли фрагмент с компьютера, ещё не решено.', () => visuals(['ok', 'ok', 'ok', 'ok', 'ok', 'ok', 'wait'], -1, 'done')],
      ['rec-delete', 'Удаление записи', 'Можно удалить всю запись. Дополнительный вопрос перед удалением' + GUESS, () => visuals(WAITING), recDelete],
      ['rec-removed', 'Запись удалена', 'Сцене 5 нужна замена. Стирается ли файл записи с компьютера, ещё не решено.', () => visuals(['ok', 'ok', 'ok', 'ok', 'ok', 'ok', 'gone'], -1, 'gone')],
      ['visual-rec', 'Фрагмент для сцены', 'Выбор другой части записи для сцены 5. Обрезка по длине сцены' + GUESS, () => visuals(['ok', 'ok', 'ok', 'ok', 'ok', 'ok', 'wait'], 6)],
      ['visuals-crop', 'Обрезка кадра', 'Видно, что останется в кадре от картинок и от материала сайта. Какие формы Veo создаёт напрямую, нужно проверить.', cropped],
      ['visual-edit', 'Правка одного', 'Замечание касается только выбранного визуала.', () => visuals(['wait', 'ok', 'ok', 'ok', 'ok', 'ok', 'ok'], 0)],
      ['visual-redraw', 'Один перерисовывается', 'Остальные визуалы не меняются.', () => visuals(['busy', 'ok', 'ok', 'ok', 'ok', 'ok', 'ok'])],
      ['visuals-error', 'Ошибка одного', 'Удачные визуалы сохранены.', () => visuals(['ok', 'ok', 'fail', 'ok', 'ok', 'wait', 'wait'])],
      ['visuals-ok', 'Все одобрены', 'Можно переходить к согласованию.', () => visuals(ALL_OK)]]],
    ['4. Согласование', 'studio', [
      ['blocked', 'Не всё одобрено', 'Неодобренный скриншот или запись экрана блокирует создание видео.', () => approval('blocked')],
      ['approve', 'Готово к согласованию', 'Сценарий, визуалы, скриншот и запись экрана видны вместе; запись можно посмотреть, лишнее — удалить.', () => approval('ready')],
      ['approved', 'Согласовано', 'До подтверждения оплаты ни видеосервис, ни сервис озвучки ничего не получают.', () => approval('approved')],
      ['changed', 'Изменено после', 'Любая правка, в том числе удаление материала, требует нового согласования.', () => approval('changed')],
      ['noservice', 'Нет видеосервиса', 'Сервис нужен, потому что в ролике есть оживляемые сцены.', () => approval('noservice')],
      ['nokey', 'Нет ключа видео', 'Ссылка ведёт к нужному месту настроек.', () => approval('nokey')],
      ['novoice', 'Нет сервиса озвучки', 'Озвучка обязательна: видео не создаётся, даже если всё согласовано и ключ Veo работает.', () => approval('novoice')],
      ['novoicekey', 'Нет ключа озвучки', 'Сервис выбран, но ключа нет. Платная генерация видео тоже не начинается.', () => approval('novoicekey')],
      ['confirm', 'Подтверждение цены', 'Цена и получатель данных показаны отдельно для видео и для озвучки.' + PRICE + ' То, что запись экрана не уходит в видеосервис' + GUESS, () => approval('approved'), () => confirmVideo()],
      ['confirm-unknown', 'Цена видео неизвестна', 'Если оценить нельзя, это сказано прямо у нужного сервиса.' + PRICE, () => approval('approved'), () => confirmVideo('video')],
      ['confirm-unknown-voice', 'Цена озвучки неизвестна', 'То же для сервиса озвучки: цена видео при этом известна.' + PRICE, () => approval('approved'), () => confirmVideo('voice')]]],
    ['5. Видео', 'studio', [
      ['making', 'Создаётся', 'Ход виден по сценам, озвучка — отдельной строкой. Сцены из скриншота и записи готовы сразу.', () => making('run')],
      ['assembling', 'Сборка', 'Сцены, скриншот с движением кадра, запись экрана, голос и субтитры собираются на компьютере владельца.', () => making('assembling')],
      ['failed', 'Ошибка видеосервиса', 'Причина названа, готовое сохранено.', () => making('failed')],
      ['refused', 'Видеосервис отказал', 'Показана причина отказа и путь к нужному визуалу.', () => making('refused')],
      ['speech-failed', 'Ошибка озвучки', 'Оплаченные сцены сохранены, повторяется только озвучка.', () => making('speechfail')],
      ['speech-refused', 'Озвучка: отказ', 'Показана причина отказа и путь к словам сценария.', () => making('speechno')],
      ['assembly-failed', 'Ошибка сборки', 'Сборка повторяется бесплатно из готовых сцен.', () => making('asmfail')],
      ['retry', 'Повтор сцен за плату', 'Повтор только после нового подтверждения.' + PRICE, () => making('failed'), confirmRetry],
      ['speech-retry', 'Повтор озвучки за плату', 'Повтор озвучки тоже требует нового подтверждения.' + PRICE, () => making('speechfail'), confirmSpeech],
      ['done', 'Готово', 'Воспроизведение показывает условное движение, настоящего видео и звука в макете нет. В сцене 4 движется только кадр, сцена 5 — запись экрана.', () => done()],
      ['done-post', 'Готово, из поста', 'Главное действие — вставить видео в исходный пост.', () => done('', true)],
      ['redo', 'Переделать сцену', 'Замечание к одной сцене. В превью для оживлённых картинок это всегда сцена 3.', () => done('edit')],
      ['redo-confirm', 'Цена сцены', 'Отдельное подтверждение оплаты. Прежняя озвучка без новой платы' + GUESS + PRICE, () => done('edit'), redoConfirm],
      ['redo-busy', 'Сцена создаётся', 'Остальные сцены не меняются.', () => done('busy')],
      ['redo-compare', 'Выбор версии', 'Можно вернуть прежнюю версию.', () => done('compare')],
      ['redo-failed', 'Ошибка сцены', 'В ролике остаётся прежняя версия.', () => done('failed')],
      ['redo-shot', 'Переделать скриншот', 'Меняется движение кадра или берётся другой одобренный скриншот. Содержимое скриншота прежнее, оплаты нет.', () => done('shot-edit')],
      ['redo-shot-busy', 'Скриншот: сборка', 'Движение кадра добавляется на компьютере владельца, в сервис ничего не уходит.', () => done('shot-busy')],
      ['redo-shot-compare', 'Скриншот: выбор версии', 'Скриншот тот же, отличается только кадр. Прежнюю версию можно вернуть.', () => done('shot-compare')],
      ['redo-rec', 'Переделать запись', 'Для сцены из записи выбирается другой фрагмент. Он одобряется здесь же, оплаты нет.', () => done('rec-edit')],
      ['redo-rec-busy', 'Запись: сборка', 'Ролик собирается заново на компьютере владельца.', () => done('rec-busy')],
      ['redo-rec-compare', 'Запись: выбор версии', 'Прежний фрагмент можно вернуть.', () => done('rec-compare')]]],
    ['Ролик только из сайта', 'studio', [
      ['script-site', 'Сценарий', 'Новое: все сцены — скриншоты и запись экрана. Этап визуалов такой же, как у обычного ролика, здесь он пропущен.', () => script({})],
      ['approve-site', 'К согласованию', 'Видеосервис не требуется. Скриншоты и запись одобряются как обычно.', () => approval('ready')],
      ['approved-site', 'Согласовано', 'Создать видео можно без ключа видеосервиса.', () => approval('approved')],
      ['novoice-site', 'Нет ключа озвучки', 'Даже такой ролик не создаётся без озвучки.', () => approval('novoicekey')],
      ['added-site', 'Добавлена живая сцена', 'Как только появляется сцена для оживления, нужны видеосервис и ключ.', () => approval('added')],
      ['confirm-site', 'Подтверждение цены', 'Видеосервиса нет ни в цене, ни среди получателей: только озвучка.' + PRICE + ' То, что запись экрана вставляется без видеосервиса' + GUESS, () => approval('approved'), confirmSite],
      ['making-site', 'Создаётся', 'Сцены уже есть, создаётся только озвучка, затем сборка на этом Mac.', () => making('run')],
      ['done-site', 'Готово', 'Обычный результат: библиотека и пост. Кнопки «Переделать» показывают шаги на примере первого ролика.', () => done()]]],
    ['Пост', 'posts', [
      ['post', 'Кнопка в форме', 'Новое: «Создать видео с ИИ» рядом с выбором видео.', () => post('empty')],
      ['post-library', 'Из библиотеки', 'Созданный ролик лежит среди видео продукта.', () => post('library')],
      ['post-video', 'Видео вставлено', 'Возврат в исходный пост: его содержимое не потеряно.', () => post('video')],
      ['post-new', 'Новый пост с видео', 'Пост начат из готового ролика. Публикация — по прежним правилам.', () => post('new')]]],
    ['Настройки: видео', 'settings', [
      ['set-none', 'Сервис не выбран', 'Новый блок «Генерация видео». Первый сервис — Google Veo; следующие появятся такими же строками со своим ключом и инструкцией.' + KEY, () => settings('video', false)],
      ['set-key', 'Выбран, нет ключа', 'Выбор запоминается ещё до ввода ключа.' + KEY, () => settings('video', true)],
      ['set-checking', 'Проверка ключа', 'Ключ проверяется при сохранении.', () => settings('video', true, 'checking')],
      ['set-bad', 'Ключ не принят', 'Причина показана у поля.', () => settings('video', true, 'bad')],
      ['set-ready', 'Готово', 'Ключ целиком не показывается.', () => settings('video', true, 'ready')],
      ['set-replace', 'Замена ключа', 'Прежний ключ действует, пока не сохранён новый.', () => settings('video', true, 'replace')],
      ['set-remove', 'Удаление ключа', 'Удаление подтверждается на месте. Ключ озвучки не затрагивается.', () => settings('video', true, 'remove')]]],
    ['Настройки: озвучка', 'settings', [
      ['voice-none', 'Сервис не выбран', 'Новый блок «Озвучка видео», отдельный от видеосервиса.' + NAME, () => settings('voice', false)],
      ['voice-key', 'Выбран, нет ключа', 'Свой ключ и своя инструкция. Google Veo при этом остаётся настроенным.' + NAME, () => settings('voice', true)],
      ['voice-checking', 'Проверка ключа', 'Ключ проверяется при сохранении.', () => settings('voice', true, 'checking')],
      ['voice-bad', 'Ключ не принят', 'Причина показана у поля.', () => settings('voice', true, 'bad')],
      ['voice-ready', 'Готово', 'Оба сервиса готовы, видео можно создавать.' + NAME, () => settings('voice', true, 'ready')],
      ['voice-replace', 'Замена ключа', 'Прежний ключ действует, пока не сохранён новый.', () => settings('voice', true, 'replace')],
      ['voice-remove', 'Удаление ключа', 'Удаление подтверждается на месте. Ключ Google не затрагивается.', () => settings('voice', true, 'remove')]]]
  ]

  const byId = (id) => document.getElementById(id)
  function find() {
    const id = location.hash.slice(1)
    for (const group of GROUPS) {
      const state = group[2].find((s) => s[0] === id)
      if (state) return { group, state }
    }
    return { group: GROUPS[0], state: GROUPS[0][2][0] }
  }
  function stop() {
    clearInterval(timer)
    timer = null
  }
  function stopRec() {
    clearInterval(recTimer)
    recTimer = null
    recOn = -1
  }
  function render(keepScroll) {
    stop()
    stopRec()
    recs = []
    const { group, state } = find()
    shape = chosen
    film = state[0] === 'added-site' ? MIXED_SCENES : state[0].endsWith('-site') ? SITE_SCENES : SCENES
    if (at >= film.length) at = 0
    byId('rv-groups').innerHTML = GROUPS.map((g) => `<a href="#${g[2][0][0]}" class="${g === group ? 'on' : ''}">${g[0]}</a>`).join('')
    byId('rv-states').innerHTML = group[2].map((s) => `<a href="#${s[0]}" class="${s === state ? 'on' : ''}" ${s === state ? 'aria-current="true"' : ''}>${s[1]}</a>`).join('')
    byId('rv-note').textContent = state[2]
    byId('content').innerHTML = state[3]()
    byId('sheet').innerHTML = state[4] ? state[4]() : ''
    if (!keepScroll) byId('content').scrollTop = 0
    document.querySelectorAll('[data-n]').forEach((a) => a.classList.toggle('active', a.dataset.n === group[1]))
  }
  function drawPlayer() {
    const el = byId('player')
    if (el) el.innerHTML = playerInner()
  }
  function drawRecs() {
    recs.forEach((r, id) => {
      const el = byId('rec-' + id)
      if (el) el.innerHTML = recInner(id)
    })
  }
  function toggleRec(id) {
    const same = recOn === id
    stopRec()
    if (!same) {
      recOn = id
      recs[id].at = 0
      recTimer = setInterval(() => {
        recs[id].at = (recs[id].at + 1) % recs[id].steps.length
        drawRecs()
      }, 1800)
    }
    drawRecs()
  }

  document.addEventListener('click', (event) => {
    const el = event.target.closest('button, [data-go]')
    if (!el) return
    const d = el.dataset
    if (d.target) target = Number(d.target)
    if (d.remove && Number(d.remove) !== USED) removed.add(Number(d.remove))
    if (d.shape) chosen = d.shape
    if (d.cap) captured = d.cap
    if (d.go) {
      if (location.hash === '#' + d.go) render(true)
      else location.hash = d.go
    } else if (d.shape) {
      render(true)
    } else if ('source' in d) {
      Array.from(el.parentElement.children).forEach((s) => s.classList.toggle('on', s === el))
    } else if (d.rec) {
      toggleRec(Number(d.rec))
    } else if ('play' in d) {
      if (timer) stop()
      else timer = setInterval(() => { at = (at + 1) % film.length; drawPlayer() }, 2600)
      drawPlayer()
    } else if (d.at) {
      at = Number(d.at)
      drawPlayer()
    } else if (el.id === 'rv-theme') {
      const dark = document.documentElement.dataset.theme !== 'graphite'
      document.documentElement.dataset.theme = dark ? 'graphite' : 'daylight'
      el.textContent = dark ? 'Светлая тема' : 'Тёмная тема'
    }
  })
  window.addEventListener('hashchange', () => render(false))
  render(false)
})()
