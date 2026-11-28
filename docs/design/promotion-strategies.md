# Promotion Strategies: Research, Systematization, and Automatic Selection

> Companion repo document to the owner's research artifact (`promotion-strategies-research.md`, 2026-11-28, `0.103.0`, `DEC-101`).

## 1. Frameworks Synthesized

- **Positioning before distribution** (April Dunford): alternatives → unique capability → value → best-fit audience → category.
- **50/50 rule & Bullseye channel focus** (Gabriel Weinberg & Justin Mares, *Traction*): test 2–3 promising channels cheaply, then concentrate effort on the 1–2 winners.
- **Early traction concentration** (Lenny Rachitsky, consumer & B2B studies): early growth almost always comes from 1–2 channels, never 5+ simultaneously.
- **Compounding Growth Loops over linear funnels** (Reforge): content/SEO loops, community trust loops, viral/shareable-output loops, paid capital loops, and sales loops.
- **2025–2026 distribution realities**: Generative Engine Optimization (GEO / AI search citations from Reddit, YouTube, and primary sources), anti-marketing / founder-led authenticity, micro-creator UGC, and Pinterest unbranded visual search with 4–6 week seasonal lead times.

## 2. Seven-Part Anatomy of Every Strategy

Every entry in `src/shared/promotion-strategies.ts` defines:
1. **Growth mechanism (loop)** — how output compounds into the next cycle.
2. **Demand surface** — `pull` (capturing active intent), `push` (creating discovery), or `hybrid`.
3. **Core value asset** — what the audience gets before buying.
4. **Channel focus & content-mix rhythm** — recommended platforms, Bullseye channel limit (`2`–`3`), and draft-only `product_post` / `own_update` / `showcase` intervals.
5. **Time-to-signal & half-life** — when early proof should show up.
6. **Leading signals (2–4 weeks)** — what Weekly Review judges progress by.
7. **Guardrails & anti-patterns** — platform and trust pitfalls to avoid.

## 3. Systematized Catalog (10 Strategies in 4 Families)

| Family | ID | Name | Mode | Recommended Platforms | Default Mix (days: post / update / showcase) |
|---|---|---|---|---|---|
| Human Trust & Conversations | `community_first` | Community-Led Trust | `in_app` | Reddit, Facebook, Telegram, Web forums | 14 / 14 / 21 |
| Human Trust & Conversations | `founder_public` | Founder-Led & Build in Public | `in_app` | X, LinkedIn, Threads, Telegram | 14 / 4 / 7 |
| Compounding Pull | `search_geo` | Search & AI-Answer Visibility (SEO + GEO) | `in_app` | Reddit, YouTube, LinkedIn, Web | 7 / 14 / 14 |
| Compounding Pull | `visual_seasonal` | Visual Discovery & Seasonal Calendar | `in_app` | Pinterest, Instagram, TikTok | 7 / 14 / 4 |
| Spikes & Product Loops | `launch_wave` | Launch-Wave & Directories | `in_app` | X, LinkedIn, Reddit (+ Launch Venues) | 7 / 3 / 5 |
| Spikes & Product Loops | `product_shareable` | Shareable Output & Free Tools (PLG) | `in_app` | Instagram, Threads, Pinterest, Reddit, X | 10 / 14 / 5 |
| Spikes & Product Loops | `short_video_creator` | Short-Form Video & Micro-Creators | `in_app` | Instagram, TikTok, YouTube, Facebook | 14 / 7 / 4 |
| Spikes & Product Loops | `audience_hub` | Owned Audience Hub & Editorial Cadence | `in_app` | Telegram, Facebook | 7 / 5 / 10 |
| External Advisory | `paid_performance` | Paid Acquisition Loops | `advisory` | External ad platforms (tested organically here) | 10 / 14 / 7 |
| External Advisory | `direct_partnerships` | Direct Sales, Partnerships & Offline | `advisory` | LinkedIn (+ People CRM, outside app) | 14 / 7 / 14 |

## 4. In-App Integration (`0.103.0`, `DEC-101`)

- **Schema**: migration `412` (`product_strategies` table in `src/core/db/migrations-lifecycle.ts`).
- **Core service**: `src/core/pipeline/strategy.ts` (`strategy.get`, `strategy.propose`, `strategy.autoSelect`, `strategy.select`, `strategy.apply`, `strategy.dismiss`, `strategy.clear`).
- **Prompt integration**: active strategy feeds `PublicationsFlow.suggest` (`draft-prompt.ts`), `SuggestionService.suggest` (`ai-help.ts`), `ChannelPlanService.prepare` (`ai-help.ts`), and `WeeklyReview` (`weekly-review.ts`).
- **Safe operational apply**: `strategy.apply` updates `product_choices` (`channelLimit`, `software` when `launch_wave`) and optionally sets draft-only `contentMix` rhythms on active channels — never approving, scheduling, or publishing anything automatically.
- **UI**: `Setup → Strategy` (`#/setup/strategy`, `src/renderer/src/pages/products/StrategyTab.tsx`).
