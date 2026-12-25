// An account worked through a platform's own API (DEC-055): what its key is, how the owner gets it, and how long it lasts.

import type { GuideStep } from '../../shared/types'

/** What a connector that works through a platform's own API says about itself (DEC-055): shown where the owner connects such an account. */
export interface ApiAccess {
  /** What the platform calls the account that holds the key, e.g. "bot". */
  accountKind: string
  /** What the key is called, e.g. "Bot token". */
  keyLabel: string
  /** The key's name inside a sentence, when lowering the label would lower a name ("Threads access token"). */
  keyName?: string
  /** What the owner does on the platform's side to get the key and let it work, in order; a step with an address opens in the account's own browser (DEC-074). */
  steps: GuideStep[]
  /** Whether a typed key looks like one, before it is saved. */
  keyLooksValid(key: string): boolean
  /**
   * A second secret asked beside the key and used once, to make the key last: it is sent to the platform with the key and kept nowhere (the
   * secret of a Threads app, which turns a token of an hour into one of 60 days).
   */
  onceSecret?: { label: string; hint: string }
  /**
   * A second value asked beside the key, required, that is no secret and is kept with the key: the id of the app the secret key belongs to
   * (Pinterest). The connector's `keyToKeep` gets both and says what the vault keeps.
   */
  keyId?: { label: string; hint: string }
  /**
   * The account is connected by allowing the application in a window of the platform (OAuth with a code and PKCE), not by a pasted key: the
   * words on the button. The connector then has `signInUrl` and `keyFromSignIn`, and what it keeps is never typed by the owner.
   */
  signIn?: { label: string }
  /** The kept key ends within hours: it is renewed (`renewKey`) whenever it is used and has ended, not only by the daily renewal. */
  renewedOnUse?: true
  /** What the application does through this kind of account, said where no key is saved yet. Absent: it posts, reads comments and answers. */
  work?: string
  /**
   * The platform's keys end this many days after they are made, and it gives an app of this kind no way to renew one (a LinkedIn access token,
   * 60). The application counts from the day the key was saved, shows the day on the account's page and tells the owner a week ahead (DEC-084).
   */
  keyDays?: number
}

/** What a sign-in through the platform's window is started with: the id of the owner's app, where the platform answers, and the two random words of the exchange. */
export interface SignInAsk {
  keyId: string
  redirectUri: string
  state: string
  /** The S256 challenge of the verifier (PKCE). */
  challenge: string
}

/** What the platform sent back, with what the exchange for a key needs. */
export interface SignInAnswer {
  keyId: string
  redirectUri: string
  code: string
  verifier: string
}

/** The key the vault keeps for an API account, and when the platform stops accepting it (null when the platform did not say). */
export interface KeptKey {
  key: string
  expiresAt: string | null
}

/** What the application remembers of a kept key: when it was saved or last renewed, and when it ends as far as the platform said. Null: not known. */
export interface KeyTimes {
  changedAt: string | null
  expiresAt: string | null
}
