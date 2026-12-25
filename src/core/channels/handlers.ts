// The API calls the channels module answers, by subject: each hands its arguments to the service that does the work.

import type { Handlers } from '../api/router'
import type { Core } from '../core'
import type { AccountCheckService } from './account-checks'
import type { AccountsService } from './accounts'
import type { AgentRunService } from './agent-runs'
import type { ChannelService } from './channel-service'
import type { GoalIdeaService } from './goal-ideas'
import type { LessonService } from './lessons'
import type { MailService } from './mail'
import type { MailboxService } from './mailboxes'
import type { PersonProfileService } from './person-profile'
import type { ChannelPlanService } from './plan'
import type { ProfileService } from './profiles'
import type { RoleSuggestionService } from './roles'
import type { SignInService } from './sign-in'
import type { SuggestionService } from './suggestions'
import type { VaultService } from './vault'
import { listPlatforms } from './platforms'

/** The services of the module, as `register` wires them, and the connectors the platforms are listed from. */
export interface ChannelServices {
  accounts: AccountsService
  agent: AgentRunService
  channels: ChannelService
  checks: AccountCheckService
  goalIdeas: GoalIdeaService
  lessons: LessonService
  mail: MailService
  mailboxes: MailboxService
  people: PersonProfileService
  plans: ChannelPlanService
  profiles: ProfileService
  roles: RoleSuggestionService
  signIn: SignInService
  suggestions: SuggestionService
  vault: VaultService
  connectors: Core['connectors']
}

/** The accounts themselves: who they are and how they work. */
function accountHandlers({ accounts, roles, connectors }: ChannelServices): Handlers {
  return {
    'accounts.list': () => accounts.list(),
    'accounts.create': (args) => accounts.create(args),
    'accounts.setEmail': (args) => accounts.setEmail(args),
    'accounts.remove': (args) => accounts.remove(args.id),
    'accounts.setRole': (args) => accounts.setRole(args),
    'accounts.suggestRoles': (args) => roles.suggest(args),
    'accounts.setProfile': (args) => accounts.setProfile(args),
    'accounts.rename': (args) => accounts.rename(args),
    'accounts.setKind': (args) => accounts.setKind(args),
    'accounts.setBrowser': (args) => accounts.setBrowser(args),
    'accounts.setAccess': (args) => accounts.setAccess(args),
    'accounts.setSignInVia': (args) => accounts.setSignInVia(args),
    'platforms.list': () => listPlatforms(connectors)
  }
}

/** The account's own browser: its windows, who controls it, and whether it is signed in. */
function accountBrowserHandlers({ accounts, signIn }: ChannelServices): Handlers {
  return {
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
    'accounts.signIn': (args) => signIn.signIn(args.accountId, { openBrowser: args.openBrowser, url: args.url, fresh: args.fresh })
  }
}

/** Mailboxes and the mail in them. */
function mailHandlers({ mail, mailboxes }: ChannelServices): Handlers {
  return {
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
    'mail.codes': (args) => mail.lookupCodes(args)
  }
}

/** The people the accounts are, and the rules the AI was taught. */
function profileHandlers({ lessons, people }: ChannelServices): Handlers {
  return {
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
    'profiles.saveCover': (args) => people.saveCover(args)
  }
}

/** The AI at work in an account, and the saved passwords. */
function agentHandlers({ agent, vault }: ChannelServices): Handlers {
  return {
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
    'vault.copyPassword': (args) => vault.copy(args.accountId)
  }
}

/** Channels, and the ideas for them. */
function channelHandlers({ agent, channels, checks, goalIdeas, plans, profiles, suggestions }: ChannelServices): Handlers {
  return {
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
  }
}

/** Every handler of the module, in tables of one subject each. */
export function channelModuleHandlers(services: ChannelServices): Handlers[] {
  return [accountHandlers(services), accountBrowserHandlers(services), mailHandlers(services), profileHandlers(services), agentHandlers(services), channelHandlers(services)]
}
