// Mapping of a connector's login check to the account fields the rest of the application reads.

import type { AccountAccess, AccountStatus } from '../../shared/types'
import type { LoginState } from '../ports'

export interface LoginOutcome {
  status: AccountStatus
  /** The identity confirmed by this check; null when not signed in or not determinable. */
  identity: string | null
  detail: string
}

/** The account name the site showed, or null when it showed none. */
const shownIdentity = (state: LoginState): string | null => state.identity?.trim() || null

export function loginOutcome(state: LoginState): LoginOutcome {
  const seen = state.signal ? ` (${state.signal})` : ''
  if (state.captcha) {
    return { status: 'captcha', identity: null, detail: `The site asks for a human check (CAPTCHA)${seen}. Open the browser and complete it on the page.` }
  }
  if (!state.loggedIn) {
    return { status: 'login_required', identity: null, detail: `Not signed in${seen}. Open the browser and sign in on the site itself.` }
  }
  const identity = shownIdentity(state)
  return { status: 'ready', identity, detail: identity ? `Signed in as ${identity}.` : `Signed in, but the site did not reveal the account name${seen}.` }
}

interface CheckWords {
  refused: string
  signedIn: string
  signedInAs: string
  /** Said after `signedIn` when the site gave neither a name nor any other sign. */
  nameless: string
}

/** A key is "connected", a browser session is "signed in". */
const API_WORDS: CheckWords = { refused: 'Key not accepted', signedIn: 'Connected', signedInAs: 'Connected as', nameless: '' }
const BROWSER_WORDS: CheckWords = { refused: 'Not signed in', signedIn: 'Signed in', signedInAs: 'Signed in as', nameless: ' (account name not shown)' }

/** Short plain-language summary of what a sign-in check saw, persisted on the account (DEC-095). Never holds secrets. */
export function loginCheckNote(state: LoginState, access: AccountAccess = 'browser'): string {
  const words = access === 'api' ? API_WORDS : BROWSER_WORDS
  const signal = state.signal?.trim()
  const seen = signal ? ` (${signal})` : ''
  if (state.captcha) return `CAPTCHA requested${seen}`
  if (!state.loggedIn) return `${words.refused}${seen}`
  const identity = shownIdentity(state)
  return identity ? `${words.signedInAs} ${identity}` : `${words.signedIn}${seen || words.nameless}`
}
