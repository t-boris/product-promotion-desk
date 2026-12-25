import { createHash } from 'node:crypto'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { ControlledSession } from '../../core/browser-session'
import { makeTestCore } from '../../core/testing/fakes'
import { TicketError } from '../../core/ports'
import { authIssueOf, CaptchaRequiredError, LoginRequiredError } from '../errors'
import { commentThing, listing, routeHealthyReddit, seedChannel, threadJson } from '../test-helpers'
import { SEL } from './selectors'
import { connector, THREAD_URL, setup, replyRequest, postRequest, armReply, armPost } from './publish-fixture'

describe('Reddit publishing: authorization', () => {
  it('refuses without any ticket and touches nothing', async () => {
    const h = setup()
    await expect(connector.publish(h.ctx, undefined as never, replyRequest())).rejects.toBeInstanceOf(TicketError)
    expect(h.page.log).toEqual([])
  })

  it('refuses a ticket issued for another destination', async () => {
    const h = setup()
    const ticket = h.ticketFor('https://www.reddit.com/r/test/comments/other/post/')
    await expect(connector.publish(h.ctx, ticket, replyRequest())).rejects.toThrow(/destination/)
    expect(h.page.writes).toEqual([])
  })

  it('refuses a forged ticket', async () => {
    const h = setup()
    const forged = { ...h.ticketFor(THREAD_URL), signature: '00'.repeat(32) }
    await expect(connector.publish(h.ctx, forged, replyRequest())).rejects.toBeInstanceOf(TicketError)
  })

  it('refuses an expired ticket', async () => {
    const h = setup()
    const ticket = h.ticketFor(THREAD_URL)
    h.clock.advance(10 * 60 * 1000)
    await expect(connector.publish(h.ctx, ticket, replyRequest())).rejects.toThrow(/expired/)
  })

  it('does not publish while the user holds the browser, and reports a definite failure', async () => {
    const h = setup()
    armReply(h)
    h.ctx.session.takeControl()
    const outcome = await connector.publish(h.ctx, h.ticketFor(THREAD_URL), replyRequest())
    expect(outcome.status).toBe('failed')
    expect(h.page.writes).toEqual([])
  })

  it('stops with a definite failure if the user takes over before the submit click', async () => {
    const h = setup()
    armReply(h)
    h.page.waitForSelector = async (selector: string) => {
      if (selector.includes('textarea')) h.ctx.session.takeControl()
      return true
    }
    const outcome = await connector.publish(h.ctx, h.ticketFor(THREAD_URL), replyRequest())
    expect(outcome.status).toBe('failed')
    expect(h.page.log.some((l) => l.startsWith('click form[id^="form-t1_c1"] button.save'))).toBe(false)
  })
})

describe('Reddit publishing: the owner\'s windows share the session (DEC-038)', () => {
  it('opening a window that signs nothing in or out does not stop a send', async () => {
    const h = setup()
    armReply(h)
    // The owner browses (an address that is not a sign-in page says nothing to the session): the send goes through as before.
    const outcome = await connector.publish(h.ctx, h.ticketFor(THREAD_URL), replyRequest())
    expect(outcome.status).toBe('confirmed')
  })

  it('ends as a definite failure, with no submit click, when the owner used a sign-out page of the account while the form was being filled', async () => {
    const h = setup()
    armReply(h)
    h.page.waitForSelector = async (selector: string) => {
      if (selector.includes('textarea')) (h.ctx.session as ControlledSession).noteIdentityActivity()
      return true
    }
    const outcome = await connector.publish(h.ctx, h.ticketFor(THREAD_URL), replyRequest())
    expect(outcome).toMatchObject({ status: 'failed', error: expect.stringMatching(/sign-in may have changed/) })
    expect(h.page.log.some((l) => l.startsWith('click form[id^="form-t1_c1"] button.save'))).toBe(false)
  })
})

describe('Reddit publishing: a sign-out page used in the owner\'s window right before the submit click (DEC-038)', () => {
  it('is still a definite failure: the refused click did not happen, so the text is not on the site, even though the submit step was reached', async () => {
    const h = setup()
    armReply(h)
    const fill = h.page.fill.bind(h.page)
    h.page.fill = async (selector: string, text: string) => {
      await fill(selector, text)
      ;(h.ctx.session as ControlledSession).noteIdentityActivity()
    }
    const outcome = await connector.publish(h.ctx, h.ticketFor(THREAD_URL), replyRequest())
    expect(outcome).toMatchObject({ status: 'failed', error: expect.stringMatching(/sign-in may have changed/) })
    expect(h.page.log.some((l) => l.startsWith('click form[id^="form-t1_c1"] button.save'))).toBe(false)
  })
})

describe('Reddit publishing: replies', () => {
  it('sends a reply through the form and confirms it by reading it back', async () => {
    const h = setup()
    armReply(h)
    const outcome = await connector.publish(h.ctx, h.ticketFor(THREAD_URL), replyRequest())
    expect(outcome).toEqual({ status: 'confirmed', url: 'https://www.reddit.com/r/test/comments/p1/post/new1/', externalId: 't1_new1' })
    expect(h.page.writes.map((w) => w.split(' ')[0])).toEqual(['click', 'fill', 'click'])
    expect(h.page.writes[1]).toContain('Thanks for the question!')
  })

  it('replies to a post (top-level comment) without clicking a reply link', async () => {
    const h = setup()
    h.page.selectors.add('div.thing[data-fullname="t3_p1"]').add(SEL.replyText('t3_p1'))
    h.page.postedReply = { fullname: 't1_top1', permalink: '/x' }
    h.page.route('/api/info.json?id=t1_top1', listing([commentThing({ id: 'top1', author: 'natal_bot', parent: 't3_p1', body: 'Top-level answer' })]))
    const request = replyRequest({ parentExternalId: 't3_p1', text: 'Top-level answer', destination: 'https://www.reddit.com/r/test/comments/p1/post/' })
    const outcome = await connector.publish(h.ctx, h.ticketFor(request.destination), request)
    expect(outcome.status).toBe('confirmed')
    expect(h.page.writes.map((w) => w.split(' ')[0])).toEqual(['fill', 'click'])
  })

  it('rejects before submitting when the thread is locked', async () => {
    const h = setup()
    armReply(h)
    h.page.route('/r/test/comments/p1.json', threadJson({ id: 'p1', locked: true }, [commentThing({ id: 'c1' })]))
    const outcome = await connector.publish(h.ctx, h.ticketFor(THREAD_URL), replyRequest())
    expect(outcome).toMatchObject({ status: 'failed', error: expect.stringMatching(/locked/) })
    expect(h.page.writes).toEqual([])
  })

  it('rejects before submitting when the answered comment no longer exists', async () => {
    const h = setup()
    armReply(h)
    h.page.route('/r/test/comments/p1.json', threadJson({ id: 'p1' }, [commentThing({ id: 'other' })]))
    const outcome = await connector.publish(h.ctx, h.ticketFor(THREAD_URL), replyRequest())
    expect(outcome).toMatchObject({ status: 'failed', error: expect.stringMatching(/no longer exists/) })
    expect(h.page.writes).toEqual([])
  })

  it('maps a rate-limit message shown by the form to a definite failure', async () => {
    const h = setup()
    armReply(h)
    h.page.postedReply = null
    h.page.formErrors = ['you are doing that too much. try again in 9 minutes.']
    const outcome = await connector.publish(h.ctx, h.ticketFor(THREAD_URL), replyRequest())
    expect(outcome).toMatchObject({ status: 'failed', error: expect.stringMatching(/too much/) })
  })

  it('reports unknown when the reply never shows up after the save click', async () => {
    const h = setup()
    armReply(h)
    h.page.postedReply = null
    const outcome = await connector.publish(h.ctx, h.ticketFor(THREAD_URL), replyRequest())
    expect(outcome.status).toBe('unknown')
  })

  it('reports unknown (not failed) when something breaks after the save click', async () => {
    const h = setup()
    armReply(h)
    h.page.failOnSubmitClick = new Error('webContents destroyed')
    const outcome = await connector.publish(h.ctx, h.ticketFor(THREAD_URL), replyRequest())
    expect(outcome).toMatchObject({ status: 'unknown', error: expect.stringMatching(/destroyed/) })
  })

  it('reports unknown when the reply appears but cannot be read back from Reddit', async () => {
    const h = setup()
    armReply(h)
    h.page.route('/api/info.json?id=t1_new1', {}, 500)
    expect((await connector.publish(h.ctx, h.ticketFor(THREAD_URL), replyRequest())).status).toBe('unknown')
  })

  it('does not confirm a comment whose text differs from what was sent', async () => {
    const h = setup()
    armReply(h)
    h.page.route('/api/info.json?id=t1_new1', listing([commentThing({ id: 'new1', author: 'natal_bot', parent: 't1_c1', body: 'something else entirely' })]))
    expect((await connector.publish(h.ctx, h.ticketFor(THREAD_URL), replyRequest())).status).toBe('unknown')
  })

  it('does not confirm a comment written by another account', async () => {
    const h = setup()
    armReply(h)
    h.page.route('/api/info.json?id=t1_new1', listing([commentThing({ id: 'new1', author: 'someone_else', parent: 't1_c1', body: 'Thanks for the question!' })]))
    expect((await connector.publish(h.ctx, h.ticketFor(THREAD_URL), replyRequest())).status).toBe('unknown')
  })

  it('refuses when the signed-in account is not the configured one', async () => {
    const h = setup()
    armReply(h)
    h.page.route('/api/me.json', { name: 'another_user' })
    const outcome = await connector.publish(h.ctx, h.ticketFor(THREAD_URL), replyRequest())
    expect(outcome).toMatchObject({ status: 'failed', error: expect.stringMatching(/another_user/) })
    expect(h.page.writes).toEqual([])
  })

  it('refuses while the identity of the account is not confirmed yet, instead of sending as whoever is signed in', async () => {
    const t = makeTestCore({ connectors: [connector] })
    const seeded = seedChannel(t, { identity: null })
    routeHealthyReddit(seeded.page)
    const ticket = t.core.tickets.issue({ actionId: 'act-1', contentHash: 'hash', accountId: seeded.accountId, destination: THREAD_URL })
    const outcome = await connector.publish(seeded.ctx, ticket, replyRequest())
    expect(outcome).toMatchObject({ status: 'failed', error: expect.stringMatching(/identity/) })
    expect(seeded.page.writes).toEqual([])
  })

  it.each([
    ['a destination in another community', replyRequest({ destination: 'https://www.reddit.com/r/other/comments/p1/post/' })],
    ['a missing parent id', replyRequest({ parentExternalId: null })],
    ['an empty text', replyRequest({ text: '   ' })],
    ['a malformed parent id', replyRequest({ parentExternalId: 'c1; drop' })]
  ])('rejects %s before touching the page', async (_label, request) => {
    const h = setup()
    const outcome = await connector.publish(h.ctx, h.ticketFor(request.destination), request)
    expect(outcome.status).toBe('failed')
    expect(h.page.log).toEqual([])
  })
})

describe('Reddit publishing: posts', () => {
  it('submits a text post and confirms it from the permalink read back', async () => {
    const h = setup()
    armPost(h)
    const outcome = await connector.publish(h.ctx, h.ticketFor(postRequest().destination), postRequest())
    expect(outcome).toEqual({ status: 'confirmed', url: 'https://www.reddit.com/r/test/comments/n1/post/', externalId: 't3_n1' })
    expect(h.page.writes.map((w) => w.split(' ')[0])).toEqual(['fill', 'fill', 'click'])
    expect(h.page.log).toContain('goto https://old.reddit.com/r/test/submit?selftext=true')
  })

  it('submits a link post through the link field and not the text field', async () => {
    const h = setup()
    armPost(h)
    const request = postRequest({ text: '', link: 'https://example.com/natal' })
    expect((await connector.publish(h.ctx, h.ticketFor(request.destination), request)).status).toBe('confirmed')
    expect(h.page.writes.some((w) => w.includes('input[name="url"]') && w.includes('https://example.com/natal'))).toBe(true)
    expect(h.page.log).toContain('goto https://old.reddit.com/r/test/submit')
  })

  it('does not confirm when Reddit shows a different post than the one that was sent', async () => {
    const h = setup()
    armPost(h, { title: 'Totally different title' })
    expect((await connector.publish(h.ctx, h.ticketFor(postRequest().destination), postRequest())).status).toBe('unknown')
  })

  it('maps a validation error to a definite failure', async () => {
    const h = setup()
    h.page.formErrors = ['this community requires a flair']
    const outcome = await connector.publish(h.ctx, h.ticketFor(postRequest().destination), postRequest())
    expect(outcome).toMatchObject({ status: 'failed', error: expect.stringMatching(/flair/) })
  })

  it('fails safely before typing when the submit form is not found', async () => {
    const h = setup()
    h.page.selectors = new Set()
    const outcome = await connector.publish(h.ctx, h.ticketFor(postRequest().destination), postRequest())
    expect(outcome.status).toBe('failed')
    expect(h.page.writes).toEqual([])
  })

  it.each([
    ['no title', postRequest({ title: ' ' })],
    ['link and text together', postRequest({ link: 'https://example.com' })],
    ['a non-http link', postRequest({ text: '', link: 'javascript:alert(1)' })],
    ['two images', postRequest({ text: '', attachments: [{ name: 'a.png', path: '/x/a.png', mime: 'image/png', sha256: 'aa' }, { name: 'b.png', path: '/x/b.png', mime: 'image/png', sha256: 'bb' }] })]
  ])('rejects %s', async (_label, request) => {
    const h = setup()
    const outcome = await connector.publish(h.ctx, h.ticketFor(request.destination), request)
    expect(outcome.status).toBe('failed')
    expect(h.page.log).toEqual([])
  })
})

describe('Reddit publishing: images', () => {
  function writeImage(content: string) {
    const path = join(mkdtempSync(join(tmpdir(), 'ppd-img-')), 'chart.png')
    writeFileSync(path, content)
    return { name: 'chart.png', path, mime: 'image/png', sha256: createHash('sha256').update(content).digest('hex') }
  }

  it('uploads the approved file through the file input and confirms the post', async () => {
    const h = setup()
    armPost(h)
    h.page.selectors.add(SEL.imageFile)
    const attachment = writeImage('png-bytes')
    const request = postRequest({ text: '', attachments: [attachment] })
    const outcome = await connector.publish(h.ctx, h.ticketFor(request.destination), request)
    expect(outcome.status).toBe('confirmed')
    expect(h.page.writes[0]).toBe(`upload ${SEL.imageFile} ${attachment.path}`)
  })

  it('refuses a file that changed after approval', async () => {
    const h = setup()
    armPost(h)
    h.page.selectors.add(SEL.imageFile)
    const attachment = { ...writeImage('png-bytes'), sha256: 'f'.repeat(64) }
    const request = postRequest({ text: '', attachments: [attachment] })
    const outcome = await connector.publish(h.ctx, h.ticketFor(request.destination), request)
    expect(outcome).toMatchObject({ status: 'failed', error: expect.stringMatching(/changed after/) })
    expect(h.page.writes).toEqual([])
  })

  it('refuses a missing file and a non-image', async () => {
    const h = setup()
    const missing = { name: 'x.png', path: '/definitely/not/here.png', mime: 'image/png', sha256: 'aa' }
    expect((await connector.publish(h.ctx, h.ticketFor(postRequest().destination), postRequest({ text: '', attachments: [missing] }))).status).toBe('failed')
    const notImage = { ...writeImage('x'), mime: 'application/pdf' }
    expect((await connector.publish(h.ctx, h.ticketFor(postRequest().destination), postRequest({ text: '', attachments: [notImage] }))).status).toBe('failed')
    expect(h.page.writes).toEqual([])
  })
})

describe('Reddit publishing: not signed in and CAPTCHA', () => {
  it('reports a signed-out account as a recognizable sign-in problem before any write', async () => {
    const h = setup()
    armReply(h)
    h.page.route('/api/me.json', { message: 'Forbidden', error: 403 }, 403)
    const outcome = await connector.publish(h.ctx, h.ticketFor(THREAD_URL), replyRequest())
    expect(outcome.status).toBe('failed')
    expect(authIssueOf(outcome.status === 'failed' ? outcome.error : '')).toBe('login')
    expect(h.page.writes).toEqual([])
  })

  it('reports a CAPTCHA wall as a recognizable CAPTCHA problem before any write', async () => {
    const h = setup()
    armReply(h)
    h.page.gate = { captcha: true, blocked: false, title: 'Prove your humanity' }
    const outcome = await connector.publish(h.ctx, h.ticketFor(THREAD_URL), replyRequest())
    expect(outcome.status).toBe('failed')
    expect(authIssueOf(outcome.status === 'failed' ? outcome.error : '')).toBe('captcha')
    expect(h.page.writes).toEqual([])
  })

  it('classifies a CAPTCHA demanded by the form after typing as a CAPTCHA problem, still a definite failure', async () => {
    const h = setup()
    armPost(h)
    h.page.afterSubmitUrl = null
    h.page.formErrors = ['please fill out the CAPTCHA']
    const outcome = await connector.publish(h.ctx, h.ticketFor(postRequest().destination), postRequest())
    expect(outcome.status).toBe('failed')
    expect(authIssueOf(outcome.status === 'failed' ? outcome.error : '')).toBe('captcha')
  })

  it('has stable error classes the flow worker can recognize by name', () => {
    expect(new LoginRequiredError('x').name).toBe('LoginRequiredError')
    expect(new CaptchaRequiredError('x').name).toBe('CaptchaRequiredError')
    expect(authIssueOf(new LoginRequiredError('x'))).toBe('login')
    expect(authIssueOf(Object.assign(new Error('boom'), { name: 'CaptchaRequiredError' }))).toBe('captcha')
    expect(authIssueOf(new Error('rate limited'))).toBeNull()
  })
})
