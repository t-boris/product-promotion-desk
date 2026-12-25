// A small site of a nail studio on 127.0.0.1 for the probes of the visit to a website (REQ-012): a home page with a calendar, services, a sign-in with a
// "show password" button, and a form to send. The fields for a password are drawn in one colour nothing else has, so that a program can say whether a
// picture shows one. Not imported by production code.

import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'

/** The colour of the password fields. */
export const SECRET_COLOUR = '#ff00ff'
export const SITE_PASSWORD = 'Tulip-4471-secret'

const page = (title: string, body: string): string => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${title} | Lumen Nails</title><style>
body{margin:0;font:16px system-ui;color:#223;background:#fdfbf7} header{padding:16px;background:#1f6f5c;color:#fff} nav a{color:#fff;margin-right:14px} main{padding:20px}
button,input,select{font:inherit;padding:10px 14px;margin:6px 0} .card{border:1px solid #d8d2c6;border-radius:12px;padding:14px;margin:12px 0;background:#fff}
.secret{background:${SECRET_COLOUR};border:12px solid ${SECRET_COLOUR}} .pulse{width:18px;height:18px;border-radius:50%;background:#e2725b;animation:p 1s infinite alternate} @keyframes p{to{transform:translateX(120px)}}
.days button{width:52px}
.edge{position:fixed;top:0;right:0;width:10px;height:100vh;background:#0000ff;z-index:9}
</style></head><body><div class="edge"></div><header><strong>Lumen Nails</strong><nav><a href="/">Home</a><a href="/services">Services</a><a href="/contact">Contact</a><a href="/signin">Sign in</a></nav></header><main>${body}</main></body></html>`

const PAGES: Record<string, string> = {
  '/': page(
    'Home',
    `<h1>Nails that last three weeks</h1><div class="pulse"></div><p>Choose a day, then a time.</p><button id="open" type="button">Choose a date</button>
<div id="calendar" hidden class="card"><h2>December</h2><div class="days">${Array.from({ length: 14 }, (_, i) => `<button type="button" data-day="${i + 10}">${i + 10}</button>`).join('')}</div><p id="picked"></p></div>
${Array.from({ length: 8 }, (_, i) => `<div class="card"><h3>Story ${i + 1}</h3><p>A guest came with a photo and left with the same colour on every nail.</p></div>`).join('')}
<script>document.getElementById('open').onclick=()=>{document.getElementById('calendar').hidden=false};document.querySelectorAll('[data-day]').forEach((b)=>b.onclick=()=>{document.getElementById('picked').textContent='December '+b.dataset.day+': 10:00, 12:30 and 16:00 are free.'})</script>`
  ),
  '/services': page('Services', `<h1>Services and prices</h1><div class="card"><h3>Classic manicure</h3><p>45 minutes, $35</p></div><div class="card"><h3>Gel manicure</h3><p>75 minutes, $55</p></div><div class="card"><h3>Pedicure</h3><p>60 minutes, $50</p></div>`),
  '/contact': page(
    'Contact',
    `<h1>Ask us anything</h1><form method="post" action="/send"><p><label>Your name<br><input name="who"></label></p><p><label>Your question<br><input name="question" size="30"></label></p><button type="submit">Send</button></form>`
  ),
  '/signin': page(
    'Sign in',
    `<h1>Your account</h1><form method="post" action="/enter"><p><label>Email<br><input name="email"></label></p><p><label>Password<br><input class="secret" id="pw" type="password" name="secret_word"></label> <button type="button" id="show">Show</button></p><button type="submit">Sign in</button></form>
<script>document.getElementById('show').onclick=()=>{const p=document.getElementById('pw');p.type=p.type==='password'?'text':'password'}</script>`
  ),
  // Controls that are not what they look like: what the rules of a visit say about them is checked on the real page.
  '/controls': page(
    'Controls',
    `<form method="post" action="/send" id="ask"><input name="who" aria-label="Your name" value="Anna"><button>Continue</button><button type="button">Pick a time</button></form>
<button form="ask" type="submit">Next step</button>
<div role="button" tabindex="0" onclick="document.getElementById('said').textContent='pressed'">Оплатить</div>
<button type="button" aria-label="Show more"><span>Buy now</span></button>
<button type="button" onclick="document.getElementById('ask').submit()">14</button>
<button type="button" onclick="setTimeout(()=>document.getElementById('ask').requestSubmit(),120)">15</button>
<button type="button" onclick="document.getElementById('said').textContent='hello'">Say hello</button><p id="said"></p>
<form method="post" action="/send"><select name="day" aria-label="Day" onchange="this.form.submit()"><option>Any day</option><option>Monday</option></select></form>
<form role="search" action="/services"><input name="q" aria-label="Find"><button>Search</button></form>
<a href="/logout">Exit</a> <a href="/services">Order history</a> <a href="#">Delete</a>
<div id="host"></div><script>const r=document.getElementById('host').attachShadow({mode:'open'});r.innerHTML='<form><button>Subscribe</button></form>'</script>`
  ),
  '/inside': page('Your account', `<h1>Welcome back, Anna</h1><p>Your next visit: December 14, 12:30, gel manicure.</p>`),
  '/thanks': page('Thank you', `<h1>Thank you</h1><p>We answer within a day.</p>`)
}

export interface VisitSite {
  origin: string
  /** Every request that changes something: "POST /send who=Anna". */
  sent: string[]
  close(): Promise<void>
}

/** Takes a form that was sent, notes it in `sent` (never what was typed as a password), and leads to the page that follows. */
function takeForm(request: IncomingMessage, response: ServerResponse, path: string, sent: string[]): void {
  let body = ''
  request.on('data', (chunk) => (body += String(chunk)))
  request.on('end', () => {
    sent.push(`POST ${path} ${path === '/enter' ? '' : decodeURIComponent(body.replace(/\+/g, ' '))}`.trim())
    response.writeHead(303, { location: path === '/enter' ? '/inside' : '/thanks' }).end()
  })
}

export async function startVisitSite(): Promise<VisitSite> {
  const sent: string[] = []
  const server = createServer((request, response) => {
    const path = new URL(request.url ?? '/', 'http://site').pathname
    if (request.method === 'POST') return takeForm(request, response, path, sent)
    const html = PAGES[path]
    // Services live in a process of their own, as a page of another site would: opening it changes the process that draws.
    response.writeHead(html ? 200 : 404, { 'content-type': 'text/html; charset=utf-8', ...(path === '/services' ? { 'cross-origin-opener-policy': 'same-origin' } : {}) }).end(html ?? page('Not found', '<h1>No such page</h1>'))
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  return {
    origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    sent,
    close: () => new Promise((resolve) => (server.closeAllConnections(), server.close(() => resolve())))
  }
}
