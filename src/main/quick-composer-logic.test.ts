// The quick-post composer's rules (REQ-001..REQ-003): which kind the ticked channels make and what cannot be ticked, the caption limit, when the
// headline follows the caption, when the picture is a card, and what a save sends. How the card is laid out and drawn, the preview, the names of a
// post and the video have files of their own next to this one (quick-composer-*.test.ts).
// The composer lives in src/renderer/src/pages/review/quick/*; the renderer has no test runner of its own, and these modules import
// only src/shared (and each other), so they are tested from here, without a screen and without a canvas.

import { describe, expect, it } from 'vitest'
import { DEFAULT_CARD, cardHeadline, headlineFromCaption, postTypeOfPlatform } from '../shared/quick-post'
import type { GroupChannelOption } from '../shared/types'
import { draftInputOf, saveIntent, whereRows } from '../renderer/src/pages/review/post-group'
import { hasContent } from '../renderer/src/pages/review/approve-check'
import { blockedChannels, chosenPlatforms, distinctPlatforms, kindOfChannels, type KindRow } from '../renderer/src/pages/review/quick/kinds'
import { captionCounter, tightestLimit } from '../renderer/src/pages/review/quick/limits'
import {
  CARD_TO_DRAW,
  CHOOSE_A_PICTURE,
  cardAttachment,
  pictureSourceOf,
  withAngle,
  withIllustrationWish,
  withLook,
  WRITE_A_CAPTION,
  WRITE_A_HEADLINE,
  cardFileName,
  drawnCard,
  emptyQuickForm,
  followCaption,
  isCardPicture,
  needsNewCard,
  quickDirty,
  quickFormOf,
  quickInput,
  quickQuestion,
  quickReason,
  quickSignature,
  chooseCard,
  choosePicture,
  withCaption,
  withColour,
  withHeadline,
  withShape,
  withStyle
} from '../renderer/src/pages/review/quick/quick-form'
import { savePlan, saveReason } from '../renderer/src/pages/review/quick/save-plan'
import { rows, upload, drawn, saved } from './quick-composer-fixture'

// ───────────────────────────── the ticked channels decide the kind ─────────────────────────────

describe('the post type follows the channels', () => {
  it('reads the kind of the ticked channels, and an empty choice as the article form', () => {
    expect(kindOfChannels(['instagram'])).toBe('quick')
    expect(kindOfChannels(['threads', 'facebook'])).toBe('quick')
    expect(kindOfChannels(['reddit'])).toBe('article')
    expect(kindOfChannels(['reddit', 'linkedin'])).toBe('article')
    expect(kindOfChannels([])).toBe('article')
  })

  it('names the platform of a tick from the list, or from the screen\'s own channel before the list has arrived', () => {
    expect(chosenPlatforms(rows, ['ig', 'th'])).toEqual(['instagram', 'threads'])
    expect(chosenPlatforms(undefined, ['ig'], { channelId: 'ig', platform: 'instagram' })).toEqual(['instagram'])
    expect(chosenPlatforms(rows, ['gone'])).toEqual([])
  })

  it('blocks the other kind in the picker with a visible reason, and never a channel that is ticked', () => {
    const blocked = blockedChannels(rows, ['ig'])
    expect(Object.keys(blocked).sort()).toEqual(['li', 'rd'])
    expect(blocked.rd).toMatch(/article and a picture post cannot go together/i)
    expect(blocked.ig).toBeUndefined()
    // Several channels of one kind may be ticked together.
    expect(blockedChannels(rows, ['ig', 'th'])).toEqual({ rd: blocked.rd, li: blocked.li })
    // And the other way round: an article blocks the picture posts, with the matching words.
    const article = blockedChannels(rows, ['rd'])
    expect(Object.keys(article).sort()).toEqual(['fb', 'ig', 'th'])
    expect(article.ig).toMatch(/picture post and an article cannot go together/i)
    expect(article.rd).toBeUndefined()
  })

  it('offers every channel again once all are unticked', () => {
    expect(blockedChannels(rows, [])).toEqual({})
    expect(blockedChannels(undefined, ['ig'])).toEqual({})
  })

  it('agrees with the shared rule on which platforms are quick', () => {
    for (const row of rows) {
      const other = rows.find((r) => postTypeOfPlatform(r.platform) !== postTypeOfPlatform(row.platform))
      expect(blockedChannels(rows, [row.channelId])[other!.channelId]).toBeDefined()
    }
  })

  it('lists each platform once for the preview, in the order of the ticks', () => {
    expect(distinctPlatforms(['threads', 'instagram', 'threads'])).toEqual(['threads', 'instagram'])
  })

  it('keeps the save intent of the picker: one tick is one post, two or more are a group', () => {
    const options: GroupChannelOption[] = rows.slice(0, 3).map((r) => ({ channelId: r.channelId, platform: r.platform, target: '@x', accountLabel: 'a', accountName: 'a', link: null, fits: true, reason: '', suggested: false }))
    const list = whereRows(options, ['ig', 'th'])
    expect(saveIntent(['ig'], list)).toEqual({ kind: 'single', channelId: 'ig' })
    expect(saveIntent(['ig', 'th'], list)).toEqual({ kind: 'group', channelIds: ['ig', 'th'] })
  })
})

// ───────────────────────────── the caption limit ─────────────────────────────

describe('the caption limit', () => {
  it('is the tightest of the platforms ticked', () => {
    expect(tightestLimit(['instagram'])).toEqual({ limit: 2200, platform: 'instagram' })
    expect(tightestLimit(['instagram', 'threads', 'facebook'])).toEqual({ limit: 500, platform: 'threads' })
    expect(tightestLimit([])).toEqual({ limit: null, platform: null })
  })

  it('counts against it, says whose limit it is when several are ticked, and turns over when it is passed', () => {
    const one = captionCounter('hello', ['threads'])
    expect(one).toMatchObject({ used: 5, limit: 500, over: false, label: '5 / 500 characters', whose: null })
    const several = captionCounter('x'.repeat(501), ['instagram', 'threads'])
    expect(several.over).toBe(true)
    expect(several.whose).toMatch(/Threads takes the least/)
    expect(captionCounter('x'.repeat(500), ['threads']).over).toBe(false)
  })

  it('counts a letter that is made of several code points as one character, as the platforms do', () => {
    expect(captionCounter('a😀b', ['threads']).used).toBe(3)
  })
})

// ───────────────────────────── the form ─────────────────────────────

describe('the headline of the card', () => {
  it('follows the first line of the caption until the owner edits it', () => {
    let form = emptyQuickForm()
    form = withCaption(form, 'Mercury is in retrograde\nBe kind to your phone.')
    expect(drawnCard(form).headline).toBe('Mercury is in retrograde')
    form = withCaption(form, 'Mercury is in retrograde again')
    expect(drawnCard(form).headline).toBe('Mercury is in retrograde again')
    expect(form.card.headlineEdited).toBe(false)
  })

  it('never follows again once the owner typed in its own field, whatever the caption becomes', () => {
    let form = withCaption(emptyQuickForm(), 'Caption one')
    form = withHeadline(form, 'My own words')
    expect(form.card).toMatchObject({ headline: 'My own words', headlineEdited: true })
    form = withCaption(form, 'A completely different caption')
    expect(drawnCard(form).headline).toBe('My own words')
    // An emptied field is still the owner's: the card has no headline, it does not quietly take the caption's.
    form = withHeadline(form, '')
    expect(drawnCard(form).headline).toBe('')
  })

  it('can be given back to the caption', () => {
    let form = withHeadline(withCaption(emptyQuickForm(), 'Caption one'), 'Mine')
    form = followCaption(form)
    expect(form.card.headlineEdited).toBe(false)
    expect(drawnCard(form).headline).toBe('Caption one')
  })

  it('is the same rule the shared contract states', () => {
    const form = withCaption(emptyQuickForm(), '  \n  Second line is first\nthird')
    expect(drawnCard(form).headline).toBe(headlineFromCaption(form.caption))
    expect(drawnCard(form).headline).toBe(cardHeadline(form.card, form.caption))
  })

  it('does not change with the style, colour or shape', () => {
    let form = withCaption(emptyQuickForm(), 'Same words')
    form = withShape(withColour(withStyle(form, 'quote'), 'berry'), 'wide')
    expect(form.card).toMatchObject({ style: 'quote', colour: 'berry', shape: 'wide' })
    expect(drawnCard(form).headline).toBe('Same words')
  })
})

describe('when the picture is a card', () => {
  it('is the card by default, and the owner\'s own picture only once one is chosen', () => {
    expect(isCardPicture(emptyQuickForm())).toBe(true)
    const own = choosePicture(emptyQuickForm(), upload)
    expect(isCardPicture(own)).toBe(false)
    expect(isCardPicture(chooseCard(own))).toBe(true)
    // Going back to the card does not lose the picture that was chosen.
    expect(chooseCard(own).picture).toEqual(upload)
  })

  it('sends the card parameters with the drawn picture, a caption in text and no title', () => {
    const form = withColour(withCaption(emptyQuickForm(), '  Mercury is in retrograde  '), 'ocean')
    const input = quickInput(form, drawn)
    expect(input).toEqual({
      title: null,
      text: 'Mercury is in retrograde',
      link: null,
      attachments: [drawn],
      markup: 'legacy',
      postType: 'quick',
      card: { style: 'bold', colour: 'ocean', shape: 'square', headline: 'Mercury is in retrograde', headlineEdited: false },
      videoAs: null,
      videoCover: null,
      postForm: null,
      altText: null,
      userTags: []
    })
  })

  it('sends no card with a picture of the owner\'s own: one attachment and card null', () => {
    const input = quickInput(choosePicture(withCaption(emptyQuickForm(), 'Look at this'), upload))
    expect(input.card).toBeNull()
    expect(input.attachments).toEqual([upload])
    expect(input.postType).toBe('quick')
    expect(input.title).toBeNull()
  })

  it('always holds exactly one picture, the card standing for itself until it is drawn', () => {
    expect(quickInput(withCaption(emptyQuickForm(), 'x')).attachments).toEqual([CARD_TO_DRAW])
    expect(quickInput(emptyQuickForm(), drawn).attachments).toHaveLength(1)
    expect(quickInput(choosePicture(emptyQuickForm(), null)).attachments).toEqual([])
  })

  it('asks the channels about the words and the picture, never about the colours of the card', () => {
    const a = quickQuestion(withCaption(emptyQuickForm(), 'Hello'))
    const b = quickQuestion(withShape(withColour(withCaption(emptyQuickForm(), 'Hello'), 'forest'), 'wide'))
    expect(a).toEqual(b)
    expect(a.card).toBeUndefined()
    expect(a.postType).toBe('quick')
    expect(a.attachments).toHaveLength(1)
  })

  it('needs a new card when a saved post has none, and when the card would look different', () => {
    const form = quickFormOf(saved())
    expect(needsNewCard(form, saved())).toBe(false)
    expect(needsNewCard(withColour(form, 'berry'), saved())).toBe(true)
    expect(needsNewCard(withShape(form, 'portrait'), saved())).toBe(true)
    expect(needsNewCard(withStyle(form, 'minimal'), saved())).toBe(true)
    // The headline follows the caption, so a new first line is a new card; a later line is not.
    expect(needsNewCard(withCaption(form, 'Another first line'), saved())).toBe(true)
    expect(needsNewCard(withCaption(form, 'First line of the caption\nand a changed second line.'), saved())).toBe(false)
    // An own headline holds the card still while the caption changes.
    const own = quickFormOf(saved({ card: { style: 'bold', colour: 'indigo', shape: 'square', headline: 'Mine', headlineEdited: true } }))
    expect(needsNewCard(withCaption(own, 'Anything else'), saved({ card: { style: 'bold', colour: 'indigo', shape: 'square', headline: 'Mine', headlineEdited: true } }))).toBe(false)
    // A new post, a saved post whose picture is not a card, and a picture of the owner's own.
    expect(needsNewCard(emptyQuickForm(), null)).toBe(true)
    expect(needsNewCard(form, saved({ card: null }))).toBe(true)
    expect(needsNewCard(choosePicture(form, upload), saved())).toBe(false)
  })

  it('draws a card with no change of the picture the owner did not touch (no new PNG for a caption edit past the headline)', () => {
    const form = withCaption(quickFormOf(saved()), 'First line of the caption\nand a new second line.')
    expect(needsNewCard(form, saved())).toBe(false)
    expect(quickDirty(form, saved())).toBe(true)
  })
})

describe('restoring a saved quick post', () => {
  it('restores the style, colour, shape and headline of a card, and the caption', () => {
    const form = quickFormOf(saved({ card: { style: 'quote', colour: 'sunset', shape: 'wide', headline: 'Mine', headlineEdited: true } }))
    expect(form.caption).toBe('First line of the caption\nand more.')
    expect(form.card).toEqual({ style: 'quote', colour: 'sunset', shape: 'wide', headline: 'Mine', headlineEdited: true })
    expect(isCardPicture(form)).toBe(true)
  })

  it('restores the picture of a post that has none as a card, and an own picture as it was', () => {
    const own = quickFormOf(saved({ card: null, attachments: [upload] }))
    expect(isCardPicture(own)).toBe(false)
    expect(own.picture).toEqual(upload)
    expect(quickInput(own).card).toBeNull()
  })

  it('is not changed until the owner changes something, and is changed by a new colour, a new picture or a new caption', () => {
    const form = quickFormOf(saved())
    expect(quickDirty(form, saved())).toBe(false)
    expect(quickDirty(withColour(form, 'graphite'), saved())).toBe(true)
    expect(quickDirty(choosePicture(form, upload), saved())).toBe(true)
    expect(quickDirty(withCaption(form, 'Different'), saved())).toBe(true)
    // Blank space at the ends of the caption is not a change (it is trimmed when it is saved).
    expect(quickDirty(withCaption(form, '  First line of the caption\nand more.  '), saved())).toBe(false)
  })

  it('gives the empty form for no draft and for an article, so a title never shows up as a caption', () => {
    expect(quickFormOf(null)).toEqual(emptyQuickForm())
    expect(quickFormOf(saved({ postType: 'article', title: 'A title', card: null }))).toEqual(emptyQuickForm())
  })

  it('keeps a link the saved post has', () => {
    const form = quickFormOf(saved({ link: 'https://example.com' }))
    expect(quickInput(form, drawn).link).toBe('https://example.com')
  })
})

describe('what stops a save', () => {
  it('asks for a caption on an empty card, and a headline on a card that was emptied', () => {
    expect(quickReason(emptyQuickForm())).toBe(WRITE_A_CAPTION)
    expect(quickReason(withCaption(emptyQuickForm(), 'Words'))).toBeNull()
    expect(quickReason(withHeadline(withCaption(emptyQuickForm(), 'Words'), ''))).toBe(WRITE_A_HEADLINE)
  })

  it('asks for a picture when the owner went to their own and chose none, and allows a picture with no words', () => {
    expect(quickReason(choosePicture(emptyQuickForm(), null))).toBe(CHOOSE_A_PICTURE)
    expect(quickReason(choosePicture(emptyQuickForm(), upload))).toBeNull()
  })

  it('puts the post\'s own lack before the channels\', and reports the channels when the post is fine', () => {
    const none = { kind: 'none', reason: 'Choose where to post.' } as const
    expect(saveReason(emptyQuickForm(), none)).toBe(WRITE_A_CAPTION)
    expect(saveReason(withCaption(emptyQuickForm(), 'Words'), none)).toBe('Choose where to post.')
    expect(saveReason(withCaption(emptyQuickForm(), 'Words'), { kind: 'single', channelId: 'ig' })).toBeNull()
  })
})

describe('what a save sends', () => {
  const draft = quickInput(withCaption(emptyQuickForm(), 'Words'), drawn)

  it('is the post of the channel for one tick, and one post for all of them for several', () => {
    expect(savePlan({ kind: 'single', channelId: 'ig' }, 'p1', draft)).toEqual({ method: 'publications.create', args: { channelId: 'ig', draft } })
    expect(savePlan({ kind: 'group', channelIds: ['ig', 'th'] }, 'p1', draft)).toEqual({ method: 'postGroups.create', args: { productId: 'p1', channelIds: ['ig', 'th'], draft } })
  })

  it('sends the same quick draft either way, and nothing when the ticks cannot be saved', () => {
    const single = savePlan({ kind: 'single', channelId: 'ig' }, 'p1', draft)
    const group = savePlan({ kind: 'group', channelIds: ['ig', 'th'] }, 'p1', draft)
    expect(single?.args.draft).toBe(group?.args.draft)
    expect(single?.args.draft).toMatchObject({ postType: 'quick', title: null, text: 'Words', markup: 'legacy' })
    expect(savePlan({ kind: 'none', reason: 'Choose where to post.' }, 'p1', draft)).toBeNull()
  })
})

describe('the name of a card in the library', () => {
  it('is made of the first words of the headline and is safe as a file name', () => {
    expect(cardFileName('Mercury is in retrograde: be kind to your phone!')).toBe('card-mercury-is-in-retrograde-be.png')
    expect(cardFileName('')).toBe('card.png')
    expect(cardFileName('../../etc/passwd')).toBe('card-etc-passwd.png')
    expect(cardFileName('Кот в сапогах')).toBe('card-кот-в-сапогах.png')
  })
})

// ───────────────────────────── what a save keeps of the card, and what the helps share ─────────────────────────────

describe('the label of the caption counter', () => {
  it('says in words how many characters are over, and nothing about it while the caption fits', () => {
    expect(captionCounter('x'.repeat(503), ['threads']).label).toBe('503 / 500 characters (3 over)')
    expect(captionCounter('x'.repeat(500), ['threads']).label).toBe('500 / 500 characters')
    expect(captionCounter('x'.repeat(2500), ['instagram']).label).toBe('2,500 / 2,200 characters (300 over)')
  })
})

describe('which picture a save sends', () => {
  it('draws no card for the owner\'s own picture, and asks for one for a card nobody has drawn', () => {
    expect(cardAttachment(choosePicture(emptyQuickForm(), upload), null)).toBeUndefined()
    expect(cardAttachment(withCaption(emptyQuickForm(), 'Hello'), null)).toEqual(CARD_TO_DRAW)
  })

  it('keeps the saved picture while the card is what it was, and asks for a new one the moment the card would look different', () => {
    const form = quickFormOf(saved())
    expect(cardAttachment(form, saved())).toEqual(drawn)
    // The caption is no part of the picture: a word changed after the headline does not draw it again.
    expect(cardAttachment(withCaption(form, 'First line of the caption\nand much more.'), saved())).toEqual(drawn)
    expect(cardAttachment(withColour(form, 'ocean'), saved())).toEqual(CARD_TO_DRAW)
    expect(cardAttachment(withShape(form, 'wide'), saved())).toEqual(CARD_TO_DRAW)
    expect(cardAttachment(withStyle(form, 'quote'), saved())).toEqual(CARD_TO_DRAW)
    expect(cardAttachment(withHeadline(form, 'Another headline'), saved())).toEqual(CARD_TO_DRAW)
  })
})

describe('the look of the card as a helper sets it', () => {
  it('sets the style, the colour and the shape that are given and keeps the others', () => {
    const form = emptyQuickForm()
    expect(withLook(form, { colour: 'berry' }).card).toMatchObject({ style: form.card.style, colour: 'berry', shape: form.card.shape })
    expect(withLook(form, { style: 'minimal', shape: 'wide' }).card).toMatchObject({ style: 'minimal', colour: form.card.colour, shape: 'wide' })
    expect(withLook(form, {})).toEqual(form)
  })
})

describe('what the helps keep with the form', () => {
  it('holds the angle and the description of an illustration, apart from what is saved', () => {
    const form = withIllustrationWish(withAngle(withCaption(emptyQuickForm(), 'Caption'), 'Retrograde season'), 'A lighthouse at dusk')
    expect(form.angle).toBe('Retrograde season')
    expect(form.illustrationWish).toBe('A lighthouse at dusk')
    // Neither is a part of the post: the question, the save and the changed-or-not test never see them.
    const plain = withCaption(emptyQuickForm(), 'Caption')
    expect(quickSignature(form)).toBe(quickSignature(plain))
    expect(quickInput(form, drawn)).toEqual(quickInput(plain, drawn))
    expect(quickQuestion(form)).toEqual(quickQuestion(plain))
  })

  it('starts empty for a saved post, as for a new one', () => {
    expect(quickFormOf(saved())).toMatchObject({ angle: '', illustrationWish: '' })
    expect(quickFormOf(null)).toMatchObject({ angle: '', illustrationWish: '' })
  })

  it('tells the helps what the picture is: the card, a picture the owner has, or none yet', () => {
    expect(pictureSourceOf(emptyQuickForm())).toBe('card')
    expect(pictureSourceOf(choosePicture(emptyQuickForm(), upload))).toBe('file')
    expect(pictureSourceOf(choosePicture(emptyQuickForm(), null))).toBe('illustration')
    expect(pictureSourceOf(chooseCard(choosePicture(emptyQuickForm(), upload)))).toBe('card')
  })
})

describe('the other channels of a post, by its kind', () => {
  it('offers the channels of the kind a saved post is, and refuses the others with the reason', () => {
    const own: KindRow = { channelId: 'ig', platform: 'instagram' }
    // The post's own channel is ticked from the start (it is not offered again); the rows are the others, as the panel gets them.
    const others = rows.filter((r) => r.channelId !== 'ig')
    const blocked = blockedChannels(others, ['ig'], own)
    expect(Object.keys(blocked).sort()).toEqual(['li', 'rd'])
    expect(blocked.rd).toMatch(/cannot go together/)
    expect(blockedChannels(others, ['ig', 'th'], own)).toEqual(blocked)
    // An article's own channel blocks the picture channels instead.
    expect(Object.keys(blockedChannels(rows.filter((r) => r.channelId !== 'rd'), ['rd'], { channelId: 'rd', platform: 'reddit' })).sort()).toEqual(['fb', 'ig', 'th'])
  })

  it('asks the core about a saved quick post as one, so a channel is judged by the rules of a quick post', () => {
    const input = draftInputOf(saved())
    expect(input).toMatchObject({ postType: 'quick', title: null, card: saved().card })
    expect(draftInputOf(saved({ postType: 'article', card: null, title: 'T' }))).not.toHaveProperty('postType')
  })
})

// ───────────────────────────── the review screens hold a saved quick post to the composer's rules ─────────────────────────────

describe('a saved card post whose caption changed without the owner (the group\'s "Adapt with AI")', () => {
  const stored = saved({ postType: 'quick', title: null, text: 'Launch day\nWe are live.', markup: 'legacy', card: { style: 'bold', colour: 'sunset', shape: 'portrait', headline: 'Launch day', headlineEdited: false }, attachments: [{ name: 'card-launch-day.png', path: '/c.png', mime: 'image/png', sha256: 'c', mediaId: 'm1' }] })

  it('is not changed while the headline is still the first line of its caption', () => {
    expect(quickDirty(quickFormOf(stored), stored)).toBe(false)
  })

  it('is changed once the caption starts with other words, because the card on file says the old ones: it is offered for saving and drawn again', () => {
    // The draft the adaptation saved: a new caption on the card parameters (and the picture) of the old one.
    const adapted = { ...stored, text: 'Mercury turns retrograde\nWe are live.' }
    expect(needsNewCard(quickFormOf(adapted), adapted)).toBe(true)
    expect(quickDirty(quickFormOf(adapted), adapted)).toBe(true)
  })

  it('stays unchanged for a headline that is the owner\'s own, and for the owner\'s own picture', () => {
    const own = { ...stored, text: 'Other words', card: { ...stored.card!, headlineEdited: true } }
    expect(quickDirty(quickFormOf(own), own)).toBe(false)
    const picture = { ...stored, card: null, text: 'Other words' }
    expect(quickDirty(quickFormOf(picture), picture)).toBe(false)
  })
})

describe('what stops Save and Approve on the review screens', () => {
  const input = { text: 'caption', attachments: [{ name: 'a.png', path: '/a.png', mime: 'image/png', sha256: 'a', mediaId: 'm' }] }

  it('is the composer\'s own reason: a card with the headline cleared cannot be approved, though its stand-in picture is there', () => {
    const cleared = { ...withCaption(emptyQuickForm(), 'caption'), card: { ...DEFAULT_CARD, headline: '', headlineEdited: true } }
    expect(quickReason(cleared)).toBe(WRITE_A_HEADLINE)
    expect(hasContent(input, quickReason(cleared))).toBe(false)
    expect(hasContent(input, null)).toBe(true)
  })

  it('still needs some text, a link or a picture when nothing else stops it', () => {
    expect(hasContent({ text: '  ' }, null)).toBe(false)
    expect(hasContent({ text: '', link: 'https://x.dev' }, null)).toBe(true)
  })

  it('stops an own-picture post whose picture was not chosen', () => {
    const none = { ...withCaption(emptyQuickForm(), 'caption'), source: 'picture' as const }
    expect(quickReason(none)).toBe(CHOOSE_A_PICTURE)
  })
})

describe('"Also post to…" asks the kind of the post, not of its channel (DEC-041)', () => {
  const rows: KindRow[] = [
    { channelId: 'rd', platform: 'reddit' },
    { channelId: 'ig', platform: 'instagram' }
  ]
  it('keeps an old article in a Facebook channel an article: Reddit may be added, Instagram may not', () => {
    const own: KindRow = { channelId: 'fb', platform: 'facebook', type: 'article' }
    const blocked = blockedChannels(rows, ['fb'], own)
    expect(blocked.rd).toBeUndefined()
    expect(blocked.ig).toMatch(/picture post and an article cannot go together/i)
  })
  it('reads a picture post in a Facebook channel as before: Reddit is refused', () => {
    expect(blockedChannels(rows, ['fb'], { channelId: 'fb', platform: 'facebook', type: 'quick' }).rd).toBeDefined()
    expect(blockedChannels(rows, ['fb'], { channelId: 'fb', platform: 'facebook' }).rd).toBeDefined()
  })
})
