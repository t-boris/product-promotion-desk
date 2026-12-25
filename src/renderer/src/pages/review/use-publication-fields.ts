import { useRef, useState, type Dispatch, type RefObject, type SetStateAction } from 'react'
import { postTypeOfPlatform, type PostType } from '../../../../shared/quick-post'
import type { PostOrigin } from '../../../../shared/studio'
import type { Attachment, GroupChannelOption, Id, IsoTime } from '../../../../shared/types'
import { emptyForm, type DraftForm } from './DraftEditor'
import type { KeptPost } from './kept-post'
import { toggled } from './post-group'
import { chosenPlatforms } from './quick/kinds'
import { chooseVideo, emptyQuickForm, type QuickForm } from './quick/quick-form'
import { NOTHING_GIVEN, afterTicks, kindAfter, type FormPair } from './quick/switch-kind'

/** What the screen opens the form of a new post with. */
export interface PublicationStart {
  productId: Id
  /** The channel the screen is on. */
  channelId: Id
  platform: string
  plannedAt: IsoTime | null
  origin: PostOrigin | null
  kept: KeptPost | null
  video: Attachment | null
}

/** Everything the owner types and ticks in the form of a new post, and the kind of post the ticks make. */
export interface PublicationFields {
  form: DraftForm
  setForm: Dispatch<SetStateAction<DraftForm>>
  quick: QuickForm
  setQuick: Dispatch<SetStateAction<QuickForm>>
  /** What the owner ticked, null until they tick anything; `chosen` is what is ticked now. */
  picked: Id[] | null
  chosen: Id[]
  toggle: (id: Id) => void
  /** The platform of every channel, from the last answer of the core. */
  known: GroupChannelOption[] | undefined
  setKnown: (known: GroupChannelOption[]) => void
  /** The channel the screen is on. */
  own: { channelId: Id; platform: string }
  platforms: string[]
  kind: PostType
  lastKind: PostType
  given: FormPair['given']
  /** A writer from the Studio starts by itself as soon as it can. */
  auto: boolean
  setAuto: (auto: boolean) => void
  /** That writer is writing right now. */
  flying: RefObject<boolean>
  /** Empties the form after its post was saved. */
  clear: () => void
}

function firstForm(kept: KeptPost | null, video: Attachment | null): DraftForm {
  const start = kept?.form ?? emptyForm(true)
  // A channel of articles shows the video among the files of the post.
  return video && !kept ? { ...start, attachments: [video] } : start
}

function firstQuick(kept: KeptPost | null, video: Attachment | null): QuickForm {
  const start = kept?.quick ?? emptyQuickForm()
  return video ? chooseVideo(start, video) : start
}

export function usePublicationFields({ channelId, platform, origin, kept, video }: PublicationStart): PublicationFields {
  // One form for each kind of post; the channels ticked decide which one is shown.
  const [form, setForm] = useState<DraftForm>(() => firstForm(kept, video))
  // A picture post is saved with the link the owner wrote (none): the core gives each version its own channel's site address with that channel's tags
  // (DEC-044), and the preview shows each platform's own, with its own account's name, from the core's answer about the channels (`previewVoices`).
  const [quick, setQuick] = useState<QuickForm>(() => firstQuick(kept, video))
  // The channel the screen is on is ticked until the owner ticks anything; nothing else is ticked for them.
  const [picked, setPicked] = useState<Id[] | null>(kept?.picked ?? null)
  const chosen = picked ?? [channelId]
  // The platform of every channel, from the last answer of the core: the kind is known before the next answer comes (the question depends on the kind).
  const [known, setKnown] = useState<GroupChannelOption[] | undefined>(undefined)
  const own = { channelId, platform }
  const platforms = chosenPlatforms(known, chosen, own)
  // With nothing ticked the form stays the kind it was: unticking the last channel must not swap the fields for the other kind's empty ones.
  const [lastKind, setLastKind] = useState<PostType>(() => kept?.lastKind ?? postTypeOfPlatform(platform))
  const kind = kindAfter(platforms, lastKind)
  // What each kind's fields were last given from the other's, so that words changed there are never written over (`carried`).
  const [given, setGiven] = useState(kept?.given ?? NOTHING_GIVEN)
  // A post from the Studio is being written by itself right now. When the ticks swap the fields for the other kind's meanwhile, its answer has
  // nowhere to go: the start is armed again at once, so the writer of the fields shown writes the post and the form is not left empty.
  const flying = useRef(false)
  const [auto, setAuto] = useState(origin !== null && kept === null)
  const toggle = (id: Id): void => {
    const next = toggled(chosen, id)
    const after = afterTicks(chosenPlatforms(known, next, own), kind, { form, quick, given })
    if (after.kind !== kind && flying.current) setAuto(true)
    setPicked(next)
    setLastKind(after.kind)
    setForm(after.pair.form)
    setQuick(after.pair.quick)
    setGiven(after.pair.given)
  }
  const clear = (): void => {
    setForm(emptyForm(true))
    setQuick(emptyQuickForm())
    setGiven(NOTHING_GIVEN)
    setPicked(null)
  }
  return { form, setForm, quick, setQuick, picked, chosen, toggle, known, setKnown, own, platforms, kind, lastKind, given, auto, setAuto, flying, clear }
}
