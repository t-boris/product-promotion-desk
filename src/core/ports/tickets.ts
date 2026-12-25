// Authorization tickets (REQ-004): nothing goes out without one.

import type { Id } from '../../shared/types'

/**
 * Proof, issued by the SendGate only, that one specific outgoing action has been authorized.
 * Connectors and the browser service refuse write-class operations without a valid ticket,
 * so an AI instruction alone can never cause a publication.
 */
export interface SendTicket {
  readonly id: string
  readonly actionId: Id
  readonly contentHash: string
  readonly accountId: Id
  readonly destination: string
  /** Epoch milliseconds. */
  readonly expiresAt: number
  readonly signature: string
}

export interface TicketVerifier {
  /** Throws TicketError unless the ticket is genuine, unexpired, unused for another action and matches `expect`. */
  assertValid(ticket: SendTicket, expect?: Partial<Pick<SendTicket, 'accountId' | 'destination' | 'contentHash'>>): void
}

export class TicketError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'TicketError'
  }
}
