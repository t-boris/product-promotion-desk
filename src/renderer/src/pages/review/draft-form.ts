// What the owner edits of a draft: the form, how a saved draft fills it, and what is stored of it.

import { useEffect, useState, type Dispatch, type SetStateAction } from 'react'
import type { DraftInput } from '../../../../shared/api'
import { normalizeAltText, storyProblem } from '../../../../shared/instagram-media'
import { kindsOf, type PostContent, type SendWays } from '../../../../shared/post-format'
import { cleanTopicTag } from '../../../../shared/topic-tag'
import type { Attachment, Draft, InstagramPostForm, InstagramUserTag, PostMarkup, VideoAs, VideoCover } from '../../../../shared/types'
import { reelProblem } from '../../../../shared/video-as'
import { coverVideoOf } from '../../../../shared/video-cover'

export interface DraftForm {
  title: string
  text: string
  link: string
  attachments: Attachment[]
  /** `markdown` once the owner has worked on a post in the editor; an older draft stays `legacy` until then (DEC-030). */
  markup: PostMarkup
  /** The flair of the post in a community that has them (Reddit): a name from the community's own list, or none. */
  flair: string | null
  /** The topic of the post on a platform that files a post under one (Threads), as it stands in the field; empty: none. */
  topicTag: string
  /** `reel` when the owner chose that the post's one video goes out as a Reel; null: the usual video post. */
  videoAs: VideoAs | null
  /** The cover the owner chose for the post's one video, and the video it is a frame of (`videoCoverFor`: its id in the library); null: none. */
  videoCover: VideoCover | null
  videoCoverFor: string | null
  /** Instagram API post form (`story` or null). */
  postForm: InstagramPostForm | null
  /** Custom picture alt text for an Instagram API post. */
  altText: string
  /** People tagged on an Instagram API picture post. */
  userTags: InstagramUserTag[]
}

/** A new post is written in the post editor, so it is Markdown from the start; a reply is plain text. */
export const emptyForm = (withTitle: boolean): DraftForm => ({
  title: '',
  text: '',
  link: '',
  attachments: [],
  markup: withTitle ? 'markdown' : 'legacy',
  flair: null,
  topicTag: '',
  videoAs: null,
  videoCover: null,
  videoCoverFor: null,
  postForm: null,
  altText: '',
  userTags: []
})

function fromDraft(draft: Draft | null, withTitle: boolean): DraftForm {
  if (!draft) return emptyForm(withTitle)
  return {
    title: draft.title ?? '',
    text: draft.text,
    link: draft.link ?? '',
    attachments: draft.attachments,
    markup: draft.markup ?? 'legacy',
    flair: draft.flair ?? null,
    topicTag: draft.topicTag ?? '',
    videoAs: draft.videoAs ?? null,
    videoCover: draft.videoCover ?? null,
    videoCoverFor: draft.videoCover ? coverKey(coverVideoOf(draft.attachments)) : null,
    postForm: draft.postForm ?? null,
    altText: draft.altText ?? '',
    userTags: draft.userTags ?? []
  }
}

/** What tells the video a cover is a frame of: its library id, or its file. */
export const coverKey = (video: Attachment | null): string | null => (video ? (video.mediaId ?? video.path) : null)
/** The cover stands only while the post carries the one video it is a frame of: another video, or a second one, has no cover yet. */
export const videoCoverOf = (form: DraftForm): VideoCover | null => (form.videoCover && form.videoCoverFor !== null && coverKey(coverVideoOf(form.attachments)) === form.videoCoverFor ? form.videoCover : null)

/** The choice of a Reel stands only while the post is one video: with a picture added, or the video taken off, the post is no Reel. */
const videoAsOf = (form: DraftForm): VideoAs | null => (form.videoAs && reelProblem(form.attachments) === null ? form.videoAs : null)
const postFormOf = (form: DraftForm): InstagramPostForm | null => (form.postForm === 'story' && storyProblem(form.attachments) === null ? 'story' : null)
const altTextOf = (form: DraftForm): string | null => (postFormOf(form) === 'story' || kindsOf(form.attachments).pictures === 0 ? null : normalizeAltText(form.altText))
const userTagsOf = (form: DraftForm): InstagramUserTag[] => (postFormOf(form) === 'story' || kindsOf(form.attachments).pictures === 0 ? [] : form.userTags)

/** What the core will store for this form: surrounding whitespace is trimmed there too. */
export function toInput(form: DraftForm, withTitle: boolean): DraftInput {
  return {
    title: withTitle ? form.title.trim() || null : null,
    text: form.text.trim(),
    link: form.link.trim() || null,
    attachments: form.attachments,
    markup: form.markup,
    flair: form.flair,
    topicTag: cleanTopicTag(form.topicTag) || null,
    videoAs: videoAsOf(form),
    videoCover: videoCoverOf(form),
    postForm: postFormOf(form),
    altText: altTextOf(form),
    userTags: userTagsOf(form)
  }
}

const signature = (form: DraftForm, withTitle: boolean): string => {
  const input = toInput(form, withTitle)
  return JSON.stringify([input.title, input.text, input.link, form.attachments.map((a) => a.mediaId ?? a.path), form.markup, form.flair, input.topicTag, input.videoAs, input.videoCover ? [input.videoCover.atMs, input.videoCover.picture.mediaId] : null, input.postForm, input.altText, input.userTags])
}

/** Form state for one draft: resets when a different (newly saved) draft arrives and says whether it was edited. */
export function useDraftForm(draft: Draft | null, withTitle: boolean): { form: DraftForm; setForm: Dispatch<SetStateAction<DraftForm>>; dirty: boolean; input: DraftInput } {
  const [form, setForm] = useState<DraftForm>(() => fromDraft(draft, withTitle))
  const draftId = draft?.id ?? null
  // Only a different draft row (a new save, or an AI re-draft) replaces what the owner is typing.
  useEffect(() => {
    setForm(fromDraft(draft, withTitle))
  }, [draftId])
  const dirty = signature(form, withTitle) !== signature(fromDraft(draft, withTitle), withTitle)
  return { form, setForm, dirty, input: toInput(form, withTitle) }
}

/** The post as the preview shows it: what only some ways of sending carry is left out until the channel's way is known to carry it. */
export function previewContent(form: DraftForm, ways: SendWays | undefined): PostContent {
  const instagram = ways?.instagramMedia
  return {
    title: form.title.trim() || null,
    text: form.text.trim(),
    link: form.link.trim() || null,
    attachments: form.attachments,
    markup: form.markup,
    videoAs: ways?.reels ? videoAsOf(form) : null,
    videoCover: videoCoverOf(form),
    postForm: instagram ? postFormOf(form) : null,
    altText: instagram ? altTextOf(form) : null,
    userTags: instagram ? userTagsOf(form) : []
  }
}
