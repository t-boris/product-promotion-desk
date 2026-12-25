// What the tests of the marketing assistant share (assistant*.test.ts): the answers of the AI, and the requests a test makes. Not imported by production code.

import type { ApiMethods } from '../../shared/api'
import type { AssistantView } from '../../shared/assistant'
import { webFinds } from '../research/testkit'
import { makeTestCore, type TestCore } from '../testing/fakes'

export const step = (title: string, extra: object = {}) => ({ nothing: false, step: 'who', title, reason: 'Nobody has asked the buyers yet.', question: 'Who bought last?', picks: ['Mothers'], where: 'research', basedOn: ['product.description'], ...extra })
export const card = (extra: object = {}) => ({
  question: 'За что платят родители?', assumptions: ['Хуже всего уборка', 'Декор выбирают первым'], preferred: [{ place: 'Отзывы о площадках', why: 'там пишут заплатившие' }],
  excluded: ['https://www.reddit.com/'], condition: 'Три семьи скажут, что уборка их не волновала', audience: 'родители', geography: 'Майами', language: 'английский', period: '', phrases: ['party cleanup'], ...extra
})
export const chat = (extra: object = {}) => ({ reply: 'Понял.', question: 'Кто платит?', picks: ['Мама'], where: null, card: null, remember: [], used: [], ...extra })
export const story = (n: number) => ({ summary: `A family number ${n} hired a cleaner.`, relevance: 'A purchase after a party.', sourceText: `We paid somebody to tidy up the mess after our celebration at home, story ${'x'.repeat(n + 1)}.`, url: `https://site${n}.test/a` })
export const place = { screen: 'overview', studyId: null }
export const summary = (extra: object = {}) => ({
  learned: [{ text: 'Уборку заказывают после праздника', stories: ['S1', 'S2', 'S3'], assumption: null }, { text: 'Уборка хуже всего', stories: ['S1', 'S2', 'S3'], assumption: 1 }, { text: 'Кто-то торговался', stories: ['S1'], assumption: null }],
  early: [{ text: 'Про декор почти не пишут', stories: [], assumption: 2 }],
  judgement: { value: 'not_met', text: 'Семьи платили за уборку', stories: ['S1', 'S2'] }, recommendation: 'Спросите своих клиентов', reason: 'Чужие истории не говорят о ваших.', next: 'customers', where: 'research', card: null, ...extra
})
export const improvement = { kind: 'missing', title: 'Сравнение цен рядом', where: 'none', problem: 'Цены негде сравнить.', why: 'Без этого не выбрать.', proposal: 'Показать цены рядом.', check: ['Увидеть цены'], basis: 'owner' }
export const last = (now: AssistantView) => now.messages.at(-1)!
export const soon = () => new Promise((resolve) => setTimeout(resolve, 5))

/** The application and the product a test works with now: a test may start another one. */
export interface Desk {
  app: TestCore
  productId: string
}

/** A new application with one product, and the AI ready to propose a first and a next step. */
export async function startDesk(): Promise<Desk> {
  const app = makeTestCore()
  const { id: productId } = await app.core.router.call('products.create', { name: 'VIVAA', description: 'Cleaning after home parties in Miami' } as ApiMethods['products.create'][0])
  app.engine.on('assistant.first', JSON.stringify(step('Find out who buys')))
  app.engine.on('assistant.next', JSON.stringify(step('Prove the pain', { step: 'pain' })))
  return { app, productId }
}

/** The requests of a test. `desk` is asked at every call, so they follow a test that starts another application or product. */
export function assistantCalls(desk: () => Desk) {
  const call = <M extends keyof ApiMethods>(method: M, args: ApiMethods[M][0]): Promise<ApiMethods[M][1]> => desk().app.core.router.call(method, args)
  const view = (id = desk().productId): Promise<AssistantView> => call('assistant.view', { productId: id })
  const asked = (label: string) => desk().app.engine.calls.filter((task) => task.label === label)
  const prompt = (label = 'assistant.chat'): string => asked(label).at(-1)!.prompt
  /** Lets the background request finish. */
  const settled = async (id = desk().productId): Promise<AssistantView> => {
    for (let i = 0; i < 300; i++) {
      const now = await view(id)
      if (now.proposalState !== 'waiting' && now.messages.every((message) => message.status !== 'waiting')) return now
      await new Promise((resolve) => setTimeout(resolve, 1))
    }
    throw new Error('still waiting')
  }
  const say = async (text: string, answer: object = {}): Promise<AssistantView> => {
    desk().app.engine.on('assistant.chat', JSON.stringify(chat(answer)))
    await call('assistant.send', { productId: desk().productId, text, place })
    return settled()
  }
  const open = async (): Promise<AssistantView> => {
    await call('assistant.open', { productId: desk().productId })
    return settled()
  }
  return { call, view, asked, prompt, settled, say, open }
}

/** The longer work of a test: a search from a card to its summary, another run of it, and an answer that waits. */
export function searchCalls(desk: () => Desk) {
  const { call, view, settled, say } = assistantCalls(desk)
  const search = async (stories: number, summary?: object): Promise<AssistantView> => {
    const { app, productId } = desk()
    webFinds(app.engine, Array.from({ length: stories }, (_, n) => story(n)))
    app.engine.on('research.analysis.label', '{}')
    if (summary) app.engine.on('assistant.summary', JSON.stringify(summary))
    const made = (await say('Да', { card: card() })).messages.at(-1)!.card!
    await call('assistant.card.create', { productId, cardId: made.id, start: true })
    for (let i = 0; i < 500 && !(await view()).messages.some((message) => message.kind === 'summary'); i++) await new Promise((resolve) => setTimeout(resolve, 1))
    return settled()
  }
  const again = async (studyId: string, change: object = {}): Promise<AssistantView> => {
    const ref = { productId: desk().productId, studyId }
    const { plan } = await call('research.search', ref)
    await call('research.search.run', { ...ref, version: 1, plan: { ...plan, ...change } }).catch(() => undefined)
    return settled()
  }
  /** An answer that comes only when it is let go. */
  const held = (label: string, answer: object): (() => void) => {
    let release = (): void => undefined
    desk().app.engine.on(label, () => new Promise((resolve) => { release = () => resolve(JSON.stringify(answer)) }))
    return () => release()
  }
  return { search, again, held }
}
