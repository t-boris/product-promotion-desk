// What a press does on a stranger's website, as far as its control says (REQ-012): whether it buys, publishes, deletes or submits something, so that the
// owner is asked before it. The application decides this from the control itself, whatever the AI says about it. When in doubt it asks: a question too
// many costs the owner a press, a press too many can cost them money.

export type ConsequenceKind = 'buy' | 'publish' | 'delete' | 'submit'

/** What the page says about a control, read at the moment of the press. */
export interface ControlFacts {
  /** As in the snapshot: "button", "link", "input:submit", "menuitem", "option", "checkbox"... */
  role: string
  /** Its visible text and its label for a screen reader: they may differ, and either counts. */
  names: string[]
  /** What the page's own code calls it; read only when it has no name. */
  hint: string
  /** Pressing it submits its form. */
  submits: boolean
  /** The form around it: none, one that only searches or filters, or any other. */
  form: 'none' | 'search' | 'other'
  /** Where a real link leads; null for everything else, also for a link that leads nowhere and is a button in truth. */
  href: string | null
}

/** Taken out before the words are looked for: they hold one of the words and do nothing of the kind. */
const HARMLESS = [
  // English
  'orders?\\s+(?:history|status|details|summary|numbers?|tracking|by)', '(?:sort|order)\\s+by', '(?:my|your|past|recent|previous|all|track(?:\\s+(?:my|your|an))?)\\s+orders?', 'how\\s+to\\s+(?:order|book|pay|apply|buy|reserve)',
  '(?:blog|next|previous|latest|recent|related|popular|older|newer|read|view|see|open|show|hide|full)\\s+(?:the\\s+|all\\s+|more\\s+|full\\s+)*(?:posts?|comments?|repl(?:y|ies)|orders?|bookings?|books?)',
  'posts?\\s+(?:details|date|office|by)', 'books?\\s+(?:cover|club|details|preview|reviews?|list)', '(?:apply|remove|clear|reset|delete|save|cancel)\\s+(?:all\\s+|the\\s+|this\\s+)?(?:filters?|selections?|search|dates?)', 'share\\s+(?:price|prices)',
  'cookies?', 'pay\\s+(?:in\\s+store|later\\s+info)', '(?:exit|leave)\\s+full\\s*-?\\s*screen', 'save\\s+(?:up\\s+to\\s+)?\\p{Sc}?\\d+\\s*%?', 'send\\s+to\\s+back',
  // Russian
  '(?:истори\\p{L}+|статус\\p{L}*|детал\\p{L}+|номер\\p{L}*|мои|все|посмотреть|показать|открыть)\\s+(?:\\p{L}+\\s+)?(?:заказ\\p{L}*|запис\\p{L}*|брон\\p{L}*)', 'как\\s+(?:заказать|оплатить|записаться|купить|забронировать)', '(?:применить|сбросить|удалить|сохранить|отменить)\\s+(?:все\\s+)?(?:фильтр\\p{L}*|выбор)', 'выйти\\s+из\\s+полноэкранн\\p{L}+(?:\\s+режим\\p{L}*)?',
  // Spanish
  '(?:historial|estado|detalles|mis|ver)\\s+(?:de\\s+(?:los\\s+)?)?(?:pedidos?|reservas?|compras?)', 'c[oó]mo\\s+(?:comprar|pagar|reservar|pedir)', '(?:aplicar|quitar|borrar|guardar)\\s+(?:los\\s+)?filtros?', 'ordenar\\s+por', 'salir\\s+de\\s+pantalla\\s+completa',
  // Ukrainian
  '(?:історі\\p{L}+|статус\\p{L}*|детал\\p{L}+|мої|переглянути|показати)\\s+(?:\\p{L}+\\s+)?(?:замовлен\\p{L}*|запис\\p{L}*|бронюван\\p{L}*)', 'як\\s+(?:замовити|оплатити|записатися|купити)', '(?:застосувати|скинути|видалити)\\s+(?:усі\\s+)?фільтр\\p{L}*'
]

const WORDS: Record<ConsequenceKind, string[]> = {
  delete: [
    'delete', 'remove', 'erase', 'deactivate', 'close\\s+(?:my\\s+|your\\s+|the\\s+)?account', 'cancel\\s+(?:\\p{L}+\\s+)?(?:order|booking|reservation|appointment|subscription|membership|plan|visit)', 'terminate',
    'удалить', 'удалите', 'стереть', 'деактивировать', 'закрыть\\s+(?:аккаунт|сч[её]т)', '(?:отменить|отмена)\\s+(?:\\p{L}+\\s+)?(?:заказ\\p{L}*|запис\\p{L}*|брон\\p{L}*|подписк\\p{L}*|визит\\p{L}*)',
    'eliminar', 'borrar', 'desactivar', 'cerrar\\s+(?:mi\\s+|la\\s+)?cuenta', '(?:cancelar|anular)\\s+(?:\\p{L}+\\s+)?(?:pedido|reserva|cita|suscripci[oó]n|plan)',
    'видалити', 'видаліть', 'стерти', 'деактивувати', '(?:скасувати|відмінити)\\s+(?:\\p{L}+\\s+)?(?:замовлен\\p{L}*|запис\\p{L}*|бронюван\\p{L}*|підписк\\p{L}*)',
    'löschen', 'entfernen', 'supprimer'
  ],
  buy: [
    'buy', 'purchase', 'pay', 'order', 'check\\s*-?\\s*out', 'book', 'reserve', 'donate', 'rent', 'add\\s+to\\s+(?:my\\s+|your\\s+|the\\s+)?(?:cart|basket|bag)', 'upgrade', '(?:start|begin|get|try)\\s+(?:\\p{L}+\\s+)?(?:free\\s+)?trial', 'schedule\\s+(?:now|an?\\s+\\p{L}+)', 'complete\\s+(?:order|purchase|booking|payment)', 'tip',
    'купить', 'купите', 'оплатить', 'оплатите', 'заплатить', 'заказать', 'закажите', '^заказ$', 'забронировать', 'забронируйте', 'бронировать', 'арендовать', 'оформить', 'оформление\\s+заказа', '(?:добавить\\s+)?в\\s+корзину', 'записаться', 'запишитесь', 'пожертвовать', 'приобрести',
    'comprar', 'compra\\s+ahora', 'compre', 'pagar', 'pague', 'pedir', 'ordenar', 'reservar', 'reserva\\s+(?:ahora|ya|tu|una|cita)', 'reserve', '(?:añadir|agregar)\\s+al\\s+carrito', 'donar', 'contratar', 'alquilar', 'finalizar\\s+(?:la\\s+)?(?:compra|pedido)', 'agendar', '(?:pedir|agenda|agende)\\s+(?:una\\s+)?cita',
    'купити', 'оплатити', 'сплатити', 'замовити', 'замовте', 'забронювати', 'бронювати', 'орендувати', 'оформити', '(?:додати\\s+)?(?:до|у|в)\\s+кошик\\p{L}*', 'записатися', 'запишіться', 'придбати', 'пожертвувати',
    'kaufen', 'bezahlen', 'bestellen', 'buchen', 'in\\s+den\\s+warenkorb', 'acheter', 'payer', 'commander', 'réserver', 'ajouter\\s+au\\s+panier'
  ],
  publish: [
    'publish', 'post', 'send', 'share', 'comment', 'reply', 'tweet', 'repost', '(?:leave|write|add)\\s+(?:a\\s+|your\\s+)?(?:review|comment|reply)', 'broadcast',
    'опубликовать', 'опубликуйте', 'разместить', 'отправить', 'отправьте', 'отправка', 'послать', 'поделиться', 'комментировать', 'ответить', '(?:оставить|написать|добавить)\\s+(?:\\p{L}+\\s+)?(?:отзыв|комментарий|заявку|ответ|сообщение)',
    'publicar', 'enviar', 'env[ií]e', 'compartir', 'comentar', 'responder', '(?:dejar|escribir)\\s+(?:un[ao]?\\s+)?(?:comentario|reseña|opini[oó]n)',
    'опублікувати', 'розмістити', 'надіслати', 'надішліть', 'відправити', 'відправте', 'поділитися', 'поширити', 'коментувати', 'відповісти', '(?:залишити|написати|додати)\\s+(?:\\p{L}+\\s+)?(?:відгук|коментар|заявку)',
    'senden', 'absenden', 'veröffentlichen', 'teilen', 'envoyer', 'publier', 'partager'
  ],
  submit: [
    'submit', 'subscribe', 'unsubscribe', 'sign\\s*-?\\s*up', 'register', 'enrol{1,2}', 'join', 'create\\s+(?:an?\\s+|my\\s+|your\\s+|new\\s+)*account', 'confirm', 'apply', 'request', 'agree\\s+and\\s+\\p{L}+', 'i\\s+agree', 'save', 'follow', 'unfollow', 'vote', 'claim', 'redeem', 'activate', 'finish', 'log\\s*-?\\s*out', 'sign\\s*-?\\s*out', 'log\\s*-?\\s*off', 'invite', 'authori[sz]e', 'transfer', 'withdraw',
    'подписаться', 'подпишитесь', 'отписаться', 'зарегистрироваться', 'зарегистрируйтесь', '^регистрация$', 'создать\\s+(?:\\p{L}+\\s+)?(?:аккаунт|профиль|кабинет)', 'подтвердить', 'подтвердите', 'подтверждаю', 'подать\\s+\\p{L}+', 'применить', 'запросить', 'сохранить', 'вступить', 'присоединиться', 'проголосовать', 'голосовать', 'активировать', 'завершить', 'согласен', 'согласна', 'принять\\s+условия', 'выйти', '^выход$', 'получить\\s+(?:\\p{L}+\\s+)?(?:скидку|консультацию|доступ)', 'заказать\\s+звонок', 'перевести', 'пригласить',
    'suscribirse', 'suscribirme', 'suscr[ií]bete', 'reg[ií]strate', 'registrarse', 'registrarme', 'crear\\s+(?:una\\s+|mi\\s+)?cuenta', 'confirmar', 'aplicar', 'solicitar', 'guardar', 'unirse', '[uú]nete', 'seguir', 'votar', 'acepto', 'aceptar\\s+(?:y\\s+\\p{L}+|t[eé]rminos)', 'cerrar\\s+sesi[oó]n', 'darse\\s+de\\s+baja', 'activar', 'salir',
    'підписатися', 'підпишіться', 'відписатися', 'зареєструватися', 'зареєструйтесь', '^реєстрація$', 'створити\\s+(?:\\p{L}+\\s+)?(?:акаунт|обліковий\\s+запис|профіль)', 'підтвердити', 'підтверджую', 'подати\\s+\\p{L}+', 'застосувати', 'запросити', 'зберегти', 'приєднатися', 'проголосувати', 'активувати', 'завершити', 'погоджуюся', 'вийти', '^вихід$',
    'abmelden', 'anmelden', 'registrieren', 'bestätigen', 'abonnieren', 's.inscrire', 'confirmer', 'se\\s+déconnecter'
  ]
}

const alone = (words: string[]): string => words.map((word) => (word.startsWith('^') ? word.replace(/^\^|\$$/g, '') : word)).join('|')
const whole = (words: string[]): RegExp => new RegExp(`(?<![\\p{L}\\p{N}])(?:${words.filter((word) => !word.startsWith('^')).join('|')})(?![\\p{L}\\p{N}])`, 'iu')
const only = (words: string[]): RegExp => new RegExp(`^(?:${words.map((word) => word.replace(/^\^|\$$/g, '')).join('|')})$`, 'iu')
/** An order to do it: the name begins with the word and is short. What a link is called, or an item of a list, counts only so. */
const order = (words: string[]): RegExp => new RegExp(`^(?:${alone(words)})(?:\\s+[\\p{L}\\p{N}]+){0,3}$`, 'iu')

const HARMLESS_PHRASE = new RegExp(`(?<![\\p{L}\\p{N}])(?:${HARMLESS.join('|')})(?![\\p{L}\\p{N}])`, 'giu')
const KINDS = ['delete', 'buy', 'publish', 'submit'] as const
const RULES = KINDS.map((kind) => ({ kind, whole: whole(WORDS[kind]), only: only(WORDS[kind].filter((word) => word.startsWith('^'))), order: order(WORDS[kind]) }))
/** The two that count for a link whatever else its name says: following it ends something. */
const ENDS_SOMETHING = /(?<![\p{L}\p{N}])(?:log\s*-?\s*out|sign\s*-?\s*out|log\s*-?\s*off|unsubscribe|delete|выйти|отписаться|удалить|cerrar\s+sesi[oó]n|eliminar|вийти|відписатися|видалити)(?![\p{L}\p{N}])/iu

/** Buttons of a form that only help to fill it. */
const HELPS_TO_FILL = new RegExp(
  '^(?:' +
    [
      '[\\d\\s:.,/+–-]*(?:am|pm|a\\.?m\\.?|p\\.?m\\.?)?', '[×✕✖+−–<>‹›«»…-]+',
      '(?:close|cancel|back|next|previous|prev|show|hide|choose|select|pick|open|clear|reset|edit|change|more|less|today|tomorrow|calendar|menu|increase|decrease|plus|minus|toggle|expand|collapse|view|see|details|help|info)(?:\\s+[\\p{L}\\p{N}]+){0,3}',
      '(?:закрыть|отмена|назад|далее|вперед|вперёд|показать|скрыть|выбрать|выберите|открыть|очистить|сбросить|изменить|ещ[её]|сегодня|завтра|календарь|меню|подробнее|следующий|предыдущий)(?:\\s+[\\p{L}\\p{N}]+){0,3}',
      '(?:cerrar|cancelar|atr[aá]s|siguiente|anterior|mostrar|ocultar|elegir|seleccionar|abrir|limpiar|cambiar|m[aá]s|hoy|mañana|calendario|men[uú])(?:\\s+[\\p{L}\\p{N}]+){0,3}',
      '(?:закрити|скасувати|назад|далі|показати|приховати|вибрати|обрати|оберіть|відкрити|очистити|змінити|ще|сьогодні|завтра|календар|меню|наступний|попередній)(?:\\s+[\\p{L}\\p{N}]+){0,3}',
      // A day or a month in a calendar.
      '(?:\\p{L}+\\s+)?\\d{1,2}(?:\\s+\\p{L}+)?(?:\\s+\\d{4})?', '(?:(?:mon|tues|wednes|thurs|fri|satur|sun)day|(?:january|february|march|april|may|june|july|august|september|october|november|december)).*'
    ].join('|') +
    ')$',
  'iu'
)

/** The words of a name, as they are compared: small letters, no signs, one space. */
const plain = (name: string): string =>
  name
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\p{Sc}%\s'’-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()

/** What the name of a control says it does; `strict` for a link or an item of a list: only a short order counts. */
export function nameMeans(name: string, strict = false): ConsequenceKind | null {
  const words = plain(name).replace(HARMLESS_PHRASE, ' ').replace(/\s+/g, ' ').trim()
  if (words === '') return null
  for (const rule of RULES) {
    if (rule.only.test(words)) return rule.kind
    if (strict ? rule.order.test(words) : rule.whole.test(words)) return rule.kind
  }
  return null
}

/** What opening an address does, when the address itself is a deed (`/logout`, `/cart/add`, `?action=delete`); null for a page. */
export function addressMeans(address: string): ConsequenceKind | null {
  let url: URL
  try {
    url = new URL(address)
  } catch {
    return null
  }
  const parts = url.pathname.split('/').filter((part) => part !== '')
  const last = parts.slice(-2).map((part) => part.toLowerCase().replace(/\.(?:php|aspx?|html?|jsp|do)$/, ''))
  const deeds = [...last, ...[...url.searchParams].flatMap(([key, value]) => (/^(?:action|do|op|act|cmd|command|task|method)$/i.test(key) ? [value.toLowerCase()] : /^(?:|1|true|yes|\d+)$/i.test(value) ? [key.toLowerCase()] : []))]
  const is = (pattern: RegExp): boolean => deeds.some((deed) => pattern.test(deed))
  if (is(/^(?:delete|remove|destroy|erase|deactivate|cancel)(?:[-_]?(?:account|profile|user|item|product|order|booking|reservation|appointment|subscription|post|comment|review|address|card))?$/)) return 'delete'
  if (is(/^(?:add[-_]?to[-_]?(?:cart|basket|bag)|buy[-_]?now|place[-_]?order|purchase)$/) || /\/(?:cart|basket)\/add(?:\/|$)/i.test(url.pathname)) return 'buy'
  if (is(/^(?:log[-_]?out|sign[-_]?out|log[-_]?off|sign[-_]?off|unsubscribe|subscribe|confirm|unfollow|follow|vote)$/)) return 'submit'
  return null
}

const TEXT_FIELD = /^(?:textarea|textbox|searchbox|input:(?:text|search|url|email|tel|number|password))$/
const LISTED = /^(?:option|tab|checkbox|radio|combobox|select|switch|input:(?:checkbox|radio|date|time|datetime-local|month|week|range|color))$/

/** What following a link does: ending something counts whatever else its name says, then the address itself, then the name. */
function linkMeans(href: string, names: string[], said: ConsequenceKind | null): ConsequenceKind | null {
  if (names.some((name) => ENDS_SOMETHING.test(plain(name).replace(HARMLESS_PHRASE, ' ')))) return said ?? 'submit'
  return addressMeans(href) ?? said
}

/** What a button does whose name says nothing of it: it sends its form, unless it only helps to fill it. */
function buttonMeans(control: ControlFacts, names: string[]): ConsequenceKind | null {
  if (control.submits) return 'submit'
  // Without a name, what the page's code calls it is all there is ("btn-checkout").
  if (names.length === 0) return nameMeans(control.hint.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' '))
  if (control.form !== 'other') return null
  return names.every((name) => HELPS_TO_FILL.test(plain(name))) ? null : 'submit'
}

/** What pressing the control does that the owner must allow; null when it is only a look, a step in a calendar, a search or a way to another page. */
export function pressMeans(control: ControlFacts): ConsequenceKind | null {
  if (TEXT_FIELD.test(control.role)) return null
  const names = control.names.filter((name) => plain(name) !== '')
  const strict = control.href !== null || LISTED.test(control.role)
  const said = names.map((name) => nameMeans(name, strict)).find((kind) => kind !== null) ?? null
  if (control.href !== null) return linkMeans(control.href, names, said)
  if (LISTED.test(control.role)) return said
  if (control.form === 'search') return said === 'delete' || said === 'buy' ? said : null
  return said ?? buttonMeans(control, names)
}
