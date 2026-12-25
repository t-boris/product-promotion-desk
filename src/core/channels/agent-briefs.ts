// What the AI is told for the missions on an account itself: registering it, signing in to it, filling in its profile.

import { ApiError } from '../../shared/api'
import type { Account } from '../../shared/types'
import type { Mission } from '../browser-agent/mission'
import type { Core } from '../core'
import type { AccountsService } from './accounts'
import { MAX_FACT, pageMediaFiles, profileFacts } from './agent-profile-facts'
import { found } from './errors'
import type { LessonService } from './lessons'
import type { PersonProfileService } from './person-profile'
import { presetFor } from './presets'
import type { VaultService } from './vault'

const platformName = (platform: string): string => presetFor(platform)?.label ?? platform

/** A sign-in through another account: which one, the names of both platforms, and where the sign-in happens. */
interface SignInThrough {
  via: Account
  login: string
  platform: string
  viaPlatform: string
  startUrl: string
  hosts: string[]
  /** The pages of the other account's platform: the password is typed there and nowhere else. */
  viaHosts: string[]
}

function signInBrief(through: SignInThrough, password: string, lessons: string[]): Mission {
  const { via, login, platform, viaPlatform, startUrl, hosts, viaHosts } = through
  return {
    goal: `Sign in to ${platform} for the owner. ${platform} has no password of its own: it signs in through the owner's ${viaPlatform} account "${via.label}". Make sure ${platform} shows this account signed in.`,
    facts: [
      `${platform}'s sign-in page offers to continue with ${viaPlatform}; there is no ${platform} user name or password, and the owner is never asked for one.`,
      `The ${viaPlatform} account to use is "${via.label}"${via.identity ? `, signed in there as ${via.identity}` : ''}. Its login and its password are given as values below.`
    ],
    startUrl,
    hosts,
    values: {
      LOGIN: { value: login, describe: `the login of the ${viaPlatform} account (its user name or e-mail address), for ${viaPlatform}'s own sign-in page`, secret: false },
      PASSWORD: { value: password, describe: `the password of the ${viaPlatform} account; it is typed only on ${viaPlatform} pages (${viaHosts.join(', ')})`, secret: true, hosts: viaHosts }
    },
    lessons,
    rules: [
      `On ${platform} take the way that continues with ${viaPlatform} (a button like "Continue with ${viaPlatform}" or "Log in with ${viaPlatform}"). Never take a way that asks for a ${platform} user name or password of its own.`,
      `You may go to the ${viaPlatform} sign-in pages (${viaHosts.join(', ')}) for this and nowhere else. On them sign in with {{LOGIN}} and {{PASSWORD}}, then approve what ${platform} asks, to continue as the account. If the page already offers "Continue as <name>" for the right account, use that.`,
      `{{PASSWORD}} goes only into a password field of a ${viaPlatform} page: the application refuses it anywhere else.`,
      'Change nothing in the account: no profile, privacy or security setting, and post nothing.',
      `The mission is done when ${platform} shows the account signed in (its feed, its profile or its menu), not when a button was pressed.`
    ]
  }
}

export class AccountBriefs {
  constructor(
    private readonly core: Core,
    private readonly parts: { accounts: AccountsService; vault: VaultService; profiles: PersonProfileService; lessons: LessonService }
  ) {}

  /**
   * Checks what a registration needs and gathers everything but the password; the returned function reads the password from the vault (the
   * keychain is asked there and nowhere else) and completes the mission. That the password is saved is a lookup in the vault file.
   */
  signUp(account: Account): () => Promise<Mission> {
    if (!account.email) throw new ApiError('no_email', `${account.label} has no e-mail yet. Add the e-mail address of the account first.`)
    if (!this.parts.vault.has(account)) throw new ApiError('no_password', `No password is saved for ${account.label}. Save the password the account should have first.`)
    const email = account.email
    const target = this.parts.accounts.signUpTarget(account)
    const platform = platformName(account.platform)

    const profile = this.parts.profiles.approved(account)

    const facts = this.contextFacts(account, platform)
    facts.push(...profileFacts(profile))
    facts.push('Use the same e-mail address and password everywhere. Do not tick optional boxes about ads, newsletters or contacts; tick only what the site requires to continue.')
    const files = pageMediaFiles(this.parts.profiles, profile)
    const lessons = this.lessonsFor(account)

    return async () => {
      const password = await this.parts.vault.password(account)
      if (password === null) throw new ApiError('no_password', `No password is saved for ${account.label}. Save the password the account should have first.`)
      const values: Mission['values'] = {
        EMAIL: { value: email, describe: 'the e-mail address of the account (use it wherever the site asks for an e-mail address or login)', secret: false },
        PASSWORD: { value: password, describe: 'the password of the account', secret: true },
        USERNAME: { value: profile.username, describe: 'the user name the account should have, if the site asks for one', secret: false }
      }
      return {
        goal: `Create a new account on ${platform} for the owner, with the profile below: fill in everything the site needs, and make sure the account exists and is signed in.`,
        facts,
        startUrl: target.url,
        hosts: target.hosts,
        values,
        files,
        lessons
      }
    }
  }

  /**
   * Signing in to an account that has no credentials of its own (DEC-027): Threads through its Instagram account. Everything but the
   * password is gathered here; the returned function reads the Instagram password from the vault for this one mission. The password is bound
   * to the hosts of the Instagram account's platform: the toolbox refuses to type it on any other page, Threads' own included.
   */
  signIn(account: Account): () => Promise<Mission> {
    const { accounts, vault } = this.parts
    const via = this.signsInThrough(account)
    const login = via.loginName ?? via.email
    if (!login) throw new ApiError('no_email', `${via.label} has no login name or e-mail yet. ${account.label} signs in through it, so add that to ${via.label} first.`)
    const noPassword = `No password is saved for ${via.label}. ${account.label} signs in through it, so save its password first.`
    if (!vault.has(via)) throw new ApiError('no_password', noPassword)
    const target = accounts.signInTarget(account)
    const viaHosts = accounts.signInTarget(via).hosts
    const hosts = [...new Set([...target.hosts, ...viaHosts])]
    const through = { via, login, platform: platformName(account.platform), viaPlatform: platformName(via.platform), startUrl: target.url, hosts, viaHosts }

    return async () => {
      const password = await vault.password(via)
      if (password === null) throw new ApiError('no_password', noPassword)
      return signInBrief(through, password, this.lessonsFor(account))
    }
  }

  /** The account this one signs in through; refused in words when it has credentials of its own, or when none is chosen yet. */
  private signsInThrough(account: Account): Account {
    if (account.signsInVia) return this.parts.accounts.account(account.signsInVia)
    const wanted = presetFor(account.platform)?.signsInWith
    // An account made before the platform signed in through another one has no link yet: the way on is to choose the account, not a password.
    if (wanted) throw new ApiError('no_via', `${account.label} signs in through a ${platformName(wanted)} account, and none is chosen yet. Choose it in the account first.`)
    throw new ApiError('invalid_input', `${account.label} has credentials of its own: sign in with its saved password, or in its browser.`)
  }

  /** The profile of an account that is already signed in: the about-text, the place, the website and the picture (DEC-019). */
  profile(account: Account): Mission {
    const profile = this.parts.profiles.approved(account)
    const target = this.parts.accounts.signInTarget(account)
    const platform = platformName(account.platform)
    const facts = this.contextFacts(account, platform)
    facts.push(...profileFacts(profile))
    return {
      goal: `The account on ${platform} already exists and is signed in. Find where this site lets the account edit its own profile (look for it yourself: the avatar or the account menu, "Profile", "Edit profile", "Settings", "Account"; no address is given) and fill in every profile field the site has from the profile below: the display name, the first and last name, the about-text (bio, description, headline), the place, the website, the birthday, the gender and the picture.`,
      facts,
      startUrl: target.url,
      hosts: target.hosts,
      values: {},
      files: pageMediaFiles(this.parts.profiles, profile),
      lessons: this.lessonsFor(account),
      rules: [
        'Change only the profile fields named in the facts. Do not change the e-mail address, the password, the user name or any privacy or security setting.',
        'If the site shows a sign-in page instead of the account, the account is not signed in: report needs_owner and say so.',
        'Every site keeps its profile in another place and names the fields differently (bio, about, description, headline, location, link, avatar, photo): match each value of the profile to the site\'s field by its meaning, and put a value only where it fits.',
        'The picture goes through browser_upload into a file input of the page (listed as input:file, even when the site hides it behind a button). Never click a photo button that opens a file chooser.',
        'A field the site does not have is skipped without a word; do not hunt for it. Save the profile if the site has a save button, then open the public profile page again and confirm the values are shown. Record what you filled with note_value.'
      ]
    }
  }

  /** What the owner knows about the account, the role and the product: the strategy the profile serves. */
  private contextFacts(account: Account, platform: string): string[] {
    const facts = [`The account is called "${account.label}" by the owner. It is used on ${platform}.`]
    if (account.role) facts.push(`It speaks as "${account.role.name}": ${account.role.voice}`)
    if (account.productId) {
      const product = found(() => this.core.repos.product(account.productId as string), 'The product')
      facts.push(`It is first used to promote "${product.name}"${product.websiteUrl ? ` (${product.websiteUrl})` : ''}.${product.description ? ` ${product.description.slice(0, MAX_FACT)}` : ''}`)
    }
    return facts
  }

  private lessonsFor(account: Account): string[] {
    return this.parts.lessons.forPlatform(account.platform).map((l) => l.rule)
  }
}
