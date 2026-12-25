// The live preview of the quick-post composer, and what the platforms take of the picture.

import { describe, expect, it } from 'vitest'
import { CARD_SHAPES } from '../shared/quick-post'
import { pictureProblems } from '../shared/post-pictures'
import { renderForPlatform } from '../shared/post-format'
import { distinctPlatforms } from '../renderer/src/pages/review/quick/kinds'
import { emptyQuickForm, choosePicture, withCaption } from '../renderer/src/pages/review/quick/quick-form'
import { MADE_PIXELS, factsOfCard, factsOfMedia, pictureCheck, shapeHint } from '../renderer/src/pages/review/quick/picture-check'
import { previewChoices, previewContent, previewPlatformOf } from '../renderer/src/pages/review/quick/preview-model'
import { sketchNote, sketchNoteLook } from '../shared/post-preview'
import { upload } from './quick-composer-fixture'

// ───────────────────────────── the preview ─────────────────────────────

describe('the live preview', () => {
  it('keeps the platform the owner picked while it is still ticked, else the first of the channels', () => {
    expect(previewPlatformOf('threads', ['instagram', 'threads'])).toBe('threads')
    expect(previewPlatformOf('threads', ['instagram'])).toBe('instagram')
    expect(previewPlatformOf(null, ['facebook', 'instagram'])).toBe('facebook')
    expect(previewPlatformOf('threads', [])).toBeNull()
  })

  it('shows the caption as the words, no title, one picture, and the card as live until it is saved', () => {
    const { content, live } = previewContent(withCaption(emptyQuickForm(), 'Words'))
    expect(content).toMatchObject({ title: null, text: 'Words', markup: 'legacy', postType: 'quick' })
    expect(content.attachments).toHaveLength(1)
    expect(live).toBe(true)
    const own = previewContent(choosePicture(withCaption(emptyQuickForm(), 'Words'), upload))
    expect(own.live).toBe(false)
    expect(own.content.attachments).toEqual([upload])
  })

  it('is laid out by the platform exactly as it is sent: the caption in the text, never the card\'s headline', () => {
    const { content } = previewContent(withCaption(emptyQuickForm(), 'Line one\nLine two'))
    const rendered = renderForPlatform(content, 'instagram')
    expect(rendered.title).toBeNull()
    expect(rendered.text).toBe('Line one\nLine two')
    expect(rendered.attachments).toHaveLength(1)
    expect(rendered.problems).toEqual([])
  })

  it('says an Instagram post needs a picture when the owner went to their own and chose none', () => {
    const { content } = previewContent(choosePicture(withCaption(emptyQuickForm(), 'Words'), null))
    expect(renderForPlatform(content, 'instagram').problems.join(' ')).toMatch(/needs a picture/i)
  })
})

// ───────────────────────────── what the platforms take of the picture ─────────────────────────────

describe('the picture check', () => {
  it('lets every card shape and every shape the AI makes through Instagram, the narrowest of the platforms', () => {
    for (const shape of CARD_SHAPES) expect(pictureCheck(['instagram', 'threads', 'facebook'], factsOfCard(shape))).toEqual([])
    for (const pixels of Object.values(MADE_PIXELS)) expect(pictureCheck(['instagram'], { mime: 'image/png', bytes: 1_000_000, ...pixels })).toEqual([])
  })

  it('says what Instagram refuses of a picture of the owner\'s own: a shape outside 4:5 to 1.91:1, a type, a size', () => {
    const tall = pictureCheck(['instagram'], factsOfMedia({ mime: 'image/png', bytes: 1000, width: 1000, height: 2000 }))
    expect(tall.join(' ')).toMatch(/taller than Instagram takes/)
    const wide = pictureCheck(['instagram'], factsOfMedia({ mime: 'image/png', bytes: 1000, width: 3000, height: 1000 }))
    expect(wide.join(' ')).toMatch(/wider than Instagram takes/)
    expect(pictureCheck(['instagram'], factsOfMedia({ mime: 'image/gif', bytes: 1000, width: 1000, height: 1000 })).join(' ')).toMatch(/PNG or JPEG/)
    // Facebook has no ratio rule: the same tall picture passes there.
    expect(pictureCheck(['facebook'], factsOfMedia({ mime: 'image/png', bytes: 1000, width: 1000, height: 2000 }))).toEqual([])
  })

  it('is the check the approval uses, said once however many channels share a platform', () => {
    const facts = factsOfMedia({ mime: 'image/png', bytes: 1000, width: 1000, height: 2000 })
    expect(pictureCheck(['instagram', 'instagram'], facts)).toEqual(pictureProblems('instagram', facts))
  })

  it('tells the owner in plain words what Instagram takes, and says nothing when no ticked platform limits the shape', () => {
    expect(shapeHint(['instagram', 'threads'])).toMatch(/Instagram only takes pictures from 4:5 \(tall\) to 1\.91:1 \(wide\)/)
    expect(shapeHint(['threads', 'facebook'])).toBeNull()
    expect(shapeHint([])).toBeNull()
  })
})

describe('the preview offers each platform once', () => {
  it('names two Instagram channels once', () => {
    expect(distinctPlatforms(['instagram', 'instagram', 'threads'])).toEqual(['instagram', 'threads'])
  })
})

describe('the preview also looks at the product\'s other channels of the same kind', () => {
  it('lists the platforms the post goes to first and the other connected ones after them, each once', () => {
    expect(previewChoices(['instagram'], ['instagram', 'threads'])).toEqual([
      { platform: 'instagram', ticked: true },
      { platform: 'threads', ticked: false }
    ])
    expect(previewChoices(['threads', 'instagram', 'threads'], ['instagram', 'threads', 'facebook', 'facebook'])).toEqual([
      { platform: 'threads', ticked: true },
      { platform: 'instagram', ticked: true },
      { platform: 'facebook', ticked: false }
    ])
  })

  it('offers only what is ticked when nothing else is connected, and nothing when nothing is ticked and nothing is connected', () => {
    expect(previewChoices(['instagram'], [])).toEqual([{ platform: 'instagram', ticked: true }])
    expect(previewChoices([], [])).toEqual([])
  })

  it('says of a platform the post does not go to that it is only a look', () => {
    expect(sketchNoteLook('threads')).toContain('only a look, nothing is sent there')
    expect(sketchNote('instagram', 'instagram')).not.toContain('only a look')
  })
})
