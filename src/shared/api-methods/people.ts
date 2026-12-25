import type { AudienceChannelState, AudienceReadStarted, PeoplePage, PeoplePageQuery, Person, PersonDetail, PersonFields, PersonInteraction } from '../people'
import type { Id } from '../types'

/** The people a product met. */
export interface PeopleMethods {
  /** The first 500 of the product's people, the latest met first. Kept for the screen that still lists them whole; `people.page` is the list. */
  'people.list': [{ productId: Id }, Person[]]
  'people.page': [PeoplePageQuery, PeoplePage]
  'people.get': [{ id: Id }, PersonDetail]
  'people.interactions': [{ id: Id; offset?: number; limit?: number }, { total: number; interactions: PersonInteraction[] }]
  'people.save': [{ productId: Id; id?: Id | null } & Partial<PersonFields>, Person]
  'people.remove': [{ id: Id }, { removed: true }]
  /** Joins the entry `id` to `intoId`: one human on two platforms. `id` stays as another name of the kept person, whose detail is returned. */
  'people.join': [{ id: Id; intoId: Id }, PersonDetail]
  /** Makes a joined name an entry of its own again, with the meetings met under that name. */
  'people.separate': [{ id: Id }, Person]
  /** The people `id` could be joined with, for the picker: matching the query on a handle, or the latest met. At most 20. */
  'people.joinCandidates': [{ id: Id; query?: string; limit?: number }, Person[]]
  /** Followers and likes: where each channel's come from and how the last reading went; and the owner's press to read them now. */
  'people.audienceState': [{ productId: Id }, AudienceChannelState[]]
  'people.readAudience': [{ productId: Id }, AudienceReadStarted]
}
