// Looking up a sent message on the page of the account's own content that a site profile describes.

import type { ConnectorContext, PublishedRef, PublishRequest } from '../../core/ports'
import { createdMs, earliestCreation } from '../reconcile'
import { sameText } from '../text'
import { addressOf } from './address'
import type { ItemReader, SiteProfile } from './profile'
import { readItems, renderUrl, trustedUrl } from './profile-page'
import type { RawItem } from './reader'

export async function findInOwnContent(ctx: ConnectorContext, profile: SiteProfile, request: PublishRequest): Promise<PublishedRef | null> {
  const own = profile.ownContent
  if (!own) {
    // Not being able to look is different from "not published": throw so the outcome stays unresolved.
    throw new Error('The site profile cannot look up the account’s own publications; check the site manually.')
  }
  const floor = earliestCreation(request)
  requireTellingFields(own.reader, request)

  return ctx.session.withAgentControl(`find:${ctx.channel.id}`, async (page) => {
    const url = renderUrl(profile, own.url, { identity: ctx.account.identity ?? '', channelUrl: ctx.channel.url, target: addressOf(ctx.channel.url) })
    const items = await readItems(page, profile, own.reader, url, 50)
    const hits = items
      .filter((i) => i.id && createdMs(i.time) >= floor)
      .filter((i) => isRequested(i, request))
      .sort((a, b) => createdMs(a.time) - createdMs(b.time)) // the first thing created after the attempt is the likeliest result of it
    const hit = hits[0]
    return hit ? { url: trustedUrl(profile, hit.permalink) ? hit.permalink : ctx.channel.url, externalId: hit.id } : null
  })
}

/** Without these fields an old item with the same text cannot be told from the new one, and "not found" would be a guess. */
function requireTellingFields(reader: ItemReader, request: PublishRequest): void {
  if (!reader.time) throw new Error('The profile’s own-content reader has no time field, so new content cannot be told from older content; check the site manually.')
  if (request.kind === 'reply' && !reader.parentId) throw new Error('The profile’s own-content reader has no parent field, so a reply cannot be tied to the comment it answers; check the site manually.')
  if (request.kind === 'post' && request.title && !reader.title) throw new Error('The profile’s own-content reader has no title field, so a post cannot be recognized; check the site manually.')
}

/** Whether an item of the account carries the content of the request. */
function isRequested(item: RawItem, request: PublishRequest): boolean {
  if (request.kind === 'reply') return item.parentId === request.parentExternalId && sameText(item.body, request.text)
  return (!request.title || sameText(item.title, request.title)) && (!request.text.trim() || !item.body || sameText(item.body, request.text))
}
