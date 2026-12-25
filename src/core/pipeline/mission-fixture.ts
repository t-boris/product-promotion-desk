// Shared by the tests of publishing through the AI in the account's browser: a mission service whose AI is a script, and the moves a test makes
// around it. The tests own their world, so the tools are given a way to reach the current one.

import type { Opportunity } from '../../shared/types'
import type { PostMissionOutcome, PostMissionRequest, PostMissionService } from '../browser-agent/post-submit'
import type { SendTicket } from '../ports'
import type { PublishedItem } from '../testing/fake-connector'
import { SendBlockedError } from './gate'
import type { SendingFlow } from './sending'
import type { World } from './test-fixture'

/** A mission service whose AI is a script: it gets the request the send flow built, and answers as the service would. */
export class ScriptedMissions implements PostMissionService {
  readonly requests: PostMissionRequest[] = []
  constructor(private readonly script: (request: PostMissionRequest) => Promise<Partial<PostMissionOutcome> | void>) {}
  async run(request: PostMissionRequest): Promise<PostMissionOutcome> {
    this.requests.push(request)
    const said = (await this.script(request)) ?? {}
    return { ended: 'finished', committed: request.authority.committed, reported: null, humanCheck: null, warning: null, error: null, ...said }
  }
}

/** The publication as the site shows it after the AI pressed the control. */
function shownOnSite(world: World, request: PostMissionRequest, ticket: SendTicket): PublishedItem {
  const content = request.authority.content
  return {
    request: { kind: content.kind, destination: content.destination, parentExternalId: null, title: content.title, text: content.text, link: content.link, attachments: [] },
    ticket,
    visible: true,
    ref: { url: `${content.destination}#by-the-ai`, externalId: 'ai-pub-1' },
    createdAt: world.core.clock.now().toISOString()
  }
}

export function missionTools(current: () => World) {
  const sending = (): SendingFlow => current().sending as SendingFlow
  const publishCalls = (): number => current().connector.calls.filter((c) => c === 'publish').length
  const actionRow = (id: string) => current().core.db.prepare('SELECT state, error, result_url AS url, result_external_id AS externalId, authorization_basis AS basis FROM send_actions WHERE id = ?').get(id) as { state: string; error: string | null; url: string | null; externalId: string | null; basis: string }

  function useMissions(script: ConstructorParameters<typeof ScriptedMissions>[0]): ScriptedMissions {
    const missions = new ScriptedMissions(script)
    current().core.services.postMissions = missions
    current().core.settings.updateApp({ publishWith: 'ai_browser' })
    return missions
  }

  /** What the application's submit step does, as far as the send flow can see: lease a ticket, commit, press; the site then shows the text, or not. */
  async function press(request: PostMissionRequest, options: { show?: boolean; during?: (ticket: SendTicket) => void } = {}) {
    return request.authority.lease(async (lease) => {
      options.during?.(lease.ticket)
      lease.commit()
      if (options.show ?? true) current().connector.published.push(shownOnSite(current(), request, lease.ticket))
      return lease.ticket
    })
  }

  async function blocked(opp: Opportunity): Promise<string> {
    try {
      await sending().send(opp.id)
    } catch (error) {
      if (error instanceof SendBlockedError) return error.block.code
      throw error
    }
    throw new Error('expected the send to be blocked')
  }

  return { sending, publishCalls, actionRow, useMissions, press, blocked }
}
