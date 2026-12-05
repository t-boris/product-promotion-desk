/**
 * The account's own address offered to a channel (`channels.accountAddress`), and the words said about it. The server alone decides when it is
 * offered; `kind` says why, so the screen can word the two cases differently:
 *  - `same_place`: the platform cannot tell whether the channel is the place of the account's key (a newer Facebook Page has two numbers);
 *  - `other_profile`: the channel is the owner's own place of this account, and its address names another profile than the account is (a
 *    mistyped handle, for example): no key and no switch in the browser can make the account post there.
 */
export interface AccountAddressOffer {
  kind: 'same_place' | 'other_profile'
  /** What the account is called on the platform (its handle or name). */
  name: string
  /** The account's own address, which the channel takes on the owner's press. */
  url: string
}

/** The button of the `other_profile` offer; the stop messages name it, so the owner finds the way out where the stop is said. */
export const CORRECT_ADDRESS = "Correct the channel's address"

/** How every message that stops on such an address ends. */
export const CORRECT_ADDRESS_WAY = `press ${CORRECT_ADDRESS} on the channel's card`

/** Why a post approved for the old address waits for the owner again: an approval covers one address, and the address is another now. */
export const ADDRESS_CORRECTED_REASON = "The channel's address was corrected; approve again."

/** The one sentence beside the button: what the two addresses are, and what the press does. */
export const correctAddressNote = (channelUrl: string, offer: Pick<AccountAddressOffer, 'name' | 'url'>): string =>
  `The channel's address is ${channelUrl}, and the account is ${offer.name} (${offer.url}). Pressing the button makes the channel ${offer.url}: its history stays, and posts approved for the old address wait for your approval again.`
