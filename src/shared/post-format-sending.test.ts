// What can be sent of a post, by which way, and what is said when it cannot: pictures, a quick post, a video (the marks and the words are in post-format.test.ts).

import { describe, expect, it } from 'vitest'
import type { Attachment } from './types'
import { judgedForFit, kindsOf, renderForPlatform, sendProblems, type PostContent, type SendWays } from './post-format'
import { picture, post } from './post-format-fixture'

describe('what this application can send of a post', () => {
  const sent = (content: Partial<PostContent>, platform: string): string[] => sendProblems(platform, renderForPlatform(post(content), platform))

  it('sends a Reddit picture only as a post by itself: one picture, no words, no link', () => {
    expect(sent({ title: 'T', text: '', attachments: [picture('a')] }, 'reddit')).toEqual([])
    expect(sent({ title: 'T', text: '', attachments: [picture('a'), picture('b')] }, 'reddit').join(' ')).toMatch(/one picture as a post by itself; this post has 2/)
    expect(sent({ title: 'T', text: 'words', attachments: [picture('a')] }, 'reddit').join(' ')).toMatch(/only as a post by itself, without text/)
    expect(sent({ title: 'T', text: '', link: 'https://example.org', attachments: [picture('a')] }, 'reddit').join(' ')).toMatch(/without text/)
  })

  it('sends no picture to any other platform by the connector, and says how to send it: the AI browser, or by hand', () => {
    for (const platform of ['facebook', 'instagram', 'threads', 'x', 'linkedin']) {
      expect(sent({ text: 'x', attachments: [picture('a')] }, platform).join(' ')).toMatch(/Pictures go to .* only through the AI browser, on a send of your own.*Copy post/)
    }
  })

  it('says why a send the AI browser never carries is refused, when the AI browser is chosen: the owner presses Send', () => {
    const away = { aiBrowser: false, unattended: true }
    const via = (content: Partial<PostContent>, platform: string) => sendProblems(platform, renderForPlatform(post(content), platform), away).join(' ')
    expect(via({ text: 'words', attachments: [picture('a')] }, 'instagram')).toMatch(/automatic send.*press Send on it/)
    expect(via({ title: 'T', text: 'words', attachments: [picture('a')] }, 'reddit')).toMatch(/automatic send/)
    // what the connector carries is not refused, and nothing is said when there are no pictures
    expect(via({ title: 'T', text: '', attachments: [picture('a')] }, 'reddit')).toBe('')
    expect(via({ text: 'words' }, 'facebook')).toBe('')
  })

  it('lets the AI browser carry pictures to any platform that takes them, within what the platform takes', () => {
    const ai = { aiBrowser: true }
    const via = (content: Partial<PostContent>, platform: string) => sendProblems(platform, renderForPlatform(post(content), platform), ai)
    for (const platform of ['facebook', 'instagram', 'threads', 'x', 'linkedin']) expect(via({ text: 'words', attachments: [picture('a')] }, platform)).toEqual([])
    // Reddit: text and pictures together, and more than one, which the connector refuses.
    expect(via({ title: 'T', text: 'words', attachments: [picture('a'), picture('b')] }, 'reddit')).toEqual([])
    // What the platform itself takes still holds: a picture is required on Instagram, none on YouTube, at most 4 on X.
    expect(via({ text: 'words' }, 'instagram').join(' ')).toMatch(/needs a picture/)
    expect(via({ text: 'words', attachments: [picture('a')] }, 'tiktok').join(' ')).toMatch(/takes no pictures/)
    expect(via({ text: 'words', attachments: ['a', 'b', 'c', 'd', 'e'].map(picture) }, 'x').join(' ')).toMatch(/at most 4/)
    // And what Reddit's publisher asks of any post: a title, a link or a text.
    expect(via({ title: null, text: 'words', attachments: [picture('a')] }, 'reddit').join(' ')).toMatch(/needs a title/)
  })
  it('says what the Reddit publisher refuses before it is approved: no title, a link with text, a link that is not a web address', () => {
    expect(sent({ title: null, text: 'words' }, 'reddit').join(' ')).toMatch(/needs a title/)
    expect(sent({ title: 'T', text: 'words', link: 'https://example.org' }, 'reddit').join(' ')).toMatch(/a link or a text, not both/)
    expect(sent({ title: 'T', text: '', link: 'ftp://example.org' }, 'reddit').join(' ')).toMatch(/must start with http/)
    expect(sent({ title: 'T', text: '', link: 'https://example.org' }, 'reddit')).toEqual([])
    expect(sent({ title: 'T', text: 'words' }, 'reddit')).toEqual([])
  })

  it('has nothing to say about a post without pictures that the platform can show', () => {
    expect(sent({ text: 'plain words' }, 'reddit')).toEqual([])
    expect(sent({ text: 'plain words' }, 'facebook')).toEqual([])
  })
})

describe('a channel that no connector can post to (DEC-035): the AI browser is its only way', () => {
  const via = (content: Partial<PostContent>, platform: string, ways: SendWays) => sendProblems(platform, renderForPlatform(post(content), platform), ways).join(' ')

  it('lets a picture go to Instagram, Facebook and Threads once the AI browser may carry the send, with no word about a switch in the settings', () => {
    for (const platform of ['instagram', 'facebook', 'threads']) {
      expect(via({ text: 'words', attachments: [picture('a')] }, platform, { aiBrowser: true, noConnector: true }), platform).toBe('')
    }
  })

  it('says the engine is the problem, whatever the post holds, and keeps the way out in the words: Claude Code, or by hand', () => {
    const engineProblem = 'Codex cannot be held to the browser tools alone. Choose Claude Code in Settings (AI engine), or use “Copy post” and publish it by hand.'
    const ways = { aiBrowser: false, noConnector: true, engineProblem }
    expect(via({ text: 'words' }, 'facebook', ways)).toBe(engineProblem)
    expect(via({ text: 'words', attachments: [picture('a')] }, 'instagram', ways)).toBe(engineProblem) // said once
  })

  it('says an automatic send is not carried, for a post with words alone too: nothing else can carry it', () => {
    const away = { aiBrowser: false, noConnector: true, unattended: true }
    expect(via({ text: 'words' }, 'facebook', away)).toMatch(/automatic send.*press Send on it/)
    expect(via({ text: 'words', attachments: [picture('a')] }, 'instagram', away).match(/This is an automatic send/g)).toHaveLength(1)
  })

  it('says, without a switch to offer, that the AI browser is not in this build', () => {
    const text = via({ text: 'words', attachments: [picture('a')] }, 'instagram', { aiBrowser: false, noConnector: true })
    expect(text).toMatch(/only through the AI browser.*not available in this build.*Copy post/)
    expect(text).not.toMatch(/choose it in the settings/i)
    // a post with words alone is not stopped by it: this build's connector is asked as before
    expect(via({ text: 'words' }, 'facebook', { aiBrowser: false, noConnector: true })).toBe('')
  })

  it('keeps the way out for Reddit: the words without the picture', () => {
    expect(via({ title: 'T', text: 'words', attachments: [picture('a')] }, 'reddit', { aiBrowser: false })).toMatch(/or post the words without the picture\.$/)
  })

  it('does not change what a channel the app reads is told', () => {
    expect(via({ text: 'x', attachments: [picture('a')] }, 'instagram', { aiBrowser: false })).toMatch(/choose it in the settings/)
    expect(via({ title: 'T', text: 'words', attachments: [picture('a')] }, 'reddit', { aiBrowser: false })).toMatch(/Choose the AI browser in the settings/)
  })
})

describe('a quick post (DEC-046): a caption sent as it is written, judged whole by the platform', () => {
  const quick = (over: Partial<PostContent> = {}): PostContent => ({ title: null, text: 'A caption', link: null, attachments: [picture('a')], markup: 'legacy', postType: 'quick', ...over })

  it('is judged by the application, as a post written in the editor is; an older draft and an article of the legacy kind are not', () => {
    expect(judgedForFit(quick())).toBe(true)
    expect(judgedForFit(post())).toBe(true)
    expect(judgedForFit(post({ markup: 'legacy' }))).toBe(false)
    expect(judgedForFit(post({ markup: 'legacy', postType: 'article' }))).toBe(false)
  })

  it('keeps the caption exactly: no mark of Markdown is read, no mark is removed, nothing is trimmed away inside', () => {
    const caption = '# not a heading\n**not bold** and _not italic_, #tag @name 5*3=15 [not](a link)\n\n- not a list'
    const rendered = renderForPlatform(quick({ text: caption }), 'instagram')
    expect(rendered.text).toBe(caption)
    expect(rendered.notes).toEqual([])
    expect(rendered.title).toBeNull()
    expect(rendered.problems).toEqual([])
  })

  it('counts the limit on the caption as it is written, by character: 2,200 on Instagram, 500 on Threads', () => {
    expect(renderForPlatform(quick({ text: 'a'.repeat(2200) }), 'instagram').problems).toEqual([])
    expect(renderForPlatform(quick({ text: 'a'.repeat(2201) }), 'instagram').problems).toEqual(['The text is 2201 characters; Instagram allows 2200.'])
    expect(renderForPlatform(quick({ text: '🙂'.repeat(500) }), 'threads').problems).toEqual([])
    expect(renderForPlatform(quick({ text: '🙂'.repeat(501) }), 'threads').problems).toEqual(['The text is 501 characters; Threads allows 500.'])
    // the same words as a legacy draft that is NOT a quick post are not judged (its connector decides), as before
    expect(renderForPlatform(quick({ text: 'a'.repeat(2201), postType: undefined }), 'instagram').problems).toEqual([])
  })

  it('counts a link that goes into the text (Threads, Facebook) and the "Link in bio" line that replaces the one Instagram cannot show', () => {
    const link = 'https://natalmystic.com'
    expect(renderForPlatform(quick({ text: 'x'.repeat(480), link }), 'threads').problems).toEqual(['The text is 505 characters; Threads allows 500.'])
    expect(renderForPlatform(quick({ text: 'x'.repeat(480), link }), 'threads').text).toBe(`${'x'.repeat(480)}\n\n${link}`)
    expect(renderForPlatform(quick({ text: 'x'.repeat(2185), link }), 'instagram').problems).toEqual([])
    expect(renderForPlatform(quick({ text: 'x'.repeat(2185), link }), 'instagram').text).toBe(`${'x'.repeat(2185)}\n\nLink in bio`)
    expect(renderForPlatform(quick({ text: 'x'.repeat(2200), link }), 'instagram').problems).toEqual(['The text is 2213 characters; Instagram allows 2200.'])
    expect(renderForPlatform(quick({ text: 'x'.repeat(2200), link }), 'instagram').link).toBeNull()
  })

  it('says Instagram needs a picture or a video, and that a platform takes at most so many', () => {
    expect(renderForPlatform(quick({ attachments: [] }), 'instagram').problems).toEqual(['Instagram needs a picture or a video: add one.'])
    expect(renderForPlatform(quick({ attachments: [] }), 'threads').problems).toEqual([])
    expect(renderForPlatform(quick({ attachments: Array.from({ length: 11 }, (_, i) => picture(`p${i}`)) }), 'instagram').problems).toEqual(['Instagram takes at most 10 pictures; this post has 11.'])
  })

  it('a picture alone is a post, and a post with nothing in it is not', () => {
    expect(renderForPlatform(quick({ text: '' }), 'instagram').problems).toEqual([])
    expect(renderForPlatform(quick({ text: '', attachments: [] }), 'threads').problems).toEqual(['There is nothing to post: no words, no picture and no video.'])
  })

  it('goes through sendProblems like a post of the editor: the way that carries the picture is said too', () => {
    const rendered = renderForPlatform(quick(), 'instagram')
    expect(sendProblems('instagram', rendered, { aiBrowser: true, noConnector: true })).toEqual([])
    expect(sendProblems('instagram', rendered, { aiBrowser: false, noConnector: true })).toEqual([expect.stringMatching(/only through the AI browser/)])
    expect(sendProblems('instagram', rendered, { aiBrowser: false })).toEqual([expect.stringMatching(/only through the AI browser/)])
  })

  it('reads the same caption the same way for every platform of the composer: one function, no kind guessed from an empty title', () => {
    for (const platform of ['instagram', 'threads', 'facebook']) {
      const asQuick = renderForPlatform(quick({ text: 'Same words #tag' }), platform)
      expect(asQuick.text).toBe('Same words #tag')
      expect(asQuick.title).toBeNull()
      // a markdown post with no title, which is NOT a quick post, is read by the Markdown rules (marks removed): the kind is the field, not the title
      expect(renderForPlatform(post({ title: null, text: '**Same** words' }), platform).text).toBe('Same words')
      expect(renderForPlatform(quick({ text: '**Same** words' }), platform).text).toBe('**Same** words')
    }
  })
})

describe('a video in a post', () => {
  const video = (id: string, mime = 'video/mp4'): Attachment => ({ name: `${id}.mp4`, path: `/data/media/${id}.mp4`, mime, sha256: id.repeat(8), mediaId: id })
  const problems = (platform: string, over: Partial<PostContent>): string[] => renderForPlatform(post({ title: null, ...over }), platform).problems

  it('does not call a picture or a video in the text "formatting" on a platform that shows none', () => {
    const only = renderForPlatform(post({ title: null, text: 'Look.\n\n![clip](media:b)', attachments: [video('b')] }), 'telegram')
    expect(only.notes.join(' ')).not.toMatch(/shows no formatting/)
    const marked = renderForPlatform(post({ title: null, text: '**Look.**\n\n![clip](media:b)', attachments: [video('b')] }), 'telegram')
    expect(marked.notes.join(' ')).toMatch(/shows no formatting/)
  })

  it('says "the video" where a platform takes it beside the text, not "the pictures"', () => {
    const rendered = renderForPlatform(post({ title: null, text: 'Watch.\n\n![clip](media:b)', attachments: [video('b')] }), 'x')
    expect(rendered.notes.join(' ')).toMatch(/takes the video beside the text.*it is shown after the text/)
    expect(rendered.notes.join(' ')).not.toMatch(/pictures/)
  })

  it('counts pictures and videos apart', () => {
    expect(kindsOf([picture('a'), video('b'), video('c', 'video/webm')])).toEqual({ pictures: 1, videos: 2 })
    expect(kindsOf([])).toEqual({ pictures: 0, videos: 0 })
  })

  it('takes one video where videos are taken, and does not call it a picture', () => {
    for (const platform of ['reddit', 'facebook', 'threads', 'x', 'linkedin', 'telegram', 'pinterest']) {
      expect(problems(platform, { title: 'T', attachments: [video('a')] }), platform).toEqual([])
    }
    // A video stands in for the picture Instagram needs.
    expect(problems('instagram', { attachments: [video('a')] })).toEqual([])
    // The same post with no attachment says what is missing, and now names the video too.
    expect(problems('instagram', {})).toEqual(['Instagram needs a picture or a video: add one.'])
  })

  it('refuses more than one video, and a video mixed with pictures', () => {
    expect(problems('threads', { attachments: [video('a'), video('b')] })).toEqual(['Threads takes one video with a post; this post has 2.'])
    expect(problems('threads', { attachments: [video('a'), picture('b')] })).toEqual(['Threads takes a video or pictures with a post, not both: take one kind out.'])
  })

  it('needs a video where the platform is about video, and takes no picture there', () => {
    expect(problems('tiktok', {})).toEqual(['TikTok needs a video: add one.'])
    expect(problems('youtube', { title: 'T', attachments: [video('a')] })).toEqual([])
    expect(problems('tiktok', { attachments: [picture('a')] })).toEqual(['TikTok takes no pictures with a post.', 'TikTok needs a video: add one.'])
  })

  it('does not change what a picture post is told: the picture rules are as they were', () => {
    expect(problems('x', { attachments: [picture('a'), picture('b'), picture('c'), picture('d'), picture('e')] })).toEqual(['X takes at most 4 pictures; this post has 5.'])
    expect(problems('pinterest', { title: 'T', attachments: [picture('a')] })).toEqual([])
    expect(problems('facebook', { attachments: [picture('a')] })).toEqual([])
  })

  it('says a video goes only through the AI browser, on every platform, Reddit included', () => {
    for (const platform of ['reddit', 'facebook', 'x']) {
      const rendered = renderForPlatform(post({ title: 'T', text: '', attachments: [video('a')] }), platform)
      expect(sendProblems(platform, rendered, { aiBrowser: false }).join(' '), platform).toMatch(/Videos go to .* only through the AI browser/)
      expect(sendProblems(platform, rendered, { aiBrowser: true }).filter((p) => /Videos go|takes one picture/.test(p)), platform).toEqual([])
    }
    // A picture is told as before.
    const picturePost = renderForPlatform(post({ title: 'T', text: 'words', attachments: [picture('a')] }), 'facebook')
    expect(sendProblems('facebook', picturePost, { aiBrowser: false }).join(' ')).toMatch(/Pictures go to Facebook only through the AI browser/)
  })
})
