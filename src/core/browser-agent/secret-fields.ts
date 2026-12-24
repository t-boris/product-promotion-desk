// Which fields of a page are for a password (REQ-012), as a piece of script. One test for the camera of a visit, which keeps no picture while such a field
// is on the page, and for the tools of the AI, which never type into one and never see what it holds.

/** Where a page's own window remembers which fields were for a password: a "show password" button turns the type to text, or draws another field instead. */
const MEMORY = '__ppdSecretFields'

/**
 * Statements that define, for the script they stand in: `ppdRoots` (the document and its open shadow roots), `ppdInputs`, `ppdShown(el)` and
 * `ppdSecret(el)`. A field is one for a password when its type says so, when it was one once in this document, when its name says so, or when it holds
 * what a password field held. The values never leave the page.
 */
export function secretFieldStatements(): string {
  return `
  let memory = window.${MEMORY};
  if (!memory) {
    memory = { fields: new WeakSet(), keys: new Set(), values: new Set() };
    Object.defineProperty(window, '${MEMORY}', { value: memory, enumerable: false });
    new MutationObserver((changes) => {
      for (const change of changes) if (String(change.oldValue).toLowerCase() === 'password') memory.fields.add(change.target);
    }).observe(document, { subtree: true, attributes: true, attributeFilter: ['type'], attributeOldValue: true });
  }
  const PPD_WORDS = /passw|passwd|passcode|passphrase|pwd|(^|[^a-z])pass([^a-z]|$)|парол|contrase|kennwort|senha|mot.?de.?passe/i;
  const PPD_TEXT = /^(text|password|email|tel|number|search|url|)$/;
  const ppdRoots = [document];
  for (let i = 0; i < ppdRoots.length; i += 1) for (const el of ppdRoots[i].querySelectorAll('*')) if (el.shadowRoot) ppdRoots.push(el.shadowRoot);
  const ppdInputs = ppdRoots.flatMap((root) => [...root.querySelectorAll('input, textarea')]).filter((el) => el.tagName === 'TEXTAREA' || PPD_TEXT.test(el.type));
  const ppdShown = (el) => {
    const box = el.getBoundingClientRect();
    if (box.width < 2 || box.height < 2) return false;
    if (box.right + window.scrollX <= 0 || box.bottom + window.scrollY <= 0) return false;
    return el.checkVisibility ? el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) : true;
  };
  const ppdKey = (el) => (el.name || el.id ? (el.form ? el.form.getAttribute('action') || '' : '') + '|' + (el.name || '') + '|' + (el.id || '') : '');
  for (const el of ppdInputs) {
    if (el.type !== 'password' && !memory.fields.has(el)) continue;
    memory.fields.add(el);
    if (ppdKey(el)) memory.keys.add(ppdKey(el));
    if (el.value.length > 3) memory.values.add(el.value);
  }
  const ppdSecret = (el) => memory.fields.has(el) || (ppdKey(el) !== '' && memory.keys.has(ppdKey(el))) || /(current|new)-password/.test(el.getAttribute('autocomplete') || '') ||
    PPD_WORDS.test([el.name, el.id, el.getAttribute('placeholder'), el.getAttribute('aria-label')].join(' ')) ||
    (el.value.length > 3 && memory.values.has(el.value)) || !['none', '', undefined].includes(getComputedStyle(el).webkitTextSecurity);`
}

/** The labels of the listed fields that are for a password: what they hold is never shown to the AI. */
export function secretRefsScript(): string {
  return `(() => { /* ppd-secret-refs */ ${secretFieldStatements()}
  return ppdInputs.filter((el) => el.hasAttribute('data-ppd-ref') && ppdSecret(el)).map((el) => el.getAttribute('data-ppd-ref'));
})()`
}
