// The assistant's panel, its card on the Overview and its model fields, drawn from given answers; every sentence of its own has Russian.
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import ts from 'typescript'
import { describe, expect, it, vi } from 'vitest'
import type { AssistantMessage, AssistantView, SearchSummary, StudyCard } from '../shared/assistant'
import { translateText } from '../shared/i18n'
import type { Product } from '../shared/types'

const shared = vi.hoisted(() => {
  Object.assign(globalThis, { window: { location: { hash: '#/overview' }, addEventListener: () => undefined, removeEventListener: () => undefined, localStorage: { getItem: () => 'open', setItem: () => undefined } } })
  return { answers: {} as Record<string, unknown> }
})
vi.mock('../renderer/src/hooks', async (original) => ({
  ...(await original<object>()),
  useQuery: (method: string, _args: unknown, _scopes: unknown, options?: { skip?: boolean }) => ({ data: options?.skip ? undefined : shared.answers[method], error: null, loading: false, reload: () => undefined }),
  useAction: () => [() => undefined, { busy: false, error: null }]
}))
vi.mock('../renderer/src/use-hash', () => ({ useHash: () => window.location.hash }))

const { AssistantPanel, AssistantToggle } = await import('../renderer/src/assistant/AssistantPanel')
const { LeadCard } = await import('../renderer/src/assistant/LeadCard')
const { KnowledgeList, MemoryList } = await import('../renderer/src/assistant/MemoryList')
const { EngineModelField } = await import('../renderer/src/pages/EngineModelField')

const product = { id: 'p', name: 'VIVAA', websiteUrl: 'https://vivaa.test', description: 'x' } as Product
const message = (fields: Partial<AssistantMessage>): AssistantMessage => ({
  id: 'm', role: 'assistant', kind: 'text', body: '', status: 'done', error: null, program: false, forgotten: false, createdAt: '2026-12-24T10:00:00.000Z', question: '', picks: [], where: null,
  proposal: null, setAside: false, summary: null, terms: [], check: null, checked: null, card: null, ...fields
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
