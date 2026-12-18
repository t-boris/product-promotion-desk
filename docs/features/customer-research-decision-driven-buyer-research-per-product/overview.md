---
type: feature
id: customer-research-decision-driven-buyer-research-per-product
title: Customer Research — decision-driven buyer research per product
status: resolved
owner: Boris Tsekinovsky
created: 2026-12-18
provenance: Created from the feature intake
understanding:
  Problem: known
  Target Users: known
  Primary Workflow: known
  Permissions: known
  Failure Scenarios: known
  Data Model: known
  Notifications: partial
  Security: known
  Analytics: known
  Dependencies: known
  Acceptance Criteria: known
schema: 1
understanding_notes:
  Problem: Решения о предложении сейчас опираются на непроверяемые анекдоты; нужна прослеживаемая сводка.
  Target Users: Владелец продукта; пилот — VIVAA, одно сообщество Reddit по выбору владельца.
  Primary Workflow: "Весь путь в v1: карточка → поиск (веб-поиск ИИ + выбранные сообщества) → опционально вопрос через gate → сбор ответов → сводка → решение владельца."
  Permissions: Только чтение при поиске; публикация лишь через существующий gate с явным одобрением; одна учётка на ветку; авто-ответы отключены.
  Failure Scenarios: Пустая выдача, недоступная страница, нет входа, частичный сбой, удалённые ответы — описаны в REQ-019/021.
  Data Model: Находки включены по умолчанию; разметка ИИ с пометкой «не подтверждено»; храним пересказ, короткую цитату без PII и ссылку. Схему выбирает разработчик.
  Notifications: Есть пометка «сводка устарела» при новых ответах и видимость новых ответов; отдельных уведомлений идея не требует.
  Security: Внешний текст — недоверенные данные; полный чужой текст не хранится; PII о детях не сохраняется.
  Analytics: Метрики пилота из overview; число исправлений владельцем теперь измеримо.
  Dependencies: listening (веб-поиск ИИ), Reddit-коннектор, gate отправки, мониторинг ~3 ч, product-scoped аккаунты.
  Acceptance Criteria: Критерии REQ-018…023 уточнены ответами; критерий overview с тестовой публикацией сохраняется.
questions_left: 0
issue: "#47"
ui_change: yes
---

# Customer Research — decision-driven buyer research per product

## Idea

Inside a selected product, the owner opens "Research" and asks one question in plain words, tied to a business decision (e.g. what VIVAA should offer parents first). The app gathers existing public stories (read-only), can post one approved question from a chosen account, collects replies to it, and shows assumptions, questions, answers, statistics and conclusions in five linked tabs. Every conclusion traces back to its original source. The owner, not the app, records the decision and the next test.

## Problem

Today the Feed shows topics and discussions. To choose an offer, the owner has to link early findings, their own post, new replies and buying reasons by hand. Popular comments can come from people who would never pay, and nothing separates past payment from stated intent or unknown outcome. As a result, offer decisions rest on anecdotes that can't be checked or counted.

## Scope

IN: a research card per product (question, audience, geography, hypothesis, decision; persisted; isolated per product); read-only search of existing stories combining the existing AI web search with reading of owner-chosen communities via connected channels (browser platform search is not required in v1), with found text treated as untrusted plain text, unknown region/date left unknown, source origin shown per finding, and the owner curating findings; an optional research question posted from a chosen product account through the existing approval/send gate, with community rules checked and affiliation disclosed; reply collection for that thread on the existing monitoring schedule, with dedup and no auto-replies; per-story extraction (situation, difficulty, action, outcome, payment status) and a traceable summary with counter-examples, gaps and sample bounds; five tabs (Assumptions, Questions, Answers, Statistics, Conclusions) with consistent counts and drill-down; owner-recorded decision and next test. The first pilot is VIVAA on one owner-chosen Reddit community; ending a study after reading only is allowed. OUT: new platform integrations, DMs, collecting family contacts, automatic publishing, ad purchases, automatic changes to the product passport or posts, market-share extrapolation, and running the paid-offer test itself.

## Existing behaviour

- The feature is already drafted (status draft, ui_change yes). It has the VIVAA Miami scenario, the five-tab model, a v1 proposal (one Reddit community, read-only completion allowed), the out-of-scope list, feature-level acceptance criteria and pilot metrics. (`docs/features/customer-research/overview.md`)
- Six draft requirements (in Russian) with detailed acceptance criteria: card, source search and curation, question posting and author identity, reply collection, traceable summary and decision, five tabs. No decisions or questions are recorded yet. (`docs/features/customer-research/requirements/REQ-001.md … REQ-006.md`)
- Existing read-only 'research' mission for the post composer. It opens platform search pages in the account's browser and records up to 8 topics from at most 3 queries. It cannot click, type or post, and the topics are not stored (they only go to the owner's screen). (`src/core/browser-agent/research.ts, research-mission.ts`)
- Wider listening (DEC-062). A per-product AI web-search 'look' finds mention, competitor and place pages, keeps each address once, never re-offers dismissed ones, and treats found text as untrusted plain text. (`src/core/pipeline/listening.ts`)
- A Reddit connector already exists: reads, list-posts, inbox, publish, post-reply, flair, standing/assess (community fit) and membership diagnostics. (`src/connectors/reddit/*`)
- Login roles and voices, one login per discussion (enforced by the send gate), disclosed affiliation in drafts, and own-login comments never creating reply opportunities. (`docs/features/product-promotion-desk/requirements/REQ-010.md; src/core/pipeline/gate.ts`)
- Every readable channel is monitored about every 3 hours with jitter. Post/AI text is untrusted and never triggers a write, approval or send. (`docs/features/product-promotion-desk/requirements/REQ-017.md`)
- Feed analysis, audience questions and wording, inbox reply collection, channel trials, and product-scoped accounts that one login can share across products. (`src/core/pipeline/feed-analysis.ts, audience-words.ts, inbox.ts, channel-trials.ts; src/shared/account-scope.ts`)

## Preview

[Open the HTML preview](preview/index.html)
