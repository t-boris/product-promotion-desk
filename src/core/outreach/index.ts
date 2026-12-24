// Work with companies (REQ-024..REQ-037): a campaign of a product from a question about a buyer to a repeat order. It writes no letter by itself and
// has no command that sends one.
import { ApiError } from '../../shared/api'
import type { CampaignRef } from '../../shared/outreach'
import type { Core } from '../core'
import { OutreachAi } from './ai'
import { OutreachBase } from './base'
import { OutreachCampaigns } from './campaigns'
import { OutreachCleanup } from './cleanup'
import { OutreachLetters } from './letters'
import { OutreachMailbox } from './mailbox'

export function register(core: Core): void {
  const base = new OutreachBase(core, core.outreachMail)
  const ai = new OutreachAi(base)
  const mailbox = new OutreachMailbox(base)
  const letters = new OutreachLetters(base, ai, mailbox)
  const campaigns = new OutreachCampaigns(base, ai, mailbox, letters, core.siteProbe)
  base.cleanup = new OutreachCleanup(core, (ref) => campaigns.aggregate(ref))
  // Before anything is shown and before any mail is read, also when this database was just restored from a copy.
  base.cleanup.overdue()
  // A search the closing of the application cut off is waiting again.
  core.db.prepare("UPDATE outreach_records SET data_json = json_set(data_json, '$.status', 'waiting') WHERE kind = 'query' AND json_extract(data_json, '$.status') = 'running'").run()
  core.services.outreach = {
    cleanUp: () => base.cleanup.run(),
    checkDue: (stop) => mailbox.checkDue(stop),
    releaseProduct: (productId) => campaigns.releaseProduct(productId),
    home: (productId) => campaigns.home(productId),
    notifyThrough: (sink) => { base.sink = sink }
  }
  core.onShutdown(async () => {
    base.closing = true
    for (const { abort } of base.jobs.values()) abort.abort()
    await base.idle()
  })
  /** Every change answers with the campaign as it is after it. */
  const then = <A extends CampaignRef>(work: (args: A) => unknown) => async (args: A) => {
    await work(args)
    return campaigns.view(args)
  }
  core.router.register({
    'outreach.home': ({ productId }) => campaigns.home(productId),
    'outreach.get': (ref) => campaigns.view(ref),
    'outreach.create': ({ productId, input }) => campaigns.create(productId, input),
    'outreach.update': then((a) => campaigns.update(a, a.input)),
    'outreach.pause': then((a) => campaigns.pause(a, a.paused)),
    'outreach.close': then((a) => campaigns.close(a)),
    'outreach.reopen': then((a) => campaigns.reopen(a)),
    'outreach.clean': then((a) => campaigns.cleanNow(a)),
    'outreach.delete': (ref) => campaigns.remove(ref),
    'outreach.stop': then((a) => { base.campaign(a); base.stop(a.campaignId) }),
    'outreach.forgetComputer': then(async (a) => { base.campaign(a); base.cleanup.forgetComputer(a.computerId); await base.cleanup.run(true) }),
    'outreach.research': then((a) => campaigns.research(a, a.choice)),
    'outreach.plan': then((a) => campaigns.plan(a)),
    'outreach.search': then((a) => campaigns.search(a, a.queryIds)),
    'outreach.link': then((a) => campaigns.addLink(a, a.input)),
    'outreach.finding': then((a) => campaigns.correctFinding(a, a.id, a.input)),
    'outreach.options': then((a) => campaigns.propose(a)),
    'outreach.choose': then((a) => campaigns.choose(a, a.id, a.reason)),
    'outreach.offer': then((a) => campaigns.saveOffer(a, a.input)),
    'outreach.criterion': then((a) => campaigns.setCriterion(a, a.input)),
    'outreach.brand': ({ productId, input }) => campaigns.saveBrand(productId, input),
    'outreach.site': ({ productId }) => campaigns.checkSite(productId),
    'outreach.companies.find': then((a) => campaigns.findCompanies(a)),
    'outreach.company.save': then((a) => campaigns.saveCompany(a, a.id, a.input)),
    'outreach.company.decide': then((a) => campaigns.decide(a, a.id, a.group, a.reason)),
    'outreach.company.remove': then((a) => campaigns.removeCompany(a, a.id)),
    'outreach.contact.save': then((a) => campaigns.saveContact(a, a.companyId, a.input)),
    'outreach.contact': then((a) => campaigns.contact(a, a.companyId, a.contactId, a.action)),
    'outreach.block': then((a) => campaigns.block(a.productId, a.address)),
    'outreach.unblock': then((a) => campaigns.unblock(a.productId, a.id)),
    'outreach.mailbox.connect': async ({ productId, input }) => { await mailbox.connect(productId, input); return mailbox.view(productId) },
    'outreach.mailbox.drafts': ({ productId, enabled }) => { mailbox.setDrafts(productId, enabled); return mailbox.view(productId) },
    'outreach.mailbox.disconnect': ({ productId }) => { mailbox.disconnect(base.product(productId)); return mailbox.view(productId) },
    'outreach.sent.find': (a) => mailbox.findSent(a, a.input),
    'outreach.sent.link': (a) => mailbox.linkSent(a, a.choices),
    'outreach.sent.owner': then((a) => mailbox.ownerSent(a, a.input)),
    'outreach.sent.unlink': then((a) => campaigns.unlinkSend(a, a.id)),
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
    'outreach.drafts.resolve': then((a) => letters.resolve(a, a.id, a.decision)),
    'outreach.watch': then((a) => mailbox.setWatch(a, a.input)),
    'outreach.check': then((a) => mailbox.check(a)),
    'outreach.event.link': then((a) => mailbox.link(a, a.id, a.companyId, a.reason)),
    'outreach.event.label': then((a) => mailbox.label(a, a.id, a.input)),
    'outreach.event.seen': then((a) => mailbox.seen(a, a.id)),
    'outreach.event.words': (a) => mailbox.words(a, a.id),
    'outreach.record.save': then((a) => campaigns.saveRecord(a, a.kind, a.id, a.companyId, a.input)),
    'outreach.record.remove': then((a) => campaigns.removeRecord(a, a.kind, a.id)),
    'outreach.snapshot': then((a) => campaigns.snapshot(a, a.decision)),
    'outreach.export.text': (a) => ({ text: campaigns.exportText(a).text }),
    'outreach.export': async (a) => {
      const { name, text } = campaigns.exportText(a)
      if (!core.mediaTools) throw new ApiError('unavailable', 'A file cannot be saved from here.')
      return { path: await core.mediaTools.save({ bytes: Buffer.from(text, 'utf8') }, name) }
    },
    'outreach.inbox': ({ productId }) => campaigns.inbox(productId)
  })
}
