// What the owner is told about connecting an X account: the steps in X's Developer Console and what X charges.
import { SIGN_IN_CALLBACK } from '../../core/net/sign-in-listener'
import type { ApiAccess } from '../../core/ports'

export const CONSOLE = 'https://console.x.com'

export const API: ApiAccess = {
  accountKind: 'developer app',
  keyLabel: 'Sign-in with X',
  keyName: 'sign-in with X',
  keyId: { label: 'Client ID', hint: 'From “Keys and tokens” of your app in X’s Developer Console. It is no secret; it is kept with the sign-in.' },
  signIn: { label: 'Sign in with X' },
  renewedOnUse: true,
  work: 'The app works on X as the signed-in account through X’s own API, with no browser: it posts, reads the replies people write to the account’s posts, sends your answers to them, and reads the numbers under each post. X charges your developer app for each of these.',
  steps: [
    {
      text: 'X’s API is paid from credits you buy in its Developer Console. By X’s price list of 28 November 2026: about $0.015 for each post this application makes ($0.20 for a post with a link) and $0.01 for each answer to a reply. Reading costs a tenth of a cent for each of the account’s posts and each reply to it on a day it is read (five times that when the app belongs to another account than the one that signs in), so the numbers of a post, read for 30 days, cost about $0.03; X may add up to a cent for the name of each person who wrote a reply, and takes about a cent on a day the application checks who signed in. Nothing is spent beyond the credits unless you turn on auto-recharge there. Open the console, signed in as the account that will post, and buy credits.',
      url: CONSOLE,
      link: 'Open X’s Developer Console'
    },
    {
      text: `Create an app there, or open the one you have. In its authentication settings turn on OAuth 2.0, choose the type “Native App”, and add this callback address exactly as it is written: ${SIGN_IN_CALLBACK}`,
      url: CONSOLE,
      link: 'Open X’s Developer Console'
    },
    { text: 'Copy the app’s “Client ID” from “Keys and tokens” and paste it below.' },
    {
      text: 'Press “Sign in with X”. X’s page opens in this account’s browser: sign in as the account that will post and press “Authorize app”. The application waits ten minutes for it, keeps what X gives in the vault of this Mac, and renews it by itself from then on.'
    }
  ],
  // Nothing is pasted for this account: what the vault keeps comes from the sign-in.
  keyLooksValid: () => false
}
