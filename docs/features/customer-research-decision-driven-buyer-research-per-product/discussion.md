# Discussion — Customer Research — decision-driven buyer research per product

### Answer to Q-001 · 2026-12-18

Что входит в первую поставку: только чтение (карточка, поиск, сводка, вкладки) или сразу весь путь с публикацией вопроса и сбором ответов?

Весь путь

### Answer to Q-002 · 2026-12-18

Где программа ищет существующие истории?

B. Открытый веб-поиск ИИ плюс выбранные сообщества

### Answer to Q-003 · 2026-12-18

Кто размечает истории (ситуация, оплата, «за/против» по допущению): ИИ окончательно, ИИ с подтверждением владельца или только владелец?

B. ИИ размечает сразу, владелец может исправить; неподтверждённое помечено

### Answer to Q-004 · 2026-12-18

Новая находка из поиска попадает в анализ сразу или ждёт, пока владелец её примет?

A. Включена по умолчанию, владелец может исключить

### Answer to Q-005 · 2026-12-18

Что хранить из чужих историй и ответов: полный текст или только краткий пересказ со ссылкой и короткой цитатой?

A. Пересказ, ключевая цитата (без PII) и ссылка; полный текст не хранится

### AI updated the requirements · 2026-12-18

DEC-063, DEC-064, DEC-065, DEC-066 written into REQ-019, the overview.

### AI updated the requirements · 2026-12-18

The HTML preview was updated to match.

### Cockpit implementation · 2026-12-18

Run scope for #47, starting with I-1 (REQ-018) in progress. Q-001–005 and DEC-063–066 remain binding. Full v1 still requires the approved Reddit publication, its test post and linked replies. This run covers the read-only path, owner decisions, independently reviewable drafts and version contracts, and monitoring of existing verifiable threads. Conflicting publishing work is deferred, including sending research posts and clarifications and verifying their outcomes. Draft review and read-only monitoring cannot satisfy the outstanding publishing criteria. I-1 only exposes existing linked schedules for standard cancellation.

### Cockpit implementation · 2026-12-18

I-1 completed on the feature branch for #47. The study data and service are in 69e9f35, the Research screen in 9fa84b7, and the Feed cancellation regression test in 786305c. At 786305c, npm run verify passed both type checks, lint, 8,064 tests (21 skipped) and the build. The MarkView tab used the same built renderer and a temporary SQLite database with two products sharing a fake login. It showed saved context after reload, retained earlier wording, marked the summary for review and kept the linked schedule visible during pause until explicit cancellation. No posts went out. These checks used fixtures for replies, summary state and the schedule. REQ-019–023 and full v1 acceptance remain open.

### Cockpit implementation · 2026-12-18

I-3 built on the feature branch for #47, before any collector. Migration 418 adds research_evidence, research_corrections, research_conclusions and research_threads. Research records enter only through ResearchEvidence.intake (bounded, scrubbed fields; no column for a full text); the owner's Exclude, Restore and Correct are on the new Sources section of the study card and survive a repeated find by canonical address; a source whose original is gone stays listed and marked, is refused by new conclusions, and recorded conclusions are never rewritten. The Cockpit supervisor chose to also minimise third parties' text of a study's thread inside the generic reader of channels (DEC-067, proposed); the scrubbing rules and curation rules are DEC-068 (proposed). Both wait for the owner's confirmation. Open for I-5: a thread that monitoring read before it was registered for a study keeps its earlier full rows until I-5 cleans them; reply opportunities for study threads are not disabled yet. Open for I-2/I-6: write through the intake, label AI tasks research.*, list children's names the extractor notices, call setSourceState on an explicit sign of deletion. REQ-019 criteria 5 and 6 ticked; 4 and 7 are built at the store but wait for a real search and deletion detection.

### Cockpit implementation · 2026-12-18

I-2 is in progress on #47 after I-3. REQ-019 still has search, re-search, deletion detection and recovery open. Listening.look assumes mentions and a recent window. Research will reuse its engine and search mode with the study’s own criteria. Reddit currently returns null both for a 404 and for an explicitly removed post. The reader needs a separate removal signal so a failed read cannot invalidate evidence. Verification will use controlled readers and no new account or real community selection.

### Cockpit implementation · 2026-12-18

I-2 service committed in 17e2c8c. The new English and Russian study card ran against the built renderer and an isolated, scripted test core. Its four saved sources included two with unknown regions, excluded by the Miami filter. One excluded source stayed out of the summary after re-search. Browser finding in progress: a publication given only as 2025-10-02 displayed as Oct 1 in Chicago because midnight UTC was localized. Preserve day precision and test this case before completing I-2.

### Cockpit implementation · 2026-12-18

I-2 completed on the feature branch. Search and recovery are in 06e2d06, 17e2c8c, ed7ce9a, 8f34b0a and 778337a. The date finding is resolved. MarkView displayed Oct 2 and 2 окт. for 2025-10-02, with no fabricated time. The test server recorded zero Reddit page writes and zero send actions. A second-page login failure preserved the first page and an independent retry completed the read. All eight REQ-019 criteria are checked. DEC-069 is proposed. No new login, live search, posting or deployment was needed. Public web citations and free-form periods depend on the selected AI reader. Existing threads read elsewhere before registration are not retroactively changed. Full v1 and subsequent issues remain open.

### Agent · 2026-12-18

I-4 in progress (#47): REQ-020 calls for reading/displaying community rules and eligibility, as does preview/index.html (Questions and blocked Questions). Product Promotion Desk DEC-050 expressly removes rules reading, warnings and heuristic holds. Q-001 ('Весь путь') and accepted DEC-063 keep the full approved-send path and test post in v1. The approved Cockpit scope implements drafts and review binding, plus existing-thread verification; rules/policy and activating Research sends remain deferred. This records a specification conflict; neither accepted decision is changed. The full REQ-020 acceptance and live publishing remain open.

### Agent · 2026-12-18

I-4 first built-renderer check (242129f) found repeated Search plan cards after saving/reviewing a draft. SearchPanel and QuestionsPanel had the same sibling React key; a reload removed the duplicate DOM. Changed the QuestionsPanel key to a distinct version-prefixed key. Verify multiple edits and reviews without duplicate cards on the next build before closing this finding.

### Agent · 2026-12-18

I-4 narrowed implementation completed on b405a1d (local renderer index-BX_PjTls.js). The duplicate Search plan finding from the first browser pass is resolved: after saving three draft versions, three local reviews, rejection, verified link, reload, language change and question edit, there was one Search plan. Browser final fixture showed a personal Founder in r/Miami, a separately selected brand in r/parenting, explicit disclosure, earlier invalidated reviews, rejected latest draft, and existing owner-linked thread retained with question version 1 after editing to version 2. Posts empty, Review posted/replied counts zero; Natal Mystic shared the login but showed no studies. SQLite fixture confirmed 0 opportunities, generic drafts/approvals/send actions and no connector writes. Both type checks, lint, 8,155 tests (21 skipped) and build passed; existing theme-boot.js bundle warning only. REQ-020 criteria 2 and 3 are complete; criteria 1, 4 (actual send approval) and 5 and full publishing acceptance remain open per REQ-020 / DEC-050 conflict, Q-001/DEC-063 and preview. DEC-070 remains proposed. No deployment, version bump or publishing.

### Agent · 2026-12-18

I-5 in progress (#47): implementing read-only reply collection for verified existing threads attached through I-4, reusing the existing monitoring cadence, account serialization and pause lifecycle plus manual refresh. Plan: (1) expose explicit deleted/removed comment IDs from Reddit thread mapping without breaking existing callers, (2) add migration 421 for linked-thread monitoring state, minimized channel/thread/message records (no full third-party body or handle), and isolated original-author clarification drafts/reviews, (3) route linked research threads away from generic full-text ingestion, opportunity creation, triage and automatic replies (and clean up any pre-existing generic rows on link), (4) group multiple messages from one respondent into one story through ResearchEvidence.intake while excluding own messages, preserving records on incomplete/failed reads, and supporting manual verifiable links for non-readable channels, (5) add Replies & Clarifications UI (EN/RU), automated tests and MarkView browser verification. Clarification sending remains disabled/deferred.

### Agent · 2026-12-18

I-5 completed on 387ce17 (local renderer index-C7Hyd8jd.js). Commits ddb53a4 (core, migration 421, Reddit deleted-comment markers, pipeline routing/quarantine, tests) and 387ce17 (RepliesPanel UI, EN/RU translations, render tests). Full npm run verify passed both type checks, ESLint (0 errors), 8,162 tests (21 skipped) and production bundle builds (existing classic theme-boot.js warning only). Log: logs/research-i5-verify.log. MarkView tab "Replies check" over isolated SQLite with scripted Reddit and FakeEngine confirmed Natal Mystic isolation (shared login, zero studies), VIVAA manual refresh collecting 3 buyer messages grouped into 2 stories while excluding 1 own message, scrubbed PII/handles in reply context and manual Instagram link (channel without comment reading), original-author clarification draft + local review (sending disabled), incomplete read preserving omitted story while marking explicitly deleted comment unverifiable, 404 access error preserving accumulated replies and lastSuccessAt, live scheduled MonitorFlow cycle updating to 4 unique messages / 2 stories via SSE, full Russian UI, zero console messages, and SQLite audit showing 0 opportunities/drafts/approvals/send_actions/discussions/comments and 0 connector writes. REQ-021 criteria 1, 2, 3, 5 and 6 checked; criterion 4 left open because clarification sending remains deferred with REQ-020 publishing. DEC-071 recorded as proposed. No deployment, version bump, push or live publishing performed.

### Agent · 2026-12-18

I-6 completed on the feature branch at 6e57236. DEC-072 is proposed (implementation choice), and REQ-022's seven criteria are checked after scripted extraction, linked-reply, migration/reopen, owner review, snapshot and decision regression tests and final MarkView built-renderer verification. Full npm run verify passed 8,166 tests (21 skipped) with both type checks, lint and builds. Final renderer index-D66A1GvI.js. The example shows one described purchase, one alternative solution, one search without a confirmed deal, and no invented price. Owner correction/confirmation, decision and next test survived re-search and recalculation. Contradictions and unknown regions remain visible. Browser fixture audit showed no publication side effects. I-7 can consume research.analysis current/sample/stories/themes and review/decide/recalculate routes; exact evidence membership and per-version assumption links are available. The hypothesis field accepts one assumption per line; earlier version contexts are preserved, with legacy source question version left unknown when unavailable. No prior collection-step failure was recorded. The accepted full-v1 publishing acceptance is still deferred as previously documented.

### Agent · 2026-12-18

I-7 in progress (#47): added migration 423 (research_assumption_states), research.analysis.setAssumptionState, pure shared filter & sample subsetting (src/shared/research-filters.ts), hash routing (#/research/<studyId>/<tab>) with product-switch isolation, study header and five linked tabs (Assumptions, Questions, Answers, Statistics, Conclusions) with EN/RU localization and visibly disabled publishing (no disputed community-rules or send controls). Running full npm run verify before MarkView browser verification.

### Agent · 2026-12-18

I-7 completed on feat/customer-research-decision-driven-buyer-research-per-product at fc2fbfe (commits 96fd6e7, fc2fbfe; local renderer index-CG-zK9yb.js). All six REQ-023 acceptance criteria are checked and DEC-073 is recorded as proposed. Fixed one UX defect caught on the first browser pass (duplicate v2 unlinked assumption stance rows appearing in Answers for assumptions already linked at v1) and re-verified on the final build. Full npm run verify passed both type checks, ESLint (0 errors), 401 test files / 8,174 tests (21 skipped) and production bundle builds (logs/research-i7-verify.log; existing classic theme-boot.js Vite warning only). MarkView tab "I7 Tabs check" over isolated SQLite with VIVAA + Natal Mystic sharing login u/maria_vivaa confirmed: Natal Mystic empty; VIVAA study header (product, goal, audience, status, new replies, last update); Assumptions with qualitative states (No data/Supported/Contested/Mixed), owner confirmation, Add assumption creating v2 without retargeting v1 answers, and zero numeric confidence score; Answers origin grouping, reply context + isolated clarification draft, per-assumption stances and 3→2→3 exclude/restore on a story linked to two assumptions; Statistics separating 3 threads, 2 unique messages and 3 stories, explicit "Region unknown — not counted as Miami" row, exact-record click drill-down into Answers, shared Region=Miami filter persisting across all 5 tabs, and explained empty filter state never implying zero demand; Questions showing visibly disabled publishing without disputed community-rules or send controls and v1/v2 linked-answer drill-down; Conclusions saving snapshot and owner decision without touching passports or posts; switching from VIVAA #/research/<id>/statistics to Natal Mystic clearing hash to #/research with zero VIVAA data exposed; Russian UI across all tabs; 0 console messages; SQLite audit logs/research-i7-browser.log showing 0 opportunities/drafts/approvals/send_actions and 0 connector writes. Temporary test server stopped and DB/script removed. Deferred publishing (REQ-020 rules/send gate + test post and REQ-021 clarification sending) remains explicitly open.
