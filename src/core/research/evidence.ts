// The evidence of a study (REQ-019, REQ-021): the only writer of research records, the owner's curation of them, and what may support a conclusion.
//
// Rules enforced here:
//  - a record enters only through `intake`, which keeps what `minimize` allows (DEC-066) and nothing else;
//  - one record per canonical address within a study; a source found again updates what was extracted and never brings back an excluded record,
//    never overwrites an owner's correction and never changes whether the source can still be verified;
//  - a new record is included (DEC-065); the owner excludes, restores and corrects, and each of these outlives every later search;
//  - a source whose original is gone stays on the list, marked, and cannot support a conclusion made afterwards; a conclusion already recorded
//    keeps the records it stood on as they were;
//  - every line research writes to the log goes through the same scrubbing as the records.
//
// `ResearchEvidence` is the one door to all of it for the rest of the application; each subject has its own `evidence-*.ts` file behind it.

import type {
  Assumption, ConclusionSnapshot, Evidence, EvidenceCorrections, EvidenceField, EvidenceRef, EvidenceView, SourceState, StudyRef
} from '../../shared/research'
import type { Id, LogLevel } from '../../shared/types'
import type { Core } from '../core'
import { EvidenceConclusions, type ConclusionInput } from './evidence-conclusions'
import { EvidenceCuration } from './evidence-curation'
import { failureWords, logResearch } from './evidence-diagnostics'
import { EvidenceGrouping } from './evidence-grouping'
import { EvidenceIntake, type IntakeContext, type IntakeResult } from './evidence-intake'
import { EvidenceLabelling } from './evidence-labels'
import { minimizeAfterUpgrade } from './evidence-minimize'
import { EvidenceObservations } from './evidence-observations'
import { knownOwn, knownRemoved, messageAlias } from './evidence-ownership'
import { EvidencePrivacy } from './evidence-privacy'
import { quarantineGenericThread } from './evidence-quarantine'
import { EvidenceRecords } from './evidence-records'
import { EvidenceThreads } from './evidence-threads'
import type { LabelInput } from './labels'
import type { ResearchStudies } from './studies'

export { maskHistory, redactionMark } from './evidence-history'
export type { IntakeResult } from './evidence-intake'
export { MINIMIZE_REQUEST } from './evidence-minimize'

export class ResearchEvidence {
  private readonly records: EvidenceRecords
  private readonly saved: EvidenceConclusions
  private readonly privacy: EvidencePrivacy
  private readonly curation: EvidenceCuration
  private readonly labelling: EvidenceLabelling
  private readonly grouping: EvidenceGrouping
  private readonly observations: EvidenceObservations
  private readonly threads: EvidenceThreads
  private readonly sources: EvidenceIntake

  constructor(
    private readonly core: Core,
    private readonly studies: ResearchStudies
  ) {
    this.records = new EvidenceRecords(core, studies)
    this.saved = new EvidenceConclusions(core, studies, this.records)
    this.privacy = new EvidencePrivacy(core, studies, this.records)
    this.curation = new EvidenceCuration(core, this.records, this.privacy)
    this.labelling = new EvidenceLabelling(core, studies, this.privacy)
    this.grouping = new EvidenceGrouping(core, studies)
    this.observations = new EvidenceObservations(core, studies, this.records)
    this.threads = new EvidenceThreads(core, studies)
    this.sources = new EvidenceIntake(core, studies, { grouping: this.grouping, observations: this.observations, privacy: this.privacy, threads: this.threads })
  }

  // ───────────── reading ─────────────

  /** Every record of the study, newest first: excluded and unverifiable ones stay on the list with their marks. */
  list(ref: StudyRef): Evidence[] {
    return this.records.list(ref)
  }

  /** The records a conclusion made now may stand on: included by the owner's choice and still verifiable. */
  conclusionEvidence(ref: StudyRef): Evidence[] {
    return this.list(ref).filter((evidence) => evidence.counts)
  }

  conclusions(ref: StudyRef): ConclusionSnapshot[] {
    return this.saved.list(ref)
  }

  overview(ref: StudyRef): EvidenceView {
    return { items: this.list(ref), conclusions: this.conclusions(ref) }
  }

  // ───────────── intake ─────────────

  /**
   * Keeps what readers found for a study. Each item is what was extracted from one source (`EvidenceInput`); what is stored is decided by
   * `minimize` alone. Call inside `ResearchStudies.startJob`, so a paused study takes nothing new.
   */
  intake(ref: StudyRef, items: readonly unknown[], context?: IntakeContext): IntakeResult {
    return this.sources.intake(ref, items, context)
  }

  /** Keep the earliest selected story and its curation when several message addresses become one respondent story. */
  mergeReplyAliases(ref: StudyRef, targetId: Id, aliasIds: readonly Id[]): void {
    this.grouping.mergeReplyAliases(ref, targetId, aliasIds)
  }

  messageAlias(studyId: Id, address: string): Id | undefined {
    return messageAlias(this.core, studyId, address)
  }

  /** Removes names recognised only now from everything kept of these records and their aliases. True when a record changed. */
  scrubRetainedAliases(ref: StudyRef, ids: readonly Id[], names: readonly string[]): boolean {
    return this.privacy.scrubRetainedAliases(ref, ids, names)
  }

  /** Upgrade or retry a pending extraction using only the already minimized story. */
  labelFromSummary(ref: EvidenceRef, fields: Record<EvidenceField, string>, labels: LabelInput,
    names: string[], version: number | null, assumptions: Assumption[]): boolean {
    return this.labelling.labelFromSummary(ref, { fields, labels, names, version, assumptions })
  }

  // ───────────── the owner's curation ─────────────

  /** Exclude a record from analysis or restore it. Nothing is deleted, so either can be undone at any time. */
  setIncluded(ref: EvidenceRef, included: boolean): Evidence {
    return this.records.setIncluded(ref, included)
  }

  /** The owner's wording for some fields. `null` takes a correction back; an empty text says the field is unknown. */
  correct(ref: EvidenceRef, changes: EvidenceCorrections): Evidence {
    return this.curation.correct(ref, changes)
  }

  recordLabelCorrection(evidenceId: Id, label: string): void {
    this.curation.recordLabelCorrection(evidenceId, label)
  }

  confirmField(ref: EvidenceRef, field: EvidenceField): void {
    this.curation.confirmField(ref, field)
  }

  // ───────────── whose the original is and whether it can still be read ─────────────

  knownOwn(productId: Id, address: string): boolean {
    return knownOwn(this.core, productId, address)
  }

  knownRemoved(productId: Id, address: string): boolean {
    return knownRemoved(this.core, productId, address)
  }

  /** A real connector read identifies a message as the product's own, even before a study links that thread. */
  observeOwn(ref: StudyRef, url: string): void {
    this.observeOwnForProduct(this.studies.require(ref).productId, url)
  }

  observeOwnForProduct(productId: Id, url: string): void {
    this.observations.observeOwn(productId, url)
  }

  /**
   * Buyer messages of a linked thread turned out to be the product's own: they are no longer new replies. The thread's number goes down by as
   * many as it still counts (never below zero: a number already acknowledged by a summary is not touched), and the study's number by the same.
   */
  uncountReplies(linkedThreadId: Id, count: number): void {
    this.observations.uncountReplies(linkedThreadId, count)
  }

  /**
   * A reader saw that the original is gone (deleted, removed, unavailable for good), or read it again. Say `unverifiable` only for an explicit
   * sign from the source: a read that failed or came back incomplete says nothing about it.
   */
  setSourceState(ref: EvidenceRef, state: SourceState): Evidence {
    return this.records.setSourceState(ref, state)
  }

  /** A product's verified removal or own identity applies to all matching current sources, across its studies. */
  markMatchingSourceRemoved(ref: StudyRef, url: string, includeComments: boolean): void {
    this.observations.markSourcesRemoved(this.studies.require(ref).productId, url, includeComments)
  }

  /** A search read explicitly observed removal; update linked status before reconciling direct and grouped evidence. */
  observeRemoval(ref: StudyRef, address: string, commentExternalId?: string): void {
    this.observeRemovalForProduct(this.studies.require(ref).productId, address, commentExternalId)
  }

  observeRemovalForProduct(productId: Id, address: string, commentExternalId?: string): void {
    this.observations.observeRemoval(productId, address, commentExternalId)
  }

  /** A monotonically increasing revision across a thread's explicit source observations. */
  removalRevision(ref: StudyRef, url: string): number {
    return this.observations.removalRevision(ref, url)
  }

  // ───────────── conclusions ─────────────

  /**
   * Records a conclusion with a copy of the records it stands on. Every one of them must be able to support a conclusion now: an excluded record
   * or one whose original is gone is refused. Later observations do not change it, except marked privacy-only removal of identified personal data.
   */
  recordConclusion(ref: StudyRef, input: ConclusionInput): ConclusionSnapshot {
    return this.saved.record(ref, input)
  }

  // ───────────── threads that belong to a study ─────────────

  /**
   * Names a thread of a product's channel as part of a study (its own question, or a thread the owner attached). From then on the generic reader
   * of channels omits third parties' words in it. Naming the same thread again changes nothing.
   */
  registerThread(ref: StudyRef, input: { channelId: Id; externalId: string; url?: string }): void {
    this.threads.registerThread(ref, input)
  }

  /** Protect a candidate while access is checked, without claiming an unreadable thread for a study. */
  checkThread<T>(ref: StudyRef, input: { channelId: Id; externalId: string; url: string }, read: () => Promise<T | null>, accept?: (verified: T) => void): Promise<T | null> {
    return this.threads.checkThread(ref, input, read, accept)
  }

  /** Asked by the generic reader for every thread it stores. */
  guardsThread(channelId: Id, externalId: string): boolean {
    return this.threads.guardsThread(channelId, externalId)
  }

  /**
   * True when `externalId` is an owner-linked research question thread for the product of `channelId` on the same platform.
   * Linked research threads are routed away from generic full-text ingestion, opportunity creation, triage and automatic replies (REQ-021).
   */
  isLinkedThread(channelId: Id, externalId: string): boolean {
    return this.threads.isLinkedThread(channelId, externalId)
  }

  /**
   * After an upgrade, every thread a study already guards is reduced once by today's rule (migration 428 leaves the request in `settings`): an
   * earlier version reduced fewer tables. Nothing happens on any later start.
   */
  minimizeAfterUpgrade(): void {
    minimizeAfterUpgrade(this.core)
  }

  /**
   * Cleans generic discussion/comment/finding/opportunity rows that monitoring may have stored BEFORE a thread was linked to a study (DEC-067, REQ-021).
   * Pending generic opportunities are cancelled (approvals invalidated) so automatic replies can never run; unreferenced third-party rows are removed
   * and any row still referenced by a sent/in-flight action has third-party text replaced by an omission marker.
   */
  quarantineGenericThread(productId: Id, channelId: Id, externalId: string): void {
    quarantineGenericThread(this.core, productId, channelId, externalId)
  }

  // ───────────── diagnostics ─────────────

  /** The only way research writes to the log. `links` are source links that may stay readable in the line. */
  log(level: LogLevel, message: string, links: readonly string[] = [], channelId: Id | null = null): void {
    logResearch(this.core, level, message, links, channelId)
  }

  /** A failure of research work, in words that are safe to show and to keep. */
  failure(error: unknown, _links: readonly string[] = []): string {
    return failureWords(error)
  }
}
