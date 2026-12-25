---
type: feature
id: agency-partnerships-and-custom-strategies-that-drive-work
title: Agency Partnerships and custom strategies that drive Work with companies
status: draft
owner: Boris Tsekinovsky
created: 2026-12-25
provenance: Created from the feature intake
understanding:
  Problem: known
  Target Users: known
  Primary Workflow: known
  Permissions: known
  Failure Scenarios: partial
  Data Model: known
  Notifications: n/a
  Security: known
  Analytics: known
  Dependencies: known
  Acceptance Criteria: known
schema: 1
ui_change: yes
understanding_notes:
  Problem: Стратегия помечена как внешняя, не участвует в автоподборе и не управляет «Работой с компаниями».
  Target Users: Владелец продукта. Первый пример — FairBuild и маркетинговые агентства США.
  Primary Workflow: Восемь этапов партнёрства. При активации приложение готовит кампанию, вы её подтверждаете.
  Permissions: Кампания, замена выбранной вами стратегии и удаление записи партнёра — только после вашего подтверждения.
  Failure Scenarios: Учтены неполные данные, неизвестные затраты и отказ от предложения ИИ. Остальные крайние случаи найдёт проверка спецификации.
  Data Model: "Запись партнёра хранится, пока вы её не удалите. Предположение, которое вы ещё не подтвердили: собственная стратегия принадлежит одному продукту."
  Notifications: "Отдельные уведомления не нужны: наступившее условие пересмотра видно в самой стратегии."
  Security: Контакты и переписка удаляются как сейчас, переписка не передаётся ИИ, запрет на обращения сохраняется.
  Analytics: Показатель из списка с порогом и сроком приложение проверяет само. Свой текст проверяете вы.
  Dependencies: Нужны «Работа с компаниями», каталог стратегий и автоподбор. Правило удаления через 90 дней (DEC-104) нужно дополнить исключением для записей партнёров.
  Acceptance Criteria: Критерии есть у всех семи требований, ответы на последние вопросы в них учтены.
questions_left: 0
issue: "#55"
---

# Agency Partnerships and custom strategies that drive Work with companies

## Idea

Add a built-in, in-app strategy "Agency Partnerships" (channel partnerships) whose cycle is: find suitable agencies → study their clients and projects → personalised offer → free prototype → demo to the agency's client → first paid order → repeat orders → permanent partner. One agency can open access to the needs of many of its clients.

Also let the owner create custom strategies described by business parameters: target segment, decision maker, reason to reach out, first offer, acquisition channel, trust-support channel, first-success criterion, commercial success, main metric, economics and revision conditions. FairBuild is the first example.

Both kinds of strategy connect directly to the existing research, campaigns and results of Work with companies, so the chosen strategy directs that work instead of only guiding posts.

## Problem

1. The strategy closest to FairBuild, `direct_partnerships`, is marked as external advice and tells the owner that the main work happens outside the app. Work with companies already covers most of that work, but the chosen strategy does not direct it.
2. AI selection can choose only 8 of the 10 strategies. Both external ones are excluded, so "Re-select automatically" would replace a partnership strategy with a publication-oriented one.
3. A strategy is described and applied mainly through publications: platforms, channel limit, post rhythm and posting guidance. For FairBuild, publications only support trust; the result is paying partner agencies.

## Scope

**In**
- A built-in in-app strategy "Agency Partnerships" with the eight-stage cycle from the request.
- Creating and editing custom strategies with the eleven parameters from the request.
- A link between the strategy and the product's research, campaigns and results, visible from both sides.
- Strategy progress by partnership stage, the main metric, and profit per agency including human time.
- Revision conditions set in advance and shown against actual results.
- AI selection that can consider partnership work.
- Publications as a supporting trust channel (LinkedIn for FairBuild).

**Out**
- Sending emails automatically: the owner still sends from Gmail.
- Automated LinkedIn messages or mass cold messaging.
- Passing correspondence to AI.
- Building the prototype, fulfilling orders and invoicing.
- Running paid ads inside the app; `paid_performance` stays advisory.
- Rebuilding the existing Work with companies sections.

**Decided**
- The existing `direct_partnerships` strategy stays in the catalog as advisory. Its description is narrowed to warm intros, events and marketplaces and points to Agency Partnerships for work with agencies. Products that have it active are offered the switch, and nothing changes without the owner's confirmation. (DEC-121)

**Open assumptions (not confirmed by the owner)**
- A custom strategy belongs to one product, as campaigns do.

## Existing behaviour

- The catalog has 10 fixed strategies in 4 families: 8 are `in_app` and 2 are `advisory` (`paid_performance`, `direct_partnerships`). The external family is described as "Primary execution happens in ad platforms or direct outreach". There are no custom strategies. (`src/shared/promotion-strategies.ts`)
- Both AI actions, "Propose for review" and auto-select, use only the 8 in-app strategies. An answer naming an external strategy is rejected. The owner can still choose any of the 10 manually. (`src/core/pipeline/strategy.ts`)
- Auto-select replaces the active strategy at once, including one chosen by the owner, and applies its defaults. It keeps the owner's notes. "Propose for review" does not change the active strategy. (`src/core/pipeline/strategy.ts`)
- Applying a strategy sets the channel limit, the launch-venue option and the draft post rhythm of the product's channels. It does nothing in Work with companies and never approves, schedules or publishes. (`src/core/pipeline/strategy.ts`)
- The active strategy guides post drafts, channel suggestions, channel plans and the Weekly Review; the assistant also receives it as a product fact. (`docs/design/promotion-strategies.md; src/core/assistant/facts.ts`)
- The Strategy step shows the AI buttons, the active strategy with an optional secondary one, the owner's notes and the catalog. (`src/renderer/src/pages/products/StrategyTab.tsx; src/renderer/src/pages/products/ActiveStrategy.tsx`)
- Work with companies has the sections Market, Offer, Companies, Letters, Replies and Result. A product can have several campaigns, and a campaign can start from a saved study conclusion. No file of the outreach module mentions a strategy. (`src/shared/outreach.ts; src/core/outreach/`)
- A campaign already stores question, decision, geography, company type, buyer role and trigger. Its criterion can be a reply, a task, a task with a meeting date, a showing, a payment or a repeat, with a threshold and a period. (`src/shared/outreach.ts`)
- The campaign funnel already counts companies at sent, replied, task, shown, paid and repeat. It also measures repeat orders within 30 days of the first paid delivery. There is no permanent-partner stage and no total across campaigns. (`src/shared/outreach-metrics.ts`)
- Costs are recorded per task: revenue, machine costs, fixes, five kinds of human time and an hourly rate. An unknown cost keeps the result unknown instead of counting as zero. (`src/shared/outreach-records.ts; src/shared/outreach-metrics.ts`)
- The FairBuild pilot criterion is accepted: at least one agency gives a concrete task and a meeting date within 14 days. Payment and repeat are judged separately. (`docs/features/b2b-agency-outreach/decisions/DEC-103.md`)
- 90 days after a campaign is closed, its company cards, orders, payments and costs are deleted. Only campaign totals and do-not-contact records remain, and a late repeat order cannot be linked. (`docs/features/b2b-agency-outreach/decisions/DEC-104.md`) This feature adds one exception: the partner record of an agency with a confirmed payment is kept with its company, orders, payments and costs. Later orders and payments go to that record and do not change the closed campaign's totals. (DEC-120)
- The owner records continue, change, stop or insufficient data with grounds and a next step. The screen states that the application does not decide for the owner. (`src/renderer/src/pages/outreach/Conclusion.tsx`)
- The owner sends letters from Gmail personally, and incoming correspondence is not used as AI context. (`docs/features/b2b-agency-outreach/overview.md`)

## Preview

[Open the HTML preview](preview/index.html)
