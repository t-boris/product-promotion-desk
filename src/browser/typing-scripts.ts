// The scripts around typing into a labelled element of a page: preparing the field, the check right before the keystrokes, the check after them,
// and the fallback when the keystrokes did not take. Each is text run inside the page; the only dynamic parts are JSON literals.

import { FIND_REF } from './element-query'

/** Focuses a field and selects what it holds, so the typing that follows replaces it. */
/**
 * Prepares an input, textarea or contenteditable for browser text insertion.
 * On rich contenteditable editors (Meta Lexical on Instagram/Facebook/Threads, Draft.js, Slate, ProseMirror):
 * activates the box with pointer/click/focus events, places a collapsed caret inside the first empty block (<p>)
 * instead of selecting the root wrapper (which Lexical rejects on beforeinput), and yields briefly so the editor
 * registers its internal selection before insertText arrives.
 */
export function prepareTypingScript(ref: string): string {
  return `(async () => {${FIND_REF(ref)}
  if (el.disabled || el.readOnly) return { ok: false, reason: 'disabled' };
  if (el.isContentEditable) {
    const cur = String(el.innerText || el.textContent || '').replace(/[\\u200b-\\u200d\\u2060\\ufeff]/g, '').trim();
    let active = document.activeElement;
    while (active && active.shadowRoot && active.shadowRoot.activeElement) active = active.shadowRoot.activeElement;
    // If a real trusted mouse click already focused this empty contenteditable editor, preserve Chromium's native
    // caret inside the editor instead of overwriting selection with a synthetic Range.
    if (active === el && cur.length === 0) {
      await new Promise((r) => setTimeout(r, 60));
      return { ok: true };
    }
    if (el.scrollIntoView) el.scrollIntoView({ block: 'nearest' });
    for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup']) {
      el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, view: window }));
    }
    if (typeof el.click === 'function') el.click();
    el.focus();
    const selection = window.getSelection();
    if (selection) {
      const range = document.createRange();
      if (cur.length > 0) {
        range.selectNodeContents(el);
      } else {
        const target = el.querySelector('p, div, span') || el;
        range.setStart(target, 0);
        range.collapse(true);
      }
      selection.removeAllRanges();
      selection.addRange(range);
      document.dispatchEvent(new Event('selectionchange'));
    }
    await new Promise((r) => setTimeout(r, 60));
  } else if ('value' in el && typeof el.select === 'function') {
    el.focus();
    el.select();
  } else {
    return { ok: false, reason: 'not_text' };
  }
  return { ok: true };
})()`
}

/**
 * Asked right before text is typed, after the window was given focus: the cursor is in the element the step named, and the page is still one of
 * `hosts`. Both are decided in the page in one pass, so the text cannot land in another field (a CAPTCHA frame, a field the page moved the focus
 * to) or on another site between the earlier checks and the keystrokes. Fails closed: anything unexpected refuses.
 */
export function typingGuardScript(ref: string, hosts: string[]): string {
  return `(() => {${FIND_REF(ref)}
  const host = location.hostname.toLowerCase();
  if (!${JSON.stringify(hosts)}.some((domain) => host === domain || host.endsWith('.' + domain))) return { ok: false, reason: 'wrong_host', host };
  let focused = document.activeElement;
  while (focused && focused.shadowRoot && focused.shadowRoot.activeElement) focused = focused.shadowRoot.activeElement;
  return focused === el ? { ok: true } : { ok: false, reason: 'not_focused' };
})()`
}

/**
 * Whether the field now holds the typed text (checked in the page, so the text is never sent back).
 * For contenteditable editors, compares normalized innerText (preserving paragraph breaks and ignoring zero-width
 * characters) and, on Meta Lexical editors, verifies Lexical itself reconciled a [data-lexical-text="true"] node.
 */
export function typedScript(ref: string, text: string): string {
  return `(() => {${FIND_REF(ref)}
  const expected = ${JSON.stringify(text)};
  const norm = (s) => String(s || '')
    .replace(/[\\u200b-\\u200d\\u2060\\ufeff]/g, '')
    .replace(/[\\u00a0\\u2000-\\u200a\\u202f\\u205f\\u3000]/g, ' ')
    .replace(/\\s+/g, ' ')
    .trim();
  // Instagram's Create new post dialog shows a live 0/2,200 caption counter: if it is still 0/2,200 after typing
  // non-empty text, Instagram's React/Lexical state did NOT receive the caption. Check BOTH the nearest dialog
  // and document.body so a nested [role="dialog"] wrapper can never hide the modal's 0/2,200 counter.
  const dialog = el.closest && el.closest('[role="dialog"], [aria-modal="true"], dialog');
  const dialogText = dialog ? (dialog.innerText || '') : '';
  const bodyText = document.body ? (document.body.innerText || '') : '';
  if (norm(expected).length > 0 && (/\\b0\\s*\\/\\s*2[,.]?200\\b/.test(dialogText) || /\\b0\\s*\\/\\s*2[,.]?200\\b/.test(bodyText))) {
    return { ok: false };
  }
  if (el.isContentEditable) {
    const held = el.innerText || el.textContent || '';
    const isLexical = el.hasAttribute('data-lexical-editor') || Boolean(el.closest && el.closest('[data-lexical-editor]'));
    if (isLexical && norm(expected).length > 0 && !el.querySelector('[data-lexical-text="true"]')) {
      return { ok: false };
    }
    return { ok: norm(held) === norm(expected) };
  }
  const held = String(el.value === undefined ? '' : el.value);
  return { ok: held === expected };
})()`
}

/** What the fallback asks of a rich editor: what it holds, whether its own state took the text, and where the caret goes. Reads `el` and `text`. */
const RICH_EDITOR_TOOLS = `    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const norm = (s) => String(s || '')
      .replace(/[\\u200b-\\u200d\\u2060\\ufeff]/g, '')
      .replace(/[\\u00a0\\u2000-\\u200a\\u202f\\u205f\\u3000]/g, ' ')
      .replace(/\\s+/g, ' ')
      .trim();
    const isLexical = el.hasAttribute('data-lexical-editor') || Boolean(el.closest && el.closest('[data-lexical-editor]'));
    const isRich = isLexical || Boolean(
      el.hasAttribute('data-slate-editor') ||
      (el.classList && (el.classList.contains('ProseMirror') || el.classList.contains('public-DraftEditor-content'))) ||
      el.querySelector('[data-lexical-text], [data-slate-string], [data-text="true"]')
    );
    const counterZero = () => {
      if (norm(text).length === 0) return false;
      const dialog = el.closest && el.closest('[role="dialog"], [aria-modal="true"], dialog');
      const dialogText = dialog ? (dialog.innerText || '') : '';
      const bodyText = document.body ? (document.body.innerText || '') : '';
      return /\\b0\\s*\\/\\s*2[,.]?200\\b/.test(dialogText) || /\\b0\\s*\\/\\s*2[,.]?200\\b/.test(bodyText);
    };
    const committed = () => {
      const held = el.innerText || el.textContent || '';
      if (norm(held) !== norm(text)) return false;
      if (isLexical && norm(text).length > 0 && !el.querySelector('[data-lexical-text="true"]')) return false;
      if (counterZero()) return false;
      return true;
    };
    const diag = () => {
      const tag = el.tagName ? el.tagName.toLowerCase() : 'el';
      const role = el.getAttribute ? (el.getAttribute('role') || '') : '';
      const ce = el.getAttribute ? (el.getAttribute('contenteditable') || '') : '';
      return tag + (role ? ' role=' + role : '') + ' ce=' + (ce || 'true') + ' lex=' + String(isLexical) + ' zero=' + String(counterZero());
    };
    const placeCaret = () => {
      el.focus();
      const cur = norm(el.innerText || el.textContent || '');
      const sel = window.getSelection();
      if (!sel) return;
      const range = document.createRange();
      if (cur.length > 0) {
        range.selectNodeContents(el);
      } else {
        const target = el.querySelector('p, div, span') || el;
        range.setStart(target, 0);
        range.collapse(true);
      }
      sel.removeAllRanges();
      sel.addRange(range);
      document.dispatchEvent(new Event('selectionchange'));
    };`

/** The ways to put the text into a rich editor, from the one it handles best; each is tried only when the one before was not taken. */
const RICH_EDITOR_STEPS = `    // Wait briefly in case browser insertText already flushed into the rich editor asynchronously.
    await wait(50);
    if (committed()) return { ok: true };

    // 1) Synthetic paste ClipboardEvent: Meta Lexical (Instagram/Facebook/Threads) handles PASTE_COMMAND natively,
    //    creating real ParagraphNode + TextNode ([data-lexical-text="true"]) and updating React form state.
    placeCaret();
    await wait(30);
    try {
      const dt = new DataTransfer();
      dt.setData('text/plain', text);
      el.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: dt }));
      await wait(80);
      if (committed()) return { ok: true };
    } catch (e) {}

    // 2) Synthetic beforeinput ('insertText'): handled natively by Lexical/Slate/ProseMirror.
    placeCaret();
    await wait(30);
    try {
      el.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'insertText', data: text }));
      await wait(80);
      if (committed()) return { ok: true };
    } catch (e) {}

    // 3) For non-Lexical contenteditable editors, try execCommand('insertText').
    if (!isLexical) {
      placeCaret();
      try {
        if (typeof document.execCommand === 'function') {
          if (norm(el.innerText || el.textContent || '').length > 0) document.execCommand('selectAll', false, null);
          document.execCommand('insertText', false, text);
          await wait(60);
          if (committed()) return { ok: true };
        }
      } catch (e) {}
    }

    // Never clobber a rich editor's DOM via textContent or allow a zero caption counter: that publishes without a caption.
    if (counterZero()) return { ok: false, reason: 'caption_counter_zero:' + diag() };
    if (isRich) return { ok: false, reason: 'rich_editor_rejected:' + diag() };

    el.textContent = text;
    el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
    return committed() ? { ok: true } : { ok: false, reason: 'value_rejected' };`

/** The text into an input or a textarea, through the native setter. */
const PLAIN_FIELD_STEPS = `    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const prev = el.value;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, text);
    if (el._valueTracker && typeof el._valueTracker.setValue === 'function') el._valueTracker.setValue(prev);
    el.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, inputType: 'insertText', data: text }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    const dialog = el.closest && el.closest('[role="dialog"], [aria-modal="true"], dialog');
    const dialogText = dialog ? (dialog.innerText || '') : '';
    const bodyText = document.body ? (document.body.innerText || '') : '';
    if (text.trim().length > 0 && (/\\b0\\s*\\/\\s*2[,.]?200\\b/.test(dialogText) || /\\b0\\s*\\/\\s*2[,.]?200\\b/.test(bodyText))) {
      return { ok: false, reason: 'caption_counter_zero:' + (el.tagName ? el.tagName.toLowerCase() : 'input') };
    }`

/**
 * The fallback when real typing did not take:
 * - On inputs/textareas: native value setter + input/change events.
 * - On rich contenteditable editors (Lexical on Instagram/Facebook/Threads, Draft.js, Slate, ProseMirror):
 *   never clobbers `el.textContent` (which leaves framework state empty while fooling read-back checks). Instead,
 *   yields once in case insertText flushed asynchronously, then tries ClipboardEvent('paste') and beforeinput('insertText'),
 *   verifying Lexical's own [data-lexical-text="true"] node before returning ok.
 */
export function setValueScript(ref: string, text: string): string {
  return `(async () => {${FIND_REF(ref)}
  if (el.disabled || el.readOnly) return { ok: false, reason: 'disabled' };
  el.focus();
  const text = ${JSON.stringify(text)};
  if (el.isContentEditable) {
${RICH_EDITOR_TOOLS}

${RICH_EDITOR_STEPS}
  } else if ('value' in el) {
${PLAIN_FIELD_STEPS}
  } else {
    return { ok: false, reason: 'not_text' };
  }
  return { ok: true };
})()`
}
