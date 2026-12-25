import { requireText } from '../channels/errors'
import type { Id } from '../../shared/types'
import type { Core } from '../core'
import { BrowserWatchFlow } from './browser-watch'
import { DraftCheck } from './draft-check'
import { DraftHelp } from './draft-help'
import { FlairHelp } from './flair-help'
import { PostComposer } from './compose-flow'
import { SectionEditor } from './section-flow'
import { FindingPictures } from './finding-pictures'
import { accountHealth, setWarmUp } from './account-health'
import { AnswerCheck } from './answer-check'
import { outlineDraft, slidesOfCaption, wordsOfDraft } from './draft-outline'
import { translateDraft } from './draft-translate'
import { AudienceReads } from './audience'
import { AudienceWords } from './audience-words'
import { Listening } from './listening'
import { GoalTargets } from './goal-targets'
import { People } from './people'
import { PeopleBook } from './people-book'
import { PeopleSync } from './people-sync'
import { Choices } from './product-choices'
import { SiteVisits } from './site-visits'
import { Themes } from './themes'
import { SeasonalCalendar } from './seasonal'
import { buildCard } from './cards'
import { ChannelTrials } from './channel-trials'
import { Positioning } from './positioning'
import { PromotionStrategyService } from './strategy'
import { FeedAnalysis } from './feed-analysis'
import { WeeklyReview } from './weekly-review'
import { FindingAssistant } from './finding-assist'
import { FindingReply } from './finding-reply'
import { FindingSend } from './finding-send'
import { FindingTags } from './finding-tags'
import { FindingTranslate } from './finding-translate'
import { DraftingFlow } from './drafting'
import { FindingStore } from './findings'
import { registerFlowApi, type FlowServices } from './flow-api'
import { SendGate } from './gate'
import { Ingestor } from './ingest'
import { LoginWatch } from './login-watch'
import { MixFlow } from './mix'
import { MonitorFlow } from './monitor'
import { PostGroupsFlow } from './post-groups'
import { PublicationsFlow } from './publications'
import { QuickHelp } from './quick-help'
import { ReviewFlow } from './review'
import { SendingFlow } from './sending'
import { FlowStore } from './store'
import { TriageFlow } from './triage'
import { registerStudio } from '../studio'

/** What the parts of the flow are registered with: its services, and what reads the posts of the Feed after a look. */
interface Flow extends FlowServices {
  feedAnalysis: FeedAnalysis
  tags: FindingTags
  peopleBook: PeopleBook
}

/**
 * Registers the discussion → draft → approval → sending flow (I-4, I-5, I-6): the monitor, drafting, review,
 * gate and sending services (attached to `core.services`) and the opportunities.*, publications.*,
 * channels.discussions, channels.selectOlder, channels.activate, channels.checkNow and channels.setPaused handlers,
 * and drafts.refine (the AI writes or improves the text of a draft; nothing is saved), and quick.* (the AI in the quick-post composer).
 */
export function registerFlow(core: Core): void {
  // The audience's own words (DEC-059) are taken from the posts the Feed read; the collection needs the publications flow, so it is made after it.
  let words: AudienceWords | null = null
  const flow = buildFlow(core, (productId) => words?.refreshSoon(productId))
  registerFlowApi(flow)
  const draftHelp = registerDraftWriting(flow)
  registerAnswering(flow)
  registerReading(flow)
  registerQuickHelp(flow)
  registerPostGroups(flow, draftHelp)
  registerPositioning(flow)
  registerStrategy(flow)
  words = registerAudienceWords(flow)
  registerAnswerCheck(flow)
  registerListening(flow)
  registerGoalsAndVisits(flow)
  registerChoicesAndThemes(flow)
  registerPeople(flow)
  registerDraftReading(flow)
  registerAccountHealth(flow)
  registerSeasonalCalendar(flow)
  registerChannelTrials(flow)
  registerWeeklyReview(flow)
  registerMix(flow)
  registerDraftCheck(flow)
  // The Studio (DEC-103): the ideas a product keeps for its posts; a post saved from one is linked to it by the two create handlers above.
  registerStudio(core)
}

/** Makes the services of the flow and attaches them to `core.services`. `refreshWords` is told of a product whose Feed a look changed. */
function buildFlow(core: Core, refreshWords: (productId: Id) => void): Flow {
  const store = new FlowStore(core)
  // The people met: every reader of a site hands what it read to the one book; the sync fills it from the comments stored.
  const peopleBook = new PeopleBook(core)
  core.services.people = { book: peopleBook, sync: new PeopleSync(core, peopleBook) }
  const review = new ReviewFlow(core, store)
  const ingestor = new Ingestor(core, store, review)
  const gate = new SendGate(core, store)
  const watch = new LoginWatch(core, store)
  const sending = new SendingFlow(core, store, { gate, review, ingestor, watch })
  const findings = new FindingStore(core)
  const triage = new TriageFlow(core, store, findings, ingestor)
  const pictures = new FindingPictures(core, findings)
  // The analysis of the whole Feed: made on the owner's press, and again after a look when the posts changed.
  const feedAnalysis = new FeedAnalysis(core, findings)
  // The tags of the posts: given by the AI to the noted posts that have none, again after a look.
  const tags = new FindingTags(core, findings)
  const watcher = new BrowserWatchFlow(core, store, { findings, ingestor, pictures }, (productId) => {
    tags.refreshSoon(productId)
    feedAnalysis.refreshSoon(productId)
    refreshWords(productId)
  })
  const monitor = new MonitorFlow(core, store, { ingestor, watch, triage, browserWatch: watcher })
  const drafting = new DraftingFlow(core, store, review, sending)
  const publications = new PublicationsFlow(core, store)

  core.services.pipeline = review
  core.services.monitor = monitor
  core.services.drafting = drafting
  core.services.sending = sending

  return { core, store, review, monitor, drafting, sending, publications, findings, watcher, pictures, feedAnalysis, tags, peopleBook }
}

/** The AI's help with the text of a draft: nothing of it is saved or sent. */
function registerDraftWriting({ core, store }: Flow): DraftHelp {
  const draftHelp = new DraftHelp(core, store)
  core.router.register({ 'drafts.refine': (args) => draftHelp.refine(args) })
  // The Flair line of the post editor: what the community offers (read-only, kept ten minutes) and the AI's proposal from that list.
  const flairHelp = new FlairHelp(core)
  core.router.register({ 'channels.postForm': (args) => flairHelp.postForm(args), 'drafts.suggestFlair': (args) => flairHelp.suggest(args) })
  // A post made from the owner's own material: files or a folder, what the post should be like, how long. Nothing is saved or sent.
  const postComposer = new PostComposer(core, store)
  core.router.register({ 'material.preview': (args) => postComposer.preview(args), 'drafts.compose': (args) => postComposer.compose(args) })
  // "Change a part": the AI changes the section the owner selected and nothing else; the owner sees old and new and decides.
  const sectionEditor = new SectionEditor(core, store)
  core.router.register({ 'drafts.editSection': (args) => sectionEditor.edit(args) })
  return draftHelp
}

/** Answering a post of the Feed: the text the AI writes, and the owner's answer sent, planned or kept. */
function registerAnswering({ core, store, findings, review }: Flow): void {
  // "Reply here" in the Feed: the AI writes the comment for one place of a thread it read. Nothing is stored or sent.
  const findingReply = new FindingReply(core, findings)
  core.router.register({ 'findings.writeReply': (args) => findingReply.write(args) })
  // Send in the same window: the owner's own text is put under the post or under the comment by the AI in the account's browser, on the owner's press.
  const findingSend = new FindingSend(core, store, findings, review)
  core.router.register({
    'findings.send': ({ id, place, text }) => findingSend.send({ id: requireText(id, 'The post'), place: place ?? null, text }),
    'findings.schedule': ({ id, place, text, at }) => findingSend.schedule({ id: requireText(id, 'The post'), place: place ?? null, text, at }),
    'findings.unschedule': ({ opportunityId }) => {
      findingSend.unschedule(requireText(opportunityId, 'The answer'))
      return { ok: true as const }
    },
    'findings.saveDraft': ({ id, place, text }) => findingSend.saveDraft({ id: requireText(id, 'The post'), place: place ?? null, text }),
    'findings.replies': ({ id }) => findingSend.replies(requireText(id, 'The post'))
  })
}

/** Reading the Feed: a post, the tags of the posts and the analysis of them all. */
function registerReading({ core, findings, watcher, tags, feedAnalysis }: Flow): void {
  // Reading a post in the language the owner reads: translating it and its comments, and the AI's explanation of it. No post is changed, nothing is posted or sent.
  const translate = new FindingTranslate(core, findings)
  const assistant = new FindingAssistant(core, findings, (finding) => watcher.readPost(finding))
  core.router.register({
    'findings.translation': (args) => translate.get(args),
    'findings.translate': (args) => translate.translate(args),
    'findings.assistance': (args) => assistant.get(args),
    'findings.assist': (args) => assistant.assist(args),
    'findings.tag': (args) => tags.tag(args),
    'tags.view': (args) => tags.view(args)
  })
  core.router.register({
    'feed.analysis': ({ productId, channelId, days }) => feedAnalysis.get({ productId, channelId: channelId ?? null, days }),
    'feed.analyze': ({ productId, channelId, days }) => feedAnalysis.run({ productId, channelId: channelId ?? null, days })
  })
}

/** The AI in the quick-post composer (REQ-004): the caption, the picture, the search for trends and the marketer. Nothing is stored. */
function registerQuickHelp({ core }: Flow): void {
  const quickHelp = new QuickHelp(core)
  core.router.register({
    'quick.caption': (args) => quickHelp.caption(args),
    'quick.picture': (args) => quickHelp.picture(args),
    'quick.assess': (args) => quickHelp.assess(args),
    'quick.trends': (args) => quickHelp.trends(args)
  })
}

function registerPostGroups({ core, store, review, sending, publications }: Flow, draftHelp: DraftHelp): void {
  const groups = new PostGroupsFlow(core, store, { review, sending, help: draftHelp, publications })
  repairSiteLinks(core, groups)
  core.router.register({
    'postGroups.create': async ({ productId, channelIds, draft, ideaId, sessionId, angleId, suggestionId }) => {
      // As for one channel (flow-api.ts): what the post names is checked first, and every version is linked to it.
      const link = ideaId === undefined && sessionId === undefined ? null : (core.services.studio?.forPost({ ideaId, sessionId, angleId, suggestionId }, productId) ?? null)
      const group = await groups.create(productId, channelIds, draft)
      link?.(group.versions.map((version) => version.card.opportunity.id))
      return group
    },
    'postGroups.extend': ({ opportunityId, channelIds }) => groups.extend(opportunityId, channelIds),
    'postGroups.get': ({ id }) => groups.get(id),
    'postGroups.list': ({ productId }) => groups.list(productId),
    'postGroups.channels': ({ productId, draft, chosen, from }) => groups.channels(productId, draft, chosen, from),
    'postGroups.adapt': ({ id, opportunityIds, force }) => groups.adapt(id, opportunityIds, force ?? false),
    'postGroups.approve': ({ id, seen }) => groups.approve(id, seen),
    'postGroups.schedule': ({ id, at, seen }) => groups.scheduleAll(id, at, seen),
    'postGroups.enqueue': ({ id, seen }) => groups.enqueueAll(id, seen),
    'postGroups.sendAll': ({ id }) => groups.sendAll(id),
    'postGroups.remove': ({ id }) => groups.remove(id)
  })
}

/** Versions stored before each channel had its own site link are given theirs when the application starts, in the background. */
function repairSiteLinks(core: Core, groups: PostGroupsFlow): void {
  void groups
    .giveVersionsTheirOwnSiteLinks()
    .then((fixed) => {
      if (fixed > 0) core.log.info('pipeline', `${fixed} post version(s) were given their own channel's site link`)
    })
    .catch((error) => core.log.warn('pipeline', `Giving post versions their own site link failed: ${error instanceof Error ? error.message : String(error)}`))
}

/** Positioning (DEC-059): five answers proposed from the approved passport and approved by the owner; the angle of the AI's proposed posts. */
function registerPositioning({ core }: Flow): void {
  const positioning = new Positioning(core)
  core.router.register({
    'positioning.get': (args) => positioning.get(args),
    'positioning.propose': (args) => positioning.propose(args),
    'positioning.approve': (args) => positioning.approve(args),
    'positioning.dismiss': (args) => positioning.dismiss(args)
  })
}

/** Promotion strategy (DEC-101): systematized catalog with automatic AI selection and safe operational defaults. */
function registerStrategy({ core }: Flow): void {
  const strategy = new PromotionStrategyService(core)
  core.router.register({
    'strategy.get': (args) => strategy.get(args),
    'strategy.propose': (args) => strategy.propose(args),
    'strategy.autoSelect': (args) => strategy.autoSelect(args),
    'strategy.select': (args) => strategy.select(args),
    'strategy.apply': (args) => strategy.apply(args),
    'strategy.dismiss': (args) => strategy.dismiss(args),
    'strategy.clear': (args) => strategy.clear(args)
  })
}

function registerAudienceWords({ core, store, findings, publications }: Flow): AudienceWords {
  const bank = new AudienceWords(core, findings, async (channelId, focus) => buildCard(core, store, await publications.suggest(channelId, { focus, origin: 'From the audience\'s words' })))
  core.router.register({
    'words.list': (args) => bank.view(args),
    'words.collect': (args) => bank.collect(args),
    'words.remove': (args) => bank.remove(args),
    'words.suggestPost': (args) => bank.suggestPost(args)
  })
  return bank
}

/** The AI-answer check (DEC-061): buyer questions asked through the engine with web search; the scheduler asks again after a month. */
function registerAnswerCheck({ core }: Flow): void {
  const answers = new AnswerCheck(core)
  core.services.answers = answers
  core.router.register({
    'answers.get': (args) => answers.view(args),
    'answers.setQuestions': (args) => answers.setQuestions(args),
    'answers.propose': (args) => answers.propose(args),
    'answers.ask': (args) => answers.ask(args)
  })
}

/** Wider listening (DEC-062): the product's name, phrases and competitors looked for on the open web; the scheduler looks again after a week. */
function registerListening({ core }: Flow): void {
  const listening = new Listening(core)
  core.services.listening = listening
  core.router.register({
    'listening.get': (args) => listening.view(args),
    'listening.setTerms': (args) => listening.setTerms(args),
    'listening.look': (args) => listening.look(args),
    'listening.dismiss': (args) => listening.dismiss(args)
  })
}

function registerGoalsAndVisits({ core }: Flow): void {
  // A goal's number and date (DEC-067): counted by the application; no AI.
  const goalTargets = new GoalTargets(core)
  core.router.register({
    'goals.progress': (args) => goalTargets.progress(args),
    'goals.setTarget': (args) => goalTargets.set(args)
  })
  // Site visits (DEC-073): read-only from the analytics service the owner named for the product; no AI.
  const visits = new SiteVisits(core)
  core.services.visits = visits
  core.router.register({
    'visits.get': (args) => visits.view(args),
    'visits.setSource': (args) => visits.setSource(args),
    'visits.read': (args) => visits.read(args)
  })
}

function registerChoicesAndThemes({ core }: Flow): void {
  // The owner's choices about how a product is worked (DEC-071): a channel limit shown, a week with no time, launch venues for software.
  const choices = new Choices(core)
  core.router.register({
    'choices.get': (args) => choices.get(args),
    'choices.set': (args) => choices.set(args),
    'choices.venues': (args) => choices.venues(args),
    'choices.tickVenue': (args) => choices.tickVenue(args)
  })
  // Themes (DEC-070): the owner's named stretches of days; the running one is given to the AI's proposed posts.
  const themes = new Themes(core)
  core.router.register({
    'themes.list': (args) => themes.list(args),
    'themes.save': (args) => themes.save(args),
    'themes.remove': (args) => themes.remove(args)
  })
}

/** The people met: those the owner typed (DEC-066) and those the application read of; the owner's notes on them. No AI, nothing posted. */
function registerPeople({ core, store, peopleBook }: Flow): void {
  const people = new People(core, peopleBook)
  const audience = new AudienceReads(core, store)
  core.services.audience = audience
  core.router.register({
    'people.list': (args) => people.list(args),
    'people.page': (args) => people.page(args),
    'people.get': (args) => people.get(args),
    'people.interactions': (args) => people.interactions(args),
    'people.save': (args) => people.save(args),
    'people.remove': (args) => people.remove(args),
    'people.join': (args) => people.join(args),
    'people.separate': (args) => people.separate(args),
    'people.joinCandidates': (args) => people.joinCandidates(args),
    // Who follows and who liked: read through the platform's API where it gives the list, else by the AI in the account's browser.
    'people.audienceState': (args) => audience.state({ productId: requireText(args?.productId, 'The product') }),
    'people.readAudience': (args) => audience.readNow({ productId: requireText(args?.productId, 'The product') })
  })
}

/** The editor's text given back in another form: translated, as an outline, as slides, as a topic and keywords. Nothing is stored. */
function registerDraftReading({ core }: Flow): void {
  core.router.register({
    // Translate my post (DEC-065): a translation of the editor's title and text; nothing is stored.
    'drafts.translate': (args) => translateDraft(core, args),
    'drafts.outline': (args) => outlineDraft(core, args),
    'drafts.slides': (args) => slidesOfCaption(core, args),
    'drafts.words': (args) => wordsOfDraft(core, args)
  })
}

/** Account health (DEC-064): the share of what an account sent that carries the product's site, and its channels' reach, counted on demand. */
function registerAccountHealth({ core }: Flow): void {
  core.router.register({ 'accounts.health': (args) => accountHealth(core, args), 'accounts.warmUp': (args) => setWarmUp(core, args) })
}

/** The seasonal calendar (DEC-060): computed and listed dates, the owner's own, and a draft per date and channel on the owner's press. */
function registerSeasonalCalendar({ core, store, publications }: Flow): void {
  const seasonal = new SeasonalCalendar(core, async (channelId, focus, origin) => buildCard(core, store, await publications.suggest(channelId, { focus, origin })))
  core.router.register({
    'seasonal.get': (args) => seasonal.view(args),
    'seasonal.setKinds': (args) => seasonal.setKinds(args),
    'seasonal.addDate': (args) => seasonal.addDate(args),
    'seasonal.removeDate': (args) => seasonal.removeDate(args),
    'seasonal.skip': (args) => seasonal.skip(args),
    'seasonal.prepare': (args) => seasonal.prepare(args)
  })
}

/** Channel trials (DEC-058): the terms written before the weeks are spent, the numbers counted, the owner's verdict. */
function registerChannelTrials({ core, store }: Flow): void {
  const trials = new ChannelTrials(core, store)
  core.router.register({
    'trials.get': ({ channelId }) => trials.view(channelId),
    'trials.start': (args) => trials.start(args),
    'trials.decide': (args) => trials.decide(args),
    'trials.propose': ({ channelId }) => trials.propose(channelId)
  })
}

/** The weekly review (DEC-057): the numbers are counted, the AI writes the words and one change, the owner answers. The scheduler prepares it on Monday. */
function registerWeeklyReview({ core }: Flow): void {
  const weekly = new WeeklyReview(core)
  core.services.weekly = weekly
  core.router.register({
    'weekly.get': (args) => weekly.get(args),
    'weekly.prepare': (args) => weekly.prepare(args),
    'weekly.decide': (args) => weekly.decide(args)
  })
}

/** The content mix (DEC-033): drafts only; the scheduler's mix job calls `runDue`. */
function registerMix({ core, store, publications }: Flow): void {
  const mix = new MixFlow(core, store, publications)
  core.services.mix = mix
  core.router.register({
    'mix.get': ({ channelId }) => mix.card(channelId),
    'mix.propose': ({ channelId }) => mix.propose(channelId),
    'updates.add': ({ productId, text }) => mix.addNote(productId, text),
    'updates.list': ({ productId }) => mix.listNotes(productId),
    'updates.remove': ({ id }) => mix.removeNote(id)
  })
}

function registerDraftCheck({ core, store }: Flow): void {
  const draftCheck = new DraftCheck(core, store)
  core.router.register({ 'drafts.check': (args) => draftCheck.check(args) })
}
