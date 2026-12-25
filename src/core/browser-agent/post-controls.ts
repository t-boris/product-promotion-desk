// What a control of the page does, told by its name and role: whether it publishes, goes on to the next step, closes the form, declines an offer,
// opens a file chooser, or changes something nobody approved (the profile, the settings of the post, the account itself).

const SUBMIT_VERBS = ['post', 'reply', 'comment', 'submit', 'publish', 'save', 'send', 'add', 'answer', 'write', 'leave', 'share', 'отправить', 'опубликовать', 'ответить', 'комментировать', 'сохранить', 'добавить', 'оставить', 'написать', 'поделиться']
const SUBMIT_NOUNS = ['comment', 'reply', 'post', 'answer', 'response', 'message', 'thread', 'topic', 'комментарий', 'ответ', 'пост', 'сообщение', 'тему']
const SUBMIT_FILLER = ['a', 'an', 'your', 'the', 'new']

/**
 * Whether the name of a control is that of one that publishes what was typed into a form: a verb of publishing, alone or with what it
 * publishes ("Post", "Reply", "Comment", "Add a comment", "Submit post", "Save", "Опубликовать"). It is the whole name that counts, so a
 * control that only mentions one ("Report comment", "Delete reply", "Comment as u/someone") is not one. The approved content is typed
 * into a form and a control is pressed on the AI's word: this keeps that control from being any element of the page.
 */
export function looksLikeSubmit(name: string): boolean {
  const words = name
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((w) => w !== '')
  const [verb, ...rest] = words
  if (!verb || words.length > 4 || !SUBMIT_VERBS.includes(verb)) return false
  const nouns = rest.filter((w) => !SUBMIT_FILLER.includes(w))
  return nouns.length <= 1 && nouns.every((w) => SUBMIT_NOUNS.includes(w))
}

const PROGRESS_VERBS = ['next', 'continue', 'далее', 'дальше', 'продолжить']
const PROGRESS_FILLER = ['step', 'шаг']

/**
 * Whether the name of a control is one that only goes on to the next step of a form that is being filled (Instagram's "Next" after a
 * picture was chosen, a "Continue"): the whole name counts, so "Next post", "Continue reading" and "Next page of comments" are not. Once a
 * picture is in the form, these are the only controls a post mission clicks: anything else could be the one that publishes under a name
 * nobody has listed, and what is not recognised is left to the owner.
 */
export function looksLikeProgress(name: string): boolean {
  const words = name
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((w) => w !== '')
  const [verb, ...rest] = words
  return verb !== undefined && PROGRESS_VERBS.includes(verb) && words.length <= 2 && rest.every((w) => PROGRESS_FILLER.includes(w))
}

/**
 * Why a control is not one browser_submit may press as `next_ref`, in words for the AI; null when it may. The approved content is in the form when
 * it is pressed, so it must be a step forward and nothing that could publish: a button whose whole name is Next or Continue (`looksLikeProgress`), not
 * named like a control that publishes, and not a submit button of a form (a control the page marks as a native submit counts as one that publishes, as
 * in DEC-051). A link is not one: it leads to another page, where the typed content is not.
 */
export function nextControlProblem(control: { role: string; name: string; submits?: boolean }): string | null {
  const name = control.name.replace(/\s+/g, ' ').trim()
  if (!/^(?:button|input:button)$/.test(control.role) || control.submits === true || !looksLikeProgress(name) || looksLikeSubmit(name)) {
    return `"${name || 'that control'}" (${control.role}) is not a control that only goes on to the next step of the form: next_ref is a button named Next or Continue that does not publish (not a submit button of the form, not a link).`
  }
  return null
}

/**
 * Whether a control closes or discards a form, by its whole name: Close, Discard (a post, a draft, the changes), the × of a dialog, and its Russian
 * word. A post mission presses it while a form holds text only to clear a composer an earlier attempt left open (content this mission did not put
 * there): a discard publishes nothing. Only a button that does not submit its form: a link of that name leads somewhere.
 */
const CLOSES_FORM = /^(?:close|discard(?:\s+(?:post|draft|changes))?|[×✕✖]|закрыть)$/iu
export function closesForm(control: { role: string; name: string; submits?: boolean }): boolean {
  return /^(?:button|input:button)$/.test(control.role) && control.submits !== true && CLOSES_FORM.test(control.name.replace(/\s+/g, ' ').trim())
}

/**
 * The words that only decline what a site offers to add to a post or change about it, after the press that published: Facebook held an approved post
 * behind "Add button" / "Not now" until the offer was answered (live, 2026-12-04). The whole name counts, and only these words (the owner's decision of
 * 2026-12-04): a name that says more ("Not now, post later"), a sign (×) and anything that adds, changes, publishes again or signs out is not one.
 */
// "Cancel" is not one: after the press a site may show it to stop the upload of the approved post, and pressing it would keep the post from going out.
const DECLINES_OFFER = /^(?:not now|skip|no,? thanks|maybe later|не сейчас|пропустить|нет,? спасибо)$/iu
/** What an offer itself does. Kept apart from the list above, so that a word added to the list later cannot let one of these through. */
const OFFER_ACTION = /(?<![\p{L}\p{N}])(?:add|boost|edit|share|publish|post|добавить|продвигать|продвинуть|редактировать|изменить|поделиться|опубликовать)(?![\p{L}\p{N}])/iu

/** What the AI is told about the one press after the press that published: the brief, the toolbox's instructions and the answer of browser_submit say it. */
export const DECLINE_OFFER_RULE =
  'After browser_submit pressed the control that publishes, if the site covers the page with an offer to add something to the post (a button, a boost) with a choice like Not now or Skip, press that Not now or Skip once with browser_click: it declines the offer, and the post goes out as approved. Press nothing else.'

/**
 * Whether a control only declines an offer of the site (Not now, Skip, No thanks, Maybe later; Не сейчас, Пропустить, Нет, спасибо), by its whole
 * name with the spacing folded: a button that does not submit a form. A link leads somewhere, and a control named like one that publishes, or one that
 * names what an offer does (Add, Boost, Edit, Share, Publish, Post), is never one.
 */
export function declinesOffer(control: { role: string; name: string; submits?: boolean }): boolean {
  const name = control.name.replace(/\s+/g, ' ').trim()
  return /^(?:button|input:button)$/.test(control.role) && control.submits !== true && DECLINES_OFFER.test(name) && !looksLikeSubmit(name) && !OFFER_ACTION.test(name)
}

/**
 * Whether a click on this control would open the system's file chooser: a file input itself, or a button or link whose whole name says it
 * picks a file or a picture from the computer ("Select from computer", "Choose files", "Upload a photo"). A chooser is a window of the
 * operating system that nobody answers and that holds the browser until a person does, so a post mission never clicks one: the picture
 * goes into the file input by browser_attach, which needs no chooser.
 */
const FILE_CHOOSER_NAME = new RegExp(
  [
    // select / choose / browse / upload / pick / add, then what, then where from: "Select files", "Upload a photo", "Select photos and videos from your device"
    '^(?:select|choose|browse|upload|pick|add)(?:\\s+(?:a|an|the|your|some))?\\s+(?:files?|photos?|pictures?|images?|videos?|media)(?:(?:\\s+(?:and|or)\\s+|\\s*/\\s*)(?:files?|photos?|pictures?|images?|videos?))?(?:\\s+(?:from|on)\\s+(?:your\\s+|the\\s+|this\\s+)?(?:computer|device|mac|desktop|pc))?$',
    // "Select from computer", "Upload from your device", "Browse"
    '^(?:browse|upload)(?:\\s+(?:from|on)\\s+(?:your\\s+|the\\s+|this\\s+)?(?:computer|device|mac|desktop|pc))?$',
    '^(?:select|choose|pick)\\s+(?:from|on)\\s+(?:your\\s+|the\\s+|this\\s+)?(?:computer|device|mac|desktop|pc)$',
    '^(?:выбрать|загрузить|добавить)\\s+(?:файлы?|фото|изображение|картинку|видео)(?:\\s+(?:с|на)\\s+(?:компьютер[ае]?|устройств[ае]))?$',
    '^(?:выбрать|загрузить)\\s+(?:с|на)\\s+(?:компьютер[ае]?|устройств[ае])$'
  ].join('|'),
  'i'
)

export function opensFileChooser(control: { role: string; name: string }): boolean {
  if (control.role === 'input:file') return true
  return /^(?:button|link|input:button|menuitem)$/.test(control.role) && FILE_CHOOSER_NAME.test(control.name.replace(/\s+/g, ' ').trim())
}

/**
 * What changes or shows the account's own profile (DEC-035): editing it, the profile or cover photo, an avatar, the bio, the name, the
 * username, the phone number or e-mail, the password, the birthday, the settings. A post mission publishes the approved content and does
 * nothing to the account itself, so none of these is pressed, chosen or given a file. Phrases, not single words, where a single word
 * would also name a control of the post ("Add photo", "Name"): whole words, English and Russian.
 */
const PROFILE_PHRASES = [
  'edit\\s+(?:your\\s+)?(?:profile|bio|name|username|intro|details|about|page|public\\s+details)',
  '(?:change|update|add|replace|set|new|remove)\\s+(?:your\\s+|a\\s+|the\\s+|new\\s+|current\\s+)*(?:profile|avatar|bio|display\\s+name|username|phone|e\\s?mail|birthday|gender|pronouns|password|name)',
  'profile\\s*(?:photos?|pictures?|pics?|images?|img|avatars?|settings|info|information)', '(?:photo|picture|pic|image)s?\\s+profile', 'user\\s*pics?', 'pfp', 'cover\\s+(?:photo|picture|image)', 'avatar', 'bio', 'user\\s*name', 'display\\s+name', 'phone(?:\\s+number)?', 'birthday', 'gender', 'pronouns', 'password',
  'personal\\s+(?:info|information|details)', '(?:account\\s+)?settings',
  'редактир\\p{L}*\\s+профил\\p{L}*', 'профил\\p{L}*\\s+(?:фото|настройк\\p{L}*)', 'фото\\s+профил\\p{L}*',
  '(?:измен\\p{L}*|обнов\\p{L}*|добав\\p{L}*|удал\\p{L}*)\\s+(?:ваш\\p{L}*\\s+|свое\\p{L}*\\s+|нов\\p{L}*\\s+|текущ\\p{L}*\\s+)*профил\\p{L}*',
  '(?:измен\\p{L}*|смен\\p{L}*|обнов\\p{L}*|добав\\p{L}*|удал\\p{L}*)\\s+(?:ваш\\p{L}*\\s+|свое\\p{L}*\\s+|нов\\p{L}*\\s+|текущ\\p{L}*\\s+)*(?:аватар\\p{L}*|био\\p{L}*|имя|телефон\\p{L}*|парол\\p{L}*|номер\\s+телефона)',
  // Other languages of the sites (Spanish, Portuguese, Italian, German, French, Ukrainian): the profile, its photo, the user name, the password, the settings.
  '(?:editar|cambiar|modificar|actualizar|modifica|cambia|aggiorna|modifier|changer|mettre\\s+à\\s+jour|bearbeiten|ändern|редагувати|змінити|оновити)\\s+(?:(?:el|la|tu|tus|su|seu|sua|o|a|il|la|le|mon|ma|votre|ton|dein|deine|dein|ваш\\p{L}*)\\s+)*(?:perfil|profilo|profil|профіл\\p{L}*|foto\\s+(?:de(?:l)?\\s+)?perfil|foto\\s+do\\s+perfil|foto\\s+del\\s+profilo|photo\\s+de\\s+profil|profilbild)',
  'foto\\s+(?:de(?:l)?|do)\\s+perfil', 'foto\\s+del\\s+profilo', 'photo\\s+de\\s+profil', 'profilbild(?:er|ern|es|s|e)?', 'profil\\s+(?:bearbeiten|ändern)', 'imagen\\s+de\\s+perfil', 'imagem\\s+do\\s+perfil', 'immagine\\s+del\\s+profilo',
  'nombre\\s+de\\s+usuario', 'nome\\s+(?:de\\s+)?utente', 'nome\\s+de\\s+usu[aá]rio', 'benutzername', 'nom\\s+d[\'’]utilisateur', 'contrase[nñ]a', 'senha', 'passwort', 'mot\\s+de\\s+passe', 'configuraci[oó]n', 'configura[cç][oõ]es', 'impostazioni', 'einstellungen', 'param[eè]tres',
  'biograf[ií]a', 'biografie', 'biographie', 'пароль', 'налаштуван\\p{L}*', 'ім[\'’]я\\s+користувач\\p{L}*', 'біографі\\p{L}*', 'фото\\s+профіл\\p{L}*', 'зображен\\p{L}*\\s+профил\\p{L}*', 'изображен\\p{L}*\\s+профил\\p{L}*',
  'аватар\\p{L}*', 'био(?:графи\\p{L}*)?', 'имя\\s+пользовател\\p{L}*', 'номер\\s+телефона', 'телефон', 'парол\\p{L}*', 'настройк\\p{L}*', '(?:день|дата)\\s+рождения'
]
const PROFILE_WORDS = new RegExp(`(?<![\\p{L}\\p{N}])(?:${PROFILE_PHRASES.join('|')})(?![\\p{L}\\p{N}])`, 'iu')

/** Whether a name (of a control, or what stands around a file input) is about the account's own profile: a post mission neither presses it nor gives it a file. */
export function changesProfile(text: string): boolean {
  // The name of an input is often written the way code is (profile_pic, profile-photo, profile.photo, profilePhoto): the words are read apart before they are matched.
  return PROFILE_WORDS.test(text.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_\-.:/]+/g, ' '))
}

/**
 * Controls whose press does something to the account that no approved content asked for: joining or leaving a community, following,
 * voting, blocking, deleting, reporting, muting, signing out, and granting a site access to the account (OAuth "Allow", "Authorize"),
 * and changing the profile (`changesProfile`). The
 * words are the English ones and their Russian translations; a stem catches the state forms ("Joined", "Following" are buttons that undo
 * what they say). Matched on whole words, so "Followers" and "Reportage" are not caught.
 */
const NEVER_CLICKED = new RegExp(
  '(?<![\\p{L}\\p{N}])(?:' +
    [
      'join(?:ed|s)?', 'follow(?:ing|ed)?', 'unfollow(?:ing|ed)?', 'subscribe(?:d)?', 'subscribed', 'unsubscribe', 'vote(?:d|s)?', 'upvote(?:d|s)?', 'downvote(?:d|s)?', 'block(?:ed)?', 'unblock', 'mute(?:d)?',
      'delete(?:d)?', 'remove(?:d)?', 'report(?:ed)?', 'flag(?:ged)?', 'ban(?:ned)?', 'allow', 'authori[sz]e', 'grant', 'log\\s*out', 'sign\\s*out', 'logout', 'signout',
      'вступи\\p{L}*', 'присоедин\\p{L}*', 'подпис\\p{L}*', 'отпис\\p{L}*', 'проголос\\p{L}*', 'голосов\\p{L}*', 'заблокир\\p{L}*', 'удал\\p{L}*', 'пожалов\\p{L}*', 'жалоб\\p{L}*', 'разреш\\p{L}*', 'авториз\\p{L}*', 'выйти', 'замьют\\p{L}*'
    ].join('|') +
    ')(?![\\p{L}\\p{N}])',
  'iu'
)

/** Whether the name of a control says it does something other than publish the approved content (see NEVER_CLICKED): a post mission clicks none of them. */
export function neverClicked(name: string): boolean {
  return NEVER_CLICKED.test(name) || changesProfile(name)
}

/**
 * Controls that set something about the post itself that the owner did not approve: the community it goes to (a picker, "Post to",
 * "Choose a community"), its flair and tags, NSFW, spoiler, "mark as", a schedule, a crosspost, posting as the profile. The approved
 * destination is the address of the form, and nothing else of the form is changed by the AI: a post that needs one of these (a community
 * that requires a flair) ends the mission as needs_owner, which is the safe failure. A post-type tab (Text, Link, Images), a consent or a
 * dialog-dismiss button is none of them. English and Russian, whole words. LIVE ACCEPTANCE: the words are those of Reddit's two layouts as
 * far as they are known; they must be checked on a real compose page, which shows what a picker is really called.
 */
const POST_SETTING = new RegExp(
  '(?<![\\p{L}\\p{N}])(?:' +
    [
      'flairs?', 'tags?', 'nsfw', 'not\\s+safe\\s+for\\s+work', '18\\s*\\+', 'spoilers?', 'mark(?:ed)?\\s+as', 'schedul(?:e|es|ed|ing)', 'cross-?post(?:s|ed|ing)?',
      '(?:post|posting)\\s+(?:to|as)', '(?:post|posting)\\s+(?:in|on)(?=\\s+[ru]/)',
      '(?:choose|select|pick|change|switch)\\s+(?:an?\\s+|the\\s+|your\\s+|another\\s+|different\\s+)?(?:community|communities|subreddit|profile)',
      'фл[еэ]й?р\\p{L}*', 'тег\\p{L}*', 'метк\\p{L}*', 'отмет\\p{L}*', 'помет\\p{L}*', 'спойлер\\p{L}*', 'для\\s+взрослых', 'запланир\\p{L}*', 'отложен\\p{L}*', 'расписани\\p{L}*', 'кросс-?пост\\p{L}*',
      '(?:выбер\\p{L}*|выбрать|смен\\p{L}*|изменить)\\s+(?:\\p{L}+\\s+)?(?:сообществ\\p{L}*|профил\\p{L}*)', 'опубликовать\\s+(?:в|от|как)'
    ].join('|') +
    ')(?![\\p{L}\\p{N}])',
  'iu'
)

/** Whether a control sets the community, flair, tags, NSFW, spoiler, schedule, crosspost or posting-as of a post (see POST_SETTING): a post mission clicks and chooses none of them. */
export function changesPostSettings(control: { role: string; name: string }): boolean {
  if (POST_SETTING.test(control.name)) return true
  // A picker that shows the community or the profile ("r/test", "u/someone" on a button, a list, a box); a link of that name only goes there.
  return control.role !== 'link' && /^\s*\/?[ru]\/[\w-]+/i.test(control.name)
}
