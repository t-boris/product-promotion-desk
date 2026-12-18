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
