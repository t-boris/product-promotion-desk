// Work with companies (REQ-024..REQ-037): a campaign of a product from a question about a buyer to a repeat order. It writes no letter by itself and
// has no command that sends one.
import type { Core } from '../core'
import { OutreachAi } from './ai'
import { OutreachBase } from './base'
import { OutreachBrand } from './brand'
import { OutreachCampaigns } from './campaigns'
import { OutreachCleanup } from './cleanup'
import { OutreachCompanies } from './companies'
import { OutreachEvidence } from './evidence'
import { OutreachLetters } from './letters'
import { OutreachMailbox } from './mailbox'
import { OutreachRecords } from './records'
import { registerRoutes } from './routes'
import { OutreachStudy } from './study'
import { OutreachViews } from './view'

export function register(core: Core): void {
  const base = new OutreachBase(core, core.outreachMail)
  const ai = new OutreachAi(base)
  const mailbox = new OutreachMailbox(base)
  const letters = new OutreachLetters(base, ai, mailbox)
  const study = new OutreachStudy(base)
  const views = new OutreachViews(base, mailbox, letters, study)
  const campaigns = new OutreachCampaigns(base, mailbox, study, views)
  base.cleanup = new OutreachCleanup(core, (ref) => views.aggregate(ref))
  // Before anything is shown and before any mail is read, also when this database was just restored from a copy.
  base.cleanup.overdue()
  // A search the closing of the application cut off is waiting again.
  core.db.prepare("UPDATE outreach_records SET data_json = json_set(data_json, '$.status', 'waiting') WHERE kind = 'query' AND json_extract(data_json, '$.status') = 'running'").run()
  core.services.outreach = {
    cleanUp: () => base.cleanup.run(),
    checkDue: (stop) => mailbox.checkDue(stop),
    releaseProduct: (productId) => campaigns.releaseProduct(productId),
    home: (productId) => views.home(productId),
    notifyThrough: (sink) => { base.sink = sink }
  }
  core.onShutdown(async () => {
    base.closing = true
    for (const { abort } of base.jobs.values()) abort.abort()
    await base.idle()
  })
  registerRoutes({ core, base, mailbox, letters, study, views, campaigns, evidence: new OutreachEvidence(base, ai), brand: new OutreachBrand(base, core.siteProbe), companies: new OutreachCompanies(base, ai), records: new OutreachRecords(base) })
}
