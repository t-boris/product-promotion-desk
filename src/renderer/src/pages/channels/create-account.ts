// The "Add an account" form without its screen: what the owner has filled in, what follows from it, what still blocks it and what is sent.

import type { ApiArgs } from '../../../../shared/api'
import { defaultProfileAccountOptions } from '../../../../shared/personal-account'
import type { Account, AccountAccess, AccountRole, Mailbox, PlatformInfo, Profile } from '../../../../shared/types'
import { chosenVia, eligibleVia, viaBlocker } from './account-link'

/** What the owner has filled in. */
export interface AccountDraft {
  /** Empty until one is chosen: a silent default (the first in the list) made a "Facebook" account on Reddit. */
  platform: string
  profileId: string
  label: string
  roleName: string
  roleVoice: string
  email: string
  mailboxId: string
  /** The mailbox the address was proposed from; null for an address the owner typed. */
  fromMailbox: string | null
  viaId: string
  access: AccountAccess
  kind: string
}

export function startDraft(role: AccountRole | null, startPlatform: string | null, platforms: PlatformInfo[]): AccountDraft {
  return {
    platform: startPlatform !== null && platforms.some((p) => p.platform === startPlatform) ? startPlatform : '',
    profileId: '',
    label: role ? `${role.name} account` : '',
    roleName: role?.name ?? '',
    roleVoice: role?.voice ?? '',
    email: '',
    mailboxId: '',
    fromMailbox: null,
    viaId: '',
    access: 'browser',
    kind: ''
  }
}

/** What the form chooses from. */
export interface AccountLibrary {
  platforms: PlatformInfo[]
  mailboxes: Mailbox[]
  profiles: Profile[]
  accounts: Account[]
}

/** The account of another platform a login signs in through. */
export interface SignInThrough {
  /** The other platform, by its name. */
  platformLabel: string
  candidates: Account[]
  /** The id of the account it signs in through, or empty. */
  chosen: string
  problem: string | null
}

/** What follows from the draft: which fields the form has and what they offer. */
export interface AccountForm {
  info: PlatformInfo | undefined
  /** The platform's own API when the account works through it (a Telegram bot, DEC-055): such an account has a key, no e-mail, password or browser. */
  api: NonNullable<PlatformInfo['api']> | null
  /** The kinds of account the platform has (DEC-074): asked for each account, because one product may have a business account and personal ones. */
  kinds: NonNullable<PlatformInfo['kinds']>
  /**
   * A platform that signs in with another (Threads with Instagram, DEC-027) has no e-mail or password of its own: it is made with an account
   * of that platform to sign in through, which has to exist first. Null for a platform that signs in by itself.
   */
  through: SignInThrough | null
  /** A profile that already has a login on this platform cannot take another. */
  freeProfiles: Profile[]
  /** The chosen profile; its login speaks with the profile's role. */
  profile: Profile | undefined
  roleIncomplete: boolean
  mailboxId: string
}

function signInThrough(info: PlatformInfo, signsInWith: string, { platforms, accounts }: AccountLibrary, profileId: string | null, viaId: string): SignInThrough {
  const platformLabel = platforms.find((p) => p.platform === signsInWith)?.label ?? signsInWith
  const candidates = eligibleVia(accounts, signsInWith, profileId)
  const chosen = chosenVia(candidates, viaId)
  return { platformLabel, candidates, chosen, problem: viaBlocker(info.label, platformLabel, candidates, chosen) }
}

/** How the platform is worked with: through its API, or in a browser, where it may have kinds of account and may sign in through another platform. */
function wayIn(draft: AccountDraft, library: AccountLibrary, profileId: string | null): Pick<AccountForm, 'info' | 'api' | 'kinds' | 'through'> {
  const info = library.platforms.find((p) => p.platform === draft.platform)
  if (!info) return { info, api: null, kinds: [], through: null }
  if (info.api && draft.access === 'api') return { info, api: info.api, kinds: [], through: null }
  return { info, api: null, kinds: info.kinds ?? [], through: info.signsInWith ? signInThrough(info, info.signsInWith, library, profileId, draft.viaId) : null }
}

export function accountForm(draft: AccountDraft, library: AccountLibrary): AccountForm {
  const freeProfiles = library.profiles.filter((p) => !library.accounts.some((a) => a.profileId === p.id && a.platform === draft.platform))
  const profile = freeProfiles.find((p) => p.id === draft.profileId)
  return {
    ...wayIn(draft, library, profile?.id ?? null),
    freeProfiles,
    profile,
    roleIncomplete: !profile && draft.roleName.trim() === '' && draft.roleVoice.trim() !== '',
    mailboxId: library.mailboxes.some((m) => m.id === draft.mailboxId) ? draft.mailboxId : (library.mailboxes[0]?.id ?? '')
  }
}

/** Why "Add account" cannot be pressed yet, beside the button (the field that is missing first), or null. */
export function createBlocker(draft: AccountDraft, form: AccountForm): string | null {
  if (!draft.platform) return 'Choose a platform.'
  if (form.through?.problem) return form.through.problem
  if (!draft.label.trim()) return 'Name the account.'
  return form.roleIncomplete ? 'Give the role a name, or clear the voice.' : null
}

/** What choosing a profile changes: the account also starts the way that fits a business or a person on this platform. */
export function profileChange(profileId: string, form: AccountForm): Partial<AccountDraft> {
  const picked = form.freeProfiles.find((p) => p.id === profileId)
  if (!picked || !form.info) return { profileId }
  const defaults = defaultProfileAccountOptions(picked.kind, form.info)
  return { profileId, access: defaults.access, kind: defaults.kind ?? '' }
}

type CreateArgs = ApiArgs<'accounts.create'>

/** Who the account speaks as: its profile, or a role of its own. */
function voiceArgs(draft: AccountDraft, profile: Profile | undefined): Pick<CreateArgs, 'role' | 'profileId'> {
  if (profile) return { profileId: profile.id }
  return draft.roleName.trim() ? { role: { name: draft.roleName.trim(), voice: draft.roleVoice.trim() } } : {}
}

/** What the account signs in with: an account of another platform, or an e-mail address (with the mailbox it was proposed from). */
function signInArgs(draft: AccountDraft, through: SignInThrough | null): Pick<CreateArgs, 'signsInVia' | 'email' | 'mailboxId'> {
  if (through) return { signsInVia: through.chosen }
  if (!draft.email.trim()) return {}
  return { email: draft.email.trim(), ...(draft.fromMailbox ? { mailboxId: draft.fromMailbox } : {}) }
}

export function createArgs(draft: AccountDraft, form: AccountForm, productId: string | null): CreateArgs {
  return {
    ...(productId ? { productId } : {}),
    platform: draft.platform,
    label: draft.label.trim(),
    ...voiceArgs(draft, form.profile),
    ...(form.api ? { access: 'api' as const } : {}),
    ...(form.kinds.length > 0 && draft.kind ? { kind: draft.kind } : {}),
    ...signInArgs(draft, form.through)
  }
}
