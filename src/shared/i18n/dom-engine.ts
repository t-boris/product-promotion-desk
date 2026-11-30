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

/**
 * Distributes a translated multi-slot string back across the original text-node slots,
 * keeping verbatim dynamic slots (numbers, handles, dates, paths) in their own DOM text nodes
 * whenever they appear in order inside `translated`. Falls back to placing all text in slot 0.
 */
export function distributeAcrossSlots(sources: readonly string[], translated: string): string[] {
  if (sources.length <= 1) return [translated]

  const anchors: { slot: number; start: number; end: number; text: string }[] = []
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

  if (anchors.length > 0) {
    const out = new Array<string>(sources.length).fill('')
    let valid = true
    let prevSlot = -1
    let prevEnd = 0

    for (const anchor of anchors) {
      const gapText = translated.slice(prevEnd, anchor.start)
      if (gapText.length > 0) {
        const targetSlot = prevSlot + 1
        if (targetSlot < anchor.slot) {
          out[targetSlot] = gapText
        } else {
          valid = false
          break
        }
      }
      out[anchor.slot] = anchor.text
      prevSlot = anchor.slot
      prevEnd = anchor.end
    }

    if (valid) {
      const tailText = translated.slice(prevEnd)
      if (tailText.length > 0) {
        const targetSlot = prevSlot + 1
        if (targetSlot < sources.length) {
          out[targetSlot] = tailText
        } else {
          valid = false
        }
      }
    }

    if (valid && out.join('') === translated) return out
  }

  const fallback = new Array<string>(sources.length).fill('')
  fallback[0] = translated
  return fallback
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
        const rec = this.textRecords.get(child)
        if (rec) {
          if ((child.nodeValue ?? '') === rec.rendered) {
            child.nodeValue = rec.source
          }
          this.textRecords.delete(child)
        }
      } else if (isElement(child)) {
        this.restoreSubtree(child)
      }
    }
  }

  /** Processes a batch of MutationObserver records while active in a non-English language. */
  applyMutations(mutations: readonly DomMutationLike[], lang: UiLanguage): void {
    if (lang === 'en') return

    const mutatedTextNodes = new Set<DomNodeLike>()
    const parentsToReconcile = new Set<DomElementLike>()
    const elementsToWalk = new Set<DomElementLike>()
    const attrUpdates: { el: DomElementLike; attr: TranslatableAttr }[] = []

    for (const m of mutations) {
      if (m.type === 'characterData' && isText(m.target)) {
        mutatedTextNodes.add(m.target)
        if (m.target.parentElement) parentsToReconcile.add(m.target.parentElement)
      } else if (m.type === 'childList') {
        if (isElement(m.target)) parentsToReconcile.add(m.target)
        if (m.addedNodes) {
          for (let i = 0; i < m.addedNodes.length; i++) {
            const added = m.addedNodes[i]
            if (isElement(added)) elementsToWalk.add(added)
            else if (isText(added) && added.parentElement) parentsToReconcile.add(added.parentElement)
          }
        }
      } else if (m.type === 'attributes' && isElement(m.target) && m.attributeName) {
        const attr = m.attributeName as TranslatableAttr
        if ((TRANSLATABLE_ATTRIBUTES as readonly string[]).includes(attr)) {
          attrUpdates.push({ el: m.target, attr })
        }
      }
    }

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
      const map = this.attrRecords.get(el)
      if (map) delete map[attr]
      return
    }

    const map = this.attrRecords.get(el)
    const rec = map?.[attr]
    const source = !forcedExternal && rec && raw === rec.rendered ? rec.source : raw
    const translated = translateText(source, lang)

    if (translated !== source) {
      if (raw !== translated) el.setAttribute(attr, translated)
      const targetMap = map ?? {}
      targetMap[attr] = { source, rendered: translated }
      if (!map) this.attrRecords.set(el, targetMap)
    } else if (rec && map) {
      delete map[attr]
    }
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
    const sources = run.map((node) => {
      const current = node.nodeValue ?? ''
      if (mutatedNodes.has(node)) return current
      const rec = this.textRecords.get(node)
      if (rec && current === rec.rendered) return rec.source
      return current
    })

    if (run.length === 1) {
      const node = run[0]
      const source = sources[0]
      const translated = translateText(source, lang)
      if (translated !== source) {
        if ((node.nodeValue ?? '') !== translated) node.nodeValue = translated
        this.textRecords.set(node, { source, rendered: translated })
      } else {
        this.textRecords.delete(node)
      }
      return
    }

    const joined = sources.join('')
    const joinedTranslated = translateText(joined, lang)
    if (joinedTranslated !== joined) {
      const parts = distributeAcrossSlots(sources, joinedTranslated)
      for (let i = 0; i < run.length; i++) {
        const node = run[i]
        const nextVal = parts[i]
        if ((node.nodeValue ?? '') !== nextVal) node.nodeValue = nextVal
        this.textRecords.set(node, { source: sources[i], rendered: nextVal })
      }
      return
    }

    // Combined run didn't match as a single template: translate any individual UI nodes in the run.
    for (let i = 0; i < run.length; i++) {
      const node = run[i]
      const source = sources[i]
      const translated = translateText(source, lang)
      if (translated !== source) {
        if ((node.nodeValue ?? '') !== translated) node.nodeValue = translated
        this.textRecords.set(node, { source, rendered: translated })
      } else {
        // If previously merged into another node (e.g., node was cleared), restore its own source now.
        const rec = this.textRecords.get(node)
        if (rec && (node.nodeValue ?? '') === rec.rendered && rec.rendered !== source) {
          node.nodeValue = source
        }
        this.textRecords.delete(node)
      }
    }
  }
}

const EMPTY_NODE_SET: ReadonlySet<DomNodeLike> = new Set()
