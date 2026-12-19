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

### Codex · 2026-12-18

Managed implementation review recovery. The previous repair attempt received only review summaries. Recovery attempt 1 read all 47 actual findings from this run's visible Copilot Cockpit Findings tab, at review revision 1f01b36. The supervisor directed repair within the read-only research scope. The source repair is b614e22. This record retains the individual review entries and corresponding verification evidence for the read-only re-check.

| Finding | Original violation and reproduction | Repair verification |
| --- | --- | --- |
| R1 — An unchanged refresh restores child names that AI already removed | REQ-019 §6, REQ-021 §6. replies.ts used changed-story name map but rewrote every raw excerpt, restoring a flagged name on identical refresh. | Fixed: replies.test.ts: repeated identical refresh retains metadata only; flagged Toby and raw body absent from message/evidence rows. |
| R2 — A later extraction scrubs the evidence but leaves the same name in reply context | REQ-019 §6, REQ-021 §6. evidence.labelFromSummary scrubbed evidence/corrections/theme but not research_thread_messages excerpts. | Fixed: replies.test.ts: simulated legacy context and correction with Toby; recalculation identifies name and scrubs both DB and returned context. Migration 424 clears old body excerpts. |
| R3 — Own replies bypass all redaction in stored reply context | REQ-019 §6, REQ-021 §6. replies.ts plainText for own messages persisted/displayed child's name and email. | Fixed: replies.test.ts: own follow-up context retained by identity/link only; no body, child's name or email on either refresh. |
| R4 — The scrubber leaves explicit child names and contact details intact | REQ-019 §6, REQ-021 §6. scrub.ts missed second twin, lower-case names/streets and seven-digit phone; old test expected second name retained. | Fixed: scrub.test.ts: multi-child/lowercase names, lowercase street and seven-digit local contacts scrubbed; expanded patterns at shared intake/display boundary. |
| R5 — A reply can be stored in full or supply two distinct quotes | REQ-019 §5, REQ-021 §6. replies.ts stored first 200 characters of every body plus independent evidence.quote, retaining entire short or multiple parts of long messages. | Fixed: replies.test.ts: empty persisted message excerpts; one bounded story quote cannot contain a complete short message, metadata links provide context. |
| R6 — An extraction error can store the entire reply in both the log and activity panel | REQ-019 §§5–6, REQ-021 §6. engines.ts suppressed raw search progress only; other research tasks logged free-form output/error echoing the entire reply. | Fixed: engines.test.ts and evidence.test.ts: tracked research.* output/errors controlled, raw input echo absent from log/activity; normal nonresearch task progress unchanged. |
| R7 — Community search findings can be stored verbatim by standard monitoring | REQ-019 §5, REQ-021 §6. search-reader registered only attached threads; generic Ingestor persisted a 591-character body after community search. | Fixed: search.test.ts confirms accepted community source registers protection; evidence.test.ts checks guarded ingest/refresh/inbox/triage store bounded scrubbed excerpts or omission marker, unguarded thread unchanged. |
| R8 — A malformed comment listing can erase access to accumulated replies | REQ-021 §§2, 5. Reddit mapping treated null second listing as empty; unknown prefetch count became zero, causing complete-read omission deletion. | Fixed: replies.test.ts null second listing retains 2 active messages with incomplete=true; connector.test.ts unknown count does not suppress fetch. |
| R9 — A partial load-more response makes omitted comments unavailable | REQ-021 §§2, 5. morechildren 200 removed requested IDs even where response omitted both comment and explicit removal. | Fixed: replies.test.ts and connector.test.ts: unaccounted-for IDs remain incomplete; missing expansion result preserves previously active message. |
| R10 — Scheduled monitoring accepts a deleted thread that manual refresh rejects | REQ-019 §7, REQ-021 §2. Reddit listing and manual thread read disagreed on selftext [deleted] without removal category. | Fixed: replies.test.ts scheduled deleted post becomes removed and replies unavailable; connector.test.ts validates explicit deletion parity. |
| R11 — Removing a linked thread leaves its original search finding eligible | REQ-019 §7, REQ-021 §2. replies.ts invalidated message evidence only, not matching root; search-reader skipped explicit comment removals. | Fixed: replies.test.ts root and comment removal in scheduled/manual/search paths invalidates matching direct/grouped current evidence, revalidates surviving support and preserves earlier snapshot. |
| R12 — The Questions tab continues to label removed originals as verified | REQ-019 §7, REQ-021 §2. questions.ts omitted thread_state; QuestionsPanel always green Verified; RepliesPanel manual links lacked unavailable marker. | Fixed: questions view includes threadState, QuestionsPanel shows removed vs last verification, RepliesPanel marks unverifiable manual sources; research-sources-render.test.ts checks both. |
| R13 — A removed message can still supply a purchase and location through another reply | REQ-019 §7, REQ-021 §2. evidence.refresh preserved old Miami region and confirmed payment despite removal of only message supporting both. | Fixed: replies.test.ts: after loss of Miami/paid source, grouped surviving reply has empty region and paid count zero; old reviews archived and snapshots unchanged. |
| R14 — Editing an out-of-order reply recreates a previously excluded story | REQ-021 §§2–3, REQ-019 §4. first anchor by posted time, later anchor by tied firstSeen; reversed c2/c1 read caused a new included record. | Fixed: replies.test.ts newest-first c2/c1, excluded and corrected story, edit c2 and rediscover alias: same ID, exclusion and correction preserved. |
| R15 — A newly recognized product login leaves its old buyer story in conclusions | REQ-021 §3. reclassified own detached message evidence IDs and skipped orphan story reconciliation. | Fixed: replies.test.ts added respondent as product login, incomplete refresh: 0 buyer stories and no eligible old evidence. |
| R16 — A known own post or comment can re-enter as a web finding | REQ-021 §3. author filter applied only to connected reads; intake did not check known own message/root URLs. | Fixed: replies.test.ts rediscover verified own root and comment through web intake, no added or counted evidence; manual owner links share own-address gate. |
| R17 — Rediscovering a non-anchor message double-counts one respondent | REQ-021 §§2–3, REQ-019 §4. intake dedup by evidence.address only; a second comment URL made a separate included record. | Fixed: replies.test.ts non-anchor known before linkage and rediscovered later maps to same canonical grouped ID; alias merge retains exclusions/corrections. |
| R18 — Origin totals disagree with filters and answer groups after a source is linked | REQ-019 §3, REQ-022 §4. first search origin preserved while backend counted attached messages as reply; filters/grouping used first origin. | Fixed: analysis returns effectiveOrigin while preserving evidence.origin; research-filters.test.ts and actual Answers render test match sample and provenance; browser shows 1 reply/2 found. |
| R19 — The new-reply count never resets after recalculation | REQ-018 §2, REQ-021 §1. only increment writers; fresh calculation still showed one new reply. | Fixed: replies.test.ts failed paused calculation retains study/thread 1, successful calculation resets both to 0; studies.test.ts migration/reopen verifies acknowledgement. |
| R20 — An accessible search link becomes unreachable in another study | REQ-019 §§1, 8. research_threads PK(channel_id,external_id) reserved search-only observation for first study; second mapped conflict to unreachable. | Fixed: migration 424 keys guard by study/channel/thread, linked-question exclusivity retained; search.test.ts same connected link found in two studies, two guards. |
| R21 — New replies prevent saving further clarification drafts | REQ-021 independent subset. RepliesPanel newest draft across story paired with newest target message; API checks draft per target, causing stale-draft conflict. | Fixed: research-sources-render.test.ts switches m1→m2, selects actual target's latest draft/suggestion and remounts editor; reply API binding tests. |
| R22 — Linked stories stay unlabelled through recalculation with Codex selected | REQ-022 §§1–2, DEC-065. Codex toolFree=false silently skipped extraction and retries. | Fixed: engines.test.ts requireToolFree selects ready safe alternative without changing global selection; replies.test.ts unavailable engine reports actionable retry and successful next live refresh; analysis.labelPending uses safe engine and labelIssue. |
| R23 — A later search changes the stance tally under an earlier question filter | REQ-023 §§2–3. first questionVersion kept while later stances accumulated; filter v1 combined stances, v2 returned no story. | Fixed: analysis.test.ts same URL v1 For (confirmed), v2 Against: one story, versions [1,2], version-scoped stances. research-filters.test.ts includes v3 association without stance. |
| R24 — Thread and message drill-downs discard the units counted | REQ-023 §§4–5. Statistics flattened distinct thread/message units into story IDs; Answers showed wrong count. | Fixed: actual renderer test and MarkView: 2 Unique messages opens exact c1/c2 links (2) plus one story as context; thread drill-down retains exact IDs. |

Continued in the next discussion entry (R25–R47, verification and records).

### Codex · 2026-12-18

Managed implementation review recovery, continued from R1–R24 above. Source repair b614e22.

| Finding | Original violation and reproduction | Repair verification |
| --- | --- | --- |
| R25 — Answers includes deleted messages in the unique-message total | REQ-023 §§4–5. Answers story.messages.length counted unavailable messages while analysis counted active only. | Fixed: research-sources-render.test.ts active sample count 2→1 despite retained unavailable history; Answers uses canonical sample/active messages. |
| R26 — Several count breakdowns hide their unconfirmed-label totals | REQ-022 §3. Statistics unknowns/origin, theme and assumption support/counter/unclear omitted per-bucket counts. | Fixed: renderer tests and MarkView Statistics/Conclusions show unconfirmed labels per unknown/origin/outcome/stance bucket including zero. |
| R27 — The current conclusion merges the three distinct family outcomes | REQ-022 §6. ConclusionsTab fresh view lacked sample.scenarios; only previous/stale AnalysisSummary displayed outcome buckets. | Fixed: research-sources-render.test.ts and final MarkView current saved conclusion shows described purchases 1, alternatives 1, searches without deal 1. |
| R28 — Checked requirements overstate verified behavior and progress sections conflict | Mandatory Definition of Done: records current. REQ-021 stale no-replies/no-ticks note plus verified criteria; REQ-023 duplicate progress; checked claims contradicted review. | Fixed: Affected acceptance claims reopened during repair, then checked against full verify and focused/browser evidence; updated REQ-018–023 and proposed DEC-067–073 via MarkView, deferred publishing criteria still open. |
| R29 — Scrubber leaves common contact forms and day-precise dates in stored text | REQ-019/021 privacy. Missing bare Instagram/t.me/Facebook links, 7/8-digit phones, obfuscated email, IG/Discord and hyphenated handles, lowercase street, year-first slash/dot and Spanish/month formats. | Fixed: scrub.test.ts covers listed forms; same scrubber used across record, label, generic guarded excerpt and diagnostics. Public publication paths separately validated. |
| R30 — The 'summary copies the source' guard lets verbatim text through and is not applied to web search | REQ-019 minimization. intake guard allowed shorter contiguous copies across extracted fields, no source supplied on web/owner-link AI read. | Fixed: intake.test.ts rejects copied passages ≥32 normalized characters, full-line copies and copied labels, drops whole-source quote; search.test.ts requires transient web source and refuses copied/missing source. Source itself never persists; web reader still supplies that text. |
| R31 — A per-message excerpt is stored beside the story's key quote, so short replies are kept whole | REQ-021 minimization. message excerpt + independent story quote made full or multiple body copies, contrary to approved criterion despite proposed DEC-071. | Fixed: migration 424 clears old excerpts; replies.test.ts verifies metadata-only context and at most one sanitized story quote, no entire short reply; proposed DEC-071 corrected. |
| R32 — One respondent's story can split into two evidence records after a later change | REQ-021 §3. same-batch tied firstSeen and unordered rows changed anchor; existingEvidenceId computed but unused. | Fixed: replies.test.ts reversed order/edit and prior non-anchor find: stable persisted evidence ID/anchor and grouped aliases, no duplicate eligible stories. |
| R33 — A message later recognised as the product's own keeps its buyer evidence counted | REQ-021 §3. own reclassification detached evidence and skipped orphan reconciliation; incomplete read re-ingested own excerpt. | Fixed: replies.test.ts recognizes current own identity including omitted same-respondent messages, detaches them and retires orphaned story. |
| R34 — A changed reply story loses its AI summary, fields and labels when the extraction call fails or the engine is not tool-free | REQ-021 refresh preservation, REQ-022 labels. fallback overwritten prior summary/region/fields and reset labels; no dirty re-extraction later. | Fixed: replies.test.ts changed reply with unavailable safe engine keeps prior supported paid/Miami/summary, records durable pending extraction and successfully retries on unchanged live read; removal replaces only unsupported facts. |
| R35 — 'New replies' is a lifetime total that never resets | REQ-018 list status, REQ-021 new-reply count. only increment, never acknowledged. | Fixed: replies.test.ts failed recalculation preserves count; successful calculation resets both counters; MarkView header 0 after calculation. |
| R36 — Community search gives strangers' posts to an engine that can use tools, while reply labelling silently never runs on that engine | Mandatory REQ-017/existing triage rule: engines with computer tools are not given strangers' posts. search-reader lacked guard; Codex reply/analysis skipped silently. | Fixed: engines.test.ts selects ready tool-free engine or gives fixed actionable error; search-reader, replies and analysis all use it. No shell-capable engine receives raw connected data; safe web search/fetch only. Replies tests unavailable/retry. |
| R37 — Pausing does not stop a running read from adding findings | REQ-018 pause. search-reader intake after awaited AI outside live dispatch, even though new job blocked. | Fixed: search.test.ts pause mid-search with usable answer returns interrupted, 0 evidence; format repair blocked; write boundary checks live pause/version and link/reply checks. |
| R38 — Collection states are mislabelled: a thread held by another study, an incomplete thread and the model's own word all become 'unreachable' or 'login' | REQ-019 retry/partial/access state. shared search owner conflict, incomplete mapped unreachable, connected extractor set login. | Fixed: search.test.ts two studies same link found and extractor's fabricated login ignored; malformed/incomplete reply tests distinguish partial; incomplete connected thread returns partial. |
| R39 — Statistics cards 'Source threads' and 'Unique messages' open a list of a different size | REQ-023 §4. card count distinct units but clicked de-duplicated story IDs, so 2 messages became 1. | Fixed: research-sources-render.test.ts unit IDs retained for 2 msgs→1 story, 2 threads→3 stories; MarkView exact count 2 with exact c1/c2 links. |
| R40 — Answers tab numbers disagree with the list and with Statistics | REQ-023 shared records. Answers tab badge included only while excluded filter listed records; message counts included deleted or defaulted to 1; reply-query error hidden. | Fixed: research-sources-render.test.ts active message membership; MarkView 3→2 exclusion, excluded filter shows 1 row and Answers 1, restore 3; reply errors visibly rendered. |
| R41 — The origin filter and the filtered theme list are computed differently from the sample | REQ-023 shared filters/exact records. first origin ignored active linked reply and filtered themes included obsolete zero-story assumptions. | Fixed: research-filters.test.ts effectiveOrigin used consistently and old no-story theme suppressed; analysis preserves original discovery; final MarkView provenance counts and linked group. |
| R42 — Many counts do not show how many underlying labels are unconfirmed | REQ-022 §3. unknowns and origin, linked answers/individual stances, theme support/counter/unclear omitted labels. | Fixed: research-sources-render.test.ts and final MarkView all cited breakdowns show explicit unconfirmed-label counts, including 0. |
| R43 — Owner-visible Research text without Russian, and raw status codes on screen | Mandatory app UI English with Russian translations, lessons 20. raw issue.status/issue.source, unresolved empty messages/drilldown labels/regions/aria and backend errors. | Fixed: i18n-coverage.test.ts, research-sources-render.test.ts exercise status and drill-down localization, error keys; MarkView RU exact selection, current scenarios and count/region labels translated. |
| R44 — Owner-facing Research text is hard-coded in Russian in core and chosen by a study-language guess | Mandatory language rule. questions.ts/replies.ts guessed Russian from study words for stored owner text and publishing templates, resulting Russian draft for English subreddit. | Fixed: questions.test.ts and replies.test.ts Russian study/EN channel gives English question/disclosure/clarification; RU channel uses shared translation dictionary, fallback owner records English and renderer localizes. Other languages require owner-written draft text. |
| R45 — research.css breaks the control-size, font-scale and specificity rules | Mandatory lessons 11,15,25: pixel font/height/radius overrides, weak single classes and custom field grids misaligned labels. | Fixed: CSS uses shared control/font/radius tokens and specific shared selectors, form-row. MarkView measured all 5 tabs at 1280×800 and 800×520, 28px selects/8px radius, 0 horizontal overflow/outside controls, edit/search/manual pair labels aligned. |
| R46 — Unused UI from earlier steps is left in the change, and tests exercise it instead of the real tabs | Mandatory minimal impact. obsolete AnalysisPanel/Sources components and translations; old render tests covered unused list. | Fixed: Removed unused components/dictionary keys, retained actually imported sections/forms; research-sources-render.test.ts tests actual Answers, Questions/Replies and Conclusions; full lint/typechecks pass. |
| R47 — REQ-021 and REQ-023 records contain a stale statement and a malformed duplicate section | Mandatory records-current rule. stale I-3/I-6 progress and ## 'Implementation progress' beside actual progress heading. | Fixed: markview_update_object consolidated progress/criteria; with supervisor authorization removed only now-empty duplicate headings, diff showed exactly those deletions. markview_get_feature parses both approved requirements with one progress heading, 5/6 and 6/6 checked. |

Full `npm run verify` exited 0 at b614e22 (401 test files, 8,208 tests passed, 21 skipped; both type checks, lint and production bundle builds; renderer index-BqfR8gaz.js). Log: logs/research-recovery-verify.log. MarkView tab Research review repair ran that renderer against an isolated in-memory SQLite core and scripted Reddit/AI; 3 threads, 2 messages, 3 stories, exact two message links in one story context, 3→2→3, excluded-filter badge, separate current family outcomes, EN/RU, Natal Mystic isolation on shared account, all five tabs measured at 1280×800 and 800×520, aligned paired fields, no horizontal overflow and no console messages. logs/research-recovery-browser-metrics.log; logs/research-recovery-browser-audit.log recorded zero opportunities, pipeline drafts, approvals, send actions and connector writes. Test server stopped and temporary harness/database removed.
Requirements and proposed decisions updated through MarkView. Two malformed duplicate progress headings were removed after the tool emptied them but could not remove their section headers; the supervisor authorized that exact two-line cleanup. Both requirements re-read successfully with one progress section each. Prior publishing policy conflict and deferred full-v1 publishing/clarification sending remain recorded; no version bump, deployment or live external send was made. Public web citation and source-text accuracy depends on the selected reader; name scrubbing depends on contextual cues or explicit flags. EN/RU draft suggestions follow channel language, and other languages require owner-written draft text. No real account or web-source acceptance was claimed.

### Agent · 2026-12-18

Version bumped from 1.6.0 to 1.7.0 in commit 15a753d (`chore: release 1.7.0`), on the feature branch. Rule applied: DEC-007 and DEC-011 (SemVer in package.json; patch by default, minor for a new capability; the bump in its own release commit). Customer research is a new capability, so the minor number rises. Only the application's own version changed: package.json and the two root entries of package-lock.json; no source or test pins the version. No tag, push, deployment or release was made in this step: the tag v1.7.0 belongs on the merge commit, and CI, build/deploy and the browser check remain for later steps. DEC-067–073 stay proposed; full v1 publishing and clarification sending stay deferred as recorded.

### Agent · 2026-12-18

Review repair resumed at f5a9fe9 following an interrupted attempt with a clean checkout. The latest reviews reproduced privacy, collection, stale-result, filtering and UI issues after the original 47 findings were repaired. Affected acceptance boxes have been reopened pending new evidence; R4, R43 and R45 in the earlier table were partial at f5a9fe9. The supervisor approved narrow in-place minimization of already persisted guarded generic third-party payloads and a one-time upgrade for registered threads, superseding the earlier DEC-067 exception. The supervisor also confirmed that the newer run-level IDs are unavailable and instructed reporting the 41 locally numbered findings by their own numbers and exact title, without guessing R48+ IDs. CUA failed during read-only retrieval and will not be retried.

### Agent · 2026-12-18

Second review repair verification, source 3f0dc2a. Prior R4, R43 and R45 were partial at f5a9fe9; the reproduced remaining cases are now addressed. R4 age/kinship, cross-field and saved-conclusion name cases pass scrub/intake/evidence tests. R43 exact reachable error strings, statuses and application-language prompt/translation checks pass. R45 all three same-specificity gap rules are qualified and chip/control sizes use shared tokens; current source checked, no new viewport measurement. The previous 47 findings were rechecked using their regression tests and full current verify; the latest repairs broaden R7, R13, R16, R29–31, R34, R38, R43–45 in particular. The original review tables remain historical evidence. The next table records each newer local finding independently, using the original title because the newer run IDs were unavailable.

| Finding (review-local number; run ID unavailable) | Current repair verification |
| --- | --- |
| 1. Age and kinship phrases still leak children's names into saved conclusions (R4) | Fixed at 3f0dc2a: scrub.test.ts age/newborn/twin/baby phrases; evidence.test.ts persisted conclusions and contextual name removal. |
| 2. A name flagged on re-search survives in the owner's correction | Fixed at 3f0dc2a: evidence.test.ts re-search same canonical URL with newly flagged name rescrubs retained correction and returned row. |
| 3. A correction can expose a child name identified in another field | Fixed at 3f0dc2a: evidence.test.ts cross-field correction collects contextual names once and removes from all retained fields. |
| 4. Web citations keep names identified in the source body | Fixed at 3f0dc2a: intake.test.ts raw-source name in forum URL refused; canonical Reddit open link strips unsafe title slug. |
| 5. A short post can be copied whole into a longer summary | Fixed at 3f0dc2a: intake.test.ts whole short source line cannot be embedded in summary, even with added surrounding text. |
| 6. Copied source text bypasses the paraphrase check in the region field | Fixed at 3f0dc2a: intake.test.ts copied region refused; model-derived text checked with source and scrubbed source. |
| 7. Correcting a reply quote persists two different excerpts at once | Fixed at 3f0dc2a: evidence.test.ts quote replace/clear/re-search and migration 425 remove duplicate base and retired quotes. |
| 8. Web-discovered Reddit posts can still be stored whole during monitoring | Fixed at 3f0dc2a: search.test.ts web canonical identity protects cross-channel generic copies; migration test verifies old rows and unguarded/own/other product retention. |
| 9. Feed triage bypasses redaction even for a registered community finding | Fixed at 3f0dc2a: search.test.ts and evidence.test.ts / FindingStore tests: guarded findings refused or minimized; generic rows audited. |
| 10. Connected search recognizes the product's own post but leaves the web copy counted | Fixed at 3f0dc2a: search.test.ts own connected identity retires earlier web evidence, durable across studies, later copies refused. |
| 11. Verifying a deleted thread through Questions leaves the original in a new conclusion | Fixed at 3f0dc2a: questions.test.ts explicit link removal callback goes through common observation, direct source is excluded. |
| 12. A deleted search-only thread can immediately return in another study | Fixed at 3f0dc2a: search.test.ts product-scoped migration 425 source observations refuse previously observed deletion in second study. |
| 13. A zero-count listing can erase replies without ever reading the thread | Fixed at 3f0dc2a: replies.test.ts monitor re-reads linked thread even if listing count zero; connector tests. |
| 14. A truncated comment list is treated as a complete thread | Fixed at 3f0dc2a: connector/replies tests contradictory reported count marks incomplete and retains active replies. |
| 15. An incomplete refresh restores a deleted message’s purchase and location (R13, partial read) | Fixed at 3f0dc2a: replies.test.ts lost support remains excluded through incomplete omission; grounded re-read required to replace old facts. |
| 16. An older AI response reverses a newer explicit thread deletion | Fixed at 3f0dc2a: replies.test.ts holds extraction pending while removal observed; read revision prevents stale commit. |
| 17. Malformed community results are presented as an empty search | Fixed at 3f0dc2a: search.test.ts children=null read is unreachable and retryable, not empty; earlier pages retained. |
| 18. Changing and reverting the disclosure language revives a stale local review | Fixed at 3f0dc2a: questions.test.ts migration 426 invalidates prior review on channel language change/reversal. |
| 19. A fully re-read edited reply keeps a location it no longer states | Fixed at 3f0dc2a: replies.test.ts authoritative edit clears absent region, owner correction behavior preserved. |
| 20. Ordinary product terms are erased from the owner's saved decision | Fixed at 3f0dc2a: scrub.test.ts negative cases baby shower/kids activities; analysis.test.ts actual decide route retains wording. |

### Agent · 2026-12-18

Second review repair verification continued.

| Finding (review-local number; run ID unavailable) | Current repair verification |
| --- | --- |
| 21. Search marks a story successfully collected without attempting missing labels | Fixed at 3f0dc2a: search.test.ts immediate labelling from minimized data with actual Russian UI prompt; label issue on failure. |
| 22. Distinct corrected conclusions are undercounted when the correction is the same | Fixed at 3f0dc2a: analysis.test.ts explicit identical correction on two snapshots counts 2; absent correction does not carry forward. |
| 23. A saved outcome can open an answer with a different outcome | Fixed at 3f0dc2a: routed research-sources-render.test.ts opens saved snapshot's frozen records read-only after live data changes. |
| 24. The version filter narrows statistics but Answers still offers stances from other versions | Fixed at 3f0dc2a: research-filters.test.ts versionScopedStory and renderer Answer detail display only selected version associations. |
| 25. One named region has different membership in Filters and Statistics | Fixed at 3f0dc2a: analysis.test.ts and shared filter tests case-normalized region membership, exact two-record group and unknown separately. |
| 26. Attaching a known deleted source silently discards the manual input | Fixed at 3f0dc2a: search.test.ts removed manual link rejects with reason; RepliesPanel retains form on rejection. |
| 27. Research failure messages still appear in English in Russian mode (R43) | Fixed at 3f0dc2a: research-sources-render.test.ts exact backend strings localized; fixed controlled thread-refresh error. |
| 28. Russian-mode research still asks the AI for English summaries and reasons | Fixed at 3f0dc2a: search and analysis prompts use actual UI language, reply extraction likewise; safe research.evidence.translate API/test and Answers Translate. |
| 29. Non-English, non-Russian drafts force an English affiliation sentence | Fixed at 3f0dc2a: questions.test.ts explicit owner-written custom disclosure for other channel languages and bound text. |
| 30. Three Research gap rules still depend on bundle order (R45) | Fixed at 3f0dc2a: research.css qualifies .row selectors and uses size/radius/font tokens. |
| 31. Study tabs do not identify the panel they control | Fixed at 3f0dc2a: routed render test and DOM markup aria-controls/labelledby. |
| 32. A new answer can replace the default story mid-edit | Fixed at 3f0dc2a: AnswersTab commits initial row ID; keyed detail persists while available. |
| 33. The study header and active tab both claim the primary action | Fixed at 3f0dc2a: Research header action quiet/secondary, scoped tab/open form emphasis; render tests. |
| 34. Research buttons change their labels while the same action runs | Fixed at 3f0dc2a: Search, refresh, link and calculate use stable labels and separate busy hints. |
| 35. Research offers no progress or Stop where AI work starts | Fixed at 3f0dc2a: AiProgressPanel scoped to study.id with safe activity and shared Stop; real Claude engine test observes running/finished scoped task. |
| 36. Search and local review can be disabled without a nearby reason | Fixed at 3f0dc2a: SearchPanel and QuestionsPanel show blocking prerequisite beside disabled actions. |
| 37. Unchanged edits can be submitted and silently change the study timestamp | Fixed at 3f0dc2a: StudyForm and corrections disabled when no changes; studies.test.ts no-op timestamp/event, saved feedback. |
| 38. A stale study link silently returns to the list | Fixed at 3f0dc2a: routed workspace authoritative detail, generic unavailable state with back; product-switch routes reset. |
| 39. The data-dependent study workspace has no answered-query render test | Fixed at 3f0dc2a: research-sources-render.test.ts answered routed hook fixtures and press exact Statistics count to Answers. |
| 40. The required real-engine check is missing from research verification | Fixed at 3f0dc2a: PPD_REAL_RESEARCH=1 npx vitest run src/core/research/research-real.test.ts: real Claude Code tool-free; three citations, one purchase/alternative/search, activity running/finished, no connector writes. Log logs/research-real-engine-recheck.log. |
| 41. Feature records still certify behavior contradicted at this revision | Fixed at 3f0dc2a: MarkView criteria reopened while repairing; DEC-067 consequence revised by supervisor; final current records below and working-tree verification. |

Full npm run verify at 3f0dc2a exit 0, 402 test files and 8,245 tests passed (7 files and 22 tests skipped), lint, both typechecks and production bundles index-BtQ-lkMV.js and index-B4TRB8so.css. Log logs/research-review-round2-verify.log; existing classic theme-boot.js warning. Explicit opt-in installed Claude Code test at 3f0dc2a passed on scripted synthetic Reddit sources, real tool-free extraction, canonical citations, 1 purchase/1 alternative/1 search and scoped running/finished AI activity with zero connector writes (logs/research-real-engine-final.log). An earlier real attempt rejected one copied field, so prompt now specifies paraphrasing every free-text field, no whole-source line or 32-character copied passage. No actual account, external publication or fresh renderer-browser geometry test.

### Agent · 2026-12-18

First newer review summary, mapped by description only. The supervisor confirmed the exact 20 individual findings and their run IDs were unavailable. These are the defects identified in the supplied summary, with concrete checks for the repairs; the descriptions are not a reconstruction of that review's missing IDs or titles.

| Described defect | Current repair verification |
| --- | --- |
| Children's names survive age, kinship, newborn, twin and baby phrases | scrub.test.ts and evidence.test.ts cover contextual names across fields and a saved conclusion, including the six reproduced phrasings. |
| Contact handles survive common social contact phrasing | scrub.test.ts covers direct handle and Instagram/Telegram/IG contact forms, plus earlier contact/date regressions. |
| Ordinary words become [name] in summaries and conclusions | scrub.test.ts positive/negative cases and analysis.test.ts actual decide preserves baby shower/kids activities. |
| Web-discovered threads, another channel, Feed findings, and rows read before registration retain third-party text | search.test.ts, evidence.test.ts and migration 425 exercise cross-channel/product guards, Feed refusal, old rows, own data and unguarded rows; no full text retained on guarded writes. |
| Bounded guarded excerpt slices can still leave private text | guarded generic reader uses one omission marker rather than a partial body; evidence.test.ts checks all generic write routes and original edit hash. |
| A name persists inside saved conclusion | evidence.test.ts saved new conclusion after extraction/cross-field scrub contains no identified child name; historical snapshots remain immutable. |
| Incomplete-read edit changes the story from a subset of its messages | replies.test.ts observed edit with omitted active same-respondent reply preserves prior complete facts and pending retry; subsequent complete re-read updates paid/Miami to free/unknown. |
| Russian text and backend errors still untranslated | exact Russian failure message render test and dictionary coverage, actual UI-language prompts and read-only Translate path. |
| Reddit morechildren response containing updated/deleted duplicate comment mishandled | connector.test.ts direct expansion: newest duplicate replaces old, explicit deletion wins, no duplicate; bounded partial/unread tests pass. |
| A thread with numeric publication ID is rejected as personal contact | intake.test.ts canonical numeric path/query identifiers accepted while contact params and name-bearing paths refused. |
| Stance correction under a version filter | analysis.test.ts version-scoped story correction/revert retains other question version's stance; shared-filter and renderer tests. |
| Theme unconfirmed count confuses theme labels with underlying labels | renderer regression counts 1 unconfirmed theme label and 19 total unconfirmed labels for same group, shared count membership. |
| Newly created study returns to list on stale query | Research workspace product-scoped detail is authoritative after creation; list reload independent and stale-link route test. |
| Confirming an assumption while filtered | AssumptionsTab disables owner confirmation under narrowing conditions with adjacent clear-filters reason; render regression. |
| Region select option inconsistent or orphaned under filters | normalized regionKey/researchRegions reused in options, filters and core sample; selected option preserved and unknown kept separate. |
| Analysis query error leaves a permanent loading state | Research workspace error with Retry and routed answered-query render coverage. |
| Three shared-row CSS gap selectors depend on bundle order | qualified .row.source-counts, .row.research-assumption-counts, .row.research-answer-meta and shared token sizes; source review/lint. |
| Unused Russian dictionary keys remain | removed orphan keys and full i18n coverage passed. |
| Non-English/Russian disclosure language is wrong | questions.test.ts explicit owner-supplied disclosure required and reviewed for custom language; 426 language reversal invalidation. |

The 47 known R IDs and 41 locally numbered supplied findings have repair evidence. Complete enumeration and individual verification for the first newer review's 20 entries remains blocked by missing evidence. The supervisor directed a failed missing_evidence result for that gap despite the repaired source and passing verification. No accepted risk or claim of release gate clearance. Rechecking at current revision still requires the actual run-level findings list.

### Agent · 2026-12-18

Completion-report validation rejected the newer non-R identifiers in findingChecks despite retaining their local titles and descriptions. The supervisor directed resubmitting only exact R1–R47 entries in findingChecks and placing every newer local-number/title and description with repair evidence in the detail and these committed records. The undelivered first newer review list and run-assigned IDs remain the missing_evidence blocker; no finding ID was invented.

### Codex · 2026-12-18

Review repair round at ad3083a. Source commit 6db409d. All 35 supplied local entries from the second independent review are addressed for their described reproductions; the local positions below are not Cockpit IDs. Targeted regressions passed (145 privacy/Feed/collection, 89 replies/drafts/connector, 26 renderer/filter/i18n, 46 analysis/study/filter/search and 17 search tests, overlapping counts). Full integrated verification was started before this note and is reported separately. No release or risk clearance. The exact R-ID mappings for these entries and the complete other 38-item review remain unavailable.

1. Feed can save complete replies to an already linked research thread — Fixed for the supplied reproduction. evidence.test.ts: protects Reddit fullnames and Feed URL forms; real FindingStore.addWatched refused before a buyer story. Guard resolves canonical root from URL/ID.
2. An unrelated platform login defeats the third-party text guard — Fixed for the supplied reproduction. evidence.test.ts: platform-scoped own account collision; replies.test.ts: unrelated platform identity and durable own identity. Migration 427 rechecks guarded old rows; 425 unchanged.
3. Names in parenthetical and common-word forms reach saved conclusions — Fixed for the supplied reproduction. scrub.test.ts: parenthetical Sophia, common-word Will and contextual names; evidence.test.ts historical masking and analysis view.
4. Contact handles and adjacent telephone numbers survive collection — Fixed for the supplied reproduction. scrub.test.ts: DM instructions with plain social handle and adjacent contacts; expanded English/Spanish contextual patterns.
5. Rejecting a newly identified sensitive citation leaves the old record eligible — Fixed for the supplied reproduction. search.test.ts: actual second search rejects Toby-bearing citation, same ID ineligible, historical membership preserved, current/storage/history no Toby.
6. Earlier conclusion views keep displaying names identified on re-search — Fixed for the supplied reproduction. evidence.test.ts: historical privacy redaction audit with stable IDs/timestamps, unchanged sample and stances; test checks persisted evidence, conclusion, log and view, idempotence and ordinary update refusal. DEC-074.
7. Merged message records still expose a child’s name after identification — Fixed for the supplied reproduction. evidence.test.ts: one-time alias association and scrubbing of both original records, corrections and retired reviews.
8. Question and clarification histories persist unredacted personal details — Fixed for the supplied reproduction. questions.test.ts and replies.test.ts: sensitive draft refused before binding exact text; no history write.
9. The decision editor retains a name identified in a sibling field — Fixed for the supplied reproduction. analysis.test.ts: actual decision removes Toby from both decision and next test while preserving category and price wording.
10. Monitoring discards explicit deletion markers for search-only evidence — Fixed for the supplied reproduction. evidence.test.ts: standard ingest observes own/deleted comment; replies.test.ts: explicit search-only root removal from MonitorFlow.
11. A deleted comment’s correction can return in a later conclusion — Fixed for the supplied reproduction. evidence.ts: retire all alias reviews on deletion and skip ineligible alias transfer; evidence.test.ts one-time transfer and replies.test.ts removed-message invalidation/grounded replacement.
12. An older monitoring result removes a newer manually collected reply — Fixed for the supplied reproduction. replies.test.ts stale monitoring prefetch followed by newer manual refresh retains both messages; scheduled reader obtains current thread under serialization.
13. A missing author is treated as proof that the reply was deleted — Fixed for the supplied reproduction. mapping.test.ts and replies.test.ts: readable body with [deleted] author remains active; actual explicit removal honored despite contradictory post count.
14. Link verification leaves a verified own comment counted as a buyer — Fixed for the supplied reproduction. questions.test.ts: verified own comment retired at link before refresh and new conclusion.
15. Generic monitoring identifies own authors without retiring their buyer evidence — Fixed for the supplied reproduction. evidence.test.ts: standard monitoring own root/comment observation retires matching previously found evidence.
16. A previously identified own reply becomes a customer after a login is unlinked — Fixed for the supplied reproduction. replies.test.ts: durable own observation persists after login detachment; unrelated-platform identity remains buyer.
17. A later reply edit reverses the owner’s restore and reinstates an undone correction — Fixed for the supplied reproduction. evidence.test.ts: repeated merge after restore/clear retains owner changes; replies.test.ts out-of-order edits and alias grouping.
18. A connected post retains a withdrawn location after a successful edit — Fixed for the supplied reproduction. search.test.ts: connected Miami story edited to no location, same ID becomes unknown; explicit Orlando correction survives another read.
19. A community listing of malformed posts still reports an empty search — Fixed for the supplied reproduction. connector.test.ts malformed children entries return failure or partial usable posts; search.test.ts distinguishes malformed listing from empty and preserves completed pages.
20. Retrying missing labels for a later question overwrites the earlier stance — Fixed for the supplied reproduction. analysis.test.ts: pending v2 association retains v1 AI For, subsequent prompt includes only v2 assumption and labels it; migration 427 persists per-version pending flag.
21. Two saved assumptions can collapse into one answer link — Fixed for the supplied reproduction. studies.test.ts: reject over-240-character assumptions on create/edit before truncation; StudyForm shows same limit, permits unrelated edits to legacy unchanged text.
22. Opening one question version mixes in other versions’ editable stances — Fixed for the supplied reproduction. research-sources-render.test.ts: actual Research Questions version-count press opens Answers only for selected version; shared drill-down carries version.
23. Recalculation accepts a priced purchase from a reply with no usable text — Fixed for the supplied reproduction. replies.test.ts: metadata-only placeholder stays extraction-pending, no analysis model call, paid count stays zero. analysis.test.ts pending not no_data/other.
24. Saved conclusion records lose unconfirmed label indicators — Fixed for the supplied reproduction. research-sources-render.test.ts: frozen snapshot stance/scenario/payment displays archived review state, including unconfirmed indicators and privacy marker.
25. The scrubber changes the substance of the owner’s saved next test — Fixed for the supplied reproduction. analysis.test.ts: actual decide retains kids dance classes, kids enjoy parties and 1500-2000 price span; scrub.test.ts positive/negative contexts.
26. Answers blames active filters when all records were excluded — Fixed for the supplied reproduction. research-sources-render.test.ts: all excluded with defaults uses computed reason and exposes excluded rows.
27. Stopping label extraction still saves a conclusion and runs reply acknowledgement — Fixed for the supplied reproduction. analysis.test.ts: simulated cancelled engine rejects recalculation, snapshots remain empty, new replies remain 2, summary remains unsaved.
28. Guarded findings block ordinary posts from Feed processing — Fixed for the supplied reproduction. findings.test.ts: 30 protected rows ahead of ordinary work, actionable counts and selection exclude protected before cap.
29. Manual attachment silently discards text for an existing grouped reply — Fixed for the supplied reproduction. replies.test.ts backend refusal; renderer test presses form and verifies error and original URL/summary remain, no reload.
30. Saving an unchanged correction silently confirms an AI label — Fixed for the supplied reproduction. analysis.test.ts explicit equal value leaves payment unconfirmed, explicit Confirm distinct; render test disables no-op Save.
31. A saved decision can be submitted again with no changes — Fixed for the supplied reproduction. research-sources-render.test.ts existing unchanged decision/insufficient status actions disabled; backend retains existing revision for no-op.
32. Research progress and monitoring failures still expose English and raw status codes in Russian — Fixed for the supplied reproduction. replies.ts controlled typed errors including signed-out/CAPTCHA/takeover and old stored text; Russian dictionary exact entries for these and Labelling research story, fixture translation and i18n coverage.
33. Disabled clarification, attachment and decision actions lack reasons — Fixed for the supplied reproduction. research-sources-render.test.ts adjacent missing URL/summary, unchanged decision and insufficient reasons; RepliesPanel and ConclusionsTab derive blockers from same validation.
34. Research calls still-accessible originals deleted — Fixed for the supplied reproduction. research-sources-render.test.ts neutral no-longer-verifiable badges and inert links; own/merged retirements do not assert external deletion.
35. Checked requirements still certify behavior contradicted by the current revision — Fixed for the supplied reproduction. Reopened affected REQ-019/021/022/023 criteria before repair via MarkView, DEC-074 proposed and linked; current verification and outstanding evidence gaps recorded here.

### Codex · 2026-12-18

First latest review (38 reported violations) — mapping by explicitly supplied summary only. These entries describe identifiable problems, not reconstructed IDs or an exhaustive list. All unprovided entries and the earlier newer review's 20 exact entries and actual R-ID mappings remain not fixed for the finding gate (missing detail; supervisor forbade new retrieval and guessed IDs).

- Names, obfuscated emails, social handles, addresses and day-month birth dates in English and Spanish — Addressed supplied examples and common contexts in scrub.test.ts plus persisted-record/history tests. General language/context coverage depends on reader flags and contextual recognition; absolute privacy criterion remains unchecked.
- Ordinary words and numeric price spans replaced by redaction markers — Addressed kids menu/dance/enjoy wording and paid/package-for 1500-2000; scrub.test.ts and actual decide test, follow-up d8ca8ab.
- Reddit reported-count discrepancy affects ordinary pipeline completeness and Send Gate — Addressed with opt-in requireCompleteComments for research; connector.test.ts verifies ordinary flags unchanged; browser-watch/evidence focused rerun after preserving explicit account identity.
- One respondent in two linked threads counts as two customers — Not fixed — exact detail unavailable. Current counts explicitly represent distinct source-specific stories, messages and threads, with multiple messages in one story grouped. Cross-thread actor merging could erase distinct episodes or versioned answer context. No unique customer count or accepted risk claimed.
- Stale monitoring snapshot can mark a newer reply unavailable — Addressed; replies.test.ts newer manual read followed by old monitoring input retains both replies via serialized actual re-read.
- With a count mismatch a deleted reply is never marked — Addressed for explicit removal markers: replies.test.ts contradictory count and missing-author readable message preserves active text while explicit deleted comment retires. Omission without explicit removal under incomplete read remains uncertain, as specified. Exact missing reproduction unavailable.
- Stories awaiting AI labels counted as no payment data — Addressed; analysis.test.ts pending story excluded from no_data and other classifications; replies.test.ts metadata-only pending cannot become fabricated priced purchase.
- Confirmed assumption lost if edited before evidence — Addressed; analysis.test.ts confirms an assumption before evidence, edits hypothesis to another version, earlier confirmation and context persist.
- Address, counter, region, CSS and language findings referenced without the exact reproduction in the first review summary — Not fixed — detail unavailable to this step for individual findings. Related concrete issues in the supplied second review were repaired and individually documented. No missing titles or identifiers guessed.

The first integrated check at 6db409d exposed 8 failures beyond the targeted suites (6 cloud restore/takeover, 1 browser-watch identity and 1 price span). Source follow-up d8ca8ab registers the privacy trigger callback fail-closed for offline connections, preserves selected-account identity while excluding unrelated platforms, and preserves explicit price context. Cloud/analysis/scrub/evidence/database 115 tests and browser-watch/evidence 65 tests passed. Full verify rerun in progress. Previous records including the earlier 41 local entries remain retained. No push or deployment.

### Codex · 2026-12-18

Final round-3 repair verification. Source 6db409d and follow-up d8ca8ab. Final npm run verify exit 0 at d8ca8ab: 402 test files, 8,280 tests passed, 7 files/22 tests skipped, both TypeScript checks, ESLint and production main/preload/renderer builds. Renderer index-Cvhqk2kE.js, CSS index-B4TRB8so.css; existing classic theme-boot.js Vite warning. Log logs/research-review-round3-verify-final.log. First full run's eight failures are resolved by the follow-up: selected-account ordinary monitoring, fail-closed offline trigger registration with immutable snapshot retained through cloud restore, and contextual price range. No new live engine or MarkView browser run, no production data, no publishing, push or deployment. All 3 delegated areas and privacy follow-up finished.

Exact known R1–R47 rechecked for their original reproductions, with current targeted/full suite evidence below. Newer local findings are mapped only by explicit descriptions. No fabricated R-ID association or risk clearance.

R1: Current replies.test.ts unchanged refresh keeps metadata-only context; alias/history privacy regression now covers retired rows.
R2: Current evidence.test.ts and replies.test.ts later extraction/legacy context and marked historical redaction.
R3: Replies test own-context metadata, new private draft refusal.
R4: Expanded scrub.test.ts positive/negative age, parenthetical, common-word, multi-name, contact and Spanish cases; analysis.test.ts cross-field decision and price span. Fixed for the supplied examples; generalized recognition remains contextual and criterion 6 is open.
R5: Current evidence.test.ts one quote and replies.test.ts metadata-only context.
R6: evidence.test.ts tracked progress and failure suppression, new legacy research diagnostic cleanup.
R7: evidence.test.ts URL/fullname and platform guard plus actual Feed refusal, findings.test.ts protected queue, search.test.ts guarded web discovery.
R8: Replies null/truncated listing, connector opt-in strict completeness.
R9: Connector direct expansion and replies malformed/missing morechildren tests.
R10: Replies scheduled root removal and explicit search-only root monitoring.
R11: Replies linked removal/old extraction and search.test.ts exact previous snapshots.
R12: Questions/Replies status and actual renderer neutral unavailable label.
R13: Replies lost support/incomplete refresh/re-read; evidence aliases retired on removal.
R14: Replies out-of-order edit and evidence one-time alias transfer.
R15: Replies current newly own identity and durable ownership after unlink.
R16: Evidence/search/questions/replies tests own observations across generic reads, link check, products, and repeated reads.
R17: Replies non-anchor grouping plus alias merge idempotence and retirement.
R18: Shared filter and analysis effective origin, current renderer tests.
R19: Replies counters and analysis cancelled recalc does not acknowledge.
R20: Search same link in two studies.
R21: Renderer per-message clarification, reply version binding retained.
R22: Safe engine tests; reply pending extraction explicitly requires source refresh.
R23: Analysis v2 pending re-label preserves v1 stance; routed version drill-down test.
R24: Actual routed renderer click and exact message IDs.
R25: Renderer active message totals and deletion tests.
R26: Current renderer count and unconfirmed fixture tests.
R27: Analysis three-family and current conclusion renderer tests.
R28: Reopened affected criteria before repair and updated six requirements, DEC-074 with visible privacy marker; explicitly unchecked unresolved criteria.
R29: Scrub test revised contact, date, street and price-span patterns; context limits recorded.
R30: Intake/search transient raw-source paraphrase and short whole-copy tests.
R31: Evidence one quote, reply test metadata-only.
R32: One-time alias transfer and stable grouped story tests.
R33: Durable own observation and platform-scoped unrelated author tests.
R34: Replies incomplete/failed reads preserve prior facts; metadata-only pending label guard.
R35: Replies successful acknowledgement and cancellation regression.
R36: Engine tool-free selection and previous real-engine regression; current suite covered scripted engine, no fresh live run.
R37: Search paused mid-read and write boundary test.
R38: Connector malformed posts partial/wrong listing, search retry tests.
R39: Current actual routed count click renderer and version drill-down.
R40: Answers excluded count and computed empty reason renderer test.
R41: Shared filter sample membership/origin tests.
R42: Renderer per-bucket unconfirmed counts; pending and frozen status tests.
R43: New controlled monitor reason codes, Russian translations including exact errors and progress; renderer+i18n coverage.
R44: Question and clarification channel-language tests, custom disclosure and privacy refusal.
R45: Source-qualified .row gap selectors, tokens, unchanged CSS bundle index-B4TRB8so.css. No fresh browser geometry claimed.
R46: Actual routed renderer tests, dictionary coverage, no unused component changes.
R47: All six requirements have exactly one Implementation progress heading and criteria reflect current evidence.

Current criteria REQ-018 5/5, REQ-019 7/8, REQ-020 2/5, REQ-021 3/6, REQ-022 7/7, REQ-023 5/6, each with one Implementation progress section. Privacy acceptance remains open for incomplete/name-context evidence, cross-thread respondent issue remains unverified without detail and legacy already-collapsed assumption context cannot be reconstructed. Full-v1 publishing and clarification sending are deferred; DEC-074 is proposed. The supervisor explicitly directed reporting missing_evidence: actual latest 38 entries and prior newer 20 entries and all newer run-assigned R IDs remain unavailable. The supplied 35 and previous 41 local entries have code/evidence records but the exact finding gate is not cleared.

### Agent · 2026-12-18

Round 4 repair, 2026-12-18 (source ab847cf and 097e270 on top of 2f3183f).

The run's findings list was recovered: the Cockpit run record of this implementation run holds all 180 findings with their ids, titles, criteria and details (read-only, allowed by the run supervisor). This closes the evidence gap that failed the earlier attempts. Id map: R1–R47 first and second review at 1f01b36; R48–R68 first review at f5a9fe9 (21 entries); R69–R109 second review at f5a9fe9 (the 41 entries recorded above as local numbers 1–41, in the same order); R110–R145 first review at ad3083a (36 entries); R146–R180 second review at ad3083a (the 35 entries recorded above as local numbers 1–35, in the same order).

R48–R68 and R110–R145 had never been seen in full by a repair step. Result of this round, each with a regression test:
- Privacy: R48, R49, R50, R54, R110, R111, R112, R113, R114, R115, R116 fixed; R51, R52, R53 no longer reproduce and are pinned by a test. Scrubber rewritten to act on positive evidence and to refuse or blank what it cannot resolve; the owner's own plan is not rewritten; migration 428 reduces every generic copy of a guarded thread once.
- Collection: R55, R56, R58, R117, R118, R119, R121, R122, R123, R125, R126, R127, R129 fixed; R120 no longer reproduces; R124 fixed by the branch the finding allows plus no AI draft from omitted text (DEC-076, proposed, chosen by the run supervisor, not by the owner).
- Analysis: R59, R60, R128, R130, R131, R132, R133, R134, R135, R136 fixed; R62, R63 no longer reproduce and are pinned by tests. Migration 429.
- Renderer and rules: R57, R64, R65, R66, R137, R138, R139, R140, R141, R142, R143, R144 fixed; R61, R67 no longer reproduce and are pinned by tests. The real-engine test (installed Claude Code, synthetic data, no connector writes) now also covers reply summaries, translation and a conclusion after a labelling retry; it passed 2 of 2.
- Records: R68, R145 — REQ-019 criterion 6 and REQ-021 criterion 6 stay unticked; REQ-021 criterion 3 and REQ-023 criterion 2 are ticked again with the evidence in their progress sections.

Known limits kept open, not claimed fixed beyond the reviewed cases: a child's name in lower case inside ordinary mixed-case text is removed only when the AI reader flags it; the direct read of an omitted comment (R119) rests on a scripted site answer; old duplicate Reddit records (R125) are joined only when the thread is found again; stance rows an earlier build created for the owner (R133) are not cleaned up; arrow-key movement in the Answers list (R142) has no test; no layout measurement in a browser tab was made after the CSS and screen changes; ordinary Reddit callers keep four small differences from main that earlier rounds introduced (one GET instead of two in fetchThread, duplicates inside one batch dropped, an added removedCommentIds field, readComments reading the thread when the count is unknown).

Verification: npm run verify passed on the combined tree: both type checks, ESLint, 404 test files and 8,533 tests passed (7 files, 23 tests skipped), production build renderer index-DOHgIaxJ.js. Log logs/research-round4-verify.log. No push, deployment, live account or publishing.

### Agent · 2026-12-18

Recovery attempt 1 after the re-check at 6d684aa, 2026-12-18 (source d4f85aa, records on top of it).

The re-check confirmed 175 of the 180 findings and left five open: R4, R28, R29, R144, R180. Each was reproduced at HEAD before it was changed.
- R4 (child names): the scrubber now removes a brother or sister named after a child the text already gave away ("our daughter Emma and her brother Jack", "his little sister Zoe", Spanish "su hermano"), never a brother-in-law and never the sibling of an adult ("my wife and her brother Tom" is unchanged). A lower-case name after "my son" in a lower-case line stays a case the rules refuse to guess: on the way in from a source it is blanked or refused by unresolvedCue; the owner's correction used to skip that refusal and now takes it ("The correction still gives personal details that could not be removed. Write it without the name or contact.", with its Russian). The earlier statement "R4 fixed" in the round-3 note is superseded by this note and by REQ-019; criterion 6 stays unticked because a lower-case name inside ordinary mixed-case text is still removed only when the AI reader flags it.
- R29 (contacts): a local number in two groups of four, with no word beside it ("9123 4567", "9123.4567"), is removed. Two years ("2019 2024") and an ascending range beside a word for money ("paid 1500 2000") are kept, as are "1500-2000" and "cost about 1500000".
- R144 (AI actions pressed): "Attach verifiable link" is now submitted in the routed screen test: the call with the typed link, summary, quote and region, the progress with Stop while it runs, the form cleared and the list reloaded when it ends. The four other actions were pressed already.
- R28, R180 (records): REQ-018, REQ-020 and REQ-022 carried the round-3 progress text (source d8ca8ab, 8,280 tests, "the finding/release gate cannot be cleared"). All six requirements now state the current repair state with one progress heading each; the limits R119, R125 and R133 are in REQ-021 and REQ-023, not only here. Counts: REQ-018 5/5, REQ-019 7/8, REQ-020 2/5, REQ-021 4/6, REQ-022 7/7, REQ-023 6/6. DEC-067 to DEC-074 and DEC-076 remain proposed.

Checks: the new scrubber tests (6) pass and the correction test and the Attach test were each shown to fail when the code they cover is taken out. npm run verify at d4f85aa exit 0: both type checks, ESLint, 404 test files, 8,541 tests passed (23 skipped), production build renderer index-DCDtiVmO.js; log logs/research-recovery-r4-verify.log. Not done: a layout measurement in a browser tab, a live account read, publishing. Full-v1 publishing and clarification sending stay deferred (REQ-020 criteria 1, 4, 5; REQ-021 criterion 4).

### Agent · 2026-12-18

Version and records at c69af73, 2026-12-18 (step "Bump the version", plan re-created after the repair rounds).

Version: package.json and package-lock.json (root entries) read 1.7.0, set by commit 15a753d (`chore: release 1.7.0`, its own commit, three version lines only). origin/main is 1.6.0 and the branch is 0 behind, so 1.7.0 is the one bump this change needs: customer research is a new capability (minor, DEC-011), and one change that reaches main bumps once (README Versioning, lessons 9 and 93). The later repair rounds on the branch (R1–R180, up to c69af73) are part of the same unmerged change and do not bump again. No tag is made here: v1.7.0 belongs on the merge commit.

Records: REQ-019 and REQ-021 had no mention of source c69af73 (R110, R148, R149, R173; only scrub.ts, findings.ts and their tests changed). Both now carry a Round 6 paragraph and the verification at c69af73 (npm run verify exit 0, 404 test files, 8,566 tests passed, 23 skipped, CI check "verify" passed on run 50341201827). Criterion counts are unchanged and true: REQ-018 5/5, REQ-019 7/8, REQ-020 2/5, REQ-021 4/6, REQ-022 7/7, REQ-023 6/6. Criterion 6 of REQ-019 and REQ-021 stays unticked: a lower-case child's name that no list knows is removed from a summary only when the AI reader flags it. REQ-018, REQ-020, REQ-022 and REQ-023 keep their d4f85aa verification lines: c69af73 changes none of their code. Still deferred: REQ-020 criteria 1, 4 and 5, REQ-021 criterion 4, the live test post. DEC-067 to DEC-074 and DEC-076 stay proposed.

### Agent · 2026-12-18

2026-12-18, Build and release step. Released 1.7.0; local install is pending.

- Merge: PR #48 was merged into main with merge commit 8f777a5 (head fc318a5, CI verify green on the PR). The merge commit's tree is identical to fc318a5, so what was built is what was verified. CI on main at 8f777a5 also finished green (run 50354356951).
- Release: tag v1.7.0 sits on 8f777a5; GitHub release v1.7.0 carries Product-Promotion-Desk-mac-arm64.zip (sha256 197b50c668a5a3de41c7e10476f58f87123fef0f17d38ec48bd61f3aa0008f93, the `npm run dist` output copied, ad hoc signed and zipped; bundle version 1.7.0, signature verifies). The version bump is the earlier commit 15a753d.
- Not installed locally, by the Cockpit supervisor's ruling: the owner's 1.6.0 app is running with an account browser window open, and `npm run deploy:local` quits it (stopping all automation) and brings back the Keychain prompt. The installed app stays 1.6.0 until the owner runs `npm run deploy:local` or installs the zip. This is not a delivery of "Installed on mac"; nothing was checked against an installed 1.7.0.
- Tag v1.6.0 does not exist (the 1.6.0 release commit 1bfd525 on main was never tagged); it was not tagged retroactively.
- MarkView moved the feature to resolved by itself after the merge. Acceptance (closed) is the owner's: not every acceptance criterion is ticked.
- Still open for the owner, unchanged: DEC-067 to DEC-074 and DEC-076 are proposed (no owner acceptance); criterion 6 of REQ-019 and of REQ-021 is unticked; the opt-in real-engine and Chrome test suites were not run, so research against a real AI engine and live sites is unproven; full publishing (REQ-020 criteria 1, 4, 5; REQ-021 criterion 4) and clarification sending stay deferred.
- Migrations 417 to 424 apply at the first start of 1.7.0 on the owner's data.

### Agent · 2026-12-18

Check in a MarkView browser tab (2026-12-18, Cockpit step "Check it in a MarkView browser tab"). I walked the Research flow as a user in MarkView tab PPD170. The app under test was the 1.7.0 dist build of c69af73 (the later commits change docs only), run as its own process with a scratch PPD_DATA_DIR in web mode on 127.0.0.1:47833 with automation paused. The owner's installed app is still 1.6.0 and its data was not touched. Seed: products VIVAA and Natal Mystic, one Reddit account vivaa_team (not signed in) with channel r/Miami. The walk covered: blank question refused; VIVAA study with all optional fields; list columns; search plan edited and saved; a real Claude Code web search with partial results (web: page unreachable, 7 stories; r/Miami: sign-in required) and Retry plus Continue to conclusions; finding metadata; the Miami filter (5 of 7; unknown region and South Florida not counted); Exclude and Restore 7, 6, 7; label Confirm and Correct; stance Confirm; Statistics units and exact drill-downs; the shared filter kept across tabs; a saved conclusion and a saved decision with next test; a local research draft through version, review, edit, re-version and reject, with publishing disabled; a manual link with a child's name, birth date and phone stored as [name], [date] and [contact]; Pause refusing new work; a question edit making v2 while v1 keeps its 7 answers; Natal Mystic seeing no VIVAA study, story or feed item. Nothing was posted: drafts, approvals, send_actions, opportunities and passport versions stayed at 0. Bugs filed: BUG-070 (medium: web stories older than the plan's period are kept and counted), BUG-071 (low: a manual link to an address already found silently rewrites that story), BUG-072 (low: the first search phrases are the question glued to audience and place). Not exercised live: linked-thread reading, monitoring, reply grouping, deletion marks and clarification drafts (no signed-in account), a deleted original, a repeated search, the three-family and 3→2→3 examples (covered by tests). The installed app still needs npm run deploy:local by the owner. Each requirement's Implementation progress now carries a "Live walk-through" paragraph.

### Agent · 2026-12-18

2026-12-18, local install of 1.7.0, on the owner's request ("if everything is ready, reinstall the application").

- Checked first: PR #48 merged into main as 8f777a5; CI on main green (run 50354356951); tag and GitHub release v1.7.0 sit on 8f777a5 with Product-Promotion-Desk-mac-arm64.zip. The feature branch is ahead of main by docs commits only. The owner's 1.6.0 app had no send in progress and no open run.
- Installed: `npm run deploy:local` quit 1.6.0, built and installed 1.7.0 into /Applications (ad hoc signature, `codesign --verify --deep --strict` passes, bundle version 1.7.0).
- Before the first start a copy of the database at migration 416 was saved to "~/Library/Application Support/Product Promotion Desk backups/before-1.7.0-…/ppd.sqlite" (integrity_check ok).
- First start: migrations 417 to 429 applied on the owner's data (quick_check ok, 157 sends before and after); a reconcile run finished ok; the main window and an account browser window (reading post numbers) are open.
- Not verified: the Research screens inside the installed app on the owner's data, and the Keychain prompt for the vault, which only the owner can answer (ad hoc signature, as with every earlier install).
- Unchanged and still open: BUG-070, BUG-071, BUG-072 (new); DEC-067 to DEC-074 and DEC-076 proposed; acceptance of the feature is the owner's.

### Agent · 2026-12-18

2026-12-18, 1.8.0: the owner's report on the installed 1.7.0 and its repair (DEC-077).

- Report: a search for stories started Claude Code although Codex was chosen in Settings, and after a long wait failed with nothing found.
- Reproduced on the owner's own question with the real engines on a scratch database: research took a tool-free engine instead of the chosen one; the single web-search call was stopped at its 6-minute limit with Claude Code (opus), nothing was kept and the step gave no reason.
- The owner chose: research works with the engine chosen in Settings; the search is split into steps.
- Built (PR #50, merged as 842bc96): the chosen engine for every research AI step; a web search of one short address-finding call and one read per page, three at a time, each story kept at once, "Pages read: N of M" on the step; a second search for other sites when most pages would not open; a failed step names its reason; a web story dated before the plan's period is left out (BUG-070); the default plan has the question alone as its phrase.
- Checked: `npm run verify` green (8568 tests). Live on the owner's question, scratch database: Codex gpt-6.3-astra 12 stories in about 5.5 minutes over two rounds (13 of 32 pages would not open, Reddit refuses its reader); Claude Code opus 7 stories in about 6 minutes.
- Released and installed: tag and GitHub release v1.8.0 on 842bc96; /Applications/Product Promotion Desk.app is 1.8.0 (ad hoc signature verifies) and running. No migration in this version.
- Not verified: the Research screen of the installed 1.8.0 on the owner's data by eye; a connected Reddit community read with Codex. Not changed: Feed triage and the website reader still refuse an engine that is not tool-free; BUG-071 and the rest of BUG-072 (the plan rebuilt after a question edit) stay open.

### Agent · 2026-12-18

2026-12-18, 1.9.0: delete a study, on the owner's report "I cannot delete a study".

- Found: a study could be created, paused and ended, but there was no deletion at all.
- Built (PR #51, merged as 00fa31c): `research.delete` removes the study with everything collected in it (question versions, search plan, stories with labels and corrections, conclusions, decisions, drafts, linked threads and their messages) by the tables' own cascade. Nothing on any site is touched; what the product remembers about sources apart from a study stays. It is refused, with the reason shown, while the AI or a search works in the study and while a post of the study is scheduled. "Delete study" stands beside "Edit study" with a confirmation that names what is deleted; afterwards the list of studies opens.
- Checked: `npm run verify` green (8569 tests). On a copy of the owner's database both studies were deleted: 11 stories with their labels gone, posts, drafts, sends, channels, accounts and products unchanged, `foreign_key_check` empty.
- Released and installed: tag and GitHub release v1.9.0; /Applications/Product Promotion Desk.app is 1.9.0 and running. No migration.
- Not verified: the button pressed by eye in the installed window. Not built: deletion from the list of studies, several at once.

### Agent · 2026-12-19

2026-12-18, 1.10.0: research quality and insights, on the owner's review of a nine-story study.

- Built: the state "Not enough data" (no verdict under three stories that take a side), the stricter rule for "against", the fit of the sample against the audience and place, the reading of the stories as a whole (interpretation, contradictions, recommendations, new observations, gaps), and labels without a per-label confirmation (one optional press per story). Migration 430.
- Checked: `npm run verify` green (8580 tests). Live on a copy of the owner's study with the engine chosen in Settings: 244 s; four conditions (parent 9/0/0, child aged 5 to 10 6/0/3, organised the birthday 7/0/2, lives in Miami-Dade 0/0/9); four paragraphs, five contradictions, five recommendations, six new observations with their stories, six gaps. The reading itself named the owner's two points: the "against" story is no refusal, and no story is confirmed as from Miami-Dade. `integrity_check` ok.
- The agent's own choices, open to the owner: minimum of three stories, twice the stories for a leading side, at most five conditions, at most 150 stories in the reading.
- Not built: the reading under a filter (hidden there). Not verified: the new blocks by eye in the installed window.
