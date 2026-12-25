// A quick post with a video instead of a picture (Reels, Facebook video), and the files of the owner in the slots of the composer.

import { describe, expect, it } from 'vitest'
import { pictureProblems } from '../shared/post-pictures'
import type { Attachment, MediaItem } from '../shared/types'
import {
  CHOOSE_A_VIDEO,
  chooseFile,
  chooseVideo,
  formAsSent,
  reelChoice,
  reelSetAside,
  REEL_SET_ASIDE,
  reviewedForm,
  withVideoAs,
  withoutPicture,
  withoutVideo,
  pictureSourceOf,
  emptyQuickForm,
  quickDirty,
  quickFormOf,
  quickInput,
  quickQuestion,
  quickReason,
  chooseCard,
  choosePicture,
  withCaption
} from '../renderer/src/pages/review/quick/quick-form'
import { pictureCheck } from '../renderer/src/pages/review/quick/picture-check'
import { previewContent } from '../renderer/src/pages/review/quick/preview-model'
import { videoNotes } from '../renderer/src/pages/review/quick/video-notes'
import { afterAdding, libraryPictures, libraryVideos, notAVideo, videoDrop } from '../renderer/src/pages/review/quick/own-files'
import { acceptDrop, loaderWords, noPathRefusal } from '../renderer/src/file-loader'
import { upload, drawn, saved } from './quick-composer-fixture'

// ───────────────────────────── a video instead of a picture (Reels, Facebook video) ─────────────────────────────

const clip: Attachment = { name: 'reel.mp4', path: '/data/media/reel.mp4', mime: 'video/mp4', sha256: 'cc', mediaId: 'v1' }

const otherClip: Attachment = { name: 'tour.mov', path: '/data/media/tour.mov', mime: 'video/quicktime', sha256: 'dd', mediaId: 'v2' }

describe('a quick post with a video', () => {
  it('marks a saved video post changed when another video is chosen, with no Reel choice to tell them apart', () => {
    const draft = saved({ card: null, attachments: [clip], videoAs: null })
    const form = quickFormOf(draft)
    expect(quickDirty(form, draft)).toBe(false)
    const other: Attachment = { ...clip, name: 'other.mp4', path: '/data/media/v2.mp4', sha256: 'dd', mediaId: 'v2' }
    expect(quickDirty(chooseVideo(form, other), draft)).toBe(true)
    expect(quickInput(chooseVideo(form, other)).attachments).toEqual([other])
  })

  it('sends the one video, no card, and the Reel choice only with the video', () => {
    const form = withVideoAs(chooseVideo(withCaption(emptyQuickForm(), 'Behind the scenes'), clip), 'reel')
    const input = quickInput(form, drawn)
    expect(input).toMatchObject({ title: null, text: 'Behind the scenes', attachments: [clip], card: null, postType: 'quick', videoAs: 'reel' })
    // Back on the card, the card is sent and the Reel choice is not; the video is kept for when the owner comes back.
    const card = chooseCard(form)
    expect(quickInput(card, drawn)).toMatchObject({ attachments: [drawn], videoAs: null })
    expect(chooseVideo(card)).toMatchObject({ source: 'video', video: clip, videoAs: 'reel' })
  })

  it('asks for a video until one is chosen, and is then ready to save', () => {
    const none = chooseVideo(withCaption(emptyQuickForm(), 'Caption'))
    expect(quickReason(none)).toBe(CHOOSE_A_VIDEO)
    expect(quickReason(chooseVideo(none, clip))).toBeNull()
  })

  it('forgets the Reel choice when a different video is chosen, and keeps it for the same one', () => {
    const reel = withVideoAs(chooseVideo(emptyQuickForm(), clip), 'reel')
    expect(chooseVideo(reel, clip).videoAs).toBe('reel')
    expect(chooseVideo(reel, otherClip).videoAs).toBeNull()
  })

  it('takes a video chosen under "Own picture" as the video, and a picture as the picture', () => {
    const form = withCaption(emptyQuickForm(), 'x')
    expect(chooseFile(form, clip)).toMatchObject({ source: 'video', video: clip, picture: null })
    expect(chooseFile(form, upload)).toMatchObject({ source: 'picture', picture: upload, video: null })
  })

  it('does not ask the channels about the Reel choice: it is made for one Facebook Page after it is ticked', () => {
    const form = withVideoAs(chooseVideo(emptyQuickForm(), clip), 'reel')
    expect(quickQuestion(form)).not.toHaveProperty('videoAs')
    expect(quickQuestion(form).attachments).toEqual([clip])
  })

  it('restores a saved video post as the video, with its Reel choice', () => {
    const form = quickFormOf(saved({ card: null, attachments: [clip], videoAs: 'reel' }))
    expect(form).toMatchObject({ source: 'video', video: clip, picture: null, videoAs: 'reel' })
    expect(quickDirty(form, saved({ card: null, attachments: [clip], videoAs: 'reel' }))).toBe(false)
    expect(quickDirty(withVideoAs(form, null), saved({ card: null, attachments: [clip], videoAs: 'reel' }))).toBe(true)
    expect(quickDirty(chooseVideo(form, otherClip), saved({ card: null, attachments: [clip], videoAs: 'reel' }))).toBe(true)
  })

  it('tells the helps that the post is a video', () => {
    expect(pictureSourceOf(chooseVideo(emptyQuickForm(), clip))).toBe('video')
    // The Video tab with nothing chosen: the AI hears that no picture or video was chosen yet.
    expect(pictureSourceOf(chooseVideo(emptyQuickForm()))).toBe('none')
  })

  it('offers the Reel choice only for the video of a post to one channel that publishes a Reel', () => {
    const withClip = chooseVideo(emptyQuickForm(), clip)
    expect(reelChoice(true, 1, withClip)).toBe(true)
    expect(reelChoice(false, 1, withClip)).toBe(false)
    expect(reelChoice(true, 2, withClip)).toBe(false)
    expect(reelChoice(true, 0, withClip)).toBe(false)
    expect(reelChoice(true, 1, chooseVideo(emptyQuickForm()))).toBe(false)
    expect(reelChoice(true, 1, chooseCard(withClip))).toBe(false)
  })

  it('shows the video in the preview with the Reel choice where it is offered, and without it where it is not', () => {
    const reel = withVideoAs(chooseVideo(emptyQuickForm(), clip), 'reel')
    const shown = previewContent(formAsSent(reel, true))
    expect(shown.content.attachments).toEqual([clip])
    expect(shown.content.videoAs).toBe('reel')
    expect(shown.live).toBe(false)
    // A second channel ticked: the choice is hidden, so the preview does not promise a Reel and the save does not send one.
    expect(previewContent(formAsSent(reel, false)).content.videoAs).toBeNull()
    expect(quickInput(formAsSent(reel, false)).videoAs).toBeNull()
    // The form keeps the choice: ticking the one Page again shows it as it was.
    expect(formAsSent(reel, false)).not.toBe(reel)
    expect(reel.videoAs).toBe('reel')
  })

  it('keeps a saved Reel as it is in its review until the channel answers, and drops it only when the channel publishes no Reel', () => {
    const draft = saved({ card: null, attachments: [clip], videoAs: 'reel' })
    const form = quickFormOf(draft)
    expect(quickDirty(reviewedForm(form, null), draft)).toBe(false)
    expect(reviewedForm(form, null).videoAs).toBe('reel')
    expect(reviewedForm(form, true).videoAs).toBe('reel')
    expect(reviewedForm(form, false).videoAs).toBeNull()
    expect(quickDirty(reviewedForm(form, false), draft)).toBe(true)
  })

  it('tells the owner when a Reel chosen before is set aside, and only then', () => {
    const reel = withVideoAs(chooseVideo(emptyQuickForm(), clip), 'reel')
    expect(reelSetAside(reel, false, ['facebook'])).toBe(true)
    expect(reelSetAside(reel, false, ['facebook', 'instagram'])).toBe(true)
    expect(reelSetAside(reel, true, ['facebook'])).toBe(false)
    // Facebook no longer ticked: Instagram publishes its Reel anyway, and nothing was set aside.
    expect(reelSetAside(reel, false, ['instagram'])).toBe(false)
    expect(reelSetAside(withVideoAs(reel, null), false, ['facebook'])).toBe(false)
    expect(reelSetAside(chooseCard(reel), false, ['facebook'])).toBe(false)
    expect(reelSetAside(chooseVideo(emptyQuickForm()), false, ['facebook'])).toBe(false)
    expect(REEL_SET_ASIDE).toMatch(/Facebook gets the video as a video post/)
  })

  it('offers a saved Reel for saving without it when its channel no longer publishes one', () => {
    const draft = saved({ card: null, attachments: [clip], videoAs: 'reel' })
    const form = quickFormOf(draft)
    expect(quickDirty(formAsSent(form, reelChoice(true, 1, form)), draft)).toBe(false)
    const elsewhere = formAsSent(form, reelChoice(false, 1, form))
    expect(quickDirty(elsewhere, draft)).toBe(true)
    expect(quickInput(elsewhere).videoAs).toBeNull()
  })

  it('does not send alt text or people tags set for a picture once the post is a video, and sends them again for the picture', () => {
    const tags = [{ username: 'friend', x: 0.5, y: 0.5 }]
    const picture = { ...choosePicture(withCaption(emptyQuickForm(), 'x'), upload), altText: 'A lighthouse at dusk', userTags: tags }
    expect(quickInput(picture)).toMatchObject({ altText: 'A lighthouse at dusk', userTags: tags })
    const video = chooseVideo(picture, clip)
    expect(quickInput(video)).toMatchObject({ attachments: [clip], altText: null, userTags: [] })
    // A saved video post is not "changed" by alt text that is not sent with it.
    const draft = saved({ card: null, attachments: [clip], altText: null, userTags: [] })
    expect(quickDirty({ ...quickFormOf(draft), altText: 'left from a picture', userTags: tags }, draft)).toBe(false)
    expect(quickInput(choosePicture(video))).toMatchObject({ altText: 'A lighthouse at dusk', userTags: tags })
  })

  it('is not judged by the rules of pictures', () => {
    expect(pictureProblems('instagram', { mime: 'video/mp4', bytes: 200 * 1024 * 1024, width: null, height: null })).toEqual([])
    expect(pictureCheck(['instagram', 'threads', 'facebook'], { mime: 'video/quicktime', bytes: null, width: null, height: null })).toEqual([])
    // A picture is still judged.
    expect(pictureProblems('instagram', { mime: 'image/webp', bytes: null, width: null, height: null })).toHaveLength(1)
  })

  it('says what each ticked platform does with the video, once each, and a Facebook Reel only as it is offered', () => {
    expect(videoNotes(['instagram', 'facebook', 'instagram', 'threads'])).toEqual([
      'Instagram publishes the video as a Reel, shown in the feed as well.',
      'Facebook publishes it as a video post. A Reel can be chosen when the post goes to one Facebook Page connected through its API.',
      'Threads publishes it as a video post.'
    ])
    expect(videoNotes(['facebook'], { reelOffered: true })).toEqual(['Facebook publishes it as a video post, or as a Reel if you choose it below.'])
    // One Instagram channel through its API publishing the post as a Story: the line says a Story, not a Reel.
    expect(videoNotes(['instagram'], { story: true })).toEqual(['Instagram publishes the video as a 24-hour Story.'])
  })
})

describe('taking the file out of the post ("Remove from the post")', () => {
  const clip: Attachment = { name: 'reel.mp4', path: '/m/v1.mp4', mime: 'video/mp4', sha256: 'v1', mediaId: 'v1' }
  const shot: Attachment = { name: 'shot.png', path: '/m/p1.png', mime: 'image/png', sha256: 'p1', mediaId: 'p1' }

  it('takes the video out with the Reel chosen for it, and the post stays on "Video", asking for one', () => {
    const reel = withVideoAs(chooseVideo(emptyQuickForm(), clip), 'reel')
    const removed = withoutVideo(reel)
    expect(removed).toMatchObject({ source: 'video', video: null, videoAs: null })
    expect(quickInput(removed).attachments).toEqual([])
    expect(quickReason(withCaption(removed, 'Launch day'))).toBe(CHOOSE_A_VIDEO)
  })

  it('takes the own picture out and leaves the card and the video as they were', () => {
    const withBoth = choosePicture(chooseVideo(emptyQuickForm(), clip), shot)
    expect(withoutPicture(withBoth)).toMatchObject({ source: 'picture', picture: null, video: clip })
  })
})

describe('what the own-file slots take', () => {
  const item = (id: string, mime: string): MediaItem => ({ id, productId: 'p1', name: `${id}.${mime.split('/')[1]}`, path: `/m/${id}`, mime, sha256: id, bytes: 1, width: null, height: null, origin: 'picked', description: '', createdAt: '2026-12-03T00:00:00.000Z' })
  const items = [item('p1', 'image/png'), item('v1', 'video/mp4'), item('p2', 'image/jpeg'), item('v2', 'video/quicktime')]

  it('offers the videos of the library under "Video" and the pictures under "Own picture", never the one chosen', () => {
    expect(libraryVideos(items, undefined).map((i) => i.id)).toEqual(['v1', 'v2'])
    expect(libraryVideos(items, 'v1').map((i) => i.id)).toEqual(['v2'])
    expect(libraryPictures(items, undefined).map((i) => i.id)).toEqual(['p1', 'p2'])
    expect(libraryPictures(items, 'p2').map((i) => i.id)).toEqual(['p1'])
  })

  it('refuses a file that is not a video as the video, in words, whichever way it came', () => {
    expect(notAVideo(item('v1', 'video/mp4'))).toBeNull()
    expect(notAVideo(item('p1', 'image/png'))).toBe('p1.png is not a video: only MP4, MOV, M4V and WebM videos can be chosen here.')
  })

  it('says "only the first was added" only when the first video was added', () => {
    const told = ['A post has one video: only the first was added.', '1 file that is not a video was left out.']
    expect(afterAdding(true, [], told)).toEqual(told)
    expect(afterAdding(false, ['a.mp4: too large'], told)).toEqual(['a.mp4: too large', '1 file that is not a video was left out.'])
  })

  it('names the button that adds a video only where the screen shows one', () => {
    expect(noPathRefusal('clip.mov', 'Choose a video…')).toBe('clip.mov: drop it from the Finder, or press “Choose a video…”; a video cannot be added from here.')
    expect(noPathRefusal('clip.mov', null)).toBe("clip.mov: drop it from the Finder into the application's window; a video cannot be added from here.")
  })

  it('takes the first video of a drop only, and says each thing left out on a line of its own', () => {
    expect(videoDrop(1, ['a.mp4'])).toEqual({ take: 'a.mp4', notices: [] })
    expect(videoDrop(3, ['a.mp4', 'b.mov'])).toEqual({ take: 'a.mp4', notices: ['A post has one video: only the first was added.', '1 file that is not a video was left out.'] })
    expect(videoDrop(2, [])).toEqual({ take: null, notices: ['Only MP4, MOV, M4V and WebM videos can be added here.'] })
    expect(videoDrop(0, [])).toEqual({ take: null, notices: [] })
  })
})

describe('the file loader for one video', () => {
  it('takes only videos, one, and says what it left out', () => {
    expect(acceptDrop('video', ['/a/reel.mp4', '/a/photo.png', '/a/b.mov'])).toEqual({ accepted: ['/a/reel.mp4'], notice: 'Only MP4, MOV, M4V and WebM videos can be chosen here. One was taken: the first.' })
    expect(acceptDrop('video', ['/a/clip.webm'])).toEqual({ accepted: ['/a/clip.webm'], notice: null })
    expect(loaderWords('video').choose).toBe('Choose a video…')
  })
})
