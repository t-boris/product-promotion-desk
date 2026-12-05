/**
 * An account that works with a key of a platform's API holds one place (a Facebook Page, an Instagram or Threads profile): the platform gives such
 * a key only to who runs the place, and the key reads and posts only there. Somebody else's public place is therefore never a channel of such an
 * account; it is watched by an account that works in the browser. These are the words for that, said at connecting and at the channel's check.
 */

import { CORRECT_ADDRESS_WAY } from './channel-address'

/** What the owner does about a channel that is another place than the key's: said the same way wherever the mismatch is found. */
export const wayForAnotherPlace = (platformLabel: string, noun: string): string =>
  `To watch a ${noun} that is not yours, use ${/^[aeiou]/i.test(platformLabel) ? 'an' : 'a'} ${platformLabel} account that works in the browser; if it is yours, save its own key on the account's page.`

/** At connecting (or moving a channel to the account): refused before the channel exists. */
export const keyPlaceRefusal = (args: { accountLabel: string; platformLabel: string; noun: string; name: string; own: string; address: string }): string =>
  `${args.accountLabel} works with the key of the ${args.noun} ${args.name} (${args.own}), and a key reads and posts only on its own ${args.noun}. ${args.address} is another one. ${wayForAnotherPlace(args.platformLabel, args.noun)}`

/** At the channel's check, for a channel that exists already. */
export const keyPlaceMismatch = (args: { platformLabel: string; noun: string; name: string; own: string; address: string }): string =>
  `The key of this account is the key of the ${args.noun} ${args.name} (${args.own}), and a key reads and posts only on its own ${args.noun}; this channel is ${args.address}. ${wayForAnotherPlace(args.platformLabel, args.noun)} The channel moves to another account with “Change” beside its account, or ${CORRECT_ADDRESS_WAY}.`
