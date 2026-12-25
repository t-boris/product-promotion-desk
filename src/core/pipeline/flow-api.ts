// API handlers of the discussion → draft → approval → sending flow. Handlers stay thin: they validate state,
// call the flow services and return the shapes of src/shared/api.ts.

import { ApiError } from '../../shared/api'
import type { Channel, Id, OpportunityCard, Run } from '../../shared/types'
import type { Handlers } from '../api/router'
import type { Core } from '../core'
import { requireText } from '../channels/errors'
import { channelReads } from '../channels/reads'
import { buildCard } from './cards'
import type { BrowserWatchFlow } from './browser-watch'
import type { DraftingFlow } from './drafting'
import type { FindingPictures } from './finding-pictures'
import { checkIds, checkLabels, type FindingStore } from './findings'
import { SendBlockedError } from './gate'
import type { MonitorFlow } from './monitor'
import type { PublicationsFlow } from './publications'
import type { ReviewFlow } from './review'
import { listDiscussions, selectOlder } from './selection'
import type { SendingFlow } from './sending'
import type { FlowStore } from './store'

export interface FlowServices {
  core: Core
  store: FlowStore
  review: ReviewFlow
  monitor: MonitorFlow
  drafting: DraftingFlow
  sending: SendingFlow
  publications: PublicationsFlow
  findings: FindingStore
  watcher: BrowserWatchFlow
  pictures: FindingPictures
}

type CardOf = (id: Id) => OpportunityCard

const cardOf = ({ core, store }: FlowServices): CardOf => (id) => buildCard(core, store, store.requireOpportunity(id))

// ───────────── channel observation ─────────────

function setChannelStatus({ core, store }: FlowServices, channel: Channel, status: Channel['status'], statusDetail: string, nextCheckAt?: string): Channel {
  store.updateChannel(channel.id, { status, statusDetail, ...(nextCheckAt ? { nextCheckAt } : {}) })
  core.events.changed('attention')
  return core.repos.channel(channel.id)
}

function requireNotPaused(channel: Channel): void {
  if (channel.status === 'paused') throw new ApiError('channel_paused', 'The channel is paused. Resume it first.')
}

/**
 * A channel the app cannot read is activated without a first read (DEC-034): there is nothing to read and no baseline to store. It is active
 * so that the owner's own posts can go out; the monitor and the scheduler leave it alone, and no reply is ever prepared for it. One that the app
 * looks at in the account's browser (DEC-042) is active with nothing to say about itself, and its first look is planned: the scheduler makes it
 * (a look takes minutes, so it is not made inside this call).
 */
function activateOwnPosts(services: FlowServices, channel: Channel): Channel {
  const { core } = services
  const account = core.repos.account(channel.accountId)
  if (account.status !== 'ready') throw new ApiError('account_not_ready', `${account.label} is not signed in. Sign in first, then activate the channel.`)
  // Whether a post can be made there is not asked here: the AI only reads the channel from now on (DEC-045), and a community that forbids posts like
  // the owner's, or any post at all, is still worth reading. Posting stays stopped where it is decided: the approval and the send refuse a post whose
  // ability is unavailable or restricted, and the abilities table says why.
  // The AI watches it in the account's browser from now on, with no baseline to read first (DEC-042, DEC-045).
  return setChannelStatus(services, channel, 'active', '', core.clock.now().toISOString())
}

function requireReadableComments(channel: Channel): void {
  const read = channel.capabilities.find((c) => c.key === 'read_comments')
  if (read && (read.status === 'unavailable' || read.status === 'restricted')) {
    throw new ApiError('read_unavailable', `Comments cannot be read on this channel (${read.status}${read.detail ? `: ${read.detail}` : ''}), so it cannot be monitored.`)
  }
}

/** The first cycle stores what exists today as the baseline; it prepares no replies for it. */
async function takeBaseline({ core, monitor }: FlowServices, channel: Channel): Promise<void> {
  const result = await core.runs.track('monitor', { channelId: channel.id, productId: channel.productId }, async () => {
    const outcome = await monitor.runChannel(channel.id)
    return { status: outcome.status, summary: `Baseline: ${outcome.summary}` }
  })
  const after = core.repos.channel(channel.id)
  if (!result || result.status !== 'ok' || after.baselineDoneAt === null) {
    throw new ApiError('activation_failed', result?.summary ?? 'The first observation cycle failed.')
  }
}

async function activateChannel(services: FlowServices, channelId: Id): Promise<Channel> {
  const { core, store } = services
  let channel = store.requireChannel(channelId)
  requireNotPaused(channel)
  // Asked of the connector now, not read from what was stored: a site profile added or removed since changes what the app can read (DEC-034).
  const reads = channelReads(core, channel)
  if (reads !== channel.reads) {
    store.updateChannel(channelId, { reads })
    channel = store.requireChannel(channelId)
  }
  if (!reads) return activateOwnPosts(services, channel)
  requireReadableComments(channel)
  if (channel.baselineDoneAt === null) await takeBaseline(services, channel)
  return setChannelStatus(services, core.repos.channel(channelId), 'active', '')
}

async function checkChannelNow({ core, store, monitor, drafting }: FlowServices, channelId: Id): Promise<Run> {
  const channel = store.requireChannel(channelId)
  requireNotPaused(channel)
  await core.runs.track('monitor', { channelId, productId: channel.productId }, async () => {
    const outcome = await monitor.runChannel(channelId)
    // What the AI finds in a channel it only looks at in the browser is a finding: nothing is drafted for it (DEC-042).
    const prepared = channel.watchedInBrowser ? { prepared: 0, needsUser: 0, autoSent: 0 } : await drafting.processChannel(channelId)
    const extra = prepared.prepared + prepared.needsUser + prepared.autoSent > 0 ? `; ${prepared.prepared} draft(s) prepared, ${prepared.autoSent} sent automatically, ${prepared.needsUser} need you` : ''
    return { status: outcome.status, summary: `${outcome.summary}${extra}` }
  })
  const run: Run | undefined = core.runs.list({ channelId, limit: 5 }).find((r) => r.kind === 'monitor')
  if (!run) throw new ApiError('internal', 'The check ran but its record is missing.')
  return run
}

function setChannelPaused(services: FlowServices, channelId: Id, paused: boolean): Channel {
  const channel = services.store.requireChannel(channelId)
  if (paused) {
    // Pausing is for a channel that was started. A channel in setup has nothing to pause, and "resume" must never be a way round Activate
    // (its checks of the account and of posting), least of all for a channel the app does not read, which has no baseline to tell it apart.
    if (channel.status === 'setup') throw new ApiError('invalid_state', 'The channel has not been activated yet, so there is nothing to pause.')
    return setChannelStatus(services, channel, 'paused', 'Paused by you')
  }
  // "Resume" never leaves setup: that is what Activate is for, with its checks of the account and of posting. A channel the app does not read has
  // no first read to tell a started channel from a new one, so a started one is told by having left setup.
  const next = channel.baselineDoneAt || (channel.status !== 'setup' && !channel.reads) ? 'active' : 'setup'
  return setChannelStatus(services, channel, next, '')
}

const channelRoutes = (services: FlowServices): Handlers => ({
  'channels.discussions': ({ channelId }) => {
    services.store.requireChannel(channelId)
    return listDiscussions(services.core, channelId)
  },
  'channels.selectOlder': ({ channelId, discussionIds, selected }) => selectOlder(services.core, services.store, channelId, discussionIds, selected),
  'channels.activate': ({ channelId }) => activateChannel(services, channelId),
  'channels.checkNow': ({ channelId }) => checkChannelNow(services, channelId),
  'channels.setPaused': ({ channelId, paused }) => setChannelPaused(services, channelId, paused)
})

// ───────────── review queues ─────────────

/** A blocked send becomes a readable API error carrying the gate's reasons. */
async function sendManually(sending: SendingFlow, id: Id): Promise<void> {
  try {
    await sending.send(id)
  } catch (error) {
    if (error instanceof SendBlockedError) throw new ApiError('send_blocked', error.message)
    throw error
  }
}

const reviewRoutes = ({ core, store, review, drafting, sending }: FlowServices, card: CardOf): Handlers => ({
  'opportunities.list': (args) => {
    const filter = args ?? {}
    return store
      .list({ channelId: filter.channelId, productId: filter.productId, kind: filter.kind, source: filter.source, states: filter.states, withoutFeedAnswers: filter.withoutFeedAnswers === true })
      .map((opp) => buildCard(core, store, opp))
  },
  'opportunities.get': ({ id }) => card(id),
  'opportunities.prepareDraft': async ({ id }) => {
    await drafting.prepareOne(id, { explicit: true })
    return card(id)
  },
  'opportunities.saveDraft': async ({ id, draft }) => {
    await review.saveDraft(id, draft)
    return card(id)
  },
  'opportunities.approve': async ({ id }) => {
    await review.approve(id)
    return card(id)
  },
  'opportunities.hideComment': async ({ id, hidden }) => {
    await sending.setCommentHidden(id, hidden === true)
    return card(id)
  },
  'opportunities.reject': ({ id, reason }) => {
    review.reject(id, reason)
    return card(id)
  },
  'opportunities.purge': ({ id }) => {
    review.purge(id)
    return { id }
  },
  'opportunities.defer': ({ id }) => {
    review.defer(id)
    return card(id)
  },
  'opportunities.send': async ({ id }) => {
    await sendManually(sending, id)
    return card(id)
  },
  'opportunities.reconcile': async ({ id }) => {
    await sending.reconcile(id)
    return card(id)
  },
  'opportunities.resolveUnknown': async ({ id, outcome, url }) => {
    await sending.resolveUnknown(id, outcome, url)
    return card(id)
  }
})

// ───────────── what the AI triage judged of a channel's posts (DEC-040) ─────────────

// Ids are global: marking a finding seen needs no product, and an id that is not a finding is ignored.
const findingRoutes = ({ findings, watcher, pictures }: FlowServices): Handlers => ({
  'findings.list': ({ productId, channelId, labels, limit }) => findings.list({ productId: requireText(productId, 'The product'), channelId: channelId || undefined, labels: checkLabels(labels), limit }),
  'findings.counts': ({ productId, channelId }) => findings.counts(requireText(productId, 'The product'), channelId || undefined),
  'findings.thread': ({ id }) => findings.thread(requireText(id, 'The finding')),
  'findings.markSeen': ({ ids }) => {
    if (findings.markSeen(checkIds(ids)) > 0) findings.notify()
  },
  'findings.markUnseen': ({ ids }) => {
    if (findings.markUnseen(checkIds(ids)) > 0) findings.notify()
  },
  'findings.pictures': ({ id }) => findings.pictures(requireText(id, 'The post')),
  'findings.picture': ({ id, side }) => pictures.dataUrl(requireText(id, 'The picture'), side),
  'findings.savePicture': ({ id }) => pictures.save(requireText(id, 'The picture')),
  // "Check with AI" on a post: the AI opens it in the account's browser and reads it in full. Nothing is replied to, sent or approved.
  'findings.readNow': ({ id }) => watcher.readPost(findings.get(requireText(id, 'The post'))),
  'findings.setStarred': ({ id, starred }) => {
    if (typeof starred !== 'boolean') throw new ApiError('invalid_input', 'Say whether the post is starred.')
    findings.setStarred(requireText(id, 'The post'), starred)
    findings.notify()
  }
})

// ───────────── standalone publications ─────────────

const publicationRoutes = ({ core, store, publications }: FlowServices, card: CardOf): Handlers => ({
  'publications.suggest': async ({ channelId }) => card((await publications.suggest(channelId)).id),
  'publications.suggestPersonal': async ({ channelId }) => card((await publications.suggestPersonal(channelId)).id),
  'publications.create': async ({ channelId, draft, ideaId, sessionId, angleId, suggestionId }) => {
    // The idea (and the session and its angle) a post names is checked before the post is made, and linked once it is: a post of another
    // product's idea is never saved.
    const link = ideaId === undefined && sessionId === undefined ? null : (core.services.studio?.forPost({ ideaId, sessionId, angleId, suggestionId }, store.requireChannel(channelId).productId) ?? null)
    const created = await publications.create(channelId, draft)
    link?.([created.id])
    return card(created.id)
  },
  'publications.schedule': ({ id, at }) => card(publications.schedule(id, at).id),
  'publications.enqueue': ({ id }) => card(publications.enqueue(requireText(id, 'The item')).id)
})

export function registerFlowApi(services: FlowServices): void {
  const card = cardOf(services)
  for (const routes of [channelRoutes, reviewRoutes, findingRoutes, publicationRoutes]) services.core.router.register(routes(services, card))
}
