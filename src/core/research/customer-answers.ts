// What customers told the owner in person (DEC-007 of marketing-assistant). The owner enters each answer; no link can prove it, so it has
// a count of its own and never becomes a story of the study.
import { ApiError } from '../../shared/api'
import { CUSTOMER_ANSWER_LIMITS, visibleText, type CustomerAnswer, type CustomerAnswerInput, type StudyRef } from '../../shared/research'
import type { Id } from '../../shared/types'
import { isRecord } from '../assist/kit'
import type { Core } from '../core'
import { newId } from '../db/database'
import { assumptionsFor } from './labels'
import { unresolvedCue, withoutPersonalData } from './scrub'
import type { ResearchStudies } from './studies'

interface Row {
  id: Id
  studyId: Id
  who: string
  answeredOn: string
  text: string
  assumptionId: Id | null
  assumption: string | null
  createdAt: string
  updatedAt: string
}

const day = (value: unknown): string | null =>
  typeof value === 'string' && /^\d{4}-\d\d-\d\d$/.test(value) && new Date(`${value}T00:00:00Z`).toJSON()?.slice(0, 10) === value ? value : null

export class ResearchCustomerAnswers {
  constructor(private readonly core: Core, private readonly studies: ResearchStudies) {}

  list(ref: StudyRef): CustomerAnswer[] {
    const study = this.studies.require(ref)
    return (this.core.db.prepare(`SELECT id, study_id AS studyId, who, answered_on AS answeredOn, answer AS text, assumption_id AS assumptionId,
      assumption, created_at AS createdAt, updated_at AS updatedAt FROM research_customer_answers WHERE study_id = ?
      ORDER BY answered_on DESC, rowid DESC`).all(study.id) as Row[]).map(({ assumptionId, assumption, ...row }) => ({
      ...row, assumption: assumptionId && assumption ? { id: assumptionId, statement: assumption } : null
    }))
  }

  /** The text as typed, refused when it gives away a person: the owner rewords it, the program does not guess what to cut. */
  private clean(raw: unknown, max: number, missing: string, private_: string): string {
    const value = typeof raw === 'string' ? visibleText(raw) : ''
    if (!value) throw new ApiError('invalid_input', missing)
    if (value.length > max) throw new ApiError('invalid_input', `This is too long: at most ${max} characters.`)
    if (withoutPersonalData(value) !== value || unresolvedCue(value, 'field')) throw new ApiError('invalid_input', private_)
    return value
  }

  save(ref: StudyRef, input: CustomerAnswerInput): CustomerAnswer[] {
    const study = this.studies.require(ref)
    if (!isRecord(input)) throw new ApiError('invalid_input', 'The answer is missing.')
    const before = input.id === undefined ? null : this.list(ref).find((answer) => answer.id === input.id)
    if (before === undefined) throw new ApiError('not_found', 'This customer answer is no longer in the study.')
    const who = this.clean(input.who, CUSTOMER_ANSWER_LIMITS.who, 'Say who answered, without a name.', 'Describe who answered without a name, phone, address or exact date.')
    const text = this.clean(input.text, CUSTOMER_ANSWER_LIMITS.text, 'Write what the customer said.', 'Leave names, phones, addresses and exact dates out of what the customer said.')
    const answeredOn = day(input.answeredOn)
    if (!answeredOn) throw new ApiError('invalid_input', 'Choose the day the customer answered.')
    // The assumption an edited answer already has stays valid after the study's assumptions changed.
    const assumption = input.assumptionId === null ? null
      : assumptionsFor(this.core, study.id, study.version).find((item) => item.id === input.assumptionId) ??
        (before?.assumption?.id === input.assumptionId ? before.assumption : undefined)
    if (assumption === undefined) throw new ApiError('invalid_input', 'Choose an assumption of this study.')
    const now = this.core.clock.now().toISOString()
    this.core.db.prepare(`INSERT INTO research_customer_answers (id, study_id, who, answered_on, answer, assumption_id, assumption, created_at, updated_at)
      VALUES (@id, @study, @who, @answeredOn, @text, @assumptionId, @assumption, @now, @now)
      ON CONFLICT (id) DO UPDATE SET who = excluded.who, answered_on = excluded.answered_on, answer = excluded.answer,
        assumption_id = excluded.assumption_id, assumption = excluded.assumption, updated_at = excluded.updated_at`)
      .run({ id: before?.id ?? newId(), study: study.id, who, answeredOn, text, assumptionId: assumption?.id ?? null, assumption: assumption?.statement ?? null, now })
    this.core.events.changed('research')
    return this.list(ref)
  }

  remove(ref: StudyRef, id: Id): CustomerAnswer[] {
    const study = this.studies.require(ref)
    this.core.db.prepare('DELETE FROM research_customer_answers WHERE id = ? AND study_id = ?').run(id, study.id)
    this.core.events.changed('research')
    return this.list(ref)
  }
}
