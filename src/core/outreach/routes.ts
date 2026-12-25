// The calls of the work with companies, by the part that answers them.
import { ApiError } from '../../shared/api'
import type { CampaignRef, CampaignView } from '../../shared/outreach'
import type { Handlers } from '../api/router'
import type { Core } from '../core'
import type { OutreachBase } from './base'
import type { OutreachBrand } from './brand'
import type { OutreachCampaigns } from './campaigns'
import type { OutreachCompanies } from './companies'
import type { OutreachEvidence } from './evidence'
import { campaignText } from './export'
import type { OutreachLetters } from './letters'
import type { OutreachMailbox } from './mailbox'
import type { OutreachRecords } from './records'
import type { OutreachStudy } from './study'
import type { OutreachViews } from './view'

export interface OutreachParts {
  core: Core
  base: OutreachBase
  mailbox: OutreachMailbox
  letters: OutreachLetters
  study: OutreachStudy
  views: OutreachViews
  campaigns: OutreachCampaigns
  evidence: OutreachEvidence
  brand: OutreachBrand
  companies: OutreachCompanies
  records: OutreachRecords
}
type Then = <A extends CampaignRef>(work: (args: A) => unknown) => (args: A) => Promise<CampaignView>
type Parts = OutreachParts & { then: Then }

const campaignRoutes = ({ base, campaigns, views, then }: Parts): Handlers => ({
  'outreach.home': ({ productId }) => views.home(productId),
  'outreach.get': (ref) => views.view(ref),
  'outreach.create': ({ productId, input }) => campaigns.create(productId, input),
  'outreach.update': then((a) => campaigns.update(a, a.input)),
  'outreach.pause': then((a) => campaigns.pause(a, a.paused)),
  'outreach.close': then((a) => campaigns.close(a)),
  'outreach.reopen': then((a) => campaigns.reopen(a)),
  'outreach.clean': then((a) => campaigns.cleanNow(a)),
  'outreach.delete': (ref) => campaigns.remove(ref),
  'outreach.stop': then((a) => { base.campaign(a); base.stop(a.campaignId) }),
  'outreach.forgetComputer': then(async (a) => { base.campaign(a); base.cleanup.forgetComputer(a.computerId); await base.cleanup.run(true) })
})

const evidenceRoutes = ({ study, evidence, campaigns, then }: Parts): Handlers => ({
  'outreach.research': then((a) => study.choose(a, a.choice)),
  'outreach.plan': then((a) => evidence.plan(a)),
  'outreach.search': then((a) => evidence.search(a, a.queryIds)),
  'outreach.link': then((a) => evidence.addLink(a, a.input)),
  'outreach.finding': then((a) => evidence.correctFinding(a, a.id, a.input)),
  'outreach.options': then((a) => evidence.propose(a)),
  'outreach.choose': then((a) => evidence.choose(a, a.id, a.reason)),
  'outreach.offer': then((a) => evidence.saveOffer(a, a.input)),
  'outreach.criterion': then((a) => campaigns.setCriterion(a, a.input))
})

const companyRoutes = ({ brand, companies, then }: Parts): Handlers => ({
  'outreach.brand': ({ productId, input }) => brand.saveBrand(productId, input),
  'outreach.site': ({ productId }) => brand.checkSite(productId),
  'outreach.companies.find': then((a) => companies.findCompanies(a)),
  'outreach.company.save': then((a) => companies.saveCompany(a, a.id, a.input)),
  'outreach.company.decide': then((a) => companies.decide(a, a.id, a.group, a.reason)),
  'outreach.company.remove': then((a) => companies.removeCompany(a, a.id)),
  'outreach.contact.save': then((a) => companies.saveContact(a, a.companyId, a.input)),
  'outreach.contact': then((a) => companies.contact(a, a.companyId, a.contactId, a.action)),
  'outreach.block': then((a) => companies.block(a.productId, a.address)),
  'outreach.unblock': then((a) => companies.unblock(a.productId, a.id))
})

/** The working mailbox, the letters that were sent and the mail that came. */
const mailRoutes = ({ base, mailbox, companies, then }: Parts): Handlers => ({
  'outreach.mailbox.connect': async ({ productId, input }) => { await mailbox.connect(productId, input); return mailbox.view(productId) },
  'outreach.mailbox.drafts': ({ productId, enabled }) => { mailbox.setDrafts(productId, enabled); return mailbox.view(productId) },
  'outreach.mailbox.disconnect': ({ productId }) => { mailbox.disconnect(base.product(productId)); return mailbox.view(productId) },
  'outreach.sent.find': (a) => mailbox.findSent(a, a.input),
  'outreach.sent.link': (a) => mailbox.linkSent(a, a.choices),
  'outreach.sent.owner': then((a) => mailbox.ownerSent(a, a.input)),
  'outreach.sent.unlink': then((a) => companies.unlinkSend(a, a.id)),
  'outreach.watch': then((a) => mailbox.setWatch(a, a.input)),
  'outreach.check': then((a) => mailbox.check(a)),
  'outreach.event.link': then((a) => mailbox.link(a, a.id, a.companyId, a.reason)),
  'outreach.event.label': then((a) => mailbox.label(a, a.id, a.input)),
  'outreach.event.seen': then((a) => mailbox.seen(a, a.id)),
  'outreach.event.words': (a) => mailbox.words(a, a.id)
})

const letterRoutes = ({ letters, then }: Parts): Handlers => ({
  'outreach.letters.write': then((a) => letters.write(a, a.companyIds)),
  'outreach.letters.reply': then((a) => letters.reply(a, a.companyId, a.task)),
  'outreach.letters.rewrite': then((a) => letters.rewrite(a, a.letterIds, a.how)),
  'outreach.letters.edit': then((a) => letters.edit(a, a.id, a.input)),
  'outreach.letters.approve': then((a) => letters.approve(a, a.letterIds)),
  'outreach.letters.restore': then((a) => letters.restore(a, a.id, a.version)),
  'outreach.letters.complete': then((a) => letters.addMissing(a, a.letterIds)),
  'outreach.letters.fact': then((a) => letters.confirmFact(a, a.id, a.index, a.source)),
  'outreach.letters.remove': then((a) => letters.remove(a, a.id)),
  'outreach.drafts.plan': (a) => letters.plan(a, a.letterIds),
  'outreach.drafts.save': then((a) => letters.save(a, a.letterIds)),
  'outreach.drafts.check': then((a) => letters.checkDrafts(a)),
  'outreach.drafts.compare': (a) => letters.compare(a, a.id),
  'outreach.drafts.resolve': then((a) => letters.resolve(a, a.id, a.decision))
})

/** What the owner writes down, and what leaves the campaign as its result. */
const resultRoutes = ({ core, campaigns, records, views, then }: Parts): Handlers => ({
  'outreach.record.save': then((a) => records.saveRecord(a, a.kind, a.id, a.companyId, a.input)),
  'outreach.record.remove': then((a) => records.removeRecord(a, a.kind, a.id)),
  'outreach.snapshot': then((a) => campaigns.snapshot(a, a.decision)),
  'outreach.export.text': (a) => ({ text: campaignText(views.view(a)).text }),
  'outreach.export': async (a) => {
    const { name, text } = campaignText(views.view(a))
    if (!core.mediaTools) throw new ApiError('unavailable', 'A file cannot be saved from here.')
    return { path: await core.mediaTools.save({ bytes: Buffer.from(text, 'utf8') }, name) }
  },
  'outreach.inbox': ({ productId }) => views.inbox(productId)
})

export function registerRoutes(parts: OutreachParts): void {
  /** Every change answers with the campaign as it is after it. */
  const then: Then = (work) => async (args) => {
    await work(args)
    return parts.views.view(args)
  }
  for (const routes of [campaignRoutes, evidenceRoutes, companyRoutes, mailRoutes, letterRoutes, resultRoutes]) parts.core.router.register(routes({ ...parts, then }))
}
