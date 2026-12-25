// The controls of a page as the account check sees them (DEC-105): what the page says about a control the AI named, and whether it is one the
// application may press in a check (the account menu, the switch to the expected profile, the confirmation of that switch) or one that shows who the
// browser acts as.

import type { ChannelIdentity, SeenIdentity } from '../../shared/channel-account'
import { asIdentity, describeIdentity, nameForm, namesIdentity, saysWhole } from './account-identity'
import { looksLikeSubmit, neverClicked } from './post-submit'
import type { SnapshotElement } from './snapshot'

/** A card around a control (a list item, a dialog) counts only when it is this short: a whole page that names the profile somewhere is no card. */
const CARD_MAX = 600

/** A text on one line, cut to a length. */
export const oneLine = (value: string, max: number): string => value.replace(/\s+/g, ' ').trim().slice(0, max)

// ───────────────────────── reading the page ─────────────────────────

/** What the page says about one control the AI named: its own words and links, where it sits, and the card around it. Read only. */
export interface ControlFacts {
  label: string
  text: string
  links: string[]
  /** The aria-haspopup of the control or of the element around it that has one ("menu", "true", "dialog"), lower case; '' when none. */
  popup: string
  /** It sits in the top bar or a navigation of the page. */
  topBar: boolean
  /** It shows a picture (an avatar). */
  avatar: boolean
  /** It sits in an open menu or dialog. */
  inMenu: boolean
  /** The nearest list item, menu item or dialog around it, when that is short: its words and links. */
  card: { text: string; links: string[] } | null
}

const CARD = '[role=dialog],[role=alertdialog],[role=menuitem],[role=menuitemradio],[role=option],[role=listitem],[role=radio],[role=row],li,article,[role=article]'

/** Reads what the page says about the control the AI named by its label (`data-ppd-ref`, written by the snapshot). Presses nothing. */
export function controlScript(ref: string): string {
  return `(() => {
  /* account-control */
  const all = (selector, root) => {
    const found = [...root.querySelectorAll(selector)];
    for (const el of root.querySelectorAll('*')) if (el.shadowRoot) found.push(...all(selector, el.shadowRoot));
    return found;
  };
  const el = all(${JSON.stringify(`[data-ppd-ref=${JSON.stringify(ref)}]`)}, document)[0];
  if (!el) return { found: false };
  const clean = (t) => String(t || '').replace(/\\s+/g, ' ').trim();
  const hrefOf = (a) => { try { return new URL(a.getAttribute('href'), location.href).href; } catch (e) { return ''; } };
  const linksIn = (root) => [...root.querySelectorAll('a[href]')].map(hrefOf).filter(Boolean).slice(0, 20);
  const own = el.closest('a[href]');
  const popupHost = el.closest('[aria-haspopup]');
  const holder = el.parentElement ? el.parentElement.closest(${JSON.stringify(CARD)}) : null;
  let card = null;
  if (holder) {
    const text = clean(holder.innerText || holder.textContent);
    if (text.length <= ${CARD_MAX}) card = { text: text, links: linksIn(holder) };
  }
  return {
    found: true,
    label: clean(el.getAttribute('aria-label') || el.getAttribute('title') || '').slice(0, 200),
    text: clean(el.innerText || el.textContent).slice(0, 300),
    links: [...(own ? [hrefOf(own)] : []), ...linksIn(el)].filter(Boolean).slice(0, 20),
    popup: clean(popupHost ? popupHost.getAttribute('aria-haspopup') : '').toLowerCase(),
    topBar: Boolean(el.closest('header,[role=banner],nav,[role=navigation]')),
    avatar: el.tagName === 'IMG' || Boolean(el.querySelector('img,image,[role=img]')),
    inMenu: Boolean(el.closest('[role=menu],[role=dialog],[role=listbox],[aria-modal=true]')),
    card: card
  };
})()`
}

export const strings = (value: unknown, max: number): string[] => (Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string').slice(0, max) : [])
const text = (value: unknown, max: number): string => (typeof value === 'string' ? value.slice(0, max) : '')

/** What `controlScript` answered, checked field by field; null when the control is not on the page. */
export function parseControl(raw: unknown): ControlFacts | null {
  if (!raw || typeof raw !== 'object' || (raw as { found?: unknown }).found !== true) return null
  const r = raw as Record<string, unknown>
  const card = r.card && typeof r.card === 'object' ? (r.card as Record<string, unknown>) : null
  return {
    label: text(r.label, 200),
    text: text(r.text, 300),
    links: strings(r.links, 20),
    popup: text(r.popup, 20),
    topBar: r.topBar === true,
    avatar: r.avatar === true,
    inMenu: r.inMenu === true,
    card: card ? { text: text(card.text, CARD_MAX), links: strings(card.links, 20) } : null
  }
}

/** Every link address of the page, resolved, shadow roots included. Read only. */
export function profileLinksScript(): string {
  return `(() => {
  /* profile-links */
  const all = (selector, root) => {
    const found = [...root.querySelectorAll(selector)];
    for (const el of root.querySelectorAll('*')) if (el.shadowRoot) found.push(...all(selector, el.shadowRoot));
    return found;
  };
  return all('a[href]', document).map((a) => { try { return new URL(a.getAttribute('href'), location.href).href; } catch (e) { return ''; } }).filter(Boolean).slice(0, 4000);
})()`
}

/** The heading and the title of the page: what the channel's own page calls its profile. Read only. */
export function placeNameScript(): string {
  return `(() => {
  /* place-name */
  const clean = (t) => String(t || '').replace(/\\s+/g, ' ').trim();
  const shown = (el) => { const r = el.getBoundingClientRect(); return r.width > 1 && r.height > 1; };
  const heading = [...document.querySelectorAll('h1')].find(shown);
  return { heading: heading ? clean(heading.innerText).slice(0, 120) : '', title: clean(document.title).slice(0, 200) };
})()`
}

/** The names a page gives its site, never a profile's. */
const SITE_NAMES = new Set(['facebook', 'instagram', 'threads', 'x', 'twitter', 'tiktok', 'pinterest', 'linkedin', 'reddit', 'youtube', 'log in', 'sign in'])

/**
 * The name of the profile a channel's page shows: the first part of its title ("Boris Marenko | Facebook"), else its heading; null when neither reads
 * as one. The title comes first because a site names the profile there, while the first heading can be a banner of the page: on the owner's
 * Facebook Page it was "Manage Page", shown to an admin.
 */
export function nameOfPlace(raw: unknown): string | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const fit = (name: string): string | null => {
    const clean = name.replace(/\s+/g, ' ').trim()
    return clean.length >= 2 && clean.length <= 80 && !SITE_NAMES.has(clean.toLowerCase()) ? clean : null
  }
  const title = text(r.title, 200)
    .replace(/^\(\d+\+?\)\s*/, '')
    .split(/\s+[|•·–—-]\s+/)[0]
    ?.replace(/\s*\(@[^)]*\)\s*$/, '')
  return (title ? fit(title) : null) ?? fit(text(r.heading, 120))
}

// ───────────────────────── what may be pressed ─────────────────────────

/** Controls the check never presses, beyond those no mission presses (`neverClicked`) and those that publish (`looksLikeSubmit`). */
const CHECK_NEVER = new RegExp(
  '(?<![\\p{L}\\p{N}])(?:' +
    [
      'settings?', 'preferences', 'privacy', 'passwords?', 'security', 'add\\s+(?:an?\\s+|another\\s+|new\\s+)?(?:accounts?|profiles?|pages?)', 'create', 'new\\s+(?:accounts?|profiles?|pages?)',
      'delete', 'deactivat\\p{L}*', 'help', 'support', 'report', 'feedback', 'privacy\\s+cent(?:er|re)', 'accounts?\\s+cent(?:er|re)', 'log\\s*in', 'sign\\s*in', 'sign\\s*up', 'register', 'manage',
      'настройк\\p{L}*', 'конфиденциальн\\p{L}*', 'безопасн\\p{L}*', 'добав\\p{L}*', 'созда\\p{L}*', 'помощ\\p{L}*', 'справк\\p{L}*', 'поддержк\\p{L}*', 'войти', 'вход', 'зарегистр\\p{L}*', 'регистрац\\p{L}*', 'управл\\p{L}*', 'центр\\s+аккаунтов'
    ].join('|') +
    ')(?![\\p{L}\\p{N}])',
  'iu'
)

const wholeWords = (words: string[]): RegExp => new RegExp(`(?<![\\p{L}\\p{N}])(?:${words.join('|')})(?![\\p{L}\\p{N}])`, 'iu')

/** Phrases that name the account or profile menu, or the way into the list of profiles, in the languages the sites speak: pressed wherever they are. */
const ACCOUNT_MENU_PHRASES = wholeWords([
  'your\\s+(?:profiles?|accounts?|pages?)', '(?:account|profile)\\s+(?:menu|switcher|options)', 'see\\s+all\\s+(?:profiles|accounts|pages)', 'all\\s+(?:profiles|accounts)', 'switch\\s+(?:accounts?|profiles?|pages?)',
  'view\\s+(?:your\\s+)?profile', 'ваш\\s+профиль', 'мой\\s+профиль', 'все\\s+профили', 'сменить\\s+(?:аккаунт|профиль)', 'переключ\\p{L}*\\s+(?:аккаунт|профил)\\p{L}*',
  'cambiar\\s+de\\s+cuenta', 'changer\\s+de\\s+compte', 'konto\\s+wechseln', 'trocar\\s+de\\s+conta', 'cambia\\s+account'
])
/** Single words of the account menu: they say it only in the top bar or the side bar of the page, never inside a menu already open (an entry of a list of profiles is no menu). */
const ACCOUNT_MENU_WORDS = wholeWords(['accounts?', 'profiles?', 'me', 'профил\\p{L}*', 'аккаунт\\p{L}*', 'учё?е?тн\\p{L}*\\s+запис\\p{L}*', 'perfil(?:es)?', 'cuentas?', 'contas?', 'profilo', 'profil', 'compte', 'konto'])
/** The whole name of the control that opens the main menu of a site's side bar ("More" on Instagram, where "Switch accounts" is). */
const MENU_OPENER = /^(?:more|menu|main\s+menu|ещё|еще|меню|más|mais|plus|mehr|altro)$/iu

/** The whole name of the control that confirms a switch the site asks about ("You're switching to …" with its "Switch"). */
const CONFIRM_WORDS = /^(?:switch(?:\s+now)?|confirm|continue|ok|yes|переключиться|переключить|подтвердить|продолжить|да|cambiar|confirmar|continuar|wechseln|changer|confirmer)$/iu

/** Words of a control that switches who the browser acts as. */
const SWITCH_WORDS = /(?<![\p{L}\p{N}])(?:switch(?:\s+(?:now|to|profiles?|accounts?|pages?))?|use\s+(?:this\s+)?(?:page|profile|account)|continue\s+as|act\s+as|переключ\p{L}*|сменить|cambiar|wechseln|changer|passer)(?![\p{L}\p{N}])/iu

/** A control the check never presses, whatever else it is: one that signs out, opens settings, adds or creates an account, or publishes. */
export function checkNeverPresses(words: string): boolean {
  return neverClicked(words) || CHECK_NEVER.test(words) || looksLikeSubmit(words)
}

/** Everything a control says of itself: its name in the snapshot, its label and its text. */
const controlWords = (shown: Pick<SnapshotElement, 'name'>, facts: ControlFacts): string => [shown.name, facts.label, facts.text].filter((w) => w !== '').join(' ')

/**
 * Why the control the AI named is not the account menu, in words for the AI; null when it is. Its name says it (the profile, the account menu, "See
 * all profiles", "Switch accounts", in several languages), or the page's structure does: a control that opens a menu, in the top bar, with a
 * picture (the avatar). Never a control that signs out, opens settings, adds an account or publishes.
 */
export function menuControlProblem(
  platform: string,
  shown: Pick<SnapshotElement, 'role' | 'name'>,
  facts: ControlFacts,
  expected: Pick<ChannelIdentity, 'handle' | 'name' | 'profileUrl' | 'ids'> | null
): string | null {
  const words = controlWords(shown, facts)
  if (checkNeverPresses(words)) return 'This control signs out, opens settings, adds or creates an account, or publishes: the application never presses it in a check.'
  // A press on the profile the channel posts as may switch to it: that is the one switch, judged by its own rule.
  if (expected && namesIdentity(platform, expected, words, facts.links)) return `This control names ${describeIdentity(expected)}: to switch to that profile, use identity_switch with it.`
  if (isAccountMenu(shown, facts)) return null
  return 'This control is not the account or profile menu (its name does not say so, and it is not the avatar or the menu of the top bar or side bar), so it was not pressed.'
}

/** Whether a control opens the account menu: a phrase that names it says so anywhere; a single word, "More" or an avatar only in the top bar or side bar, outside a menu already open. */
function isAccountMenu(shown: Pick<SnapshotElement, 'name'>, facts: ControlFacts): boolean {
  const words = controlWords(shown, facts)
  if (ACCOUNT_MENU_PHRASES.test(words)) return true
  if (facts.inMenu || !facts.topBar) return false
  const wholeName = [shown.name, facts.label, facts.text].find((w) => w.trim() !== '') ?? ''
  return ACCOUNT_MENU_WORDS.test(words) || MENU_OPENER.test(wholeName) || opensMenuByAvatar(facts)
}

/** A control of the top bar that shows a picture and opens a menu: the avatar of the account menu, whatever its name. */
const opensMenuByAvatar = (facts: ControlFacts): boolean => /^(?:menu|true|dialog|listbox)$/.test(facts.popup) && facts.topBar && facts.avatar

/**
 * Where the control the AI named shows the name of the profile the browser acts as, or why it does not count, in words for the AI. A site may show
 * the acting profile as a name without a link (Facebook: an avatar in the top bar, and the name in the account menu it opens). The name counts only
 * on the site's own account control: an entry of the account menu the application itself opened in this look, or the account control of the top
 * bar or side bar (the one that opens the account menu). A heading, a post or any other content of the page says whose page it is, never who the
 * browser acts as. An entry that switches to a profile names another profile than the acting one.
 */
export function actingControl(
  name: string,
  shown: Pick<SnapshotElement, 'role' | 'name'>,
  facts: ControlFacts,
  menuOpen: boolean
): { from: 'top_bar' | 'account_menu' } | { problem: string } {
  const words = controlWords(shown, facts)
  if (!saysWhole(words, name)) return { problem: `This control does not show the name "${oneLine(name, 80)}". Give the control of the account menu or the top bar that shows the name of the profile the browser acts as.` }
  // The words of a switch are looked for beside the name, not inside it: a profile may be called "Switch Studio".
  const beside = nameForm(words).split(nameForm(name)).join(' ')
  if (SWITCH_WORDS.test(beside)) return { problem: 'This control switches to a profile, so it does not show the one the browser acts as now. Give the control that shows the acting profile.' }
  if (facts.inMenu) {
    return menuOpen
      ? { from: 'account_menu' }
      : { problem: 'This control is in a menu or dialog the application did not open in this look. Open the account menu with account_menu_open first, look with browser_snapshot, then give the entry that shows the acting profile.' }
  }
  if (facts.topBar && (ACCOUNT_MENU_PHRASES.test(words) || ACCOUNT_MENU_WORDS.test(words) || opensMenuByAvatar(facts))) return { from: 'top_bar' }
  return { problem: 'This control is not the account control of the site (the account menu, or the avatar or name of the top bar or side bar that opens it): the content of a page says whose page it is, not who the browser acts as. Open the account menu with account_menu_open and give the entry that shows the acting profile.' }
}

/**
 * Why the control the AI named is not one that switches to the expected identity, in words for the AI; null when it is. It is a switch ("Switch",
 * "Use Page", "Continue as") or the entry of that profile itself, and it names the expected identity (its name, its handle or a link to it), by its
 * own words or by the short card it sits in (Facebook's "You're switching to Boris Marenko" with its "Switch"). A card that also names the identity
 * the browser acts as now is no proof of anything, and neither is a control that names that one.
 */
export function switchControlProblem(
  platform: string,
  shown: Pick<SnapshotElement, 'role' | 'name'>,
  facts: ControlFacts,
  expected: Pick<ChannelIdentity, 'handle' | 'name' | 'profileUrl' | 'ids'>,
  seen: SeenIdentity | null
): string | null {
  const own = controlWords(shown, facts)
  if (checkNeverPresses(own)) return 'This control signs out, opens settings, adds or creates an account, or publishes: the application never presses it in a check.'
  // The control itself names the expected identity: a switch to it, or its own entry in a list of profiles.
  if (namesIdentity(platform, expected, own, facts.links)) return null
  if (seen && namesIdentity(platform, asIdentity(seen), own, facts.links)) return `This control names "${describeIdentity(seen)}", the profile the browser acts as now, not the one the channel posts as, so it was not pressed.`
  const card = facts.card
  if (!card || !namesIdentity(platform, expected, card.text, card.links)) return `Neither this control nor the card it is in names ${describeIdentity(expected)}, so it was not pressed.`
  if (seen && namesIdentity(platform, asIdentity(seen), card.text, card.links)) return `The card this control is in names both ${describeIdentity(expected)} and "${describeIdentity(seen)}", so it is not known where it switches to, and it was not pressed.`
  if (!SWITCH_WORDS.test(own)) return `This control is neither a switch ("Switch", "Use Page") nor the entry of ${describeIdentity(expected)} itself, so it was not pressed.`
  return null
}

/**
 * Why the control the AI named is not the confirmation of the switch just pressed, in words for the AI; null when it is. A site may ask once more
 * ("You're switching to Boris Marenko" with "Switch" and "Cancel"): the confirmation is a control whose whole name confirms, in a short card that
 * names the expected identity and not the one the browser acts as.
 */
export function confirmControlProblem(
  platform: string,
  shown: Pick<SnapshotElement, 'role' | 'name'>,
  facts: ControlFacts,
  expected: Pick<ChannelIdentity, 'handle' | 'name' | 'profileUrl' | 'ids'>,
  seen: SeenIdentity | null
): string | null {
  const own = controlWords(shown, facts)
  if (checkNeverPresses(own)) return 'This control signs out, opens settings, adds or creates an account, or publishes: the application never presses it in a check.'
  const name = (shown.name || facts.label || facts.text).replace(/\s+/g, ' ').trim()
  if (!CONFIRM_WORDS.test(name)) return 'A switch was pressed already; only the button that confirms it ("Switch", "Confirm") in a card that names the profile is pressed now, and this is not one.'
  if (!facts.card || !namesIdentity(platform, expected, facts.card.text, facts.card.links)) return `The card this control is in does not name ${describeIdentity(expected)}, so it was not pressed.`
  if (seen && namesIdentity(platform, asIdentity(seen), facts.card.text, facts.card.links)) return `The card this control is in names both ${describeIdentity(expected)} and "${describeIdentity(seen)}", so it is not known where it switches to, and it was not pressed.`
  return null
}
