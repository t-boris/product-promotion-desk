// The script that fills a sign-in form (DEC-014), run inside the page. Its parts are text put together into one script: the page has nothing
// but what is in that text. The only dynamic parts are JSON literals.

/** What the page needs to work a form: find elements through open shadow roots, tell what a person can use, and set a value as a page framework expects. */
const FORM_TOOLS = `  const all = (selector, root) => {
    const found = [...root.querySelectorAll(selector)];
    for (const el of root.querySelectorAll('*')) if (el.shadowRoot) found.push(...all(selector, el.shadowRoot));
    return found;
  };
  const shown = (el) => {
    const r = el.getBoundingClientRect();
    const s = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none';
  };
  const usable = (el) => shown(el) && !el.disabled && !el.readOnly;
  const enabledButton = (el) => usable(el) && el.getAttribute('aria-disabled') !== 'true';
  const set = (el, value) => {
    el.scrollIntoView({ block: 'center' });
    el.focus();
    const prev = el.value;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, value);
    if (el._valueTracker && typeof el._valueTracker.setValue === 'function') el._valueTracker.setValue(prev);
    el.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, inputType: 'insertText', data: value }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return el.value === value;
  };`

/** Which fields of the page are the password (`pass`) and the name (`user`). */
const FIND_FIELDS = `  const inputs = all('input', document).filter(usable);
  const pass = inputs.find((i) => i.type === 'password');
  const textual = (i) => ['text', 'email', 'tel', ''].includes(i.type) && !/search|query|captcha|otp|code|zip|postal/i.test((i.name || '') + ' ' + (i.id || '') + ' ' + (i.getAttribute('aria-label') || ''));
  const named = (i) => /username|email|login|user|identifier|phone/i.test((i.autocomplete || '') + ' ' + (i.name || '') + ' ' + (i.id || '') + ' ' + i.type);
  let candidates = inputs.filter(textual);
  if (pass) {
    const scope = pass.form ? candidates.filter((i) => i.form === pass.form) : candidates;
    candidates = scope.filter((i) => i.compareDocumentPosition(pass) & Node.DOCUMENT_POSITION_FOLLOWING);
  }
  const user = candidates.find(named) || candidates[candidates.length - 1];`

/** `submit(form)`: presses the form's own sign-in button, or sends the form when it has none. */
const SUBMIT_FORM = `  const findSubmit = (container) => {
    const buttons = all('button, input[type=submit], [role=button]', container || document).filter(shown);
    const label = (b) => ((b.innerText || b.value || b.getAttribute('aria-label') || '') + '').trim();
    return buttons.find((b) => b.type === 'submit' && !/google|apple|facebook|microsoft|forgot|sign ?up|register|create/i.test(label(b)))
      || buttons.find((b) => /^(log ?in|sign ?in|continue|next|submit)\\b/i.test(label(b)) && !/google|apple|facebook|microsoft/i.test(label(b)))
      || null;
  };

  const submit = async (container) => {
    // A form the browser itself would refuse to send (a required or malformed field) is left to the owner.
    if (container && container.checkValidity && !container.checkValidity()) return false;
    // Wait briefly for React/SPA frameworks to flush input state and remove disabled / aria-disabled="true" from the submit button.
    let wanted = findSubmit(container);
    for (let wait = 0; wait < 16 && wanted && !enabledButton(wanted); wait++) {
      await new Promise((r) => setTimeout(r, 50));
      wanted = findSubmit(container);
    }
    if (wanted && enabledButton(wanted)) {
      wanted.click();
      return true;
    }
    if (container && container.requestSubmit) {
      container.requestSubmit();
      return true;
    }
    return false;
  };`

/**
 * Fills the sign-in form of the page and submits it once (DEC-014). The credentials and the allowed hosts are JSON literals.
 * The page itself checks where it is before touching a field: a top-level https page on one of the hosts, nothing else, so a
 * redirect between the check made by the caller and this script cannot send the password anywhere. It answers with a
 * status only, never with a value.
 *
 * Forms differ: one page may ask for the name and the password together, another asks for the name first and the password
 * on the next step (answered with `next_step`, and the caller runs it again). Fields are recognized by their standard
 * hints (`type`, `autocomplete`, `name`), and open shadow roots are searched too.
 */
export function signInScript(form: { username: string; password: string; hosts: string[] }): string {
  return `(async () => {
  const hosts = ${JSON.stringify(form.hosts)};
  const username = ${JSON.stringify(form.username)};
  const password = ${JSON.stringify(form.password)};
  if (window.top !== window || location.protocol !== 'https:') return { status: 'wrong_host' };
  const host = location.hostname.toLowerCase();
  if (!hosts.some((h) => host === h || host.endsWith('.' + h))) return { status: 'wrong_host' };

${FORM_TOOLS}

  if (all('iframe[src*="recaptcha"], iframe[src*="hcaptcha"], iframe[src*="arkoselabs"], iframe[src*="challenges.cloudflare.com"], .g-recaptcha, .h-captcha, [data-sitekey]', document).some(shown)) {
    return { status: 'captcha' };
  }

${FIND_FIELDS}

${SUBMIT_FORM}

  if (!pass) {
    if (!user || !named(user)) return { status: 'no_form' };
    if (!set(user, username)) return { status: 'no_form' };
    return { status: (await submit(user.form)) ? 'next_step' : 'no_form' };
  }
  if (user && !set(user, username)) return { status: 'no_form' };
  if (!set(pass, password)) return { status: 'no_form' };
  return { status: (await submit(pass.form)) ? 'submitted' : 'no_form' };
})()`
}
