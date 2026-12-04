// What the AI is doing reads in Russian wherever it is shown: the title alone (the progress panel), and the title inside the lines of the top
// bar's pill. Before, the pill said "AI: Proposing post ideas finished" in a Russian window, for every kind of run.

import { describe, expect, it } from 'vitest'
import { translateText } from '../shared/i18n'
import { AI_TITLES, titleOf } from './ai-activity'

const ru = (text: string): string => translateText(text, 'ru')

describe('the runs of the AI in Russian', () => {
  it('every title the core gives a run has Russian', () => {
    for (const title of Object.values(AI_TITLES)) expect(ru(title), title).not.toBe(title)
  })

  it('the pill translates the title inside its line: working (with the time and the count of others), finished, failed, stopped', () => {
    for (const title of Object.values(AI_TITLES)) {
      const russian = ru(title)
      expect(ru(`AI working: ${title} · 0:23`)).toBe(`ИИ работает: ${russian} · 0:23`)
      expect(ru(`AI working: ${title} · 12:05 (+2)`)).toBe(`ИИ работает: ${russian} · 12:05 (+2)`)
      expect(ru(`AI: ${title} finished`)).toBe(`ИИ: ${russian} — готово`)
      expect(ru(`AI: ${title} failed`)).toBe(`ИИ: ${russian} — ошибка`)
      expect(ru(`AI: ${title} stopped`)).toBe(`ИИ: ${russian} — остановлено`)
    }
    expect(ru('AI: Proposing post ideas finished')).toBe('ИИ: Предложение идей для постов — готово')
  })

  it('a run that corrects an answer is named after the run it corrects, alone and inside the pill', () => {
    const title = titleOf('studio.ideas.repair')
    expect(title).toBe('Correcting: proposing post ideas')
    expect(ru(title)).toBe('Исправление ответа: предложение идей для постов')
    expect(ru(`AI: ${title} failed`)).toBe('ИИ: Исправление ответа: предложение идей для постов — ошибка')
  })

  it('a title given in words by a service is translated by its own rule, and one with no Russian stays inside the Russian line', () => {
    expect(ru('AI working: Reading who follows Insta Vivaa · 1:02')).toBe('ИИ работает: Чтение подписчиков: Insta Vivaa · 1:02')
    expect(ru('AI: some.new.label finished')).toBe('ИИ: some.new.label — готово')
  })

  it('the states beside the time in the panel have Russian, and other lines that begin with "AI" are left to their own rules', () => {
    expect(ru('finished · 0:12')).toBe('готово · 0:12')
    expect(ru('working · 0:03')).toBe('работает · 0:03')
    expect(ru('AI engine: Codex')).toBe('ИИ-движок: Codex')
  })
})
