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
import { ChannelPlanService } from './plan'
import { LessonService } from './lessons'
import { MailService } from './mail'
import { MailboxService } from './mailboxes'
import { listPlatforms } from './platforms'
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

export function register(core: Core): void {
  for (const connector of core.connectors.list()) {
    if (usesStorage(connector)) connector.bindStorage({ db: core.db, clock: core.clock })
  }

  const store = new ChannelsStore(core.db, core.clock, core.repos)
  const accounts = new AccountsService(core, store)
  const channels = new ChannelService(core, store, accounts)
  reconcileChannels(core, store)
  const profiles = new ProfileService(core, accounts, { draftSiteProfile })
  const suggestions = new SuggestionService(core, { suggestChannels })
  const goalIdeas = new GoalIdeaService(core, { suggestGoal })
  const roles = new RoleSuggestionService(core, { suggestRoles })
  const plans = new ChannelPlanService(core, { planChannel }, store)
  const vault = new VaultService(core, accounts, store)
  const mailboxes = new MailboxService(core, store)
  const mail = new MailService(core, store, mailboxes)
  const signIn = new SignInService(core, accounts, vault, store)
  const people = new PersonProfileService(core, store, { proposeProfile })
  const lessons = new LessonService(core)
  // The account check before every mission on a channel (DEC-105), with the saved-password sign-in under the hourly rule of the automatic one.
  const checks = new AccountCheckService(core, signIn)
  channels.onAddressCorrected = (channelId) => checks.forgetChannel(channelId)
  const agent = new AgentRunService(core, accounts, vault, people, lessons, channels, checks)
  // An account found signed out gets one try with its saved password (DEC-014), without holding up the check that found it.
  accounts.onSignedOut = (account) => void signIn.maybeAutomatic(account)

  core.services.agent = agent
  core.services.postMissions = agent
  core.services.watchMissions = agent
  core.services.keys = new KeyRenewal(core)
  core.services.researchMissions = agent
  core.services.channels = {
    markCapabilityVerified: (channelId, key, detail) => channels.markCapabilityVerified(channelId, key, detail),
    preparePlan: (channelId) => plans.prepare({ channelId })
  }

  core.router.register({
    'accounts.list': () => accounts.list(),
    'accounts.create': (args) => accounts.create(args),
    'accounts.setEmail': (args) => accounts.setEmail(args),
    'accounts.proposeEmail': (args) => mailboxes.proposeEmail(args),
    'mailboxes.list': () => mailboxes.list(),
    'mailboxes.add': (args) => mailboxes.add(args),
    'mailboxes.remove': (args) => mailboxes.remove(args.id),
    'mailboxes.configureImap': (args) => mail.configureImap(args),
    'mailboxes.savePassword': (args) => mail.savePassword(args),
    'mailboxes.removePassword': (args) => mail.removePassword(args.id),
    'mailboxes.saveWebPassword': (args) => mail.saveWebPassword(args),
    'mailboxes.removeWebPassword': (args) => mail.removeWebPassword(args.id),
    'mailboxes.copyWebPassword': (args) => mail.copyWebPassword(args.id),
    'mailboxes.openBrowser': (args) => mail.openBrowser(args),
    'mailboxes.signIn': (args) => mail.signIn(args),
    'mailboxes.testImap': (args) => mail.testImap(args.id),
    'mailboxes.sync': (args) => mail.sync(args?.id),
    'mail.list': (args) => mail.list(args),
    'mail.readBody': (args) => mail.readBody(args.messageId),
    'mail.markRead': (args) => mail.markRead(args),
    'mail.codes': (args) => mail.lookupCodes(args),
    'accounts.remove': (args) => accounts.remove(args.id),
    'accounts.setRole': (args) => accounts.setRole(args),
    'accounts.suggestRoles': (args) => roles.suggest(args),
    'accounts.setProfile': (args) => accounts.setProfile(args),
    'accounts.rename': (args) => accounts.rename(args),
    'accounts.setKind': (args) => accounts.setKind(args),
    'accounts.setBrowser': (args) => accounts.setBrowser(args),
    'accounts.setAccess': (args) => accounts.setAccess(args),
    'accounts.setSignInVia': (args) => accounts.setSignInVia(args),
    'lessons.list': () => lessons.list(),
    'lessons.add': (args) => lessons.add(args),
    'lessons.save': (args) => lessons.save(args),
    'lessons.remove': (args) => lessons.remove(args),
    'profiles.list': () => people.list(),
    'profiles.get': (args) => people.get(args.id),
    'profiles.create': (args) => people.create(args),
    'profiles.propose': (args) => people.propose(args),
    'profiles.save': (args) => people.save(args),
    'profiles.approve': (args) => people.approve(args),
    'profiles.remove': (args) => people.remove(args),
    'profiles.makePicture': (args) => people.makePicture(args),
    'profiles.setPicture': (args) => people.setPicture(args),
    'profiles.picture': (args) => people.picture(args),
    'profiles.savePicture': (args) => people.savePicture(args),
    'profiles.makeCover': (args) => people.makeCover(args),
    'profiles.setCover': (args) => people.setCover(args),
    'profiles.cover': (args) => people.cover(args),
    'profiles.saveCover': (args) => people.saveCover(args),
    'platforms.list': () => listPlatforms(core.connectors),
    'accounts.openBrowser': (args) => accounts.openBrowser(args),
    'accounts.openAddress': (args) => accounts.openAddress(args),
    'accounts.browseChannels': (args) => accounts.browseChannels(args),
    'accounts.currentPage': (args) => accounts.currentPage(args.accountId),
    'accounts.browser': (args) => accounts.browserState(args.accountId),
    'accounts.showBrowser': (args) => accounts.showBrowser(args.accountId),
    'accounts.pageReport': (args) => accounts.pageReport(args.accountId),
    'accounts.takeControl': (args) => accounts.takeControl(args.accountId),
    'accounts.releaseControl': (args) => accounts.releaseControl(args.accountId),
    'accounts.checkLogin': (args) => accounts.checkLogin(args.accountId),
    'accounts.checkBrowserLogin': (args) => accounts.checkBrowserLogin(args.accountId),
    'accounts.resetBrowserSession': (args) => accounts.resetBrowserSession(args.accountId),
    'accounts.signIn': (args) => signIn.signIn(args.accountId, { openBrowser: args.openBrowser, url: args.url, fresh: args.fresh }),
    'agent.canStart': (args) => agent.canStart(args),
    'agent.start': (args) => agent.start(args),
    'agent.state': (args) => agent.state(args.accountId),
    'agent.stop': (args) => agent.stop(args.accountId),
    'agent.showBrowser': (args) => agent.showBrowser(args.accountId),
    'agent.answer': (args) => agent.answer(args),
    'agent.questions': () => agent.questions(),
    'vault.status': () => vault.status(),
    'vault.savePassword': (args) => vault.savePassword(args),
    'vault.saveApiKey': (args) => vault.saveApiKey(args),
    'vault.signIn': (args) => vault.signIn(args),
    'vault.stopSignIn': (args) => vault.stopSignIn(args.accountId),
    'vault.removePassword': (args) => vault.removePassword(args.accountId),
    'vault.revealPassword': (args) => vault.reveal(args.accountId),
    'vault.copyPassword': (args) => vault.copy(args.accountId),
    'channels.list': (args) => channels.list(args),
    'channels.connect': (args) => channels.connect(args),
    'channels.rename': (args) => channels.rename(args),
    'channels.setStarred': (args) => channels.setStarred(args),
    'channels.setOverviewHidden': (args) => channels.setOverviewHidden(args),
    'channels.setAccount': (args) => channels.setAccount(args),
    'channels.accountAddress': (args) => channels.accountAddress(args.channelId),
    'channels.useAccountAddress': (args) => channels.useAccountAddress(args),
    'channels.assess': (args) => channels.assess(args.channelId),
    'channels.publishingQuota': (args) => channels.publishingQuota(args.channelId),
    'channels.updateSettings': (args) => channels.updateSettings(args),
    'channels.setMode': (args) => channels.setMode(args),
    'channels.remove': (args) => channels.remove(args.id),
    'channels.suggest': (args) => suggestions.suggest(args),
    'goals.suggest': (args) => goalIdeas.suggest(args),
    'channels.preparePlan': (args) => plans.prepare(args),
    'channels.draftProfile': (args) => profiles.draftProfile(args),
    'channels.saveProfile': (args) => profiles.saveProfile(args),
    'channels.accountCheck': (args) => checks.view(args.channelId),
    'channels.notThisIdentity': (args) => checks.notThisOne(args.channelId),
    // The check alone, on the owner's press; it resolves when the check is over, with what the channel shows of it then.
    'channels.runAccountCheck': async (args) => {
      await agent.checkNow(args.channelId)
      return checks.view(args.channelId)
    }
  })
}
