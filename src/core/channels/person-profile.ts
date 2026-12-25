// Profiles (DEC-019): a person the owner makes up once, for a purpose. The AI proposes the whole person as a strategy; the owner edits and
// approves it once; every mission after that takes the personal values from here and invents nothing. A profile has many accounts (its
// logins on platforms, at most one per platform); a platform can have many profiles. The picture is made by an engine's image tool or
// chosen by the owner, and lives in the data folder.

import { ApiError } from '../../shared/api'
import { withDefaultPersonalMix } from '../../shared/personal-account'
import type { Account, AccountRole, Profile, ProfileFields, ProfileKind } from '../../shared/types'
import { sameFields } from '../../shared/profile'
import type { Core } from '../core'
import { AiError, type AiEngine } from '../ports'
import type { ProfileProposeInput, proposeProfile } from './ai-help'
import { found, requireText } from './errors'
import { missingIdentity, readProfileFields } from './profile-fields'
import { listPlatforms } from './platforms'
import { presetFor } from './presets'
import { ProfilePictures } from './profile-pictures'
import { carriedParts, existingProfile } from './profile-record'
import { parseRole } from './roles'
import type { ChannelsStore } from './store'

export { coverPrompt, picturePrompt } from './profile-picture-prompts'

const MAX_LABEL = 80
const MAX_PURPOSE = 400

export interface ProfileHelp {
  proposeProfile: typeof proposeProfile
}

export class PersonProfileService {
  private readonly pictures: ProfilePictures

  constructor(
    private readonly core: Core,
    private readonly store: ChannelsStore,
    private readonly ai: ProfileHelp
  ) {
    this.pictures = new ProfilePictures(core, store)
  }

  list(): Profile[] {
    return this.store.listProfiles()
  }

  get(id: unknown): Profile {
    return existingProfile(this.store, id).profile
  }

  /** The approved profile a mission works from; the reason in words when the account has none. */
  approved(account: Account): Profile {
    if (!account.profileId) throw new ApiError('no_profile', `${account.label} does not belong to a profile yet. Choose or make the profile of this account first.`)
    const profile = this.store.profile(account.profileId)?.profile
    if (!profile) throw new ApiError('no_profile', `The profile of ${account.label} was not found.`)
    if (profile.status !== 'approved') throw new ApiError('profile_not_approved', `The profile "${profile.label}" is not approved yet. Read it, change what you want and approve it.`)
    return profile
  }

  /** A new, empty profile. The AI proposes the person or brand identity afterwards, from the purpose. */
  create(args: { label: string; kind?: ProfileKind; productId?: string | null; platforms?: string[]; purpose?: string; accountIds?: string[] }): Profile {
    const label = requireText(args.label, 'The profile name').replace(/\s+/g, ' ')
    if (label.length > MAX_LABEL) throw new ApiError('invalid_input', `The profile name is too long (limit ${MAX_LABEL} characters).`)
    const kind = parseProfileKind(args.kind, 'personal')
    const productId = this.knownProduct(args.productId)
    // Accounts the profile already has become its accounts: they are checked first, so a refusal leaves nothing half made.
    const existing = this.freeAccounts(args.accountIds)
    const platforms = [...new Set([...this.knownPlatforms(args.platforms), ...existing.map((a) => a.platform)])]
    const created = this.store.insertProfile({ kind, label, productId, platforms, purpose: cleanPurpose(args.purpose) })
    let mixAdded = false
    for (const account of existing) {
      const updated = this.store.setAccountProfile(account.id, created.id)
      if (this.addPersonalMix(updated, created.kind)) mixAdded = true
    }
    this.core.log.info('accounts', `${kind === 'business' ? 'Business profile' : 'Profile'} created: ${label}${existing.length > 0 ? `, with ${existing.length} account${existing.length === 1 ? '' : 's'} it already had` : ''}.`)
    this.announce(mixAdded)
    return created
  }

  /** Gives the account's channels the default content mix of a personal profile where they lack it; true when a channel changed. */
  private addPersonalMix(account: Account, kind: ProfileKind): boolean {
    let added = false
    for (const channel of this.store.channelsOfAccount(account.id)) {
      const mix = withDefaultPersonalMix(channel.settings.mix, account, kind)
      if (mix.length === channel.settings.mix.length) continue
      this.store.updateChannel(channel.id, { settings: { ...channel.settings, mix } })
      added = true
    }
    return added
  }

  private announce(channelsChanged: boolean): void {
    this.core.events.changed(...(channelsChanged ? (['accounts', 'channels'] as const) : (['accounts'] as const)))
  }

  /** The accounts named for a new profile: each exists, belongs to no profile yet, and no two are on the same platform. */
  private freeAccounts(ids: unknown): Account[] {
    if (ids === undefined || ids === null) return []
    if (!Array.isArray(ids)) throw new ApiError('invalid_input', 'The accounts must be a list.')
    const accounts: Account[] = []
    for (const id of new Set(ids.map((item) => String(item)))) {
      const account = found(() => this.core.repos.account(requireText(id, 'The account')), 'The account')
      if (account.profileId) throw new ApiError('in_use', `${account.label} already belongs to a profile. Take it out of that profile first.`)
      const same = accounts.find((a) => a.platform === account.platform)
      if (same) throw new ApiError('profile_has_account', `${same.label} and ${account.label} are both on ${account.platform}: a profile has one account per platform. Choose one of them.`)
      accounts.push(account)
    }
    return accounts
  }

  private knownProduct(id: unknown): string | null {
    if (id === undefined || id === null || id === '') return null
    return found(() => this.core.repos.product(requireText(id, 'The product')), 'The product').id
  }

  private knownPlatforms(platforms: unknown): string[] {
    if (platforms === undefined || platforms === null) return []
    if (!Array.isArray(platforms)) throw new ApiError('invalid_input', 'The platforms must be a list.')
    const known = listPlatforms(this.core.connectors).map((p) => p.platform)
    const result: string[] = []
    for (const item of platforms) {
      const key = String(item).trim().toLowerCase()
      if (!known.includes(key)) throw new ApiError('invalid_input', `Unknown platform "${key}". Available: ${known.join(', ') || 'none'}.`)
      if (!result.includes(key)) result.push(key)
    }
    return result
  }

  /** The whole person as the AI's strategy for a purpose. A proposal only: it replaces an earlier one, and the owner has to approve it again. */
  async propose(args: { id: string; purpose?: string }): Promise<Profile> {
    const { profile: current, pictureFile, coverFile } = existingProfile(this.store, args.id)
    const engine = await this.readyEngine()
    const purpose = typeof args.purpose === 'string' && args.purpose.trim() ? cleanPurpose(args.purpose) : current.purpose
    try {
      const proposal = await this.ai.proposeProfile(engine, this.proposalInput(current, purpose))
      const saved = this.store.saveProfile(current.id, {
        ...carriedParts(current),
        purpose: proposal.purpose,
        strategy: proposal.strategy,
        fields: proposal.fields,
        reasons: proposal.reasons,
        status: 'proposed',
        pictureFile,
        coverFile
      })
      this.core.log.info('accounts', `The AI proposed the profile "${saved.label}": ${saved.displayName}. It waits for your approval.`)
      this.core.events.changed('accounts')
      return saved
    } catch (error) {
      if (error instanceof AiError) throw new ApiError('profile_failed', error.message)
      throw error
    }
  }

  private async readyEngine(): Promise<AiEngine> {
    const engine = this.core.engines.selected()
    if (!engine) throw new ApiError('no_engine', 'No AI engine is selected. Choose Claude Code or Codex in Settings.')
    const status = await engine.check()
    if (!status.installed || !status.ready) throw new ApiError('engine_unavailable', status.detail || `${engine.label} is not available.`)
    return engine
  }

  /** What the AI is told about the profile: its purpose, product, platforms and logins, and the persons it must not repeat. */
  private proposalInput(current: Profile, purpose: string): ProfileProposeInput {
    const product = current.productId ? this.productContext(current.productId) : null
    return {
      kind: current.kind,
      label: current.label,
      existingName: current.displayName || `${current.firstName} ${current.lastName}`.trim() || undefined,
      purpose,
      product: product?.product ?? null,
      claims: product?.claims ?? [],
      platforms: current.platforms.map((platform) => ({ platform, label: platformLabel(platform) })),
      role: current.role,
      others: this.otherPersons(current.id),
      accounts: this.store.accountsOfProfile(current.id).map((a) => ({
        platform: platformLabel(a.platform),
        label: a.label,
        identity: a.identity ?? a.loginName,
        email: a.email
      })),
      today: this.core.clock.now().toISOString().slice(0, 10),
      subject: current.id
    }
  }

  private otherPersons(profileId: string): ProfileProposeInput['others'] {
    return this.store
      .listProfiles()
      .filter((p) => p.id !== profileId && p.displayName !== '')
      .map((p) => ({ displayName: p.displayName, gender: p.gender, birthYear: p.birthDate.slice(0, 4), place: p.place, about: p.about }))
  }

  /** The approved statements of the product the profile speaks for, when it has a product with an approved passport; the profile is proposed without them otherwise. */
  private productContext(productId: string): { product: { name: string; websiteUrl: string | null; description: string | null }; claims: { section: never; text: string }[] } | null {
    try {
      const product = this.core.repos.product(productId)
      const knowledge = this.core.services.knowledge
      const claims = knowledge && knowledge.activeVersionId(product.id) !== null ? knowledge.approvedClaims(product.id).map((c) => ({ section: c.section as never, text: c.text })) : []
      return { product: { name: product.name, websiteUrl: product.websiteUrl, description: product.description }, claims }
    } catch {
      return null
    }
  }

  /** The owner's own edits. A change to an approved profile makes it a proposal again: it is approved again on purpose. */
  save(args: { id: string; profile: unknown; kind?: ProfileKind; label?: string; purpose?: string; role?: AccountRole | null; platforms?: string[]; productId?: string | null }): Profile {
    const { profile: current, pictureFile } = existingProfile(this.store, args.id)
    const kind = givenOr(args.kind, current.kind, (raw) => parseProfileKind(raw, current.kind))
    const read = readProfileFields(args.profile, this.core.clock.now(), kind)
    if (!read.ok) throw new ApiError('invalid_profile', read.error)
    const label = givenOr(args.label, current.label, (raw) => requireText(raw, 'The profile name').replace(/\s+/g, ' ').slice(0, MAX_LABEL))
    const purpose = givenOr(args.purpose, current.purpose, cleanPurpose)
    const role = givenOr(args.role, current.role, parseRole)
    const platforms = givenOr(args.platforms, current.platforms, (raw) => this.knownPlatforms(raw))
    const productId = givenOr(args.productId, current.productId, (raw) => this.knownProduct(raw))
    const changed = isAnotherPerson(current, { kind, purpose, role, fields: read.value })
    const saved = this.store.saveProfile(current.id, {
      kind,
      label,
      productId,
      role,
      platforms,
      purpose,
      strategy: current.strategy,
      fields: read.value,
      reasons: keptReasons(current, read.value),
      status: changed ? 'proposed' : current.status,
      pictureFile
    })
    let mixAdded = false
    if (current.kind !== 'personal' && kind === 'personal') {
      for (const account of this.store.accountsOfProfile(saved.id)) {
        if (this.addPersonalMix(account, saved.kind)) mixAdded = true
      }
    }
    this.announce(mixAdded)
    return saved
  }

  approve(args: { id: string }): Profile {
    const { profile: current, pictureFile } = existingProfile(this.store, args.id)
    const missing = missingIdentity(current, current.kind)
    if (missing.length > 0) throw new ApiError('profile_incomplete', `Fill in the ${missing.join(', ')} before approving.`)
    const saved = this.store.saveProfile(current.id, { ...carriedParts(current), fields: current, status: 'approved', pictureFile })
    this.core.log.info('accounts', `The profile "${saved.label}" was approved (${saved.displayName}).`)
    this.core.events.changed('accounts')
    return saved
  }

  /** The profile is removed only when no account belongs to it; its picture goes with it. */
  async remove(args: { id: string }): Promise<void> {
    const { profile } = existingProfile(this.store, args.id)
    const accounts = this.store.accountsOfProfile(profile.id)
    if (accounts.length > 0) {
      throw new ApiError('in_use', `"${profile.label}" has ${accounts.length} account${accounts.length === 1 ? '' : 's'} (${accounts.map((a) => a.label).join(', ')}). Take them out of the profile or remove them first.`)
    }
    this.store.deleteProfile(profile.id)
    await this.pictures.removeAll(profile.id)
    this.core.log.info('accounts', `Profile removed: ${profile.label}.`)
    this.core.events.changed('accounts')
  }

  // ───────────── pictures ─────────────

  setPicture(args: { id: string; path: string }): Promise<Profile> {
    return this.pictures.setPicture(args)
  }

  makePicture(args: { id: string }): Promise<Profile> {
    return this.pictures.makePicture(args)
  }

  picture(args: { id: string }): Promise<{ dataUrl: string } | null> {
    return this.pictures.picture(args)
  }

  savePicture(args: { id: string }): Promise<{ path: string } | null> {
    return this.pictures.savePicture(args)
  }

  /** Where the picture is on disk, for a mission that uploads it; null when there is none. */
  pictureFile(profileId: string): string | null {
    return this.pictures.pictureFile(profileId)
  }

  setCover(args: { id: string; path: string }): Promise<Profile> {
    return this.pictures.setCover(args)
  }

  makeCover(args: { id: string; idea?: string }): Promise<Profile> {
    return this.pictures.makeCover(args)
  }

  cover(args: { id: string }): Promise<{ dataUrl: string } | null> {
    return this.pictures.cover(args)
  }

  saveCover(args: { id: string }): Promise<{ path: string } | null> {
    return this.pictures.saveCover(args)
  }

  /** Where the cover banner is on disk, for a mission that uploads it; null when none exists. */
  coverFile(profileId: string): string | null {
    return this.pictures.coverFile(profileId)
  }
}

const cleanPurpose = (purpose: unknown): string => (typeof purpose === 'string' ? purpose.trim().slice(0, MAX_PURPOSE) : '')

const platformLabel = (platform: string): string => presetFor(platform)?.label ?? platform

/** The new value when one was given, checked by `read`; otherwise the value stays as it is. */
function givenOr<Given, Value>(given: Given | undefined, current: Value, read: (given: Given) => Value): Value {
  return given === undefined ? current : read(given)
}

/** What the person or brand is: a change here needs a new approval. A new name for the owner's own list, or the list of platforms, does not. */
function isAnotherPerson(before: Profile, after: Pick<Profile, 'kind' | 'purpose' | 'role'> & { fields: ProfileFields }): boolean {
  const sameRole = after.role?.name === before.role?.name && after.role?.voice === before.role?.voice
  return after.kind !== before.kind || after.purpose !== before.purpose || !sameFields(before, after.fields) || !sameRole
}

function parseProfileKind(raw: unknown, fallback: ProfileKind = 'personal'): ProfileKind {
  if (raw === undefined || raw === null || raw === '') return fallback
  if (raw === 'personal' || raw === 'business') return raw
  throw new ApiError('invalid_input', 'Profile kind must be "personal" or "business".')
}

/** The reasons the AI gave stay only for the values it proposed: a value the owner changed has no reason any more (it would explain the old value). */
function keptReasons(before: Profile, after: ProfileFields): Profile['reasons'] {
  const kept: Profile['reasons'] = {}
  for (const key of Object.keys(before.reasons) as (keyof ProfileFields)[]) {
    if (before[key] === after[key] && before.reasons[key]) kept[key] = before.reasons[key]
  }
  return kept
}
