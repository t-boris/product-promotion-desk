// What every part of the assistant works with: its rows, the requests to the AI under way and the notifications about their results.
import { ApiError } from '../../shared/api'
import type { AssistantView } from '../../shared/assistant'
import { translateText } from '../../shared/i18n/translate'
import type { Id } from '../../shared/types'
import { readyEngine } from '../assist/gate'
import { askWithRepair, type Parsed } from '../assist/kit'
import type { Core } from '../core'
import { tx } from '../db/database'
import type { AppNotification, NotificationSink } from '../pipeline/attention-notify'
import { AiError, type AiTask } from '../ports'
import { productFacts, type Fact } from './facts'
import { AssistantStore } from './store'

/** One request to the AI. `apply` writes the answer and `fail` the reason. */
export interface AssistantRequest<T> {
  /** Called when the engine is ready, so the AI is given what is known at that moment. */
  prepare: () => { task: AiTask; read: (raw: unknown) => Parsed<T> }
  apply: (value: T) => void
  fail: (reason: string, stopped: boolean) => void
}

function failureReason(error: unknown, stopped: boolean): string {
  if (stopped) return 'You stopped the assistant.'
  return error instanceof ApiError || error instanceof AiError ? error.message : 'The assistant could not answer.'
}

export class AssistantWorkspace {
  readonly store: AssistantStore
  /** The requests under way: the message, or the proposal of a product, and how to stop them. */
  private readonly running = new Map<string, AbortController>()
  private closed = false
  private sink: NotificationSink | null = null
  /** Notifications made before the application could show any: a search the last closing cut off. */
  private early: AppNotification[] = []

  constructor(readonly core: Core) {
    this.store = new AssistantStore(core)
  }

  facts(productId: Id): Fact[] {
    return productFacts(this.core, productId, this.store.memory(productId))
  }
  changed(productId: Id): AssistantView {
    this.core.events.changed('assistant')
    return this.store.view(productId)
  }

  // ───────────── notifications ─────────────

  notifyThrough(sink: NotificationSink): void {
    this.sink = sink
    for (const notification of this.early.splice(0)) sink.notify(notification)
  }
  /** One notification for one result (DEC-012), when the owner has notifications on. A press on it opens `path` of the product with the panel. */
  notify(productId: Id, id: Id, what: string, body: string, path: string): void {
    const { notifications, language } = this.core.settings.app()
    if (!notifications) return
    const notification: AppNotification = {
      id: `assistant:${id}`, kind: 'assistant', title: `${this.core.repos.product(productId).name}: ${translateText(what, language)}`, body: translateText(body, language),
      hash: `#/${path}?product=${encodeURIComponent(productId)}&assistant=1`
    }
    if (this.sink) this.sink.notify(notification)
    else this.early.push(notification)
  }

  // ───────────── requests to the AI ─────────────

  /** The application is closing: nothing new is written. */
  get closing(): boolean {
    return this.closed
  }
  shutdown(): void {
    this.closed = true
    for (const abort of this.running.values()) abort.abort()
  }
  isRunning(key: string): boolean {
    return this.running.has(key)
  }
  stop(productId: Id): void {
    for (const [key, abort] of this.running) if (key.startsWith(`${productId}:`)) abort.abort()
  }

  /**
   * Runs one request in the background. Its answer or its failure is written once; both are skipped once the application closes, and what was
   * waiting is then found by `recover`. Nothing is repeated by itself.
   */
  ask<T>(key: string, request: AssistantRequest<T>): void {
    const abort = new AbortController()
    this.running.set(key, abort)
    void this.run(key, abort, request)
  }

  private async run<T>(key: string, abort: AbortController, request: AssistantRequest<T>): Promise<void> {
    let done: () => void
    try {
      if (!this.core.acceptsNewWork()) throw new ApiError('invalid_state', 'This computer cannot start work right now.')
      const engine = await readyEngine(this.core)
      const { task, read } = request.prepare()
      const value = await askWithRepair(engine, task, read, { signal: abort.signal })
      if (abort.signal.aborted) throw new AiError('cancelled', 'cancelled')
      done = () => request.apply(value)
    } catch (error) {
      const stopped = abort.signal.aborted || (error instanceof AiError && error.kind === 'cancelled')
      const reason = failureReason(error, stopped)
      if (!stopped) this.core.log.warn('assistant', `The assistant could not answer: ${reason}`)
      done = () => request.fail(reason, stopped)
    }
    if (this.running.get(key) === abort) this.running.delete(key)
    if (this.closed || !this.core.db.open) return
    this.write(done)
    this.core.events.changed('assistant')
  }

  private write(done: () => void): void {
    try {
      tx(this.core.db, done)
    } catch (error) {
      // The product was deleted while the AI worked: there is no conversation to write to.
      this.core.log.warn('assistant', `An answer could not be kept: ${error instanceof Error ? error.message : String(error)}`)
    }
  }
}
