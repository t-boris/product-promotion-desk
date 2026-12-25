// What the form of a post holds, read from the page itself: the text of a field, every place that keeps text, the files of a file input, the
// caption counter, and the document the form is in. The scripts run inside the page, so each carries everything it uses.

const REF = /^e\d{1,4}$/

/**
 * Reads what a field holds right now, whole (the snapshot clamps values to 60 characters): the value of an input or a textarea, the text
 * of an editable element. `null` when there is no such element. Read-only.
 */
export function fieldValueScript(ref: string): string {
  if (!REF.test(ref)) throw new Error('A field is named by a label like e12.')
  return `(() => {
  /* ppd-field ${ref} */
  const find = (root) => {
    const hit = root.querySelector('[data-ppd-ref="${ref}"]');
    if (hit) return hit;
    for (const el of root.querySelectorAll('*')) if (el.shadowRoot) { const inner = find(el.shadowRoot); if (inner) return inner; }
    return null;
  };
  const el = find(document);
  if (!el) return null;
  const tag = el.tagName.toLowerCase();
  if (tag === 'input' || tag === 'textarea') return String(el.value);
  if (el.isContentEditable) return String(el.innerText);
  return null;
})()`
}

/**
 * Read-only except for blurring a contenteditable field after typing so React/Lexical editors (such as Instagram's
 * caption composer) flush any `onBlur`/`focusout` state before Share is clicked. Never modifies field values.
 */
export function blurFieldScript(ref: string): string {
  if (!REF.test(ref)) throw new Error('A field is named by a label like e12.')
  return `(() => {
  /* ppd-blur-field ${ref} */
  const find = (root) => {
    const hit = root.querySelector('[data-ppd-ref="${ref}"]');
    if (hit) return hit;
    for (const el of root.querySelectorAll('*')) if (el.shadowRoot) { const inner = find(el.shadowRoot); if (inner) return inner; }
    return null;
  };
  const el = find(document);
  if (!el || !el.isContentEditable) return false;
  if (typeof el.blur === 'function') el.blur();
  return true;
})()`
}

/**
 * Read-only pre-submit check for Instagram's live `0/2,200` caption counter and empty caption placeholder:
 * checks BOTH the nearest dialog and `document.body` so a nested dialog wrapper can never mask `0/2,200` or
 * `"Add a caption..."`, and returns safe structural metadata of the field (never user text).
 */
export function captionCounterScript(ref: string): string {
  if (!REF.test(ref)) throw new Error('A field is named by a label like e12.')
  return `(() => {
  /* ppd-caption-counter ${ref} */
  const find = (root) => {
    const hit = root.querySelector('[data-ppd-ref="${ref}"]');
    if (hit) return hit;
    for (const el of root.querySelectorAll('*')) if (el.shadowRoot) { const inner = find(el.shadowRoot); if (inner) return inner; }
    return null;
  };
  const el = find(document);
  if (!el) return null;
  const dialog = el.closest && el.closest('[role="dialog"], [aria-modal="true"], dialog');
  const dialogText = dialog ? (dialog.innerText || '') : '';
  const bodyText = document.body ? (document.body.innerText || '') : '';
  const counterRe = /\\b(\\d{1,4})\\s*\\/\\s*2[,.]?200\\b/;
  const zeroRe = /\\b0\\s*\\/\\s*2[,.]?200\\b/;
  const match = counterRe.exec(dialogText) || counterRe.exec(bodyText);
  const counterZero = zeroRe.test(dialogText) || zeroRe.test(bodyText);
  const onInstagram = /(?:^|\\.)instagram\\.com$/i.test((typeof location !== 'undefined' && location.hostname) || '');
  const placeholderRe = /(?:^|[\\s\\n])(?:Add|Write)\\s+a\\s+caption\\.\\.\\./i;
  const placeholderVisible = Boolean((onInstagram || match) && (placeholderRe.test(dialogText) || placeholderRe.test(bodyText)));
  const tag = el.tagName ? el.tagName.toLowerCase() : 'el';
  const role = el.getAttribute ? (el.getAttribute('role') || '') : '';
  const isLexical = Boolean((el.hasAttribute && el.hasAttribute('data-lexical-editor')) || (el.closest && el.closest('[data-lexical-editor]')));
  const hasLexText = Boolean(el.querySelector && el.querySelector('[data-lexical-text="true"]'));
  const hasFocus = typeof document.hasFocus === 'function' ? document.hasFocus() : false;
  let active = document.activeElement;
  while (active && active.shadowRoot && active.shadowRoot.activeElement) active = active.shadowRoot.activeElement;
  const activeMatch = active === el || Boolean(el.contains && active && el.contains(active));
  return {
    counterZero,
    counter: counterZero ? '0/2,200' : match ? match[0] : null,
    placeholderVisible,
    diag: tag + (role ? ' role=' + role : '') + ' ce=' + String(Boolean(el.isContentEditable)) + ' lex=' + String(isLexical) + ' lexText=' + String(hasLexText) + ' hasFocus=' + String(hasFocus) + ' active=' + String(activeMatch)
  };
})()`
}

/**
 * The files a labelled file input holds now, as the page reports them (`[{ name, size }]`), or null when the label is not a file input.
 * A site often empties the input once it has read the files, so an empty list is not proof that nothing went in. Read-only.
 */
export function filesHeldScript(ref: string): string {
  if (!REF.test(ref)) throw new Error('A file input is named by a label like e12.')
  return `(() => {
  /* ppd-files ${ref} */
  const find = (root) => {
    const hit = root.querySelector('[data-ppd-ref="${ref}"]');
    if (hit) return hit;
    for (const el of root.querySelectorAll('*')) if (el.shadowRoot) { const inner = find(el.shadowRoot); if (inner) return inner; }
    return null;
  };
  const el = find(document);
  if (!el || el.tagName !== 'INPUT' || el.type !== 'file') return null;
  return Array.from(el.files || []).map((f) => ({ name: String(f.name), size: Number(f.size) }));
})()`
}

export function parseHeldFiles(value: unknown): { name: string; size: number }[] | null {
  if (!Array.isArray(value)) return null
  const files: { name: string; size: number }[] = []
  for (const item of value) {
    if (!item || typeof item !== 'object') return null
    const { name, size } = item as { name?: unknown; size?: unknown }
    if (typeof name !== 'string' || typeof size !== 'number') return null
    files.push({ name, size })
  }
  return files
}

/**
 * A text that is the same for as long as this document lives and differs in the next one: a link that loads a new page, a reload, a form
 * that posts. A change of the fragment keeps the document (and what is in its form), so it keeps the text. What the mission knows about
 * the form (the pictures are in it) is true of one document, and is read from this, not kept as a history of calls.
 */
export const DOCUMENT_TOKEN_SCRIPT = '(() => /* ppd-document */ String(performance.timeOrigin))()'

/** A text-entry element of the page that holds text, as the page reports it. `ref` is its label when the AI could have been shown it. */
export interface HeldText {
  ref: string | null
  text: string
  /** What the place is, for a sentence to the AI and the log: its tag, its type and its name or id ("textarea g-recaptcha-response"). Never its content. */
  field: string
}

const MAX_HELD = 20
const MAX_HELD_TEXT = 20_000

/**
 * Reads every place the page keeps text a person could have put into a form, and answers the ones that hold something other than blanks,
 * with what they hold. Read-only. The page is the one fact the application trusts about "is there text in a form": a flag kept by the
 * application cannot know what a same-document navigation, a draft the site restored or an address that prefilled the form left in it.
 *
 * What it reads: text boxes (the `type` PROPERTY of an input, as a browser resolves it: an unknown or missing type is a text box, which an
 * attribute check would call something else), textareas, editable elements (contenteditable, any tag), hidden inputs that are named like
 * a body, a title or a link (a site mirrors an editor's text there; the other hidden inputs hold tokens and ids and would hide every
 * page), with shadow roots and same-origin frames walked.
 * What it does not count: a textarea that no person can see (it has no box on the page) and that no editor mirrors a body into (its name is not
 * that of a body, a title or a link), and any field named like a token (a captcha's answer, a csrf token, a nonce). Reddit's page carries a hidden
 * `g-recaptcha-response` textarea holding two thousand characters of token on every thread: counting it refused every click and every submission.
 * What it cannot read: a frame of another origin (the browser does not let a script in), a closed shadow root, and text a site keeps in
 * script memory and draws on a canvas. Such a place is not known to be empty and is not reported as holding text either.
 */
export function formTextScript(): string {
  return `(() => {
  /* ppd-form-text */
  const TYPES = ['text', 'search', 'url', 'email', 'tel'];
  const MIRRORS = /^(?:text|body|title|comment|content|message|selftext|description|url|link|reply)$/i;
  const TOKENS = /captcha|turnstile|csrf|xsrf|token|nonce/i;
  const blank = (text) => text.replace(/[\\s\\u200b-\\u200d\\u2060\\ufeff]/g, '') === '';
  const found = [];
  const seen = new Set();
  const walk = (root) => {
    if (!root || seen.has(root)) return;
    seen.add(root);
    for (const el of root.querySelectorAll('input,textarea,[contenteditable],[role=textbox]')) {
      const tag = el.tagName.toLowerCase();
      let text = '';
      if (tag === 'textarea') {
        const name = el.name || el.id || '';
        if (TOKENS.test(name) || (!MIRRORS.test(name) && el.getClientRects().length === 0)) continue;
        text = String(el.value);
      }
      else if (tag === 'input') {
        const type = String(el.type || 'text').toLowerCase();
        if (type === 'hidden') { if (!MIRRORS.test(el.name || el.id || '')) continue; }
        else if (!TYPES.includes(type)) continue;
        // A text box nobody can see (display: none) belongs to a view of the form that is not shown: Reddit's submit page keeps "Start now" and "4 hours"
        // in the boxes of its event and poll views. Like a textarea nobody can see, it is not what a press publishes, unless its name says it mirrors the post.
        if (type !== 'hidden' && !MIRRORS.test(el.name || el.id || '') && el.getClientRects().length === 0) continue;
        text = String(el.value);
      }
      else if (el.isContentEditable) text = String(el.innerText || el.textContent || '');
      else continue;
      if (blank(text)) continue;
      const kind = tag === 'input' ? 'input ' + String(el.type || 'text').toLowerCase() : tag;
      found.push({ ref: el.getAttribute('data-ppd-ref'), text: text.slice(0, ${MAX_HELD_TEXT}), field: (kind + ' ' + (el.name || el.id || '')).trim().slice(0, 60) });
    }
    for (const el of root.querySelectorAll('*')) if (el.shadowRoot) walk(el.shadowRoot);
    for (const frame of root.querySelectorAll('iframe,frame')) {
      try { walk(frame.contentDocument); } catch (e) { /* a frame of another origin: not readable */ }
    }
  };
  walk(document);
  return found.slice(0, ${MAX_HELD});
})()`
}

/** Checks the shape of what the page answered to `formTextScript`; null when it is not an answer (the caller then treats the page as unreadable). */
export function parseHeldText(raw: unknown): HeldText[] | null {
  if (!Array.isArray(raw)) return null
  const held: HeldText[] = []
  for (const entry of raw.slice(0, MAX_HELD)) {
    if (typeof entry !== 'object' || entry === null) return null
    const e = entry as Record<string, unknown>
    if (typeof e.text !== 'string') return null
    held.push({ ref: typeof e.ref === 'string' && REF.test(e.ref) ? e.ref : null, text: e.text, field: typeof e.field === 'string' ? e.field.slice(0, 60) : '' })
  }
  return held
}

/** The places that hold text, in words for the AI and the log: what each is and how long its text is. Never the text itself. */
export function describeHeld(held: readonly HeldText[]): string {
  const shown = held.slice(0, 2).map((h) => `${h.field || 'a field'}, ${h.text.length} characters`)
  return held.length > 2 ? `${shown.join('; ')}; and ${held.length - 2} more` : shown.join('; ')
}
