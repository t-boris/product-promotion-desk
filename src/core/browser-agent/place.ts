// The place of a post (feature default-location-on-published-posts-miami-fl): how the application finds the composer's location control (Instagram's
// "Add location" field, Facebook's "Check in" button), the search field such a button opens, the site's entry of exactly the approved place, and reads
// back that the composer shows it. Everything here is judged by the words and the roles of the page's own elements, as the flair is (flair.ts), and the
// scripts only read. The AI never names any of these: the place is the one the application resolved from the owner's settings, and no other place is
// ever chosen (REQ-003). A place that cannot be set is left out and the post goes on without it (DEC-001): nothing here can stop a publication.
// LIVE ACCEPTANCE: the exact DOM of both composers has not been seen live; the words are the ones these sites are known to use, and the shape of the
// list of places (what role a suggestion has, how the composer shows the chosen place) is an assumption the first real post must confirm.

import { placeKey, samePlace } from '../../shared/post-location'
import type { SnapshotElement } from './snapshot'

type Control = Pick<SnapshotElement, 'ref' | 'role' | 'name'> & Partial<Pick<SnapshotElement, 'value' | 'disabled' | 'form' | 'href' | 'submits'>>

export { samePlace }

const REF = /^e\d{1,4}$/
/** What a place is typed into: a one-line box, or an editable element. A list (a select) is never one: its options are not the site's search. */
const ENTRY_ROLE = /^(?:input:(?:text|search)|textbox)$/
/** Roles of a control that opens a place search (Facebook's "Check in" is a button; a link without an address does the same). */
const OPENER_ROLE = /^(?:button|link|menuitem)$/
/** Roles of an entry in a list of suggestions; a button or any other clickable element is one only when nothing of these has the place. */
const LIST_ROLE = /^(?:option|menuitem|menuitemradio|radio|listitem)$/
/** Roles that are never a suggestion: fields, lists, switches and tabs are parts of the form, not entries of a list of places. */
const NOT_A_SUGGESTION = /^(?:input:.*|textarea|textbox|select|combobox|checkbox|switch|tab)$/

/** A name without the dots a placeholder ends with ("Add location..."), trimmed: the words alone are compared. */
const bare = (name: string): string => name.replace(/\s*(?:\.{3}|…)\s*$/u, '').replace(/\s+/g, ' ').trim()

/** The whole name of a field a place is typed into. English and Russian. */
const LOCATION_ENTRY = /^(?:(?:add|enter|choose|set|edit)\s+)?(?:a\s+|the\s+)?location$|^(?:(?:добавить|указать|выбрать)\s+)?место(?:положение)?$/iu
/** The whole name of a control that opens a search for a place (Facebook: "Check in"). */
const LOCATION_OPENER = /^(?:check[\s-]?in|(?:add|tag)\s+(?:a\s+)?location|location|отметиться|отметить\s+место|(?:добавить\s+)?место(?:положение)?)$/iu
/** The whole name of the search field such a control shows ("Where are you?", "Search for location"). */
const PLACE_SEARCH = /^(?:where\s+are\s+you\??|search(?:\s+for)?(?:\s+a)?(?:\s+(?:locations?|places?))?|find\s+a\s+(?:location|place)|где\s+вы\??|поиск(?:\s+мест\p{L}*)?|найти\s+место)$/iu
/** The whole name of the control that leaves a panel without choosing (its Back arrow, its Cancel). Never Close or Discard: those belong to the composer. */
const PANEL_BACK = /^(?:back|go\s+back|cancel|назад|отмена|отменить)$/iu

/** Whether this is a field a place is typed into (Instagram's "Add location"). */
export const isLocationEntry = (control: Control): boolean => ENTRY_ROLE.test(control.role) && LOCATION_ENTRY.test(bare(control.name))

/** Whether this is a control that opens a search for a place (Facebook's "Check in"). A link with an address leads away and is never one. */
export const isLocationOpener = (control: Control): boolean => OPENER_ROLE.test(control.role) && !control.href && control.submits !== true && LOCATION_OPENER.test(bare(control.name))

/** Whether the AI named a location control: the application alone puts the place on a post, so the AI never clicks or chooses in one. */
export const isLocationControl = (control: Control): boolean => isLocationEntry(control) || isLocationOpener(control) || (control.role === 'combobox' && LOCATION_ENTRY.test(bare(control.name)))

/**
 * The composer's location control: a field named like a location field, or else a control that opens a search for a place. Never one of `exclude` (the
 * fields and the control the AI named: the post's text field is never the place's), never a disabled one. One in the same form as the AI's control comes
 * first (`forms`), then the page's order, which puts what is in an open dialog first. Null when the form shows none.
 */
export function findLocationControl(elements: readonly Control[], exclude: ReadonlySet<string>, forms: ReadonlySet<number>): Control | null {
  const usable = elements.filter((e) => !exclude.has(e.ref) && e.disabled !== true)
  const near = (e: Control): boolean => forms.size === 0 || (e.form !== undefined && forms.has(e.form))
  return (
    usable.find((e) => near(e) && isLocationEntry(e)) ??
    usable.find((e) => near(e) && isLocationOpener(e)) ??
    usable.find((e) => isLocationEntry(e)) ??
    usable.find((e) => isLocationOpener(e)) ??
    null
  )
}

/** The search field a location control showed: a field named like one that was not on the page before the control was pressed (`before`). */
export function findPlaceSearch(elements: readonly Control[], before: ReadonlySet<string>): Control | null {
  return elements.find((e) => !before.has(e.ref) && e.disabled !== true && ENTRY_ROLE.test(e.role) && (PLACE_SEARCH.test(bare(e.name)) || LOCATION_ENTRY.test(bare(e.name)))) ?? null
}

/** The Back or Cancel of a panel the application opened: a button that was not on the page before it was opened, and never one that submits a form. */
export function findPanelBack(elements: readonly Control[], before: ReadonlySet<string>): Control | null {
  return elements.find((e) => !before.has(e.ref) && e.role === 'button' && e.submits !== true && e.disabled !== true && PANEL_BACK.test(bare(e.name))) ?? null
}

/** Whether a name holds the place's words together, as a whole: the cheap test before the first line of an entry is read. */
const namesPlace = (name: string, place: string): boolean => ` ${placeKey(name)} `.includes(` ${placeKey(place)} `)

/**
 * The elements that may be entries of the site's list of places for the typed place: new since the form was first looked at (`before`), not a field
 * or a part of the form, not a link that leads to another page, not a control that submits, and named with the place's words. Whether an entry IS the
 * place is decided by its own first line (`pickSuggestion`), never by this name, which runs its lines together ("Miami, Florida City · Florida").
 */
export function suggestionCandidates(elements: readonly Control[], place: string, before: ReadonlySet<string>, exclude: ReadonlySet<string>): Control[] {
  return elements.filter((e) => !before.has(e.ref) && !exclude.has(e.ref) && e.disabled !== true && e.submits !== true && !e.href && !NOT_A_SUGGESTION.test(e.role) && namesPlace(e.name, place))
}

/**
 * The site's entry of exactly the place: a candidate whose own first line is the place (`samePlace`), so "Miami Beach, Florida" and "Miami, Florida Beach
 * Resort" are never chosen for "Miami, Florida". An entry of a list is preferred to a button, and the first in the page's order to a later one. Null when
 * none is the place.
 */
export function pickSuggestion(candidates: readonly Control[], firstLines: Readonly<Record<string, string | null>>, place: string): Control | null {
  const exact = candidates.filter((c) => {
    const line = firstLines[c.ref]
    return typeof line === 'string' && samePlace(line, place)
  })
  return exact.find((c) => LIST_ROLE.test(c.role)) ?? exact.find((c) => c.role === 'button') ?? exact[0] ?? null
}

/**
 * What is typed to find the place: the place without its last letter, as a person stops typing once the list shows it. Then a location field that holds
 * exactly the place afterwards holds what the site wrote there on the choice, not what the application typed, and so proves the choice (Instagram's
 * "Add location" keeps its text either way). A place too short to shorten is typed whole, and only the composer's text can prove its choice.
 */
export function placeQuery(place: string): string {
  const trimmed = place.trim()
  const shorter = trimmed.slice(0, -1).trimEnd()
  return shorter.length >= 3 ? shorter : trimmed
}

/**
 * Whether the composer's text shows the place: one of its lines ends with the place's words ("VIVAA is in Miami, Florida.", or "Miami, Florida" on a
 * line of its own). A line that goes on after them ("Miami, Florida Beach Resort") is another place.
 */
export function placeShownIn(text: string, place: string): boolean {
  const key = placeKey(place)
  if (key === '') return false
  return text.split(/\r\n|\r|\n/).some((line) => ` ${placeKey(line)}`.endsWith(` ${key}`))
}

const FIND = (refs: string[]): string => {
  for (const ref of refs) if (!REF.test(ref)) throw new Error('An element is named by a label like e12.')
  return `const refs = ${JSON.stringify(refs)};
  const find = (root, ref) => {
    const hit = root.querySelector('[data-ppd-ref="' + ref + '"]');
    if (hit) return hit;
    for (const el of root.querySelectorAll('*')) if (el.shadowRoot) { const inner = find(el.shadowRoot, ref); if (inner) return inner; }
    return null;
  };`
}

const MAX_LINE = 200
const MAX_COMPOSER_TEXT = 4000

/**
 * The first line of each labelled element's own text, as a person reads it (`innerText` split on line breaks, blank lines skipped), or its aria-label when
 * it shows no text; null for one that is not on the page. Read-only.
 */
export function firstLinesScript(refs: string[]): string {
  return `(() => {
  /* ppd-first-lines */
  ${FIND(refs)}
  const flat = (text) => String(text || '').replace(/\\s+/g, ' ').trim();
  const out = {};
  for (const ref of refs) {
    const el = find(document, ref);
    if (!el) { out[ref] = null; continue; }
    const lines = String(el.innerText || '').split(/\\r\\n|\\r|\\n/).map(flat).filter((line) => line !== '');
    out[ref] = (lines.length > 0 ? lines[0] : flat(el.getAttribute('aria-label'))).slice(0, ${MAX_LINE}) || null;
  }
  return out;
})()`
}

/** Checks the shape of what the page answered to `firstLinesScript`: a line or null for each label asked about; null when it is not such an answer. */
export function parseFirstLines(raw: unknown, refs: readonly string[]): Record<string, string | null> | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null
  const lines: Record<string, string | null> = {}
  for (const ref of refs) {
    const line = (raw as Record<string, unknown>)[ref]
    lines[ref] = typeof line === 'string' ? line.slice(0, MAX_LINE) : null
  }
  return lines
}

/**
 * The text of the composer, as a person reads it: the dialog (or else the form) around the first of the labelled elements that is still on the page, or,
 * when none of them is, the open dialogs of the page together. Null when the page has no such place: the text of the whole page (a feed behind the
 * composer) says nothing about the composer. The value of a field is not in it: only what the page shows as text. Read-only.
 */
export function composerTextScript(refs: string[]): string {
  return `(() => {
  /* ppd-composer-text */
  ${FIND(refs)}
  const shown = (el) => { const r = el.getBoundingClientRect(); return r.width > 1 && r.height > 1; };
  for (const ref of refs) {
    const el = find(document, ref);
    if (!el || !el.closest) continue;
    const box = el.closest('[role="dialog"], [aria-modal="true"], dialog') || el.closest('form, [role="form"]');
    if (box) return String(box.innerText || '').slice(0, ${MAX_COMPOSER_TEXT});
  }
  const dialogs = [...document.querySelectorAll('[role="dialog"], [aria-modal="true"], dialog[open]')].filter(shown);
  if (dialogs.length === 0) return null;
  return dialogs.map((d) => String(d.innerText || '')).join('\\n').slice(0, ${MAX_COMPOSER_TEXT});
})()`
}
