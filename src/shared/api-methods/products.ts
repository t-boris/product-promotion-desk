import type { GoalMeasure, GoalProgress } from '../goal-target'
import type { PositioningAnswers } from '../positioning'
import type { ProductChoices, VenueState, VenueStep } from '../product-choices'
import type { ProductStrategyView, StrategyApplyResult, StrategyId } from '../promotion-strategies'
import type {
  AssistField, Claim, ClaimKind, ClaimSourceRef, ClaimStatus, GoalIdea, Id, PassportSection, PassportVersion, PassportView, PositioningView, Product,
  ProductSource, PromotionGoalInput, SourceKind, SourceScope
} from '../types'

export interface SourcePreview {
  /** Paths/URLs the AI will be allowed to read. */
  included: string[]
  /** Paths excluded by default rules or by the user (secrets, env files, dependencies, technical dirs). */
  excluded: { path: string; reason: string }[]
  summary: string
}

export interface ClaimInput {
  id?: Id
  section: PassportSection
  text: string
  kind?: ClaimKind
  sources?: ClaimSourceRef[]
}

/** A product: its sources, passport, goals, positioning, strategy and the owner’s choices for it. */
export interface ProductMethods {
  // products and passports (REQ-001)
  'products.list': [void, Product[]]
  'products.create': [{ name: string; websiteUrl?: string; description?: string }, Product]
  'products.update': [{ id: Id; name?: string; websiteUrl?: string | null; description?: string | null; addSiteLink?: boolean; tagSiteLink?: boolean; location?: string | null }, Product]
  'products.delete': [{ id: Id }, void]
  'products.saveGoal': [{ id: Id; goal: PromotionGoalInput }, Product]
  'products.removeGoal': [{ id: Id; goalId: Id }, Product]
  'sources.add': [{ productId: Id; kind: SourceKind; ref: string; label?: string; scope?: SourceScope | null }, ProductSource]
  /**
   * Corrects a source in place (BUG-034): the same checks as sources.add, the kind stays, and the id and the date it was
   * added are kept, so the statements that cite it keep their source. Refuses a source that mirrors the product's website
   * or description (`invalid_state`: those change with products.update) and a copy of another source (`conflict`).
   */
  'sources.update': [{ id: Id; ref: string; label?: string; scope?: SourceScope | null }, ProductSource]
  'sources.remove': [{ id: Id }, void]
  'sources.preview': [{ kind: SourceKind; ref: string; scope?: SourceScope | null }, SourcePreview]
  'analysis.start': [{ productId: Id }, PassportView]
  'analysis.stop': [{ productId: Id }, PassportView]
  'passport.get': [{ productId: Id }, PassportView]
  'passport.versions': [{ productId: Id }, PassportVersion[]]
  'passport.claim.save': [{ productId: Id; claim: ClaimInput }, Claim]
  'passport.claim.setStatus': [{ claimId: Id; status: ClaimStatus }, Claim]
  'passport.claim.delete': [{ claimId: Id }, void]
  'passport.approve': [{ productId: Id }, PassportVersion]
  /**
   * One AI idea for a promotion goal of this product, from its approved passport; null when the AI had no new safe idea.
   * `avoid` holds the ideas the owner has already seen, `hint` is the owner's own one-line preference. Nothing is saved.
   */
  'goals.suggest': [{ productId: Id; hint?: string; avoid?: string[] }, GoalIdea | null]
  /**
   * Reads the front page of the site at `url` (and a few related pages) and has the AI propose the product's name and a short description.
   * Null when the site says nothing usable about a product. Nothing is saved: the owner reads the proposal and creates the product.
   * Refused with site_unreadable when the site cannot be read, with engine_unavailable when no engine is ready or the engine can use tools
   * on this computer (such an engine is never shown a website), and like every AI help otherwise.
   */
  'products.draftFromSite': [{ url: string }, { name: string; description: string; websiteUrl: string } | null]
  /**
   * The AI writes the text of one field (`current` empty) or improves it (`current` filled, steered by the owner's `instruction`).
   * A product field takes `productId`; a channel field takes `channelId` (the product is the channel's). `around` is what the owner already
   * wrote in the other fields of the same form. Nothing is saved: the owner reads the text and
   * saves it with the form. Refused like every AI help: engine_unavailable, and not_found or invalid_input for a bad product or field.
   */
  'assist.refine': [{ field: AssistField; productId?: Id; channelId?: Id; current: string; instruction?: string; around?: { label: string; text: string }[] }, { text: string }]
  /** The positioning of a product (DEC-059): five answers, proposed by the AI from the approved passport, approved by the owner. */
  'positioning.get': [{ productId: Id }, PositioningView]
  'positioning.propose': [{ productId: Id }, PositioningView]
  'positioning.approve': [{ productId: Id; answers: PositioningAnswers }, PositioningView]
  'positioning.dismiss': [{ productId: Id }, PositioningView]
  /** Promotion strategy (DEC-101): systematized strategies with automatic AI selection and safe operational defaults. */
  'strategy.get': [{ productId: Id }, ProductStrategyView]
  'strategy.propose': [{ productId: Id }, ProductStrategyView]
  'strategy.autoSelect': [{ productId: Id; applyToChannels?: boolean }, StrategyApplyResult]
  'strategy.select': [{ productId: Id; primaryId: StrategyId; secondaryId?: StrategyId | null; rationale?: string; customNotes?: string }, ProductStrategyView]
  'strategy.apply': [{ productId: Id; applyToChannels?: boolean }, StrategyApplyResult]
  'strategy.dismiss': [{ productId: Id }, ProductStrategyView]
  'strategy.clear': [{ productId: Id }, ProductStrategyView]
  'goals.progress': [{ productId: Id }, GoalProgress[]]
  'goals.setTarget': [{ productId: Id; goalId: Id; target: { measure: GoalMeasure; number: number; by: string } | null }, GoalProgress[]]
  'choices.get': [{ productId: Id }, ProductChoices]
  'choices.set': [{ productId: Id; channelLimit?: number | null; lowTime?: boolean; software?: boolean }, ProductChoices]
  'choices.venues': [{ productId: Id }, VenueState[]]
  'choices.tickVenue': [{ productId: Id; venue: string; step: VenueStep; done: boolean }, VenueState[]]
}
