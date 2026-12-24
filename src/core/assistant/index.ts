import type { Core } from '../core'
import { Assistant } from './service'

export function register(core: Core): void {
  const assistant = new Assistant(core)
  core.services.assistant = assistant
  assistant.recover()
  core.onShutdown(() => assistant.shutdown())
  core.router.register({
    'assistant.view': ({ productId }) => assistant.view(productId),
    'assistant.open': ({ productId }) => assistant.open(productId),
    'assistant.propose': ({ productId }) => assistant.propose(productId),
    'assistant.notNow': ({ productId, proposalId }) => assistant.notNow(productId, proposalId),
    'assistant.send': ({ productId, text, place }) => assistant.send(productId, text, place),
    'assistant.retry': ({ productId, messageId }) => assistant.retry(productId, messageId),
    'assistant.stop': ({ productId }) => assistant.stop(productId),
    'assistant.seen': ({ productId }) => assistant.seen(productId),
    'assistant.card.create': ({ productId, cardId, start }) => assistant.create(productId, cardId, start === true),
    'assistant.improvement.save': ({ productId, messageId }) => assistant.saveImprovement(productId, messageId),
    'assistant.memory.save': ({ productId, id, text }) => assistant.saveMemory(productId, id, text),
    'assistant.memory.forget': ({ productId, id }) => assistant.forget(productId, id),
    'assistant.term': ({ productId, key, state }) => assistant.term(productId, key, state),
    'assistant.skipCheck': ({ productId, messageId }) => assistant.skipCheck(productId, messageId)
  })
}
