// How a script finds its element inside a page: through open shadow roots, by a selector or by the label a snapshot gave it. Statements of
// the scripts the browser service sends (page-scripts.ts, typing-scripts.ts), so they are text and not functions of the application.

/** Defines `deepQuery(selector, root)` in the page. */
export const DEEP_QUERY = `
const deepQuery = (selector, root) => {
  const direct = root.querySelector(selector);
  if (direct) return direct;
  for (const host of root.querySelectorAll('*')) {
    if (host.shadowRoot) {
      const found = deepQuery(selector, host.shadowRoot);
      if (found) return found;
    }
  }
  return null;
};`

const REF = /^e\d{1,4}$/

/** The label of a snapshot element as a selector. Throws for anything that is not a label, so a selector can never get in. */
export function refSelector(ref: string): string {
  if (!REF.test(ref)) throw new Error(`Not an element label: ${ref}`)
  return JSON.stringify(`[data-ppd-ref="${ref}"]`)
}

/** Defines `el`, the labelled element, or leaves the script with `not_found`. */
export const FIND_REF = (ref: string): string => `${DEEP_QUERY}
  const el = deepQuery(${refSelector(ref)}, document);
  if (!el) return { ok: false, reason: 'not_found' };`
