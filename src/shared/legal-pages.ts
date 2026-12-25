// Pure generators for Privacy Policy and User Data Deletion pages required by Meta
// (Facebook / Instagram / Threads Developer Dashboard) and LinkedIn when creating or
// taking live a personal developer app.
//
// Plain-text (.txt) is published directly to Vercel Blob because Vercel Blob serves
// `text/plain; charset=utf-8` INLINE (`Content-Disposition: inline`, HTTP 200 OK),
// whereas Vercel Blob forces `Content-Disposition: attachment` (download) on `text/html`.
// Standalone HTML versions are also generated so the owner can copy or drop them onto
// their own website (e.g. https://yourdomain.com/privacy.html) whenever preferred.

export interface LegalPageInput {
  appName: string
  contactEmail: string
  websiteUrl?: string
  updatedDate: string
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/** Generates a clean, accurate plain-text Privacy Policy suitable for Meta / LinkedIn app setup. */
export function buildPrivacyPolicyText(input: LegalPageInput): string {
  const siteLine = input.websiteUrl ? `Website: ${input.websiteUrl}\n` : ''
  return [
    `PRIVACY POLICY — ${input.appName}`,
    `Last updated: ${input.updatedDate}`,
    '',
    '1. Overview',
    `${input.appName} is a personal desktop publishing application operated solely by its owner to prepare, schedule, and publish content to the owner's own social media accounts and Pages (such as Facebook Pages, Instagram professional accounts, Threads profiles, and LinkedIn Pages) through official platform APIs.`,
    '',
    '2. Data Accessed and Used',
    '- Account authorization tokens and basic profile/Page identifiers needed to connect the owner\'s own accounts.',
    '- Post content, media files, and publication status created and explicitly approved by the owner.',
    '- Public comments and engagement metrics on the owner\'s own posts so the owner can review and reply.',
    '- This application does not provide accounts to the general public, does not collect personal data from third-party visitors, does not run tracking or advertising SDKs, and does not sell or share data with third parties.',
    '',
    '3. Storage and Retention',
    '- Access tokens and credentials are stored locally and encrypted in the owner\'s operating system keychain.',
    '- Temporary media files uploaded to object storage for API publishing are deleted automatically immediately after the platform finishes retrieving the file.',
    '- No platform tokens or private messages are shared with external third-party services.',
    '',
    '4. User Data Deletion',
    `You may revoke access at any time in your Facebook, Instagram, Threads, or LinkedIn app settings. To request deletion of any data associated with ${input.appName}, send an e-mail to ${input.contactEmail} with the subject "Data Deletion Request" and your account/Page identifier. Confirmed deletion requests are completed within 7 days.`,
    '',
    '5. Contact',
    `Operator: ${input.appName}`,
    `Contact e-mail: ${input.contactEmail}`,
    siteLine.trimEnd()
  ]
    .filter((line, idx, arr) => !(idx === arr.length - 1 && line === ''))
    .join('\n')
}

/** Generates a clean plain-text User Data Deletion Instructions page required by Meta App Dashboard. */
export function buildDataDeletionText(input: LegalPageInput): string {
  const siteLine = input.websiteUrl ? `Website: ${input.websiteUrl}\n` : ''
  return [
    `USER DATA DELETION INSTRUCTIONS — ${input.appName}`,
    `Last updated: ${input.updatedDate}`,
    '',
    `${input.appName} is a personal desktop publishing tool operated solely by its owner and does not store third-party user accounts on external servers.`,
    '',
    'How to disconnect and remove your data:',
    '1. Revoke app permissions directly in your platform settings:',
    '   - Facebook: Settings & Privacy → Settings → Business Integrations (or Apps and Websites) → remove the app.',
    '   - Instagram / Threads: Settings → Website permissions → Apps and websites → remove the app.',
    '2. Remove local data (for the app operator):',
    '   - Disconnect or remove the account inside the desktop app to erase its local access token from the system keychain and clear cached posts/comments.',
    '3. Request confirmation or manual deletion:',
    `   - E-mail ${input.contactEmail} with the subject "Data Deletion Request" and include the account handle or Page URL.`,
    '   - Any remaining locally cached comment or identifier is deleted and confirmed within 7 days.',
    '',
    `Operator: ${input.appName}`,
    `Contact e-mail: ${input.contactEmail}`,
    siteLine.trimEnd()
  ]
    .filter((line, idx, arr) => !(idx === arr.length - 1 && line === ''))
    .join('\n')
}

const HEADING_NUMBER = /^\d+\.\s/

/** The first block of a page: its title and, under it, the date it was updated. */
function titleHtml(lines: string[], title: string): string {
  return `<h1>${escapeHtml(lines[0] ?? title)}</h1>${lines[1] ? `<p class="meta">${escapeHtml(lines[1])}</p>` : ''}`
}

/** A numbered section: its heading, then a list when every line of it is an item, otherwise a paragraph. */
function sectionHtml(headingLine: string, rest: string[]): string {
  const heading = `<h2>${escapeHtml(headingLine)}</h2>`
  if (rest.every((l) => l.startsWith('- '))) {
    return `${heading}<ul>${rest.map((l) => `<li>${escapeHtml(l.slice(2))}</li>`).join('')}</ul>`
  }
  return `${heading}<p>${rest.map(escapeHtml).join('<br>')}</p>`
}

function blockHtml(block: string): string {
  const lines = block.split('\n')
  const [first = '', ...rest] = lines
  if (rest.length > 0 && HEADING_NUMBER.test(first)) return sectionHtml(first, rest)
  return `<p>${lines.map(escapeHtml).join('<br>')}</p>`
}

function wrapHtml(title: string, bodyText: string): string {
  const blocks = bodyText
    .split('\n\n')
    .map((block, index) => (index === 0 ? titleHtml(block.split('\n'), title) : blockHtml(block)))
    .join('\n  ')

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(title)}</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; max-width: 720px; margin: 48px auto; padding: 0 20px; line-height: 1.6; color: #1f2328; }
    h1 { font-size: 1.6rem; margin-bottom: 0.25rem; }
    h2 { font-size: 1.15rem; margin-top: 1.75rem; }
    .meta { color: #57606a; font-size: 0.9rem; margin-top: 0; }
    ul { padding-left: 1.25rem; }
  </style>
</head>
<body>
  ${blocks}
</body>
</html>
`
}

export function buildPrivacyPolicyHtml(input: LegalPageInput): string {
  return wrapHtml(`Privacy Policy — ${input.appName}`, buildPrivacyPolicyText(input))
}

export function buildDataDeletionHtml(input: LegalPageInput): string {
  return wrapHtml(`User Data Deletion — ${input.appName}`, buildDataDeletionText(input))
}
