/**
 * Pure, framework-agnostic DOM translation engine.
 *
 * Operates on minimal structural DOM interfaces so it runs identically against real browser nodes
 * and lightweight unit-test doubles (under Vitest's Node environment).
 *
 * Invariants:
 * - Never removes, inserts or moves DOM nodes (safe with React Fiber reconciliation).
 * - Never touches `<code>`, `<pre>`, `<kbd>`, `<samp>`, `<textarea>` content, `<input>` values,
 *   `[contenteditable]`, `[data-no-i18n]`, or `[translate="no"]`.
 * - Tracks every modified text node and attribute in WeakMaps so switching `ru -> en` restores
 *   every original English string losslessly.
 * - Handles multi-text-node JSX runs (e.g. `Showing {a} of {b}`) while keeping dynamic values
 *   in their original text-node slots whenever possible.
 */

import type { UiLanguage } from '../language'
import { translateText } from './translate'

export const TEXT_NODE = 3
export const ELEMENT_NODE = 1

export interface DomNodeLike {
  readonly nodeType: number
  nodeValue: string | null
  readonly parentElement: DomElementLike | null
  readonly childNodes: ArrayLike<DomNodeLike>
}

export interface DomElementLike extends DomNodeLike {
  readonly tagName: string
  readonly isContentEditable?: boolean
  getAttribute(name: string): string | null
  setAttribute(name: string, value: string): void
  hasAttribute(name: string): boolean
}

export interface DomMutationLike {
  readonly type: 'characterData' | 'childList' | 'attributes' | string
  readonly target: DomNodeLike
  readonly attributeName?: string | null
  readonly addedNodes?: ArrayLike<DomNodeLike>
}

export const TRANSLATABLE_ATTRIBUTES = ['placeholder', 'title', 'aria-label'] as const
type TranslatableAttr = (typeof TRANSLATABLE_ATTRIBUTES)[number]

/** Elements whose text children are code, scripts, styles, or raw input values and must never be translated. */
const SKIP_TEXT_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'TEXTAREA', 'CODE', 'PRE', 'SAMP', 'KBD'])

/** Elements whose entire subtree (including attributes) is completely skipped. */
const SKIP_SUBTREE_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'CODE', 'PRE', 'SAMP', 'KBD'])

interface TextRecord {
  source: string
  rendered: string
}

interface AttrRecord {
  source: string
  rendered: string
}

function isElement(node: DomNodeLike | null | undefined): node is DomElementLike {
  return Boolean(node && node.nodeType === ELEMENT_NODE)
}

function isText(node: DomNodeLike | null | undefined): node is DomNodeLike {
  return Boolean(node && node.nodeType === TEXT_NODE)
}

function isOptedOutElement(el: DomElementLike): boolean {
  if (SKIP_SUBTREE_TAGS.has(el.tagName.toUpperCase())) return true
  if (el.hasAttribute('data-no-i18n') && el.getAttribute('data-no-i18n') !== 'false') return true
  if (el.getAttribute('translate') === 'no') return true
  const editable = el.getAttribute('contenteditable')
  if (el.isContentEditable === true || editable === '' || editable === 'true' || editable === 'plaintext-only') return true
  return false
}

function isInsideOptOut(node: DomNodeLike): boolean {
  let cur: DomElementLike | null = isElement(node) ? node : node.parentElement
  while (cur) {
    if (isOptedOutElement(cur)) return true
    cur = cur.parentElement
  }
  return false
}

/** A source slot whose text stands unchanged in the translated string, and where it stands there. */
interface SlotAnchor {
  slot: number
  start: number
  end: number
  text: string
}

/** Finds, in order, the slots whose text the translation kept verbatim. */
function findAnchors(sources: readonly string[], translated: string): SlotAnchor[] {
  const anchors: SlotAnchor[] = []
  let cursor = 0
  for (let i = 0; i < sources.length; i++) {
    const src = sources[i]
    // Candidate dynamic anchor: contains at least one alphanumeric character and is not purely English prose words
    // that disappeared in translation. Checking exact substring match in `translated` handles numbers, paths, handles,
    // brand names, and formatted dates cleanly.
    if (!src || !/[\p{L}\p{N}]/u.test(src)) continue
    const idx = translated.indexOf(src, cursor)
    if (idx === -1) continue
    anchors.push({ slot: i, start: idx, end: idx + src.length, text: src })
    cursor = idx + src.length
  }
  return anchors
}

/** Puts the anchors into their own slots and the text between them into the slots between; null when some text has no slot to go to. */
function fillAroundAnchors(slotCount: number, anchors: readonly SlotAnchor[], translated: string): string[] | null {
  const out = new Array<string>(slotCount).fill('')
  let nextSlot = 0
  let prevEnd = 0

  for (const anchor of anchors) {
    const gapText = translated.slice(prevEnd, anchor.start)
    if (gapText.length > 0) {
      if (nextSlot >= anchor.slot) return null
      out[nextSlot] = gapText
    }
    out[anchor.slot] = anchor.text
    nextSlot = anchor.slot + 1
    prevEnd = anchor.end
  }

  const tailText = translated.slice(prevEnd)
  if (tailText.length > 0) {
    if (nextSlot >= slotCount) return null
    out[nextSlot] = tailText
  }
  return out
}

/**
 * Distributes a translated multi-slot string back across the original text-node slots,
 * keeping verbatim dynamic slots (numbers, handles, dates, paths) in their own DOM text nodes
 * whenever they appear in order inside `translated`. Falls back to placing all text in slot 0.
 */
export function distributeAcrossSlots(sources: readonly string[], translated: string): string[] {
  if (sources.length <= 1) return [translated]

  const anchors = findAnchors(sources, translated)
  if (anchors.length > 0) {
    const out = fillAroundAnchors(sources.length, anchors, translated)
    if (out && out.join('') === translated) return out
  }

  const fallback = new Array<string>(sources.length).fill('')
  fallback[0] = translated
  return fallback
}

/** What a batch of mutations asks to be translated again. Sets, because one batch often names the same node several times. */
interface MutationWork {
  readonly mutatedTextNodes: Set<DomNodeLike>
  readonly parentsToReconcile: Set<DomElementLike>
  readonly elementsToWalk: Set<DomElementLike>
  readonly attrUpdates: { el: DomElementLike; attr: TranslatableAttr }[]
}

function collectTextChange(node: DomNodeLike, work: MutationWork): void {
  if (!isText(node)) return
  work.mutatedTextNodes.add(node)
  if (node.parentElement) work.parentsToReconcile.add(node.parentElement)
}

function collectChildChange(target: DomNodeLike, addedNodes: ArrayLike<DomNodeLike> | undefined, work: MutationWork): void {
  if (isElement(target)) work.parentsToReconcile.add(target)
  if (!addedNodes) return
  for (let i = 0; i < addedNodes.length; i++) {
    const added = addedNodes[i]
    if (isElement(added)) work.elementsToWalk.add(added)
    else if (isText(added) && added.parentElement) work.parentsToReconcile.add(added.parentElement)
  }
}

function collectAttrChange(target: DomNodeLike, name: string | null | undefined, work: MutationWork): void {
  if (!isElement(target)) return
  const attr = TRANSLATABLE_ATTRIBUTES.find((known) => known === name)
  if (attr) work.attrUpdates.push({ el: target, attr })
}

function collectMutationWork(mutations: readonly DomMutationLike[]): MutationWork {
  const work: MutationWork = { mutatedTextNodes: new Set(), parentsToReconcile: new Set(), elementsToWalk: new Set(), attrUpdates: [] }
  for (const m of mutations) {
    if (m.type === 'characterData') collectTextChange(m.target, work)
    else if (m.type === 'childList') collectChildChange(m.target, m.addedNodes, work)
    else if (m.type === 'attributes') collectAttrChange(m.target, m.attributeName, work)
  }
  return work
}

export class DomTranslationSession {
  private readonly textRecords = new WeakMap<DomNodeLike, TextRecord>()
  private readonly attrRecords = new WeakMap<DomElementLike, Partial<Record<TranslatableAttr, AttrRecord>>>()

  /** Translates all eligible text nodes and attributes inside `root`. */
  translateSubtree(root: DomElementLike, lang: UiLanguage): void {
    if (lang === 'en') {
      this.restoreSubtree(root)
      return
    }
    this.walkTranslate(root, lang)
  }

  /** Restores all previously translated text nodes and attributes inside `root` back to their original English. */
  restoreSubtree(root: DomElementLike): void {
    this.restoreElementAttrs(root)
    const children = root.childNodes
    for (let i = 0; i < children.length; i++) {
      const child = children[i]
      if (isText(child)) {
        this.restoreText(child)
      } else if (isElement(child)) {
        this.restoreSubtree(child)
      }
    }
  }

  private restoreText(node: DomNodeLike): void {
    const rec = this.textRecords.get(node)
    if (!rec) return
    if ((node.nodeValue ?? '') === rec.rendered) node.nodeValue = rec.source
    this.textRecords.delete(node)
  }

  /** Processes a batch of MutationObserver records while active in a non-English language. */
  applyMutations(mutations: readonly DomMutationLike[], lang: UiLanguage): void {
    if (lang === 'en') return
    const { mutatedTextNodes, parentsToReconcile, elementsToWalk, attrUpdates } = collectMutationWork(mutations)

    for (const { el, attr } of attrUpdates) {
      if (!isInsideOptOut(el)) this.translateAttr(el, attr, lang, true)
    }

    for (const el of elementsToWalk) {
      if (!isInsideOptOut(el)) this.walkTranslate(el, lang)
    }

    for (const parent of parentsToReconcile) {
      if (!isInsideOptOut(parent) && !SKIP_TEXT_TAGS.has(parent.tagName.toUpperCase())) {
        this.translateChildTextRuns(parent, lang, mutatedTextNodes)
      }
    }
  }

  private walkTranslate(el: DomElementLike, lang: UiLanguage): void {
    if (isOptedOutElement(el)) return

    for (const attr of TRANSLATABLE_ATTRIBUTES) {
      this.translateAttr(el, attr, lang, false)
    }

    const skipChildrenText = SKIP_TEXT_TAGS.has(el.tagName.toUpperCase())
    if (!skipChildrenText) {
      this.translateChildTextRuns(el, lang, EMPTY_NODE_SET)
    }

    const children = el.childNodes
    for (let i = 0; i < children.length; i++) {
      const child = children[i]
      if (isElement(child)) this.walkTranslate(child, lang)
    }
  }

  private translateAttr(el: DomElementLike, attr: TranslatableAttr, lang: UiLanguage, forcedExternal: boolean): void {
    const raw = el.getAttribute(attr)
    if (raw === null) {
      this.forgetAttr(el, attr)
      return
    }

    const rec = this.attrRecords.get(el)?.[attr]
    const source = !forcedExternal && rec && raw === rec.rendered ? rec.source : raw
    const translated = translateText(source, lang)
    if (translated === source) {
      this.forgetAttr(el, attr)
      return
    }

    if (raw !== translated) el.setAttribute(attr, translated)
    this.rememberAttr(el, attr, { source, rendered: translated })
  }

  private rememberAttr(el: DomElementLike, attr: TranslatableAttr, record: AttrRecord): void {
    const map = this.attrRecords.get(el)
    if (map) map[attr] = record
    else this.attrRecords.set(el, { [attr]: record })
  }

  private forgetAttr(el: DomElementLike, attr: TranslatableAttr): void {
    const map = this.attrRecords.get(el)
    if (map) delete map[attr]
  }

  private restoreElementAttrs(el: DomElementLike): void {
    const map = this.attrRecords.get(el)
    if (!map) return
    for (const attr of TRANSLATABLE_ATTRIBUTES) {
      const rec = map[attr]
      if (!rec) continue
      if (el.getAttribute(attr) === rec.rendered) {
        el.setAttribute(attr, rec.source)
      }
      delete map[attr]
    }
    this.attrRecords.delete(el)
  }

  private translateChildTextRuns(parent: DomElementLike, lang: UiLanguage, mutatedNodes: ReadonlySet<DomNodeLike>): void {
    const children = parent.childNodes
    let run: DomNodeLike[] = []

    const flush = (): void => {
      if (run.length === 0) return
      this.translateRun(run, lang, mutatedNodes)
      run = []
    }

    for (let i = 0; i < children.length; i++) {
      const child = children[i]
      if (isText(child)) {
        run.push(child)
      } else {
        flush()
      }
    }
    flush()
  }

  private translateRun(run: readonly DomNodeLike[], lang: UiLanguage, mutatedNodes: ReadonlySet<DomNodeLike>): void {
    const sources = run.map((node) => this.sourceOf(node, mutatedNodes))

    if (run.length === 1) {
      const translated = translateText(sources[0], lang)
      if (translated !== sources[0]) this.renderText(run[0], sources[0], translated)
      else this.textRecords.delete(run[0])
      return
    }

    const joined = sources.join('')
    const joinedTranslated = translateText(joined, lang)
    if (joinedTranslated !== joined) {
      const parts = distributeAcrossSlots(sources, joinedTranslated)
      run.forEach((node, i) => this.renderText(node, sources[i], parts[i]))
      return
    }

    // Combined run didn't match as a single template: translate any individual UI nodes in the run.
    run.forEach((node, i) => this.translateNodeOfRun(node, sources[i], lang))
  }

  /** The English text of a node: what the page wrote, unless the node still shows the translation this session put there. */
  private sourceOf(node: DomNodeLike, mutatedNodes: ReadonlySet<DomNodeLike>): string {
    const current = node.nodeValue ?? ''
    if (mutatedNodes.has(node)) return current
    const rec = this.textRecords.get(node)
    return rec && current === rec.rendered ? rec.source : current
  }

  private renderText(node: DomNodeLike, source: string, rendered: string): void {
    if ((node.nodeValue ?? '') !== rendered) node.nodeValue = rendered
    this.textRecords.set(node, { source, rendered })
  }

  private translateNodeOfRun(node: DomNodeLike, source: string, lang: UiLanguage): void {
    const translated = translateText(source, lang)
    if (translated !== source) {
      this.renderText(node, source, translated)
      return
    }
    // If previously merged into another node (e.g., node was cleared), restore its own source now.
    const rec = this.textRecords.get(node)
    if (rec && (node.nodeValue ?? '') === rec.rendered && rec.rendered !== source) {
      node.nodeValue = source
    }
    this.textRecords.delete(node)
  }
}

const EMPTY_NODE_SET: ReadonlySet<DomNodeLike> = new Set()
