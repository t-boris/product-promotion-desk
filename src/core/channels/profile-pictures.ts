// The picture and the cover banner of a profile (DEC-019): made by an engine's image tool or chosen by the owner, kept in the data folder,
// one of each per profile.

import { cp, mkdir, readdir, readFile, rm, stat } from 'node:fs/promises'
import { extname, join } from 'node:path'
import { ApiError } from '../../shared/api'
import type { Profile, ProfileFields } from '../../shared/types'
import type { Core } from '../core'
import { withMadeImage } from '../media/make'
import { pictureSaverOf } from '../media/save-picture'
import { validateAttachments } from '../pipeline/attachments'
import { requireText } from './errors'
import { coverPrompt, defaultCoverIdea, picturePrompt } from './profile-picture-prompts'
import { carriedParts, existingProfile } from './profile-record'
import type { ChannelsStore } from './store'

const SHOWN_TYPES: Record<string, string> = { '.png': 'image/png', '.webp': 'image/webp' }
const SAVED_TYPES: Record<string, string> = { ...SHOWN_TYPES, '.gif': 'image/gif' }

const savedType = (file: string): string => SAVED_TYPES[extname(file).toLowerCase()] ?? 'image/jpeg'

/** An image file for the screen; null when there is none or it cannot be read. */
async function asDataUrl(file: string | null): Promise<{ dataUrl: string } | null> {
  if (!file) return null
  try {
    const bytes = await readFile(file)
    const type = SHOWN_TYPES[extname(file).toLowerCase()] ?? 'image/jpeg'
    return { dataUrl: `data:${type};base64,${bytes.toString('base64')}` }
  } catch {
    return null
  }
}

export class ProfilePictures {
  constructor(
    private readonly core: Core,
    private readonly store: ChannelsStore
  ) {}

  private folder(profileId: string): string {
    return join(this.core.dataDir, 'profiles', profileId)
  }

  /** Everything kept for a profile goes with it. */
  async removeAll(profileId: string): Promise<void> {
    await rm(this.folder(profileId), { recursive: true, force: true })
  }

  /** The owner's own picture replaces the one that was made. */
  async setPicture(args: { id: string; path: string }): Promise<Profile> {
    const { profile } = existingProfile(this.store, args.id)
    const [image] = await this.checkedImage(args.path)
    const file = await this.keepFile(profile.id, image.path, 'picture')
    return this.afterPicture(profile, file, 'You chose a picture')
  }

  /** The AI makes the picture from the description in the profile, with its image tool; the owner sees it and keeps it or asks again. */
  async makePicture(args: { id: string }): Promise<Profile> {
    const { profile } = existingProfile(this.store, args.id)
    if (!profile.pictureIdea) throw new ApiError('no_picture_idea', 'Describe the picture first: what it shows and how it looks.')
    return withMadeImage(this.core, { label: 'accounts.picture', subject: profile.id, prompt: picturePrompt(profile, profile.kind), folder: this.folder(profile.id) }, async (made, engineLabel) => {
      const [image] = await this.checkedImage(made)
      const file = await this.keepFile(profile.id, image.path, 'picture')
      return this.afterPicture(profile, file, `${engineLabel} made a picture`)
    })
  }

  /** The picture for the screen, as a data address, or null when there is none. */
  async picture(args: { id: string }): Promise<{ dataUrl: string } | null> {
    return asDataUrl(this.pictureFile(requireText(args.id, 'The profile')))
  }

  /** Saves the profile's picture where the owner chooses (the Save dialog), as "<name>.<ext>"; null when the dialog was closed. */
  async savePicture(args: { id: string }): Promise<{ path: string } | null> {
    const stored = this.store.profile(requireText(args.id, 'The profile'))
    const file = this.pictureFile(requireText(args.id, 'The profile'))
    if (!stored || !file) throw new ApiError('not_found', 'This profile has no picture to save yet.')
    return pictureSaverOf(this.core).saveFile(file, `${stored.profile.displayName || stored.profile.firstName || 'profile'} picture`, savedType(file), 'profile picture')
  }

  /** Where the picture is on disk, for a mission that uploads it; null when there is none. */
  pictureFile(profileId: string): string | null {
    const name = this.store.profile(profileId)?.pictureFile
    return name ? join(this.folder(profileId), name) : null
  }

  /** The owner's own cover banner replaces any previous cover image. */
  async setCover(args: { id: string; path: string }): Promise<Profile> {
    const { profile, pictureFile } = existingProfile(this.store, args.id)
    const [image] = await this.checkedImage(args.path)
    const file = await this.keepFile(profile.id, image.path, 'cover')
    return this.afterCover(profile, pictureFile, file, 'You chose a cover banner')
  }

  /** Generates a wide cover banner image (for Facebook/LinkedIn Pages) using the AI image tool. */
  async makeCover(args: { id: string; idea?: string }): Promise<Profile> {
    const { profile, pictureFile } = existingProfile(this.store, args.id)
    const idea = typeof args.idea === 'string' && args.idea.trim() ? args.idea.trim().slice(0, 300) : (profile.coverIdea ?? '').trim()
    const effectiveIdea = idea || defaultCoverIdea(profile)
    if (!effectiveIdea) {
      throw new ApiError('no_cover_idea', 'Describe the cover banner (or fill in the profile name and about text) first.')
    }
    const nextFields: ProfileFields = { ...profile, coverIdea: effectiveIdea }
    return withMadeImage(this.core, { label: 'accounts.cover', subject: profile.id, prompt: coverPrompt(nextFields, profile.kind), folder: this.folder(profile.id) }, async (made, engineLabel) => {
      const [image] = await this.checkedImage(made)
      const file = await this.keepFile(profile.id, image.path, 'cover')
      return this.afterCover({ ...profile, coverIdea: effectiveIdea }, pictureFile, file, `${engineLabel} made a cover banner`)
    })
  }

  /** The cover banner for the screen, as a data URL, or null when none exists. */
  async cover(args: { id: string }): Promise<{ dataUrl: string } | null> {
    return asDataUrl(this.coverFile(requireText(args.id, 'The profile')))
  }

  /** Saves the profile's cover banner through the system's Save dialog; null when closed. */
  async saveCover(args: { id: string }): Promise<{ path: string } | null> {
    const stored = this.store.profile(requireText(args.id, 'The profile'))
    const file = this.coverFile(requireText(args.id, 'The profile'))
    if (!stored || !file) throw new ApiError('not_found', 'This profile has no cover banner to save yet.')
    return pictureSaverOf(this.core).saveFile(file, `${stored.profile.displayName || stored.profile.firstName || 'page'} cover`, savedType(file), 'page cover')
  }

  /** Where the cover banner is on disk, for a mission that uploads it; null when none exists. */
  coverFile(profileId: string): string | null {
    const name = this.store.profile(profileId)?.coverFile
    return name ? join(this.folder(profileId), name) : null
  }

  // ───────────── helpers ─────────────

  private async checkedImage(path: string) {
    try {
      return await validateAttachments([{ name: 'picture', path, mime: '', sha256: '' }])
    } catch (error) {
      if (error instanceof ApiError) throw new ApiError('invalid_picture', error.message.replace(/^Attachment "picture": /, 'The picture: '))
      throw error
    }
  }

  /** Copies the image into the profile's folder as its one picture or its one cover. */
  private async keepFile(profileId: string, source: string, stem: 'picture' | 'cover'): Promise<string> {
    const folder = this.folder(profileId)
    await mkdir(folder, { recursive: true })
    const name = `${stem}${extname(source).toLowerCase() === '.jpeg' ? '.jpg' : extname(source).toLowerCase()}`
    for (const old of await readdir(folder)) if (old.startsWith(`${stem}.`)) await rm(join(folder, old), { force: true })
    await cp(source, join(folder, name))
    await stat(join(folder, name))
    return name
  }

  private afterPicture(profile: Profile, file: string, what: string): Profile {
    const saved = this.store.saveProfile(profile.id, { ...carriedParts(profile), fields: profile, status: profile.status, pictureFile: file })
    this.core.log.info('accounts', `${what} for the profile "${profile.label}".`)
    this.core.events.changed('accounts')
    return saved
  }

  private afterCover(profile: Profile, pictureFile: string | null, coverFile: string, what: string): Profile {
    const saved = this.store.saveProfile(profile.id, { ...carriedParts(profile), fields: profile, status: profile.status, pictureFile, coverFile })
    this.core.log.info('accounts', `${what} for the profile "${profile.label}".`)
    this.core.events.changed('accounts')
    return saved
  }
}
