// What the AI says to the person and to the application: a question, a value it chose, a rule to keep, and how the mission ended.

import type { McpToolResult } from '../mcp/protocol'
import { HAS_PLACEHOLDER, fail, ok, oneLine } from './toolbox-answers'
import type { ToolboxDeps } from './toolbox-types'

export class OwnerDesk {
  /** The question on the owner's screen; it stays there between the calls that wait for its answer. */
  private pending: Promise<string> | null = null

  constructor(
    private readonly deps: ToolboxDeps,
    private readonly askWaitMs: number
  ) {}

  async ask(question: string): Promise<McpToolResult> {
    if (!question.trim()) return fail('question is empty.')
    if (!this.pending) {
      this.pending = this.deps.ask(question)
      this.deps.say(`The AI asks you: ${oneLine(question, 200)}`)
    }
    const waited = await Promise.race([
      this.pending.then((text) => ({ text }), (error: unknown) => ({ error })),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), this.askWaitMs))
    ])
    if (waited === null) return ok('The owner has not answered yet. Call ask_owner again (with the same question) to keep waiting.')
    this.pending = null
    if ('error' in waited) return fail('The owner stopped this task. Stop now.')
    this.deps.say('You answered the AI.')
    return ok(`The owner answered: ${waited.text}`)
  }

  /** Keeps a rule for the next missions. A rule that carries a value the application types (an e-mail address, a name, a password) is refused: a rule is not a place for personal values. */
  rememberLesson(rule: string, scope: string): McpToolResult {
    if (!this.deps.remember) return fail('There is no remember_lesson tool in this mission.')
    const text = rule.replace(/\s+/g, ' ').trim()
    if (text.length < 8) return fail('The rule must be a short sentence.')
    if (HAS_PLACEHOLDER.test(text)) return fail('A rule has no {{NAME}} values in it.')
    const lower = text.toLowerCase()
    for (const value of Object.values(this.deps.values)) {
      if (value.value.length >= 4 && lower.includes(value.value.toLowerCase())) return fail('A rule must not contain an e-mail address, a name, a password or any value the owner gave you: write the rule without it.')
    }
    const kept = this.deps.remember(text.slice(0, 200), scope === 'all' ? 'all' : 'platform')
    this.deps.say(`Remembered: ${oneLine(text, 120)}`)
    return ok(kept.known ? 'The owner had taught you this already; it stays.' : 'Remembered. The next missions get this rule, and the owner can change or remove it.')
  }

  noteValue(label: string, value: string): McpToolResult {
    if (!label.trim() || !value.trim()) return fail('label and value must not be empty.')
    if (HAS_PLACEHOLDER.test(value)) return fail('Record the real value you chose, not a {{NAME}}.')
    this.deps.note(oneLine(label, 60), oneLine(value, 200))
    return ok('Recorded.')
  }

  report(status: string, reason: string): McpToolResult {
    if (status !== 'done' && status !== 'needs_owner' && status !== 'failed') return fail('status must be done, needs_owner or failed.')
    this.deps.report({ status, reason: oneLine(reason, 300) })
    return ok('Recorded. The mission is over: write one short sentence for the owner and stop.')
  }
}
