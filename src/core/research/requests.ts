// The AI requests of a continued research (DEC-079). The engines report no price, so a run is limited in requests: every AI request of a
// study passes ResearchStudies.request, which counts it here while a run is under way and refuses it past the limit.
import { ApiError } from '../../shared/api'

/**
 * No new AI request may start in the study: the limit of the running continuation is reached, or the owner stopped it. Like a pause, it is
 * an `invalid_state`, so a search step stops as interrupted and keeps what it found.
 */
export class RequestLimitReached extends ApiError {
  constructor(readonly why: 'limit' | 'stopped') {
    super('invalid_state', why === 'limit' ? 'The limit of AI requests of this run was reached.' : 'Continuing the research was stopped.')
    this.name = 'RequestLimitReached'
  }
}

export class RequestMeter {
  used = 0
  /**
   * Requests kept back for the closing reading of the stories while the run searches. A search request is refused when it would leave fewer;
   * the run sets it back to zero for the reading.
   */
  reserve = 0
  /** Why the last request was refused; null while none was. */
  refused: 'limit' | 'stopped' | null = null
  private stopped = false

  constructor(readonly limit: number) {}

  /** Called right before every AI request of the study. */
  take(): void {
    if (this.stopped) throw this.refuse('stopped')
    if (this.used >= this.limit - this.reserve) throw this.refuse('limit')
    this.used += 1
  }

  /** The owner pressed Stop: the request under way ends as it ends, and none starts after it. */
  stop(): void {
    this.stopped = true
  }

  get isStopped(): boolean {
    return this.stopped
  }

  private refuse(why: 'limit' | 'stopped'): RequestLimitReached {
    this.refused = why
    return new RequestLimitReached(why)
  }
}
