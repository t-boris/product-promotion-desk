import type { ThemeView } from '../post-themes'
import type { CalendarKind } from '../seasonal'
import type { SiteVisitsView, VisitSource } from '../site-visits'
import type {
  AnswerCheckView, AudienceWordsView, Id, ListeningView, MetricSnapshot, OpportunityCard, OverviewView, PostResultsView, ResultsHistory, ResultsView,
  SeasonalView, WeeklyReviewView
} from '../types'

/** How the promotion of a product goes and what comes next: results, the weekly review, site visits, what is said elsewhere, themes and dates ahead. */
export interface PromotionMethods {
  // results (REQ-005)
  'results.get': [{ productId?: Id }, ResultsView]
  'results.refresh': [{ channelId: Id }, MetricSnapshot[]]
  /** Every kept reading of the product's channels over the last `days` days (1-365). Readings the platform did not give stay null. */
  'results.history': [{ productId: Id; days: number }, ResultsHistory]
  /** The posts the owner sent to a channel, with what the site shows under each (likes or points, comments, views) and how that changed. */
  'results.posts': [{ channelId: Id }, PostResultsView]
  /** Reads those numbers from the site now. */
  'results.readPosts': [{ channelId: Id }, PostResultsView]
  'answers.get': [{ productId: Id; runId?: Id | null }, AnswerCheckView]
  'answers.setQuestions': [{ productId: Id; questions: string[] }, AnswerCheckView]
  'answers.propose': [{ productId: Id }, string[]]
  'answers.ask': [{ productId: Id }, AnswerCheckView]
  'listening.get': [{ productId: Id }, ListeningView]
  'listening.setTerms': [{ productId: Id; phrases: string[]; competitors: string[] }, ListeningView]
  'listening.look': [{ productId: Id }, ListeningView]
  'listening.dismiss': [{ id: Id }, ListeningView]
  'visits.get': [{ productId: Id }, SiteVisitsView]
  'visits.setSource': [{ productId: Id; source: VisitSource; siteId?: string; host?: string; key?: string }, SiteVisitsView]
  'visits.read': [{ productId: Id }, SiteVisitsView]
  'themes.list': [{ productId: Id }, ThemeView[]]
  'themes.save': [{ productId: Id; id?: Id | null; name: string; message?: string; from: string; to: string }, ThemeView[]]
  'themes.remove': [{ id: Id }, { removed: true }]
  'seasonal.get': [{ productId: Id }, SeasonalView]
  'seasonal.setKinds': [{ productId: Id; kinds: CalendarKind[] }, SeasonalView]
  'seasonal.addDate': [{ productId: Id; name: string; month: number; day: number; year?: number | null }, SeasonalView]
  'seasonal.removeDate': [{ id: Id }, SeasonalView]
  'seasonal.skip': [{ productId: Id; eventKey: string; skipped: boolean }, SeasonalView]
  'seasonal.prepare': [{ productId: Id; eventKey: string; channelId: Id }, OpportunityCard]
  /** The audience's own words (DEC-059): questions, objections and phrases taken from the posts the Feed read, each with its posts. */
  'words.list': [{ productId: Id }, AudienceWordsView]
  'words.collect': [{ productId: Id }, AudienceWordsView]
  'words.remove': [{ id: Id }, AudienceWordsView]
  /** An AI draft of a post that answers an entry, for one channel. A draft only. */
  'words.suggestPost': [{ id: Id; channelId: Id }, OpportunityCard]
  /** The weekly review of a product (DEC-057): the page of a week (the one that ended last when none is named). */
  'weekly.get': [{ productId: Id; week?: string | null }, WeeklyReviewView]
  /** The AI writes what worked, what did not and one change, from the numbers the application counted. Nothing is posted or changed. */
  'weekly.prepare': [{ productId: Id; week?: string | null }, WeeklyReviewView]
  /** The owner's answer to the change: accept it, decline it, or write their own. */
  'weekly.decide': [{ productId: Id; week: string; decision: 'accept' | 'decline' | 'own'; text?: string }, WeeklyReviewView]
  /** The funnel, the channels, the attention items and the sends per day of one product over the last `days` days (1-365); `utcOffsetMinutes` is `-new Date().getTimezoneOffset()`. */
  'overview.get': [{ productId: Id; days: number; utcOffsetMinutes?: number }, OverviewView]
}
