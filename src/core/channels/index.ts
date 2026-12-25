// Channels module (I-3): accounts, channels, capability assessment (REQ-002).
//
// Registers the accounts.* and channels.* API handlers it owns and exposes `core.services.channels` to the sending
// service. channels.activate, setPaused, discussions, selectOlder and checkNow belong to the pipeline module.

import type { Core } from '../core'
import type { Clock, Connector } from '../ports'
import type { Db } from '../db/database'
import { AccountCheckService } from './account-checks'
import { AccountsService } from './accounts'
import { draftSiteProfile, planChannel, proposeProfile, suggestChannels, suggestGoal, suggestRoles } from './ai-help'
import { ChannelService } from './channel-service'
import { channelModuleHandlers, type ChannelServices } from './handlers'
import { ChannelPlanService } from './plan'
import { LessonService } from './lessons'
import { MailService } from './mail'
import { MailboxService } from './mailboxes'
import { PersonProfileService } from './person-profile'
import { reconcileChannels } from './reads'
import { ProfileService } from './profiles'
import { GoalIdeaService } from './goal-ideas'
import { RoleSuggestionService } from './roles'
import { AgentRunService } from './agent-runs'
import { SignInService } from './sign-in'
import { KeyRenewal } from './key-renewal'
import { ChannelsStore } from './store'
import { SuggestionService } from './suggestions'
import { VaultService } from './vault'

/** Connectors that keep data in the application database (the universal connector's site profiles) opt in with this. */
interface StorageUser {
  bindStorage(storage: { db: Db; clock: Clock }): void
}

const usesStorage = (connector: Connector): connector is Connector & StorageUser => typeof (connector as Partial<StorageUser>).bindStorage === 'function'

/** Makes the services of the module and connects them to each other. */
function createServices(core: Core): ChannelServices {
  const store = new ChannelsStore(core.db, core.clock, core.repos)
  const accounts = new AccountsService(core, store)
  const channels = new ChannelService(core, store, accounts)
  reconcileChannels(core, store)
  const vault = new VaultService(core, accounts, store)
  const mailboxes = new MailboxService(core, store)
  const signIn = new SignInService(core, accounts, vault, store)
  const people = new PersonProfileService(core, store, { proposeProfile })
  const lessons = new LessonService(core)
  // The account check before every mission on a channel (DEC-105), with the saved-password sign-in under the hourly rule of the automatic one.
  const checks = new AccountCheckService(core, signIn)
  channels.onAddressCorrected = (channelId) => checks.forgetChannel(channelId)
  // An account found signed out gets one try with its saved password (DEC-014), without holding up the check that found it.
  accounts.onSignedOut = (account) => void signIn.maybeAutomatic(account)

  return {
    accounts,
    channels,
    vault,
    mailboxes,
    signIn,
    people,
    lessons,
    checks,
    profiles: new ProfileService(core, accounts, { draftSiteProfile }),
    suggestions: new SuggestionService(core, { suggestChannels }),
    goalIdeas: new GoalIdeaService(core, { suggestGoal }),
    roles: new RoleSuggestionService(core, { suggestRoles }),
    plans: new ChannelPlanService(core, { planChannel }, store),
    mail: new MailService(core, store, mailboxes),
    agent: new AgentRunService(core, { accounts, vault, profiles: people, lessons, channels, checks }),
    connectors: core.connectors
  }
}

export function register(core: Core): void {
  for (const connector of core.connectors.list()) {
    if (usesStorage(connector)) connector.bindStorage({ db: core.db, clock: core.clock })
  }

  const services = createServices(core)
  const { agent, channels, plans } = services
  core.services.agent = agent
  core.services.postMissions = agent
  core.services.watchMissions = agent
  core.services.keys = new KeyRenewal(core)
  core.services.researchMissions = agent
  core.services.channels = {
    markCapabilityVerified: (channelId, key, detail) => channels.markCapabilityVerified(channelId, key, detail),
    preparePlan: (channelId) => plans.prepare({ channelId })
  }

  for (const handlers of channelModuleHandlers(services)) core.router.register(handlers)
}
