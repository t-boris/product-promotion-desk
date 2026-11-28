// Unit tests for IMAP server error extraction (replacing imapflow's generic "Command failed" with real server diagnostics).

import { describe, expect, it } from 'vitest'
import { describeImapError } from './mail-client'

const GMAIL = { host: 'imap.gmail.com', port: 993, user: 'natamysti@gmail.com' }
const FASTMAIL = { host: 'imap.fastmail.com', port: 993, user: 'owner@fastmail.com' }

describe('describeImapError', () => {
  it('surfaces Gmail invalid credentials responseText instead of generic Command failed', () => {
    const err = Object.assign(new Error('Command failed'), {
      authenticationFailed: true,
      serverResponseCode: 'AUTHENTICATIONFAILED',
      responseText: '[AUTHENTICATIONFAILED] Invalid credentials (Failure)'
    })
    const out = describeImapError(err, GMAIL)
    expect(out).not.toBe('Command failed')
    expect(out).toContain('Invalid credentials (Failure)')
    expect(out).toContain('natamysti@gmail.com')
    expect(out).toMatch(/16-character App Password/i)
  })

  it('surfaces Gmail Application-specific password required alert', () => {
    const err = Object.assign(new Error('Command failed'), {
      authenticationFailed: true,
      serverResponseCode: 'ALERT',
      responseText: '[ALERT] Application-specific password required: https://support.google.com/accounts/answer/185833 (Failure)'
    })
    const out = describeImapError(err, GMAIL)
    expect(out).toContain('Application-specific password required')
    expect(out).toContain('2-Step Verification')
  })

  it('surfaces Google WEBALERT / browser login required error', () => {
    const err = Object.assign(new Error('Command failed'), {
      authenticationFailed: true,
      serverResponseCode: 'WEBALERT',
      responseText: '[ALERT] Please log in via your web browser: https://support.google.com/mail/accounts/answer/78754 (Failure)'
    })
    const out = describeImapError(err, GMAIL)
    expect(out).toContain('Please log in via your web browser')
    expect(out).toContain('Chrome')
  })

  it('surfaces IMAP disabled alert', () => {
    const err = Object.assign(new Error('Command failed'), {
      serverResponseCode: 'ALERT',
      responseText: '[ALERT] IMAP access is disabled for your domain.'
    })
    const out = describeImapError(err, GMAIL)
    expect(out).toContain('IMAP access is disabled')
    expect(out).toContain('Forwarding and POP/IMAP')
  })

  it('uses string err.response when responseText is absent and handles non-Gmail hosts', () => {
    const err = Object.assign(new Error('Command failed'), {
      authenticationFailed: true,
      response: 'NO Authentication failed'
    })
    const out = describeImapError(err, FASTMAIL)
    expect(out).toContain('NO Authentication failed')
    expect(out).toContain('imap.fastmail.com')
  })

  it('formats network errors clearly', () => {
    expect(describeImapError(Object.assign(new Error('getaddrinfo ENOTFOUND'), { code: 'ENOTFOUND' }), FASTMAIL)).toContain('Could not find IMAP server')
    expect(describeImapError(Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' }), FASTMAIL)).toContain('Connection refused')
    expect(describeImapError(Object.assign(new Error('Connection timeout'), { code: 'ETIMEDOUT' }), FASTMAIL)).toContain('Timed out')
  })

  it('never returns bare Command failed when responseText is provided for arbitrary IMAP commands', () => {
    const err = Object.assign(new Error('Command failed'), {
      serverResponseCode: 'NONEXISTENT',
      responseText: 'Unknown Mailbox: INBOX (Failure)'
    })
    const out = describeImapError(err, GMAIL)
    expect(out).toContain('Unknown Mailbox: INBOX (Failure)')
    expect(out).toContain('[NONEXISTENT]')
  })
})
