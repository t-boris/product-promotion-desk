// How the owner connects a Threads profile through the API: the key the account's page asks for and the steps that lead to it.
import type { ApiAccess } from '../../core/ports'
import { looksLikeThreadsToken } from './api'

export const DEVELOPERS = 'https://developers.facebook.com'

export const API: ApiAccess = {
  accountKind: 'developer app',
  keyLabel: 'Threads access token',
  keyName: 'Threads access token',
  onceSecret: {
    label: 'Threads app secret',
    hint: 'Only when the token above is a short one (Threads gives it for an hour): the application sends the two to Threads once, keeps the 60-day token it answers with, and does not keep the secret. After that it renews the token by itself.'
  },
  steps: [
    {
      text: 'Sign in to Facebook and register as a developer. It is free. The Threads profile itself needs no change: a personal profile works.',
      url: `${DEVELOPERS}/async/registration`,
      link: 'Open Meta for Developers'
    },
    {
      text: 'Create an app: any name, and as its use case choose “Access the Threads API”.',
      url: `${DEVELOPERS}/apps/creation/`,
      link: 'Open “Create an app”'
    },
    {
      text: 'In the app open “Use cases”, press “Customize” beside “Access the Threads API” and add four permissions to threads_basic, which is there already: threads_content_publish, threads_read_replies, threads_manage_replies and threads_manage_insights.',
      url: `${DEVELOPERS}/apps/`,
      link: 'Open your apps'
    },
    {
      text: 'On the same page open “Settings”, press “Add or Remove Threads Test Users”, then “Add People”, choose “Threads Tester” and type the name of your Threads profile. Then accept the invitation in Threads: Settings, Account, “Website permissions”, “Invites”.',
      url: 'https://www.threads.com/settings/account',
      link: 'Open Threads’ account settings'
    },
    {
      text: 'Get a token for that profile. In the Graph API Explorer choose your app, switch it to Threads (the address field shows threads.net), add the same permissions and generate the token; it lasts an hour. If the “Settings” page of the use case offers to generate a token for your tester profile, that one works as well.',
      url: `${DEVELOPERS}/tools/explorer/`,
      link: 'Open the Graph API Explorer'
    },
    {
      text: 'Copy the “Threads app secret” of the app: “App settings”, “Basic”. It is not the “App secret” beside it: the app has two, and Threads takes only its own.',
      url: `${DEVELOPERS}/apps/`,
      link: 'Open your apps'
    },
    {
      text: 'For everybody to see what the app posts, publish the app: “Publish”, then “Go live”. Meta asks first for an app icon, a privacy policy address and a data deletion address. Until then only you and the other people of the app may see those posts.',
      url: `${DEVELOPERS}/apps/`,
      link: 'Open your apps'
    },
    { text: 'Paste the token and the secret below within the hour. The token is kept in the vault of this Mac and is never shown again; the secret is used once and not kept. Another profile needs a token of its own: each profile is an account of its own.' }
  ],
  keyLooksValid: looksLikeThreadsToken
}
