// Preparation and local review of research questions. Publication services cannot address
// these records: they have no opportunity, ordinary draft, approval or send-action row.
import { authIssueOf } from '../../connectors/errors'
import { parseSubreddit } from '../../connectors/reddit/target'
import { ApiError } from '../../shared/api'
import { translateText } from '../../shared/i18n'
import {
  researchDraftText, type ResearchDraftInput, type ResearchDraftReview, type ResearchDraftTarget,
  type ResearchDraftVersion, type ResearchLinkedThread, type ResearchQuestionsView, type ResearchStudy, type StudyRef
} from '../../shared/research'
import type { Channel, Id } from '../../shared/types'
import { channelLanguage } from '../assist/kit'
import { requireText } from '../channels/errors'
import { ChannelsStore } from '../channels/store'
import type { Core } from '../core'
import { newId, tx } from '../db/database'
import { contentHash } from '../pipeline/hash'
import { normalizeIdentity, sha256 } from '../pipeline/util'
import type { ResearchEvidence } from './evidence'
import { publicAddress, redditThread } from './search-reader'
import { childNames, withoutPersonalData } from './scrub'
import { FlowStore } from '../pipeline/store'
import type { ResearchStudies } from './studies'

type DraftRow = Omit<ResearchDraftVersion, 'target' | 'review' | 'targetCurrent'> & {
  targetJson: string
  contentHash: string | null
  reviewedAt: string | null
  invalidatedAt: string | null
}
type ThreadRow = Omit<ResearchLinkedThread, 'target' | 'originalAuthorMatches'> & {
  targetJson: string
  originalAuthorMatches: number
}

function suggestion(study: ResearchStudy, language = 'English'): ResearchQuestionsView['suggestion'] {
  const locale = language === 'Russian' ? 'ru' : 'en'
  const questionMatches = /[\u0400-\u04ff]/i.test(study.question) === (locale === 'ru')
  const title = questionMatches ? withoutPersonalData(study.question).slice(0, 300) : translateText('Could you share a relevant past experience?', locale)
  const text = translateText('Thinking back to a time when you faced this question, what happened? What was difficult, what did you try, and how did it turn out? Did you pay for any help? Both good and bad experiences are welcome.', locale)
  return language === 'English' || language === 'Russian' ? { title, text } : { title: '', text: '' }
}

function reviewHash(draft: ResearchDraftVersion): string {
  const { target } = draft
  return contentHash({
    title: draft.title, text: researchDraftText(draft.text, target.disclosure), link: null, attachments: []
  }, { id: target.accountId, identity: target.identity }, target.destination, target.platform)
}

export class ResearchQuestions {
  constructor(
    private readonly core: Core,
    private readonly studies: ResearchStudies,
    private readonly evidence: ResearchEvidence
  ) {}

  private targets(study: ResearchStudy): ResearchDraftTarget[] {
    const product = this.core.repos.product(study.productId)
    return this.core.repos.listChannels().filter((c) => c.productId === study.productId && c.platform === 'reddit' && c.connectorId === 'reddit')
      .map((channel) => this.target(study, channel, product.name))
  }

  private target(study: ResearchStudy, channel: Channel, productName: string): ResearchDraftTarget {
    const account = this.core.repos.account(channel.accountId)
    const profiles = new ChannelsStore(this.core.db, this.core.clock, this.core.repos)
    const profileKind = account.profileId ? profiles.profile(account.profileId)?.profile.kind ?? null : null
    const language = channelLanguage(channel.settings.languages)
    const disclosureRequired = language !== 'English' && language !== 'Russian'
    const disclosure = disclosureRequired ? '' : `${translateText('Disclosure: I am affiliated with', language === 'Russian' ? 'ru' : 'en')} ${productName}.`
    const choice = {
      channelId: channel.id, platform: channel.platform, target: channel.target, destination: channel.url,
      accountId: account.id, author: account.identity || account.label, identity: account.identity,
      role: account.role?.name ?? null, profileKind,
      disclosure, ...(disclosureRequired ? { disclosureRequired: true } : {})
    }
    return { ...choice, suggestion: suggestion(study, language), key: sha256(JSON.stringify({ ...choice, ...(disclosureRequired ? { language } : {}), profileId: account.profileId, kind: account.kind, label: account.label })) }
  }

  private choice(study: ResearchStudy, channelId: Id, key: string): ResearchDraftTarget {
    const ref = { productId: study.productId, studyId: study.id }
    this.studies.requireChannel(ref, channelId)
    const target = this.targets(study).find((c) => c.channelId === channelId)
    if (!target || target.key !== key) throw new ApiError('conflict', 'The community or author changed. Select the current account and community again.')
    return target
  }

  view(ref: StudyRef): ResearchQuestionsView {
    const study = this.studies.require(ref)
    const targets = this.targets(study)
    const rows = this.core.db.prepare(`
      SELECT d.id, d.version, d.question_version AS questionVersion, d.target_json AS targetJson, d.title, d.text,
        d.created_at AS createdAt, d.rejected_at AS rejectedAt,
        r.content_hash AS contentHash, r.reviewed_at AS reviewedAt, r.invalidated_at AS invalidatedAt
      FROM research_draft_versions d LEFT JOIN research_draft_reviews r ON r.id = (
        SELECT id FROM research_draft_reviews WHERE draft_id = d.id ORDER BY rowid DESC LIMIT 1)
      WHERE d.study_id = ? ORDER BY d.version DESC
    `).all(study.id) as DraftRow[]
    const drafts = rows.map(({ targetJson, contentHash, reviewedAt, invalidatedAt, ...row }) => {
      const target = JSON.parse(targetJson) as ResearchDraftTarget
      const review: ResearchDraftReview | null = contentHash && reviewedAt ? { contentHash, reviewedAt, invalidatedAt } : null
      return { ...row, target, review, targetCurrent: targets.some((current) => current.key === target.key) }
    })
    const links = this.core.db.prepare(`
      SELECT id, question_version AS questionVersion, target_json AS targetJson, external_id AS externalId, url, provenance,
        original_author_matches AS originalAuthorMatches, verified_at AS verifiedAt, thread_state AS threadState
      FROM research_linked_threads WHERE study_id = ? ORDER BY rowid DESC
    `).all(study.id) as ThreadRow[]
    const threads = links.map(({ targetJson, originalAuthorMatches, ...row }) => ({
      ...row, target: JSON.parse(targetJson) as ResearchDraftTarget, originalAuthorMatches: Boolean(originalAuthorMatches)
    }))
    return { questionVersion: study.version, targets, drafts, threads, suggestion: suggestion(study) }
  }

  private touched(ref: StudyRef): ResearchQuestionsView {
    this.core.db.prepare('UPDATE research_studies SET updated_at = ? WHERE id = ? AND product_id = ?')
      .run(this.core.clock.now().toISOString(), ref.studyId, ref.productId)
    this.core.events.changed('research')
    return this.view(ref)
  }

  save(ref: StudyRef, questionVersion: number, expectedDraftId: Id | null, input: ResearchDraftInput): ResearchQuestionsView {
    tx(this.core.db, () => {
      const study = this.studies.require(ref)
      const previous = this.view(ref).drafts[0]
      if (questionVersion !== study.version || expectedDraftId !== (previous?.id ?? null)) {
        throw new ApiError('conflict', 'The question or draft changed. Reopen the latest version.')
      }
      if (!input || typeof input !== 'object') throw new ApiError('invalid_input', 'The draft is missing.')
      const target = this.choice(study, input.channelId, input.targetKey)
      if (target.disclosureRequired) {
        target.disclosure = requireText(input.disclosure, 'The affiliation disclosure')
        if (target.disclosure.length > 1000) throw new ApiError('invalid_input', 'The affiliation disclosure is too long.')
      }
      const title = requireText(input.title, 'The title')
      const text = requireText(input.text, 'The question text')
      if (title.length > 300 || researchDraftText(text, target.disclosure).length > 40000) {
        throw new ApiError('invalid_input', 'The research question is too long.')
      }
      const exactText = [title, text, target.disclosure]
      const names = exactText.flatMap(childNames)
      if (exactText.some((value) => withoutPersonalData(value, { names }) !== value)) {
        throw new ApiError('invalid_input', 'Research drafts must not contain personal data. Remove names, contacts and exact birth dates before saving.')
      }
      if (previous && !previous.rejectedAt && previous.questionVersion === study.version &&
        previous.title === title && previous.text === text && previous.target.key === target.key && previous.target.disclosure === target.disclosure) return
      this.core.db.prepare(`
        INSERT INTO research_draft_versions (id, study_id, version, question_version, channel_id, account_id, target_json, title, text, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(newId(), study.id, (previous?.version ?? 0) + 1, study.version, target.channelId, target.accountId,
        JSON.stringify(target), title, text, this.core.clock.now().toISOString())
    })
    return this.touched(ref)
  }

  review(ref: StudyRef, draftId: Id): ResearchQuestionsView {
    tx(this.core.db, () => {
      const view = this.view(ref)
      const draft = view.drafts[0]
      if (!draft || draft.id !== draftId || draft.rejectedAt || draft.questionVersion !== view.questionVersion) {
        throw new ApiError('invalid_state', 'Review the latest draft of the current question.')
      }
      if (!draft.targetCurrent) throw new ApiError('conflict', 'The community or author changed. Select the current account and community again.')
      const hash = reviewHash(draft)
      if (draft.review?.contentHash === hash && !draft.review.invalidatedAt) return
      const now = this.core.clock.now().toISOString()
      this.core.db.prepare('UPDATE research_draft_reviews SET invalidated_at = ? WHERE draft_id = ? AND invalidated_at IS NULL').run(now, draft.id)
      this.core.db.prepare('INSERT INTO research_draft_reviews (id, draft_id, content_hash, reviewed_at) VALUES (?, ?, ?, ?)')
        .run(newId(), draft.id, hash, now)
    })
    return this.touched(ref)
  }

  reject(ref: StudyRef, draftId: Id): ResearchQuestionsView {
    const draft = this.view(ref).drafts[0]
    if (!draft || draft.id !== draftId || draft.rejectedAt) throw new ApiError('invalid_state', 'Choose the latest unrejected draft.')
    this.core.db.prepare('UPDATE research_draft_versions SET rejected_at = ? WHERE id = ?').run(this.core.clock.now().toISOString(), draft.id)
    return this.touched(ref)
  }

  /** One explicit association per product/thread, with the original question and author snapshot.
   * Search registration alone does not make a source a question thread. */
  async link(ref: StudyRef, version: number, channelId: Id, targetKey: string, url: string): Promise<ResearchQuestionsView> {
    const study = this.studies.startJob(ref, (current) => current)
    if (version !== study.version) throw new ApiError('conflict', 'The question or draft changed. Reopen the latest version.')
    const target = this.choice(study, channelId, targetKey)
    const address = publicAddress(url)
    const externalId = address && redditThread(url, target.target)
    if (!address || !externalId) throw new ApiError('invalid_input', 'Use a Reddit thread from the selected community.')
    const existing = () => this.core.db.prepare(`
      SELECT l.study_id AS studyId, l.target_json AS targetJson FROM research_linked_threads l
      JOIN research_studies s ON s.id = l.study_id WHERE s.product_id = ? AND l.external_id = ?
    `).get(study.productId, externalId) as { studyId: Id; targetJson: string } | undefined
    const verifyOwner = () => {
      const previous = existing()
      if (previous) {
        const saved = JSON.parse(previous.targetJson) as ResearchDraftTarget
        if (previous.studyId !== study.id || saved.channelId !== target.channelId || saved.accountId !== target.accountId ||
          saved.identity !== target.identity || saved.destination !== target.destination) {
          throw new ApiError('invalid_state', 'That thread is already linked with a different study or author.')
        }
      }
      return previous
    }
    if (verifyOwner()) return this.view(ref)
    const channel = this.studies.requireChannel(ref, channelId)
    const { connector, ctx } = this.core.connectorContext(channelId)
    if (ctx.account.status === 'login_required') throw new ApiError('invalid_state', 'Sign in to the selected Reddit account before verifying the thread.')
    if (!channel.reads || channel.status === 'paused' || ctx.account.status !== 'ready' || connector.readsChannel?.(channel) === false) {
      throw new ApiError('invalid_state', 'The selected channel cannot read the thread.')
    }
    const verified = await this.evidence.checkThread(ref, { channelId, externalId, url: address }, async () => {
      try {
        const post = await connector.fetchThread(ctx, externalId, (removedId) => {
          this.studies.startJob(ref, () => undefined)
          if (removedId === externalId) this.evidence.observeRemoval(ref, address)
          else if (/^t1_/.test(removedId)) this.evidence.observeRemoval(ref, address, removedId)
        }, { requireCompleteComments: true })
        // The returned permalink must identify the actual community, not merely the supplied post id.
        if (!post || post.externalId !== externalId || !publicAddress(post.url) ||
          redditThread(post.url, target.target) !== externalId ||
          parseSubreddit(post.url)?.toLowerCase() !== parseSubreddit(target.target)?.toLowerCase()) return null
        const author = normalizeIdentity(target.identity)
        const flowStore = new FlowStore(this.core)
        const productAuthors = new Set(flowStore.productAccounts(study.productId, channel.accountId)
          .filter((account) => account.platform === channel.platform).map((account) => normalizeIdentity(account.identity)).filter(Boolean))
        const ownIds = new Set([...flowStore.confirmedExternalIds(channel.accountId), ...flowStore.productConfirmedExternalIds(channel)])
        const originalIsOwn = productAuthors.has(normalizeIdentity(post.author)) || ownIds.has(post.externalId) || this.evidence.knownOwn(study.productId, address)
        const ownCommentIds = post.comments.filter((comment) =>
          productAuthors.has(normalizeIdentity(comment.author)) || ownIds.has(comment.externalId)).map((comment) => comment.externalId)
        return { originalAuthorMatches: !!author && author === normalizeIdentity(post.author), originalIsOwn, ownCommentIds }
      } catch (error) {
        throw new ApiError('invalid_state', authIssueOf(error) === 'login'
          ? 'Sign in to the selected Reddit account before verifying the thread.'
          : 'The thread could not be verified. Try again when it is accessible.')
      }
    }, (verified) => {
      const current = this.studies.startJob(ref, (s) => s)
      if (current.version !== version) throw new ApiError('conflict', 'The question or draft changed. Reopen the latest version.')
      this.choice(current, channelId, targetKey)
      if (verifyOwner()) return
      this.core.db.prepare(`
        INSERT INTO research_linked_threads (id, study_id, question_version, target_json, external_id, url, provenance, original_author_matches, verified_at, original_is_own)
        VALUES (?, ?, ?, ?, ?, ?, 'owner_link', ?, ?, ?)
      `).run(newId(), study.id, version, JSON.stringify(target), externalId, address,
        Number(verified.originalAuthorMatches), this.core.clock.now().toISOString(), Number(verified.originalIsOwn))
      if (verified.originalIsOwn) this.evidence.observeOwn(ref, address)
      for (const id of verified.ownCommentIds) {
        if (/^t1_[a-z0-9]+$/i.test(id)) this.evidence.observeOwn(ref, `${address}/_/${id.slice(3)}`)
      }
      this.evidence.quarantineGenericThread(study.productId, channelId, externalId)
    })
    if (!verified) throw new ApiError('invalid_state', 'The thread could not be verified. Try again when it is accessible.')
    return this.touched(ref)
  }
}
