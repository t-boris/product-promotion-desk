// The draft of the research question as the owner edits it: its fields, what blocks saving and reviewing it, and the actions on it.
import { useState } from 'react'
import type { ResearchDraftTarget, ResearchDraftVersion, ResearchQuestionsView, ResearchStudy } from '../../../../shared/research'
import { call, useAction } from '../../hooks'

/** The draft as typed. `disclosure` is what the owner wrote; it is used only when the channel needs the owner's own sentence. */
interface QuestionFields {
  key: string
  title: string
  text: string
  disclosure: string
}

/** The disclosure the question will carry: the owner's own where the channel needs one, else the one of the account. */
function effectiveDisclosure(target: ResearchDraftTarget | undefined, written: string): string {
  if (!target) return ''
  return target.disclosureRequired ? written.trim() : target.disclosure
}

function sameAsSaved(saved: ResearchDraftVersion, fields: QuestionFields, disclosure: string): boolean {
  return saved.target.key === fields.key && saved.title === fields.title.trim() && saved.text === fields.text.trim() && saved.target.disclosure === disclosure
}

/** What the draft still lacks, or null. */
function missingPart(target: ResearchDraftTarget | undefined, fields: QuestionFields, disclosure: string): string | null {
  if (!target) return 'Choose a community and account'
  if (!fields.title.trim()) return 'Enter a title.'
  if (!fields.text.trim()) return 'Enter the question text.'
  return disclosure ? null : 'Write your affiliation disclosure in the channel language.'
}

function reviewBlockedReason(current: ResearchDraftVersion | undefined, unchanged: boolean): string | null {
  if (!unchanged) return 'Save a draft version before marking it reviewed.'
  return current?.review && !current.review.invalidatedAt ? 'This version is already reviewed locally.' : null
}

async function saveQuestion(study: ResearchStudy, expectedDraftId: string | null, target: ResearchDraftTarget, fields: QuestionFields): Promise<void> {
  const { title, text, disclosure } = fields
  await call('research.questions.save', {
    productId: study.productId, studyId: study.id, questionVersion: study.version, expectedDraftId,
    draft: { channelId: target.channelId, targetKey: target.key, title, text, ...(target.disclosureRequired ? { disclosure } : {}) }
  })
}

/** The newest draft while it still counts: not rejected, and written for the study as it is now. */
function currentDraft(latest: ResearchDraftVersion | undefined, study: ResearchStudy): ResearchDraftVersion | undefined {
  return latest && !latest.rejectedAt && latest.questionVersion === study.version ? latest : undefined
}

/** The four fields: they start from the saved draft, or from the suggested question when there is none. */
function useQuestionFields(current: ResearchDraftVersion | undefined, view: ResearchQuestionsView) {
  const [key, setKey] = useState(current?.target.key ?? '')
  const [title, setTitle] = useState(current?.title ?? view.suggestion.title)
  const [text, setText] = useState(current?.text ?? view.suggestion.text)
  const [disclosure, setDisclosure] = useState(current?.target.disclosure ?? '')
  const fields: QuestionFields = { key, title, text, disclosure }
  return { fields, setKey, setTitle, setText, setDisclosure }
}

/** The community and account the question is for; choosing another one brings its suggested question and its disclosure. */
function useQuestionTarget(current: ResearchDraftVersion | undefined, view: ResearchQuestionsView, { fields, setKey, setTitle, setText, setDisclosure }: ReturnType<typeof useQuestionFields>) {
  const targetOf = (key: string) => view.targets.find((choice) => choice.key === key)
  const suggestionFor = (choice: ResearchDraftTarget | undefined) => choice?.suggestion ?? view.suggestion
  const target = targetOf(fields.key)
  const selectTarget = (nextKey: string) => {
    const previous = suggestionFor(target)
    const nextTarget = targetOf(nextKey)
    const next = suggestionFor(nextTarget)
    // Once saved or edited, the draft remains the owner's text.
    if (!current && fields.title === previous.title) setTitle(next.title)
    if (!current && fields.text === previous.text) setText(next.text)
    setDisclosure(nextTarget?.disclosure ?? '')
    setKey(nextKey)
  }
  return { target, selectTarget }
}

type QuestionOperation = 'save' | 'review' | 'reject'

/** What an operation works on: the newest draft, the one that still counts, and the question as it is typed. */
interface QuestionState {
  latest: ResearchDraftVersion | undefined
  current: ResearchDraftVersion | undefined
  target: ResearchDraftTarget | undefined
  fields: QuestionFields
}

async function carryOut(operation: QuestionOperation, study: ResearchStudy, { latest, current, target, fields }: QuestionState): Promise<void> {
  const ref = { productId: study.productId, studyId: study.id }
  if (operation === 'save' && target) await saveQuestion(study, latest?.id ?? null, target, fields)
  if (operation === 'review' && current) await call('research.questions.review', { ...ref, draftId: current.id })
  if (operation === 'reject' && latest) await call('research.questions.reject', { ...ref, draftId: latest.id })
}

export function useQuestionDraft({ study, view, reload }: { study: ResearchStudy; view: ResearchQuestionsView; reload: () => void }) {
  const latest = view.drafts[0]
  const current = currentDraft(latest, study)
  const question = useQuestionFields(current, view)
  const { fields, setTitle, setText, setDisclosure } = question
  const { target, selectTarget } = useQuestionTarget(current, view, question)
  const disclosure = effectiveDisclosure(target, fields.disclosure)
  const unchanged = !!current && sameAsSaved(current, fields, disclosure)
  const [invoke, action] = useAction(async (operation: QuestionOperation) => {
    if (operation === 'save' && !target) return
    await carryOut(operation, study, { latest, current, target, fields })
    reload()
  })
  const missing = missingPart(target, fields, disclosure)
  return {
    latest, current, target, fields, unchanged,
    selectTarget, setTitle, setText, setDisclosure,
    saveReason: missing ?? (unchanged ? 'No changes to save.' : null),
    reviewReason: missing ?? reviewBlockedReason(current, unchanged),
    invoke, busy: action.busy, error: action.error
  }
}

export type QuestionDraft = ReturnType<typeof useQuestionDraft>
