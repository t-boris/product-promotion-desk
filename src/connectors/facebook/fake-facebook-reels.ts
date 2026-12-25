// The Reels of the Graph API of the tests: started, uploaded to another host, finished, looked at while Facebook prepares them, and given a cover.
import { HttpNoAnswerError } from '../../core/net/http'
import type { HttpRequest, HttpResponse } from '../../core/ports'
import type { FakeFacebook } from './fake-facebook'
import { no, ok, sourceOf, type FakeCall, type FakeReel } from './fake-facebook-shapes'

/** The file of a Reel, sent to rupload.facebook.com with the token and the size in its headers. */
export function answerReelUpload(fake: FakeFacebook, req: HttpRequest, url: URL): HttpResponse {
  const upload = /^\/video-upload\/v\d+\.\d+\/(\d+)$/.exec(url.pathname)
  if (!upload) throw new Error(`Not a Reel upload address: ${url.origin}${url.pathname}`)
  const videoId = upload[1] as string
  const headers = Object.fromEntries(Object.entries(req.headers ?? {}).map(([k, v]) => [k.toLowerCase(), v]))
  const params = Object.fromEntries(Object.entries({ offset: headers.offset, file_size: headers.file_size }).filter((entry): entry is [string, string] => entry[1] !== undefined))
  fake.calls.push({ method: req.method, path: `rupload/${videoId}`, params, files: req.file ? [req.file.name] : [] })
  if (headers.authorization !== `OAuth ${fake.token}`) return no(190, 'Error validating access token: Session has expired.')
  const { refusal, lost } = fake.takeFailure()
  if (refusal) return refusal
  const answer = takeReelFile(fake, videoId, req.file, Number(headers.file_size ?? 0))
  // Only an answer that Facebook took the file is lost: a file it does not take is refused all the same.
  if (lost && answer.status === 200) throw new HttpNoAnswerError('no answer within 30 seconds')
  return answer
}

function takeReelFile(fake: FakeFacebook, videoId: string, file: HttpRequest['file'], size: number): HttpResponse {
  const reel = fake.reels.get(videoId)
  if (!reel) return no(100, `(#100) Unknown Reel upload ${videoId}`)
  if (!file) return no(100, '(#100) No file bytes were sent')
  reel.uploaded = true
  reel.fileName = file.name
  reel.fileSize = size
  return ok({ success: true })
}

/** The first and the last step of a Reel. */
export function makeReel(fake: FakeFacebook, params: Record<string, string>): HttpResponse {
  if (params.upload_phase === 'start') return startReel(fake)
  if (params.upload_phase === 'finish') return finishReel(fake, params)
  return no(100, `(#100) Unsupported upload_phase: ${params.upload_phase ?? ''}`)
}

const secondsNow = (fake: FakeFacebook): number => Math.floor(fake.nowMs / 1000)

function startReel(fake: FakeFacebook): HttpResponse {
  const id = fake.newId()
  fake.reels.set(id, {
    id,
    uploaded: false,
    fileName: null,
    fileSize: null,
    finished: false,
    description: '',
    updatedTime: secondsNow(fake),
    looksLeft: fake.reelLooks,
    error: fake.reelError,
    published: false,
    place: null
  })
  return ok({ video_id: id, upload_url: `https://rupload.facebook.com/video-upload/v27.0/${id}` })
}

function finishReel(fake: FakeFacebook, params: Record<string, string>): HttpResponse {
  const reel = params.video_id ? fake.reels.get(params.video_id) : undefined
  if (!reel) return no(100, `(#100) Unknown Reel ${params.video_id ?? ''}`)
  if (!reel.uploaded) return no(100, '(#100) The video has not been uploaded yet')
  if (params.video_state !== 'PUBLISHED') return no(100, '(#100) Expected video_state=PUBLISHED')
  reel.finished = true
  reel.description = params.description ?? ''
  reel.place = params.place ?? null
  reel.updatedTime = secondsNow(fake)
  return ok({ success: true })
}

const reelJson = (reel: FakeReel): Record<string, unknown> => ({ id: reel.id, description: reel.description, updated_time: reel.updatedTime })

/** The Reels of the Page that readers see, the newest first. */
export function listReels(fake: FakeFacebook, limit: number): HttpResponse {
  const shown = [...fake.reels.values()].filter((r) => r.finished && !r.error && (r.published || r.looksLeft <= 1)).reverse()
  return ok({ data: shown.slice(0, limit).map(reelJson) })
}

export function aboutReel(fake: FakeFacebook, { path, params }: FakeCall): HttpResponse | null {
  const reel = fake.reels.get(path)
  if (!reel) return null
  if (params.fields === 'permalink_url') return ok({ permalink_url: `/reel/${reel.id}/` })
  return ok(params.fields === 'status' ? { status: lookAt(reel) } : reelJson(reel))
}

/** What a look at a Reel says: still processed for some looks, then failed or published. */
function lookAt(reel: FakeReel): Record<string, unknown> {
  const uploading_phase = { status: 'complete' }
  const notPublished = { status: 'not_started' }
  if (reel.looksLeft > 1) {
    reel.looksLeft -= 1
    return { video_status: 'processing', uploading_phase, processing_phase: { status: 'in_progress' }, publishing_phase: notPublished }
  }
  reel.looksLeft = 0
  if (reel.error) {
    const errors = [{ message: reel.error }]
    return { video_status: 'error', uploading_phase, processing_phase: { status: 'error', errors }, publishing_phase: notPublished }
  }
  reel.published = true
  return { video_status: 'ready', uploading_phase, processing_phase: { status: 'complete' }, publishing_phase: { status: 'complete', publish_status: 'published' } }
}

/** The preferred picture of a published Reel. */
export function giveCover(fake: FakeFacebook, videoId: string, { params, files }: FakeCall): HttpResponse {
  const reel = fake.reels.get(videoId)
  if (!reel?.published) return no(100, `Unsupported post request. Object with ID '${videoId}' does not exist`)
  const failure = fake.coverFails
  fake.coverFails = null
  if (failure === 'lost') throw new HttpNoAnswerError('no answer within 30 seconds')
  if (failure) return no(failure.code, failure.message)
  const source = sourceOf(files)
  if (source === undefined) return no(100, '(#100) A thumbnail needs a file')
  if (params.is_preferred === 'true') fake.covers.set(reel.id, source)
  return ok({ success: true })
}
