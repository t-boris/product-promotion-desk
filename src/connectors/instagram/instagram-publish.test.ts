import { existsSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { sendWays } from '../../core/pipeline/send-ways'
import { contentHash } from '../../core/pipeline/hash'
import type { ImageShrinker } from '../../core/ports'
import { renderForPlatform, sendProblems } from '../../shared/post-format'
import type { FakeInstagram } from './fake-instagram'
import { FAKE_IG_TOKEN, IG_ACCOUNT_ID } from './fake-instagram'
import { closeWorld, connected, picture, video, made } from './instagram-fixture'

afterEach(closeWorld)

describe('posting as the account', () => {
  it('puts one picture on its address, makes a container with the caption, publishes it, and deletes the file', async () => {
    const w = await connected()
    expect(sendWays(w.core, undefined, w.channel)).toMatchObject({ api: true, publicFiles: true })
    const out = await w.send({ text: 'A chart for the full moon.\n\nLink in bio', link: 'https://natalmystic.com', attachments: [picture('chart one.jpg')] })
    expect(out).toMatchObject({ status: 'confirmed', externalId: expect.stringMatching(/^ig:m:\d+$/), url: expect.stringMatching(/^https:\/\/www\.instagram\.com\/p\//) })
    const post = w.instagram.media[0]
    // The link is never put into a caption: Instagram does not make it one.
    expect(post).toMatchObject({ caption: 'A chart for the full moon.\n\nLink in bio', kind: 'IMAGE' })
    expect(post?.files).toMatchObject([{ kind: 'IMAGE', url: expect.stringMatching(/^https:\/\/store\.example\.com\/my-files\/ppd\/[^/]+\/chart-one\.jpg\?X-Amz-Algorithm=/) }])
    // A write carries the token in its header and a JSON body, as Meta's publishing page shows it.
    expect(made(w).map((c) => [c.path, c.auth])).toEqual([
      [`${IG_ACCOUNT_ID}/media`, 'bearer'],
      [`${IG_ACCOUNT_ID}/media_publish`, 'bearer']
    ])
    expect(Object.keys(made(w)[0]?.params ?? {}).sort()).toEqual(['caption', 'image_url'])
    expect(w.store.everPut).toHaveLength(1)
    expect(w.store.objects.size).toBe(0)
    expect(w.logged()).not.toContain(FAKE_IG_TOKEN)
    expect(w.logged()).not.toContain('X-Amz-Signature')
  })

  it('sends one video as a reel that is in the feed too, and several files as one post in their order', async () => {
    const w = await connected()
    w.instagram.containerStates = ['IN_PROGRESS', 'IN_PROGRESS', 'FINISHED']
    expect(await w.send({ text: 'A reel.', attachments: [video('a.mp4')] })).toMatchObject({ status: 'confirmed' })
    expect(w.instagram.media[0]).toMatchObject({ kind: 'VIDEO', inFeed: true, caption: 'A reel.' })
    expect(made(w).find((c) => c.params.media_type === 'REELS')?.params).toMatchObject({ share_to_feed: true })

    expect(await w.send({ text: 'Three.', attachments: [picture('1.jpg'), video('2.mp4'), picture('3.jpg')] })).toMatchObject({ status: 'confirmed' })
    const post = w.instagram.media[0]
    expect(post).toMatchObject({ kind: 'CAROUSEL_ALBUM', caption: 'Three.' })
    expect(post?.files.map((f) => f.kind)).toEqual(['IMAGE', 'VIDEO', 'IMAGE'])
    expect(post?.files.map((f) => w.store.keyOf(f.url)?.split('/').pop())).toEqual(['1.jpg', '2.mp4', '3.jpg'])
    const items = made(w).filter((c) => c.params.is_carousel_item === true)
    expect(items).toHaveLength(3)
    expect(items.every((c) => c.params.caption === undefined)).toBe(true)
    expect(made(w).find((c) => c.params.media_type === 'CAROUSEL')?.params.children).toMatch(/^\d+,\d+,\d+$/)
    expect(w.store.objects.size).toBe(0)
  })

  it('gives a reel the moment of the cover the owner chose, and nothing of a cover to a reel without one, a Story or a carousel', async () => {
    const w = await connected()
    expect(sendWays(w.core, undefined, w.channel)).toMatchObject({ api: true, videoCover: true })
    const videoCover = { atMs: 2_500, picture: picture('cover.jpg') }
    expect(await w.send({ text: 'A reel.', attachments: [video('a.mp4')], videoCover })).toMatchObject({ status: 'confirmed' })
    expect(w.instagram.containers.at(-1)?.body).toMatchObject({ media_type: 'REELS', share_to_feed: true, thumb_offset: 2_500, caption: 'A reel.' })
    // The frame itself is not sent: Instagram takes the moment, so only the video is put on an address.
    expect(w.store.everPut.map((key) => key.split('/').pop())).toEqual(['a.mp4'])

    expect(await w.send({ text: 'No cover.', attachments: [video('b.mp4')] })).toMatchObject({ status: 'confirmed' })
    expect(w.instagram.containers.at(-1)?.body).toMatchObject({ media_type: 'REELS' })
    expect(w.instagram.containers.at(-1)?.body).not.toHaveProperty('thumb_offset')
    expect(await w.send({ text: 'No cover.', attachments: [video('c.mp4')], videoCover: null })).toMatchObject({ status: 'confirmed' })
    expect(w.instagram.containers.at(-1)?.body).not.toHaveProperty('thumb_offset')

    expect(await w.send({ attachments: [video('clip.mp4')], postForm: 'story', videoCover })).toMatchObject({ status: 'confirmed' })
    expect(w.instagram.containers.at(-1)?.body).toMatchObject({ media_type: 'STORIES' })
    expect(w.instagram.containers.at(-1)?.body).not.toHaveProperty('thumb_offset')

    const before = w.instagram.containers.length
    expect(await w.send({ text: 'Two.', attachments: [video('1.mp4'), picture('2.jpg')], videoCover })).toMatchObject({ status: 'confirmed' })
    const carousel = w.instagram.containers.slice(before)
    expect(carousel.map((c) => c.body.media_type ?? 'IMAGE')).toEqual(['VIDEO', 'IMAGE', 'CAROUSEL'])
    expect(carousel.every((c) => c.body.thumb_offset === undefined)).toBe(true)
  })

  it('sends a JPEG copy of a picture that is not JPEG, made for the send and deleted after it; and says in words when no copy can be made', async () => {
    const copies: string[] = []
    const shrinker: ImageShrinker = {
      shrink: async (source, maxBytes, outDir) => {
        if (source.endsWith('.webp')) throw new Error('The picture could not be read.')
        expect(maxBytes).toBe(8 * 1024 * 1024)
        const path = join(outDir, 'picture.jpg')
        writeFileSync(path, 'jpeg bytes')
        copies.push(path)
        return path
      }
    }
    const w = await connected({ shrinker })
    expect(await w.send({ text: 'Made by the AI.', attachments: [picture('chart.png', 'image/png'), picture('photo.jpg')] })).toMatchObject({ status: 'confirmed' })
    // The store was given a JPEG under the picture's own name; the JPEG that was one already went as it is.
    expect(w.store.everPut.map((key) => key.split('/').pop())).toEqual(['chart.jpg', 'photo.jpg'])
    expect(copies).toHaveLength(1)
    expect(existsSync(copies[0] as string)).toBe(false)
    expect(w.instagram.media[0]?.files.map((f) => w.store.keyOf(f.url)?.split('/').pop())).toEqual(['chart.jpg', 'photo.jpg'])

    const asked = w.instagram.calls.length
    expect(await w.send({ text: 'A.', attachments: [picture('a.webp', 'image/webp')] })).toMatchObject({ status: 'failed', error: expect.stringMatching(/“a\.webp” is not a JPEG picture, and a JPEG copy of it could not be made \(The picture could not be read\.\) Save it as JPEG or PNG.*Nothing was sent/) })
    expect(w.store.objects.size).toBe(0)
    expect(made(w).filter((c) => c.path.endsWith('/media')).length).toBe(made({ instagram: { calls: w.instagram.calls.slice(0, asked) } as FakeInstagram }).filter((c) => c.path.endsWith('/media')).length)
    // A build with no picture tools says so instead of sending a file Instagram would refuse.
    const bare = await connected()
    expect(await bare.send({ text: 'A.', attachments: [picture('a.png', 'image/png')] })).toMatchObject({ status: 'failed', error: expect.stringMatching(/this build of the application cannot make one/) })
  })

  it('refuses before anything is asked of Instagram: words alone, a file that is no picture, too many hashtags, no place for files; and says it before the owner approves', async () => {
    const w = await connected({ place: false })
    const asked = w.instagram.calls.length
    expect(await w.send({ text: 'Words only.' })).toMatchObject({ status: 'failed', error: expect.stringMatching(/no post of words only/) })
    expect(await w.send({ text: 'A chart.', attachments: [picture('a.pdf', 'application/pdf')] })).toMatchObject({ status: 'failed', error: expect.stringMatching(/takes a picture and an MP4 or MOV video.*“a\.pdf” is neither/) })
    expect(await w.send({ text: Array.from({ length: 31 }, (_, i) => `#tag${i}`).join(' '), attachments: [picture('a.jpg')] })).toMatchObject({ status: 'failed', error: expect.stringMatching(/at most 30 hashtags in a caption; this one has 31/) })
    expect(await w.send({ text: 'A chart.', attachments: [picture('a.jpg')] })).toMatchObject({ status: 'failed', error: expect.stringMatching(/no place for files is set up.*Nothing was sent/s) })
    expect(w.instagram.calls.length).toBe(asked)
    expect(w.store.everPut).toHaveLength(0)

    const rendered = renderForPlatform({ title: null, text: 'A chart.', link: null, attachments: [] } as never, 'instagram')
    const without = sendWays(w.core, undefined, w.channel)
    expect(without).toMatchObject({ api: true, publicFiles: false })
    expect(sendProblems('instagram', { ...rendered, attachments: [picture('a.jpg')] }, without).join(' ')).toMatch(/Set up “A place for files” in Settings/)
    const withPlace = { aiBrowser: false, api: true, publicFiles: true }
    expect(sendProblems('instagram', { ...rendered, attachments: [picture('a.webp', 'image/webp')] }, withPlace).join(' ')).toMatch(/only as a JPEG file\. The application makes one from a PNG by itself, and “a\.webp” is neither/)
    expect(sendProblems('instagram', { ...rendered, attachments: [picture('a.jpg'), picture('a.png', 'image/png')] }, withPlace).join(' ')).not.toMatch(/JPEG|place for files/)
    // In the account's browser any picture goes as before, and Threads takes its own kinds through its API.
    expect(sendProblems('instagram', { ...rendered, attachments: [picture('a.webp', 'image/webp')] }, { aiBrowser: true }).join(' ')).not.toMatch(/JPEG/)
    expect(sendProblems('threads', { ...rendered, attachments: [picture('a.webp', 'image/webp')] }, withPlace).join(' ')).not.toMatch(/JPEG/)
  })

  it('publishes nothing and deletes the files when Instagram could not prepare the post, never finished, or could not read the file; its own words for a person are given', async () => {
    const w = await connected()
    w.instagram.containerStates = ['ERROR']
    expect(await w.send({ text: 'A.', attachments: [picture('a.jpg')] })).toMatchObject({ status: 'failed', error: expect.stringMatching(/could not prepare the post \(Error: the aspect ratio of the picture is not supported\)\. Nothing was published/) })
    w.instagram.containerStates = Array.from({ length: 40 }, () => 'IN_PROGRESS')
    w.instagram.containerMessage = 'In Progress: Media is still being processed.'
    const late = await w.send({ text: 'B.', attachments: [picture('b.jpg')] })
    const asked = w.instagram.calls.filter((c) => c.params.fields === 'status_code,status').at(-1)?.path
    expect(late).toMatchObject({ status: 'failed', error: `Instagram was still preparing the post after a minute (container ${asked}: IN_PROGRESS, In Progress: Media is still being processed.). Nothing was published; send it again.` })
    w.instagram.containerMessage = null
    w.instagram.containerStates = []
    w.instagram.reads = () => false
    expect(await w.send({ text: 'C.', attachments: [picture('c.jpg')] })).toMatchObject({ status: 'failed', error: expect.stringMatching(/Instagram refused it: The media could not be fetched from this URI Nothing was sent/) })
    expect(w.instagram.media).toHaveLength(0)
    expect(made(w).filter((c) => c.path.endsWith('media_publish'))).toHaveLength(0)
    expect(w.store.everPut).toHaveLength(3)
    expect(w.store.objects.size).toBe(0)
  })

  it('says a refusal as a failure, an error of Instagram\'s own side and a lost answer as unknown, finds the lost post by its caption, and does not call a post without its caption published', async () => {
    const w = await connected()
    w.instagram.failNext = { code: 10, message: 'Application does not have permission for this action' }
    expect(await w.send({ text: 'First.', attachments: [picture('a.jpg')] })).toMatchObject({ status: 'failed', error: expect.stringMatching(/Instagram refused it: Application does not have permission.*Nothing was sent/) })

    w.instagram.failNext = { status: 500, code: 2, message: 'An unexpected error has occurred.' }
    expect(await w.send({ text: 'Half.', attachments: [picture('a.jpg')] })).toMatchObject({ status: 'unknown', error: expect.stringMatching(/error of its own/) })

    w.instagram.failNext = 'lost'
    const request = { text: 'Second.', attachments: [picture('a.jpg')] }
    expect(await w.send(request)).toMatchObject({ status: 'unknown', error: expect.stringMatching(/did not answer/) })
    const lost = { kind: 'post' as const, destination: w.channel.url, parentExternalId: null, title: null, link: null, attemptedAt: w.core.clock.now().toISOString(), ...request }
    expect(await w.connector.findPublished(w.ctx, lost)).toMatchObject({ externalId: `ig:m:${w.instagram.media[0]?.id}`, url: expect.stringMatching(/instagram\.com\/p\//) })
    expect(await w.connector.findPublished(w.ctx, { ...lost, text: 'Never sent.' })).toBeNull()

    w.instagram.losesCaption = true
    expect(await w.send({ text: 'Third.', attachments: [picture('a.jpg')] })).toMatchObject({ status: 'unknown', error: expect.stringMatching(/published the post and says its caption was not attached/) })
    expect(w.store.objects.size).toBe(0)
  })
})

describe('Instagram Stories, alt_text, and user_tags (DEC-097)', () => {
  it('publishes an image or video Story (media_type=STORIES) without caption/alt_text/user_tags and finds it via /stories', async () => {
    const w = await connected()
    const picStory = await w.send({ text: 'Ignored caption', attachments: [picture('sky.jpg')], postForm: 'story' })
    expect(picStory).toMatchObject({ status: 'confirmed', externalId: expect.stringMatching(/^ig:m:\d+$/) })
    const storyMedia = w.instagram.media[0]
    expect(storyMedia).toMatchObject({ kind: 'IMAGE', story: true, caption: null, inFeed: false })
    expect(w.instagram.containers.at(-1)?.body).toMatchObject({ media_type: 'STORIES', image_url: expect.stringMatching(/^https:\/\/store\.example\.com\//) })
    expect(w.instagram.containers.at(-1)?.body).not.toHaveProperty('caption')
    expect(w.instagram.containers.at(-1)?.body).not.toHaveProperty('share_to_feed')

    // Reconciles a Story when publish response is lost via GET /{accountId}/stories.
    const found = await w.connector.findPublished?.(w.ctx, {
      kind: 'post',
      destination: w.channel.url,
      parentExternalId: null,
      title: null,
      text: '',
      link: null,
      attachments: [picture('sky.jpg')],
      postForm: 'story',
      attemptedAt: w.core.clock.now().toISOString()
    })
    expect(found).toMatchObject({ externalId: `ig:m:${storyMedia?.id}` })

    // Video Story
    const vidStory = await w.send({ text: '', attachments: [video('clip.mp4')], postForm: 'story' })
    expect(vidStory).toMatchObject({ status: 'confirmed' })
    expect(w.instagram.media[0]).toMatchObject({ kind: 'VIDEO', story: true, inFeed: false })
    expect(w.instagram.containers.at(-1)?.body).toMatchObject({ media_type: 'STORIES', video_url: expect.stringMatching(/^https:\/\/store\.example\.com\//) })
  })

  it('sends alt_text and user_tags on single image posts and on carousel image items, and refuses invalid combinations before uploading', async () => {
    const w = await connected()
    const single = await w.send({
      text: 'Charts with friends',
      attachments: [picture('chart.jpg')],
      altText: 'A minimalist natal chart illustration',
      userTags: [{ username: '@astro_alice', x: 0.25, y: 0.75 }]
    })
    expect(single).toMatchObject({ status: 'confirmed' })
    expect(w.instagram.media[0]).toMatchObject({
      altText: 'A minimalist natal chart illustration',
      userTags: [{ username: 'astro_alice', x: 0.25, y: 0.75 }]
    })

    const carousel = await w.send({
      text: 'Two slides',
      attachments: [picture('one.jpg'), picture('two.jpg')],
      altText: 'Carousel slide alt',
      userTags: [{ username: 'bob.stars', x: 0.5, y: 0.5 }]
    })
    expect(carousel).toMatchObject({ status: 'confirmed' })
    expect(w.instagram.media[0]).toMatchObject({
      kind: 'CAROUSEL_ALBUM',
      altText: 'Carousel slide alt',
      userTags: [{ username: 'bob.stars', x: 0.5, y: 0.5 }]
    })

    // Refusals happen before uploading to storage or calling Instagram API.
    const callsBefore = made(w).length
    expect(await w.send({ attachments: [picture('a.jpg'), picture('b.jpg')], postForm: 'story' })).toMatchObject({ status: 'failed', error: expect.stringMatching(/Story is one picture or one video.*Nothing was sent/) })
    expect(await w.send({ attachments: [picture('a.jpg')], postForm: 'story', altText: 'Nope' })).toMatchObject({ status: 'failed', error: expect.stringMatching(/Story cannot carry alt text.*Nothing was sent/) })
    expect(await w.send({ attachments: [picture('a.jpg')], postForm: 'story', userTags: [{ username: 'alice', x: 0.5, y: 0.5 }] })).toMatchObject({ status: 'failed', error: expect.stringMatching(/Story cannot carry people tags.*Nothing was sent/) })
    expect(await w.send({ attachments: [video('clip.mp4')], altText: 'Video alt' })).toMatchObject({ status: 'failed', error: expect.stringMatching(/Alt text applies to a picture post.*Nothing was sent/) })
    expect(await w.send({ attachments: [video('clip.mp4')], userTags: [{ username: 'alice', x: 0.5, y: 0.5 }] })).toMatchObject({ status: 'failed', error: expect.stringMatching(/People tags apply to a picture post.*Nothing was sent/) })
    expect(await w.send({ kind: 'reply', parentExternalId: 'ig:m:1', text: 'Hi', altText: 'No' })).toMatchObject({ status: 'failed', error: expect.stringMatching(/comment on Instagram cannot use Story, alt text or people tags/) })
    expect(made(w).length).toBe(callsBefore)
  })

  it('persists options on drafts, binds them in contentHash, preserves across word edits, and blocks non-API channels and replies', async () => {
    const w = await connected()
    const jpgPath = join(w.core.dataDir, 'sample.jpg')
    writeFileSync(jpgPath, Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00, 0xff, 0xd9]))
    const picAtt = { name: 'sample.jpg', path: jpgPath, mime: 'image/jpeg', sha256: '' }

    // Non-API Instagram channel rejects Instagram API media options.
    const browserAcc = await w.call('accounts.create', { productId: w.productId, platform: 'instagram', label: 'IG Browser' })
    const browserCh = await w.call('channels.connect', { productId: w.productId, accountId: browserAcc.id, target: 'https://www.instagram.com/browseronly/' })
    await expect(w.call('publications.create', { channelId: browserCh.id, draft: { text: 'Story', attachments: [picAtt], postForm: 'story' } })).rejects.toMatchObject({
      code: 'invalid_input',
      message: expect.stringMatching(/only through an Instagram API channel/)
    })

    // Save with altText + userTags, verify persistence and inheritance across a word-only edit.
    const { opportunity } = await w.call('publications.create', {
      channelId: w.channel.id,
      draft: {
        text: 'First caption',
        attachments: [picAtt],
        markup: 'markdown',
        altText: 'Chart wheel',
        userTags: [{ username: '@Luna_Dev', x: 0.3, y: 0.6 }]
      }
    })
    const first = w.core.repos.latestDraft(opportunity.id)
    expect(first).toMatchObject({ postForm: null, altText: 'Chart wheel', userTags: [{ username: 'Luna_Dev', x: 0.3, y: 0.6 }] })

    await w.call('opportunities.saveDraft', { id: opportunity.id, draft: { text: 'Edited caption', attachments: first!.attachments, markup: 'markdown' } })
    const edited = w.core.repos.latestDraft(opportunity.id)
    expect(edited).toMatchObject({ altText: 'Chart wheel', userTags: [{ username: 'Luna_Dev', x: 0.3, y: 0.6 }] })

    // Switch to Story: clears altText and userTags and changes approval hash.
    await w.call('opportunities.saveDraft', { id: opportunity.id, draft: { text: 'Story words', attachments: first!.attachments, markup: 'markdown', postForm: 'story', altText: null, userTags: [] } })
    const asStory = w.core.repos.latestDraft(opportunity.id)
    expect(asStory).toMatchObject({ postForm: 'story', altText: null, userTags: [] })

    // Content hash binds all 3 fields without changing hashes when unset.
    const acc = { id: w.account.id, identity: w.account.identity }
    const base = { title: null, text: 'Cap', link: null, attachments: first!.attachments, markup: 'markdown' as const }
    const plain = contentHash(base, acc, w.channel.url, 'instagram')
    expect(contentHash({ ...base, postForm: null, altText: null, userTags: [] }, acc, w.channel.url, 'instagram')).toBe(plain)
    expect(contentHash({ ...base, postForm: 'story' }, acc, w.channel.url, 'instagram')).not.toBe(plain)
    expect(contentHash({ ...base, altText: 'Alt' }, acc, w.channel.url, 'instagram')).not.toBe(plain)
    expect(contentHash({ ...base, userTags: [{ username: 'a', x: 0.5, y: 0.5 }] }, acc, w.channel.url, 'instagram')).not.toBe(plain)

    // Preview notes reflect Story (no Link in bio), altText, and userTags.
    const storyPreview = renderForPlatform({ title: null, text: 'Words', link: 'https://natalmystic.com', attachments: first!.attachments, markup: 'markdown', postForm: 'story' }, 'instagram')
    expect(storyPreview.text).toBe('Words')
    expect(storyPreview.notes.join(' ')).toMatch(/24-hour Instagram Story/)
    expect(storyPreview.notes.join(' ')).toMatch(/do not show captions/)
    const feedPreview = renderForPlatform({ title: null, text: 'Words', link: null, attachments: first!.attachments, markup: 'markdown', altText: 'Nice wheel', userTags: [{ username: 'luna', x: 0.5, y: 0.5 }] }, 'instagram')
    expect(feedPreview.notes.join(' ')).toMatch(/custom alt text/)
    expect(feedPreview.notes.join(' ')).toMatch(/@luna/)
    expect(sendWays(w.core, undefined, w.channel).instagramMedia).toBe(true)
  })
})
