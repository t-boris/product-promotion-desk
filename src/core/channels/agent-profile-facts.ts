// The profile the owner approved, as a mission is given it: the facts the AI types, and the pictures it uploads by name.

import { statSync } from 'node:fs'
import type { Profile } from '../../shared/types'
import type { Mission } from '../browser-agent/mission'
import type { PersonProfileService } from './person-profile'

/** How much of a longer text (the product's description, an about-text) a fact of the brief holds. */
export const MAX_FACT = 400

/** The approved profile as facts for the AI: exactly what it types, and why the profile is what it is. */
export function profileFacts(profile: Profile): string[] {
  const facts = ['THE PROFILE (the owner approved it; type exactly these values and never invent another detail):']
  if (profile.purpose) facts.push(`What the profile is for: ${profile.purpose}`)
  if (profile.kind === 'business') {
    facts.push('Profile type: Business / brand profile.')
    facts.push(`Brand / display name: ${profile.displayName}. Handle / user name: ${profile.username}.`)
  } else {
    facts.push(`First name: ${profile.firstName}. Last name: ${profile.lastName}. Display name: ${profile.displayName}. User name: ${profile.username}.`)
    facts.push(`Birth date: ${profile.birthDate} (day, month and year as the form asks). Gender: ${profile.gender}.`)
  }
  if (profile.place) facts.push(`Place: ${profile.place}.`)
  if (profile.about) facts.push(`About-text: ${profile.about}`)
  if (profile.website) facts.push(`Website: ${profile.website}`)
  return facts
}

/** The picture (and optional wide cover banner) of the profile: the AI uploads by logical key and never sees disk paths. */
export function pageMediaFiles(profiles: PersonProfileService, profile: Profile): Mission['files'] {
  const files: NonNullable<Mission['files']> = {}
  const picturePath = profile.hasPicture ? profiles.pictureFile(profile.id) : null
  if (picturePath) {
    const kb = sizeInKb(picturePath)
    files.PICTURE = {
      path: picturePath,
      describe: `the profile avatar/picture the owner approved${kb ? ` (${kb} KB)` : ''} (upload it where the site asks for a profile photo or avatar; when the site limits the size, upload it with shrink_to_kb)`
    }
  }
  const coverPath = profile.hasCover ? profiles.coverFile(profile.id) : null
  if (coverPath) {
    const kb = sizeInKb(coverPath)
    files.COVER = {
      path: coverPath,
      describe: `the wide Page cover banner the owner approved${kb ? ` (${kb} KB)` : ''} (upload it where the site asks for a cover photo or header banner; when the site limits the size, upload it with shrink_to_kb)`
    }
  }
  return Object.keys(files).length > 0 ? files : undefined
}

/** The size of a file in kilobytes, or 0 when it cannot be read. */
function sizeInKb(path: string): number {
  try {
    return Math.max(1, Math.round(statSync(path).size / 1024))
  } catch {
    return 0
  }
}
