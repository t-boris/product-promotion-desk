// Shared pure mail helpers (REQ-013, DEC-100): IMAP server presets with step-by-step setup guides,
// login targets for per-mailbox browser sign-in, preview redaction (so verification codes and magic
// links are NEVER persisted to SQLite), on-demand verification code/link extraction, and webmail
// deep-link formatting. Used by both core and renderer without any Electron or network imports.

import type { GuideStep, Mailbox } from './types'

export interface ImapPreset {
  label: string
  domains: readonly string[]
  host: string
  port: number
  secure: boolean
  webmailUrl: string
  /** HTTPS sign-in page for assisted login in the mailbox's own browser window. */
  loginUrl: string
  /** Allowed HTTPS hostnames where the mailbox's saved login password may be filled. */
  loginHosts: readonly string[]
  /** Gmail and iCloud display 16-char App Passwords in spaced groups; strip spaces on save. */
  stripAppPasswordSpaces?: boolean
  /** True for providers (Google, Apple) that block sign-in inside embedded Electron WebViews or automated Chrome. */
  requiresPlainBrowser?: boolean
  hint: string
  /** Numbered in-app setup steps with clickable pages opened in the mailbox's own browser. */
  steps: readonly GuideStep[]
}

export const OUTLOOK_OAUTH_NOTE =
  'Personal Outlook.com / Hotmail / Live accounts require OAuth2 and no longer accept basic IMAP app passwords. Use Gmail, iCloud, Fastmail, or a domain mailbox with an app password instead.'

export const IMAP_PRESETS: readonly ImapPreset[] = [
  {
    label: 'Gmail',
    domains: ['gmail.com', 'googlemail.com'],
    host: 'imap.gmail.com',
    port: 993,
    secure: true,
    webmailUrl: 'https://mail.google.com/mail/u/0/#inbox',
    loginUrl: 'https://accounts.google.com/ServiceLogin?continue=https%3A%2F%2Fmyaccount.google.com%2Fapppasswords',
    loginHosts: ['accounts.google.com', 'google.com'],
    stripAppPasswordSpaces: true,
    requiresPlainBrowser: true,
    hint: 'Enable 2-Step Verification on your Google Account and create an App Password for Mail.',
    steps: [
      {
        text: 'Sign in to this mailbox’s Google Account in its dedicated Chrome window (Google blocks embedded/automated sign-in; each button opens a separate isolated Chrome profile for this mailbox).',
        url: 'https://myaccount.google.com/',
        link: 'Open Google Account'
      },
      {
        text: 'Turn on 2-Step Verification — Google requires it before you can create an App Password.',
        url: 'https://myaccount.google.com/signinoptions/two-step-verification',
        link: 'Open 2-Step Verification'
      },
      {
        text: 'Open App Passwords, enter a name (for example “Product Promotion Desk”), click Create, and copy the 16-character password. If Google says the setting is unavailable, check that 2-Step Verification is on and that Advanced Protection / Workspace policy allows App Passwords.',
        url: 'https://myaccount.google.com/apppasswords',
        link: 'Open App Passwords'
      },
      {
        text: 'Optional: if Test connection fails, check that IMAP is enabled in Gmail (Forwarding and POP/IMAP → Enable IMAP).',
        url: 'https://mail.google.com/mail/u/0/#settings/fwdandpop',
        link: 'Open Gmail IMAP settings'
      },
      {
        text: 'Paste the 16-character password into “IMAP app password” below (spaces are removed automatically), press “Save IMAP settings”, then “Test connection”.'
      }
    ]
  },
  {
    label: 'iCloud Mail',
    domains: ['icloud.com', 'me.com', 'mac.com'],
    host: 'imap.mail.me.com',
    port: 993,
    secure: true,
    webmailUrl: 'https://www.icloud.com/mail/',
    loginUrl: 'https://account.apple.com/sign-in',
    loginHosts: ['apple.com', 'icloud.com'],
    stripAppPasswordSpaces: true,
    requiresPlainBrowser: true,
    hint: 'Generate an app-specific password at account.apple.com.',
    steps: [
      {
        text: 'Sign in to Apple Account in this mailbox’s browser and make sure Two-Factor Authentication is enabled.',
        url: 'https://account.apple.com/account/manage',
        link: 'Open Apple Account'
      },
      {
        text: 'Go to Sign-In and Security → App-Specific Passwords, generate a password for “Product Promotion Desk”, and copy it.'
      },
      {
        text: 'Paste the generated password into “IMAP app password” below, press “Save IMAP settings”, then “Test connection”.'
      }
    ]
  },
  {
    label: 'Fastmail',
    domains: ['fastmail.com', 'fastmail.fm', 'fastmail.net', 'fastmail.org'],
    host: 'imap.fastmail.com',
    port: 993,
    secure: true,
    webmailUrl: 'https://app.fastmail.com/',
    loginUrl: 'https://app.fastmail.com/login/',
    loginHosts: ['fastmail.com', 'fastmail.fm'],
    hint: 'Create a Third-party App Password with IMAP access in Fastmail Settings.',
    steps: [
      {
        text: 'Sign in to Fastmail and open Settings → Privacy & Security → App Passwords in this mailbox’s browser.',
        url: 'https://app.fastmail.com/settings/security/apps',
        link: 'Open Fastmail App Passwords'
      },
      {
        text: 'Click “New App Password”, enable IMAP access, name it “Product Promotion Desk”, and copy the password.'
      },
      {
        text: 'Paste it into “IMAP app password” below, press “Save IMAP settings”, then “Test connection”.'
      }
    ]
  },
  {
    label: 'Yahoo Mail',
    domains: ['yahoo.com', 'ymail.com'],
    host: 'imap.mail.yahoo.com',
    port: 993,
    secure: true,
    webmailUrl: 'https://mail.yahoo.com/',
    loginUrl: 'https://login.yahoo.com/',
    loginHosts: ['yahoo.com'],
    hint: 'Generate an app password under Yahoo Account Security.',
    steps: [
      {
        text: 'Sign in and open Yahoo Account Security in this mailbox’s browser.',
        url: 'https://login.yahoo.com/myaccount/security/',
        link: 'Open Yahoo Security'
      },
      {
        text: 'Generate an App Password for Mail and copy it.'
      },
      {
        text: 'Paste it into “IMAP app password” below, press “Save IMAP settings”, then “Test connection”.'
      }
    ]
  }
]

const OUTLOOK_DOMAINS = new Set(['outlook.com', 'hotmail.com', 'live.com', 'msn.com'])

export function emailDomain(address: string): string {
  const at = address.lastIndexOf('@')
  return at >= 0 ? address.slice(at + 1).trim().toLowerCase() : ''
}

export function isOutlookPersonal(address: string): boolean {
  return OUTLOOK_DOMAINS.has(emailDomain(address))
}

export function guessImapPreset(address: string): ImapPreset | null {
  const domain = emailDomain(address)
  if (!domain) return null
  return IMAP_PRESETS.find((preset) => preset.domains.includes(domain)) ?? null
}

/** Step-by-step IMAP setup guide for any mailbox (preset providers or custom domain mail). */
export function mailboxImapSteps(mailbox: Pick<Mailbox, 'address' | 'webmailUrl'>): GuideStep[] {
  const preset = guessImapPreset(mailbox.address)
  if (preset) return [...preset.steps]
  const webmail = mailbox.webmailUrl?.trim() ?? ''
  const hasWebmail = /^https?:\/\//i.test(webmail)
  return [
    {
      text: 'Open your mail provider’s dashboard or webmail and find your IMAP server (for example imap.yourprovider.com), port (usually 993 with TLS/SSL), and an IMAP app password (or mailbox password).',
      ...(hasWebmail ? { url: webmail, link: 'Open webmail' } : {})
    },
    {
      text: 'Enter the IMAP server, port, username (usually the full e-mail address), and password below, then press “Save IMAP settings” and “Test connection”.'
    }
  ]
}

/** HTTPS login page and allowed hostnames for assisted sign-in of a mailbox's own browser session. */
export function mailboxLoginTarget(mailbox: Pick<Mailbox, 'address' | 'webmailUrl'>): { url: string; hosts: string[] } | null {
  const preset = guessImapPreset(mailbox.address)
  if (preset) {
    const url =
      preset.label === 'Gmail'
        ? `${preset.loginUrl}&Email=${encodeURIComponent(mailbox.address)}`
        : preset.loginUrl
    return { url, hosts: [...preset.loginHosts] }
  }
  const configured = mailbox.webmailUrl?.trim() ?? ''
  if (!/^https:\/\//i.test(configured)) return null
  try {
    const parsed = new URL(configured)
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '')
    if (!host) return null
    return { url: parsed.toString(), hosts: [host] }
  } catch {
    return null
  }
}

/** Default URL to open when pressing "Open browser" on a mailbox. */
export function mailboxBrowserUrl(mailbox: Pick<Mailbox, 'address' | 'webmailUrl'>): string | null {
  const configured = mailbox.webmailUrl?.trim() ?? ''
  if (/^https?:\/\//i.test(configured)) return configured
  const preset = guessImapPreset(mailbox.address)
  return preset?.webmailUrl ?? null
}

/** True when this mailbox provider (Google, Apple) blocks embedded Electron / automated sign-in and should open in plain Chrome. */
export function mailboxPrefersPlainBrowser(mailbox: Pick<Mailbox, 'address'>): boolean {
  return guessImapPreset(mailbox.address)?.requiresPlainBrowser === true
}

/** Strips copy-pasted whitespace and zero-width artifacts from Gmail/iCloud 16-character App Passwords while leaving other passwords verbatim. */
export function normalizeImapPassword(address: string, password: string): string {
  const preset = guessImapPreset(address)
  if (preset?.stripAppPasswordSpaces) return password.replace(/[\s\u200B-\u200D\uFEFF]+/g, '')
  return password
}

const PREVIEW_MAX = 160

/**
 * Produces a short safe preview for SQLite storage (REQ-013): strips URLs, probable verification codes,
 * long hex/base64 tokens, and collapses whitespace so NO secrets, magic links or one-time codes are
 * ever stored on disk.
 */
export function redactPreview(raw: string): string {
  const cleaned = raw
    // Remove http(s) links and bare query-bearing domains
    .replace(/https?:\/\/[^\s<>()]+/gi, '[link]')
    .replace(/\bwww\.[^\s<>()]+/gi, '[link]')
    // Remove probable verification codes (4–8 digits, optional space/hyphen split like 123-456 or 123 456)
    .replace(/\b\d{3}[-\s]\d{3}\b/g, '[code]')
    .replace(/\b\d{4,8}\b/g, '[code]')
    // Remove long alphanumeric tokens / magic strings (>= 16 chars with letters and digits)
    .replace(/\b(?=[A-Za-z0-9_-]*[A-Za-z])(?=[A-Za-z0-9_-]*\d)[A-Za-z0-9_-]{16,}\b/g, '[token]')
    .replace(/\s+/g, ' ')
    .trim()
  return cleaned.length > PREVIEW_MAX ? `${cleaned.slice(0, PREVIEW_MAX - 1)}…` : cleaned
}

const CODE_CONTEXT = /\b(?:code|otp|passcode|pin|verification|verify|confirm|confirmation|security|login|sign[\s-]?in|one[\s-]?time)\b/i
const LINK_NOISE = /(?:unsubscribe|privacy|terms|preferences|manage[\s_-]?notifications|help\.|support\.|mailto:|\.(?:png|jpe?g|gif|svg|css|js)(?:$|\?))/i
const LINK_VERIFY = /(?:verify|confirm|activate|magic|login|signin|sign-in|auth|token|reset|validate|approve)/i

/**
 * Extracts probable verification codes (4–8 digits) and confirmation links from an on-demand plain-text
 * mail body. Runs in memory only; results are shown to the owner and never persisted or passed to AI.
 */
export function extractVerification(text: string): { codes: string[]; links: string[] } {
  const codes: string[] = []
  const seenCodes = new Set<string>()
  const addCode = (raw: string): void => {
    const clean = raw.replace(/[\s-]+/g, '')
    if (clean.length < 4 || clean.length > 8) return
    if (seenCodes.has(clean)) return
    seenCodes.add(clean)
    codes.push(clean)
  }

  // First pass: codes explicitly near verification/OTP keywords (highest precision)
  const lines = text.split(/\r?\n/)
  for (let i = 0; i < lines.length; i += 1) {
    const windowText = [lines[i - 1] ?? '', lines[i] ?? '', lines[i + 1] ?? ''].join(' ')
    if (!CODE_CONTEXT.test(windowText)) continue
    const line = (lines[i] ?? '').replace(/https?:\/\/\S+/gi, ' ')
    for (const match of line.matchAll(/(?<![A-Za-z0-9/_-])(\d{3}[-\s]\d{3}|\d{4,8})(?![A-Za-z0-9/_-]|\.\d)/g)) {
      const value = match[1] ?? ''
      const digits = value.replace(/[\s-]+/g, '')
      // Skip bare 4-digit years unless the line itself explicitly mentions code/pin/otp
      if (digits.length === 4 && /^(?:19|20)\d\d$/.test(digits) && !CODE_CONTEXT.test(line)) continue
      addCode(value)
    }
  }

  // Extract confirmation / verification links (http/https only)
  const links: string[] = []
  const seenLinks = new Set<string>()
  const rawLinks = text.match(/https?:\/\/[^\s<>'")\]]+/gi) ?? []
  const verifyFirst = [...rawLinks].sort((a, b) => Number(LINK_VERIFY.test(b)) - Number(LINK_VERIFY.test(a)))
  for (const raw of verifyFirst) {
    const url = raw.replace(/[.,;:!?]+$/, '')
    if (LINK_NOISE.test(url)) continue
    if (!LINK_VERIFY.test(url) && rawLinks.length > 3) continue
    if (seenLinks.has(url)) continue
    seenLinks.add(url)
    links.push(url)
    if (links.length >= 5) break
  }

  return { codes: codes.slice(0, 5), links }
}

/**
 * Webmail URL for opening a message in the app's own browser (DEC-100).
 * Gmail supports direct deep-linking by RFC822 Message-ID; other providers open the configured webmail URL.
 */
export function webmailLinkFor(mailbox: Pick<Mailbox, 'address' | 'webmailUrl'>, messageId: string | null): string | null {
  const domain = emailDomain(mailbox.address)
  const cleanId = (messageId ?? '').replace(/^<|>$/g, '').trim()
  if ((domain === 'gmail.com' || domain === 'googlemail.com') && cleanId !== '') {
    return `https://mail.google.com/mail/u/0/#search/${encodeURIComponent(`rfc822msgid:${cleanId}`)}`
  }
  const configured = mailbox.webmailUrl?.trim() ?? ''
  if (/^https?:\/\//i.test(configured)) return configured
  const preset = guessImapPreset(mailbox.address)
  return preset?.webmailUrl ?? null
}

/** Strips any occurrences of a secret password from an error message before storing or displaying it. */
export function sanitizeMailError(message: string, secret?: string | null): string {
  let out = message.replace(/[\r\n]+/g, ' ').trim()
  if (secret && secret.length > 0) out = out.split(secret).join('[redacted]')
  return out.slice(0, 450) || 'Could not reach the mail server.'
}
