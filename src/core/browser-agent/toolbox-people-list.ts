// What a reading of people has seen of its list: who was listed, whether a screen of new people was scrolled away unrecorded, and whether the end was seen.
// Every other mission keeps nothing here.

import { handleKey } from '../../shared/people'
import { PROFILES_SHOWN_MAX, profilesOn, type PeopleSetup, type ShownProfile } from './audience'
import type { PageSnapshot } from './snapshot'
import type { ToolboxDeps } from './toolbox-types'

/** Where the list was scrolled to at a look. */
interface ListLook {
  url: string
  atEnd: boolean
  max: number
}

export class PeopleList {
  /** The profile links the snapshots listed, by who each stands for. Nobody else can be recorded. */
  readonly profilesShown = new Map<string, ShownProfile>()
  /** What the last look saw of the list, whether a scroll down came after it, and whether the end was seen. */
  private look: ListLook | null = null
  private scrolledDown = false
  endSeen = false
  /** The last look listed people nobody recorded yet; and a screen like that was scrolled away (the record is then never the whole list). */
  private screenUnrecorded = false
  screenSkipped = false

  constructor(private readonly deps: ToolboxDeps) {}

  /**
   * Keeps the profile links this look listed (the only people `people_record` accepts), and sees for itself whether the list is at
   * its end. The end is seen when a look follows a scroll down, both this look and the one before it found the list at its bottom (the box of the open
   * dialog, or the page when there is none) with nothing more loaded between them, and this look listed no profile that was not listed before.
   */
  keep(snapshot: PageSnapshot): void {
    const people = this.deps.watch?.people
    if (!people) return
    const fresh = this.keepProfiles(people, snapshot)
    const place = snapshot.box ?? snapshot.scroll
    const look = place ? { url: snapshot.url, atEnd: place.max - place.top <= 4, max: place.max } : null
    this.endSeen = this.scrolledDown && !this.screenSkipped && fresh === 0 && stoodAtTheEnd(this.look, look)
    this.look = look
    this.scrolledDown = false
    if (fresh > 0) this.screenUnrecorded = true
  }

  /** Keeps the profiles of the look and answers how many were not listed before. */
  private keepProfiles(people: PeopleSetup, snapshot: PageSnapshot): number {
    let fresh = 0
    for (const profile of profilesOn(people.platform, this.deps.hosts, snapshot.elements)) {
      const key = handleKey(profile.handle)
      const known = this.profilesShown.get(key)
      if (known) {
        if (known.name === '' && profile.name !== '') known.name = profile.name
      } else if (this.profilesShown.size < PROFILES_SHOWN_MAX) {
        this.profilesShown.set(key, profile)
        fresh += 1
      }
    }
    return fresh
  }

  /** The wheel was turned; `down`: it was a scroll down that was done. */
  scrolled(down: boolean): void {
    // Only a look that follows a scroll down can see the end of a list; any scroll makes the end seen before it stale.
    this.scrolledDown = down
    this.endSeen = false
    // A screen that listed new people and was scrolled away with nothing recorded: the list is not whole in what was recorded, whatever its end.
    if (this.screenUnrecorded) this.screenSkipped = true
  }

  /** People were recorded: the screen they were on is not lost. */
  recorded(): void {
    this.screenUnrecorded = false
  }

  /** A page was opened: what was seen of a list before belongs to another page. */
  left(): void {
    this.look = null
    this.endSeen = false
    this.scrolledDown = false
    this.screenUnrecorded = false
    this.screenSkipped = false
  }
}

/** Whether two looks in a row found the same list at its bottom, with nothing more loaded between them. */
const stoodAtTheEnd = (before: ListLook | null, now: ListLook | null): boolean =>
  before !== null && now !== null && before.url === now.url && before.atEnd && now.atEnd && before.max === now.max
