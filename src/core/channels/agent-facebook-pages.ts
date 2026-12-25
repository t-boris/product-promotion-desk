// Creating a Facebook Page and filling in its details, in a personal Facebook browser: what the AI is told, from the owner's profile and product.

import { ApiError } from '../../shared/api'
import type { Account, Product, Profile } from '../../shared/types'
import type { Mission } from '../browser-agent/mission'
import type { Core } from '../core'
import type { AccountsService } from './accounts'
import { MAX_FACT, pageMediaFiles } from './agent-profile-facts'
import { found } from './errors'
import type { LessonService } from './lessons'
import type { PersonProfileService } from './person-profile'

/** A Page of the owner: the account whose browser manages it, the account in the app it is for, and what its name and texts come from. */
export interface FacebookPage {
  account: Account
  source: Account
  profile: Profile | null
  product: Product | null
  pageName: string
}

const personName = (profile: Profile): string => profile.displayName.trim() || `${profile.firstName} ${profile.lastName}`.trim() || profile.label.trim()

function pageNameOf(profile: Profile | null, product: Product | null): string {
  if (profile?.kind === 'personal') return personName(profile)
  return profile?.displayName.trim() || product?.name.trim() || ''
}

/** One line of the brief; none when the owner's data has nothing for it. */
const fact = (label: string, value: string | null | undefined): string[] => (value ? [`${label}: ${value}`] : [])

function browserWords(account: Account): string {
  const details = [
    account.browser === 'chrome' ? 'Google Chrome' : 'Internal browser',
    account.email ? `account e-mail: ${account.email}` : '',
    account.identity ? `recorded identity: ${account.identity}` : ''
  ]
  return details.filter(Boolean).join(', ')
}

function bioOf({ profile, product }: FacebookPage): string {
  const fallback = profile?.kind === 'personal' ? profile.purpose : product?.description
  return profile?.about.trim() || fallback?.trim() || ''
}

const websiteOf = ({ profile, product }: FacebookPage): string => profile?.website.trim() || product?.websiteUrl?.trim() || ''

const roleWords = (role: Profile['role']): string => (role ? `${role.name}${role.voice ? ` — ${role.voice}` : ''}` : '')

/** What the profile and the product say about the Page: only what the owner gave. */
function detailFacts(page: FacebookPage): string[] {
  const { profile, product, pageName } = page
  return [
    ...fact('Role / voice', roleWords(profile?.role ?? null)),
    ...fact('What this Page is for', profile?.purpose),
    ...fact('Bio / About description', bioOf(page).slice(0, MAX_FACT)),
    ...fact('Website', websiteOf(page)),
    ...fact('Location / region', profile?.place.trim()),
    ...(product && product.name !== pageName ? [`Product: ${product.name}`] : [])
  ]
}

function pageFacts(page: FacebookPage): string[] {
  const { account, source, profile, pageName } = page
  return [
    `Browser session account managing the Page: "${account.label}" (${browserWords(account)}).`,
    `Target account in app: "${source.label}"${profile ? ` · profile "${profile.label}"` : ''}.`,
    `Page type: ${profile?.kind === 'personal' ? 'Personal Founder / Public Figure Page (individual person speaking as co-founder/creator)' : 'Official Product / Brand Page'}.`,
    `Page name: ${pageName}`,
    ...detailFacts(page)
  ]
}

export class FacebookPages {
  constructor(
    private readonly core: Core,
    private readonly accounts: AccountsService,
    private readonly profiles: PersonProfileService,
    private readonly lessons: LessonService
  ) {}

  /** The Page a mission is about: its name, the linked profile and the product. Throws, in words, when the browser cannot manage one or the Page has no name. */
  page(account: Account, sourceAccountId?: string): FacebookPage {
    if (account.platform !== 'facebook') {
      throw new ApiError('invalid_input', 'Choose a signed-in personal Facebook browser account (or a Facebook account’s browser) to create or fill a Facebook Page.')
    }
    if (account.access === 'browser' && account.status !== 'ready') {
      throw new ApiError('not_ready', `${account.label} is not signed in. Sign in to Facebook in that account’s browser first.`)
    }
    const source = sourceAccountId ? this.accounts.account(sourceAccountId) : account
    const profile = source.profileId ? this.profiles.get(source.profileId) : null
    const product = this.productOf(profile?.productId ?? source.productId ?? account.productId)
    const pageName = pageNameOf(profile, product)
    if (!pageName) {
      throw new ApiError('profile_incomplete', 'Fill in the profile name (or link a product) first so the AI knows what Page name to enter.')
    }
    return { account, source, profile, product, pageName }
  }

  private productOf(productId: string | null): Product | null {
    return productId ? found(() => this.core.repos.product(productId), 'The product') : null
  }

  /** Creates a Facebook Page (Business product Page OR Personal Founder/Public Figure Page) using a Facebook account's browser session. */
  createMission(page: FacebookPage): Mission {
    const { account, profile, pageName } = page
    const categoryRule =
      profile?.kind === 'personal'
        ? 'This is a personal founder / public figure Page (NOT a company Page). For Category, type "Entrepreneur" first (or "Public Figure" / "Digital Creator" if Entrepreneur is unavailable) and pick the closest match from Facebook’s dropdown suggestions.'
        : 'For Category, type a short descriptive category fitting the product (for example Software, Mobile App, Website, Art, Consulting) and pick the closest match from Facebook’s dropdown suggestions.'
    return {
      goal: `Create a Facebook Page named "${pageName}" under the signed-in Facebook browser session of "${account.label}". First confirm who is signed into Facebook in this browser, then open https://www.facebook.com/pages/create, enter the Page name (${pageName}), pick the closest matching Category from Facebook’s autocomplete dropdown, enter the Bio/About text, Website (when the wizard shows it), and upload the profile avatar (PICTURE) and wide cover photo (COVER) if provided. Record the signed-in Facebook account, created Page name, and public URL with note_value.`,
      facts: [`Page name to enter: ${pageName}`, ...pageFacts(page)],
      startUrl: 'https://www.facebook.com/pages/create',
      hosts: ['facebook.com', 'fb.com'],
      values: {},
      files: profile ? pageMediaFiles(this.profiles, profile) : undefined,
      lessons: this.lessons.forPlatform('facebook').map((l) => l.rule),
      rules: [
        `FIRST, before typing or creating anything, verify that Facebook is signed in (NOT a sign-in screen, checkpoint, or security check) and check who is signed in (top-right profile menu / account switcher). Record the signed-in Facebook account name with note_value (label "Signed-in Facebook"). If Facebook is currently switched into an existing Page instead of the personal profile, switch back to the personal profile before creating a new Page. If Facebook shows a login screen, checkpoint, or a different person’s Facebook account than expected for "${account.label}", STOP immediately without creating anything and report needs_owner stating which account is signed in.`,
        'If Facebook asks whether to create a Public Page vs another type, choose Public Page.',
        'Use ONLY the values in the facts above. Never invent phone numbers, street addresses, business hours, credentials, or unsupported claims.',
        categoryRule,
        'Skip optional steps such as phone number, WhatsApp, inviting friends, or promotional notifications unless explicitly provided in the facts.',
        'If PICTURE (profile photo/avatar) or COVER (cover photo/banner) files are provided and the Page wizard shows file inputs (input:file), upload each into the matching input through browser_upload. Never click a button that opens a native file chooser.',
        'NEVER publish any post on the new Page, and NEVER change any personal Facebook profile settings.',
        'When the Page is created and visible (or if Facebook needs the owner to confirm the final step or solve a check), record the Page name and URL with note_value and report done (or needs_owner if the owner must finish a step).'
      ]
    }
  }

  /** Fills or updates an existing Facebook Page's bio, website, location, avatar and cover banner using a Facebook account's browser session. */
  fillMission(page: FacebookPage): Mission {
    const { account, source, profile, pageName } = page
    const connected = this.core.repos
      .listChannels()
      .find((ch) => ch.accountId === source.id && /^https?:\/\/(?:www\.|m\.)?facebook\.com\//i.test(ch.url))
    const startUrl = connected?.url ?? 'https://www.facebook.com/pages/?category=your_pages'
    return {
      goal: `Open the Facebook Page "${pageName}" using the signed-in Facebook browser session of "${account.label}", verify the signed-in Facebook account, switch into the exact Page "${pageName}" if Facebook shows a "Switch" / "Switch Now" control, and fill in or update its public details from the facts below: Bio / Intro / About text, Website, Location, profile picture (PICTURE), and cover photo (COVER) if provided. Confirm the saved details on the Page and record the signed-in account and what was updated with note_value.`,
      facts: pageFacts(page),
      startUrl,
      hosts: ['facebook.com', 'fb.com'],
      values: {},
      files: profile ? pageMediaFiles(this.profiles, profile) : undefined,
      lessons: this.lessons.forPlatform('facebook').map((l) => l.rule),
      rules: [
        `FIRST, verify that Facebook is signed in (NOT a sign-in screen, checkpoint, or security check) and record the signed-in Facebook account name with note_value (label "Signed-in Facebook"). If Facebook shows a login screen, checkpoint, or a different person’s Facebook account than expected for "${account.label}", STOP immediately and report needs_owner stating which account is signed in.`,
        `Make sure you open and switch into the exact target Facebook Page "${pageName}" (NOT another Page and NOT the owner's personal profile). If you start on the Pages list, click "${pageName}" and switch into it before editing. If "${pageName}" is not listed among this account's Pages, STOP and report needs_owner — never edit a different Page.`,
        'Use ONLY the values in the facts above. Never invent phone numbers, addresses, hours, credentials, or claims.',
        'Upload PICTURE (profile avatar) and COVER (cover banner) through browser_upload into input:file elements (never trigger a native file picker dialog).',
        'Skip any field that is empty in the facts or unavailable on the Page. Save changes and verify they appear on the Page.',
        'NEVER publish any post or story on the Page, and NEVER change the personal Facebook profile or any security/privacy settings.'
      ]
    }
  }
}
