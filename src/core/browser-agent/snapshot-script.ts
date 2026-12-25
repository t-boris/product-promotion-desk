// The script that looks at a page (see snapshot.ts). It is sent to the page as one text and runs there as one function, so its parts below are pieces of that
// text and not functions of this application: a part uses the names the parts before it declare, and nothing of this module but the limits written into it.

import {
  MAX_ACCEPT,
  MAX_ALERTS,
  MAX_BOX_NODES,
  MAX_HREF,
  MAX_LINKS,
  MAX_LINKS_OF_A_LIST,
  MAX_NAME,
  MAX_NEAR,
  MAX_OPTIONS,
  MAX_OPTION_ELEMENTS,
  MAX_PICTURES,
  MAX_PICTURE_ALT,
  MAX_PICTURE_URL,
  MAX_POST_TEXT,
  MAX_STATS,
  MAX_TEXT,
  MAX_VALUE,
  MIN_PICTURE_HEIGHT,
  MIN_PICTURE_WIDTH,
  SNAPSHOT_MAX_ELEMENTS
} from './snapshot-model'

/** `list`: the look is at a list of people: more links are listed, and the scroll state of the open dialog's own box is read. Other looks are as they were. */
export interface SnapshotOptions {
  list?: boolean
}

/** How the script finds elements (shadow roots too), tells what is shown and where an element sits, and cleans a text. */
const FINDING_AND_READING = `  const all = (selector, root) => {
    const found = [...root.querySelectorAll(selector)];
    for (const el of root.querySelectorAll('*')) if (el.shadowRoot) found.push(...all(selector, el.shadowRoot));
    return found;
  };
  const shown = (el) => {
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return false;
    for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
      const s = getComputedStyle(n);
      if (s.display === 'none' || s.visibility === 'hidden' || s.opacity === '0') return false;
    }
    return true;
  };
  // Where an element sits: the form around it (numbered by this look) and the thing, a comment or a post, that the site marks around it.
  const forms = new Map();
  const above = (n) => n.parentElement || (n.getRootNode && n.getRootNode().host) || null;
  const placeOf = (el) => {
    let form = null;
    let parent = null;
    for (let n = el, hops = 0; n && n.nodeType === 1 && hops < 80; n = above(n), hops++) {
      if (form === null && (n.tagName === 'FORM' || n.getAttribute('role') === 'form')) { if (!forms.has(n)) forms.set(n, forms.size + 1); form = forms.get(n); }
      if (parent === null) { const id = n.getAttribute('data-fullname') || ''; if (/^t\\d_[a-z0-9]{1,13}$/i.test(id)) parent = id.toLowerCase(); }
    }
    return { form: form, parent: parent };
  };
  const clean = (value, max) => String(value || '').replace(/\\s+/g, ' ').trim().slice(0, max);
  // A site often repeats the label for screen readers ("Password Password"): the name is the text once.
  const once = (text) => { const w = text.split(' '); const h = w.length / 2; return w.length > 1 && w.length % 2 === 0 && w.slice(0, h).join(' ') === w.slice(h).join(' ') ? w.slice(0, h).join(' ') : text; };`

/** The name of a control that has only an icon. */
const NAME_OF_AN_ICON = `  // Icon-only controls (like Instagram's sidebar <a role="link"><svg aria-label="New post"><title>New post</title></svg></a>)
  // put their accessible name on a non-interactive child SVG, image or icon span rather than on the outer control itself.
  const innerName = (el) => {
    const pick = (sel) => (el.querySelector && el.querySelector(sel)) || (el.shadowRoot && el.shadowRoot.querySelector && el.shadowRoot.querySelector(sel)) || null;
    const attr = (node, name) => (node && typeof node.getAttribute === 'function' ? clean(node.getAttribute(name), ${MAX_NAME}) : '');
    const iconAria = attr(pick('svg[aria-label], [role=img][aria-label]'), 'aria-label');
    if (iconAria) return iconAria;
    const svgTitle = pick('svg title');
    if (svgTitle && typeof svgTitle.textContent === 'string' && clean(svgTitle.textContent, ${MAX_NAME})) return clean(svgTitle.textContent, ${MAX_NAME});
    const childAria = attr(pick('[aria-label]:not(a):not(button):not([role=button]):not([role=link]):not(input):not(textarea):not(select)'), 'aria-label');
    if (childAria) return childAria;
    const imgAlt = attr(pick('img[alt]:not([alt=""])'), 'alt');
    if (imgAlt) return imgAlt;
    const childTitle = attr(pick('[title]:not(a):not(button):not([role=button]):not([role=link]):not(input):not(textarea):not(select)'), 'title');
    if (childTitle) return childTitle;
    return '';
  };`

/** What a person could use on the page, in the order it is listed. */
const ORDER_OF_ELEMENTS = `  const selector = 'a[href],button,input,select,textarea,summary,[role=button],[role=link],[role=checkbox],[role=radio],[role=tab],[role=menuitem],[role=switch],[role=combobox],[role=option],[role=textbox],[contenteditable=true],[contenteditable=""],[contenteditable="plaintext-only"],[onclick]';
  let counter = window.__ppdRefCounter || 0;
  const elements = [];
  let links = 0;
  let options = 0;
  // What a person sees comes first: the elements on the screen, then the rest of the page. A dialog that a site builds at the end of the page
  // would otherwise be cut off by the limit while the page's hundred links before it are all listed.
  const vw = window.innerWidth, vh = window.innerHeight;
  const onScreen = (el) => { const r = el.getBoundingClientRect(); return r.bottom > 0 && r.top < vh && r.right > 0 && r.left < vw; };
  const candidates = all(selector, document);
  // An open dialog covers the page behind it: what is in it comes before what is behind it, and a file input comes first wherever it is (a site hides
  // it, with no size and no place on the screen, and a file goes into the input itself).
  const dialogs = all('[role=dialog],[aria-modal=true],dialog[open]', document).filter(shown);
  const inDialog = (el) => dialogs.some((d) => d.contains && d.contains(el));
  const isFile = (el) => el.tagName.toLowerCase() === 'input' && (el.getAttribute('type') || '').toLowerCase() === 'file';
  const front = [];
  const visible = [];
  const hidden = [];
  for (const el of candidates) (isFile(el) || (onScreen(el) && inDialog(el)) ? front : onScreen(el) ? visible : hidden).push(el);`

/** In the loop over the elements: what the element is and what it is called. */
const ROLE_AND_NAME = `    const roleAttr = el.getAttribute('role');
    // A form field keeps its field role even when the site gives it another (an input with role=combobox is still typed into). An editable
    // element (an editor built on a div) is a text box, whatever its tag: the application tells a field from any other element by this.
    const editable = tag !== 'input' && tag !== 'textarea' && el.isContentEditable === true;
    const role = tag === 'input' ? 'input:' + (type || 'text') : tag === 'textarea' || tag === 'select' ? tag : editable && (!roleAttr || roleAttr === 'textbox') ? 'textbox' : roleAttr || (tag === 'a' ? 'link' : tag);
    const labelledBy = (el.getAttribute('aria-labelledby') || '').split(' ').map((id) => { const t = id && document.getElementById(id); return t ? t.innerText : ''; }).join(' ');
    const label = el.labels && el.labels[0] ? el.labels[0].innerText : '';
    const name = once(clean(el.getAttribute('aria-label') || labelledBy || label || el.innerText || el.placeholder || el.title || el.name || (type === 'submit' || type === 'button' ? el.value : '') || innerName(el), ${MAX_NAME}));
    const item = { ref: ref, role: role, name: name };`

/** In the loop over the elements: where a link goes, what a field holds, and whether pressing the element submits its form. */
const LINK_AND_VALUE = `    if (tag === 'a' && !isActionAnchor) {
      try { const u = new URL(rawHref, location.href); item.to = u.host === location.host ? u.pathname.slice(0, 40) : u.host; if (u.href.length <= ${MAX_HREF}) item.href = u.href; } catch (e) { /* not a link we can describe */ }
    }
    if (type === 'checkbox' || type === 'radio' || roleAttr === 'checkbox' || roleAttr === 'radio' || roleAttr === 'switch') item.checked = el.checked === true || el.getAttribute('aria-checked') === 'true';
    else if ((tag === 'input' || tag === 'textarea') && type !== 'password' && type !== 'submit' && type !== 'button' && el.value) item.value = clean(el.value, ${MAX_VALUE});
    else if (tag === 'select') item.value = clean(el.options[el.selectedIndex] ? el.options[el.selectedIndex].textContent : '', ${MAX_VALUE});
    if (roleAttr === 'combobox' && tag !== 'input') { const held = clean(el.innerText, ${MAX_VALUE}); if (held && held !== name) item.value = held.replace(name, '').trim() || held; }
    if (tag === 'select') item.options = [...el.options].slice(0, ${MAX_OPTIONS}).map((o) => clean(o.textContent, 40)).filter((t) => t !== '');
    if (((tag === 'button' && el.type === 'submit' && el.form) || (tag === 'input' && (type === 'submit' || type === 'image')))) item.submits = true;`

/** In the loop over the elements: what a file input is for and what it takes. */
const FILE_INPUT = `    // A file input is usually hidden and has no name of its own: what stands around it says what it is for (a post's pictures, a profile photo).
    if (tag === 'input' && type === 'file') {
      // The nearest two containers that say something (a label or a heading): a form with no heading around the input does not hide the dialog around it.
      const says = [];
      // A site often builds its form of named components (post-composer-toolbar-button-image) and leaves the input with no label of its own: the names of
      // the two nearest ones say what the input belongs to.
      const parts = [];
      for (let n = above(el), hops = 0; n && n.nodeType === 1 && hops < 40 && (says.length < 2 || parts.length < 2); n = above(n), hops++) {
        if (parts.length < 2 && n.tagName && n.tagName.indexOf('-') > 0) parts.push(n.tagName.toLowerCase());
        if (says.length >= 2 || !n.matches || !n.matches('[role=dialog],dialog,form,section,[role=region],fieldset')) continue;
        const heading = n.querySelector ? n.querySelector('h1,h2,h3,[role=heading],legend') : null;
        const bit = [n.getAttribute('aria-label'), heading && heading.innerText].filter(Boolean).join(' ');
        if (bit) says.push(bit);
      }
      // What the site named the input in its own code (name, id) is a word of what it is for (profile_pic), and the file it takes is a hint too.
      const code = [el.getAttribute('name'), el.getAttribute('id')].filter((v) => v && /^[A-Za-z][\\w.:-]{2,40}$/.test(v)).join(' ');
      const near = clean([code, ...parts, ...says, el.title].filter(Boolean).join(' '), ${MAX_NEAR});
      if (near) item.near = near;
      // What it takes decides which of several inputs of one form is the one for pictures: a site keeps one for pictures, one for videos, one for its gallery.
      const accept = clean(el.getAttribute('accept'), ${MAX_ACCEPT});
      if (accept) item.accepts = accept;
      item.several = el.multiple === true || el.getAttribute('multiple') !== null;
    }`

/** In the loop over the elements: the form and the thing it is in, and the state it is in. */
const PLACE_AND_STATE = `    const place = placeOf(el);
    if (place.form !== null) item.form = place.form;
    if (place.parent !== null) item.parent = place.parent;
    if (!onScreen(el) && !(tag === 'input' && type === 'file')) item.offscreen = true;
    if (el.disabled || el.getAttribute('aria-disabled') === 'true') item.disabled = true;
    if (el.required || el.getAttribute('aria-required') === 'true') item.required = true;`

/** The list of the elements: which are left out, the label each gets, and what is said of it. */
function listOfElements(maxLinks: number): string {
  return `  for (const el of [...front, ...visible, ...hidden]) {
    if (elements.length >= ${SNAPSHOT_MAX_ELEMENTS}) break;
    const tag = el.tagName.toLowerCase();
    const type = (el.getAttribute('type') || '').toLowerCase();
    // A site hides its file input behind a nice button: it is listed anyway, because a file goes into the input itself.
    if (!shown(el) && !(tag === 'input' && type === 'file')) continue;
    if (tag === 'input' && type === 'hidden') continue;
    const rawHref = tag === 'a' ? (el.getAttribute('href') || '').trim() : '';
    const isActionAnchor = tag === 'a' && (rawHref === '' || rawHref === '#');
    if (tag === 'a' && !isActionAnchor && ++links > ${maxLinks}) continue;
    if (el.getAttribute('role') === 'option' && ++options > ${MAX_OPTION_ELEMENTS}) continue;
    let ref = el.getAttribute('data-ppd-ref');
    if (!ref) { ref = 'e' + (++counter); el.setAttribute('data-ppd-ref', ref); }
${ROLE_AND_NAME}
${LINK_AND_VALUE}
${FILE_INPUT}
${PLACE_AND_STATE}
    elements.push(item);
  }
  window.__ppdRefCounter = counter;`
}

/** The pictures of the page. */
const PICTURES = `  // The pictures a person sees on the page (a post's own pictures, not avatars or icons): where the site has them, so the application can keep a copy.
  const pictures = [];
  const pictureUrls = new Set();
  for (const img of all('img', document)) {
    if (pictures.length >= ${MAX_PICTURES}) break;
    const r = img.getBoundingClientRect();
    if (r.width < ${MIN_PICTURE_WIDTH} || r.height < ${MIN_PICTURE_HEIGHT} || !shown(img)) continue;
    const src = img.currentSrc || img.src || '';
    if (!/^https:\\/\\//i.test(src) || src.length > ${MAX_PICTURE_URL} || pictureUrls.has(src)) continue;
    pictureUrls.add(src);
    pictures.push({ src: src, alt: clean(img.alt || img.getAttribute('aria-label') || '', ${MAX_PICTURE_ALT}), width: Math.round(img.naturalWidth || r.width), height: Math.round(img.naturalHeight || r.height), offscreen: !onScreen(img) });
  }
  pictures.sort((a, b) => Number(a.offscreen) - Number(b.offscreen));`

/** The numbers the site shows for each post. */
const NUMBERS_OF_POSTS = `  // What the site itself says about each post it lists: its score and how many comments it has. The count of a post is what the site says, never a guess.
  const stats = [];
  for (const el of all('shreddit-post, div.thing[data-fullname]', document)) {
    if (stats.length >= ${MAX_STATS}) break;
    const link = el.getAttribute('permalink') || el.getAttribute('data-permalink') || '';
    if (link === '') continue;
    let href = '';
    try { href = new URL(link, location.href).href; } catch (e) { continue; }
    const score = el.getAttribute('score') !== null ? el.getAttribute('score') : el.getAttribute('data-score');
    const replies = el.getAttribute('comment-count') !== null ? el.getAttribute('comment-count') : el.getAttribute('data-comments-count');
    stats.push({ href: href, score: score === null ? null : Number(score), replies: replies === null ? null : Number(replies) });
  }`

/** The text of the post the page is about. */
const TEXT_OF_THE_POST = `  // The text of the post this page is about, as the site shows it: the application reads it from the page (the AI has no field to write it). Only the page of one
  // post gives one, and a site whose markup is not known gives none rather than a guess: for Reddit the page says so when a post has no text of its own.
  const block = (value) => String(value || '').replace(/\\r\\n?/g, '\\n').replace(/[ \\t\\f\\v]+/g, ' ').replace(/ *\\n */g, '\\n').replace(/\\n{3,}/g, '\\n\\n').trim().slice(0, ${MAX_POST_TEXT});
  let post = null;
  try {
    const path = location.pathname || '';
    const host = String(location.host || '').toLowerCase();
    const on = (name) => host === name || host.endsWith('.' + name);
    let text = null;
    if (on('reddit.com') && /\\/comments\\//.test(path)) {
      const shreddit = all('shreddit-post', document)[0];
      const classic = shreddit ? null : all('div.thing.link', document)[0];
      if (shreddit) {
        const part = shreddit.querySelector('[slot="text-body"]') || shreddit.querySelector('[id$="-post-rtjson-content"]');
        text = part ? part.innerText : '';
      } else if (classic) {
        const part = classic.querySelector('.usertext-body');
        text = part ? part.innerText : '';
      }
    } else if (on('instagram.com') && /^\\/(?:[^/]+\\/)?(?:p|reel|tv)\\//.test(path)) {
      const part = all('article h1, main h1', document)[0];
      if (part) text = part.innerText;
    } else if (on('threads.net') || on('threads.com')) {
      if (/\\/post\\//.test(path)) {
        const part = all('[data-pressable-container="true"]', document)[0];
        if (part) text = part.innerText;
      }
    } else if (path.length > 1) {
      const part = all('article', document)[0] || all('main, [role=main]', document)[0];
      if (part) text = part.innerText;
    }
    if (text !== null) post = { href: location.href, text: block(text) };
  } catch (e) { post = null; }`

/** The messages the site shows. */
const ALERTS = `  const seen = new Set();
  const alerts = [];
  for (const el of all('[role=alert],[role=status],[aria-live=assertive],[aria-live=polite],[data-error],[class*=error i],[id*=error i]', document)) {
    if (alerts.length >= ${MAX_ALERTS}) break;
    if (!shown(el)) continue;
    const text = clean(el.innerText, 200);
    if (text.length < 3 || seen.has(text)) continue;
    seen.add(text);
    alerts.push(text);
  }`

/** A visible human check, and the text of the page (a short page that asks for a proof is a check too). */
const HUMAN_CHECK_AND_TEXT = `  let humanCheck = '';
  for (const frame of all('iframe', document)) {
    const src = frame.getAttribute('src') || '';
    if (!/recaptcha|hcaptcha|arkoselabs|funcaptcha|captcha|challenge/i.test(src)) continue;
    if (frame.closest && frame.closest('.grecaptcha-badge')) continue;
    const r = frame.getBoundingClientRect();
    if (r.width < 40 || r.height < 40 || !shown(frame)) continue;
    humanCheck = 'a visible check frame (' + clean(src.replace(/^https?:\\/\\//, '').split('/')[0], 40) + ')';
    break;
  }
  const text = clean(document.body ? document.body.innerText : '', ${MAX_TEXT});
  if (humanCheck === '' && text.length < 600 && /verify you are (a )?human|are you a robot|not a robot|security check/i.test(text)) humanCheck = 'the page asks to prove you are human';`

/** Where the page is scrolled to and, for a look at a list, where the box of the open dialog is. */
function scrollPlaces(list: boolean): string {
  return `  const doc = document.scrollingElement || document.documentElement || { scrollTop: 0, scrollHeight: 0 };
  // A list of people opens in a dialog and scrolls in a box of its own: where that box is, so the end of the list can be seen.
  let box = null;
  if (${list ? 'true' : 'false'}) {
    for (const d of dialogs) {
      let best = null;
      const nodes = [d].concat(all('*', d));
      for (let i = 0; i < nodes.length && i < ${MAX_BOX_NODES}; i++) {
        const n = nodes[i];
        if (n.clientHeight < 40 || n.scrollHeight - n.clientHeight <= 4) continue;
        const flow = getComputedStyle(n).overflowY;
        if (flow !== 'auto' && flow !== 'scroll') continue;
        if (best === null || n.clientHeight > best.clientHeight) best = n;
      }
      box = best ? { top: Math.round(best.scrollTop), max: Math.max(0, Math.round(best.scrollHeight - best.clientHeight)) } : { top: 0, max: 0 };
      break;
    }
  }`
}

/** Read-only except for one thing: it writes data-ppd-ref on the elements it lists, so a later step can find them again. */
export function snapshotScript(options: SnapshotOptions = {}): string {
  const list = options.list === true
  return `(() => {
  /* agent-snapshot */
${FINDING_AND_READING}
${NAME_OF_AN_ICON}
${ORDER_OF_ELEMENTS}
${listOfElements(list ? MAX_LINKS_OF_A_LIST : MAX_LINKS)}

${PICTURES}

${NUMBERS_OF_POSTS}

${TEXT_OF_THE_POST}

${ALERTS}

${HUMAN_CHECK_AND_TEXT}
${scrollPlaces(list)}
  return { box: box, url: location.href, title: clean(document.title, 120), text: text, alerts: alerts, humanCheck: humanCheck, elements: elements, pictures: pictures, stats: stats, post: post, scroll: { top: Math.round(doc.scrollTop), max: Math.max(0, Math.round(doc.scrollHeight - window.innerHeight)) } };
})()`
}
