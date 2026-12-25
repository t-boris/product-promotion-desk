// A stand-in for a rich text editor (Lexical, or an Instagram caption box) that takes text a moment after the event, as the real one does.
// Not part of the application: only tests import this file.

import { FakeEvent, makeRoot } from './page-scripts-fixture'

const REF = '[data-ppd-ref="e7"]'

interface LexicalOptions {
  acceptPaste?: boolean
  acceptBeforeInput?: boolean
  lexical?: boolean
  dialogText?: string
}

interface EditorState {
  text: string
  hasLexicalText: boolean
  rawTextContentWrites: number
  dialogText: string
}

interface EditorEvent {
  type: string
  clipboardData?: { getData: (t: string) => string }
  inputType?: string
  data?: string
}

class FakeDataTransfer {
  private readonly map = new Map<string, string>()
  setData(k: string, v: string): void {
    this.map.set(k, v)
  }
  getData(k: string): string {
    return this.map.get(k) ?? ''
  }
}

class FakeClipboardEvent {
  readonly clipboardData?: FakeDataTransfer
  constructor(readonly type: string, init?: { clipboardData?: FakeDataTransfer }) {
    this.clipboardData = init?.clipboardData
  }
}

class FakeInputEvent {
  readonly inputType?: string
  readonly data?: string
  constructor(readonly type: string, init?: { inputType?: string; data?: string }) {
    this.inputType = init?.inputType
    this.data = init?.data
  }
}

class FakeMouseEvent {
  constructor(readonly type: string) {}
}

const ATTRIBUTES: Record<string, string> = { role: 'textbox', contenteditable: 'true' }

/** The editor takes the text a moment later, and the caption counter of the dialog follows it. */
function reconcileLater(state: EditorState, inserted: string): void {
  setTimeout(() => {
    state.text = inserted
    state.hasLexicalText = true
    if (state.dialogText.includes('0/2,200')) state.dialogText = state.dialogText.replace('0/2,200', `${inserted.length}/2,200`)
  }, 5)
}

function editorDispatch(state: EditorState, events: string[], opts: LexicalOptions) {
  return (e: EditorEvent): boolean => {
    events.push(e.type)
    if (e.type === 'paste' && opts.acceptPaste) reconcileLater(state, e.clipboardData?.getData('text/plain') ?? '')
    if (e.type === 'beforeinput' && e.inputType === 'insertText' && opts.acceptBeforeInput) reconcileLater(state, e.data ?? '')
    return true
  }
}

function makeEditor(state: EditorState, events: string[], pNode: unknown, opts: LexicalOptions): Record<string, unknown> {
  const lexical = opts.lexical ?? true
  const dialogNode = {
    get innerText() {
      return state.dialogText
    }
  }
  return {
    tagName: 'DIV',
    isContentEditable: true,
    disabled: false,
    readOnly: false,
    shadowRoot: null,
    get innerText() {
      return state.text
    },
    get textContent() {
      return state.text.replace(/\n+/g, '')
    },
    set textContent(v: string) {
      state.rawTextContentWrites += 1
      state.text = v
    },
    getAttribute: (name: string) => ATTRIBUTES[name] ?? null,
    hasAttribute: (name: string) => lexical && name === 'data-lexical-editor',
    closest: (sel: string) => (sel.includes('dialog') && state.dialogText ? dialogNode : null),
    querySelector: (sel: string) => {
      if (sel.includes('data-lexical-text')) return state.hasLexicalText ? { tagName: 'SPAN' } : null
      if (sel.includes('p')) return pNode
      return null
    },
    scrollIntoView: () => undefined,
    click: () => events.push('click'),
    focus: () => events.push('focus'),
    dispatchEvent: editorDispatch(state, events, opts)
  }
}

function makeDocument(el: unknown, events: string[], rangeOps: string[], pNode: unknown) {
  return {
    ...makeRoot({ [REF]: el }),
    createRange: () => ({
      selectNodeContents: () => rangeOps.push('selectNodeContents'),
      setStart: (target: unknown, offset: number) => rangeOps.push(`setStart:${target === pNode ? 'p' : 'el'}:${offset}`),
      collapse: (toStart: boolean) => rangeOps.push(`collapse:${String(toStart)}`)
    }),
    dispatchEvent: (e: { type: string }) => events.push(`doc:${e.type}`)
  }
}

export function makeLexicalEnv(opts: LexicalOptions = {}) {
  const state: EditorState = { text: '', hasLexicalText: false, rawTextContentWrites: 0, dialogText: opts.dialogText ?? '' }
  const events: string[] = []
  const rangeOps: string[] = []
  const pNode = { tagName: 'P' }
  const el = makeEditor(state, events, pNode, opts)
  const ctx = {
    document: makeDocument(el, events, rangeOps, pNode),
    window: { getSelection: () => ({ removeAllRanges: () => undefined, addRange: () => undefined }) },
    Event: FakeEvent,
    MouseEvent: FakeMouseEvent,
    InputEvent: FakeInputEvent,
    ClipboardEvent: FakeClipboardEvent,
    DataTransfer: FakeDataTransfer,
    setTimeout
  }
  return {
    el,
    ctx,
    events,
    rangeOps,
    setState: (t: string, reconciled: boolean) => {
      state.text = t
      state.hasLexicalText = reconciled
    },
    get rawTextContentWrites() {
      return state.rawTextContentWrites
    }
  }
}
