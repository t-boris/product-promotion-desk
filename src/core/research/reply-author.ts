// The account and community a linked thread was written with, as they are now, against how they were saved.

import { translateText } from '../../shared/i18n'
import type { ResearchDraftTarget, ResearchStudy } from '../../shared/research'
import type { Account, Id } from '../../shared/types'
import { channelLanguage } from '../assist/kit'
import { ChannelsStore } from '../channels/store'
import type { Core } from '../core'
import { normalizeIdentity, sha256 } from '../pipeline/util'

function currentTarget(core: Core, study: ResearchStudy, channelId: Id): ResearchDraftTarget | null {
  const channel = core.repos.listChannels().find((c) => c.id === channelId && c.productId === study.productId)
  if (!channel) return null
  let account: Account
  try {
    account = core.repos.account(channel.accountId)
  } catch {
    return null
  }
  const product = core.repos.product(study.productId)
  const profiles = new ChannelsStore(core.db, core.clock, core.repos)
  const profileKind = account.profileId ? profiles.profile(account.profileId)?.profile.kind ?? null : null
  const choice = {
    channelId: channel.id,
    platform: channel.platform,
    target: channel.target,
    destination: channel.url,
    accountId: account.id,
    author: account.identity || account.label,
    identity: account.identity,
    role: account.role?.name ?? null,
    profileKind,
    disclosure: `${translateText('Disclosure: I am affiliated with', channelLanguage(channel.settings.languages) === 'Russian' ? 'ru' : 'en')} ${product.name}.`
  }
  return { ...choice, key: sha256(JSON.stringify({ ...choice, profileId: account.profileId, kind: account.kind, label: account.label })) }
}

/** Whether the account that wrote the thread is still the one the channel works with. */
export function authorMatchesCurrent(core: Core, study: ResearchStudy, saved: ResearchDraftTarget): boolean {
  const current = currentTarget(core, study, saved.channelId)
  return !!current &&
    current.accountId === saved.accountId &&
    current.platform === saved.platform &&
    current.destination === saved.destination &&
    normalizeIdentity(current.identity) !== '' &&
    normalizeIdentity(current.identity) === normalizeIdentity(saved.identity)
}
