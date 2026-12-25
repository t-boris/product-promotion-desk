// Shared set-up of the tests of Send in the Feed: a post the AI has read in full, on a channel the app does not read, and a mission service whose AI is a script.

import type { FindingSendResult } from '../../shared/api'
import type { Capability } from '../../shared/types'
import type { PostMissionOutcome, PostMissionRequest, PostMissionService } from '../browser-agent/post-submit'
import { FindingStore } from './findings'
import { verifiedCapabilities, type World } from './test-fixture'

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

/** The AI presses the control once, as the application's submit step does. */
export const presses = async (request: PostMissionRequest): Promise<void> => {
  await request.authority.lease(async (lease) => {
    lease.commit()
    return lease.ticket
  })
}

export const POST = 'https://fake.test/@brand/posts/1'
export const COMMENT_URL = 'https://fake.test/@brand/posts/1/comment/c1'
export const COMMENTS = [
  { author: 'anna', text: 'Try a free chart site', depth: 0, url: COMMENT_URL },
  { author: 'bob', text: 'No address on this one', depth: 0, url: '' },
  { author: 'brand_account', text: 'Our own words', depth: 0, url: 'https://fake.test/@brand/posts/1/comment/own' }
]

/** This world with one channel the app does not read and one post of the Feed that the AI has read in full. */
export function feedPostIn(world: World, script: ScriptedMissions['script'] = presses, capabilities?: Capability[]): { missions: ScriptedMissions; findingId: string } {
  world.connector.canRead = false
  world.channel = world.addChannel({ reads: false, mode: 'approval', status: 'active', target: '@brand', capabilities })
  const missions = new ScriptedMissions(script)
  world.core.services.postMissions = missions
  const findings = new FindingStore(world.core)
  findings.addWatched(
    world.product.id,
    world.channel.id,
    {
      url: POST,
      title: 'Which app draws a chart?',
      author: 'poster',
      label: 'notice',
      relation: 'Asks for a tool.',
      about: 'The author asks which app draws a natal chart.',
      thread: 'Two people answer.',
      replyTo: '',
      comment: '',
      comments: COMMENTS,
      analysis: '',
      topics: [],
      images: [],
      own: false,
      replies: null,
      score: null
    },
    false
  )
  const findingId = (world.core.db.prepare('SELECT id FROM findings ORDER BY rowid DESC LIMIT 1').get() as { id: string }).id
  return { missions, findingId }
}

export const place = (index: number) => ({ position: index, author: COMMENTS[index].author, text: COMMENTS[index].text })

/** Replying is something the site itself does not allow this account (it is banned there): the one kind of restriction that can still reach the window. */
export const SITE_WORDS = 'This account is banned from r/test.'
export const restricted = (status: 'restricted' | 'needs_user' = 'restricted'): Capability[] => verifiedCapabilities().map((c) => (c.key === 'publish_reply' ? { ...c, status, detail: SITE_WORDS } : c))

/** What the tests ask of the world they are in; the world is made anew by every test, so it is looked up at each call. */
export function findingSendTools(world: () => World) {
  const send = (findingId: string, where: ReturnType<typeof place> | null, text: string): Promise<FindingSendResult> =>
    world().core.router.call('findings.send', { id: findingId, place: where, text })
  const schedule = (findingId: string, where: ReturnType<typeof place> | null, text: string, at: string): Promise<FindingSendResult> =>
    world().core.router.call('findings.schedule', { id: findingId, place: where, text, at })
  /** A time this far from now, as the planned time of a comment. */
  const inMinutes = (minutes: number): string => new Date(world().clock.now().getTime() + minutes * 60_000).toISOString()
  /** A reply of the Inbox, on a channel the application reads: not an answer from the Feed. */
  async function inboxReply() {
    world().connector.canRead = true
    return world().readyReply({ channel: world().addChannel({ target: 'r/inbox', status: 'active' }) })
  }
  const approvals = () => world().core.db.prepare('SELECT approved_by AS by, invalidated_at AS invalidated FROM approvals ORDER BY rowid').all() as { by: string; invalidated: string | null }[]
  const opportunities = () => world().core.db.prepare('SELECT * FROM opportunities').all() as Record<string, unknown>[]
  const actions = () => world().core.db.prepare('SELECT state, destination FROM send_actions').all() as { state: string; destination: string }[]

  return { send, schedule, inMinutes, inboxReply, approvals, opportunities, actions }
}
