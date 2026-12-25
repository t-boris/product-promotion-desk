// How the owner gets the access token of a Page: the steps shown on the account's page.
import type { ApiAccess } from '../../core/ports'
import { looksLikeAccessToken } from './api'

export const DEVELOPERS = 'https://developers.facebook.com'

export const API: ApiAccess = {
  accountKind: 'Page',
  keyLabel: 'Page access token',
  steps: [
    {
      text: 'A Facebook Page has no separate email or password — you create and manage it from your own personal Facebook account (one personal account can manage Pages for all your products). If you do not have a Page for this product yet, create it here first.',
      url: 'https://www.facebook.com/pages/create',
      link: 'Open “Create a Page”'
    },
    {
      text: 'This API works for a Facebook Page only: a personal profile and a group have no API. Sign in to Facebook as the person who manages the Page and register as a developer. It is free.',
      url: `${DEVELOPERS}/async/registration`,
      link: 'Open Meta for Developers'
    },
    {
      text: 'Create an app: any name, and as its use case choose “Manage everything on your Page”. When it asks about a business portfolio, choose “I don’t want to connect a business portfolio yet”.',
      url: `${DEVELOPERS}/apps/creation/`,
      link: 'Open “Create an app”'
    },
    {
      text: 'In the app open “Use cases”, press “Customize” beside “Manage everything on your Page” and add six permissions: pages_show_list, pages_manage_posts, pages_read_engagement, pages_manage_engagement, pages_read_user_content and read_insights (pages_show_list lets me/accounts list your Pages; read_insights is for post views).',
      url: `${DEVELOPERS}/apps/`,
      link: 'Open your apps'
    },
    {
      text: 'In the Graph API Explorer choose your app, add the same six permissions (including pages_show_list) and also business_management, then get a token for yourself (“User Token”). Without business_management a Page that is inside a business portfolio is missing from me/accounts, and Facebook does not ask about Pages again later. Facebook asks which Pages to allow: choose yours. Copy the token it shows.',
      url: `${DEVELOPERS}/tools/explorer/`,
      link: 'Open the Graph API Explorer'
    },
    {
      text: 'Make it last: paste that token into the Access Token Debugger, press “Debug”, then “Extend Access Token”, and copy the long token. A token that was not extended stops working within hours.',
      url: `${DEVELOPERS}/tools/debug/accesstoken/`,
      link: 'Open the Access Token Debugger'
    },
    {
      text: 'Back in the Graph API Explorer paste the long token into “Access Token”, type me/accounts as the request and press “Submit”. The answer lists your Pages: copy the access_token of the Page this account is for, the one whose “name” is that Page (that token does not end). If your Page is not in the list, make sure it is a Facebook Page (personal profiles never appear there) and that the User Token has business_management.',
      url: `${DEVELOPERS}/tools/explorer/`,
      link: 'Open the Graph API Explorer'
    },
    {
      text: 'For everybody to see what the app posts, publish the app: “Publish”, then “Go live”. Facebook asks first for an app icon, a privacy policy address and a data deletion address. Until then only you and the other people of the app see those posts.',
      url: `${DEVELOPERS}/apps/`,
      link: 'Open your apps'
    },
    { text: 'Paste the Page access token below. It is kept in the vault of this Mac and is never shown again. Another Page needs a token of its own: each Page is an account of its own.' }
  ],
  keyLooksValid: looksLikeAccessToken
}
