// The working mailbox against a small IMAP server that speaks as Gmail does: what goes over the wire, and what never does.
import { createServer, type Server, type Socket } from 'node:net'
import type { AddressInfo } from 'node:net'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { draftSource, GmailOutreachMail, headerWords, headersOf, mailError, wordParts } from './outreach-mail'

const ME = 'me@studio.test', PASS = 'abcdefghijklmnop'
interface Mail { uid: number; from: string; to: string; subject: string; id: string; thread: string; headers: string; body: string; report?: boolean }
const FOLDERS: [string, string][] = [['INBOX', ''], ['[Gmail]/Sent Mail', '\\Sent'], ['[Gmail]/Drafts', '\\Drafts'], ['[Gmail]/All Mail', '\\All'], ['[Gmail]/Spam', '\\Junk'], ['[Gmail]/Trash', '\\Trash']]
let server: Server, sockets: Socket[], said: string[], appended: string[], boxes: Record<string, Mail[]>, refuse: boolean, folders: [string, string][]

const literal = (text: string): string => `{${Buffer.byteLength(text)}}\r\n${text}`
const quoted = (text: string): string => `"${text}"`
const person = (address: string): string => { const [name, host] = address.split('@'); return `((NIL NIL ${quoted(name!)} ${quoted(host!)}))` }

function answer(socket: Socket): void {
  let buffer = '', box = '', wait: { size: number; line: string } | null = null
  const send = (text: string): void => void socket.write(text + '\r\n')
  const run = (line: string, body = ''): void => {
    said.push(line.replace(PASS, '***'))
    const [tag, first = '', second = ''] = line.split(' '), verb = (first.toUpperCase() === 'UID' ? second : first).toUpperCase()
    const ok = (more = ''): void => send(`${tag} OK ${more}done`)
    if (verb === 'CAPABILITY') { send('* CAPABILITY IMAP4rev1 X-GM-EXT-1 UIDPLUS MOVE SPECIAL-USE'); ok() }
    else if (verb === 'LOGIN') { if (refuse) send(`${tag} NO [AUTHENTICATIONFAILED] Invalid credentials (Failure)`); else ok('[CAPABILITY IMAP4rev1 X-GM-EXT-1 UIDPLUS MOVE SPECIAL-USE] ') }
    else if (verb === 'LIST') { if (line.endsWith('""')) send('* LIST (\\Noselect) "/" "/"'); else for (const [path, use] of folders) send(`* LIST (\\HasNoChildren${use ? ` ${use}` : ''}) "/" ${quoted(path)}`); ok() }
    else if (verb === 'SELECT' || verb === 'EXAMINE') {
      box = line.slice(line.indexOf(' ', line.indexOf(' ') + 1) + 1).replace(/"/g, '')
      send('* FLAGS (\\Seen \\Draft)'); send('* OK [PERMANENTFLAGS (\\Seen \\Draft)] ok'); send(`* ${(boxes[box] ?? []).length} EXISTS`); send('* OK [UIDVALIDITY 1] ok'); send('* OK [UIDNEXT 100] ok'); ok(verb === 'EXAMINE' ? '[READ-ONLY] ' : '[READ-WRITE] ')
    } else if (verb === 'SEARCH') { send(`* SEARCH ${(boxes[box] ?? []).map((m) => m.uid).join(' ')}`); ok() }
    else if (verb === 'FETCH') {
      const wanted = line.split(' ')[3]!.split(',').map(Number)
      for (const [i, m] of (boxes[box] ?? []).entries()) {
        if (!wanted.includes(m.uid)) continue
        const parts = [`UID ${m.uid}`]
        if (line.includes('ENVELOPE')) parts.push(`ENVELOPE ("Thu, 24 Dec 2026 17:32:00 +0000" ${quoted(m.subject)} ${person(m.from)} ${person(m.from)} ${person(m.from)} ${person(m.to)} NIL NIL NIL ${quoted(m.id)})`)
        if (line.includes('INTERNALDATE')) parts.push('INTERNALDATE "24-Dec-2026 17:32:00 +0000"')
        if (line.includes('X-GM-THRID')) parts.push(`X-GM-THRID ${m.thread}`)
        if (line.includes('X-GM-MSGID')) parts.push(`X-GM-MSGID 9${m.uid}`)
        const text = `("TEXT" "PLAIN" ("CHARSET" "UTF-8") NIL NIL "7BIT" ${Buffer.byteLength(m.body)} 3 NIL NIL NIL NIL)`
        if (line.includes('BODYSTRUCTURE')) parts.push(`BODYSTRUCTURE ${m.report ? `(${text}("MESSAGE" "DELIVERY-STATUS" NIL NIL NIL "7BIT" 20 NIL NIL NIL NIL) "REPORT" ("REPORT-TYPE" "delivery-status") NIL NIL NIL)` : `(${text}("APPLICATION" "PDF" ("NAME" "secret.pdf") NIL NIL "BASE64" 100 NIL ("ATTACHMENT" ("FILENAME" "secret.pdf")) NIL NIL) "MIXED" ("BOUNDARY" "x") NIL NIL NIL)`}`)
        for (const [whole, section] of line.matchAll(/BODY\.PEEK\[([^\]]*)\](?:<[\d.]+>)?/g)) {
          const value = section!.startsWith('HEADER.FIELDS') ? m.headers + '\r\n' : section!.endsWith('MIME') ? 'Content-Type: text/plain; charset=utf-8\r\n\r\n' : section === '2' && m.report ? 'Action: failed' : m.body
          const from = Number(/<(\d+)/.exec(whole)?.[1] ?? 0)
          parts.push(`BODY[${section}]${whole.includes('<') ? `<${from}>` : ''} ${literal(value.slice(from))}`)
        }
        send(`* ${i + 1} FETCH (${parts.join(' ')})`)
      }
      ok()
    } else if (verb === 'APPEND') { appended.push(body); ok('[APPENDUID 1 77] ') }
    else if (verb === 'MOVE') { send('* OK [COPYUID 1 5 6] moved'); send('* 1 EXPUNGE'); ok() }
    else if (verb === 'LOGOUT') { send('* BYE'); ok(); socket.end() }
    else ok()
  }
  send('* OK Gimap ready')
  socket.on('error', () => undefined)
  socket.on('data', (data) => {
    buffer += data.toString('latin1')
    for (;;) {
      if (wait) {
        if (buffer.length < wait.size + 2) return
        const body = buffer.slice(0, wait.size)
        buffer = buffer.slice(wait.size + 2)
        const { line } = wait
        wait = null
        run(line, body)
        continue
      }
      const end = buffer.indexOf('\r\n')
      if (end < 0) return
      const line = buffer.slice(0, end)
      buffer = buffer.slice(end + 2)
      const size = /\{(\d+)\+?\}$/.exec(line)
      if (size) { wait = { size: Number(size[1]), line }; if (!line.endsWith('+}')) send('+ go ahead') } else run(line)
    }
  })
}

const mail = (uid: number, more: Partial<Mail> = {}): Mail => ({ uid, from: 'anna@alpha.test', to: ME, subject: 'Re: Prototype', id: `<${uid}@alpha.test>`, thread: '1001', headers: 'In-Reply-To: <first@studio.test>\r\nReferences: <zero@studio.test>\r\n <first@studio.test>\r\n', body: 'Interesting, tell me more.\r\n', ...more })
let port: GmailOutreachMail
beforeEach(async () => {
  sockets = []; said = []; appended = []; refuse = false; folders = FOLDERS
  boxes = { '[Gmail]/All Mail': [mail(1), mail(2, { from: 'anna@notalpha.test', thread: '2002' })], '[Gmail]/Drafts': [mail(5, { from: ME, to: 'anna@alpha.test' })] }
  server = createServer((s) => { sockets.push(s); answer(s) })
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  port = new GmailOutreachMail({ host: '127.0.0.1', port: (server.address() as AddressInfo).port, secure: false })
})
afterEach(async () => { for (const s of sockets) s.destroy(); await new Promise((done) => server.close(done)) })
const login = { user: ME, password: PASS }

describe('the working mailbox over IMAP', () => {
  it('reads the thread and the words, opens folders for reading only, and never asks for an attachment', async () => {
    const [account, items] = await port.open(login, async (s) => [s.account, await s.find({ area: 'all', from: ['@alpha.test'], threads: ['1001'], text: true })] as const)
    expect(account).toBe(ME)
    // The server also gave a message of another domain that only contains the word.
    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({ uid: 1, threadId: '1001', gmailId: '91', from: 'anna@alpha.test', to: [ME], messageId: '<1@alpha.test>', inReplyTo: '<first@studio.test>', references: ['<zero@studio.test>', '<first@studio.test>'], text: 'Interesting, tell me more.' })
    const wire = said.join('\n')
    expect(wire).toMatch(/EXAMINE/)
    expect(wire).not.toMatch(/ SELECT |STORE|EXPUNGE|DELETE|BODY\[|PEEK\[2/)
  })

  it('reads the report of a mail server next to its words', async () => {
    boxes['[Gmail]/All Mail'] = [mail(3, { from: 'mailer-daemon@googlemail.com', report: true, body: 'Address not found' })]
    const [item] = await port.open(login, (s) => s.find({ area: 'all', threads: ['1001'], text: true }))
    expect(item).toMatchObject({ contentType: 'multipart/report', text: 'Address not found\n\nAction: failed' })
  })

  it('says which folders Gmail does not show, and looks for nothing when nothing is asked', async () => {
    folders = FOLDERS.filter(([, use]) => use !== '\\Junk')
    expect(await port.open(login, async (s) => [s.missing, await s.find({ area: 'all' }), await s.find({ area: 'spam', from: ['a@b.test'] })])).toEqual([['spam'], [], []])
    expect(said.join()).not.toMatch(/SEARCH/)
  })

  it('writes one draft to the drafts and moves a former one to the trash', async () => {
    await port.open(login, async (s) => {
      await s.addDraft({ messageId: '<d1@studio.test>', from: ME, fromName: 'Борис', to: 'anna@alpha.test', subject: 'Прототип', text: 'Hello,\n\nОдна строка' })
      await s.removeDraft(5)
    })
    expect(said.find((l) => l.includes('APPEND'))).toMatch(/Drafts"? \(\\Draft/)
    expect(said.find((l) => l.includes('MOVE'))).toMatch(/UID MOVE 5 .*Trash/)
    expect(appended[0]).toContain('To: <anna@alpha.test>')
    expect(Buffer.from(appended[0]!.split('\r\n\r\n')[1]!, 'base64').toString('utf8')).toBe('Hello,\r\n\r\nОдна строка')
  })

  it('tells a refused sign-in and a lost network apart, without an address in the words', async () => {
    refuse = true
    await expect(port.open(login, async () => 1)).rejects.toMatchObject({ kind: 'access', message: expect.not.stringContaining(ME) as string })
    await expect(new GmailOutreachMail({ host: '127.0.0.1', port: 1, secure: false }).open(login, async () => 1)).rejects.toMatchObject({ kind: 'network' })
    expect(mailError(new Error('Command failed for anna@alpha.test')).message).not.toContain('anna')
  })
})

describe('the letter as it is written', () => {
  const draft = { messageId: '<d@studio.test>', from: ME, fromName: 'Boris "B"', to: 'a@b.test', subject: 'Hello', text: 'x' }
  it('lets no line of a subject or a name become a header of its own', () => {
    const source = draftSource({ ...draft, subject: 'Hi\r\nBcc: all@b.test', fromName: 'B\nBcc: x@y.test' }, new Date(0))
    expect(source).not.toMatch(/^Bcc:/m)
    expect(() => draftSource({ ...draft, to: 'a@b.test, c@d.test' }, new Date(0))).toThrow()
    expect(draftSource({ ...draft, inReplyTo: '<a@b.test>\r\nBcc: q@q.test' }, new Date(0))).not.toMatch(/Bcc|In-Reply-To/)
  })
  it('writes other alphabets in pieces that decode to the same words', () => {
    const words = 'Прототип функции для встречи с клиентом 🙂 и ещё немного слов'
    const pieces = headerWords(words).split('\r\n ')
    expect(pieces.every((p) => p.length <= 75)).toBe(true)
    expect(pieces.map((p) => Buffer.from(p.slice(10, -2), 'base64').toString('utf8')).join('')).toBe(words)
  })
  it('joins folded headers and skips the letter inside a report', () => {
    expect(headersOf(Buffer.from('References: <a@b>\r\n <c@d>\r\nX-Autoreply: yes\r\n\r\n'))).toEqual({ references: '<a@b> <c@d>', 'x-autoreply': 'yes' })
    expect(wordParts({ type: 'multipart/report', childNodes: [{ part: '1', type: 'text/html' }, { part: '2', type: 'message/rfc822', childNodes: [{ part: '2.1', type: 'text/plain' }] }] } as never)).toEqual([{ part: '1', type: 'text/html' }])
  })
})
