// How the owner gets an Instagram access token: the steps the account's page shows, and what a token looks like.
import type { ApiAccess } from '../../core/ports'
import { looksLikeInstagramToken } from './api'

export const DEVELOPERS = 'https://developers.facebook.com'

export const INSTAGRAM_ACCESS: ApiAccess = {
  accountKind: 'developer app',
  keyLabel: 'Instagram access token',
  keyName: 'Instagram access token',
  steps: [
    {
      text: 'Unlike a Facebook Page, an Instagram brand account is its own @handle (with its own login/email — you can use a +alias of your Gmail). The Instagram account must be a professional one (Business or Creator) and public. In Instagram’s settings look for “For professionals”, then “Account type and tools”: if it offers “Switch to professional account”, press it. It is free.',
      url: 'https://www.instagram.com/accounts/edit/',
      link: 'Open Instagram’s settings'
    },
    {
      text: 'Sign in to Facebook and register as a developer. It is free, and the Instagram account needs no Facebook Page for this.',
      url: `${DEVELOPERS}/async/registration`,
      link: 'Open Meta for Developers'
    },
    {
      text: 'Create an app: any name, and as its use case choose the one for Instagram (managing messages and content on Instagram).',
      url: `${DEVELOPERS}/apps/creation/`,
      link: 'Open “Create an app”'
    },
    {
      text: 'In the app open “Instagram”, then “API setup with Unified login” (newer Meta apps) or “API setup with Instagram login” (older apps). For Unified login, pick an “Instagram Login Compatible” configuration and save your own product website (https://…, NOT instagram.com) as the Redirect URL; ensure permissions include instagram_basic / instagram_business_basic, instagram_content_publish / instagram_business_content_publish, instagram_manage_comments / instagram_business_manage_comments and (optionally) insights.',
      url: `${DEVELOPERS}/apps/`,
      link: 'Open your apps'
    },
    {
      text: 'Scroll down to “Generate access tokens”, press “Add account” and log in to the professional Instagram account. Then press “Generate token” beside it and copy the token (both Unified Login EAA… tokens and Instagram Login IGAA… tokens work here).',
      url: `${DEVELOPERS}/apps/`,
      link: 'Open your apps'
    },
    {
      text: 'For everybody to see what the app posts, publish the app: “Publish”, then “Go live”. Meta asks first for an app icon, a privacy policy address and a data deletion address. Meta’s general rule is that until then only the people of the app see what it posts; its Instagram pages do not say it either way.',
      url: `${DEVELOPERS}/apps/`,
      link: 'Open your apps'
    },
    { text: 'Set up “A place for files” in this application’s Settings: Instagram takes every picture and video only from an address on the internet, so no post goes out without it.' },
    { text: 'Paste the token below. It is kept in the vault of this Mac and is never shown again. Another Instagram account needs a token of its own: each is an account of its own here.' }
  ],
  keyLooksValid: looksLikeInstagramToken
}
