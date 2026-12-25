// What the owner is editing of a profile (DEC-019), as plain data: the draft, whether it differs from what is stored, and the stage of the screen.

import { fieldsOf, sameFields } from '../../../../shared/profile'
import type { Profile, ProfileFields, ProfileKind } from '../../../../shared/types'

export const PURPOSE_LIMIT = 400

/** What the owner is editing: the person or brand identity, and the few settings around it. */
export interface Draft {
  kind: ProfileKind
  label: string
  purpose: string
  roleName: string
  roleVoice: string
  platforms: string[]
  productId: string
  fields: ProfileFields
}

export const draftOf = (profile: Profile): Draft => ({
  kind: profile.kind,
  label: profile.label,
  purpose: profile.purpose,
  roleName: profile.role?.name ?? '',
  roleVoice: profile.role?.voice ?? '',
  platforms: profile.platforms,
  productId: profile.productId ?? '',
  fields: fieldsOf(profile)
})

const sameList = (a: string[], b: string[]): boolean => a.length === b.length && a.every((item) => b.includes(item))

export function draftChanged(draft: Draft, stored: Draft): boolean {
  return (
    draft.kind !== stored.kind ||
    draft.label.trim() !== stored.label ||
    draft.purpose.trim() !== stored.purpose ||
    draft.roleName.trim() !== stored.roleName ||
    draft.roleVoice.trim() !== stored.roleVoice ||
    draft.productId !== stored.productId ||
    !sameList(draft.platforms, stored.platforms) ||
    !sameFields(draft.fields, stored.fields)
  )
}

/** What is sent when the draft is saved. A role without a name is no role. */
export const settingsOfDraft = (draft: Draft) => ({
  kind: draft.kind,
  profile: draft.fields,
  label: draft.label.trim(),
  purpose: draft.purpose.trim(),
  role: draft.roleName.trim() ? { name: draft.roleName.trim(), voice: draft.roleVoice.trim() } : null,
  platforms: draft.platforms,
  productId: draft.productId || null
})

export const hasPerson = (profile: Profile): boolean => profile.displayName !== '' || profile.strategy !== ''

export interface ProfileStage {
  /** The AI proposed a person (or a brand identity), or the owner wrote one. */
  hasPerson: boolean
  approved: boolean
  /** The form is drawn: until the person is approved, and then while the owner changes it. */
  open: boolean
  showApprove: boolean
  /** The form has the screen's one filled button. */
  formFilled: boolean
}

/**
 * The one filled button, by stage: "Propose a profile" for a profile with no person, "Approve" for a proposal (or a change) waiting for the
 * owner, and, once the person is approved, "Make an account" in the accounts below. The form's buttons are only drawn while it is open.
 */
export function profileStage(profile: Profile, editing: boolean, dirty: boolean): ProfileStage {
  const person = hasPerson(profile)
  const approved = profile.status === 'approved'
  const open = !person || !approved || editing
  const showApprove = open && person && (!approved || dirty)
  return { hasPerson: person, approved, open, showApprove, formFilled: (open && !person) || showApprove }
}
