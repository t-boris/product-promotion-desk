// What Instagram takes as a post through its API, checked before anything is sent.
import type { PublishRequest } from '../../core/ports'
import { instagramMediaFitProblems, normalizeAltText, parseInstagramUserTags, type InstagramUserTag } from '../../shared/instagram-media'
import { isVideoMime } from '../../shared/types'

/** What Instagram takes from an address: a JPEG picture and nothing else as a picture (8 MB at most), an MP4 or MOV video; at most 20 in one post. */
const VIDEOS = new Set(['video/mp4', 'video/quicktime'])
export const MOST_PICTURE_BYTES = 8 * 1024 * 1024
export const MOST_FILES = 20
const MOST_HASHTAGS = 30

/** A part of the body of a container: empty when the post has nothing for it. */
type Fields = Record<string, unknown>

/** What the owner wrote and chose, as fields of the containers. */
interface PostFields {
  caption: Fields
  altText: Fields
  userTags: Fields
  /** The cover of a reel is the frame at the moment the owner chose (`thumb_offset`, in milliseconds); with none, Instagram takes the first frame. */
  cover: Fields
}

/** A post that fits Instagram, with the fields of its containers. */
export interface FittingPost extends PostFields {
  story: boolean
  files: PublishRequest['attachments']
}

function filesProblem(files: PublishRequest['attachments']): string | null {
  if (files.length === 0) return 'Instagram has no post of words only: add a picture or a video. Nothing was sent.'
  const unfit = files.find((file) => (isVideoMime(file.mime) ? !VIDEOS.has(file.mime) : !file.mime.startsWith('image/')))
  if (unfit) return `Instagram takes a picture and an MP4 or MOV video through its API; “${unfit.name}” is neither. Nothing was sent.`
  if (files.length > MOST_FILES) return `Instagram takes at most ${MOST_FILES} pictures and videos in one post; this one has ${files.length}. Nothing was sent.`
  return null
}

function hashtagsProblem(words: string): string | null {
  const tags = words.match(/#[\p{L}\p{N}_]+/gu)?.length ?? 0
  return tags > MOST_HASHTAGS ? `Instagram takes at most ${MOST_HASHTAGS} hashtags in a caption; this one has ${tags}. Nothing was sent.` : null
}

const fieldsOf = (request: PublishRequest, words: string, altText: string | null, userTags: InstagramUserTag[]): PostFields => ({
  caption: words ? { caption: words } : {},
  altText: altText ? { alt_text: altText } : {},
  userTags: userTags.length > 0 ? { user_tags: userTags } : {},
  cover: request.videoCover ? { thumb_offset: request.videoCover.atMs } : {}
})

/** The post as Instagram takes it, or why Instagram would not take it. */
export function fittingPost(request: PublishRequest, words: string): FittingPost | { problem: string } {
  const files = request.attachments
  const unfit = filesProblem(files)
  if (unfit) return { problem: unfit }
  const { tags: userTags, error } = parseInstagramUserTags(request.userTags ?? [])
  if (error) return { problem: `${error} Nothing was sent.` }
  const altText = normalizeAltText(request.altText)
  const story = request.postForm === 'story'
  const [mediaProblem] = instagramMediaFitProblems({ postForm: story ? 'story' : null, altText, userTags, attachments: files })
  if (mediaProblem !== undefined) return { problem: `${mediaProblem} Nothing was sent.` }
  const tooManyTags = story ? null : hashtagsProblem(words)
  if (tooManyTags) return { problem: tooManyTags }
  return { story, files, ...fieldsOf(request, words, altText, userTags) }
}
