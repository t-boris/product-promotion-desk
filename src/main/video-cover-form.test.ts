// The cover of a post's video in the forms, without a screen: the quick-post form keeps it with its video and sends it only with that video, the
// list of posts shows it as the small picture of a video post, and every word about it has Russian. The article editor's form and the words of the
// frame taker are loaded with the screens, so they are tested in video-cover-render.test.ts.

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { translateText } from '../shared/i18n/translate'
import type { Attachment, Draft, OpportunityCard, VideoCover } from '../shared/types'
import { COVER_FIRST_FRAME, COVER_HINT, COVER_TOO_LARGE, coverTimeLabel, videoCoverNote, videoCoverProblem } from '../shared/video-cover'
import { platformLabel } from '../shared/post-format'
import { buildPostRows } from '../renderer/src/pages/posts/posts-filter'
import { previewContent } from '../renderer/src/pages/review/quick/preview-model'
import {
  chooseCard,
  choosePicture,
  chooseVideo,
  emptyQuickForm,
  quickDirty,
  quickFormOf,
  quickInput,
  quickQuestion,
  quickSignature,
  withCaption,
  withVideoCover,
  withoutVideo
} from '../renderer/src/pages/review/quick/quick-form'

const clip: Attachment = { name: 'clip.mp4', path: '/data/media/v1.mp4', mime: 'video/mp4', sha256: 'cc', mediaId: 'v1' }
const otherClip: Attachment = { name: 'tour.mov', path: '/data/media/v2.mov', mime: 'video/quicktime', sha256: 'dd', mediaId: 'v2' }
const shot: Attachment = { name: 'shot.png', path: '/data/media/p1.png', mime: 'image/png', sha256: 'ee', mediaId: 'p1' }
const frame: Attachment = { name: 'cover-clip-0-03.jpg', path: '/data/media/f1.jpg', mime: 'image/jpeg', sha256: 'f1', mediaId: 'f1' }
const laterFrame: Attachment = { name: 'cover-clip-0-07.jpg', path: '/data/media/f2.jpg', mime: 'image/jpeg', sha256: 'f2', mediaId: 'f2' }
const cover: VideoCover = { atMs: 3000, picture: frame }

function saved(over: Partial<Draft> = {}): Draft {
  return {
    id: 'd1',
    opportunityId: 'o1',
    title: null,
    text: 'Behind the scenes',
    link: null,
    attachments: [clip],
    markup: 'legacy',
    flair: null,
    topicTag: null,
    videoAs: null,
    videoCover: null,
    postForm: null,
    altText: null,
    userTags: [],
    postType: 'quick',
    card: null,
    knowledgeVersionId: null,
    usedClaimLineageIds: [],
    rationale: '',
    author: 'user',
    createdAt: '2026-12-03T08:00:00.000Z',
    ...over
  } as Draft
}

/** A quick post of the video with words, and the cover chosen on it. */
const videoForm = () => chooseVideo(withCaption(emptyQuickForm(), 'Behind the scenes'), clip)
const covered = () => withVideoCover(videoForm(), cover)

// ───────────────────────────── the quick-post form ─────────────────────────────

describe('the cover in the quick-post form', () => {
  it('starts with no cover', () => {
    expect(emptyQuickForm().videoCover).toBeNull()
    expect(quickInput(videoForm()).videoCover).toBeNull()
  })

  it('is sent with the video it was chosen for', () => {
    expect(quickInput(covered())).toMatchObject({ attachments: [clip], videoCover: cover })
  })

  it('is not sent while the post is a card or an own picture, and comes back with the video', () => {
    const onCard = chooseCard(covered())
    expect(quickInput(onCard).videoCover).toBeNull()
    const onPicture = choosePicture(covered(), shot)
    expect(quickInput(onPicture).videoCover).toBeNull()
    // The form keeps it for the same video: back on "Video" it is sent again.
    expect(quickInput(chooseVideo(onCard)).videoCover).toEqual(cover)
    expect(quickInput(chooseVideo(onPicture)).videoCover).toEqual(cover)
  })

  it('is not sent with no video chosen, even if the form still holds one', () => {
    const noVideo = { ...covered(), video: null }
    expect(quickInput(noVideo).videoCover).toBeNull()
  })

  it('is dropped when a different video is chosen, and kept when the same one is chosen again', () => {
    const other = chooseVideo(covered(), otherClip)
    expect(other.videoCover).toBeNull()
    expect(quickInput(other)).toMatchObject({ attachments: [otherClip], videoCover: null })
    const same = chooseVideo(covered(), { ...clip })
    expect(same.videoCover).toEqual(cover)
    expect(quickInput(same).videoCover).toEqual(cover)
    // The same file is told by its place in the library, not by its name.
    expect(chooseVideo(covered(), { ...clip, name: 'renamed.mp4' }).videoCover).toEqual(cover)
    expect(chooseVideo(covered(), { ...clip, mediaId: 'v9' }).videoCover).toBeNull()
  })

  it('is dropped when no video is chosen in its place', () => {
    expect(chooseVideo(covered(), null).videoCover).toBeNull()
  })

  it('is cleared by "Remove from the post", with the video', () => {
    const removed = withoutVideo(covered())
    expect(removed).toMatchObject({ source: 'video', video: null, videoCover: null })
    expect(quickInput(removed).videoCover).toBeNull()
    // The same video chosen again has no cover: the choice was taken off with it.
    expect(chooseVideo(removed, clip).videoCover).toBeNull()
  })

  it('is taken off by a choice of null, and replaced by another frame', () => {
    expect(quickInput(withVideoCover(covered(), null)).videoCover).toBeNull()
    const later: VideoCover = { atMs: 7000, picture: laterFrame }
    expect(quickInput(withVideoCover(covered(), later)).videoCover).toEqual(later)
  })

  it('is restored from a saved draft with a video, and is null for a draft without one', () => {
    const form = quickFormOf(saved({ videoCover: cover }))
    expect(form).toMatchObject({ source: 'video', video: clip, videoCover: cover })
    expect(quickInput(form).videoCover).toEqual(cover)
    expect(quickFormOf(saved()).videoCover).toBeNull()
    // A draft of a picture never has a cover in the form, whatever is stored with it.
    expect(quickFormOf(saved({ attachments: [shot], videoCover: cover })).videoCover).toBeNull()
    expect(quickFormOf(null).videoCover).toBeNull()
  })

  it('opens a saved draft with a cover unchanged, and marks it changed when the cover is', () => {
    const draft = saved({ videoCover: cover })
    const form = quickFormOf(draft)
    expect(quickDirty(form, draft)).toBe(false)
    expect(quickDirty(withVideoCover(form, null), draft)).toBe(true)
    expect(quickDirty(withVideoCover(form, { atMs: 7000, picture: laterFrame }), draft)).toBe(true)
  })

  it('is left out of what the channels are asked', () => {
    const question = quickQuestion(covered())
    expect('videoCover' in question).toBe(false)
    expect(question).toEqual(quickQuestion(videoForm()))
    expect(question.attachments).toEqual([clip])
  })

  it('changes the signature when its moment or its picture changes, and when it is taken off', () => {
    const base = quickSignature(covered())
    expect(quickSignature(withVideoCover(videoForm(), { ...cover, picture: { ...frame } }))).toBe(base)
    expect(quickSignature(withVideoCover(videoForm(), { ...cover, atMs: 3010 }))).not.toBe(base)
    expect(quickSignature(withVideoCover(videoForm(), { ...cover, picture: laterFrame }))).not.toBe(base)
    expect(quickSignature(withVideoCover(covered(), null))).not.toBe(base)
    expect(quickSignature(withVideoCover(covered(), null))).toBe(quickSignature(videoForm()))
  })

  it('tells two frames apart by their bytes when the library id is not known', () => {
    const { mediaId: _a, ...looseFrame } = frame
    const { mediaId: _b, ...looseLater } = laterFrame
    expect(quickSignature(withVideoCover(videoForm(), { atMs: 3000, picture: looseFrame }))).not.toBe(quickSignature(withVideoCover(videoForm(), { atMs: 3000, picture: looseLater })))
  })

  it('does not change the signature of a post that is not the video', () => {
    expect(quickSignature(chooseCard(covered()))).toBe(quickSignature(chooseCard(videoForm())))
  })

  it('is carried to the preview with the video, and not with the card', () => {
    expect(previewContent(covered()).content).toMatchObject({ attachments: [clip], videoCover: cover })
    expect(previewContent(videoForm()).content.videoCover).toBeNull()
    expect(previewContent(chooseCard(covered())).content.videoCover).toBeNull()
  })
})

// ───────────────────────────── the list of posts ─────────────────────────────

describe('the small picture of a video post in the list of posts', () => {
  const card = (id: string, draft: Partial<Draft> | null): OpportunityCard =>
    ({
      opportunity: { id, channelId: 'c1', productId: 'p1', kind: 'standalone', source: 'comment', state: 'draft', scheduledAt: null, groupId: null, updatedAt: '2026-12-03T10:00:00.000Z' },
      channelTarget: '@vivaa',
      channelPlatform: 'instagram',
      draft: draft === null ? null : saved(draft),
      lastAction: null
    }) as unknown as OpportunityCard
  const group = (id: string, cards: OpportunityCard[]) =>
    ({ group: { id, productId: 'p1', master: { title: null, text: 'Master', link: null, attachments: [], markup: 'legacy' }, createdAt: '2026-12-03T00:00:00.000Z' }, versions: cards.map((c) => ({ card: c, problems: [], edited: false, way: 'connector' })) }) as unknown as Parameters<typeof buildPostRows>[1][number]

  it('is the cover the owner chose, for a post whose first file is a video', () => {
    expect(buildPostRows([card('a', { videoCover: cover })], [])[0].thumbnail).toEqual(frame)
  })

  it('is the video itself when no cover was chosen', () => {
    expect(buildPostRows([card('a', { videoCover: null })], [])[0].thumbnail).toEqual(clip)
  })

  it('is the first picture of a post that starts with a picture, whatever cover is stored', () => {
    expect(buildPostRows([card('a', { attachments: [shot, clip], videoCover: cover })], [])[0].thumbnail).toEqual(shot)
  })

  it('is nothing for a post with no files', () => {
    expect(buildPostRows([card('a', { attachments: [], videoCover: null })], [])[0].thumbnail).toBeNull()
    expect(buildPostRows([card('a', null)], [])[0].thumbnail).toBeNull()
  })

  it('is, for a group, the cover of its first version that has files', () => {
    const rows = buildPostRows([], [group('g', [card('a', { attachments: [] }), card('b', { videoCover: cover }), card('c', { videoCover: null })])])
    expect(rows[0].thumbnail).toEqual(frame)
  })
})

// ───────────────────────────── Russian ─────────────────────────────

describe('the words about the cover in Russian', () => {
  const CORE_REFUSALS = [
    'The moment of the cover is not a moment of the video.',
    'The cover of the video is not in this product\'s library. Choose the cover again.',
    'The cover of a video is a JPEG or PNG picture.'
  ]
  const fixed: [string, string][] = [
    ['COVER_HINT', COVER_HINT],
    ['COVER_FIRST_FRAME', COVER_FIRST_FRAME],
    ['COVER_TOO_LARGE', COVER_TOO_LARGE],
    ['videoCoverProblem', videoCoverProblem([]) as string],
    ...['Cover', 'Choose the cover…', 'Choose the cover', 'Back to the first frame', 'Use this frame', 'The moment of the cover', ...CORE_REFUSALS].map((text): [string, string] => [text, text])
  ]

  it.each(fixed)('%s has Russian', (_name, text) => {
    const russian = translateText(text, 'ru')
    expect(russian).not.toBe(text)
    expect(russian).toMatch(/[А-Яа-яЁё]/)
  })

  it('says the moment of a frame in Russian, keeping the moment', () => {
    expect(translateText(`The frame at ${coverTimeLabel(65_000)}`, 'ru')).toBe('Кадр на 1:05')
    expect(translateText(`The frame at ${coverTimeLabel(3_727_000)}`, 'ru')).toBe('Кадр на 1:02:07')
    expect(translateText(`The cover: the frame at ${coverTimeLabel(3000)}`, 'ru')).toBe('Обложка: кадр на 0:03')
  })

  it('says what the frame is kept as in the library in Russian, keeping the video\'s name', () => {
    const russian = translateText('The cover of the video clip.mp4', 'ru')
    expect(russian).not.toBe('The cover of the video clip.mp4')
    expect(russian).toContain('clip.mp4')
    expect(russian).toMatch(/[А-Яа-яЁё]/)
  })

  it.each(['threads', 'instagram', 'x', 'linkedin'])('says in Russian that %s chooses the cover itself', (platform) => {
    const note = videoCoverNote(cover, false, platformLabel(platform)) as string
    const russian = translateText(note, 'ru')
    expect(russian).not.toBe(note)
    expect(russian).toContain(platformLabel(platform))
    expect(russian).toMatch(/[А-Яа-яЁё]/)
    expect(russian).not.toMatch(/chooses|cover|frame/)
  })

  it('checks the very words the core refuses a cover with', () => {
    // The refusals are written in the core where they are thrown: a reworded one must be given Russian again, and this list with it.
    const source = readFileSync(join(process.cwd(), 'src/core/pipeline/draft-input.ts'), 'utf8')
    const coverOf = source.slice(source.indexOf('async function coverOf('))
    const body = coverOf.slice(0, coverOf.indexOf('\n}\n'))
    const thrown = [...body.matchAll(/new ApiError\('[a-z_]+', '((?:[^'\\]|\\.)*)'\)/g)].map((match) => match[1].replace(/\\'/g, '\''))
    expect(thrown.sort()).toEqual([...CORE_REFUSALS].sort())
    // The fourth is the shared rule's own words.
    expect(body).toContain('videoCoverProblem(attachments)')
  })
})
