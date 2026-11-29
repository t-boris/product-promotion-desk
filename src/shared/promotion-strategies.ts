// Systematized catalog of product promotion strategies (DEC-101, 0.103.0).
// Pure data + helpers shared by core and renderer (no Electron, network, or DB imports).
// Grounded in Reforge Growth Loops, Traction/Bullseye, Lenny Rachitsky's early traction studies,
// April Dunford's positioning, and 2025-2026 distribution practices (GEO/AI search, community trust,
// founder-led media, visual search, shareable product outputs).

import type { MixSetting } from './types'

export type PromoMixKind = 'product_post' | 'own_update' | 'showcase'

export const STRATEGY_FAMILIES = ['trust', 'pull', 'loops', 'external'] as const
export type StrategyFamily = (typeof STRATEGY_FAMILIES)[number]

export const STRATEGY_FAMILY_LABEL: Record<StrategyFamily, { title: string; subtitle: string }> = {
  trust: {
    title: 'Human Trust & Conversations',
    subtitle: 'Win trust through helpful answers in communities and a transparent founder voice.'
  },
  pull: {
    title: 'Compounding Search & Discovery',
    subtitle: 'Capture ongoing intent in search, AI answers (GEO), visual discovery, and seasonal peaks.'
  },
  loops: {
    title: 'Spikes, Video & Product Loops',
    subtitle: 'Drive waves via launches, shareable product outputs, short-form video, or an owned hub.'
  },
  external: {
    title: 'External Advisory (Outside the App)',
    subtitle: 'Primary execution happens in ad platforms or direct outreach; the app supports messaging and contacts.'
  }
}

export const STRATEGY_IDS = [
  'community_first',
  'founder_public',
  'search_geo',
  'visual_seasonal',
  'launch_wave',
  'product_shareable',
  'short_video_creator',
  'audience_hub',
  'paid_performance',
  'direct_partnerships'
] as const

export type StrategyId = (typeof STRATEGY_IDS)[number]

export type DemandType = 'pull' | 'push' | 'hybrid'
export type StrategyExecutionMode = 'in_app' | 'advisory'

export interface PromotionStrategy {
  id: StrategyId
  family: StrategyFamily
  name: string
  tagline: string
  summary: string
  /** How one cycle compounds into the next (Reforge growth loop). */
  mechanism: string
  demandType: DemandType
  timeToSignal: string
  bestFor: string
  /** The primary value artifact delivered before asking for a purchase. */
  coreAsset: string
  /** Ordered platform keys supported by the app that fit this strategy best. */
  recommendedPlatforms: readonly string[]
  /** Bullseye focus: recommended active channel limit. */
  recommendedChannelLimit: number
  /** True when the strategy benefits from enabling the Launch Venues checklist. */
  recommendedSoftware: boolean
  /** Draft-only content mix cadence suggested when applying this strategy to channels. */
  mixPreset: Record<PromoMixKind, { enabled: boolean; everyDays: number }>
  /** Concrete editorial rules fed into AI post drafting and channel planning. */
  postingGuidance: string
  /** How comments and threads should be handled under this strategy. */
  replyGuidance: string
  /** Leading metrics to watch in the first 2-4 weeks (fed into Weekly Review). */
  leadingSignals: readonly string[]
  /** Pitfalls that break reach or account safety in this strategy. */
  antiPatterns: readonly string[]
  /** 'in_app' = directly operable in Promotion Desk; 'advisory' = main work happens outside the app. */
  executionMode: StrategyExecutionMode
}

export const PROMOTION_STRATEGIES: readonly PromotionStrategy[] = [
  {
    id: 'community_first',
    family: 'trust',
    name: 'Community-Led Trust',
    tagline: 'Answer real questions where your audience already gathers, then earn curiosity.',
    summary:
      'Focus on existing niche communities (Reddit, forums, Facebook Groups, Telegram chats). Prioritize genuinely useful replies over frequent self-promotional posts so trust compounds and threads stay indexed.',
    mechanism: 'Helpful thread answer → upvotes & follow-up questions → profile/site visits & recurring citations in search and AI answers.',
    demandType: 'pull',
    timeToSignal: '2–4 weeks',
    bestFor: 'Niche consumer products, utilities, hobby/interest tools, and early-stage products with active online communities.',
    coreAsset: 'Specific, honest answers to real community questions + occasional deep-dive breakdown posts.',
    recommendedPlatforms: ['reddit', 'facebook', 'telegram', 'web'],
    recommendedChannelLimit: 2,
    recommendedSoftware: false,
    mixPreset: {
      product_post: { enabled: true, everyDays: 14 },
      own_update: { enabled: true, everyDays: 14 },
      showcase: { enabled: true, everyDays: 21 }
    },
    postingGuidance:
      'Lead with the community member’s problem or insight, never a pitch. Share concrete, verifiable experience or breakdowns; keep self-mentions modest and infrequent, and respect each platform’s link norms.',
    replyGuidance:
      'Prioritize Feed questions and replies under own posts within 48 hours. Give a complete answer first; mention the product only when an approved fact directly solves what was asked.',
    leadingSignals: ['Replies that earn follow-up questions or upvotes', 'Zero removed posts', 'Repeated buyer questions captured in Audience’s words'],
    antiPatterns: ['Dropping bare links in comments', 'Pretending to be an unrelated user', 'Posting identical copy across multiple subreddits'],
    executionMode: 'in_app'
  },
  {
    id: 'founder_public',
    family: 'trust',
    name: 'Founder-Led & Build in Public',
    tagline: 'Document the real journey, trade-offs, and lessons as a human creator.',
    summary:
      'People and social algorithms strongly prefer real individuals over faceless brand pages. Share transparent progress notes, decisions, mistakes, and concrete demos, and treat comment conversations as half the work.',
    mechanism: 'Consistent first-person updates & demos → replies & recurring conversations → trusted personal audience that tries every release.',
    demandType: 'push',
    timeToSignal: '3–6 weeks',
    bestFor: 'Indie software, AI tools, solo-founder SaaS, expert/creator products, and differentiated niche brands.',
    coreAsset: 'Short first-person build notes, behind-the-scenes decisions, lessons learned, and bite-sized product demos.',
    recommendedPlatforms: ['x', 'linkedin', 'threads', 'telegram'],
    recommendedChannelLimit: 2,
    recommendedSoftware: false,
    mixPreset: {
      product_post: { enabled: true, everyDays: 14 },
      own_update: { enabled: true, everyDays: 4 },
      showcase: { enabled: true, everyDays: 7 }
    },
    postingGuidance:
      'Write in a direct, human first-person voice about one concrete decision, trade-off, or tiny feature. Avoid corporate press-release tone and buzzwords; invite genuine feedback or comparison.',
    replyGuidance:
      'Reply to every comment within 48 hours as a peer, ask follow-up questions, and remember recurring supporters in People.',
    leadingSignals: ['Thoughtful replies from target buyers', 'Steady engagement above account baseline', 'Recurring contacts saved in People'],
    antiPatterns: ['Generic hype or corporate tone', 'Posting without replying in comments', 'Putting external links in every single post'],
    executionMode: 'in_app'
  },
  {
    id: 'search_geo',
    family: 'pull',
    name: 'Search & AI-Answer Visibility (SEO + GEO)',
    tagline: 'Become the clear first-hand answer cited by search engines and AI assistants.',
    summary:
      'Publish original, fact-backed answers to exact buyer questions on your site and high-citation platforms (Reddit, YouTube, LinkedIn). Track monthly visibility with the AI-answer check and close citation gaps.',
    mechanism: 'Buyer question → first-hand factual breakdown & third-party thread presence → search & LLM citations → compounding high-intent traffic.',
    demandType: 'pull',
    timeToSignal: '1–3 months',
    bestFor: 'Products people actively search for by problem or comparison: SaaS, utilities, educational tools, and reference services.',
    coreAsset: 'Structured, first-hand answers, honest comparisons, and detailed explanations grounded in Audience’s words.',
    recommendedPlatforms: ['reddit', 'youtube', 'linkedin', 'web'],
    recommendedChannelLimit: 2,
    recommendedSoftware: false,
    mixPreset: {
      product_post: { enabled: true, everyDays: 7 },
      own_update: { enabled: true, everyDays: 14 },
      showcase: { enabled: true, everyDays: 14 }
    },
    postingGuidance:
      'Anchor every post in a concrete buyer question or objection (prefer Audience’s words). Use clear structure, specific approved facts, and honest trade-offs — never thin filler.',
    replyGuidance:
      'Answer comparison and "what tool for X" threads clearly and accurately so the thread itself becomes a durable citation.',
    leadingSignals: ['Product named or cited more often in monthly AI-answer checks', 'Growth in site visits from search/forums', 'Long-tail replies on older posts'],
    antiPatterns: ['Mass-generated templated pages', 'Vague claims without specifics', 'Ignoring third-party discussions where LLMs read consensus'],
    executionMode: 'in_app'
  },
  {
    id: 'visual_seasonal',
    family: 'pull',
    name: 'Visual Discovery & Seasonal Calendar',
    tagline: 'Capture unbranded visual search and seasonal demand 4–6 weeks ahead.',
    summary:
      'Use Pinterest as a long-lived visual search engine alongside Instagram carousels/Reels. Plan around seasonal, gift, and calendar peaks 4–6 weeks early so pins and visual showcases compound for months.',
    mechanism: 'Keyword-rich visual pin/carousel published ahead of season → saves & algorithmic discovery → evergreen clicks over months.',
    demandType: 'pull',
    timeToSignal: '4–8 weeks',
    bestFor: 'Art, handmade goods, gifts, astrology/lifestyle niches, design-heavy consumer products, and visual workflows.',
    coreAsset: 'Vertical 2:3 pins, multi-image carousels, and process visuals showing the finished result in the opening seconds.',
    recommendedPlatforms: ['pinterest', 'instagram', 'tiktok'],
    recommendedChannelLimit: 2,
    recommendedSoftware: false,
    mixPreset: {
      product_post: { enabled: true, everyDays: 7 },
      own_update: { enabled: true, everyDays: 14 },
      showcase: { enabled: true, everyDays: 4 }
    },
    postingGuidance:
      'Lead with a vivid visual angle and clear searchable keywords in titles/captions. Tie posts to upcoming seasonal/calendar dates 4–6 weeks early; link directly on Pinterest and use "Link in bio" on Instagram.',
    replyGuidance:
      'Answer visual/product detail questions quickly (sizes, variations, how it works) and record buyer requests as Audience’s words.',
    leadingSignals: ['Pin impressions and saves growing past 30 days', 'Outbound clicks from Pinterest', 'Seasonal calendar drafts prepared on time'],
    antiPatterns: ['Publishing seasonal items the week of the holiday', 'Missing descriptive keywords in Pinterest titles', 'Cross-posting identical square graphics everywhere'],
    executionMode: 'in_app'
  },
  {
    id: 'launch_wave',
    family: 'loops',
    name: 'Launch-Wave & Directories',
    tagline: 'Coordinate focused launches across early-adopter venues and follow with build stories.',
    summary:
      'Build momentum through sequenced launches on Product Hunt, Show HN, Indie Hackers, BetaList, and AlternativeTo, backed by tight demo showcases, transparent launch-day replies, and honest post-mortems.',
    mechanism: 'Prepared launch page + live demo → concentrated early-adopter spike → feedback, backlinks, testimonials, and initial user base.',
    demandType: 'push',
    timeToSignal: '1–2 weeks',
    bestFor: 'New software tools, AI apps, developer utilities, and major version releases.',
    coreAsset: 'A concrete, try-it-now launch story, crisp screenshots/video demo, and a candid post-launch lessons recap.',
    recommendedPlatforms: ['x', 'linkedin', 'reddit'],
    recommendedChannelLimit: 3,
    recommendedSoftware: true,
    mixPreset: {
      product_post: { enabled: true, everyDays: 7 },
      own_update: { enabled: true, everyDays: 3 },
      showcase: { enabled: true, everyDays: 5 }
    },
    postingGuidance:
      'Focus on what the product lets someone try right now, why it was built, and concrete before/after workflow improvements. Follow each venue’s rules strictly (no AI copy on Hacker News, no vote solicitation).',
    replyGuidance:
      'Be present during launch windows to answer every question candidly, acknowledge limitations, and save happy early users in People.',
    leadingSignals: ['Launch-week site visits and sign-ups', 'Completed Launch Venues checklist', 'Early testimonials and bug/feature feedback'],
    antiPatterns: ['Asking for upvotes or engagement pods', 'Launching without a live demo or clear positioning', 'Disappearing right after launch day'],
    executionMode: 'in_app'
  },
  {
    id: 'product_shareable',
    family: 'loops',
    name: 'Shareable Output & Free Tools (PLG)',
    tagline: 'Turn concrete outputs, templates, or free mini-tools into natural word-of-mouth.',
    summary:
      'Highlight tangible, personal, or immediately useful outputs the product generates (charts, reports, templates, free calculators) so every post demonstrates real output people want to try and share with friends.',
    mechanism: 'Post shows compelling concrete output → reader tries free tool/output → shares personal result → brings next wave of users.',
    demandType: 'hybrid',
    timeToSignal: '2–6 weeks',
    bestFor: 'Products with personalized or visual outputs (natal charts, quizzes, generators, analyzers, Notion/design templates, free sidecar tools).',
    coreAsset: 'Concrete example outputs, mini-readings/audits, and free zero-friction entry points that showcase the product in action.',
    recommendedPlatforms: ['instagram', 'threads', 'pinterest', 'reddit', 'x'],
    recommendedChannelLimit: 2,
    recommendedSoftware: false,
    mixPreset: {
      product_post: { enabled: true, everyDays: 10 },
      own_update: { enabled: true, everyDays: 14 },
      showcase: { enabled: true, everyDays: 5 }
    },
    postingGuidance:
      'Show ONE specific, intriguing output or use case per post rather than listing features. Make it obvious what the reader can get for themselves in seconds.',
    replyGuidance:
      'When commenters ask "how do I check mine?" or react to an example, give a helpful mini-insight and guide them cleanly to try it.',
    leadingSignals: ['Shares, saves, and "how do I try this?" comments', 'High engagement on showcase posts vs generic product posts', 'Organic mentions in Wider listening'],
    antiPatterns: ['Listing abstract features instead of showing real outputs', 'Hiding the core value behind heavy friction before first taste'],
    executionMode: 'in_app'
  },
  {
    id: 'short_video_creator',
    family: 'loops',
    name: 'Short-Form Video & Micro-Creators',
    tagline: 'Hook cold audiences in 2 seconds with Reels/Shorts and partner with nano-creators.',
    summary:
      'Pair short, authentic process/result videos (Reels, TikTok, YouTube Shorts, Facebook Reels) with lightweight outreach and tracking of micro-creators (2k–10k followers) inside People.',
    mechanism: 'Visual hook in first 2s → algorithmic cold reach + micro-creator authentic reviews → awareness & social proof loop.',
    demandType: 'push',
    timeToSignal: '2–4 weeks',
    bestFor: 'Visual B2C products, handmade/art brands, consumer mobile apps, and products with satisfying transformations or demos.',
    coreAsset: '15–45s vertical video showing the finished outcome first, then the quick process or story.',
    recommendedPlatforms: ['instagram', 'tiktok', 'youtube', 'facebook'],
    recommendedChannelLimit: 2,
    recommendedSoftware: false,
    mixPreset: {
      product_post: { enabled: true, everyDays: 14 },
      own_update: { enabled: true, everyDays: 7 },
      showcase: { enabled: true, everyDays: 4 }
    },
    postingGuidance:
      'Write concise captions with a clear 1-line hook and visual shot idea (show result in the first 2 seconds). Keep copy punchy and native to vertical video feeds.',
    replyGuidance:
      'Jump into early comments within the first hours to keep conversation active; track interested micro-creators and permissions in People.',
    leadingSignals: ['Views and comments outperforming account baseline', 'Saves and shares on Reels/videos', 'Micro-creator collaborations tracked in People'],
    antiPatterns: ['Slow intros without an immediate visual hook', 'Re-uploading watermarked videos from another platform', 'Overly polished ad-like scripts'],
    executionMode: 'in_app'
  },
  {
    id: 'audience_hub',
    family: 'loops',
    name: 'Owned Audience Hub & Editorial Cadence',
    tagline: 'Build a direct-reach home channel with predictable series and loyal dialogue.',
    summary:
      'Gather readers into a direct channel you control (Telegram channel + discussion group, Facebook Page) anchored by recurring series, thematic campaigns, and timely replies so reach does not depend solely on volatile feeds.',
    mechanism: 'Predictable useful series → loyal subscribers & discussion threads → word-of-mouth forwards and reliable repeat launches.',
    demandType: 'hybrid',
    timeToSignal: '3–6 weeks',
    bestFor: 'Products with recurring reasons to return (forecasts, astrology, regular drops, content memberships, community apps).',
    coreAsset: 'Recurring editorial series (weekly digest, themed campaign, live Q&A) that readers look forward to.',
    recommendedPlatforms: ['telegram', 'facebook'],
    recommendedChannelLimit: 2,
    recommendedSoftware: false,
    mixPreset: {
      product_post: { enabled: true, everyDays: 7 },
      own_update: { enabled: true, everyDays: 5 },
      showcase: { enabled: true, everyDays: 10 }
    },
    postingGuidance:
      'Write like an ongoing publication for returning readers: clear series hooks, timely calendar ties, and one natural invitation to discuss in the comments.',
    replyGuidance:
      'Treat the discussion group/comments as the heart of the hub — reply promptly to every member and turn recurring questions into upcoming issues.',
    leadingSignals: ['Consistent comments/reactions per post', 'Steady weekly cadence with zero missed weeks', 'Returning commenters remembered in People'],
    antiPatterns: ['Using the channel only for bare sales announcements', 'Long silent gaps that break reader habit'],
    executionMode: 'in_app'
  },
  {
    id: 'paid_performance',
    family: 'external',
    name: 'Paid Acquisition Loops (Advisory)',
    tagline: 'Scale proven messaging with paid search or social ads once unit economics hold.',
    summary:
      'Primary execution lives outside this app (Google Ads, Meta Ads, Pinterest Ads). Use Promotion Desk as an organic testbed to validate angles, capture buyer wording in Audience’s words, and collect testimonials before spending.',
    mechanism: 'Paid ad → landing page conversion → profitable revenue → reinvested into higher-performing creatives.',
    demandType: 'hybrid',
    timeToSignal: '1–2 weeks (with ad spend)',
    bestFor: 'Products with validated conversion, clear LTV:CAC payback, and a dedicated ad budget.',
    coreAsset: 'High-converting creative angles tested organically first + crisp landing page proof.',
    recommendedPlatforms: ['instagram', 'facebook', 'pinterest'],
    recommendedChannelLimit: 2,
    recommendedSoftware: false,
    mixPreset: {
      product_post: { enabled: true, everyDays: 10 },
      own_update: { enabled: true, everyDays: 14 },
      showcase: { enabled: true, everyDays: 7 }
    },
    postingGuidance:
      'Test sharp, single-benefit hooks and objection-busters organically to discover which angles resonate before putting ad budget behind them externally.',
    replyGuidance:
      'Answer buyer objections under posts and save exact objections in Audience’s words to sharpen ad copy and landing pages.',
    leadingSignals: ['Organic angles with standout saves/clicks', 'Clear buyer objections catalogued', 'External ROAS / payback period'],
    antiPatterns: ['Buying ads before positioning and conversion are proven', 'Boosting vague brand posts without a measurable goal'],
    executionMode: 'advisory'
  },
  {
    id: 'direct_partnerships',
    family: 'external',
    name: 'Direct Sales, Partnerships & Offline (Advisory)',
    tagline: 'Win early B2B or curated deals via warm intros, partnerships, and marketplaces.',
    summary:
      'Primary execution happens outside this app (warm outreach, partner co-marketing, events, app stores / marketplaces). Use Promotion Desk to maintain credible LinkedIn/community presence and track contacts and follow-ups in People.',
    mechanism: 'Targeted warm outreach or partner intro → trust verified via public credibility → closed deal → referrals & case studies.',
    demandType: 'push',
    timeToSignal: '2–6 weeks',
    bestFor: 'High-ticket B2B tools, agencies, wholesale/gallery art partnerships, and marketplace-first products.',
    coreAsset: 'Credible public case notes, transparent positioning, and well-tracked relationships in People.',
    recommendedPlatforms: ['linkedin', 'reddit'],
    recommendedChannelLimit: 2,
    recommendedSoftware: false,
    mixPreset: {
      product_post: { enabled: true, everyDays: 14 },
      own_update: { enabled: true, everyDays: 7 },
      showcase: { enabled: true, everyDays: 14 }
    },
    postingGuidance:
      'Publish calm, high-credibility case notes, insights, and proof points that prospects see when they look up your profile after a conversation.',
    replyGuidance:
      'Build real peer rapport in comments and record every promising contact and promised follow-up in People.',
    leadingSignals: ['Warm introductions and partner replies (tracked in People)', 'Profile/site visits after outreach', 'Credibility posts live on LinkedIn'],
    antiPatterns: ['Mass cold DM spam (never automated here)', 'Generic pitches without researching the recipient'],
    executionMode: 'advisory'
  }
]

/** Strategies whose primary workflow is directly executed inside Product Promotion Desk. */
export const IN_APP_STRATEGIES: readonly PromotionStrategy[] = PROMOTION_STRATEGIES.filter((s) => s.executionMode === 'in_app')

export function isStrategyId(value: unknown): value is StrategyId {
  return typeof value === 'string' && (STRATEGY_IDS as readonly string[]).includes(value)
}

export function strategyById(id: string | null | undefined): PromotionStrategy | null {
  if (!id) return null
  return PROMOTION_STRATEGIES.find((s) => s.id === id) ?? null
}

/** Converts a strategy's content-mix preset into MixSetting[] for channel configuration. */
export function mixSettingsForStrategy(strategy: PromotionStrategy): MixSetting[] {
  return (['product_post', 'own_update', 'showcase'] as const).map((kind) => ({
    kind,
    enabled: strategy.mixPreset[kind].enabled,
    everyDays: strategy.mixPreset[kind].everyDays
  }))
}

/** Compact strategic guidance object passed into AI drafting, channel suggestions, planning, and weekly reviews. */
export interface ActiveStrategyBrief {
  id: StrategyId
  name: string
  secondaryName: string | null
  mechanism: string
  coreAsset: string
  recommendedPlatforms: string[]
  postingGuidance: string
  replyGuidance: string
  leadingSignals: string[]
  antiPatterns: string[]
  rationale: string
  customNotes: string
}

export function buildStrategyBrief(args: {
  activeId: StrategyId
  secondaryId: StrategyId | null
  rationale: string
  customNotes: string
}): ActiveStrategyBrief | null {
  const primary = strategyById(args.activeId)
  if (!primary) return null
  const secondary = args.secondaryId && args.secondaryId !== args.activeId ? strategyById(args.secondaryId) : null
  return {
    id: primary.id,
    name: primary.name,
    secondaryName: secondary?.name ?? null,
    mechanism: primary.mechanism,
    coreAsset: primary.coreAsset,
    recommendedPlatforms: [...primary.recommendedPlatforms],
    postingGuidance: primary.postingGuidance,
    replyGuidance: primary.replyGuidance,
    leadingSignals: [...primary.leadingSignals],
    antiPatterns: [...primary.antiPatterns],
    rationale: args.rationale.trim(),
    customNotes: args.customNotes.trim()
  }
}

export const MAX_STRATEGY_RATIONALE = 500
export const MAX_STRATEGY_NOTES = 600
export const MAX_STRATEGY_ALTERNATIVES = 2

export interface StrategyAlternative {
  id: StrategyId
  reason: string
}

export interface ProductStrategyView {
  productId: string
  activeId: StrategyId | null
  secondaryId: StrategyId | null
  rationale: string
  customNotes: string
  chosenBy: 'owner' | 'ai'
  chosenAt: string | null
  proposed: {
    primaryId: StrategyId
    secondaryId: StrategyId | null
    rationale: string
    alternatives: StrategyAlternative[]
    proposedAt: string
  } | null
  passportApproved: boolean
  activeChannels: number
}

export interface StrategyApplyResult {
  view: ProductStrategyView
  channelLimit: number
  software: boolean
  channelsUpdated: number
}
