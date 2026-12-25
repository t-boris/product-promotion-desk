// Persistence for profiles (DEC-019): the people and brands the accounts belong to.

import type { AccountRole, Profile, ProfileFields, ProfileGender, ProfileKind, ProfileStatus } from '../../shared/types'
import { newId, type Db } from '../db/database'
import type { Clock } from '../ports'

/** A profile and the names of its picture and cover files. */
export interface StoredProfile {
  profile: Profile
  pictureFile: string | null
  coverFile: string | null
}

export interface NewProfile {
  kind: ProfileKind
  label: string
  productId: string | null
  platforms: string[]
  purpose: string
}

export interface ProfileData extends NewProfile {
  role: AccountRole | null
  strategy: string
  fields: ProfileFields
  reasons: Profile['reasons']
  status: ProfileStatus
  pictureFile: string | null
  /** Left out: the cover stays as it is. */
  coverFile?: string | null
}

function parsed<T>(text: unknown, fallback: T): T {
  try {
    return JSON.parse(String(text || '')) as T
  } catch {
    return fallback
  }
}

function readProfile(row: Record<string, unknown>): StoredProfile {
  const pictureFile = (row.picture_file as string | null) ?? null
  const coverFile = (row.cover_file as string | null) ?? null
  return {
    pictureFile,
    coverFile,
    profile: {
      id: String(row.id),
      kind: row.kind === 'business' ? 'business' : 'personal',
      label: String(row.label),
      productId: (row.product_id as string | null) ?? null,
      role: row.role_name ? { name: String(row.role_name), voice: String(row.role_voice ?? '') } : null,
      platforms: parsed<string[]>(row.platforms_json, []),
      purpose: String(row.purpose),
      strategy: String(row.strategy),
      firstName: String(row.first_name),
      lastName: String(row.last_name),
      displayName: String(row.display_name),
      username: String(row.username),
      birthDate: String(row.birth_date),
      gender: row.gender as ProfileGender,
      place: String(row.place),
      about: String(row.about),
      website: String(row.website),
      pictureIdea: String(row.picture_idea),
      coverIdea: String(row.cover_idea ?? ''),
      reasons: parsed<Profile['reasons']>(row.reasons_json, {}),
      hasPicture: pictureFile !== null,
      hasCover: coverFile !== null,
      status: row.status as ProfileStatus,
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at)
    }
  }
}

export class ProfileStore {
  constructor(
    private readonly db: Db,
    private readonly clock: Clock
  ) {}

  /** A profile and the names of its picture and cover files, or null when there is none with this id. */
  profile(id: string): StoredProfile | null {
    const row = this.db.prepare('SELECT * FROM profiles WHERE id = ?').get(id) as Record<string, unknown> | undefined
    return row ? readProfile(row) : null
  }

  listProfiles(): Profile[] {
    return (this.db.prepare('SELECT * FROM profiles ORDER BY created_at').all() as Record<string, unknown>[]).map((row) => readProfile(row).profile)
  }

  /** A new, empty profile: the owner names it; the person or brand identity is proposed afterwards. */
  insertProfile(data: NewProfile): Profile {
    const id = newId()
    const now = this.clock.now().toISOString()
    this.db
      .prepare("INSERT INTO profiles (id, kind, label, product_id, platforms_json, purpose, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 'proposed', ?, ?)")
      .run(id, data.kind, data.label, data.productId, JSON.stringify(data.platforms), data.purpose, now, now)
    return (this.profile(id) as StoredProfile).profile
  }

  saveProfile(id: string, data: ProfileData): Profile {
    const f = data.fields
    const coverFile = data.coverFile === undefined ? (this.profile(id)?.coverFile ?? null) : data.coverFile
    this.db
      .prepare(
        `UPDATE profiles SET kind = ?, label = ?, product_id = ?, role_name = ?, role_voice = ?, platforms_json = ?, purpose = ?, strategy = ?, first_name = ?, last_name = ?, display_name = ?, username = ?,
           birth_date = ?, gender = ?, place = ?, about = ?, website = ?, picture_idea = ?, cover_idea = ?, reasons_json = ?, picture_file = ?, cover_file = ?, status = ?, updated_at = ? WHERE id = ?`
      )
      .run(
        data.kind,
        data.label,
        data.productId,
        data.role?.name ?? null,
        data.role?.voice ?? null,
        JSON.stringify(data.platforms),
        data.purpose,
        data.strategy,
        f.firstName,
        f.lastName,
        f.displayName,
        f.username,
        f.birthDate,
        f.gender,
        f.place,
        f.about,
        f.website,
        f.pictureIdea,
        f.coverIdea ?? '',
        JSON.stringify(data.reasons),
        data.pictureFile,
        coverFile,
        data.status,
        this.clock.now().toISOString(),
        id
      )
    return (this.profile(id) as StoredProfile).profile
  }

  deleteProfile(id: string): void {
    this.db.prepare('DELETE FROM profiles WHERE id = ?').run(id)
  }
}
