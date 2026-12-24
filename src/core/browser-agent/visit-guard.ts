// What the tools of a visit to a website ask of the page itself, at the moment of a press (REQ-012): what the control is, read again from the page and not
// from what the AI was shown, and a guard that holds a form which is sent by something that did not look like it would send one (a choice in a list, a
// button named "14"), so that the owner is asked before it goes.

import type { ControlFacts } from './visit-consequence'
import { isRecord } from '../assist/kit'
import { secretFieldStatements } from './secret-fields'

/** A form that only searches or filters: it says so, or it reads (GET) by one search field or by lists and boxes alone. */
const SEARCH_FORM = `const searches = (form) => {
    if (!form) return false;
    const fields = [...form.elements].filter((el) => el.tagName !== 'BUTTON' && el.tagName !== 'FIELDSET' && !/^(submit|image|button|reset|hidden)$/.test(el.type));
    if (fields.some((el) => el.type === 'password' || el.type === 'file' || el.tagName === 'TEXTAREA')) return false;
    if (form.getAttribute('role') === 'search' || form.closest('[role=search], search')) return true;
    if ((form.getAttribute('method') || 'get').toLowerCase() !== 'get') return false;
    const texts = fields.filter((el) => /^(text|search|email|tel|url|number)$/.test(el.type));
    if (texts.length === 0) return form.hasAttribute('action') || fields.length > 0;
    return texts.length === 1 && (texts[0].type === 'search' || /^(q|s|k|query|search|keywords?|term|text|find|busqueda|poisk)$/i.test(texts[0].name));
  };`

const FIND = (ref: string): string => `const find = (root) => { const hit = root.querySelector('[data-ppd-ref="${ref}"]'); if (hit) return hit; for (const el of root.querySelectorAll('*')) if (el.shadowRoot) { const inner = find(el.shadowRoot); if (inner) return inner; } return null; };`

export interface PressFacts extends ControlFacts {
  /** The field itself is for a password. */
  secret: boolean
  /** The control stands with a password field: in its form, or in no form on a page whose password field is in none either. */
  withPassword: boolean
}

export function pressFactsScript(ref: string): string {
  return `(() => { /* ppd-press-facts */ ${secretFieldStatements()}
  ${SEARCH_FORM}
  ${FIND(ref)}
  const el = find(document);
  if (!el) return null;
  const field = /^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName) && !/^(submit|image|button|reset)$/.test(el.type);
  const target = field ? el : el.closest('button, a[href], input, summary, [role=button], [role=menuitem], [role=link]') || el;
  const tag = target.tagName;
  const type = (target.getAttribute('type') || '').toLowerCase();
  const form = target.form || target.closest('form, [role=form]');
  const native = form && form.tagName === 'FORM' ? form : null;
  const submits = !!native && ((tag === 'BUTTON' && target.type === 'submit') || (tag === 'INPUT' && /^(submit|image)$/.test(type)));
  const raw = tag === 'A' ? target.getAttribute('href') : null;
  const href = raw !== null && raw.trim() !== '' && !/^\\s*(#|javascript:)/i.test(raw) && /^https?:$/.test(target.protocol) ? target.href.slice(0, 2000) : null;
  const names = [target.getAttribute('aria-label'), field ? null : target.innerText, tag === 'INPUT' && !field ? target.value || target.alt : null, target.getAttribute('title')];
  const labelled = (target.getAttribute('aria-labelledby') || '').split(/\\s+/).filter(Boolean).map((id) => document.getElementById(id)).filter(Boolean).map((node) => node.innerText).join(' ');
  const pictures = [...target.querySelectorAll('img[alt], svg title')].map((node) => node.getAttribute('alt') || node.textContent).join(' ');
  const role = target.getAttribute('role') || (tag === 'A' ? 'link' : tag === 'BUTTON' || tag === 'SUMMARY' ? 'button' : tag === 'INPUT' ? 'input:' + (type || 'text') : tag === 'SELECT' ? 'select' : tag === 'TEXTAREA' ? 'textarea' : target.isContentEditable ? 'textbox' : 'button');
  const secrets = ppdInputs.filter((one) => ppdSecret(one) && ppdShown(one));
  return {
    role,
    names: [...names, labelled, pictures].map((name) => String(name || '').replace(/\\s+/g, ' ').trim().slice(0, 160)).filter(Boolean),
    hint: [target.id, target.getAttribute('name'), String(target.getAttribute('class') || ''), target.getAttribute('data-action'), target.getAttribute('data-testid')].filter(Boolean).join(' ').slice(0, 300),
    submits,
    form: !form ? 'none' : searches(native) ? 'search' : 'other',
    href,
    secret: secrets.includes(el),
    withPassword: href === null && secrets.some((one) => (form ? form.contains(one) || one.form === form : !one.form && !one.closest('form')))
  };
})()`
}

export function readPressFacts(value: unknown): PressFacts | null {
  if (!isRecord(value) || typeof value.role !== 'string' || !Array.isArray(value.names)) return null
  return {
    role: value.role,
    names: value.names.filter((name): name is string => typeof name === 'string'),
    hint: typeof value.hint === 'string' ? value.hint : '',
    submits: value.submits === true,
    form: value.form === 'other' || value.form === 'search' ? value.form : 'none',
    href: typeof value.href === 'string' ? value.href : null,
    secret: value.secret === true,
    withPassword: value.withPassword === true
  }
}

/** Set before a step that should send nothing: a form that is sent all the same is held, and the page does nothing with it. */
export function armGuardScript(): string {
  return `(() => { /* ppd-guard-arm */
  ${SEARCH_FORM}
  let guard = window.__ppdGuard;
  if (!guard) {
    guard = { armed: false, held: null };
    Object.defineProperty(window, '__ppdGuard', { value: guard, enumerable: false });
    guard.hold = (form, submitter) => { guard.held = { form, submitter: submitter || null }; };
    guard.stops = (form) => guard.armed && form && !searches(form);
    window.addEventListener('submit', (event) => {
      if (!guard.stops(event.target)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      guard.hold(event.target, event.submitter);
    }, true);
    const send = HTMLFormElement.prototype.submit;
    HTMLFormElement.prototype.submit = function () { if (guard.stops(this)) guard.hold(this, null); else send.call(this); };
    guard.release = () => {
      const held = guard.held;
      guard.held = null;
      guard.armed = false;
      if (!held || !held.form.isConnected) return false;
      if (held.submitter && held.submitter.isConnected) held.form.requestSubmit(held.submitter); else held.form.requestSubmit();
      return true;
    };
  }
  guard.held = null;
  guard.armed = true;
  return true;
})()`
}

/** After the step: whether a form was held. The guard stays set until the next look, for a page that sends its form a moment later. */
export const HELD_SCRIPT = `(() => { /* ppd-guard-held */ const guard = window.__ppdGuard; return !!(guard && guard.held); })()`
export const DISARM_SCRIPT = `(() => { /* ppd-guard-disarm */ const guard = window.__ppdGuard; if (guard) { guard.armed = false; guard.held = null; } return true; })()`
/** The owner allowed it: the held form goes, once. */
export const RELEASE_SCRIPT = `(() => { /* ppd-guard-release */ const guard = window.__ppdGuard; return !!(guard && guard.release()); })()`

/** Marks the document a press is made in, so that a press which led to another page is known by the mark being gone. */
export const MARK_SCRIPT = `(() => { /* ppd-mark */ window.__ppdMark = true; return true; })()`
export const MARKED_SCRIPT = `(() => { /* ppd-is-marked */ return window.__ppdMark === true; })()`
