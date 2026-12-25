// A pin the way Pinterest's API takes it: what a post must be to become one, and the body of the request that creates it. Nothing here asks
// Pinterest anything; the files are read from this Mac.
import { readFileSync, statSync } from 'node:fs'
import { isVideoMime, type Attachment } from '../../shared/types'
import type { PublishRequest } from '../../core/ports'

/** What a pin made through the API takes, by Pinterest's pages. */
const MOST_TITLE = 100
const MOST_DESCRIPTION = 800
const MOST_LINK = 2_048
const MOST_PICTURE_BYTES = 20 * 1024 * 1024
export const MOST_CAROUSEL_PICTURES = 5
const PICTURES = new Set(['image/jpeg', 'image/png'])
/** A video of a pin, by Pinterest's pages: MP4, MOV or M4V, up to 2 GB. */
const VIDEOS = new Set(['video/mp4', 'video/quicktime', 'video/x-m4v'])
const MOST_VIDEO_BYTES = 2 * 1024 * 1024 * 1024

interface PinWords {
  title: string
  words: string
  link: string
}

/** A picture as it travels inside a request. */
interface EncodedPicture {
  mime: string
  data: string
}

/** A post that fits: one to five pictures, or a video with its cover as the first picture. */
export interface ReadyPin {
  said: PinWords
  pictures: [EncodedPicture, ...EncodedPicture[]]
  video: Attachment | null
}

type Problem = { problem: string }

/** The pin a post makes, its pictures read from this Mac; why Pinterest would not take it, in words, when it would not. */
export function pinOf(request: PublishRequest): ReadyPin | Problem {
  const said: PinWords = { title: (request.title ?? '').trim(), words: request.text.trim(), link: (request.link ?? '').trim() }
  const files = pinFiles(request)
  if ('problem' in files) return files
  const problem = kindProblem(files) ?? wordsProblem(said)
  if (problem) return { problem }
  const pictures: EncodedPicture[] = []
  for (const picture of files.pictures) {
    const read = readPicture(picture)
    if ('problem' in read) return read
    pictures.push(read)
  }
  const unfit = files.video ? videoProblem(files.video) : null
  return unfit ? { problem: unfit } : { said, pictures: pictures as ReadyPin['pictures'], video: files.video }
}

interface PinFiles {
  pictures: Attachment[]
  video: Attachment | null
}

const count = (n: number, one: string, many: string): string => (n === 0 ? `no ${one}` : n === 1 ? `one ${one}` : `${n} ${many}`)

/** Which files of the post are the pin's pictures and which its video. */
function pinFiles(request: PublishRequest): PinFiles | Problem {
  const videos = request.attachments.filter((file) => isVideoMime(file.mime))
  // The cover of a video pin is one picture: the frame the owner chose for the video, else the picture that stands beside it on the post.
  const beside = request.attachments.filter((file) => !isVideoMime(file.mime))
  const pictures = videos.length === 1 && request.videoCover ? [request.videoCover.picture] : beside
  const fits = videos.length === 0 ? pictures.length >= 1 && pictures.length <= MOST_CAROUSEL_PICTURES : videos.length === 1 && pictures.length === 1 && beside.length <= 1
  if (!fits) {
    const has = `${count(pictures.length, 'picture', 'pictures')}${videos.length > 0 ? ` and ${count(videos.length, 'video', 'videos')}` : ''}`
    return { problem: `A pin made through Pinterest's API is 1 to ${MOST_CAROUSEL_PICTURES} pictures (carousel for 2–${MOST_CAROUSEL_PICTURES}), or one video with one picture as its cover; this post has ${has}. Nothing was sent.` }
  }
  return { pictures, video: videos[0] ?? null }
}

function kindProblem({ pictures, video }: PinFiles): string | null {
  for (const picture of pictures) {
    if (!PICTURES.has(picture.mime)) return `Pinterest takes a JPEG or PNG picture through its API; “${picture.name}” is neither. Nothing was sent.`
  }
  if (video && !VIDEOS.has(video.mime)) return `Pinterest takes an MP4, MOV or M4V video; “${video.name}” is none of them. Nothing was sent.`
  return null
}

function wordsProblem({ title, words, link }: PinWords): string | null {
  if ([...title].length > MOST_TITLE) return `Pinterest takes at most ${MOST_TITLE} characters in a pin's title; this one has ${[...title].length}. Nothing was sent.`
  if ([...words].length > MOST_DESCRIPTION) return `Pinterest takes at most ${MOST_DESCRIPTION} characters in a pin's description; this one has ${[...words].length}. Nothing was sent.`
  if (link.length > MOST_LINK || (link !== '' && !/^https?:\/\//i.test(link))) return 'The link of a pin is an address that starts with http:// or https://, at most 2048 characters. Nothing was sent.'
  return null
}

function readPicture(picture: Attachment): EncodedPicture | Problem {
  try {
    const bytes = statSync(picture.path).size
    if (bytes > MOST_PICTURE_BYTES) return { problem: `Pinterest takes a picture up to 20 MB; “${picture.name}” is ${Math.round(bytes / (1024 * 1024))} MB. Nothing was sent.` }
    return { mime: picture.mime, data: readFileSync(picture.path).toString('base64') }
  } catch {
    return { problem: `The picture “${picture.name}” could not be read from this Mac. Nothing was sent.` }
  }
}

function videoProblem(video: Attachment): string | null {
  try {
    const bytes = statSync(video.path).size
    if (bytes > MOST_VIDEO_BYTES) return `Pinterest takes a video up to 2 GB; “${video.name}” is ${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB. Nothing was sent.`
  } catch {
    return `The video “${video.name}” could not be read from this Mac. Nothing was sent.`
  }
  return null
}

/** The body of the request that creates the pin. `mediaId`: the number Pinterest gave the uploaded video, null for a pin of pictures. */
export function pinBody(boardId: string, pin: ReadyPin, mediaId: string | null): Record<string, unknown> {
  const { title, words, link } = pin.said
  const said = { ...(title ? { title } : {}), ...(words ? { description: words } : {}), ...(link ? { link } : {}) }
  return { board_id: boardId, ...said, media_source: mediaSource(pin.pictures, said, mediaId) }
}

/** A video is named by its number and carries its cover; 2–5 pictures go as a carousel pin, each with the words of the pin. */
function mediaSource(pictures: ReadyPin['pictures'], said: Record<string, string>, mediaId: string | null): Record<string, unknown> {
  const [first] = pictures
  if (mediaId !== null) return { source_type: 'video_id', media_id: mediaId, cover_image_content_type: first.mime, cover_image_data: first.data }
  if (pictures.length === 1) return { source_type: 'image_base64', content_type: first.mime, data: first.data }
  return { source_type: 'multiple_image_base64', index: 0, items: pictures.map(({ mime, data }) => ({ content_type: mime, data, ...said })) }
}
