// The assistant's panel, its card on the Overview and its model fields, drawn from given answers; every sentence of its own has Russian.
// The second part draws the same screens, and the whole window, over a real core and presses their buttons.
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { createElement, type ReactElement } from 'react'
import type * as React from 'react'
import type * as JSXRuntime from 'react/jsx-runtime'
import type * as JSXDevRuntime from 'react/jsx-dev-runtime'
import { renderToStaticMarkup } from 'react-dom/server'
import ts from 'typescript'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { makeTestCore, type FakeEngine, type TestCore } from '../core/testing/fakes'
import type { ApiMethods } from '../shared/api'
import type { AssistantMessage, AssistantView, SearchSummary, StudyCard } from '../shared/assistant'
import { translateText } from '../shared/i18n'
import type { Product } from '../shared/types'

interface Props { [name: string]: unknown; onClick?: () => void; onChange?: (event: { target: { value: string } }) => void }
const shared = vi.hoisted(() => {
  Object.assign(globalThis, { window: {
    location: { hash: '#/overview' }, history: { replaceState: (_state: unknown, _title: string, hash: string) => { window.location.hash = hash } }, addEventListener: () => undefined, removeEventListener: () => undefined,
    localStorage: { getItem: () => 'open', setItem: () => undefined }
  } })
  return {
    answers: {} as Record<string, unknown>,
    /** Without it a screen gets `answers`, and a press does nothing. */
    core: null as TestCore | null,
    current: null as Product | null,
    /** What the screens asked the core for, by method and arguments; a question without an answer yet is asked before the next drawing. */
    known: new Map<string, unknown>(), wanted: new Map<string, () => Promise<unknown>>(),
    called: [] as string[], running: [] as Promise<unknown>[],
    /** The controls of the last drawing by their test id or name; a form is `form`. */
    controls: new Map<string, Props>(),
    /** The state of the drawn components by the order of their hooks, kept between two drawings of the same screen. */
    slots: null as unknown[] | null, slot: 0
  }
})
const noted = (type: unknown, props: Props): void => {
  if (typeof type === 'string') for (const id of [props['data-testid'], props.name, type === 'form' ? 'form' : null]) if (typeof id === 'string') shared.controls.set(id, props)
}
vi.mock('react', async (original) => {
  const real = await original<typeof React>()
  type Store = typeof real.useSyncExternalStore
  const useSyncExternalStore = ((subscribe, snapshot) => real.useSyncExternalStore(subscribe, snapshot, snapshot)) as Store
  return { ...real, useSyncExternalStore, useState: (initial: unknown) => {
    const state = real.useState(initial)
    if (!shared.slots) return state
    const { slots } = shared
    const at = shared.slot++
    if (!(at in slots)) slots[at] = state[0]
    return [slots[at], (next: unknown) => { slots[at] = typeof next === 'function' ? (next as (value: unknown) => unknown)(slots[at]) : next }]
  } }
})
vi.mock('react/jsx-runtime', async (original) => {
  const real = await original<typeof JSXRuntime>()
  const wrap = (render: typeof real.jsx): typeof real.jsx => (type, props, key) => { noted(type, props as Props); return render(type, props, key) }
  return { ...real, jsx: wrap(real.jsx), jsxs: wrap(real.jsxs) }
})
vi.mock('react/jsx-dev-runtime', async (original) => {
  const real = await original<typeof JSXDevRuntime>()
  return { ...real, jsxDEV: (...args: Parameters<typeof real.jsxDEV>) => { noted(args[0], args[1] as Props); return real.jsxDEV(...args) } }
})
vi.mock('../renderer/src/hooks', async (original) => {
  const ask = (method: string, args: unknown): Promise<unknown> => shared.core!.core.router.call(method as 'assistant.view', args as { productId: string })
  return {
    ...(await original<object>()),
    call: (method: string, args: unknown) => { shared.called.push(method); return ask(method, args) },
    useQuery: (method: string, args: unknown, _scopes: unknown, options?: { skip?: boolean }) => {
      const answer = (data: unknown) => ({ data, error: null, loading: false, reload: () => undefined })
      if (options?.skip) return answer(undefined)
      if (!shared.core || method in shared.answers) return answer(shared.answers[method])
      const key = `${method} ${JSON.stringify(args)}`
      if (!shared.known.has(key)) shared.wanted.set(key, () => ask(method, args))
      return answer(shared.known.get(key))
    },
    useAction: (work: (...args: unknown[]) => Promise<unknown>) => [(...args: unknown[]) => {
      if (!shared.core) return undefined
      const done = work(...args)
      shared.running.push(done)
      return done
    }, { busy: false, error: null }]
  }
})
vi.mock('../renderer/src/use-hash', () => ({ useHash: () => window.location.hash }))
vi.mock('../renderer/src/product-context', () => ({ productChoice: { choose: () => undefined }, useCurrentProduct: () => ({ products: shared.current ? [shared.current] : [], current: shared.current, setCurrent: () => undefined, setCreated: () => undefined, loading: false, error: null }) }))

const { AssistantPanel, AssistantToggle } = await import('../renderer/src/assistant/AssistantPanel')
const { LeadCard } = await import('../renderer/src/assistant/LeadCard')
const { KnowledgeList, MemoryList } = await import('../renderer/src/assistant/MemoryList')
const { EngineModelField } = await import('../renderer/src/pages/EngineModelField')
const { App } = await import('../renderer/src/App')
const { PAGES } = await import('../renderer/src/pages')
const { OverviewPage } = await import('../renderer/src/pages/Overview')
const { SearchPanel } = await import('../renderer/src/pages/research/SearchPanel')
const { StudyForm } = await import('../renderer/src/pages/research/StudyForm')
const { setAssistantOpen } = await import('../renderer/src/assistant/open-state')
const { formatTime } = await import('../renderer/src/ui')

const product = { id: 'p', name: 'VIVAA', websiteUrl: 'https://vivaa.test', description: 'x' } as Product
const message = (fields: Partial<AssistantMessage>): AssistantMessage => ({
  id: 'm', role: 'assistant', kind: 'text', body: '', status: 'done', error: null, program: false, forgotten: false, createdAt: '2026-12-24T10:00:00.000Z', question: '', picks: [], where: null,
  proposal: null, setAside: false, summary: null, terms: [], check: null, checked: null, card: null, improvement: null, ...fields
})
const first = message({ id: 'f', kind: 'first', question: 'Кто?', picks: ['Мамы'], proposal: { step: 'who', title: 'Узнать, кто платит', reason: 'Пока неизвестно.', question: 'Кто?', picks: ['Мамы'], where: 'research' } })
const view = (fields: Partial<AssistantView> = {}): AssistantView => ({ productId: 'p', proposalState: 'ready', proposal: first, proposalError: null, messages: [first], memory: [], terms: [], unseen: true, ...fields })
const panel = (value: AssistantView, page: 'overview' | 'research' = 'overview'): string => {
  shared.answers['assistant.view'] = value
  return renderToStaticMarkup(createElement(AssistantPanel, { product, page }))
}
const card: StudyCard = { question: 'За что платят?', assumptions: ['Уборка'], preferred: [{ place: 'Отзывы', why: 'там заплатившие' }], excluded: ['reddit.com'], condition: 'Три семьи против', audience: '', geography: 'Майами', language: '', period: '', phrases: [] }
const summary: SearchSummary = {
  studyId: 's', question: 'За что платят?', end: 'read', added: 3, stories: 8, customers: 2, assumptions: [{ statement: 'Уборка', state: 'supported', support: 5, counter: 1 }],
  learned: [{ text: 'Утомляет уборка', stories: ['a', 'b', 'c'] }], early: [{ text: 'Про декор мало', stories: ['d'] }], judgement: { condition: 'Три семьи против', value: 'not_met', text: 'Так сказала одна семья', stories: ['d'] },
  recommendation: 'Спросить клиентов.', reason: 'Они знают.', next: 'customers', where: 'research', detail: null
}

describe('the assistant on the screen', () => {
  it('shows the proposal with its question, quick answers and Not now, and says what it sees', () => {
    const html = panel(view())
    for (const text of ['Узнать, кто платит', 'Пока неизвестно.', 'Кто?', 'Мамы', 'assistant-not-now', 'Only you publish.', '<span>I see</span>: <span>Overview</span>']) expect(html).toContain(text)
    shared.answers['research.get'] = { question: 'За что платят?' }
    window.location.hash = '#/research/s/answers'
    expect(panel(view(), 'research')).toContain('«За что платят?»')
    window.location.hash = '#/overview'
  })

  it('leads with the same proposal on the Overview, with its waiting, failed and finished states', () => {
    const lead = (value: AssistantView): string => { shared.answers['assistant.view'] = value; return renderToStaticMarkup(createElement(LeadCard, { productId: 'p' })) }
    expect(lead(view())).toMatch(/Узнать, кто платит[\s\S]*Discuss[\s\S]*Not now/)
    expect(lead(view({ proposalState: 'waiting', proposal: null }))).toContain('The assistant prepares the next step…')
    expect(lead(view({ proposalState: 'failed', proposal: null, proposalError: 'Reason' }))).toMatch(/Reason[\s\S]*Retry/)
    expect(lead(view({ proposalState: 'none', proposal: null }))).toContain('Suggest the next step')
    const outside = { ...first, proposal: { ...first.proposal!, where: 'setup/positioning' as const } }
    expect(lead(view({ proposal: outside }))).toContain('href="#/setup/positioning"')
    const nowhere = { ...first, proposal: { ...first.proposal!, where: 'none' as const } }
    expect(lead(view({ proposal: nowhere }))).toContain('has no screen for this step')
    expect(panel(view({ proposal: nowhere, messages: [nowhere] }))).toMatch(/assistant-no-screen/)
    expect(panel(view({ proposal: nowhere, messages: [nowhere] }))).not.toContain('assistant-open-screen')
  })

  it('marks something new only while the panel is closed, without a pop-up', () => {
    shared.answers['assistant.view'] = view()
    expect(renderToStaticMarkup(createElement(AssistantToggle, { productId: 'p' }))).not.toContain('assistant-dot')
  })

  it('shows a card with everything on it, its limit and that other sites may be read; an old one folded, a created one as a link', () => {
    const at = (state: 'open' | 'replaced' | 'created', studyId: string | null = null): string => panel(view({ messages: [message({ body: 'Вот', card: { id: 'c', state, studyId, card } })] }))
    const open = at('open')
    for (const text of ['За что платят?', 'Уборка', 'Отзывы: там заплатившие', 'reddit.com', 'Три семьи против', 'Майами', 'The AI may read other sites too.', 'Create and start the search', 'Create only', ': 80.', 'Nothing is published.']) expect(open).toContain(text)
    expect(at('replaced')).toMatch(/<details class="assist-done"[\s\S]*replaced/)
    expect(at('replaced')).not.toContain('assistant-create')
    expect(at('created', 's')).toContain('href="#/research/s/answers"')
    expect(at('created')).toContain('The study made from this card was deleted')
  })

  it('separates what was learned, what is too early and the recommendation, with linked stories and customers counted apart', () => {
    const html = panel(view({ messages: [message({ kind: 'summary', summary })] }))
    expect(html).toMatch(/Public stories in the study<\/span>: 8[\s\S]*Customer answers, separately<\/span>: 2[\s\S]*What we learned[\s\S]*Утомляет уборка[\s\S]*too early to believe[\s\S]*Про декор мало[\s\S]*Not met[\s\S]*Так сказала одна семья[\s\S]*What I would do[\s\S]*Спросить клиентов/)
    expect(html).toContain('href="#/research/s/answers?story=d"')
    expect(html.match(/story=d"[^>]*><span>story<\/span> 4</g)).toHaveLength(2)
    expect(html).toContain('href="#/research/s/answers?customers=1"')
    expect(panel(view({ messages: [message({ kind: 'summary', summary: { ...summary, judgement: null } })] }))).not.toContain('assistant-judgement')
    const shown = (fields: Partial<SearchSummary>): string => panel(view({ messages: [message({ kind: 'summary', summary: { ...summary, ...fields } })] }))
    expect(shown({ end: 'partial', detail: 'A source of the search needs you to sign in.' })).toMatch(/a part of it did not work[\s\S]*needs you to sign in/)
    expect(shown({ detail: 'Pages that could not be read: 1 of 4' })).toContain('Pages that could not be read: 1 of 4')
    // The program's own basis of "too early" is true of the study.
    const early = (stories: number, cited: string[]): string => shown({ stories, judgement: { condition: 'x', value: 'too_early', text: '', stories: cited } })
    expect(early(2, [])).toContain('there are too few stories to judge by.')
    expect(early(8, ['a'])).toContain('too few of the stories speak for it.')
    expect(early(8, [])).toContain('have not been compared with it yet.')
    const none = panel(view({ messages: [message({ kind: 'summary', program: true, summary: { ...summary, end: 'failed', added: 0, learned: [], early: [], recommendation: '', reason: '', detail: 'The engine did not answer.' } })] }))
    expect(none).toMatch(/The search failed[\s\S]*The engine did not answer\.[\s\S]*Check the AI engine/)
  })

  it('keeps the words of a failed answer with Retry, and shows a forgotten message with its text and a mark', () => {
    const html = panel(view({ messages: [message({ id: 'o', role: 'owner', body: 'Мой вопрос', forgotten: true }), message({ status: 'failed', error: 'Reason' })] }))
    expect(html).toMatch(/Мой вопрос[\s\S]*Forgotten: the AI no longer gets this message\.[\s\S]*Reason[\s\S]*assistant-retry/)
  })

  it('teaches a new term with a whole lesson, reminds of an explained one in a line and only names a remembered one', () => {
    const term = { term: 'Сегмент', definition: 'Группа похожих покупателей.', lesson: '', remembered: false }
    const shown = (extra: object): string => panel(view({ messages: [message({ body: 'Вот', terms: [{ ...term, ...extra }] })] }))
    expect(shown({ lesson: 'У VIVAA это родители.' })).toMatch(/Lesson[\s\S]*Сегмент[\s\S]*Группа похожих покупателей\.[\s\S]*У VIVAA это родители\.[\s\S]*Explain in more detail[\s\S]*I know this/)
    expect(shown({})).toMatch(/Reminder[\s\S]*Группа похожих покупателей/)
    expect(shown({})).not.toContain('assistant-lesson')
    expect(shown({ remembered: true })).toMatch(/<details[^>]*assistant-known[\s\S]*Сегмент/)
  })

  it('shows a check once in place of the question, and what became of it', () => {
    const asking = message({ body: 'Дальше', question: 'Что такое сегмент?', check: { term: 'Сегмент', skipped: false } })
    const shown = panel(view({ messages: [asking] }))
    expect(shown.match(/Что такое сегмент\?/g)).toHaveLength(1)
    expect(shown).toMatch(/Do you remember\?[\s\S]*I do not remember[\s\S]*Skip/)
    expect(panel(view({ messages: [{ ...asking, check: { term: 'Сегмент', skipped: true } }] }))).toContain('The check was skipped.')
    expect(panel(view({ messages: [message({ body: 'Верно', checked: { term: 'Сегмент', remembered: true } })] }))).toMatch(/Noted: you remember this[\s\S]*Сегмент/)
  })

  it('lists what the owner knows with a choice to correct it', () => {
    const list = renderToStaticMarkup(createElement(KnowledgeList, { productId: 'p', terms: [{ key: 'сегмент', term: 'Сегмент', definition: 'Группа.', state: 'repeat', explainedAt: '2026-12-20T10:00:00.000Z', checkedAt: '2026-12-22T10:00:00.000Z', due: false }] }))
    expect(list).toMatch(/Сегмент[\s\S]*Explained[\s\S]*I remember[\s\S]*Worth repeating[\s\S]*not remembered at the check on[\s\S]*Remove from the list/)
    expect(renderToStaticMarkup(createElement(KnowledgeList, { productId: 'p', terms: [] }))).toContain('Nothing here yet.')
  })

  it('lists the memory with its date and source, and offers the assistant\'s models with a vanished one marked', () => {
    const html = renderToStaticMarkup(createElement(MemoryList, { productId: 'p', onSource: () => undefined, memory: [{ id: 'k', text: 'Только выходные', createdAt: '2026-12-24T10:00:00.000Z', changedAt: null, sources: ['o'] }] }))
    expect(html).toMatch(/Только выходные[\s\S]*Your words[\s\S]*show the message[\s\S]*Change[\s\S]*Forget/)
    shared.answers['engines.models'] = [{ id: 'opus', label: 'Opus', description: '' }]
    const models = renderToStaticMarkup(createElement(EngineModelField, { engine: 'claude', label: 'Claude Code', saved: '', assistant: { chat: '', background: 'gone' }, installed: true }))
    expect(models).toContain('Same as the general model')
    expect(models).toContain('gone (the engine no longer lists it)')
    expect(models).toContain('The model is not replaced by itself.')
  })

  it('has Russian for every sentence of its own', () => {
    const root = join(process.cwd(), 'src')
    const files = [...readdirSync(join(root, 'renderer/src/assistant')).filter((name) => name.endsWith('.tsx')).map((name) => join(root, 'renderer/src/assistant', name)), join(root, 'core/assistant/service.ts'), join(root, 'shared/assistant.ts')]
    const missing: string[] = []
    for (const path of files) {
      const file = ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest, true, path.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
      const check = (raw: string): void => {
        const text = raw.replace(/\s+/g, ' ').trim()
        if (/^[A-Z“][\w’]*([ ,:“].*)?$/.test(text) && !/^(UPDATE|SELECT|INSERT|DELETE|Learned|Enter)\b/.test(text) && translateText(text, 'ru') === text) missing.push(text)
      }
      const visit = (node: ts.Node): void => {
        if (ts.isImportDeclaration(node)) return
        if (ts.isJsxText(node)) check(node.text)
        // The purposes of the screens and the log lines are not shown to the owner.
        else if (ts.isStringLiteral(node) && !(ts.isPropertyAssignment(node.parent) && node.parent.name.getText(file) === 'purpose') && !['Another screen', 'The product', 'NFKC'].includes(node.text)) check(node.text)
        ts.forEachChild(node, visit)
      }
      visit(file)
    }
    expect(missing).toEqual([])
  })
})

describe('the criteria on the screen, over a real core', () => {
  let app: TestCore
  let engine: FakeEngine
  const call = <M extends keyof ApiMethods>(method: M, args: ApiMethods[M][0]): Promise<ApiMethods[M][1]> => app.core.router.call(method, args)
  const id = (): string => shared.current!.id
  const step = (title: string, extra: object = {}) => JSON.stringify({ nothing: false, step: 'who', title, reason: 'Nobody has asked the buyers yet.', question: 'Who bought last?', picks: [], where: 'research', basedOn: ['product.description'], ...extra })
  const chat = (extra: object = {}) => JSON.stringify({ reply: 'Понял.', question: '', picks: [], where: null, card: null, remember: [], used: [], ...extra })
  const settled = async (): Promise<AssistantView> => {
    for (let i = 0; i < 300; i++) {
      const now = await call('assistant.view', { productId: id() })
      if (now.proposalState !== 'waiting' && now.messages.every((item) => item.status !== 'waiting')) return now
      await new Promise((resolve) => setTimeout(resolve, 1))
    }
    throw new Error('still waiting')
  }
  const say = async (text: string, extra: object = {}): Promise<AssistantView> => {
    engine.on('assistant.chat', chat(extra))
    await call('assistant.send', { productId: id(), text, place: { screen: 'overview', studyId: null } })
    return settled()
  }
  const open = async (): Promise<AssistantView> => { await call('assistant.open', { productId: id() }); return settled() }
  /** The screen with every answer it asked for. */
  const draw = async (element: ReactElement): Promise<string> => {
    shared.known.clear()
    const kept = shared.slots ?? []
    for (let i = 0; i < 10; i++) {
      shared.wanted.clear()
      shared.controls.clear()
      // A drawing with answers still missing has other hooks, so it leaves no state behind.
      shared.slots = [...kept]
      shared.slot = 0
      const html = renderToStaticMarkup(element)
      if (!shared.wanted.size) return html
      for (const [key, ask] of [...shared.wanted]) shared.known.set(key, await ask().catch(() => undefined))
    }
    throw new Error('the screen never stops asking')
  }
  /** A new screen: nothing of its state is left from the one before. */
  const fresh = (element: ReactElement): Promise<string> => { shared.slots = []; return draw(element) }
  const control = (name: string): Props => {
    const found = shared.controls.get(name)
    if (!found) throw new Error(`"${name}" is not on the screen`)
    return found
  }
  const press = async (name: string): Promise<void> => {
    expect(control(name).disabled ?? false).toBe(false)
    control(name).onClick!()
    await Promise.all(shared.running.splice(0))
  }
  const type = (name: string, value: string): void => control(name).onChange!({ target: { value } })
  /** The page beside the panel. */
  const main = (html: string): string => /<main class="content">[\s\S]*<\/main>/.exec(html)![0]
  const log = (html: string): string => /data-testid="assistant-log">([\s\S]*?)<footer/.exec(html)![1]!

  beforeEach(async () => {
    app = makeTestCore()
    engine = app.engine
    shared.core = app
    for (const key of Object.keys(shared.answers)) delete shared.answers[key]
    shared.current = await call('products.create', { name: 'VIVAA', description: 'Cleaning after home parties', websiteUrl: 'https://vivaa.test' } as ApiMethods['products.create'][0])
    engine.on('assistant.first', step('Find out who buys')).on('assistant.next', step('Prove the pain', { step: 'pain' }))
    window.location.hash = '#/overview'
    setAssistantOpen(false)
    shared.called.length = 0
  })
  afterEach(async () => {
    shared.core = null
    shared.slots = null
    setAssistantOpen(true)
    await app.core.shutdown()
  })

  it('opens and closes the panel from the top bar on every screen, and the page beside it stays as it was (REQ-001)', async () => {
    await open()
    for (const page of PAGES) {
      window.location.hash = `#/${page.id}`
      const closed = await fresh(createElement(App))
      expect(closed, page.id).toMatch(/<header class="topbar"[\s\S]*data-testid="assistant-toggle"[\s\S]*<\/header>/)
      expect(closed, page.id).not.toContain('data-testid="assistant-panel"')
      await press('assistant-toggle')
      const opened = await fresh(createElement(App))
      expect(opened, page.id).toContain('data-testid="assistant-panel"')
      expect(main(opened), page.id).toBe(main(closed))
      expect(opened, page.id).not.toMatch(/\binert\b|aria-modal/)
      await press('assistant-toggle')
      expect(await fresh(createElement(App)), page.id).not.toContain('data-testid="assistant-panel"')
    }
  })

  it('keeps the conversation when the screen changes, and shows the one of another product when that is chosen (REQ-001)', async () => {
    await open()
    await say('Мы работаем по выходным')
    setAssistantOpen(true)
    const first = log(await fresh(createElement(App)))
    expect(first).toMatch(/Find out who buys[\s\S]*Мы работаем по выходным[\s\S]*Понял\./)
    window.location.hash = '#/channels'
    const moved = await fresh(createElement(App))
    expect(moved).toContain('<span>I see</span>: <span>Channels</span>')
    expect(log(moved)).toBe(first)
    const vivaa = shared.current
    shared.current = await call('products.create', { name: 'Tamer', description: 'Leads' } as ApiMethods['products.create'][0])
    await say('Мы продаём студиям')
    const other = log(await fresh(createElement(App)))
    expect(other).toContain('Мы продаём студиям')
    expect(other).not.toMatch(/Мы работаем по выходным|Find out who buys/)
    shared.current = vivaa
    expect(log(await fresh(createElement(App)))).toBe(first)
  })

  it('in a narrow window lies over the page, inside the window, and its own button closes it (REQ-001)', async () => {
    const css = readFileSync(join(process.cwd(), 'src/renderer/src/assistant/assistant.css'), 'utf8')
    const rule = (selector: string, text: string): string => { const at = text.indexOf(`${selector} {`); return at < 0 ? '' : text.slice(at, text.indexOf('}', at)) }
    const at = css.indexOf('@media (max-width: 1300px)')
    const narrow = css.slice(at, css.indexOf('\n}\n', at))
    // The page keeps the whole width: there is no third column, and the panel is positioned over it from the edge of the window.
    expect(rule('.shell.with-assistant', narrow)).toContain('grid-template-columns: var(--sidebar-w) minmax(0, 1fr);')
    for (const line of ['position: absolute', 'top: 0', 'right: 0', 'bottom: 0', 'z-index: var(--layer-pop)', '100%']) expect(rule('.shell.with-assistant .assist', narrow)).toContain(line)
    expect(rule('.shell.with-assistant', css)).toContain('position: relative')
    setAssistantOpen(true)
    expect(await fresh(createElement(App))).toContain('data-testid="assistant-panel"')
    control('assistant-close').onClick!()
    expect(await fresh(createElement(App))).not.toContain('data-testid="assistant-panel"')
  })

  it('shows a dot on the closed button when something new came, with notifications on or off, and never opens by itself (REQ-001, REQ-002, REQ-004, REQ-006)', async () => {
    const study = await call('research.create', { productId: id(), question: 'Who pays?' })
    const quiet = async (dot: boolean): Promise<void> => {
      const html = await fresh(createElement(App))
      expect(html.includes('data-testid="assistant-dot"')).toBe(dot)
      expect(html).not.toContain('data-testid="assistant-panel"')
    }
    for (const notifications of [true, false]) {
      app.core.settings.updateApp({ notifications })
      await call('assistant.seen', { productId: id() })
      await quiet(false)
      await call('assistant.propose', { productId: id() })
      await settled()
      await quiet(true)
      await call('assistant.seen', { productId: id() })
      await quiet(false)
      app.core.services.assistant!.searchEnded({ productId: id(), studyId: study.id }, { key: String(notifications), end: 'empty', added: 0, detail: null })
      await quiet(true)
    }
    // The address of a pressed notification is the only thing beside the owner's own buttons that opens it.
    window.location.hash = `#/research/${study.id}?product=${id()}&assistant=1`
    expect(await fresh(createElement(App))).toMatch(/Who pays\?[\s\S]*data-testid="assistant-panel"/)
    expect(window.location.hash).toBe(`#/research/${study.id}`)
  })

  it('stands first on the Overview with the proposal of the panel, and Not now changes both (REQ-002, REQ-006)', async () => {
    await open()
    setAssistantOpen(true)
    const both = async (): Promise<{ lead: string; panel: string }> => {
      const html = await fresh(createElement(App))
      const body = html.slice(html.indexOf('data-testid="overview"'))
      expect(body).toMatch(/^data-testid="overview"[^>]*><div class="card assist-lead"/)
      return { lead: body.slice(0, body.indexOf('</main>')).split('data-testid="results-channels-link"')[0]!, panel: log(html) }
    }
    const first = await both()
    for (const shown of [first.lead, first.panel]) expect(shown).toMatch(/Find out who buys[\s\S]*Nobody has asked the buyers yet\./)
    expect(first.lead).toMatch(/Discuss[\s\S]*Not now/)
    let release = (): void => undefined
    engine.on('assistant.next', () => new Promise((resolve) => { release = () => resolve(step('Prove the pain', { step: 'pain' })) }))
    await press('assistant-lead-not-now')
    const waiting = await both()
    expect(waiting.lead).toContain('The assistant prepares the next step…')
    expect(waiting.panel).toContain('data-testid="assistant-preparing"')
    expect(waiting.lead).not.toContain('Find out who buys')
    await new Promise((resolve) => setTimeout(resolve, 5))
    release()
    await settled()
    const next = await both()
    for (const shown of [next.lead, next.panel]) expect(shown).toContain('Prove the pain')
    engine.on('assistant.next', 'not json')
    await press('assistant-not-now')
    await settled()
    const failed = await both()
    expect(failed.lead).toMatch(/role="alert"[\s\S]*Retry/)
    expect(failed.panel).toMatch(/The next step could not be prepared\.[\s\S]*Retry/)
    // Discuss opens the panel.
    setAssistantOpen(false)
    await fresh(createElement(OverviewPage))
    await press('assistant-lead-discuss')
    expect(await fresh(createElement(App))).toContain('data-testid="assistant-panel"')
  })

  it('gives a step outside research its reason and a button that only opens the screen (REQ-002, REQ-004)', async () => {
    engine.on('assistant.first', step('Write a post', { step: 'where', where: 'posts' }))
    await open()
    const html = await fresh(createElement(AssistantPanel, { product: shared.current!, page: 'overview' }))
    expect(html).toMatch(/Write a post[\s\S]*Nobody has asked the buyers yet\.[\s\S]*I prepare and create nothing there\.[\s\S]*href="#\/posts" data-testid="assistant-open-screen"/)
    expect(html).not.toContain('data-testid="assistant-card"')
    // A link of the address and nothing else: there is no action behind it.
    expect(control('assistant-open-screen')).toMatchObject({ href: '#/posts' })
    expect(control('assistant-open-screen').onClick).toBeUndefined()
    const ended = (extra: Partial<SearchSummary>): Promise<string> => {
      shared.answers['assistant.view'] = view({ messages: [message({ kind: 'summary', summary: { ...summary, next: 'outside', where: 'setup/positioning', ...extra } })] })
      return fresh(createElement(AssistantPanel, { product: shared.current!, page: 'overview' }))
    }
    expect(await ended({})).toMatch(/Спросить клиентов\. Они знают\.[\s\S]*href="#\/setup\/positioning" data-testid="assistant-open-screen"/)
    expect(control('assistant-open-screen').onClick).toBeUndefined()
    const nowhere = await ended({ where: 'none' })
    expect(nowhere).toContain('The application has no screen for this step, so there is no button.')
    expect(nowhere).not.toContain('assistant-open-screen')
  })

  it('offers the next steps after a search as buttons that only lead there, and says the customers are the owner\'s word (REQ-004)', async () => {
    shared.answers['assistant.view'] = view({ messages: [message({ kind: 'summary', summary })] })
    const html = await fresh(createElement(AssistantPanel, { product: shared.current!, page: 'overview' }))
    for (const [name, label, href] of [['customers', 'Ask customers', '#/research/s/answers?customers=1'], ['more', 'Search for more', '#/research/s'], ['decision', 'Record the decision', '#/research/s/conclusions']] as const) {
      expect(control(`assistant-step-${name}`)).toMatchObject({ children: label })
      expect(String(control(`assistant-step-${name}`).href).startsWith(href)).toBe(true)
      expect(control(`assistant-step-${name}`).onClick).toBeUndefined()
    }
    expect(html).toMatch(/Public stories in the study<\/span>: 8 [\s\S]*Customer answers, separately<\/span>: 2\. <span>You entered them, no link proves them, and they are not added to the stories\./)
    expect(shared.called).toEqual([])
  })

  it('says plainly how a search without a result ended, with the reason and what to try (REQ-004)', async () => {
    const ended = (end: SearchSummary['end'], detail: string | null): string =>
      log(panel(view({ messages: [message({ kind: 'summary', program: true, summary: { ...summary, end, detail, added: 0, learned: [], early: [], assumptions: [], judgement: null, recommendation: '', reason: '', next: 'more' } })] })))
    expect(ended('empty', null)).toMatch(/ended without new stories[\s\S]*nothing was learned\.[\s\S]*What I would do[\s\S]*Try other phrases or other places/)
    expect(ended('stopped', 'The study is paused.')).toMatch(/The search was stopped[\s\S]*What was found before is saved\.[\s\S]*The study is paused\.[\s\S]*What I would do[\s\S]*Start it again from the search plan/)
    expect(ended('failed', 'The engine is not ready.')).toMatch(/The search failed[\s\S]*The engine is not ready\.[\s\S]*What I would do[\s\S]*Check the AI engine in Settings/)
  })

  it('offers to read the website of a product without a description, and saves nothing before the press (REQ-002)', async () => {
    shared.current = await call('products.update', { id: id(), description: '' })
    await open()
    const element = createElement(AssistantPanel, { product: shared.current, page: 'overview' })
    expect(await fresh(element)).toMatch(/Tell me what the product is and who pays for it[\s\S]*I can read your website\.[\s\S]*Read the website[\s\S]*What it is and who pays/)
    expect(control('assistant-site').value).toBe('https://vivaa.test/')
    const real = app.core.router.call.bind(app.core.router)
    vi.spyOn(app.core.router, 'call').mockImplementation(async (method, args) =>
      (method === 'products.draftFromSite' ? { name: 'VIVAA', description: 'Families pay for cleaning.', websiteUrl: 'https://vivaa.test/' } : real(method, args)) as never)
    const saved = async (): Promise<string> => (await call('products.list', undefined))[0]!.description ?? ''
    await press('assistant-read-site')
    await draw(element)
    expect(control('assistant-description').value).toBe('Families pay for cleaning.')
    expect(await saved()).toBe('')
    await press('assistant-save-description')
    expect(await saved()).toBe('Families pay for cleaning.')
  })

  it('lets the owner see and change the places in the plan and the condition in the study (REQ-003)', async () => {
    const studyId = (await call('research.create', { productId: id(), question: 'За что платят?', changeCondition: 'Три семьи против' } as ApiMethods['research.create'][0])).id
    const ref = { productId: id(), studyId }
    const { plan, version } = await call('research.search', ref)
    await call('research.search.save', { ...ref, version, plan: { ...plan, phrases: ['party'], web: true, preferred: [{ place: 'Отзывы', why: 'там платят' }], excluded: ['reddit.com'] } })
    const search = createElement(SearchPanel, { study: await call('research.get', ref), onContinue: async () => undefined })
    const shown = await fresh(search)
    for (const text of ['Where to look first', 'value="Отзывы"', 'value="там платят"', 'Where not to look', 'value="reddit.com"']) expect(shown).toContain(text)
    type('research-preferred-place', 'Форумы')
    await draw(search)
    type('research-excluded-place', 'yelp.com')
    await draw(search)
    await press('research-plan-save')
    expect((await call('research.search', ref)).plan).toMatchObject({ preferred: [{ place: 'Форумы', why: 'там платят' }], excluded: ['yelp.com'] })
    const form = createElement(StudyForm, { productId: id(), study: await call('research.get', ref), onCancel: () => undefined, onSaved: () => undefined })
    expect(await fresh(form)).toMatch(/What would change your mind[\s\S]*value="Три семьи против"/)
    type('changeCondition', 'Пять семей против')
    await draw(form)
    ;(control('form').onSubmit as (event: object) => void)({ preventDefault: () => undefined })
    await Promise.all(shared.running.splice(0))
    expect((await call('research.get', ref)).changeCondition).toBe('Пять семей против')
    window.location.hash = `#/research/${studyId}`
    expect(await fresh(createElement(App))).toMatch(/What would change your mind[\s\S]*Пять семей против/)
  })

  it('lists what it remembers with whose words and when, the knowledge apart, and no customer answer of a study (REQ-005)', async () => {
    const studyId = (await call('research.create', { productId: id(), question: 'Who pays?' })).id
    await call('research.customerAnswers.save', { productId: id(), studyId, input: { who: 'Клиент', answeredOn: '2026-12-20', text: 'Ответ из исследования', assumptionId: null } })
    const { memory } = await say('Клиентка сказала: важен декор', { remember: ['Клиентке важен декор.'], terms: [{ term: 'Сегмент', definition: 'Группа похожих.', lesson: 'Урок о группе покупателей. '.repeat(5) }] })
    const element = createElement(AssistantPanel, { product: shared.current!, page: 'overview' })
    await fresh(element)
    await press('assistant-memory-toggle')
    const list = await draw(element)
    expect(list).toMatch(/Клиентке важен декор\.[\s\S]*<span>Your words<\/span>, /)
    expect(list).toContain(`<span>Your words</span>, ${renderToStaticMarkup(createElement('i', null, formatTime(memory[0]!.createdAt))).slice(3, -4)}`)
    expect(list.match(/data-testid="assistant-memory-entry"/g)).toHaveLength(1)
    expect(list).not.toMatch(/Ответ из исследования|Группа похожих/)
  })

  it('says in the panel that the chosen engine cannot answer, and why (REQ-006)', async () => {
    engine.installed = false
    await open()
    await call('assistant.send', { productId: id(), text: 'Привет', place: { screen: 'overview', studyId: null } })
    await settled()
    const html = await fresh(createElement(AssistantPanel, { product: shared.current!, page: 'overview' }))
    expect(html).toMatch(/Привет[\s\S]*The assistant could not answer\.[\s\S]*not installed[\s\S]*Retry[\s\S]*The next step could not be prepared\.[\s\S]*not installed[\s\S]*Open the AI settings/)
  })

  it('describes the background model as the one of all work without a conversation (REQ-006)', async () => {
    const html = await fresh(createElement(EngineModelField, { engine: 'claude', label: 'Claude Code', saved: '', assistant: { chat: '', background: '' }, installed: true }))
    expect(html).toMatch(/All background work[\s\S]*Everything the AI does without a conversation with you: the proposals and summaries of the assistant, search and research, other background tasks/)
  })

  it('shows every part of a proposal to improve the application, and who noticed it, on the card and in the file (REQ-008)', async () => {
    const files: string[] = []
    Object.assign(app.core, { mediaTools: { save: async (source: { bytes: Buffer }) => { files.push(source.bytes.toString('utf8')); return '/tmp/x.md' } } })
    const improvement = { kind: 'missing', title: 'Сравнение цен', where: 'outreach', problem: 'Цены негде сравнить', why: 'Не выбрать предложение', proposal: 'Показать цены рядом', check: ['Открыть экран', 'Увидеть цены'], basis: 'assistant' }
    const parts = [/Сравнение цен/, /Work with companies/, /What is wrong now[\s\S]*Цены негде сравнить/, /Why it matters[\s\S]*Не выбрать предложение/, /What to change[\s\S]*Показать цены рядом/, /How to check that it is done[\s\S]*Открыть экран[\s\S]*Увидеть цены/]
    const element = createElement(AssistantPanel, { product: shared.current!, page: 'overview' })
    const shown = async (extra: object): Promise<string[]> => {
      await say('Как сравнить?', { improvement: { ...improvement, ...extra } })
      const html = await fresh(element)
      await press('assistant-improvement-save')
      return [html.slice(html.lastIndexOf('data-testid="assistant-improvement"')), files.at(-1)!]
    }
    for (const text of await shown({})) {
      for (const part of parts) expect(text).toMatch(part)
      expect(text).toContain('Something is missing')
      expect(text).toMatch(/from what the screens are for\. Check that it is really missing\./)
    }
    for (const text of await shown({ kind: 'broken', basis: 'owner', title: 'Кнопка не работает' })) {
      expect(text).toContain('Something does not work')
      expect(text).not.toContain('Check that it is really missing.')
    }
  })
})
