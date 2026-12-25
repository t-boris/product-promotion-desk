// Where the link of a post goes on each platform: the link the owner gave and the site of the product (the marks and the words are in post-format.test.ts).

import { describe, expect, it } from 'vitest'
import { siteLinkFor, deadAddressNote, linkPlacementOf, linkRuleOf, renderForPlatform, type PostContent } from './post-format'
import { picture, post } from './post-format-fixture'

describe('the link of a post where the platform has no field for it (DEC-036)', () => {
  const link = 'https://natalmystic.com'

  it.each(['facebook', 'threads', 'x', 'linkedin', 'telegram'])('%s: the link is the last paragraph of the text, and no longer a part of its own', (platform) => {
    for (const markup of ['markdown', 'legacy'] as const) {
      const rendered = renderForPlatform(post({ title: null, text: 'A caption.', link, markup }), platform)
      expect(rendered.text, `${platform} ${markup}`).toBe(`A caption.\n\n${link}`)
      expect(rendered.link, `${platform} ${markup}`).toBeNull()
      expect(rendered.notes.join(' '), `${platform} ${markup}`).toMatch(/no link field: the link is added at the end of the text/)
      expect(rendered.problems, `${platform} ${markup}`).toEqual([])
    }
  })

  it('instagram: the address is not sent, the caption ends with "Link in bio", and the preview says so (DEC-044)', () => {
    for (const markup of ['markdown', 'legacy'] as const) {
      const rendered = renderForPlatform(post({ title: null, text: 'A caption.', link, markup, attachments: [picture('a')] }), 'instagram')
      expect(rendered.text).toBe('A caption.\n\nLink in bio')
      expect(rendered.link).toBeNull()
      expect(rendered.shownLink).toBeNull()
      expect(rendered.notes.join(' ')).toMatch(/does not make a link in a post clickable and has no field for it: the caption ends with "Link in bio"/)
      expect(rendered.problems).toEqual([])
    }
  })

  it('instagram: a caption that already sends the reader to the profile is not given the line twice, and no words of the owner\'s are no caption', () => {
    for (const text of ['More in my profile. Link in bio!', 'Link in my bio.', 'link in profile']) {
      expect(renderForPlatform(post({ title: null, text, link, markup: 'legacy', attachments: [picture('a')] }), 'instagram').text, text).toBe(text)
    }
    expect(renderForPlatform(post({ title: null, text: '', link, markup: 'legacy', attachments: [picture('a')] }), 'instagram').text).toBe('')
    // no link: nothing is added
    expect(renderForPlatform(post({ title: null, text: 'A caption.', link: null, markup: 'legacy', attachments: [picture('a')] }), 'instagram').text).toBe('A caption.')
  })

  it('reddit and a site that is not listed keep the link as a field of its own', () => {
    for (const platform of ['reddit', 'some-new-site', 'pinterest']) {
      const rendered = renderForPlatform(post({ title: 'T', text: '', link }), platform)
      expect(rendered.link, platform).toBe(link)
      expect(rendered.notes.join(' '), platform).not.toMatch(/link/)
    }
    expect(renderForPlatform(post({ text: 'Old', link, markup: 'legacy' }), 'reddit')).toMatchObject({ text: 'Old', link })
  })

  it('does not add an address the text already holds, and a post of only a link is that link', () => {
    expect(renderForPlatform(post({ title: null, text: `See ${link} now`, link }), 'facebook')).toMatchObject({ text: `See ${link} now`, link: null, notes: [] })
    expect(renderForPlatform(post({ title: null, text: '', link }), 'facebook')).toMatchObject({ text: link, link: null })
    expect(renderForPlatform(post({ title: null, text: 'Words', link: '   ' }), 'facebook')).toMatchObject({ text: 'Words', link: '   ', notes: [] })
  })

  it('adds the link when the text holds only a longer address that starts with it, and not when it holds the address itself, also at the end of a sentence', () => {
    expect(renderForPlatform(post({ title: null, text: `See ${link}/pricing now`, link }), 'facebook').text).toBe(`See ${link}/pricing now\n\n${link}`)
    expect(renderForPlatform(post({ title: null, text: `See ${link}.uk now`, link }), 'facebook').text).toBe(`See ${link}.uk now\n\n${link}`)
    expect(renderForPlatform(post({ title: null, text: `See ${link}. Then more`, link }), 'facebook')).toMatchObject({ text: `See ${link}. Then more`, notes: [] })
    expect(renderForPlatform(post({ title: null, text: `Look (${link}) now`, link }), 'facebook')).toMatchObject({ text: `Look (${link}) now`, notes: [] })
    const marked = renderForPlatform(post({ title: null, text: `[the site](${link})`, link }), 'facebook')
    expect(marked.text).toBe(`the site (${link})`)
    expect(marked.notes.join(' ')).not.toMatch(/link field/)
  })

  it('knows the address of the link however the text writes it: another case, a closing slash, and not a longer address, another port or the end of another word', () => {
    // (an older draft is read as it is written: marks in an address are not marks)
    const held = (text: string, address = 'https://x.io'): boolean => renderForPlatform(post({ title: null, text, link: address, markup: 'legacy' }), 'facebook').notes.length === 0
    expect(held('See HTTPS://X.IO now')).toBe(true)
    expect(held('See https://x.io/ now')).toBe(true)
    expect(held('See https://x.io/. Next')).toBe(true)
    expect(held('See https://x.io now', 'https://x.io/')).toBe(true)
    expect(held('See https://x.io/pricing now')).toBe(false)
    expect(held('See https://x.io:8080/a now')).toBe(false)
    expect(held('See https://x.io?ref=1 now')).toBe(false)
    expect(held('See https://x.io#top now')).toBe(false)
    expect(held('See https://x.io.uk now')).toBe(false)
    expect(held('See xhttps://x.io now')).toBe(false)
    expect(held('See notx.io/a now', 'x.io/a')).toBe(false)
    expect(held('See x.io/a now', 'x.io/a')).toBe(true)
    expect(held('See https://x.io/?, then', 'https://x.io/')).toBe(false)
    expect(held('Ссылка (https://x.io) тут')).toBe(true)
    // the path is read as it is written: a case-sensitive server tells /Docs from /docs, and a look-alike letter is another letter
    expect(held('See https://x.io/docs/a now', 'https://x.io/Docs/A')).toBe(false)
    expect(held('See https://X.IO/Docs/A now', 'https://x.io/Docs/A')).toBe(true)
    expect(held('See https://\u212A.io now', 'https://k.io')).toBe(false)
    // every character of an address is itself, and none is a pattern
    expect(held('See https://x.io/a+b now', 'https://x.io/a+b')).toBe(true)
    expect(held('See https://x.io/aab now', 'https://x.io/a+b')).toBe(false)
    expect(held('See https://x.io/a_(b)?c=1 now', 'https://x.io/a_(b)?c=1')).toBe(true)
    expect(held('See https://x.io/a) now', 'https://x.io/a)')).toBe(true)
    expect(held('See https://x.io/a[1] now', 'https://x.io/a[1]')).toBe(true)
    expect(held('See https://x.io/a$ now', 'https://x.io/a$')).toBe(true)
    // a link of no more than a slash is nothing to look for
    expect(renderForPlatform(post({ title: null, text: 'Words and  more ', link: '/' }), 'facebook').text).toBe('Words and  more\n\n/')
  })

  it('says that a link added to the end of an older post took it over the limit, which it did not while the link was a part of its own', () => {
    const near = 'x'.repeat(480)
    for (const markup of ['legacy', 'markdown'] as const) {
      const over = renderForPlatform(post({ title: null, text: near, link, markup }), 'threads')
      expect(over.problems.join(' '), markup).toMatch(/505 characters; Threads allows 500/)
    }
    // an older post that was over the limit without a link is not judged here (it never was), and one that fits with the link has nothing to say
    expect(renderForPlatform(post({ title: null, text: 'x'.repeat(520), link: null, markup: 'legacy' }), 'threads').problems).toEqual([])
    expect(renderForPlatform(post({ title: null, text: 'x'.repeat(520), link, markup: 'legacy' }), 'threads').problems).toEqual([])
    expect(renderForPlatform(post({ title: null, text: 'x'.repeat(400), link, markup: 'legacy' }), 'threads').problems).toEqual([])
    // Instagram adds "Link in bio" (11 characters and the blank line), which takes room of the limit
    expect(renderForPlatform(post({ title: null, text: 'x'.repeat(2_185), link, markup: 'legacy', attachments: [picture('a')] }), 'instagram').problems).toEqual([])
    expect(renderForPlatform(post({ title: null, text: 'x'.repeat(2_190), link, markup: 'legacy', attachments: [picture('a')] }), 'instagram').problems.join(' ')).toMatch(/2203 characters; Instagram allows 2200/)
  })

  it('names how a link is placed, for the approval to be bound to it: only where the form has no field and the draft has a link', () => {
    expect(linkPlacementOf('facebook', 'https://x.io', { text: 'Hi' })).toBe('in_text:1')
    expect(linkPlacementOf('instagram', 'https://x.io', { text: 'Hi' })).toBe('in_bio:1')
    expect(linkPlacementOf('reddit', 'https://x.io', { text: 'Hi' })).toBeNull()
    expect(linkPlacementOf('some-new-site', 'https://x.io', { text: 'Hi' })).toBeNull()
    expect(linkPlacementOf('facebook', null, { text: 'Hi' })).toBeNull()
    expect(linkPlacementOf('facebook', '   ', { text: 'Hi' })).toBeNull()
    expect(linkPlacementOf('instagram', undefined, { text: 'Hi' })).toBeNull()
  })

  it('counts the link against the limit of the text: a post that fits without it and not with it is refused, with the number', () => {
    const rendered = renderForPlatform(post({ title: null, text: 'x'.repeat(480), link }), 'threads')
    expect(rendered.text.length).toBe(480 + 2 + link.length)
    expect(rendered.problems.join(' ')).toMatch(/505 characters; Threads allows 500/)
  })

  it('does not take a link alone for a post on a platform that sends the reader to the profile', () => {
    const problems = renderForPlatform(post({ title: null, text: '', link }), 'instagram').problems.join(' ')
    expect(problems).toMatch(/nothing to post/)
    expect(problems).toMatch(/needs a picture/)
  })

  it('tells the AI that writes a post what the platform does with a link, and nothing for a platform that has a field', () => {
    expect(linkRuleOf('instagram')).toMatch(/leave "link" empty.*ends the caption with "Link in bio" itself.*counts against the text limit/)
    expect(linkRuleOf('facebook')).toMatch(/added at the end of the text.*counts against the text limit/)
    expect(linkRuleOf('reddit')).toBeNull()
    expect(linkRuleOf('some-new-site')).toBeNull()
  })
})

describe('the site of the product at the end of a new post (DEC-044)', () => {
  const site = { websiteUrl: 'https://natalmystic.com', addSiteLink: true }

  it('is the address where it goes into the text or points to the profile, and nowhere else', () => {
    for (const platform of ['instagram', 'facebook', 'threads', 'x', 'linkedin', 'telegram']) expect(siteLinkFor(platform, site), platform).toBe('https://natalmystic.com')
    // a platform with a link field of its own gets none: a Reddit post with a link is another kind of post
    for (const platform of ['reddit', 'pinterest', 'tiktok', 'youtube', 'some-new-site']) expect(siteLinkFor(platform, site), platform).toBeNull()
    // With the tags on, the address names the platform and the channel; Instagram prints no address, so nothing is tagged there.
    const tagged = { ...site, tagSiteLink: true }
    expect(siteLinkFor('telegram', tagged, '@NatalMystic')).toBe('https://natalmystic.com/?utm_source=telegram&utm_medium=social&utm_campaign=natalmystic')
    expect(siteLinkFor('facebook', tagged, 'www.facebook.com/share/19h1Cyg')).toBe('https://natalmystic.com/?utm_source=facebook&utm_medium=social&utm_campaign=www.facebook.com-share-19h1cyg')
    expect(siteLinkFor('instagram', tagged, '@brand')).toBe('https://natalmystic.com')
    expect(siteLinkFor('telegram', tagged)).toBe('https://natalmystic.com')
    expect(siteLinkFor('telegram', { ...tagged, websiteUrl: 'https://natalmystic.com/app?ref=1&utm_source=mine' }, '@x_y')).toBe('https://natalmystic.com/app?ref=1&utm_source=mine&utm_medium=social&utm_campaign=x_y')
    expect(siteLinkFor('telegram', { ...tagged, websiteUrl: 'natalmystic.com' }, '@x')).toBe('natalmystic.com')
  })

  it('is one address in the post when the owner wrote the site in the words: that address carries the channel\'s tags, and none is added', () => {
    const tagged = siteLinkFor('threads', { ...site, tagSiteLink: true }, '@vivaallc') as string
    const post = (text: string, link: string | null = tagged) => renderForPlatform({ title: null, text, link, attachments: [], markup: 'legacy' }, 'threads')
    // The owner's report (0.129.0): the caption ended with the site and the tagged address was added after it, so the post showed two.
    const owner = post('We are open!\n\nhttps://natalmystic.com/')
    expect(owner.text).toBe(`We are open!\n\n${tagged}`)
    expect(owner.link).toBeNull()
    expect(owner.shownLink).toBe(tagged)
    expect(owner.notes).toContain("The address in the text carries the tags of the link, so the site's analytics can tell where a visit came from.")
    // Without the closing slash, with the host in capitals, and every place it stands; the end of a sentence stays.
    expect(post('Visit HTTPS://NatalMystic.com. Or https://natalmystic.com').text).toBe(`Visit ${tagged}. Or ${tagged}`)
    // Another page of the site, or the tagged address itself, is not the site's address: the first gets the link added, the second is left as it is.
    expect(post('See https://natalmystic.com/pricing').text).toBe(`See https://natalmystic.com/pricing\n\n${tagged}`)
    expect(post(`Here: ${tagged}`).text).toBe(`Here: ${tagged}`)
    // A link without tags (the owner's own) is added as before; a text without the site gets the link at its end.
    expect(post('About https://natalmystic.com', 'https://natalmystic.com/guide').text).toBe('About https://natalmystic.com\n\nhttps://natalmystic.com/guide')
    expect(post('No address here.').text).toBe(`No address here.\n\n${tagged}`)
    // The approval is bound to it only where it changes what is sent: every other post keeps the hash it was approved with.
    const placed = (text: string, markup: 'legacy' | 'markdown' = 'legacy') => linkPlacementOf('threads', tagged, { text, markup })
    expect(placed('We are open!\n\nhttps://natalmystic.com/')).toBe('in_text:2')
    expect(placed('No address here.')).toBe('in_text:1')
    expect(placed(`Here: ${tagged}`)).toBe('in_text:1')
    expect(placed(`Here: ${tagged} and https://natalmystic.com/`)).toBe('in_text:1')
    expect(linkPlacementOf('instagram', tagged, { text: 'https://natalmystic.com/' })).toBe('in_bio:1')
    // The mark in the hash says what is sent: `in_text:2` exactly when the address in the words was given the tags, for a post of the post editor too
    // (judged by the words a plain platform receives: a picture's name is no address, a crossed-out or slanted address is one).
    for (const text of ['![https://natalmystic.com](media:abc) Hello', 'Read [our site](https://natalmystic.com/) today', '~~https://natalmystic.com~~', '_https://natalmystic.com_', 'Plain words.']) {
      const sent = renderForPlatform({ title: null, text, link: tagged, attachments: [], markup: 'markdown' }, 'threads').text
      expect(placed(text, 'markdown'), text).toBe(sent.endsWith(`\n\n${tagged}`) ? 'in_text:1' : 'in_text:2')
    }
    for (const text of ['Visit _https://natalmystic.com_ now', 'Visit https://natalmystic.com/ now', 'Plain words.']) {
      const sent = renderForPlatform({ title: null, text, link: tagged, attachments: [], markup: 'legacy' }, 'threads').text
      expect(placed(text), text).toBe(sent.endsWith(`\n\n${tagged}`) ? 'in_text:1' : 'in_text:2')
    }
    // A link of the owner's own with tags of their own: the plain address in the words carries them, one address in the post (pinned).
    const OWNER = 'https://natalmystic.com/?utm_source=newsletter&utm_campaign=spring'
    expect(renderForPlatform({ title: null, text: 'Visit https://natalmystic.com/ today', link: OWNER, attachments: [], markup: 'legacy' }, 'threads').text).toBe(`Visit ${OWNER} today`)
    expect(linkPlacementOf('threads', OWNER, { text: 'Visit https://natalmystic.com/ today' })).toBe('in_text:2')
    expect(placed('~~https://natalmystic.com~~', 'markdown')).toBe('in_text:2')
    expect(placed('![https://natalmystic.com](media:abc) Hello', 'markdown')).toBe('in_text:1')
  })

  it('tells the owner that Instagram will not open an address written in the caption', () => {
    const note = 'Instagram does not make an address in a caption clickable: put the link in the profile.'
    expect(deadAddressNote('instagram', 'We are open! https://vivaa.ai/')).toBe(note)
    expect(deadAddressNote('instagram', 'Visit www.vivaa.ai')).toBe(note)
    expect(deadAddressNote('instagram', 'No address, just vivaa.ai in words')).toBeNull()
    for (const platform of ['facebook', 'threads', 'reddit']) expect(deadAddressNote(platform, 'https://vivaa.ai/'), platform).toBeNull()
    // In the sketch, with the site as the link ("Link in bio") and with none, in a written post and in one of the post editor.
    const sketch = (link: string | null, markup: 'legacy' | 'markdown') => renderForPlatform({ title: null, text: 'Open: https://vivaa.ai/', link, attachments: [], markup } as PostContent, 'instagram').notes
    for (const markup of ['legacy', 'markdown'] as const) {
      expect(sketch('https://vivaa.ai/', markup), markup).toContain(note)
      expect(sketch(null, markup), markup).toContain(note)
    }
    expect(renderForPlatform({ title: null, text: 'Open today.', link: null, attachments: [], markup: 'legacy' }, 'instagram').notes).not.toContain(note)
    // A picture of the post editor named by an address is no address in the caption Instagram receives.
    expect(renderForPlatform({ title: null, text: '![https://vivaa.ai/](media:abc) Open today.', link: null, attachments: [], markup: 'markdown' }, 'instagram').notes).not.toContain(note)
  })

  it('needs the setting on and a site', () => {
    expect(siteLinkFor('threads', { ...site, addSiteLink: false })).toBeNull()
    expect(siteLinkFor('threads', { ...site, websiteUrl: null })).toBeNull()
    expect(siteLinkFor('threads', { ...site, websiteUrl: '   ' })).toBeNull()
    expect(siteLinkFor('threads', { ...site, websiteUrl: ' https://natalmystic.com ' })).toBe('https://natalmystic.com')
  })
})
