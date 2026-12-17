// Row mappers and basic lookups shared by all core modules. Modules add their own queries on top.

import type {
  Account,
  Approval,
  Capability,
  Channel,
  ChannelPlan,
  ChannelSettings,
  Claim,
  Comment,
  Discussion,
  Draft,
  Finding,
  FindingTopic,
  Mailbox,
  Opportunity,
  PassportVersion,
  Product,
  Run,
  SendAction
} from '../shared/types'
import type { LocationOutcome } from '../shared/post-location'
import { parseInstagramUserTags } from '../shared/instagram-media'
import { parseQuickCard } from '../shared/quick-post'
import { parseVideoCover } from '../shared/video-cover'
import { DEFAULT_CHANNEL_SETTINGS } from '../shared/types'
import { parseJson, type Db } from './db/database'

type Row = Record<string, unknown>

export const mapProduct = (r: Row): Product => ({
  id: r.id as string,
  name: r.name as string,
  websiteUrl: (r.website_url as string | null) ?? null,
  addSiteLink: r.add_site_link !== 0,
  tagSiteLink: r.tag_site_link === 1,
  location: (r.location as string | null) ?? null,
  description: (r.description as string | null) ?? null,
  goals: parseJson(r.goals_json as string | null, []),
  activePassportVersionId: (r.active_passport_version_id as string | null) ?? null,
  analysisStatus: r.analysis_status as Product['analysisStatus'],
  createdAt: r.created_at as string,
  updatedAt: r.updated_at as string
})

export const mapPassportVersion = (r: Row): PassportVersion => ({
  id: r.id as string,
  productId: r.product_id as string,
  version: r.version as number,
  status: r.status as PassportVersion['status'],
  createdAt: r.created_at as string,
  approvedAt: (r.approved_at as string | null) ?? null
})

export const mapClaim = (r: Row): Claim => ({
  id: r.id as string,
  lineageId: r.lineage_id as string,
  passportVersionId: r.passport_version_id as string,
  section: r.section as Claim['section'],
  text: r.text as string,
  kind: r.kind as Claim['kind'],
  status: r.status as Claim['status'],
  sources: parseJson(r.sources_json as string, []),
  verifiedAt: (r.verified_at as string | null) ?? null,
  unconfirmedAvailability: r.unconfirmed_availability === 1,
  conflictsWith: parseJson(r.conflicts_json as string, []),
  createdAt: r.created_at as string,
  updatedAt: r.updated_at as string
})

/** An account with the role of its profile beside its own (the profile's wins, see mapAccount). */
const ACCOUNT_SELECT = 'SELECT a.*, p.role_name AS prof_role_name, p.role_voice AS prof_role_voice FROM accounts a LEFT JOIN profiles p ON p.id = a.profile_id'

export const mapAccount = (r: Row): Account => ({
  id: r.id as string,
  platform: r.platform as string,
  label: r.label as string,
  identity: (r.identity as string | null) ?? null,
  partition: r.partition as string,
  status: r.status as Account['status'],
  createdAt: r.created_at as string,
  // accounts.product_id is added by the channels migration (DEC-009); null means unassigned.
  productId: (r.product_id as string | null | undefined) ?? null,
  // The role of a login (DEC-010). A login that belongs to a profile speaks as the profile does (DEC-019): the profile's role wins.
  role: r.prof_role_name
    ? { name: r.prof_role_name as string, voice: (r.prof_role_voice as string | null | undefined) ?? '' }
    : r.role_name
      ? { name: r.role_name as string, voice: (r.role_voice as string | null | undefined) ?? '' }
      : null,
  // accounts.login_name comes with the DEC-014 channels migration.
  loginName: (r.login_name as string | null | undefined) ?? null,
  // accounts.email / mailbox_id come with the DEC-015 channels migration.
  email: (r.email as string | null | undefined) ?? null,
  mailboxId: (r.mailbox_id as string | null | undefined) ?? null,
  // accounts.profile_id comes with the profile migration (DEC-019).
  profileId: (r.profile_id as string | null | undefined) ?? null,
  // accounts.browser / via_account_id come with migration 209 (DEC-026, DEC-027).
  browser: r.browser === 'chrome' ? 'chrome' : 'internal',
  // accounts.access comes with migration 210 (DEC-055).
  access: r.access === 'api' ? 'api' : 'browser',
  signsInVia: (r.via_account_id as string | null | undefined) ?? null,
  // accounts.kind comes with migration 211 (DEC-074).
  kind: (r.kind as string | null | undefined) ?? null,
  // accounts.last_checked_at / last_check_signal come with migration 213 (DEC-095).
  lastCheckedAt: (r.last_checked_at as string | null | undefined) ?? null,
  lastCheckSignal: (r.last_check_signal as string | null | undefined) ?? null,
  // accounts.identity_url comes with migration 216.
  identityUrl: (r.identity_url as string | null | undefined) ?? null
})

export const mapMailbox = (r: Row, hasPassword = false, hasWebPassword = false): Mailbox => ({
  id: r.id as string,
  address: r.address as string,
  kind: 'existing',
  createdAt: r.created_at as string,
  imapHost: (r.imap_host as string | null | undefined) ?? null,
  imapPort: typeof r.imap_port === 'number' && r.imap_port > 0 ? r.imap_port : 993,
  imapSecure: r.imap_secure === undefined ? true : Boolean(r.imap_secure),
  imapUser: (r.imap_user as string | null | undefined) ?? null,
  webmailUrl: (r.webmail_url as string | null | undefined) ?? null,
  imapStatus: r.imap_status === 'ready' || r.imap_status === 'error' ? r.imap_status : 'unconfigured',
  imapError: (r.imap_error as string | null | undefined) ?? null,
  lastSyncedAt: (r.last_synced_at as string | null | undefined) ?? null,
  hasPassword,
  hasWebPassword
})

/**
 * `hasBrowser`: whether the channel's account works in a browser. A channel the application does not read is watched there (DEC-042, DEC-045);
 * one of an account that works through its platform's API has no browser, so it is only for the owner's own posts (LinkedIn, DEC-084).
 */
export const mapChannel = (r: Row, hasBrowser = true): Channel => ({
  id: r.id as string,
  productId: r.product_id as string,
  accountId: r.account_id as string,
  platform: r.platform as string,
  connectorId: r.connector_id as string,
  target: r.target as string,
  name: typeof r.name === 'string' && r.name.trim() !== '' ? r.name : null,
  starred: typeof r.starred_at === 'string' && r.starred_at !== '',
  overviewHidden: r.overview_hidden === 1,
  url: r.url as string,
  mode: r.mode as Channel['mode'],
  settings: { ...DEFAULT_CHANNEL_SETTINGS, ...parseJson<Partial<ChannelSettings>>(r.settings_json as string, {}) },
  capabilities: parseJson<Capability[]>(r.capabilities_json as string, []),
  status: r.status as Channel['status'],
  statusDetail: r.status_detail as string,
  baselineDoneAt: (r.baseline_done_at as string | null) ?? null,
  lookedBackAt: (r.looked_back_at as string | null) ?? null,
  lastRunAt: (r.last_run_at as string | null) ?? null,
  lastSuccessAt: (r.last_success_at as string | null) ?? null,
  nextCheckAt: (r.next_check_at as string | null) ?? null,
  plan: parseJson<ChannelPlan | null>(r.plan_json as string | null, null),
  reads: r.reads !== 0,
  watchedInBrowser: r.reads === 0 && hasBrowser,
  createdAt: r.created_at as string
})

export const mapDiscussion = (r: Row): Discussion => ({
  id: r.id as string,
  channelId: r.channel_id as string,
  externalId: r.external_id as string,
  url: r.url as string,
  title: r.title as string,
  author: r.author as string,
  body: r.body as string,
  postedAt: (r.posted_at as string | null) ?? null,
  selectedForProcessing: r.selected === 1,
  firstSeenAt: r.first_seen_at as string,
  lastSeenAt: r.last_seen_at as string
})

export const mapFinding = (r: Row): Finding => ({
  id: r.id as string,
  productId: r.product_id as string,
  channelId: r.channel_id as string,
  externalId: r.external_id as string,
  title: r.title as string,
  url: r.url as string,
  author: r.author as string,
  postedAt: (r.posted_at as string | null) ?? null,
  stage: r.stage as Finding['stage'],
  about: (r.about as string | null) ?? '',
  thread: (r.thread as string | null) ?? '',
  replyTo: (r.reply_to as string | null) ?? '',
  suggestedComment: (r.suggested_comment as string | null) ?? '',
  label: (r.label as Finding['label'] | null) ?? null,
  relation: r.relation as string,
  firstLook: r.first_look === 1,
  opportunityId: (r.opportunity_id as string | null) ?? null,
  seenAt: (r.seen_at as string | null) ?? null,
  starredAt: (r.starred_at as string | null) ?? null,
  own: r.is_own === 1,
  analysis: (r.analysis as string | null) ?? '',
  topics: parseTopics(r.topics_json),
  readAt: (r.read_at as string | null) ?? null,
  replies: (r.reply_count as number | null) ?? null,
  score: (r.score as number | null) ?? null,
  statsAt: (r.stats_at as string | null) ?? null,
  body: (r.body as string | null) ?? '',
  bodyAt: (r.body_at as string | null) ?? null,
  createdAt: r.created_at as string
})

/** The topics of a finding as stored: a list of { topic, idea }; anything else is nothing. */
function parseTopics(raw: unknown): FindingTopic[] {
  if (typeof raw !== 'string' || raw === '') return []
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.flatMap((entry) => (typeof entry === 'object' && entry !== null && typeof (entry as FindingTopic).topic === 'string' ? [{ topic: (entry as FindingTopic).topic, idea: typeof (entry as FindingTopic).idea === 'string' ? (entry as FindingTopic).idea : '' }] : []))
  } catch {
    return []
  }
}

export const mapComment = (r: Row): Comment => ({
  id: r.id as string,
  discussionId: r.discussion_id as string,
  channelId: r.channel_id as string,
  externalId: r.external_id as string,
  parentExternalId: (r.parent_external_id as string | null) ?? null,
  author: r.author as string,
  body: r.body as string,
  url: r.url as string,
  postedAt: (r.posted_at as string | null) ?? null,
  baseline: r.baseline === 1,
  isOwn: r.is_own === 1,
  hidden: r.hidden === 1,
  contentHash: r.content_hash as string,
  firstSeenAt: r.first_seen_at as string,
  lastSeenAt: r.last_seen_at as string
})

export const mapOpportunity = (r: Row): Opportunity => ({
  id: r.id as string,
  channelId: r.channel_id as string,
  productId: r.product_id as string,
  kind: r.kind as Opportunity['kind'],
  source: (r.source as Opportunity['source'] | undefined) ?? 'comment',
  state: r.state as Opportunity['state'],
  commentId: (r.comment_id as string | null) ?? null,
  discussionId: (r.discussion_id as string | null) ?? null,
  category: (r.category as Opportunity['category']) ?? null,
  decision: (r.decision as Opportunity['decision']) ?? null,
  destination: r.destination as string,
  reason: r.reason as string,
  scheduledAt: (r.scheduled_at as string | null) ?? null,
  groupId: (r.group_id as string | null) ?? null,
  findingId: (r.finding_id as string | null) ?? null,
  createdAt: r.created_at as string,
  updatedAt: r.updated_at as string
})

export const mapDraft = (r: Row): Draft => ({
  id: r.id as string,
  opportunityId: r.opportunity_id as string,
  title: (r.title as string | null) ?? null,
  text: r.text as string,
  link: (r.link as string | null) ?? null,
  attachments: parseJson(r.attachments_json as string, []),
  markup: (r.markup as Draft['markup'] | undefined) ?? 'legacy',
  flair: (r.flair as string | null | undefined) ?? null,
  topicTag: (r.topic_tag as string | null | undefined) ?? null,
  videoAs: r.video_as === 'reel' ? 'reel' : null,
  videoCover: typeof r.video_cover_json === 'string' ? parseVideoCover(parseJson<unknown>(r.video_cover_json, null)) : null,
  postForm: r.post_form === 'story' ? 'story' : null,
  altText: (r.alt_text as string | null | undefined) ?? null,
  userTags: typeof r.user_tags_json === 'string' ? parseInstagramUserTags(parseJson<unknown>(r.user_tags_json, [])).tags : [],
  postType: r.post_type === 'quick' ? 'quick' : 'article',
  card: r.post_type === 'quick' && typeof r.card_json === 'string' ? parseQuickCard(parseJson<unknown>(r.card_json, null)) : null,
  knowledgeVersionId: (r.knowledge_version_id as string | null) ?? null,
  usedClaimLineageIds: parseJson(r.used_claims_json as string, []),
  rationale: r.rationale as string,
  author: r.author as Draft['author'],
  createdAt: r.created_at as string
})

export const mapApproval = (r: Row): Approval => ({
  id: r.id as string,
  draftId: r.draft_id as string,
  contentHash: r.content_hash as string,
  accountId: r.account_id as string,
  destination: r.destination as string,
  approvedBy: r.approved_by as Approval['approvedBy'],
  ruleId: (r.rule_id as string | null) ?? null,
  approvedAt: r.approved_at as string,
  invalidatedAt: (r.invalidated_at as string | null) ?? null,
  invalidReason: (r.invalid_reason as string | null) ?? null
})

export const mapAction = (r: Row): SendAction => ({
  id: r.id as string,
  opportunityId: r.opportunity_id as string,
  draftId: r.draft_id as string,
  approvalId: r.approval_id as string,
  contentHash: r.content_hash as string,
  accountId: r.account_id as string,
  destination: r.destination as string,
  state: r.state as SendAction['state'],
  attemptedAt: r.attempted_at as string,
  completedAt: (r.completed_at as string | null) ?? null,
  resultUrl: (r.result_url as string | null) ?? null,
  resultExternalId: (r.result_external_id as string | null) ?? null,
  authorizationBasis: r.authorization_basis as string,
  knowledgeVersionId: (r.knowledge_version_id as string | null) ?? null,
  error: (r.error as string | null) ?? null,
  standing: (r.standing as SendAction['standing']) ?? null,
  standingNote: (r.standing_note as string | null) ?? null,
  standingCheckedAt: (r.standing_checked_at as string | null) ?? null,
  numbers: typeof r.numbers_read_at === 'string' ? { likes: (r.likes as number | null) ?? null, comments: (r.comments as number | null) ?? null, views: (r.views as number | null) ?? null, readAt: r.numbers_read_at } : null,
  standingNotice: typeof r.standing_notice === 'string' ? { by: (r.standing_notice_by as string | null) ?? '', text: r.standing_notice } : null,
  location: locationOf(r)
})

/** The place of a send as kept (migration 416): on the post, or not and why; null when none applied. */
function locationOf(r: Row): LocationOutcome | null {
  const place = (r.location_place as string | null) ?? ''
  if (r.location_state === 'attached') return { attached: true, place }
  if (r.location_state === 'not_attached') return { attached: false, place, reason: (r.location_note as string | null) ?? '' }
  return null
}

export const mapRun = (r: Row): Run => ({
  id: r.id as string,
  kind: r.kind as Run['kind'],
  channelId: (r.channel_id as string | null) ?? null,
  productId: (r.product_id as string | null) ?? null,
  status: r.status as Run['status'],
  startedAt: r.started_at as string,
  finishedAt: (r.finished_at as string | null) ?? null,
  summary: r.summary as string
})

/** Thin typed lookups. Throws a readable error when a record is missing. */
export class Repos {
  /** `viaApi`: whether a connector, by its id, works through its platform's API (DEC-055); such a channel has no browser to be watched in. */
  constructor(
    private readonly db: Db,
    private readonly viaApi: (connectorId: string) => boolean = () => false
  ) {}

  private readonly toChannel = (r: Row): Channel => mapChannel(r, !this.viaApi(r.connector_id as string))

  private one<T>(table: string, id: string, map: (r: Row) => T, label: string): T {
    const row = this.db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(id) as Row | undefined
    if (!row) throw new Error(`${label} not found: ${id}`)
    return map(row)
  }

  product(id: string): Product {
    return this.one('products', id, mapProduct, 'Product')
  }
  account(id: string): Account {
    const account = this.findAccount(id)
    if (!account) throw new Error(`Account not found: ${id}`)
    return account
  }
  /** The account, or null when it was removed: a send keeps the id of the login it went out with as evidence. */
  findAccount(id: string): Account | null {
    const row = this.db.prepare(`${ACCOUNT_SELECT} WHERE a.id = ?`).get(id) as Row | undefined
    return row ? mapAccount(row) : null
  }
  channel(id: string): Channel {
    return this.one('channels', id, this.toChannel, 'Channel')
  }
  discussion(id: string): Discussion {
    return this.one('discussions', id, mapDiscussion, 'Discussion')
  }
  comment(id: string): Comment {
    return this.one('comments', id, mapComment, 'Comment')
  }
  opportunity(id: string): Opportunity {
    return this.one('opportunities', id, mapOpportunity, 'Opportunity')
  }
  draft(id: string): Draft {
    return this.one('drafts', id, mapDraft, 'Draft')
  }
  action(id: string): SendAction {
    return this.one('send_actions', id, mapAction, 'Action')
  }

  listProducts(): Product[] {
    return (this.db.prepare('SELECT * FROM products ORDER BY created_at').all() as Row[]).map(mapProduct)
  }
  listAccounts(): Account[] {
    return (this.db.prepare(`${ACCOUNT_SELECT} ORDER BY a.created_at`).all() as Row[]).map(mapAccount)
  }
  listChannels(): Channel[] {
    return (this.db.prepare('SELECT * FROM channels ORDER BY created_at').all() as Row[]).map(this.toChannel)
  }
  /** The accounts a product works with (DEC-015): those its channels use, and those that were first created for it. */
  accountsOfProduct(productId: string): Account[] {
    const used = new Set(this.listChannels().filter((c) => c.productId === productId).map((c) => c.accountId))
    return this.listAccounts().filter((a) => used.has(a.id) || a.productId === productId)
  }

  latestDraft(opportunityId: string): Draft | null {
    const row = this.db
      .prepare('SELECT * FROM drafts WHERE opportunity_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1')
      .get(opportunityId) as Row | undefined
    return row ? mapDraft(row) : null
  }

  /** The valid (not invalidated) approval of a draft, if any. */
  activeApproval(draftId: string): Approval | null {
    const row = this.db
      .prepare('SELECT * FROM approvals WHERE draft_id = ? AND invalidated_at IS NULL ORDER BY approved_at DESC LIMIT 1')
      .get(draftId) as Row | undefined
    return row ? mapApproval(row) : null
  }

  lastAction(opportunityId: string): SendAction | null {
    const row = this.db
      .prepare('SELECT * FROM send_actions WHERE opportunity_id = ? ORDER BY attempted_at DESC, rowid DESC LIMIT 1')
      .get(opportunityId) as Row | undefined
    return row ? mapAction(row) : null
  }
}
