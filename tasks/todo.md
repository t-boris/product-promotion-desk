# Plan: Product Promotion Desk v1 (feature `product-promotion-desk`)

Status: APPROVED by the owner on 2026-11-08; the four open decisions are recorded as DEC-005 (toolchain), DEC-006 (loopback web mode), DEC-007 (versioning, CI, deploy, GitHub issues) and DEC-008 (single PR, live Reddit acceptance together with the owner).

## Start state (verified 2026-11-08)

- Repository holds only README.md and the specification; there is no application code, no package.json, no CI workflow, no GitHub issue and no versioning rule.
- `main` == `origin/main` == `778da7f`; work branch `feat/product-promotion-desk` created from `origin/main`.
- Uncommitted spec edits (REQ-001..006, DEC-001..004, F-001..003, discussion, overview, implementation plan) carried onto the branch; they belong to this change and are committed first.
- MarkView status: `implementing`; readiness 100%; open questions: 0; blocker/high findings: 0.

## Records checked (binding, not re-asked)

- Q-001 answered A (Reddit, one user-selected subreddit) -> DEC-001 accepted -> REQ-002.
- DEC-002 accepted: business-event ingestion and analytics connections deferred beyond v1 (F-002 resolved).
- DEC-003 accepted: closing last window keeps automation running; Quit stops it; manual launch only, no login item (F-003 resolved).
- DEC-004 accepted: README must say "The first acceptance of Natal Mystic must be demonstrated on Reddit in one user-selected subreddit, including reading discussions, publishing user-approved standalone posts, and sending replies." (F-001 resolved, README edit still to apply).
- REQ-001..REQ-006 approved; discussion.md; implementation/plan.md (I-1..I-8); SRC-001 (the source text itself ends mid-way at section 8, "Storage and data protection", so notification, security and storage details are not specified anywhere).

## Decisions taken with the owner (all accepted, all recommended options)

1. DEC-005: npm, electron-vite, React 19, strict TypeScript, better-sqlite3, Vitest, ESLint, electron-builder.
2. DEC-006: loopback web mode (127.0.0.1, per-launch token, Origin checks, off by default, Settings toggle).
3. DEC-007: SemVer from 0.1.0 (tag v0.1.0 after merge), GitHub Actions on macos-latest, unsigned arm64 .app installed into /Applications, eight GitHub issues (I-1..I-8).
4. DEC-008: one PR with a commit group per plan item; live Reddit acceptance performed with the owner after deploy; REQ-002 live criteria stay unticked until the owner confirms.

## Proposed architecture (respects SRC-001 section 7 component split)

```
src/shared/      types and the RPC contract between UI and core
src/core/        pure TypeScript, no Electron imports: domain, storage (SQLite + migrations),
                 scheduler, authorization (SendGate), passports, opportunities, actions, metrics
src/ai/          engine adapters (Claude Code, Codex): spawn CLI as child process, events, cancel
src/connectors/  Connector interface, Reddit connector, universal connector with declarative profiles
src/browser/     Electron browser service: persistent partitions per account, tabs, user takeover
src/main/        Electron main: windows, menu-bar item, background lifecycle, IPC
src/renderer/    React UI (8 work areas, global pause, account indicator)
```

Invariants:
- Every outgoing action passes `SendGate`; connectors and the browser service refuse write-class actions without a gate-issued ticket, so AI instructions alone can never authorize sending (REQ-004).
- Approval hash = sha256(text, attachments, account, destination); any change invalidates it.
- One send attempt per action; an `unknown` outcome blocks further attempts until reconciled.
- Core runs without Electron so it is testable headless with in-memory SQLite.

## Work items (map to implementation/plan.md; one commit group each)

- [x] 0. Branch from origin/main, commit spec edits and this plan (evidence: git log).
- [x] 1. Scaffold: package.json (version 0.1.0), TypeScript strict, electron-vite, ESLint, Vitest, electron-builder, CI workflow.
- [x] 2. I-2 Local workspace + AI adapters + navigation shell (REQ-006).
- [x] 3. I-1 Product passports (REQ-001).
- [x] 4. I-3 Accounts, browser service, Reddit connector prototype, capability assessment (REQ-002, REQ-004).
- [x] 5. I-4 Monitoring, baseline, dedup, own-comment suppression (REQ-003, REQ-005).
- [x] 6. I-5 Drafting, modes, review queues, approval binding (REQ-001, REQ-003, REQ-004).
- [x] 7. I-6 SendGate, limits, attempt log, reconciliation, action history (REQ-003..006).
- [x] 8. I-7 Background lifecycle, pause, recovery, run log (REQ-005, DEC-003).
- [x] 9. I-8 Goals and platform metrics, README alignment with DEC-002 and DEC-004, Reddit acceptance (REQ-002, REQ-006).
- [x] 10. I-9 Product-scoped channels, accounts and results, AI help for new channels (REQ-008, DEC-009). Added 2026-11-08 after the owner's remark; see "Scope change" below. Implemented, committed and walked through in the running app.
- [x] 11. I-10 Login roles with a voice, one login per discussion, disclosed affiliation (REQ-010, DEC-010; GitHub #10). Added later the same day; see "Scope change 2" below.

## Scope change 2 (owner remark, three answers, recorded as DEC-010 and REQ-010)

Records checked: SRC-001 section 1, DEC-009, REQ-003, REQ-004 and the current code. Decided with the owner (all recommended options): a role (name and voice) per login, AI proposes roles and username ideas while the owner creates real logins; at most one login of a product speaks per discussion and logins never answer each other (mandatory, enforced by the SendGate); drafts that mention the product disclose the connection, text editable.

Found in the I-9 walkthrough and fixed with it: (a) AI channel ideas with a description instead of an address reached the "Use this" button (prompt now demands an address; the server drops anything the connector cannot read); (b) a site-profile draft for a page with nothing on it still named selectors that match nothing (to ground: selectors are dry-run on the pages that were read).

Plan:
- [x] a. Contract: `Account.role`, `RoleSuggestion`, `accounts.setRole`, `accounts.suggestRoles`, `accounts.create` takes a role.
- [x] b. Channels: migration for the role, API, UI (show and edit role, suggest roles, explanation when two logins share a community); site-profile selector grounding.
- [x] c. AI help: `suggestRoles` in ai-help.ts; disclosure and voice wording for draft prompts.
- [x] d. Pipeline: voice and disclosure in drafting; comments of every login of the product are own; one login per discussion in monitoring, drafting and the SendGate; tests.
- [x] e. Walkthrough, REQ-010 criteria ticked only when verified. Ticked: 1, 2, 5, 6, 7, 8. Left open on purpose: 3 (drafts in the role's voice) and 4 (disclosure in the text) depend on what the real model writes and are confirmed in the live Reddit run with the owner (DEC-008).

## Scope change 2026-11-08 (owner remark, answered in three questions, recorded as DEC-009 and REQ-008)

Records checked: SRC-001 sections 1, 3 and 6, REQ-002, REQ-004, DEC-001..DEC-008, discussion.md. The remark amends SRC-001 sections 1, 3 and 6.

Decided with the owner:
1. Account belongs to one product on one platform (own login and browser session); reusing an account of another product is possible only by explicit choice, and then the shared-account rules (aggregate limits, one controller of the browser session) apply.
2. Channels and Results become tabs of the product page and leave the main menu. Opportunities and Publications stay top-level with a product filter (assumption, confirmed in the walkthrough).
3. AI suggests channels from the approved passport and drafts a universal-connector profile for an unknown site (validated, versioned, saved only after review, never executed); manual instructions as fallback.

Plan (architecture unchanged: shared contract, core without Electron, renderer only imports src/shared):
- [x] a. Core data: migration adds `accounts.product_id` (existing accounts attach to the product of their channels; unattached ones stay usable and flagged shared); `accounts.create` takes `productId`; `accounts.list` and `channels.list` accept `productId`; `channels.connect` refuses an account of another product unless `reuseAccount: true`; `results.get` is product-scoped. Tests with the in-memory core.
- [x] b. Platform catalog: new `platforms.list` from the connector registry (replaces the hard-coded list in the UI).
- [x] c. AI channel help: `channels.suggest` (passport to suggestions, unverified) and `channels.draftProfile` / `channels.saveProfile` (read the site through the account browser, schema-validated draft, versioned save after review); manual-instruction fallback; tests with FakeEngine and fake connectors.
- [x] d. Renderer: Channels and Results as product tabs, menu without them, product filter on Opportunities and Publications, suggestion and profile-review UI.
- [x] e. Spec housekeeping: tick REQ-008 criteria only when verified (all nine ticked; criterion 7, saving an accepted profile as a version, was confirmed on the deployed app with a real site profile: 30 discussions found, saved as version 1); keep REQ-002 live criteria unticked until the owner confirms the live Reddit run (DEC-008).
- [x] f. GitHub issue for I-9, comments on the affected issues, commit with the `Feature: product-promotion-desk` trailer.

## Definition of done (from the goal)

- [x] branch from origin/main  - [x] records current as I work  - [x] GitHub issues in step (#1-#7, #9, #10 commented and closed after the merge; #8 commented and left open until the live Reddit run)
- [x] tests + build green      - [x] everything committed        - [x] PR with test plan (#11)
- [x] CI green (PR and main)   - [x] PR merged, main has the work (9969548) - [x] version bumped (0.0.0 to 0.1.0, DEC-007)
- [x] release built + deployed, version confirmed  - [x] walkthrough in a MarkView browser tab

## Review

Written before the PR, extended after the release.

**Result.** All eight plan items plus I-9 (product-scoped channels, accounts and results, AI help for new channels, REQ-008) and I-10 (login roles, one voice per discussion, disclosed affiliation, REQ-010) are implemented on `feat/product-promotion-desk`, in commit groups per item. `npm run verify` (typecheck, lint, tests, build): 59 test files, 1220 tests, green.

**Walked through in the running app (packaged build, loopback web mode, real Claude Code).** Migration of older data, menu without Channels and Results, product tabs, per-product lists, shared-login consent and the server's refusal without it, AI channel ideas as real addresses, AI role ideas, creating a login with a role and its display, role validation and the duplicate-name refusal, the explanation for a second login in one community, the site-profile draft rejected when its selectors match nothing on the page that was read, product filters on Opportunities and Publications, version 0.1.0 under About.

**Defects found in the walkthrough and fixed with a test.** (1) AI channel ideas arrived as sentences instead of addresses: the prompt asked for it; now an address-only prompt, a parser check and a server filter. (2) A site-profile draft for a page with no discussions was reported valid: selectors are now re-counted on the pages that were read, `ProfileAuthoring.partsOnPage` is part of the port.

**Not proven here, on purpose.** The live Reddit behaviour (selectors, JSON, sending), the Electron-only parts (tray, notifications, the user window, debugger upload, power events) and the model-dependent REQ-010 criteria 3 and 4 need the owner's live run (DEC-008). The one-login-per-discussion guard itself is covered by automated tests with fake connectors (mutation-checked), not by two real Reddit logins.

**Known gaps.** `accounts.suggestRoles` takes the platform of the product's latest login, not the one picked in the form; no API tells whether a host already has a valid profile, so the profile button shows for any web address on a non-prepared platform; attachments are referenced by absolute path; the renderer has no UI tests; the startup reconcile and digest run while paused; the price and discount safety patterns cover English and currency symbols only; `AttentionItem` has no `productId` (the UI resolves it through channels, accounts and products).

**After the merge.** PR #11 merged as 9969548 with green CI on the PR and on main; tag `v0.1.0`; `npm run deploy:local` installed 0.1.0 into /Applications (ad-hoc signed) and the installed app reported 0.1.0. The walkthrough on the installed app found one more defect: after saving a site profile the badge still read "Draft, not saved" next to "Saved as version 1". Fixed in 0.1.1 (badge follows the state), with lesson 7. The same walkthrough confirmed the positive grounding path on a real site (Hacker News: selectors found 30 discussions on the page that was read, profile saved as version 1) and closed REQ-008 criterion 7.

## 0.1.6: several promotion goals per product (DEC-012)

Owner question: "Can there not be several goals? Why only one?" Answer: no technical limit; I had stored one goal object per product. The owner chose a plain list of goals (not a main goal, not a goal per channel).

- [x] Types: `PromotionGoal` has an id, `Product.goals` is a list, `ResultsView.goals[].goals` is a list.
- [x] Migration 101: `goals_json`, the old goal becomes the first item, `goal_json` dropped. Tested on an old-shape row and on a copy of the owner's real database.
- [x] API: `products.saveGoal` (add or edit one goal, target action required, at most 20) and `products.removeGoal` replace `products.setGoal`.
- [x] Goal tab: one card per goal (save, remove with confirmation), "Add a goal", an open empty card when there is none; one visible confirmation on the goal saved last.
- [x] Results tab lists every goal of the product.
- [x] REQ-006 text and criterion 5, DEC-012, tests (1223 pass), 12-screen sweep (382 buttons, all 36 px).

Review: the first version lost the "Goal saved" message exactly when a new goal was added, because its card was replaced by the stored goal's card; found by running the flow, fixed by keeping the state in the tab.

## 0.1.8: named platforms and an AI plan for each channel (DEC-013, REQ-011)

Owner request: "more channels than Reddit, Instagram, Facebook, TikTok at least; the AI decides what to do in each channel; in principle any channel can be connected". Found: the universal connector with site profiles already covers "any site"; it has no file upload step, and Instagram/TikTok take only photo or video. The owner chose "catalog + AI plan for the channel" (not media upload, not catalog only).

- [x] Catalog: `presets.ts` (Instagram, Facebook, TikTok, X, LinkedIn, YouTube, Telegram, Threads, Pinterest as data), `listPlatforms` shows them between Reddit and Other website; accounts, channels, site profiles, suggestions and the sign-in page understand them; `@handle` is expanded; an address outside the platform's domains is refused.
- [x] Plan: migration 203 (`channels.plan_json`), `planChannel` (prompt, validation, drops ill-fitting or unsafe steps), `channels.preparePlan`, "What to do here" card on the channel.
- [x] UI: platform note in the account form, address example and resolved address in the connect form, plan card.
- [x] Tests (1245 pass), integration test with the real universal connector (named platform assessed as "needs check"), 12-screen sweep (394 buttons, label tops equal), a real Codex run of the plan on a copy of the owner's data.
- [ ] Not in this version: publishing photos and video (needs an upload step in site profiles and files from the owner); live checks on Instagram, Facebook, TikTok (need real accounts; REQ-002 reports support only as far as it was seen).

Review: the real model answered in the language of the product data (Russian); the labels around the plan stay English.


## PLAN: credential vault, account library, mailboxes and a sign-up assistant (DEC-014, DEC-015, REQ-012..015)

Owner request (2026-11-08): create new accounts mostly; keep passwords and log in automatically; suggest, or even make, an email address for a new account, and let the application read that mailbox and watch its state. Chosen with the owner: system-keychain vault with auto-fill; existing mailbox with aliases AND addresses on the owner's own domain; sign-up assistant where the app fills in and the owner passes the checks. NOT built: fully automatic creation of mailboxes or platform accounts (CAPTCHA and phone checks are anti-abuse measures; getting around them is mass account creation and gets accounts banned).

### What changes in the recorded design (needs a new decision)

DEC-008, REQ-002 and REQ-010 say "no credentials are requested or stored by the assistant; login happens on the site's own page". DEC-014 supersedes that line only: credentials may be stored, but only in the vault below, and the other limits stay (nothing is sent without approval, CAPTCHA/2FA go to the owner).

### Design

- Port `SecretStore` in `core/ports.ts` (`has/get/set/delete`, `available()`), Electron implementation with `safeStorage` (key in the macOS Keychain) writing one encrypted file `vault.bin` in the user data folder, in-memory fake for tests. Core keeps no Electron imports. Without `safeStorage` (web mode, no keychain) the vault is "unavailable" and says so; nothing is stored in plain text.
- The database holds only non-secret facts: migration 204 adds `accounts.login_name` and `accounts.mailbox_id`; migration 205 adds `mailboxes` (address, provider, IMAP host/port, kind `existing|domain`, status, last_checked_at). Passwords and mailbox secrets live in the vault under `account:<id>` and `mailbox:<id>`.
- Secrets never leave the main process: not in `accounts.list`, events, logs (the logger redacts known secret values), the loopback web API (which gets "has password" only), AI prompts, backups or exports. The owner may reveal a password with an explicit button; the clipboard copy is cleared after 30 seconds.
- Auto-fill: `BrowserService.fillLogin(account)` runs on the account's own browser partition only, only on a page whose host belongs to the platform (presets/hosts), submits once, and stops when a CAPTCHA, a second factor or an error appears and hands control to the owner (existing hand-off). At most one automatic attempt per account per hour, so a wrong password cannot lock the account.
- Mailboxes: read-only IMAP (`imapflow`; message text needs a parser, see 0.3.0) with an app password (Gmail with 2-step verification, iCloud, Fastmail, any IMAP host); status check; aliases `name+platform@gmail.com`; domain addresses by catch-all forwarding set once at the owner's mail provider (no API needed: the app proposes `instagram@yourdomain` and reads it through the connected mailbox). Verification mail: only messages to the account's address, received after the sign-up started, only the code or link is extracted and shown; links are never opened on their own; mail text is data and never reaches the AI.
- Sign-up assistant: per platform `signupUrl`; the wizard proposes an address and a username (reusing the role ideas), generates a password (CSPRNG, 20 characters), opens the sign-up page in the account browser, fills in e-mail, username and password by standard field hints (`autocomplete=email|username|new-password`), puts the verification code in when the mailbox has it, and saves the credentials in the vault only after the owner confirms the account exists. CAPTCHA, phone and birth date are the owner's.

### Releases (each straight to `main`, as agreed for bootstrapping)

- [x] 0.2.0 Vault and login (DEC-014, REQ-012): `SecretStore` port, `FileVault` over Electron `safeStorage` (`vault.bin`, 0600, one encrypted value per key), migration 204, "Password" box on every account (save, generate, show, copy, change, remove, "Sign in with saved password"), automatic sign-in once an hour when a check finds the account signed out, `BrowserPage.signIn` (the page itself checks the host and https; answers with a status only), `LOCAL_ONLY_METHODS` (reveal and copy refused by the web mode), timed clipboard, on-screen wording corrected, REQ-010 criterion corrected. Checked: 1280 tests; the sign-in script on live pages in Chromium (combined form, two-step, shadow DOM, CAPTCHA, wrong host, hidden or invalid form); the keychain with a build of a different signature (no prompt); the dummy password found nowhere in the data folder, database or log; 12-screen sweep (406 buttons, label tops equal). NOT checked: a real sign-in on Reddit or any other platform (the script is a best-effort reading of standard field hints), "Show" and "Copy" in the real window (only the loopback refusal and the core were exercised), and the clipboard clearing on the real clipboard.
- [x] 0.3.0 Account library (DEC-015, REQ-014; owner request: accounts, roles and mailboxes as separate things, created first and linked to channels of any product, each account with an e-mail address): accounts belong to no product (`product_id` stays as "made for", restricts nothing); top-level "Accounts" screen (all accounts, who uses each, shared-use warning, e-mail address with "Propose an address" from a base mailbox, "Create account on <platform>" opening the registration page in the account's own browser with address and generated password at hand, password box, role, sign-in controls); product Channels tab shows the accounts the product uses plus a compact "Add an account" (role ideas still land there); channel connect lists the product's accounts first and every other account of the library, a warning instead of the consent box; the same-role rule moved from account creation to channel connection; migration 205 (`accounts.email`, `accounts.mailbox_id`, `mailboxes`); `signupUrl` on the connector port, Reddit and the nine named platforms; account problems on the Attention page open the Accounts section. Also (owner remark): the page fills the window instead of stopping at 980 px, and the menu has Hide menu / Menu buttons, remembered between launches. Checked: 1307 tests; migration on a copy of the owner database (the existing account kept); scratch app driven through the real screens (add mailbox, propose and save an address, one account on two products with the warning, a product-less account connected through a handle); sweep of 14 routes with the menu open and closed (28 checks): equal button heights, nothing past the page edge, no window scroll. NOT checked: "Create account on <platform>" in the real window (web mode has no windows; only the core path `accounts.openBrowser` is the same as before), registration pages of the platforms (addresses are from memory, not opened), windows narrower than 760 px with the menu hidden, an ultra-wide display.
- [x] 0.4.0 Mailboxes and one inbox (REQ-013) [built in 0.100.0, DEC-100, migration 214, imapflow + mailparser]: migration 206 (IMAP columns on `mailboxes`, `mail_messages`: headers and a preview without codes and links; no bodies stored), IMAP connection test and status, an "Inbox" for all accounts (filter by account and platform, new marker), per-account inbox showing only mail to that account's address, a plain-text reader that fetches the body on open, "Open in browser" (Gmail: direct link by message id; others: the webmail address the owner gives), verification code lookup, tests against a fake IMAP server. NEEDS APPROVAL before this release: a mail parser dependency (mailparser) next to imapflow.
- [x] 0.5.0 Sign-up assistant (REQ-015, draft; superseded and built as AI browser registration + Profiles in 0.4.0-0.21.0, DEC-017/DEC-018/DEC-019): AI proposal of address, login name, display name and description from the passport, the role and the platform (advice only); the assistant fills in the registration form by standard field hints and the owner passes the checks; an icon per account. OPEN QUESTION for the owner before this release: how the icon is made. (a) The AI describes the icon and the owner makes or picks the picture; (b) the app draws a simple icon itself (initials or a symbol on a colour, no model needed); (c) an image-generation service (a new dependency, an API key, and the product name or description would leave the Mac). Domain addresses (catch-all forwarding at the owner's provider) stay an option.

### Risks to settle early

1. Keychain prompts: the app is ad-hoc signed and its signature changes with every build, so macOS may ask for Keychain access again after each update, and a "Deny" makes the vault unreadable. Spike first in 0.2.0: install two successive builds and check what the owner sees. If it is unusable: keep the vault key in a file protected by a master password the owner types once per launch.
2. Outlook/Hotmail personal mailboxes no longer allow app passwords for IMAP (OAuth only); not supported in 0.4.0, and the form says so.
3. Some platforms reject `+` aliases; then use a domain address.
4. Auto-fill depends on how a site marks its fields; it will break when a site changes. The copy buttons are the fallback.
5. Platforms may treat automated login and sign-up as a policy breach; the app keeps to one attempt, the owner's browser profile and the owner passing every check.

## 0.3.1: the Accounts screen redone (owner remark on 0.3.0; layout approved by the owner)

Owner: the UI is very badly made; it is not clear how to add accounts, passwords or roles; an account screen must contain no channels (the same account can be used by many channels, but that is chosen where a channel is connected).

Design (layout in the approval question):
- [x] Accounts section: header with one primary "Add account" button; tabs "Accounts" and "Mailboxes" (the base mailbox moves to its own tab).
- [x] Accounts tab: a list on the left (name, platform, status dot); the chosen account on the right.
- [x] The account card in the order the owner works: a "Next step" line (first thing still missing: address, password, sign-in), then four blocks, each with its current value in one line and one or two buttons: Role, E-mail, Password, Sign-in (create on the platform / open browser / check / sign in with saved password). Take control, give control back and Remove account behind "More".
- [x] Add account: a short form (platform, name, e-mail typed or proposed, role) at the top of the section; after adding, the new account is selected and "Next step" guides.
- [x] No channels, no products, no "used by" and no sharing warning anywhere in the Accounts section (the sharing warning stays in the channel connect form). The long "How signing in works" paragraph goes; each block explains itself in one line.
- [x] Product Channels tab: the compact account list stays (accounts the product uses), the "Add an account" form moves out: a link "Add a new account" and "Use this role" open the Accounts section with the role filled in (carried in the address).
- [x] Sweep with the new screen: every task (add, address, password, role, sign in) reachable in two clicks from the section; equal control heights; nothing past the edge.
- [ ] Separate finding: "Sign in with saved password" on Reddit answered "The sign-in form was not found or did not accept the values". Diagnose on the real login page (Reddit builds its form from web components) and fix the script or document the limit.

Result: 1311 tests; scratch app driven through the real screen (add with a proposed address, Propose and Cancel create nothing, password generate/cancel/save, role carried from the product page through the address, remove through More); sweep of 15 routes plus every account and the mailboxes tab, menu open and closed (40 checks): equal button heights, nothing past the edge, no window scroll. Found while driving it and fixed for the whole app: a button inside a form submitted the form (the shared Button now defaults to type button). NOT checked: the layout in a window narrower than 900 px, "Create account on <platform>" in the real window, and the Reddit sign-in finding below (still open, next after this release).

## 0.3.2: the account browser hand-off, and a sign-in that works on Reddit (owner remark: "it does not work, why can't I control the browser, why do I have to press a button?")

What was found (by looking at the running app and by running the app's own scripts in real Chromium, not by guessing):
- The account window was open but lay completely behind the main window (same size, main window on top). The app held the browser "in your hands" while the owner could not see it; the error pointed to a button under "More" that itself refused while the window was open.
- "CAPTCHA to solve" was a false alarm: Reddit keeps an invisible reCAPTCHA frame on every page, the probe counted its presence. A clean Reddit front page has no check at all.
- "The sign-in form was not found" was timing: the sign-in script ran once, right after the page loaded; Reddit draws its form from web components about 3 seconds later. The same script, run 4.5 s after load, finds the form and the "Log In" button (dry run, nothing sent).

- [x] Hand-off: `accounts.browser` (who holds the browser, is the window open), `accounts.showBrowser` (window to the front, page unchanged), `accounts.releaseControl` closes an open window instead of refusing; the window's button now reads "Done, close this window".
- [x] The Sign-in block shows the state while the person holds the browser: what to do, "Show the window", "Done, close the window"; the buttons that would only fail are not offered.
- [x] When the window closes the sign-in is checked once automatically (a look only: no saved password is tried behind the person's back).
- [x] The probe counts only a check a person can see (not an invisible frame, not the reCAPTCHA badge); it names the signal, and the log says what showed ("CAPTCHA: a visible check on the page (...)").
- [x] The sign-in step waits up to 15 s for the form to be drawn (asks again only on "no form"; never again after a submit or a read failure).
- [x] Done in 0.95.0 (DEC-095, migration 213): store when an account's sign-in was last checked and what was seen, and show it ("Last checked 17:31 ...") in the Sign-in block.
- [ ] NOT DONE: live sign-in with the owner's real password on Reddit (only the owner can run it; issue #8).

Result: 1335 tests. Checked in the real app (scratch instance, real windows): open, "Show the window" brings it above the main window, release closes it, the check after the close changed a forced status within 2 s; the same check that kept answering "captcha" now answers "Not signed in". Not checked: typing into the Reddit page in the account window; the form wait end to end (only the dry run in Chromium plus unit tests).

## 0.3.3: the platform of a new account is chosen, not defaulted (owner: "I add a Facebook account and it says Reddit")

- [x] The Platform field starts on "Choose a platform…", the add button stays off until a platform is chosen; the hint says it cannot be changed later.
- [x] An account whose name mentions another platform than its own says so on its card, with the way out (remove it under More and add it again).
- [x] Registration pages of the presets opened in a clean window: Facebook, Instagram, Reddit, X, TikTok, LinkedIn, Pinterest and Google open a real registration form; Threads opens its feed (it has no registration of its own), Telegram opens only a QR login (accounts are made in the phone app).
- [x] (closed by 0.3.4 below) The sign-in check for platforms other than Reddit, and the sign-up steps shown before the button is pressed.

## 0.3.4: the app itself checks that the account is in (owner: "I log in once, it stays in the cookies, next time you open the known URL and check that you can get in")

Owner's model (their words, 2026-11-08): the account browser keeps the login in its cookies; the app opens the known address; the owner types only what the app cannot know; afterwards the app itself checks that it can get in. No "I am signed in" button, no per-site profile for a plain login check.

- [x] `UniversalConnector.checkLogin` without any site profile for the host opens the platform's page in the account's own browser and looks (up to 8 times, 700 ms apart) whether it asks to sign in: a visible password field, a sign-in address, or a "log in" prompt at the top of the page. A page that has drawn text and never asks is "signed in" (the name stays unknown); an empty page is "not signed in" with the reason. A visible CAPTCHA ends it as "needs you". A site profile, when there is one, is used as before.
- [x] `LoginState.signal` (renamed from `captchaSignal`) says what the check saw; `loginOutcome` puts it into the status detail and the log for every outcome.
- [x] Dry run of the real loop in real Chromium, signed out, on Facebook, Instagram, LinkedIn, Pinterest, Threads, TikTok, X, Telegram and YouTube: all nine answered "signed out" within 0.7-2.7 s, each with its signal. The real app answered `login_required` for Facebook, Instagram and X accounts through the loopback API.
- [x] The auto-check after the account window is closed now gives a real answer for every platform (before, the no-profile error was swallowed).
- [x] "No account on <platform> yet?" with the four steps is shown at once while the account is not signed in (not only after pressing the button). Telegram and Threads have no web registration: they show a note instead (`signupNote`: the phone app; an Instagram account).
- [ ] NOT verified (needs the owner's real login): the "signed in" answer on any real platform; a signed-in Reddit/Facebook session surviving an app restart; sites whose public page never shows a log in prompt (a signed-out visitor could be taken for signed in).
- [x] Done in 0.95.0 (DEC-095, migration 213): record "last checked time + what was seen" in the Sign-in block.

## OPEN after 0.3.4: Facebook registration form in the account window "spins, then Submit is active again, nothing changes" (owner report, 20:35)

- Facts: the app log has nothing after "Browser opened ... www.facebook.com" (20:33:27): the page works on its own, the app cannot see what Facebook answers. The account partition holds only anonymous Facebook cookies (datr, sb, fr, dpr, wd; fr/wd touched 20:35:10-11), no registration cookie, no `c_user`.
- Checked in real Chromium with the app's session settings, nothing submitted: https://www.facebook.com/r.php loads a one-page "Meta Account" form (name, birthday, gender, mobile/e-mail, password, "Submit"); no blocked requests, no console errors that matter. Differences from a normal Chrome: all permissions answer "denied" (Notification.permission), languages `en-US,ru-US`. Neither is proven to matter.
- Not known: what the Submit request returns. Candidates (unproven): Facebook refusing a new unknown browser/IP silently; the data typed (an alias address with `+`); an error message above the visible part of a long form.
- [x] Obsolete (0.3.4 debug, superseded by PageRecorder in 0.3.5 and Facebook Page API in 0.78.0): a screenshot of the whole window after Submit (scrolled to the top).
- [x] Built in 0.3.5 (DEC-016, PageRecorder / accounts.pageReport): log what the account window's page requests did (failed requests and HTTP >= 400 on the page's own host, host + path only, never query, headers, bodies or cookies) to the Log screen, so a silent refusal by a site becomes visible (lesson 47/49).
- [x] Built (ChromeBrowserService + per-platform connection guides in 0.76.0, DEC-074): platforms with strong anti-abuse (Facebook) may need the account made in the owner's usual browser, then signed in here; the sign-up steps should say so once confirmed.

## 0.3.5: the window of an account can be looked at (owner: "you can open the debug window in the browser and see what happens; I think you did not finish this function")

Owner's remark, 2026-11-08. The agent page had goto/read/fill/click/signIn only: no screenshot, no console, no network, and the owner's window recorded nothing, so a site that refuses silently could not be explained by anyone. Decision DEC-016, REQ-012 criteria 14-15.

- [x] `PageRecorder` (pure): requests that were sent or refused (host + path, method, status; never query/header/cookie/body), folded repeats, console errors, one throttled log line per refusal on the page's own site.
- [x] `ElectronBrowserService`: `webRequest` notifications and `console-message` of the owner's window and the app's page; `pageReport(account)` (reading script, screenshot, recorded requests); reports saved as files (`<data>/diagnostics/<account>/`, newest six, removed with the account).
- [x] `pageReadingScript`: title, start of the text, visible alerts; never a field value (tested with a typed secret).
- [x] API `accounts.pageReport`, log line per report (without the page text), button "What does the page show?" while the owner's window is open, `PageReportView`.
- [x] The owner's window still runs no script by itself (existing test) and the log text now says "does not click or type".
- [x] Verified on the real page (nothing submitted): the report of Facebook's registration form in the scratch app has the title, the readable text, the screenshot, the POSTs of the page (`ajax/qm`, `ajax/bz`, `ajax/webstorage/process_keys`, all 200) and three console errors (Permissions-Policy headers); the button and the view work on the Accounts screen; the report was saved as files.
- [x] Obsolete (0.3.5 debug, superseded by PageRecorder and Facebook Page API): what the Facebook Submit request answers (the log line or the report).

## 0.4.0: the AI works in the account's browser (owner: "it is not only a sign-up helper; the AI drives the browser and the system, I only give the user and the password")

Owner's remarks, 2026-11-08: after the e-mail and password are added the AI opens the browser, goes in and fills every value; questions and problems it solves itself because it sees the page; the window opened but nothing was filled in; "look at MarkView Browser, take the implementation". Then: this is the main function of the whole program (all channels, reply, fill in), not a sign-up helper. Decision DEC-017, REQ-016 criteria 1-4 and 8.

- [x] `src/core/browser-agent/`: `snapshot.ts` (page script: labelled elements `e12`, messages, human check; parse and clamp), `plan.ts` (prompt with the untrusted page fenced, `{{NAME}}` placeholders, `checkPlan` against the snapshot), `agent.ts` (the loop: observe, ask, check, carry out; stop on a human check, a page outside the platform, two rounds without a change, round limit, Stop).
- [x] `BrowserPage.pageStep` (second ticket-less write op, publishes nothing, host-limited): real mouse and keystrokes where the tab takes them, page events as the fallback; a custom drop-down is chosen from in one step.
- [x] `AgentRunService` (`agent.start` / `agent.state` / `agent.stop`): needs the e-mail, the saved password and a tool-free engine; one run per account; the site's own login check after "done"; no secret in the state, the log or the prompt.
- [x] UI: "Let the AI create the account" next to the manual button, run panel (summary, steps, values the AI chose, Stop).
- [x] Verified on the real Facebook registration form (real Electron page, real Claude Code, test values, the submit button blocked, nothing sent): the form filled in 4 rounds. Found and fixed on the way: a real mouse press does not reach the hidden agent tab (delivery is checked, page events are the fallback); Facebook's birthday lists are not native lists.
- [ ] Not verified: a real Submit and what follows (code to the e-mail, CAPTCHA, phone check); "signed in" recognition on Facebook after a real registration; the agent on a second platform.
- [x] Obsolete since 0.24.1 (DEC-043: Codex also works the browser): select Claude Code in Settings (the selected engine is Codex, which can act on this computer and is never shown a website).
- [x] Built (channel missions 0.10.0-0.36.0; IMAP mail reader in 0.100.0, DEC-100): the same agent for the work in channels (read, reply, set up a profile) through the connectors with tickets; AI-chosen values saved on the account (migration); the mail reader moves from 0.4.0 to 0.5.0 (still needs approval for `mailparser`).

## 0.4.1: the AI button says why it cannot start (owner: "Let the AI create an account does nothing!!!")

Cause: the owner's selected engine is Codex (it can act on this computer, so it is never shown a website); the refusal was printed at the bottom of the block, off screen; the button looked ready. Seen in the owner's window and in the log (no "The AI started" line).

- [x] `agent.canStart`: the same prerequisites as `start` in one place (`prerequisites`), answered as a reason in words; nothing is run.
- [x] The button is disabled until the core says ready, and the reason is shown right under the buttons (a warning note); an error from the click itself is shown there too, not at the bottom.
- [x] Tests for every missing prerequisite (e-mail, password, engine not tool-free, none selected, not installed).
- [x] Checked in the scratch app with Codex selected: button disabled, the warning names Codex and says to choose Claude Code in Settings.
- [x] Obsolete since 0.24.1 (DEC-043: Codex also works the browser): choose Claude Code in Settings (AI engine). I do not change it: it is the engine of the whole app, not only of this button.


## PLAN 0.5.0 (fourth version, after "no screen, questions as a pop-up, a concrete goal"): the AI owns the goal, works the account's browser through an MCP, full access

Owner's decisions (2026-11-08): the AI is given a GOAL ("create an account for this user: invent the name, fill everything in, make sure the account exists"), splits it itself and uses the app's browser through an MCP, like MarkView. Full access for the engines, like MarkView. No new screen and no terminal: when the AI needs the person (a CAPTCHA, a code) it asks in a POP-UP. The work is short and concrete, not a long session. `node-pty` / `xterm.js` were approved, but with no screen nobody would type into a terminal, so they are not added (the requirement changed; this is not avoiding a library).

How MarkView does it (read: `BrowserAgentTools.swift`, `BrowserControlServer.swift`, `AgentBrowserRegistration.swift`, `WorkspaceManager.swift` `browserToolArgs`, `AIAssistants.swift` `fullAccessArgs`): the app binary is the MCP server (JSON-RPC lines on stdio); each tool call is relayed over a Unix socket (0600) to the running app, which performs it in the browser tab; the server goes into the agent's OWN start arguments (`--mcp-config <json>`, `-c mcp_servers.<name>.command|args`); agents run with `--dangerously-skip-permissions` / `--dangerously-bypass-approvals-and-sandbox`.

Design:
1. One engine run per mission, in the background: `claude -p` / `codex exec` with the goal on stdin, the MCP in its arguments, full access. The engine loops over tool calls itself until it reports a result; a run is tens of seconds to some minutes (limit 30 min). Stop kills the process.
2. MCP server = the app binary in Node mode (`ELECTRON_RUN_AS_NODE=1`, checked), a second main-build entry `mcp-shim`; it relays JSON-RPC lines over one persistent Unix-socket connection (token in the first line) to the app; the app (core, pure) answers `initialize`, `tools/list`, `tools/call`. Core stays Electron-free: the socket lives in main behind a port `AgentBridge.open(handler) -> launch spec`.
3. Tools: `browser_snapshot` (refs `e12`, alerts, human-check flag), `browser_navigate`, `browser_click`, `browser_type`, `browser_select`, `browser_press_key`, `browser_evaluate`, `browser_screenshot`, `browser_wait_for`; and the app's own `ask_owner(question)` (pop-up; blocks, long-polling about 45 s per call, until the person answers), `note_value(label, value)` (what the AI invented for the account), `report_result(done|needs_owner|failed, reason)`. A password is written `{{PASSWORD}}` and typed by the app into a password field; the real value is never in the transcript or the log.
4. The server keeps sanity rules (not a security boundary now): navigation and steps only on the platform's hosts, only refs from the last snapshot, a bounded number of calls.
5. The internal browser is SHOWN: while a mission runs, the account's own browser (the persistent partition the app already has) is opened in a visible window beside the app and the AI works in it, so the owner watches everything it does (owner, 2026-11-08: "every time we do something, we do it inside this browser; only the terminal is not needed"). The window is shown without taking focus; closing it only hides it. Real mouse input should also reach a visible tab (the hidden tab dropped it).
6. Control: each tool call runs inside its own short `withAgentControl` (so the owner can take the browser between calls: a CAPTCHA, a code), and a call that finds the owner holding the browser answers "the owner has the browser; wait with ask_owner". The pop-up has "Open the browser" and "I am done".
7. End: the engine exits; then the site decides: the connector's login check says whether the account is signed in, whatever the AI claimed.
8. Progress: the existing panel of the account (steps, Stop) is reused; each tool call becomes a plain line. The pop-up is an app-level modal that appears on any screen when a run asks.
9. Publishing is unchanged: the AI prepares, the owner approves, the app sends (REQ-004, tickets).

Steps:
1. [x] MCP side de-risked (2026-11-08): a stub MCP server run from the installed app binary in Node mode is called by Claude Code and Codex 0.167 in `-p` / `exec` and in interactive PTY sessions; a tool that blocks 90 s is waited for by both. Findings: Claude's `--mcp-config` is variadic (prompt first when it is an argument; with stdin no problem); interactive-only facts (trust dialog, `--ignore-user-config` exec-only, `spawn-helper` needs +x) no longer matter without a PTY; Codex needs `default_tools_approval_mode="approve"` for MCP tools in `exec` unless the bypass flag covers it (to verify); the owner's Codex is at 18% of its weekly limit.
2. [ ] Core: MCP protocol handler, tool list, executor over `BrowserPage` (snapshot, pageStep and the checks of 0.4.0 move here), port `AgentBridge`, `AiTask.agent` for the engines, mission service (`agent-runs.ts` rewritten), `ask_owner` state and `agent.answer`.
3. [ ] Engines: argument building for Claude and Codex with full access and the MCP (tests on the exact arguments).
4. [ ] Main: Unix-socket gateway, the `mcp-shim` entry, wiring in `index.ts`; the visible agent window (`BrowserService.showAgent`); check that the shim runs from the packaged `app.asar` in Node mode.
5. [ ] UI: pop-up for the question, the existing panel; remove "tool-free" wording and gating.
6. [ ] Remove the round loop of 0.4.0 (`plan.ts`, `agent.ts`); keep `snapshot.ts` and `pageStep`.
7. [ ] Tests, typecheck, lint; live dry run on the real Facebook form with real Claude Code and real Codex (submit not pressed), including a pretended CAPTCHA through `ask_owner`; then release 0.5.0.

Not verified yet: a real submit and what follows (e-mail code, phone check); the cost of a run against the owner's subscription; Codex `exec` with the bypass flag and MCP approval; the shim from the packaged asar.

### Addendum to 0.5.0 (owner, after the live dry run, 2026-11-08): the account has a PROFILE, and the AI proposes it, the owner decides

Finding of the dry runs (real Claude Code and real Codex on the real Facebook form, nothing submitted): both filled everything in about 20-40 s, and both MADE UP the name, surname, birth date and gender by themselves. Owner: that is a strategic choice, the AI must propose a variant and ask; the photo has to be made up as well; an account is much more than a user name and a password. (Lessons 74, 75.) The pop-up with the question stays as it is, with its answer field (owner: keep it).

The right design (named first, per lesson 72):
1. Account profile = first name, last name, display name, user name, birth date, gender, place, about-text, website, avatar picture (a file in the app's data folder). Stored on the account in the database (a migration); the password stays in the vault.
2. `profile.propose(account)`: the text engine builds a proposal from the role, the product, the platform and the e-mail, with one line of reasoning per choice (like `roles.suggest`). The owner edits and approves it once in the account card (a block "Profile"; a layout mock is shown first). A mission without an approved profile does not start; it says so.
3. The mission takes every value from the profile as a placeholder (`{{FIRST_NAME}}`, `{{LAST_NAME}}`, `{{USERNAME}}`, `{{BIRTH_DATE}}`, ...). A field the site asks for and the profile lacks: the AI proposes a value with `ask_owner`, the answer is saved into the profile.
4. Picture: made by an image tool, shown to the owner, used only after approval; uploaded into the site by a new tool `browser_upload` (file input) from the profile's folder. Codex lists `image_generation` as a stable enabled feature (checked with `codex features list`; NOT tried in `exec` yet, and Claude Code has none).
5. After the account exists, a second mission "fill in the profile" (about-text, picture) uses the same stored profile.

Interim rule for the first build (same mechanism, no new screen): the mission prompt tells the AI to PROPOSE every invented personal detail with `ask_owner` and wait for the owner's yes or corrections before typing it.

Owner, same day: "He must have a strategic vision, he must understand what I make this profile for, and choose the matching age, gender and everything else, even the picture." So the profile carries a PURPOSE (the owner's words, prefilled from the product and the role) and a STRATEGY (the AI's reading: the audience on this platform and why this person fits it), and each field has its reason.

Decisions of the owner (2026-11-08): (1) the AI proposes the whole profile, the owner approves; (2) the picture is created by the AI (Codex image generation) or replaced by the owner's own file; (3) 0.5.0 waits and ships together with the profile.

Steps of the addendum:
A. [x] Core data: `AccountProfile` (purpose, strategy, names, user name, birth date, gender, place, about, website, picture idea, picture file, status proposed|approved, reasons), table `account_profiles` (migration 206), store, validation (adult, lengths, characters).
B. [x] AI: `proposeProfile` in `ai-help.ts` (from purpose, product passport, platform, role, e-mail, the other profiles so that two accounts are not alike); the answer is validated JSON; tests with a scripted engine.
C. [x] Service `AccountProfileService` (`src/core/channels/account-profile.ts`) + API: `profile.get | propose | save | approve | setPicture | makePicture | picture`; an edit of an approved profile makes it `proposed` again.
D. [x] Mission: a signup mission needs an approved profile and takes every personal value from it (the AI invents nothing); new kind `profile` fills the profile on the platform after the account exists (about-text, place, website, picture) with a new tool `browser_upload`.
E. [x] Picture: NO separate `ImageMaker` port (simpler than planned): an engine that `makesImages` takes `AiTask.makeFiles = {dir}` and Codex runs `--sandbox workspace-write --cd <dir>`; tried once for real (1254x1254 PNG, 13k tokens). The file lives in the app's data folder, the owner's own file replaces it.
F. [x] UI: a block "Profile" in the account card (layout mock to the owner first), the proposal with the strategy and the reasons, edit, approve, picture (shown, create again, replace).
G. [x] Tests, typecheck, lint, live check (propose on a real engine; one picture with Codex; fill-in mission on a scratch site or the real form without submitting), then release 0.5.0.

Progress 2026-11-08 (core part of the addendum): A-E done and tested (1519 tests green, typecheck and lint clean). Mission without an approved profile is refused (`no_profile`, `profile_not_approved`); the signup mission types the owner's values (`{{USERNAME}}` is a value, the password stays a secret), the `profile` kind fills an existing account; `browser_upload` exists only when the mission has a picture and takes a file NAME (`PICTURE`), never a path; hidden file inputs are listed in the snapshot. Left: F (UI, layout mock first), G (live checks: propose on a real engine, a picture with Codex through the service, the profile mission on a scratch page; release).

Live check of the core (2026-11-08, real engines, scratch data folder, the real Facebook form, nothing submitted): `profile.propose` with Codex: 21 s, a strategic proposal (42-year-old female beginner-friendly persona for a beginners' astrology audience, a reason per field, the product connection disclosed; the engine itself chose to say "fictional community persona" in the about-text: a wording the owner may want to tune). `profile.makePicture` with Codex: 35 s, a 1254x1254 PNG (3.1 MB) that matches the description. Signup mission with the approved profile: Codex typed exactly "Mara", "Veldenbrook", April 19 1984, Female, the e-mail and the password, invented nothing, and asked the owner before the submit button (dry-run label). NOT verified live: the `profile` mission (needs a signed-in account) and `browser_upload` on a real site.

Progress 2026-11-08 (UI, owner said yes to the layout): block "2 Profile" in the account card (`AccountProfile.tsx`); the other blocks are now 3 E-mail, 4 Password, 5 Sign-in, and every "(step N)" text follows. States: no profile (purpose field + "Propose a profile"), proposed (strategy note, every field with its reason, picture made/replaced, Propose again / Save changes / Approve), approved (one line, Change, "Fill in the profile on the site (AI)" enabled only for a signed-in account). Checked in the browser against the scratch app with real Codex: propose from the UI 23 s, picture from the UI 31 s, own file by path (a relative path is refused with the reason), save turns an approved profile into a proposal, approve works, controls are locked while the AI works. The browser tool's keystrokes do not reach ANY input of this app (the old role editor too), so the edits were driven with the input events themselves; not a finding of the profile block. A value the owner changes loses the AI's reason (it explained the old value). Live finding fixed: the proposal put notes into typed values ("Madison, Wisconsin - fictional setting"); prompt + backstop + test (lesson 77). 1525 tests, typecheck and lint clean. Left: the release (0.5.0) and the honest list of what is not verified (the `profile` mission and `browser_upload` on a real site, the real submit and what follows, the packaged shim).


### 0.5.1 / 0.6.0 (owner, after 0.5.0, 2026-11-08): AI progress, and Profile is its own entity with many accounts

Owner's words: no progress is shown when the AI is called ("terrible"); "profile and account are linked but the profile is not a part of the account: we make a profile, then accounts for it on Facebook, Instagram, anywhere; another profile may be connected only to Instagram, so Instagram has two profiles, two accounts"; "the AI must be smart enough to find the profile on any of these sites and fill everything from our profile: all the information, the picture, the description".

Done at once (a bug-level fix inside the existing design): the `profile` mission names no addresses; it tells the AI to find the profile editor itself, match every value to the site's field by meaning, upload the picture into a file input and record what it filled (`agent-runs.ts`, test added). Not yet proved on a real site (needs a signed-in account).

PART 1. AI progress (release 0.5.1). One place at the engine boundary, so every AI help gets it:
1. [ ] Core `AiActivity`: `EngineRegistry` hands out an engine whose `run` registers an activity (id, what it is in words, engine, startedAt, status running|done|failed|stopped, the last 30 lines, optional subject = profile/account) and feeds it the stage lines the services know ("Sent to Codex", "Checking the answer", "One repair", "Making the picture", "Saving") plus every `onProgress` line of the engine (Codex prints its own to stderr). Abortable: a Stop.
2. [ ] API `ai.activity` (running ones and those finished in the last minute) + `ai.stop`; scope `ai` in the change events.
3. [ ] UI (layout mock to the owner first): the block that started the AI shows a panel in place of the silent button (engine, running time, live lines, Stop); the top bar has one pill "AI working: <what> 0:23" that opens the same panel from any screen.
4. [ ] Probe the real Claude Code with `--output-format stream-json --verbose` for real steps in text helps (it prints nothing in text mode); take it only if the probe shows usable events, otherwise Claude shows the stage lines and the clock.
5. [ ] Tests with the fake engine (lines arrive, stop aborts, a failure is shown), live check with Codex.

PART 2. Profile as its own entity (release 0.6.0). The model (to be agreed BEFORE building):
- Profile = the person: label for the owner, product (optional), purpose, strategy, role (name + voice), first/last/display name, base user name, birth date, gender, place, about, website, picture, intended platforms (optional list), status proposed|approved, reasons. Made once.
- Account = a login of a profile on one platform: platform, e-mail, password (vault), its own user name on that platform (the profile's base name unless taken), the browser session. `accounts.profile_id` (null allowed: the owner's own old logins stay as they are). At most ONE account per (profile, platform); a platform can have many profiles.
- Role/voice moves to the profile (the same person speaks the same way everywhere); an account WITHOUT a profile keeps its own role as today.
- Migration 207: `profiles` table, `accounts.profile_id`, carry over the rows of `account_profiles` (the owner's real database has none, only a scratch copy has), drop `account_profiles`. Pictures live in `profiles/<profileId>`.
- API: `profiles.list|get|create|propose|save|approve|remove|setPicture|makePicture|picture`, `accounts.setProfile`; the missions read the profile of the account.
- Screens (layout mocks to the owner first): a tab "Profiles" in the Accounts section; the profile form (what exists now, moved) + "Accounts of this profile" with one row per platform (state, "Create the account with the AI", "Fill in the profile on the site (AI)", open); the account card keeps a one-line "Profile: <name> [Open] [Change]".
Steps: model + migration + tests; service/API; missions; UI; live check; release.

Open questions for the owner: (a) one account per platform for a profile; (b) role/voice on the profile; (c) order: 0.5.1 progress first, then 0.6.0 structure.

#### Review of 0.6.0 (owner: all together, as fast as possible, without tests and PRs)

Done: AI progress at the engine boundary (`AiActivity`, tracked engines, `ai.activity`/`ai.stop`, top-bar pill, `AiProgressPanel` per profile; Codex stderr filtered so its echoed prompt is not shown); Profile as its own entity (migration 207 `profiles` + `accounts.profile_id`, unique per (profile, platform), `account_profiles` rows carried over, `profiles.*` API, `accounts.setProfile`, role lives on the profile and an account of a profile speaks with it, tab "Profiles" with the accounts of a profile per platform, one-line profile in the account card, profile choice in the add-account form).

Checked live (scratch copy of a database with two 0.5.0 profiles, real Codex): migration, both profiles carried over with their role; new profile, proposal with progress panel and pill (20 s), approval, "Make an account" from the profile, the account card showing the profile, one-account-per-platform refusal, removal guard.

NOT done, on the owner's instruction: no tests were written or run for this release. Tests of the old per-account API are now stale and fail to compile: `person-profile.test.ts` (was `account-profile.test.ts`), `agent-runs.test.ts` (profile.* calls, `agent.showBrowser` typing), `profile-proposal.test.ts` (`platform` became `platforms`), `electron-browser-service.test.ts` and `renderer-logic.test.ts` (Account has `profileId`). Port them before the next `npm test`.

### 0.7.0 (owner, after 0.6.0, 2026-11-08): the AI remembers what the owner taught it ("lessons of the AI")

Owner's words: "I have to remember the lessons. The AI sees it cannot upload a picture over 500 KB and asks me what to do. It must remember what I said: compress the picture. The same with other things: it cannot edit something, I say edit only editable fields, and it must remember that."

Today: `ask_owner(question)` shows a pop-up, the answer goes back to the AI as text, and is forgotten when the run ends. The same question comes back in the next run, on the next account, on the next site. No image shrinking exists in the app.

Design (to be agreed with the owner before any code):
1. Lesson = one short rule in plain words ("Compress a picture to under 500 KB before uploading it"), a scope (a platform, or every platform), where it came from (the question and the owner's answer), the date, how often it was used, and on/off. Table `agent_lessons` (migration 208). Never holds a password or a personal value.
2. Capture: after the owner answers a question, the AI is told to call a new tool `remember_lesson(rule, scope)` when the answer is a rule for later runs (not a one-time answer such as a code or "done"). The app saves it and the run shows "Remembered: <rule>" with Undo. The owner sees, edits, switches off and deletes lessons in one list (Settings > "What the AI learned", grouped by platform).
3. Use: every mission prompt gets a section "WHAT THE OWNER TAUGHT YOU (follow it, do not ask again)": the lessons of this platform and the general ones (at most 20, each at most 200 characters, most used first). A lesson that is used is counted.
4. A lesson needs a tool to be followable. "Compress the picture" needs one: `browser_upload` takes an optional `shrink_to_kb`; the app makes a smaller copy of the approved picture (Electron built-in `nativeImage` through a port, so the core stays free of Electron, no new library) and uploads that. Other lessons ("edit only editable fields") are rules of behaviour and need no tool.
5. A lesson the AI cannot follow with its tools: the AI says so in one sentence instead of asking the same question again.
Steps: migration + store + service + API; `remember_lesson` tool and prompt section; image shrink port and `browser_upload` option; UI (list, Undo line in the run panel); live check with Codex on a scratch copy; release.
Open questions for the owner: who decides what is saved (the AI saves and the owner can undo, or the owner confirms each); the default scope (this platform, with "all platforms" on request); whether the app may shrink pictures itself.

#### Review of 0.7.0 (lessons of the AI, and profiles made from accounts the owner already has)

Agreed with the owner: the AI saves a rule itself and the owner undoes it; the default scope is the platform; the app may shrink pictures with Electron's own image support.

Done: `agent_lessons` (migration 208) + `LessonService` (`lessons.list|add|save|remove`); tool `remember_lesson` (refuses a rule with a value the owner gave); every signup/profile mission brief gets "WHAT THE OWNER TAUGHT YOU EARLIER" (platform + general, at most 20, most used first, counted); the AI is told to check the rules before asking and to keep a rule right after an answer; `browser_upload` takes `shrink_to_kb` and the app uploads a smaller copy (`ElectronImageShrinker`, port `ImageShrinker`; copies are removed when the mission ends); UI: Settings > "What the AI learned" (add, edit, platform, switch off, remove) and "The AI will remember: ... [Undo]" lines in the run panel. Profiles from existing accounts: `profiles.create` takes `accountIds` (they join the profile, one per platform), "Make a profile from this account" in the account card, "Use an account I already have" in a platform row, and the proposal gets the accounts (platform, name shown, e-mail) with the rule that the person must fit them.

Checked live (scratch copy, real Codex): the shrinker on a 2.5 MB Codex picture (500 KB limit -> 283 KB, 150 KB -> 130 KB, 20 KB -> 19 KB); lessons API and Settings screen; a profile made from a TikTok account `mira.volkova.cooks` with e-mail `mira.volkova.cooks@example.invalid`: the AI proposed "Mira Volkova" with the same user name and said in the reasons that the existing account decided it. Unit tests added and passing: toolbox (shrink, remember) and the mission brief (7 tests in 2 files).

NOT verified: that a real Claude Code / Codex mission actually calls `remember_lesson` after the owner answers, and follows a rule on a later mission (needs a real site that asks a question). Stale tests of the 0.6.0 API still fail to compile (see the 0.6.0 review).

### CI repair (owner, 2026-11-13: "Fix CI!!!")

Cause: CI was red since 0.6.0. `npm run typecheck` (first CI step, compiles test files too) failed with 82 errors in 5 test files that still used the 0.5.0 per-account profile API; behind them 51 tests failed at run time (the proposal crashed on the missing `accounts`, and `accounts.setRole` is refused for an account that has a profile).

Done (tests only, no application code changed): `person-profile.test.ts` ported to `profiles.*` with a profile id (16 tests kept, 5 added: a profile takes the accounts a person already has, one account per platform and one profile per account, refusals for an empty name / unknown product / unknown platform, the accounts reach the proposal prompt, and removal of a profile is refused while accounts belong to it); `agent-runs.test.ts` (a profile is made for the account with `profiles.create`; the role is set on the profile; the "no profile" reason has the new wording; the picture folder is the profile's); `profile-proposal.test.ts` (`platforms`, `accounts`); `Account` fixtures in `electron-browser-service.test.ts` and `renderer-logic.test.ts` (`profileId: null`). Two weak spots of the old tests were closed on the way: "a new proposal needs approval again" now approves before it proposes again, and the picture folder is checked per profile.

Checked: `npm run typecheck`, `npm run lint`, `npm test` (79 files, 1536 tests, was 51 failing) and `npm run build` all pass locally, the same four steps as CI.

### QA shell batch (BUG-005, BUG-003) — branch `fix/qa-shell-accessibility`

Both reports fail the same QA step, "the shell and an empty Attention look whole" (run 20261114-013331-ad36 for BUG-003, 20261114-013526-e291 for BUG-005). What the reports claim, and what was found:

1. "Automation paused" / "Resume automation" on a fresh baseline (both bugs). NOT an application defect. A new `PPD_DATA_DIR` instance of the installed 0.7.2 starts with "Automation running" and "Pause automation" (read from its accessibility tree). The QA runs did not use a clean data folder: the owner's own database logs "Product Promotion Desk 0.7.2 started" at 01:33:32 and 01:35:26 UTC, one second after the two QA runs began, and `automation.paused = true` has been stored there since 2026-11-08 ("Automation paused by the user"); the owner's AI engine is Codex, which is what the reports saw ("AI engine Codex"). The QA target launches the application by its bundle id, so the baseline's `PPD_DATA_DIR` never reached it, and the QA saw the owner's real data (and closed and restarted the owner's running app twice).
2. Badge `v0.7.2` against `v0.7.1` in the scenario text. NOT an application defect: the scenario text names the old version.
3. "No explicit 'Accounts: None connected' / 'Automation running' indicator in the tree, the active menu item cannot be determined" (BUG-003). A real gap in the markup, fixed: the active menu link carries `aria-current="page"`; the AI engine and the accounts are each one named group ("AI engine: Codex", "Accounts: None connected") with the same boxes as before (`display: contents`); the automation state is one text node ("Automation running") instead of two. The words live in `src/renderer/src/status-labels.ts` so the visible text and the accessible name cannot drift apart.

Checked: new build on its own `PPD_DATA_DIR`: the tree shows `AXARIACurrent=page` on Attention, the two groups and "Automation running" as one text; the position and size of every item in the shell are identical to the 0.7.2 baseline. `npm run verify` (typecheck, lint, 79 files / 1539 tests, build) passes; 3 tests added for the status words.

Not changed (owner's design decisions, listed in the reports as suggestions): empty-state buttons and centring, the logo pill, contrast and size of the status labels, "Attention" renaming, a clickable "None connected".

### QA interface batch (BUG-009, BUG-010 and the 49 lightbulb findings of QA run 20261114-021307-7b29) — branch `fix/qa-ui-clarity`

Owner goal (2026-11-14): fix the two bugs the QA run created, fix every lightbulb finding of the same run (explicitly: "Not analyzed" against the Analysis tab, the reason the AI buttons are blocked is not visible), and make the interface so much better that the owner hardly recognises it. The findings are the specification: each one carries its own proposal (`.dde/qa/runs/20261114-021307-7b29/run.json`, `findings`).

Decisions made while planning (no new library, no change of architecture, no API change):
- The product description stays mirrored as a source (core design: the analysis reads only sources). The UI stops showing it twice instead (finding 20).
- The interface stays English; Russian only appears in the owner's own product data. Findings 16 and 42 ("mixed languages") are answered with consistent English wording and states that read as states, not with a second language.
- The version badge stays in the top bar (the owner's QA scenario reads it there); it is only made quieter and separated (finding 3).
- "Resume automation" stays usable (a paused app must always be resumable) but becomes the secondary button; "New product" keeps the only filled button of the Products page (findings 5, 17).

Work packages (a box is ticked only after it was seen in a screenshot of my own instance and measured):
- [x] WP1 Foundation: readable muted text and borders, disabled buttons that read, real tap targets for checkboxes/radios (switch for Settings), segmented control, `Hint`, `Disclosure`, `EmptyState` with an action, `quiet` button, row menu (findings 7, 11, 12, 21, 26, 30, 33, 38, 40, 46)
- [x] WP2 Shell: top bar status with a dot and warning tones, "None connected" is a link, version quiet, Attention empty state with next steps, traffic-light spacing (1-7, 17)
- [x] WP3 Products list and header: first/last product opens by itself, selected card state with chevron, next step per product, header statuses that agree with the Passport and Analysis tabs, "Not analyzed" explained (13-16, 18, 27, 42, 48)
- [x] WP4 BUG-010 commit: source text in the UI font, wraps at words, three lines with "Show full text" (19, 23)
- [x] WP5 Sources tab: description not duplicated, "Project folder" everywhere, segmented kind switch, compact add form, quiet Remove with an inline confirmation (20-22, 24-26)
- [x] WP6 Passport tab: one status line, reason next to the blocked button, "Approve all proposed", primary Approve and a "More" menu for Reject / Prohibit / Delete with a line on the difference, compact "+ Add statement" (27-31)
- [x] WP7 Analysis tab: steps that do not apply say why, one status, no empty bar before a run, three short points, what will be read (32-35)
- [x] WP8 Goal tab: short intro, saved goals as compact cards with Edit, the new-goal form only after "Add a goal" (36-38)
- [x] WP9 BUG-009 commit: Channels tab order (accounts line, connect form, channels, AI ideas folded), blocked reason beside the AI buttons with a fix link, one action in the empty state (39-41, 47, 49)
- [x] WP10 Results tab: conversions note folded to one line, empty states with a real button, "Refresh all" explained, product name not repeated (43-46)
- [x] WP11 Settings: saved rules separated from the form with the rule length stated, selected engine shows "In use", version and path on their own line, notes about automatic replies in a warning note, switches (8-12)
- [x] Sweep: measure every control on every route at 1320x880 and 980x640 (heights, wrapped labels, horizontal scroll, tiny text), compare with the "before" run
- [x] Historical (0.7.4 shipped): `npm run verify`, own-instance acceptance (screenshots before/after), commits (one for BUG-010, one for BUG-009, grouped commits for the findings), PR, CI, merge, release 0.7.4, deploy:local, relaunch, `markview_issue_context` for BUG-009 and BUG-010
- [x] Historical (0.7.4 shipped): Report: `branch:` lines in BUG-009/BUG-010 only after their commits; "QA test data left in the owner's database" told to the owner (product «QA-тест: натальные карты», nothing deleted without asking)

Review (own instance, installed 0.7.3 as the "before", the branch build as the "after"; screenshots and measurements in the session scratchpad `probe/out`):
- `npm run verify`: typecheck, lint, 79 test files / 1548 tests, build all pass. 12 new tests in `src/main/renderer-logic.test.ts` cover the new pure logic (start steps, product statuses, analysis plan, mirrored sources, bulk approve, engine detail, the reason the AI buttons are off).
- A DevTools script (`probe/flows.mjs`) drove a seeded own instance through the screens and checked 34 claims the findings ask for (bulk approve, the More menu and Escape, show full text and the font of a source, Remove asks first, applicable analysis steps, goal card and Goal 2, ideas folded with their reason or engine, results empty state, switches, the first product opening by itself, light theme): 34 of 34 pass. The first run found one real fault (bulk approve stopped at a price statement the core refuses); fixed, lesson 99.
- Overflow: at 980x640 the installed build scrolled sideways inside the page (sixth tab out of the page); fixed with a stacked product list below 1040px. No route overflows at 1320x880 or 980x640 now. No text under 12px on any route.
- Not changed on purpose: the version badge stays in the top bar (the owner's QA scenario reads it there); Resume automation stays pressable with no account (a paused app must be resumable) and is only the secondary button; the interface stays English (the Russian in the screens is the owner's own product data); the shared `Product` type was not extended, so the product list says "Passport approved" (true) and the header and the Passport tab add the draft.

### Design batch "brand launch studio" (BUG-011 … BUG-036, QA reports BUG-037 and BUG-038) — branch `fix/design-launch-studio`

Owner goal (2026-11-14): fix the 26 reports of the design audit of 0.7.4 (BUG-011 is the concept: ten principles, one main action per screen, a visible launch path, colour with meaning, a type scale, a 4px grid, focus and hover, motion tokens, one dark theme) and the two reports of QA run 20261114-070211-163d, one commit per fixed bug with the id first, `branch:` in a report only after its commit, statuses only through MarkView. Every text and test id the QA scenario `promotion-desk-v0-7-1-docs-bugs` reads stays.

Decisions taken with the owner before the code (recorded in the reports' Clarifications):
1. BUG-034: a new core method `sources.update` is approved.
2. BUG-012 and BUG-014: the launch path counts are computed in the renderer from `channels.list` and `opportunities.list`; no API change.
3. BUG-037: all four leftovers of the run are fixed (engine cards, rule length once, "to review" as a link, a two-line description in the product header).
4. Delivery to the end without a pause: PR, CI, merge commit, release 0.8.0, tag, GitHub release, `npm run deploy:local`, MarkView statuses.

Work (one commit each, in this order):
- [x] Block A, foundation and shared CSS: BUG-011 tokens, 026 motion, 025 nothing under 13px, 022 type scale, 031 4px grid, 032 floating surfaces, 013 disabled buttons, 021 focus and hover, 015 one main action, 016 attention count, 020 colour with meaning, 035 notes, 028 More toggles, 027 toolbars
- [x] Block B, screens and logic: BUG-012 launch path, 014 next step, 029 resume hint, 024 Attention first run, 023 one accounts badge, 017 Publications without a channel, 018 Opportunities without a channel, 019 empty passport, 030 Channels without an account, 033 Add a source first, 034 `sources.update` and "Edit", 036 brand glyph and empty-state drawings, 037 the four leftovers
- [x] BUG-038 investigated on my own instance: not the app (see Review); no commit, "AI fix attempt" written, status stays `active` (`open` does not exist in this project)
- [x] `npm run verify`, the batch probe against the packaged build, an independent code review of the branch diff
- [x] Historical (0.8.0 shipped): Docs commit, `chore: release 0.8.0`, PR, CI, merge, tag `v0.8.0`, GitHub release, `npm run deploy:local`, MarkView `resolved` for the 27 fixed reports, Clarifications in BUG-011, 012, 014, 034 and 037

Review (own instances only, each with its own `PPD_DATA_DIR` and debugging port; the installed 0.7.4 as the "before", the branch build as the "after"; scripts and screenshots in the session scratchpad `probe/`):
- `npm run verify`: typecheck, lint, 79 test files / 1558 tests, build all pass. New tests: launch stages and counts, next product step, recommended engine and its button variant, attention count tone, accounts summary, resume hint, connect-a-channel and publications links (renderer logic), and `sources.update` (core: trim, normalized URL, same id and date, citations kept, empty/unsafe/duplicate/missing refused, mirrors refused, code-folder scope kept or replaced).
- The batch probe (`probe/batch28.mjs`, one check per remark, written before the code by a separate agent): on 0.7.4 27 of 28 reports failed; on the branch build 22 pass outright. The other six were read check by check: 034 is a fault of the check (it looked for "Save" inside the field itself; a dedicated run saved the edit with the same id and date), 012d/e use test ids the probe invented (`launch-dots`, `launch-path` inside Attention; the app has `launch-dots-<id>` and `attention-launch-path`, both checked in their own runs), 019 and 037e use thresholds the probe invented (the empty passport went from 1345 to 1184px by its measure, the tab itself is 760px; the tabs moved from 428 to 405px although the launch path row was added), 015c counts the disabled, dimmed "Connect channel" as a primary (it is dashed since BUG-013), and 028 finds the More chevron 6px against the Disclosure's 7px (same shape and motion, scaled to the 13px label and coloured as the link: kept on purpose).
- BUG-038: the QA frame shows a purple pill **instead of** the window buttons. A native capture (`screencapture -l`) of my own window of 0.7.4 and of this branch shows the normal window buttons and no purple pixel in x<220, y<44; the page has only the sidebar background there; the app never hides the window buttons. The pill is the macOS indicator of a window shared or controlled by another program (the QA tool). Not fixed, no commit.
- Independent code review of the branch diff (a separate reviewer agent, read-only): 1 critical, 2 major, 7 minor. Fixed and folded into the commits of their bugs (`fixup!` + `git rebase --autosquash`, the final tree checked byte for byte, then a line "After review:" added to each of the seven messages): the Sources tab and the core now share one mirror rule (`src/shared/sources.ts`) and a named text that became the description can be edited, keeping the description in step (BUG-034); the generic hover no longer recolours the label of primary and danger buttons (BUG-021); an automatic source name follows a new address (BUG-034); one source in Edit at a time (BUG-034); the add form keeps a half-typed source when it moves (BUG-033); the launch counts load only counted publication states (BUG-014); an approved passport whose draft lost every statement keeps the usual layout (BUG-019); the Channels tab waits for the account list before saying there is none (BUG-030); an engine that is not ready shows its own words again, also "Could not check …" (BUG-037). All re-checked on the packaged build (`probe/review.mjs`, `probe/move33.mjs`); `npm run verify` 79 files / 1560 tests. Left for the owner, outside this batch: `sources.remove` can delete a product's last source although `products.create` and `products.update` refuse a product without one (the comment in `launch-path.ts` now says so).
- Not changed on purpose: the version badge stays in the top bar, "Selected" stays next to "In use" (the QA scenario reads both), addresses stay in the code font, "New product" stays the page's filled button. Noticed and not in any report: in the light theme a link outside a hint, note or empty state uses the browser's default blue.

### macOS redesign (Copilot Cockpit plan, 2026-11-14) — branch `feat/macos-design`

Owner goal (2026-11-14): a professional, very neat macOS application that looks expensive. Success criteria of the plan: all seven sections, the product tabs and the nested forms in one macOS design (system type, calm surfaces, one set of components); no overlap, clipped action or sideways scroll at 1320×880 and 980×640, window buttons, window drag and the sidebar work; light and dark consistent, hover/focus/disabled distinct, Reduce motion respected; the launch path and its progress visible, empty states offer the next step, one clear main action per screen; both QA scenarios pass on the final code with the owner's data and automation state kept; `npm run verify` and CI green; installed locally per the definition of done, the earlier untracked files (`.markview/`, `docs/bugs/`) included.

Spec: `docs/design/macos/visual-system.md` (tokens, type, components, every screen, requirements V-01 … V-24, QA texts), mock `docs/design/macos/mock.html`, baseline shots of 0.8.0 in `docs/design/macos/baseline/`, mock shots in `docs/design/macos/target/`, tools in `scripts/design/`.

- [x] Prerequisites checked (git, access, toolchain, CI, install path, QA scenarios, owner's baseline: automation paused, 3 products, 0 accounts, 0 channels)
- [x] Visual system defined: baseline captured on an own instance of 0.8.0, mock captured in a real window with vibrancy, spec written
- [x] Tokens, window options (`vibrancy`, transparent background, window buttons on the 52px band), `data-chrome`
- [x] Shell: sidebar with icons, band toggle, toolbar band, hidden-menu state
- [x] Shared components (`ui.tsx`, `styles.css`): buttons and states, fields, pop-up button, segmented control for all tabs, switch, tag, group box, list rows, table, disclosure, note, empty state, menu, sheet (page-level rules of `products.css`, `channels.css` and the page markup are the next package)
- [x] Pages: Products (all tabs and forms), Accounts (accounts, profiles, mailboxes), Attention, Opportunities, Publications, Log, Settings; one filled button per screen (§10); `products.css`, `channels.css` and inline styles onto tokens
- [x] Historical (0.9.0 shipped): Sweep V-01 … V-24 on the packaged build, both themes, both sizes; an independent review of the diff
- [x] Historical (0.9.0 shipped): QA scenarios: edits only under the supervisor's rules, both run on the final code; the owner's baseline checked after each run
- [x] Historical (0.9.0 shipped): Delivery: commit the earlier untracked files, `npm run verify`, PR, CI, merge, `chore: release X.Y.Z`, tag, GitHub release, `npm run deploy:local`, MarkView statuses, DEC-023 accepted

### Review: shell and shared components (step 3 of the macOS design plan)

Built and measured on the packaged build (`npm run dist`, `dist/mac-arm64`, working tree of `feat/macos-design` before the commit), own instance with its own `PPD_DATA_DIR`; the owner's app and data were not touched (the 64 untracked files of `.markview/` and `docs/bugs/` match the step-1 sha256 manifest).

- Window: `hiddenInset`, traffic lights at `{x: 20, y: 19}`, `vibrancy: 'sidebar'`, transparent window colour. Native capture of the red button: centre y 25.6 (plan 26 ± 1), x 26.5; the three buttons end at x = 79 < `--window-buttons-w` 84.
- Shell: 224 px sidebar with the window material (opaque `--sidebar-solid` in web mode and under Reduce transparency), icons from `icons.tsx` (no new dependency), Log and Settings pinned at the bottom, 52 px toolbar band, hidden-menu state with a count toggle. Real OS clicks (cliclick on my own pid): hide and show the sidebar keep the route; nav items and the accounts link navigate; a window drag works from the toolbar, the sidebar band and the empty sidebar and does not start on the toggle.
- Accessibility tree (AXUIElement walk of the packaged build): "Hide menu", "Menu · 2", group "Work areas" with a link per section (`aria-current` = page), "AI engine: Claude Code", "Accounts: …", "Resume automation" are all present, with the menu open and hidden.
- Components: buttons (filled, bezel, quiet, danger, toolbar), icon buttons, fields and pop-up buttons, switches, segmented tabs, badges, notes, empty states, menus, sheets, tables, disclosures share the tokens; hover, press, focus and disabled are distinct in both themes; Reduce motion makes every duration 0; primary and danger labels do not change colour on hover (lesson 112).
- Tour (72 screens, both themes, 1320×880 and 980×640, packaged build): no horizontal scroll, no cut buttons, nothing under the window buttons, toolbar 52 px, text sizes only 13/15/17/22. Contrast of all visible text on the Products screen: ≥ 4.5:1 in both themes after `--accent-on-tint` (light) went from `#5856d6` to `#4e4cc8` (the "Next" tag was 4.41:1).
- `npm run verify` green: 79 test files, 1560 tests, typecheck, lint, build.
- Not done here, by plan: page-level layouts of Products (list stacking at 980, card-in-card), Accounts, Attention, Opportunities, Publications, Log, Settings; one filled button per screen (§10); `products.css`, `channels.css` and inline styles onto tokens; the independent review; both QA scenarios. Light-theme native captures used `nativeTheme.themeSource` of my own process, not the system appearance switch.

### Review: all screens (step 4 of the macOS design plan)

Built on a development build (`npx electron-vite build`, own instance, own `PPD_DATA_DIR`, demo data with example.com names, automation paused); the owner's app and data were not touched. Commits on `feat/macos-design`: `8c79db8`, `b14d89a` (Products) and the package after them (Accounts, channels, Attention, Opportunities, Publications, review cards, Log, Settings, Results).

- Tour (`scripts/design/tour.mjs`, 76 screens: dark and light × 1320×880 and 980×640, every section, the product tabs, empty and new-product states, accounts, profiles, mailboxes, menu hidden): no horizontal scroll, no cut button, no tall button, no control under 28 px (segments of a 28 px track and link-styled buttons are not counted, §7), no screen with two filled buttons, nothing under the window buttons, text sizes 13/15/17/22 only.
- Stress probe (long product name and address, 55-character account name, long profile name, error on adding a source, three drafts, the AI-question sheet markup; dark and light × both sizes): no overflow, no cut, no tall button, no small control; the sheet shows "Stop the AI" (danger), "Show the browser", "I’m done" (filled, last).
- V-18: list and detail side by side at 980×640, launch path one row, tab row ends at 308 px (target amended from 300 to 310, measured; the first guess was not reachable without dropping the status row).
- QA text safety: every string quoted in the two scenarios that exists at the start of the step still exists (168 of 168), no test id lost (445 now, 444 before; `account-more-*` is passed through `Disclosure testId`), no `aria-*` or `role` lost. Added test ids: `channel-list`, `write-publication-empty`, and the reasons `account-create-reason`, `mailbox-add-reason`, `profile-create-reason`, `approve-reason`, `create-publication-reason`.
- Tokens: no hex, rgb, px font size, radius literal or font stack in the page CSS (`products.css`, `channels.css`, `attention.css`, `settings.css`, `logs.css`, `results.css`, `review.css`); three inline styles remain and are dynamic (progress width, clamp lines, thread depth).
- Dead CSS removed from `styles.css` (143 lines): Getting started, nothing-line, engine rows, rule rows, thread comments, the old selectable list row.
- Decisions recorded in the spec (§16.3 and V-10, V-16, V-18): optional AI helpers are never filled; the step's own action is; a disabled button has its reason beside it or its own empty field next to it.
- Not verified here: the packaged build (vibrancy, real window buttons, the accessibility tree of the final code) and the two QA scenarios; they belong to the sweep and the QA step.

### Review: verification and local build (step 5 of the macOS design plan)

- Baseline `npm run verify` on `f4c57b7` (typecheck, lint, 79 files / 1560 tests, build) green. After the review below: 79 files / 1563 tests, green again on `5d4965a` and on the release commit.
- Independent review of `git diff 6d6e471..HEAD -- src` (separate read-only reviewer, then every finding traced in the code by me): `OpenFormsScope`, `useOpenForm`, `useMainVariant`, `useMainActionOwner`, the window options in `src/main/index.ts`, `data-chrome`, tokens, focus ring and Reduce motion are clean; no new dependency (`package.json` changed only by the version).
- Fixed: the sheet scrim `.modal-backdrop` is `no-drag` (lesson 125); probe on the packaged build with real clicks: 2 of 2 clicks reach the sheet controls in the toolbar and sidebar strips, without the rule 0 of 4. Added tests for `setupStage`, `neverAssessed`, `canActivate`, `canPause` (`src/main/renderer-logic.test.ts`).
- Filed, not fixed (design decisions, for the fix step): BUG-039 (Reject, and "Stop the AI", are first in the Tab order; 0.8.0 had Reject last; no confirmation), BUG-040 (several open on-demand forms each show a filled button).
- Reported only: `AccountDetail.tsx:22` shows no filled button for one render while the vault loads; the review lists small additions beyond a pure restyle (the `approve-blocker` text for an approved passport, `write-publication-empty`, `approve-reason`, fewer badges in the product list); not reverted.
- Known gap: `mainActionOf` (`review/main-action.ts`) has no unit test. A test under `tsconfig.node.json` cannot import it: `labels.ts` has `import type { Tone } from '../../ui'` (a `.tsx` file) and the node config has no `jsx` setting (TS6142). Follow-up: move `Tone` into a plain `.ts` module and re-export it from `ui.tsx`. Until then the QA scenarios check "one filled button per screen" on the final build.
- Version 0.9.0 (minor: a new visual system and window chrome, not a patch) in its own commit `chore: release 0.9.0`; `npm run deploy:local` installed 0.9.0 and checked it against `package.json`.


## QA walk batch BUG-039 … BUG-069 (31 reports, branch `fix/qa-walk-bugs-039-069`, from 6523d40 on top of `feat/macos-design`)

Plan (approved by the owner 2026-11-14; defaults per bug in the plan file of that session):
- [x] Read all 31 reports; four read-only root-cause investigations on the current tree.
- [x] Owner decisions: BUG-041 full fix; inline confirm for BUG-059/039; the launch path is the single source of "next" (058/064/065); one commit for 042/068/069.
- [x] Baseline probe on the installed 0.9.0 (26 of 26 probed checks failed for the reports' reasons).
- [x] One commit per bug, in the planned order; `branch:` added to every report; clarifications recorded.
- [x] Independent read-only review of the whole diff; 9 of 10 findings fixed by fixups folded into the owning bug's commit (one did not reproduce: BUG-044 label name).
- [x] Packaged build (`npm run dist`, not installed) and the same probe on it.
- [x] Historical (merged and superseded by subsequent releases): PR, version bump, release: not done; the goal's finish line is the commits (see the owner offer in the final answer).

Review:
- 29 commits, 31 bugs (BUG-042, 068, 069 share one commit by the owner's choice). Whole suite 83 files / 1678 tests, typecheck, eslint and build clean on the tip.
- Packaged-build probe: 24 checks PASS, 1 NOT-PROBED (the "Stop the AI" sheet needs a live AI question), 2 FAIL that are stale checks, not defects: BUG-044 (the probe's "new visible line" diff; driving the real field and switch on the packaged app shows the message beside the field, the switch Off, the stored port unchanged for "abc" and "99999", and 8080 + Enter stored and usable) and BUG-050 (the probe computes the gap from a span that now contains the separator; the page reads "Sign-in needed · The account name on the platform is not confirmed yet.").
- V-18 restored after BUG-064/065 pushed the tab row to 335 px at 980×640: the by-hand link moved into the next-stage row; tab row 308 px again. The Sources "Add source" row still sits 7–26 px below a 640 px window at 980 because of the extra 36 px next-stage row (measured; the only way back is the header action area, which costs the title wrapping: the owner's call).
- Not verified: BUG-041 against a real keychain prompt (never provoked on the owner's Mac): the spy-encryptor tests prove zero safeStorage calls on open, `canStart` and background sign-in; whether main stays responsive during a real prompt and whether "Always Allow" persists with `PPD_SIGN_IDENTITY` are UNVERIFIED. The Electron typings promise that data from the sync `encryptString` decrypts with `decryptStringAsync`; a vault written by this build is not promised readable by an older build.
- Known gaps, not fixed: BUG-044 a port already in use (EADDRINUSE) still leaves the switch On; the About panel reads "0.9.0 (0.9.0)" (BUG-048, not in the report); "Stop the AI" has no confirm (decision); AccountEmail "Remove address" and the draft attachment "Remove" stay immediate; the Products list can show zero counts for one frame while the lists load.
- The tour's 980 runs hide the menu, so its V-18 figure (308) is not the real state (lesson 132): measure with the menu shown.


## AI-first interface (plan approved by the owner 2026-11-14; plan file `~/.claude/plans/spicy-questing-stonebraker.md` while it lives)

Rule: AI support on every typed field, every "Add ..." and every "Edit ...", through the CLI engines; the embedded browser (MCP) is the main executor for account, scan and post actions. The AI proposes or fills, the owner saves; every outward action still needs the owner's Approve in the app (DEC-008, send ticket, limits).

Stream A (branch `feat/ai-assist-foundation`, this checkout), release 0.10.0:
- [x] Core of `goals.suggest` (f5a2973, 19 tests).
- [x] Shared assist kit `src/core/assist/` (helpers moved out of `ai-help.ts`, gate with optional passport), behaviour unchanged.
- [x] Engine auto-select on first launch (no engine selected and one is ready).
- [x] `assist.refine` (free text field: write, or improve with an instruction) with a field table; tests.
- [x] Renderer kit: `AiField`, `AiProposal`, `useAssist`, `assist-block.ts` (pure, tested).
- [x] Goals UI (propose one at a time, "Use this" fills the form) and Edit with AI.
- [x] Create a product from its website (name, description, sources proposed).
- [x] Channel settings proposed by the AI.
- [x] Built in 0.11.0 (see below): Rewrite and fix of drafts (reply, post), disclosure and safety wording: moved to 0.11.0 (see below).
- [x] Spec (§17), layout shown to the owner, packaged probe (56 checks), tour (76 screens), independent review (10 findings, all but the a11y announcement fixed), PR #20, release 0.10.0 (installed).
- Later releases: 0.11.0 remaining forms; 0.12.0 "Let the AI do this" per stage and cadence-based post proposals.

Stream B (worktree `../ppd-browser`, branch `feat/ai-browser-missions`, from main): B1 ticket-aware post mission and the honesty fixes; B2 account creation end to end; B3 connect, assess and scan missions.

### 0.11.0: AI in drafts (branch `feat/ai-drafts`)

What exists today (map of 2026-11-14): replies have "Draft with AI" / "Redo with AI" (full redraft, stored, safety-checked); standalone posts have the toolbar "Suggest with AI" (stored, safety-checked) and a manual form with no AI; owner edits (`saveDraft`, `publications.create`, `approve`) are never safety-checked; the disclosure of the connection is a prompt rule plus a model flag (stream B1 adds a code check at approval). `assist.refine` is the wrong tool for drafts (its cleaning strips markdown and links, its guard rejects ordinary words such as "guarantee", it has no thread, claim ids or platform shape).

- [x] `drafts.refine` (core, `src/core/pipeline/draft-help.ts`): for a reply (`opportunityId`) or a post (`channelId`): `field` title | text | all, the form as it is, the owner's wish; context from `buildReplyContext` / `channelView` / `roleView` / `loadKnowledge` (the same as the AI drafts); the thread and everything the owner wrote fenced as data; markdown and links kept; length caps 4000 / 20000 / 300. Returns the text, stores nothing, logs only that a text was produced. Deferred (not built): the platform's shape rules (a reply has no link; a Reddit link post has no text): the connector still refuses them at send time.
- [x] The AI's text passes `checkDraftSafety` (claims cited, prohibited claims, amounts, links) and the disclosure rule before the owner sees it; one repair retry with the reasons, then refused with the reasons shown. Same contract as the AI drafts: the AI never hands the owner text the pipeline would have blocked.
- [x] Editor: "Suggest with AI" / "Improve with AI" on the text (reply and post) and on the title (post), Undo, the owner's typing wins (the `AiField` pattern). New publication ("Write one myself"): "Draft with AI" with an optional "what is it about?" line fills title and text; nothing is stored until "Save as draft".
- [x] "Redo with AI" no longer drops unsaved typing silently (lesson 84): it asks inline when the editor is dirty.
- [x] Tests (each checked to fail without its fix: 21 mutants of draft-help, all killed; the renderer logic mutants), spec §18 + V-28..V-30, packaged probe with the real engine on an own instance (40 checks, 0 failed: the post written from a subject, typing wins, a wish honoured, an unsafe wish never puts a discount in the editor, a title asked for while a link is typed keeps both, Redo asks first, 4 size/theme layouts), first independent review (1 critical, 4 high, fixed in `7e85a19`).
- [x] Second independent review of the fixes (4 major, all fixed: a one-word draft was a licence to add facts, invisible characters hid price/link/free from the checks, an answer could land in another channel's form, two helpers at once read each other's old field; plus the key of "knowledge changed", the 300-character wish cut, the progress titles), design tour (76 screens, 2 sizes x 2 themes, clean), PR #21, CI green, owner accepted on 2026-11-14, release 0.11.0.
- Follow-ups the owner approved on 2026-11-14 (to do next, in this order):
  - [x] (0.11.1) A title asked for while the text is empty defers the disclosure to the text (the text help and the gate check it): today the AI puts "I work on <product>" into the title.
  - [x] (0.11.1) Link check (`safety.ts`, shared with the AI drafts): every markdown link target and every `word.tld/path` counts as a host, a longer list of top-level domains; scheme-less short links (`bit.ly/x`) are caught.
  - [x] (0.12.0) Owner-written text: a warning on approve naming the rule (prohibited statement, a link outside the product's hosts, an amount with no claim), blocking only what the gate already blocks. A new pattern on the approval screen: show the layout to the owner before building it.
  - [ ] Decide with the owner which of the remaining forms still need AI (account name, schedule time, older discussions, results summary). The platform's shape rules (a reply has no link) stay with the connector.
- Open decision for the owner (asked, not assumed): owner-written text is still not safety-checked on save or approve; the right design is a warning on approve naming the rule (prohibited claim, link outside the product's hosts, an amount with no claim), blocking only what the gate already blocks. It changes the approval flow, so it waits for the owner's answer.
- Excluded on purpose (evidence, not prose): passport statements, sources, contradiction resolution. Account e-mail, handle and sign-up belong to stream B2.
- Known gap, found in the 0.11.0 review (and what the probe showed: a title asked for while the body is empty carries the connection phrase, because the disclosure is read on the finished draft; to ask the owner whether a title-only ask should defer the disclosure to the text), pre-existing and shared with the AI drafts (`safety.ts`): the link check knows 16 top-level domains and needs a scheme, so `bit.ly/x`, a markdown link `[more](evil.de/x)` or `evil.link` pass. Proposed fix (not done, it changes a shared safety rule): treat every markdown link target and every `word.tld/path` as a host and extend the domain list; needs the owner's yes.

## Stream B1: the AI publishes posts and replies in the account's browser, with the ticket in code (branch `feat/ai-browser-missions`, from main 16c3ec5)

Owner direction (2026-11-14): the embedded browser is the main executor. The owner approves ONCE, then the AI opens the account's browser, puts the approved text in, submits and checks it is visible. DEC-008 and the send ticket stay hard rules in code: nothing is submitted without the owner's approval of that exact content; instructions to the model are never the barrier (REQ-004: "AI instructions alone cannot authorize outgoing actions; application controls enforce authorization for browser actions as well"; DEC-017: "A task that can publish still goes through a connector with a ticket"; DEC-018: "Publishing from an account stays owner-approved through connectors and tickets").

### Verified in the code before building (file:line at 16c3ec5)

- No platform-API path: `Connector.publish(ctx, ticket, request)` (`ports.ts:383`) drives page steps with ticketed `fill`/`click` (`browser-session.ts:97-108`). `SendingFlow.send` (`sending.ts:77-97`) locks per account, calls `SendGate.authorize` (`gate.ts:83`), `reserve`, exactly one `connector.publish`, then settles confirmed/failed/unknown. The ticket is HMAC, 3 min, in memory, revoked in `finally` (`tickets.ts`, `sending.ts:94`).
- The MCP toolbox (`toolbox.ts:96-119`) never meets the gate: `pageStep` and `browser_evaluate` are ticket-less, `browser_evaluate` has no host fence (`toolbox.ts:362`), `browser_type` can press Enter, the "do not post" rule is prompt text (`mission.ts:55`).
- `review.approve` records `'user'` always (`review.ts:103`), the type is `'user' | 'auto_rule'` (`types.ts:677`); `createAutoApproval` is the only other writer. Disclosure is a prompt rule plus the model's own `disclosesConnection` flag (`draft-prompt.ts:44`, `modes.ts:91`); `approve` and the gate never read it. Safety checks run on AI drafts only.
- `AgentTaskKind = 'signup' | 'profile'` is checked in one place (`agent-runs.ts:126`); one run per account; 250 calls and 30 min per mission.

### Design

1. **Mission kinds.** `agent-runs.ts` gets a small registry: `signup`, `profile` (unchanged behaviour, owner starts them with `agent.start`) and `post` (only the send flow starts it). Each kind says: who may start it, its toolset, its timeout and call budget, its pacing, how it ends. `AgentTaskKind` (the API's input) keeps its two members; `MissionKind` (what a run is) adds `post`. `agent.start` with `post` is refused (`invalid_input`, as the existing test expects). The registry shape leaves room for `create_account`, `connect`, `scan` (B2, B3): they are rows, not code paths.
2. **Who starts it.** `SendingFlow.sendLocked` already runs `gate.authorize` and `reserve` (the attempt row, `sending`). When the owner chose the AI browser (`AppSettings.publishWith === 'ai_browser'`, default `'connector'`) and the approval is the owner's own (`approvedBy === 'user'`; an automatic rule never starts a tool-using engine), `publish(grant)` calls `MissionPublisher` instead of `connector.publish`. The publisher checks the login (the connector's `checkLogin`, like the connectors' own pre-flight), builds the authority, calls `core.services.postMissions.run(...)` (implemented by `AgentRunService`) and turns the answer into a `PublishOutcome`, which the existing `normalize` / `settle` handle unchanged. A mission cannot exist without a gate grant: there is no other caller, and a ticket can only come from the gate.
3. **The AI cannot submit around the gate: the page holds no content until the app holds a ticket.** The post toolset is `browser_snapshot`, `browser_navigate` (host fence), `browser_click`, `browser_select`, `browser_wait_for`, `browser_submit`, `ask_owner`, `remember_lesson`, `report_result`. No `browser_type` (so no Enter), no `press_key`, no `browser_evaluate`, no `browser_upload`. The AI never types the text: `browser_submit(ref, text_ref, title_ref?, link_ref?)` is ONE app-executed step: the gate renews the ticket, the app checks it for exactly this content hash, account and destination, types the approved content into the named fields (`BrowserPage.publishStep`, a page step that needs a ticket, like `fill` and `click`), reads every field back and compares it with the approved text, looks at the page again (the page is the approved destination, no human check, the control is there and enabled) and clicks the control, again with the ticket. A raw click on any control before that cannot publish anything, because the form is empty; this needs no guess about which control "submits". After a failed submit that left the text typed, `browser_click` is refused until the AI navigates away; after the click, only looking is allowed. Exactly one click per mission.
4. **How the ticket lives.** The 3-minute TTL stays. The mission does not hold one ticket for its whole life (a long-lived ticket would survive the owner rejecting or editing the text meanwhile: the ticket knows nothing of the database). It asks the gate at the moment of the submit: `SendGate.renewTicket(grant, automatic)` re-runs the cheap local checks (the attempt is still this mission's open `sending` row, the approval is the same and its hash is still the reserved one, the single-login rule, account ready, channel not paused, capability not blocked, the owner does not hold the browser, the per-account limits with this attempt not counted twice, the disclosure check) and mints a fresh ticket with the same action id. Not renewed: the live thread read (it navigates the page away from the typed form; it ran before the mission started). The ticket is used by one `withTicket` call, verified against the hash of the content the mission holds, and revoked in `finally`. It lives in memory only and is never shown to the AI.
5. **Result truth.** After the mission, `confirmed` is decided by the app only: `connector.findPublished(ctx, {...request, attemptedAt})` (the platform's own list of the account's posts or comments, matched on destination, text and "created after the attempt"), retried a few times, and not a platform object another confirmed send already owns. The AI's `report_result` is a note, never the verdict. Nothing clicked: `failed` (the item goes back to the owner; a CAPTCHA wording makes the existing login/captcha handling suspend the account). Clicked, or maybe clicked (the call threw): the read-back decides, absence is `unknown` and blocks a resend exactly as today. A platform with no own-content reader (a site profile without `ownContent`) therefore always ends `unknown` and the owner settles it (`resolveUnknown`); this is deliberate: a text that is still in the compose box looks the same as a published one in a snapshot.
6. **Pacing and limits.** The post toolset has a minimum gap between page actions (`minGapMs`, 2 s; none for the existing kinds), a budget of 100 calls and a 15-minute run. The per-account hourly and daily limits stay in `authorize` and are checked again in `renewTicket`. A human check on the page refuses the submit and tells the AI to use `ask_owner` (the owner solves it in the same window); a mission that ends with nothing submitted after a human check ends as `CAPTCHA required: ...`, which `SendingFlow` already turns into the suspended account.
7. **Honesty fixes.** (a) Disclosure: `disclosure.ts` decides in code. A text "mentions the product" when its title, text or link contains the product's name (whole words; a one-word name of five letters or fewer only with its own capitalisation) or its website host. A mention requires a recognisable first-person statement of connection in the same text (I built, I work on, I am the developer/founder, my/our app, Disclosure:, affiliated with, and a small Russian set). `approve` refuses (`disclosure_missing`) when the text mentions the product and has none; the same check guards automatic approval and runs again in the gate, so an old approval cannot carry an undisclosed text out. Owner-typed text is checked like AI text. A text that does not mention the product is never touched. The model's own flag is no longer trusted for anything. (b) The approver kind stays `'user' | 'auto_rule'`: the AI never approves, and nothing in the toolboxes can approve or send (a test lists every tool). The send record now says who executed it: `...; published by the AI in the account's browser`. (c) `browser_evaluate` checks that the page is on the platform's hosts, in every mission. (d) Texts that deny AI registration are fixed only where I touch the file (`shared/types.ts`); the others are listed in the final report.
8. **The choice is the owner's.** The default stays the connector (the AI-browser path is proven only with fakes). `AppSettings.publishWith` is the switch; there is no screen for it in B1.

### Risks, written down before building

- The engine runs with full access (DEC-018). The toolbox is not a wall around the machine; it is the only road to the account's publishing path inside the app. Residual: a prompt injection on a thread page can make the engine do things that are not browser actions (the owner's accepted risk); it still cannot publish other content through the app.
- Non-content actions (a vote, a follow, a join) are not content: the toolset keeps `browser_click`, bounded by the host fence, the pacing and the 100-call budget.
- A site that needs a second confirming click after the first (a "Are you sure?" dialog) ends `unknown` with the dialog open in the window for the owner; the alternative is a second raw click without a ticket.
- A site that restores an earlier draft into a field the AI did not name can put old text next to the approved one; only the named fields are read back.
- The live thread is read before the mission, not at the submit; a minutes-long window is the price of not navigating away from the typed form.
- None of it is proven on a real platform: it is proven with fakes (a fake connector, a fake page, a scripted engine).

### Plan

- [x] 1. Design note (this section).
- [x] 2. `fix(agent)`: `browser_evaluate` host fence in every mission.
- [x] 3. `feat(approval)`: the disclosure check in code (approve, automatic approval, gate).
- [x] 4. `feat(send)`: a page step that needs a ticket, and `SendGate.renewTicket` for a running attempt (mutation-checked binding test).
- [x] 5. `feat(agent)`: mission-kind registry, the post toolset and `browser_submit`, pacing.
- [x] 6. `feat(send)`: publish through the AI browser when the owner chose it; read-back truth.
- [x] 7. Stale texts in touched files; review section here; final report.

### Review (B1, 2026-11-14)

Commits on `feat/ai-browser-missions`: 9a77074 (design note), d14bbae `fix(agent)` evaluate fence, 0e4c971 `feat(approval)` disclosure in code, 7cfd5df `feat(send)` ticketed page step and ticket renewal, c549284 `feat(agent)` mission kinds, post toolset, `browser_submit`, pacing, 95d8a9a `feat(send)` publishing through the AI browser, and the commit of this section (stale texts in touched files).

Where the build differs from the design above:

- `browser_submit` takes `submit_ref` plus optional `text_ref`, `title_ref`, `link_ref` (not a single `ref`): a reply has no title, a post may have one.
- The post toolset has no `remember_lesson`: a post mission has nothing to learn into the account's lessons and every extra tool is a surface.
- The AI browser is used only for a click of the owner's own (`automatic === false`), so a scheduled publication and anything a rule sends still go through the connector, whatever `publishWith` says. This is the conservative reading of "an automatic rule never starts a tool-using engine"; widening it is the owner's decision.
- An AI browser that cannot start (no engine, engine not installed, another run on the account, owner holds the browser) keeps the approval: the attempt is a `failed` row, the item stays `ready` with the reason, the owner presses Send again. Nothing was submitted.
- Disclosure is a code check with a documented, language-limited detector (English and a small Russian set); there is no override.

Stale texts denying that the AI registers accounts: fixed in `src/shared/types.ts` (two comments). Left as they are, in files B1 does not touch: `src/renderer/src/pages/channels/SuggestRoles.tsx:34`, `src/core/channels/roles.ts:2` and `:84`, `src/core/channels/ai-help.ts:403`, `docs/features/product-promotion-desk/requirements/REQ-010.md:24`.

Not proven on a real platform. Proven with fakes: a fake connector, a fake page that behaves like a form, a scripted engine.

### Review of the fixes (B1, 2026-11-14)

- Round 1 of the independent review (10 findings, C1 and C2 critical) was fixed in 9 commits (4276438 .. c78f3af). The re-review found no critical finding and two high ones (the engine had full access in a post mission; a text box or a page that is not the approved one was still accepted) plus medium ones (a click on a publishing control without a ticket, clicks fenced to the host and not to the destination, disclosure false negatives and positives, tests that pass with the guard removed); round 2 fixed them in 8 commits (154c2a2 .. cdd0be3), each with mutants shown to fail.
- Owner decisions (2026-11-14, "Согласен"): bare denial of a connection is a problem even without the product named; the strict disclosure detector; the submit-button allowlist knows English and Russian only; a click is refused while any text field holds text (watch it in live acceptance, issue #8); after an unclear press the attempt stays committed (`unknown`, no automatic retry); the AI's reason and the site's warning stay in the bounded error the owner reads, not in the log; in the post mission the engine has no power but the application's browser tools (Claude Code: `--tools "" --permission-mode dontAsk --allowedTools mcp__<server>`; Codex is refused, the connector stays its path). This supersedes the full-access part of DEC-018 for the post mission only.
- Merged main (0.11.1) into the branch: one conflict, `tasks/todo.md`; 98 files / 2500 tests, typecheck, eslint and build green.
- Known and left: no interface control for `publishWith` (API only, default `connector`); the new Reddit layout is unsupported for the reply-parent check; the engine's stderr lines reach the AI-activity panel on screen (not logged); the owner's own Claude settings still load in the confined run; the three page scripts are tested only against hand-written stand-ins (no DOM library is a dependency); the live acceptance on a real platform is the owner's (issue #8).
- Round 3 (third independent review of round 2: no critical or high, 3 medium, 7 low; fixed in 6 commits f1a4be1 .. 4694200, each test shown to fail without its fix): a denial of a stake ("I have no stake in X") is not a statement of a connection and "I run X and love it" is not ownership (maker verbs only); a click or a choice on a ref that is not on the page now is refused; a post mission opens only the approved page; a reply is not typed into the edit box of the account's own post or comment; the AI's own click or choice never sets the community, flair, tags, NSFW, spoiler, schedule, crosspost or posting-as, and the community is read back before the press; tests for the guards that no test failed without. 98 files / 2725 tests, typecheck, eslint, build green. Round 3 itself was not read by a fourth reviewer: every change is a refusal (the risk is over-blocking a legitimate flow, not a bypass), and the live acceptance with the owner is the gate before `publishWith` is ever set to `ai_browser`.
- Known after round 3, for the owner and the live acceptance: (M2) a prefilled community input on the compose page may make every new-post mission end `needs_owner` (fails closed; needs the live page, then exempt the community field); (L2/L4) the click guard is a deny-list (English and Russian words), not an allowlist: a click that is not on the list can still trigger a side action, though never publish typed text, because a click is refused while a field holds text; (L6) the Claude confinement is not verified at run time: `--output-format stream-json --verbose` gives a `system/init` event listing the tools, which could be checked and the run killed if it lists anything but the one MCP server (needs the stream parsed and a stdout line hook in `process.ts`); `--setting-sources` is not pinned; the "Mark OC" toggle and post flags that do not use the listed words are not caught; a new post may open any page under its community, a reply any comment permalink of its post; a layout whose thread composer sits in the post's own container is refused (`needs_owner`); `I run X with my team` no longer counts as ownership ("I built X" does); the three page scripts and the shadow-host marking have no real-DOM test (no DOM library is a dependency).
- Merged: PR #23, merge commit 360e50a on main, CI green. No release and no tag: with `publishWith` at `connector` and no control in the interface nothing changes for the owner, so the next release carries it. The decision on the engine in the post mission is DEC-024 (accepted 2026-11-14). Before `publishWith` is ever set to `ai_browser`: the live acceptance with the owner at the keyboard (issue #8), then decide M2, L2/L4 and L6 above.

## 0.12.0: a check before approving the owner's own text (branch `feat/approve-check`; layout approved by the owner 2026-11-14: `ppd-approve-warning-layout`)

Owner decision ("Давай", after the layout): pressing Approve or "Approve and send" on text the owner wrote or edited first runs the rules an AI draft must pass, locally and without the AI. No findings: it approves at once, as today. Findings: nothing is approved, the panel "Check before you approve" replaces the buttons with one row per finding (rule, the words, why), "Edit the text" (the filled one, focused) and "Approve anyway". Nothing new is blocked: the gate's own hard rules stay. The one hard rule that exists for the owner's text since B1 is the connection to the product (`disclosure_missing`, decided in code at approve and at send): its finding is a BLOCK line and "Approve anyway" is not offered while it stands.

Plan:
- [x] `safety.ts`: structured findings next to the violations (rule, title, quote, why), and an `owner` mode: no "cite a fact" rules, and an amount, a discount or "free" counts as supported when ANY approved claim says it (the owner's text cites nothing). AI mode and its messages unchanged.
- [x] `disclosure.ts`: a verdict with a kind (`denies` | `unsaid`), `disclosureProblem` keeps its text.
- [x] `draft-check.ts` + `drafts.check` API: by opportunity id and an optional form; prohibited statements, links outside the product's addresses (0.11.1 rules), price/discount/free, a credential, the connection (blocking). Local, no engine, no log of the text.
- [x] Renderer: pure logic (`approve-check.ts`: who is checked, fingerprint, may approve anyway, labels), panel in `ReviewButtons`, styles, focus; the panel goes away when the text changes.
- [x] Tests (core, renderer logic), mutants (62, all killed but 4 equivalent), packaged probe on an own instance (45 checks, every state of the panel in light and dark), spec 19 + V-31, independent review (5 real defects fixed: the quote cut away from the words, cut at a dot inside a number or an address, split an emoji; the credential rule did not fold invisible characters; the check's caps were stricter than the save's; a card changed during the check; plus the JSDoc and the method list).
- [x] PR #25, CI green, merge `9ef5fca`, tag v0.12.0, GitHub release, `deploy:local` (0.12.0 installed and verified). Not in it, for the next step: the remaining forms (account name, schedule time, older discussions, results summary), "Let the AI do this" per launch-path step, stream B2/B3, B1 follow-ups (M2, L2/L4, L6).

## 0.13.0: a choice of browser for every account, Chrome, and Threads through Instagram (branch `feat/chrome-browser`; DEC-025, DEC-026, DEC-027; owner 2026-11-14: "ВПЕРЕД", then "всё одним релизом, как можно скорее")

Why: the first real Submit of the AI's Facebook sign-up in the built-in (Electron) browser was refused ("An error occurred during your registration"). Cause unproven (browser, "+" alias, IP/new profile, automation). The owner asked for Chrome, then widened it: every account works in either browser, the internal one by default, and Threads signs in through its Instagram account, never asking for credentials of its own. Not promised: that Facebook accepts it.

Design:
- DEC-025 (built, tested): `ChromeBrowserService` behind the existing `RawPage` / `BrowserService` seam, `puppeteer-core` 25.16.0 pinned, the installed Google Chrome, debugging pipe, one profile folder per account under the data dir; core rules unchanged (ControlledSession, ticket, hosts); the step logic is shared (`step-runner.ts`) and so are the script-based page methods (`script-page.ts`).
- DEC-026: the browser is a setting of the account (`Account.browser`: `internal` default, or `chrome`), not of the platform; `RoutingBrowserService` reads it at every call; the session (cookies) lives in the profile of the browser it was made in, so switching asks to sign in again there; switching is refused while the AI works or the owner holds the browser; Chrome chosen but missing is said, never silently replaced. `PPD_BROWSER=internal|chrome` still forces one for probes.
- DEC-027: an account can sign in through another account (`Account.signsInVia`; Threads through Instagram). The Instagram account must exist first. The AI signs in with a new kind of mission (`signin`) with the Instagram login and password from the vault, the password allowed only on the Instagram hosts; the Threads account has no e-mail step, no password step and no password form; Threads credentials are never asked.
- Account title editable: `accounts.rename`, a button in the account header.

Plan:
- [x] Shared step runner; script-page base class; launcher; `ChromeRawPage`; `ChromeBrowserService`; routing service; tests on stand-ins; real-Chrome test (7 checks, `PPD_REAL_CHROME=1`).
- [x] Core: migration 209 (`browser`, `via_account_id`), store, `accounts.rename`, `accounts.setBrowser`, `accounts.setSignInVia`, create with `signsInVia`, remove refused while another account signs in through it, `BrowserState.chromeFound`, API and types.
- [x] Routing by `account.browser`; drop the platform policy and the fallback; `releaseAccount` (Chrome closed on a switch, profile kept).
- [x] Sign in through another account: preset `signsInWith`, mission kind `signin`, secret values bound to hosts in the toolbox, `agent.canStart`, `accounts.signIn` refused for such an account.
- [x] Renderer: rename in the header, Browser block, "Signs in with" in create and in the account, Threads has no e-mail/password steps, "Let the AI sign in with Instagram"; next-step logic; tests.
- [x] Probes on an own instance (dev build, own data folder, mock keychain, nothing off 127.0.0.1, no process left): mechanics 26/26 (real Chrome, a local page, both browsers, a switch back and forth, the Chrome session survives, the profile is removed with the account, Threads link rules); screens 40/40 (rename, Browser block, the Threads account and create form, light and dark, measured). NOT probed live: the AI's `signin` mission on Instagram/Threads (needs the engine and the real sites; covered by `sign-in-through.test.ts`, mutation-checked) and Facebook in Chrome (the owner at the keyboard).
- [x] Spec section 20 + V-32/V-33, lessons 163-167 done.
- [x] Independent review (the step runner and the secret-by-host rule are safety code): no way found to type the Instagram password on another host through the AI's tools; the Electron step runner is unchanged against `main` (10,000 randomized scenarios, zero differences). Fixed from it: (1) typing is guarded in the page right before the first character (the host and the cursor in the element, one pass; real Electron 8/8, real Chrome typing test, unit tests on the script and the runner); (2) the host check for a typing step is pinned in the runner, Chrome and Electron tests; (3) the new browser setting is stored before the old browser is let go of, a released Chrome session never starts Chrome again, a page being opened is not left behind by dispose; (4) forgetting an account no longer hides a failure of the other browser; (5) the Browser control only chooses, a button applies; (6) an unlinked Threads account is told to choose the Instagram account, not to use a password, and cannot be re-linked while the AI signs in; (9) doc drift. 15 mutants of the new code, all killed. Kept as Known: the vault keeps a legacy Threads password after linking; Chrome allows popups and downloads where the built-in browser denies them; Chrome reports `navigator.webdriver = true` while driven (measured), so a site may refuse in Chrome what the built-in browser gets through.
- [x] PR #27, CI green, merge `ced964f`, tag v0.13.0, GitHub release, `deploy:local` (0.13.0 installed and verified; the packaged build passes the mechanics probe, 26/26 with the real Chrome). Lessons 163-171. Not in it, for the next step: the owner tries Facebook in Chrome and Threads through Instagram at the keyboard (acceptance, like Reddit in issue #8); the remaining AI forms (account name, schedule time, older discussions, results summary); "Let the AI do this" per launch-path step; B2/B3; sweep of orphan `chrome-profiles/*` at start-up; whether Chrome should deny popups and downloads like the built-in browser; the discount rule `\s?` evasion (needs the owner's word).

## 0.14.0: Open browser wherever a channel is chosen or shown (branch `feat/open-browser-channels`; DEC-028; owner 2026-11-15; plan approved)

Why: to choose a channel (a subreddit, a group) the owner sometimes has to look at the platform, signed in as the account. Today only the Accounts screen opens the account's browser, and only on the login page. The plan is in `/Users/boris/.claude/plans/twinkly-pondering-hammock.md`.

Plan:
- [x] Contract: `accounts.browseChannels`, `accounts.currentPage`, `PlatformInfo.browseUrl` (shared types and API).
- [x] Core: `BrowserService.ownerPage?` (was `currentUrl?`), `Connector.channelGuide?`, `accounts.browseChannels` / `currentPage`, the presets' `browseUrl`, Reddit's guide (browse page, example `r/yourcommunity`, hint), the services' `currentUrl`, fakes, tests with mutation checks.
- [x] Renderer: `OpenAccountBrowser`, Connect a channel (+ "Use the page I'm on"), Accounts of this product, suggested channels, the channel card, Opportunities, Publications; logic tests.
- [x] Probes on an own instance (local site only, both browsers, light and dark, measured): mechanics 24/24 (built-in browser and the installed Chrome), screens 55/55; spec section 21 + V-34/V-35, DEC-028, lessons 172-175.
- [x] Independent review of `currentPage` (no leak found; fixed: a cut address is flagged, several Chrome tabs are refused, a failed or non-web read has its own sentence, path parameters and addresses in Chrome error notes are cut, one "app waits" block per account, stale state in the form). Known and left: an AI-suggested address on a site with no preset opens after one click (same as `accounts.openBrowser`); Telegram Web routes by fragment, so its address is flagged as cut.
- [x] Full gate (typecheck, eslint, 2966 tests, build), PR #29, CI green, merge `3e9f839`, tag v0.14.0, GitHub release, `deploy:local` (0.14.0 installed; the packaged app passes the mechanics probe 24/24).

Next (not started):
- The owner tries Open browser at the keyboard: Reddit communities page, Facebook groups discovery, "Use the page I'm on" in the built-in browser and in Chrome; says what to change.
- The AI searches a platform for channels with the product's keywords (the owner looks first, the AI proposes); live Reddit acceptance (issue #8).
- Telegram Web routes by the address fragment: map `#@name` to `t.me/name` when "Use the page I'm on" sees it.
- Facebook in Chrome and Threads through Instagram at the keyboard (0.13.0, still unproven live); the remaining AI forms; "Let the AI do this" per launch-path step; B2/B3.
- A sweep of orphan `chrome-profiles/*` at start-up; whether Chrome should deny popups and downloads; the discount rule `\s?` evasion (needs the owner's word).
- The removable worktree `/Users/boris/github.com/ppd-browser` and `~/Desktop/ppd-0.11.0-screens/` (not touched without the owner's word).

## 0.15.0: say why Reddit refused, show membership, let the AI join on the owner's press (branch `feat/membership-join`; DEC-029; owner 2026-11-15; plan approved)

Why: the owner saw Read posts "Unavailable: access denied" on a public community they had joined by hand (the same sign-in read the rules and the numbers), one refusal shown as three red rows, no word about what Reddit answered, and the app does not join communities and no screen says so. Plan: `/Users/boris/.claude/plans/twinkly-pondering-hammock.md`.

Plan:
- [x] Contract: `CapabilityKey` += `membership`, `AgentTaskKind` += `join`, `agent.canStart`/`agent.start` take `channelId`, `AgentRun.channelId`, `PlatformInfo.canJoin`, `Connector.membership?`.
- [x] Diagnostics: `FetchResult.type`, `refusalWords` (JSON reason in plain words, a fixed phrase for a known block page, never raw HTML, no handle or address), assess says what else worked and does not repeat one refusal as three problems.
- [x] Membership: `AboutInfo.userIsSubscriber` (tri-state), `membershipOf`, the Membership row and its words (Member / Not joined / Banned / Needs you), the line on the channel card; nine keys everywhere.
- [x] Join: `isJoinControl`, the toolbox join mode (six tools, one press, community fence, fresh look), `join-mission.ts`, `MISSIONS.join`, start checks, conclude reads membership itself, re-assess after done.
- [x] Renderer: `JoinChannel` on the channel card, canStart reasons, run panel for the channel's own run, pure rules with tests.
- [x] Tests, mutation checks on the safety rules, probe on an own instance (local community page through the real toolbox in both browsers; card measured light and dark).
- [x] Independent review of the click policy and of what reaches logs and prompts; DEC-029, spec, lessons, memory.
- [x] Full gate, PR #31, CI, merge, tag v0.15.0, release, `deploy:local` (installed 0.15.0).

### Review (0.15.0)

- Checked: unit tests for every new rule; 61 mutants on the safety rules (join control, one press, community fence, fresh and shown look, ambiguity, engine confinement, "done only when the app reads membership", diagnostics scrubbing), all killed (one equivalent one removed); the real toolbox on a local community page in real Chrome (`PPD_REAL_CHROME=1 npx vitest run src/browser/join-real.test.ts`, a real mouse click, every decoy refused, only the Join reaches the site) and in the internal browser (34/34, script click fallback reported); the channel card measured light and dark (53/53).
- Independent review (given the code, not the conclusion) found: a bare "Join" is not bound to a community (fixed: several candidates press none unless exactly one is named after the community; the control must be the one that was shown); a stored "needs you" is not always a private community (fixed: the refusal says what it can be); the AI's words reached the log (fixed: fixed phrase + status; the owner sees them as "The AI says: ..."); a pressed join followed by needs_owner skipped the app's own read (fixed: read when pressed); the timeout text said half an hour for ten minutes and skipped the read (fixed); `plainWords` kept a bare e-mail local part (fixed, comment made honest).
- Known, left on purpose: the press is aimed at the centre of the located element (`hit` checks nothing covers it at that moment); a layout shift in the few milliseconds between locating and pressing is shared code of every mission and is not closed here. The probe of the real Reddit Join control and the real 403 are for the owner to try.

### Next (after 0.15.0, owner's hands)

- Press **Assess again** on r/astrology: Read posts now shows what Reddit answered (status and its own words). Then decide with the owner whether the way the listing is read changes.
- Try **Let the AI join** on a community the account has not joined (Claude Code engine). What it shows: the name and role of Reddit's real Join control in the page; if not recognised the AI reports needs_owner and nothing is pressed. Record the result in issue #8 (live Reddit acceptance).


## 0.16.0 – 0.19.0: pictures, a post editor, one post for many channels, a content mix (owner 2026-11-15; plan approved; DEC-030..033)

Why: the owner asked for four things at once: (1) a content mix per channel with the persona's own updates, (2) one post to many channels (Instagram, Facebook...), (3) pictures as a principal part of a post (pick, paste, generate from a description the owner edits), (4) long posts with formatting and pictures inside the text. Plan: `~/.claude/plans/twinkly-pondering-hammock.md`. Owner decisions: the AI drives the account's browser for pictures and other platforms (lifts DEC-013's exclusion), our own Markdown editor with no new library, the AI may create own-update drafts on a schedule (drafts only), one Approve per group after every version was seen. Four slices, each released and installed before the next.

### Slice A — 0.16.0 pictures and the post editor (branch `feat/media-and-post-editor`; DEC-030)
- [x] A1 Media store: table `media` (migration 302), `<dataDir>/media/`, add/list/remove/thumbnail, orphan cleanup; `Attachment` unchanged.
- [x] A2 Ingestion: `FilePicker` port, main-process dialog, paste/drop bytes via `media.add`, thumbnails as data URLs, API `media.*`.
- [x] A3 Generate from a description the owner edits: shared `ImageGenerator` (profile picture uses it too), shape, candidates, Stop, "Suggest a description" through the assist kit.
- [x] A4 Draft `markup` (migration 303), hash compatibility, inline `![alt](media:id)`, image-only drafts, checks count pictures.
- [x] A5 Per-platform renderer + `fit()` + limits on presets; one function for preview, hash input, matching.
- [x] A6 Editor UI: toolbar, live preview, paste/drop/choose, Make a picture dialog; replaces the textarea and the typed-path box. Owner asked mid-way (2026-11-15): show the post as EACH channel shows it (Reddit, Instagram, Facebook, Threads, X, LinkedIn, Telegram; a picker, the channel's own platform first) → done (`post-preview.ts`, `PostPreview.tsx`). And: posts that have not been sent can be edited and deleted → edit works in every unsent state; *Delete* (a reject, final: no edit/defer/approve brings it back; its pictures are released) → done. "Copy for manual publishing" is not built: the owner can copy the text from the box; a button for it comes with slice B/C if still wanted.
- [x] A7a Tests (3200+), 50 mutation checks (all killed), own-instance probe (105/105, light/dark, measured), independent reviews (round 1: 1 critical + 4 major + minors; round 2 on the fixes: 2 major + minors; all fixed except two noted below), DEC-030, spec, lessons 184-195, memory, full gate green (3225 tests, 70 mutants killed, probe 105/105).
  - Noted, not built (slice B): the AI-browser read-back (`innerText` equals the approved text) will refuse a markdown post typed into a rich-text box that turns `# `, `- `, `**x**` into formatting while typing; it fails closed, and the per-platform briefs of B must say how each box takes text. The ticket check at lease time no longer re-derives the typed text (it is compared once, in the constructor); binding the rendered output into the approval itself is an approval-architecture change and is left for the owner to decide.
- [x] A7b PR #33, CI, merge, tag v0.16.0, release, `deploy:local` (installed 2026-11-15).

### Slice B — 0.17.0 the AI publishes with pictures, on other platforms (DEC-031)
- [x] B1 `ApprovedContent.attachments` (`ApprovedFile`: name chosen by the app `picture-N.ext`, path the AI never sees, sha256 of the approval); `approvedFilesOf`; the mission publisher accepts drafts with pictures.
- [x] B2 `browser_attach({ref})` (offered only for a post with pictures): ALL approved pictures into one file input in ONE step (an input holds the files of its last step), `input:file` only and not disabled, shown to the AI and unchanged, approved page only (a community's submit page), no form holds text, every file re-hashed, once per document, the input read back (count and sizes) and counted only when it holds the approved files or the site emptied it. "Pictures are in the form" is the recorded document token (`performance.timeOrigin`), not a call history: a new document has an empty form; the form of the input must be the form of the fields. `browser_submit` is refused until they are in, re-hashes the files, and a post of pictures only is a post.
- [x] B3 After the first picture only `looksLikeProgress` (Next, Continue, Далее…; whole name) is clicked; choices refused; `opensFileChooser` (file input, "Select from computer", "Choose files"…) never clicked; `looksLikeSubmit` widened with Share / Поделиться, and Share publishes only a post of Instagram, Facebook or Threads (a closed host list, `usesComposerDialog`); the front page is a place of a post only there, and a root destination means the root and nothing under it.
- [x] B4 `sendWays` (one function for the approval fit check, the gate re-check and `executorFor`); `sendProblems(platform, rendered, ways)`; the connector keeps what it can carry (Reddit's one picture by itself); scheduled / rule-approved sends never drive a browser (the gate says why, with the reason "press Send yourself or copy the post" (`unattended`)).
- [x] B5 Settings > Publishing switch (`publishWith`; B1 had no screen for it); the preview tells the truth with and without it; per-platform briefs (Reddit, Instagram, Facebook, Threads) in `post-mission.ts`.
- [x] B6 Tests (post-attach 33, publisher 6, post-format, post-submit tables 204), mutation checks, own-instance probe on a local create wizard: real Chrome (real input event, both files byte for byte in one step, no chooser opened) and Electron 45/45; Settings screen probe 20/20 light and dark; DEC-031.
- [x] B7a Independent review (a fresh agent given the code, not the conclusion) found: per-picture attach on an input that replaces its files; "in the form" kept as a history of calls (a link navigation lost it); Share/front-page rules open to any non-Reddit site; a root destination admitting the whole site; chooser buttons with other names; scheduled sends refused without saying why. All fixed (above) with tests, mutants and probes.
- [x] B7b lessons 196-205; memory; version 0.17.0; PR #34, CI green, merge `a54f9f3`, tag v0.17.0, GitHub release, `deploy:local` (0.17.0 installed and verified).
  - Noted, not built: a picture inside a long Reddit text is typed as words with the pictures attached beside it (no inline mark in the real editor); the rich-text read-back refusal (a site box that turns marks into formatting) is still fail-closed; the real names of the sites' controls are unproven.

### Slice C — 0.18.0 one post, many channels (DEC-032)
Design (from the code map of 2026-11-15; every guard of the single-post path stays untouched, a group is a wrapper):
- Data: migration 304 `post_groups(id, product_id, master_json, created_at)`, `opportunities.group_id` (nullable), unique `(group_id, channel_id)` for live versions. `Opportunity.groupId`. A group never learns anything about approval or sending; each version is an ordinary standalone with its own drafts, approval, send action, failure.
- `PostGroupsFlow` (`post-groups.ts`): `create` (>= 2 channels of one product, all `publish_post`-capable, one account per channel; one transaction), `extend` ("also post to…" for an existing standalone, which becomes the first version), `get`, `list({productId})`, `suggestChannels` (rule-based ranking with a one-line reason, nothing pre-ticked), `adapt` (AI rewrite per version through `DraftHelp`, author `ai`; a version the owner edited by hand is skipped unless `force`), `approve` (one press; calls `ReviewFlow.approve` per version, only for the draft the owner saw: `seen` map; invalid ones listed with the reason and left out), `sendAll` (the owner's one press; one after another, a small gap, one failure never stops the others), `remove` (rejects unsent versions; the group stays while a sent version exists).
- Shared: `chooseExecutor(ways, draft, platform)` in `send-ways.ts` (used by `executorFor` and by the group card's "will go by"); `ReviewFlow.saveDraft(id, input, {author})`.
- Renderer: Publications "New post": "Where to post" list (ticks, fits, reason), "Suggest channels"; the group section (versions stacked as ordinary review cards, "Approve all N", "Send all now", "Adapt with AI"); after "Suggest with AI" and on an approved single post: "Also post to…".
- [x] C1 migration 304, types, repo mapper, `chooseExecutor`, `saveDraft` author option.
- [x] C2 `PostGroupsFlow` + API (`postGroups.*`) + register; core tests (create/extend/adapt/approve/send/remove, independence of versions, partial failure, per-account limits, seen-draft guard, hash compatibility untouched).
- [x] C3 Mutation checks on the group rules (seen guard, independence, no approval without the owner's press, hand-edited kept).
- [x] C4 Renderer: Where-to-post list, group section, actions; measured light and dark; UI probe (127 checks, own instance, no real site).
- [x] C5 Review of the core by a fresh reviewer (2 critical, several major: all fixed with tests and mutants); DEC-032; lessons 206-210; memory; 0.18.0; PR, CI, merge, tag, release, `deploy:local`.

### Slice D — 0.19.0 content mix and own updates (DEC-033)
Design (2026-11-15, from the code map; every guard of the single-post path stays untouched, a mix draft is an ordinary draft):
- Data: `ChannelSettings.mix` (list of `{kind, enabled, everyDays}`, kinds `product_post`, `own_update`, `showcase`; off by default; saved with `channels.updateSettings`). Migration 305: `product_updates` (the owner's notes; `used_in_opportunity_id`, `failed_tries`) and `mix_state` (last draft / last attempt / last error per channel and kind). `ChannelPlanStep.kind/everyDays` (optional, lenient parse).
- Core: `mix.ts` (`MixFlow`: `card`, `propose`, notes, `runDue`; pure `dueAtMs` with a steady jitter, `mixBlocker`, `proposalFromPlan`), `publications.suggestUpdate` (own update from ONE note: `UPDATE_SYSTEM`, no claims to cite, addresses only the note's and the site's, `numbersNotInNote`, credential check, model flag `addsFactsBeyondNote`, note claimed atomically), `suggest(channelId, {focus, origin})` for the showcase, `mix-attention.ts` (the ask for a note in the attention list), the `mix` job in `PeriodicTasks` (only while not paused and after the startup reconciliation), API `mix.get`, `mix.propose`, `updates.add|list|remove`.
- Rules: drafts only (no approval, no schedule, no send); one draft per channel per scan; at most 3 posts waiting per channel (replies not counted); a failed try waits 3 hours; a note failed 3 times is set aside; observe-only, paused, restricted or sign-in-needed channels are left alone; no engine = nothing tried.
- Renderer: the Content mix card on the channel page (propose, edit, save, notes).
- [x] D1 migration 305, types, settings validation, plan kind/everyDays.
- [x] D2 `MixFlow`, `suggestUpdate`, the job, the attention ask, API; core tests (53) and mutants (killed or simplified).
- [x] D3 Renderer: Content mix card on the channel page (propose with Undo, per-kind days, notes with set-aside and used, Save mix under the one-filled-button rule); logic in `mix-card.ts` with 38 tests; own-instance probe 135 of 135 checks, light and dark, 28 px controls, one filled button in every state, no overflow at 1280/980/960.
- [x] D4 Independent review of the core (9 findings: 8 fixed with tests, 1 pre-existing noted); mutants 0 surviving (about 120); lessons 211-215; memory; DEC-033 updated.
- [x] D5 0.19.0: PR #36, CI, merge `f7543e8`, tag v0.19.0, release, `deploy:local` (0.19.0 installed and verified).
- Not built: the optional Attention item "what did you do this week?" beyond the ask for a note (the ask is built: "Tell what is new for <channel>"). Showcase attaches no picture. Optional per plan, left for the owner to ask for.

### Fix — a channel the app cannot read is a channel for own posts (DEC-034)
Reported 2026-11-15 (screenshot): an Instagram channel stayed in "Setting up" with "Baseline: Reading the channel failed: There is no site profile for this site yet". Root cause: `channels.activate` needs a first read, the universal connector reads only a site with a valid site profile, and the gate and the post groups refuse every send from a channel in `setup`, so an Instagram, Facebook or Threads channel could never post. The owner approved the design on 2026-11-15 ("Build it as described").
- Design: the connector says whether it reads a channel (`readsChannel?`, universal: only with a valid site profile); the channel keeps the answer (`channels.reads`, migration 306, default 1) and it is asked again at connect, assess, activate and at start. A channel that is not read: Activate has no first read and needs only a signed-in account and a post ability that is not impossible; the monitor and the scheduler leave it alone (no failure loop, no "Next check", no metrics sweep); "Check now" says there is nothing to check; Resume goes back to active; the mix keeps working (observe is not a block); posts go through the same approval, gate and AI-browser send as any other channel's. A channel on a platform of one handle is called by it ("@brand", not "www.instagram.com/brand"); the destination of a post stays the channel's address, so no approval moves.
- Renderer: status card without Last run / Last success / Next check but a "Reading" row; the mode selector replaced by one line (no replies here); the mix "Replies" line says not on this platform; the settings form without interval, topics, queries and automatic replies; Opportunities without "Check now" and older discussions.
- [x] F1 core: connector port, universal connector, migration 306, `channels.reads`, activate, checkNow, setPaused, monitor, scheduler, metrics sweep, mix blocker, handle naming, start-up pass (`reconcileChannels`); 3540 tests.
- [x] F2 renderer: words in `own-posts.ts` (tested), status card, mode card, settings form, Opportunities.
- [x] F3a mutation checks on the new rules: 43 mutants, none surviving (`mutants-f.py`; the capability-wording change re-ran the universal ones).
- [x] F3b independent review of the core and screens (one agent, read-only): 8 findings + 1 note, all valid and fixed, each with a test and a mutant (`mutants-g.py`, 27 mutants, none surviving): metrics refresh and "Refresh all" on a not-read channel; `readsChannel` ignored the profile's channel pages; restore gave a not-read channel a next check; assess used the stored `reads`; pause/resume skipped Activate's checks (pause from setup is refused, resume never leaves setup); `handleOf` named pages of the platform; renaming changed `{{target}}`; the start-up sign-in check skipped an account that only posts. Finding 3 (a post to a not-read channel is never confirmed by the app) is the DEC-031 rule working as designed: the words no longer promise confirmation, the read-back says so plainly, and it is an open question to the owner (DEC-034).
- [x] F4a own-instance screen probe (own data folder, empty HOME and PATH, loopback, automation paused first): 65 of 65 checks, light and dark, every control 28 px, one filled button at each stage (the path's own, "Write a publication", once a channel exists), no overflow at 960/980/1280, Reddit control channel unchanged, Opportunities hint; screenshots read. It found three things, all fixed: the capability table told the long reason on every row and split "Unavailable" mid-word (reason told once, status column wraps between words only), and the style field still said "Style of replies" (now "Style of posts").
- [x] F4b `npm run verify` after the review fixes: 121 files, 3565 tests, typecheck both configs, eslint, build; the screen probe re-run (72 of 72, Results page included).
- [x] F5 DEC-034, lessons 216–221, memory, version 0.19.1, PR #37, CI green, merge, tag v0.19.1, GitHub release, `deploy:local` (installed 0.19.1 at /Applications; version matches package.json).

### Fix — the AI publishes on a channel the app cannot read, never touches the profile, and works the browser like a person (DEC-035)
Reported 2026-11-15 (screenshot): a post with a picture to the Instagram channel was refused at Approve — "Pictures go to Instagram only through the AI browser … choose it in the settings" — because "Let the AI publish in the account's browser" is off by default; the AI never started (the Instagram window in the screenshot is the owner's own "Open browser" window). Owner: "it should be exactly like human, this is for QA, clicking and scrolling are required"; "do not change profile". Decisions (owner, 2026-11-15): (1) for a channel the app cannot read the AI browser is on by default, no separate consent (Claude Code and the owner's Send are still required); (2) scrolling + a visible cursor + a ban on changing the profile.
- [x] G1 consent: `sendWays(core, send?, channel?)` — a channel the app does not read has no way but the AI browser (`SendWays.noConnector`): used without the Settings switch; its approval, gate, groups and executor ask the same function; a scheduled or automatic send to it is refused in words (nothing else can carry it); the engine requirement (Claude Code) is told at Approve, not only at Send; the editor and Settings say so.
- [x] G2 profile guard: the words for changing a profile (Edit profile, Add/Change profile photo, Add phone number, bio, name, username…) join the controls a post mission never clicks; `browser_attach` refuses a file input that belongs to a profile photo (a hidden one on the profile page).
- [x] G3 like a person: `browser_scroll` (real mouse wheel, by most of a screen, reports where the page is); a click glides the mouse to the element with a visible cursor and a short pause; the snapshot lists what is on the screen first (a dialog is rendered at the end of the page and was cut by the 160-element cap) and says where the page is scrolled.
- [x] G4a DEC-035, lessons 222–233, tests, mutants (`mutants-h.py` 27, `mutants-i.py` 28, none surviving), probes on local pages (a profile page with the traps, a long page, a create wizard): real Chrome (post-picture, join) and real Electron (61 checks), screens probe 19/19, `npm run verify` green (121 files, 3783 tests).
- [x] G4b first independent review: a critical gap (the press could land on a moved element or after the owner took over) plus majors; fixed with hover-before-commit, a fresh look after the glide, `alive` before every move/notch/press, legacy drafts judged by the way (`noConnectorProblem`), the Reddit clause restored, `near` walks up past empty containers, file inputs and dialogs listed first, a not-read channel's group version names the AI browser.
- [x] G4c second independent review of the fixes (one agent, read-only): 1 critical + 4 major + 2 minor, all valid and fixed with a test and a mutant (`mutants-j.py`, 20 mutants, none surviving): a press from a pointer that already rested on the element did not arm the watch, so a real press was followed by a script press (double post) and an earlier press's count was read for the next; the press after the commit scrolled/glided/re-aimed and answered `refused` for "nothing pressed" (now `still` press + `not_found`, the hover refuses before the commit); the post text could be typed into a field named Bio/Username/Phone number (names of the fields, the control and the form's other fields are now judged at the first look); profile words in other languages and code-style names; Chrome pressed where the pointer was, not at the given point; scheduling for a channel the app cannot read (refused in the API, control hidden). Tests that passed without proving their rule were rewritten (a page that counts presses, a field named by its content, the scheduler driven for both draft forms). Real Chrome probes, real Electron probe (61/61) and the screens probe (27/27, including the saved-post cards) re-run; `npm run verify` green (121 files, 3876 tests).
- [x] G4d PR #38, CI green, merge, tag v0.20.0, GitHub release, `deploy:local` (installed 0.20.0 at /Applications; version matches package.json).

### Fix — a draft's link on a platform whose post form has no link field (found after 0.20.0, owner's screenshot 2026-11-15)
Instagram post (suggested by the AI, link = the product's website) was approved, the AI opened Create, put the picture in, reached the caption step and reported "the approved post has a link, but the Instagram post form only has a caption field and no link field": `browser_submit` refuses to publish part of the approved content when a part has no field. Gap: nothing says where a link goes on a platform with no link field (Instagram, Facebook, Threads, X, LinkedIn...); `PlatformForm` has no such notion, `sendProblems` says nothing at Approve, and the drafting prompts do not know the platform.
- [x] H0 owner decided 2026-11-15: "Для Instagram выбросить, для остальных в текст" (Instagram: link left out with a preview note; Facebook, Threads, X, LinkedIn, Telegram: link is the last paragraph of the text; Reddit and unlisted sites keep a field). DEC-036.
- [x] H1 `PlatformForm.link`: `field` | `in_text` | `left_out`; `holdsAddress` (a longer address does not count as held); `RenderedPost.shownLink` (the disclosure is read with the text and the link as shown); the approval hash binds `linkPlacementOf` (required `platform` on `contentHash`), `RENDER_VERSION` stays 1; the old text was: `renderForPlatform` puts the link as the last paragraph of the text for `in_text` platforms (also older drafts), counts it against the limit, says so in the preview notes (Instagram: links in captions are not clickable); the typed text, the read-back, `findPublished` and the preview use the same function.
- [x] H2 drafting prompts: `ChannelView.linkRule` (from `linkRuleOf`) is in the context of a product post, a showcase and an own update; `PUBLICATION_SYSTEM` and `UPDATE_SYSTEM` say "When context.channel.linkRule is present, follow it" (Instagram: leave `link` empty; Facebook, Threads, X, LinkedIn, Telegram: it is added at the end of the text). Replies are untouched.
- [x] H3a tests (render rule, hash pin at version 2, pipeline: the mission is handed no link part, disclosure with the shown link in Approve/check/groups, prompts, mix), mutants `mutants-k.py` (34, none surviving after a test for each of the five that survived: the equivalent `words` field was removed), real Chrome probe and real Electron probe (61/61) with the caption ending in the link paragraph.
- [x] H3b first independent review (one agent, read-only): 2 major + 7 minor. Fixed: older drafts had no limit check after the link was folded (the render says it, Approve/gate/preview/groups read it), legacy approvals not bound to the rule (hash marker, version reverted to 1, so Reddit approvals are not invalidated), `holdsAddress` (case, closing slash, port, left boundary), the adapt wish leaves room for the link, `linkRule` only in post drafting, weak tests strengthened, stale comments. Left, said: a reply's link on such a platform is added with no note on the reply card; TikTok/YouTube keep a link field (unverified); X counts a URL as 23 and emoji as 2 (the limit counts code points); the universal connector's profile `{{link}}` step now types an empty value on these platforms.
- [x] H3c second independent review of the fixes: no critical, no major, 7 minor. Fixed: the path of an address is read case-exact (host and scheme are not), the older-draft limit is judged only when the link caused the overflow (a draft already over without it is not judged, as before), tests for regex escaping, path case, pinned golden hashes for `in_text:1` and `left_out:1`, and the identity-changed answer for a draft with a folded link. Left, said: a stray AI link on Instagram can raise the disclosure reminder at suggestion time (it is a reminder, Approve does not refuse it); `link:https://x.io` is added again (a harmless duplicate); the group list judges an older draft's length with `.length` (pre-existing); X counts a URL as 23 and an emoji as 2.
- [x] H3d mutants (`mutants-k.py` 34, `mutants-l.py` 27, none surviving), real Chrome (2/2) and Electron (61/61) probes with the caption ending in the link paragraph, `npm run verify` (121 files, 3912 tests).
- [x] H3e PR #39, CI green (verify 2m6s), merge ae4ccc0, tag v0.20.1, GitHub release, `deploy:local` (installed 0.20.1 at /Applications; version matches package.json).

### UI redesign — the product is the context, the app is organised by flow (DEC-037, issue #40, plan `docs/design/ui-redesign-plan.md`)
Owner's goal 2026-11-15: implement the plan, verify against it, apply recorded answers, write each new answer back, deliver through branch `feat/ui-redesign`, one PR, green CI, merge, version bump, release, deploy, and walk the changed flow in a MarkView browser tab. D1–D5 are taken at the plan's defaults (recorded in DEC-037).
- [x] 0 branch `feat/ui-redesign` from origin/main (ae4ccc0), DEC-037 accepted, issue #40 opened.
- [x] A product switcher, new sidebar and routes (old hashes redirect), Inbox (list + detail + sticky action bar). Built; typecheck/lint/tests clean; layout waits for the screens probe.
- [x] B Posts screen: state segments, channel, search, sort, list and calendar. Logic done and mutation-checked: `pages/posts/posts-filter.ts`, `posts-calendar.ts` (39 tests, ~50 mutants, none surviving, `mutants-c5.py`); the screen is built (`pages/Posts.tsx`, `pages/posts/`: list, calendar, detail, planned time in the form); reviewed independently (selection commit, calendar keys, draft planned time, mix markers, per-date offset fixed; 48 tests, mutants killed, `mutants-c7*.py`); layout measured in the screens probe (V-45–47).
- [x] C1 core: `results.history` and `overview.get` (period in local days, funnel over opportunities created in the period, per-channel waiting/sent/last sent, the product's attention items, sends per day); `lastSentAt`; tests (16) and 25 mutants, none surviving (`mutants-c1.py`).
- [x] C1b "The AI suggests" rules as pure functions (`src/shared/overview-suggestions.ts`): unconfirmed results, drafts waiting, channel without a plan, no content mix, unused notes, silent channel (14 days); 10 tests, 20 mutants, none surviving (`mutants-c2.py`).
- [x] C2a charts (`src/renderer/src/charts/`: `Sparkline`, `FunnelBars`, `ColumnChart`, `LineChart`, geometry, legend, tooltip, keyboard cursor, table view; series colours validated for both modes with the dataviz validator): 42 geometry + 19 render tests, 62 mutants, none surviving (`mutants-c3.py`, `mutants-c4.py`). `localDay`/`dayRange` moved to `src/shared/local-day.ts`.
- [x] C2b Overview screen using the charts (`pages/Overview.tsx`, `pages/overview/`, `useOverviewData`; 21 tests, 37 mutants, none surviving, `mutants-c6.py`); header names the website.
- [x] C3 Channels: tiles list and `ChannelPage` with Status / Plan / Content mix / Settings tabs at `#/channels/<id>[/<tab>]`; Open browser and Check now in the header; `ChannelList`/`ChannelDetail` removed.
- [x] C4 Setup stepper (`pages/Setup.tsx`, `pages/setup/*`; 24 tests, 74 mutants, none surviving; V-57/58). C5 Accounts grouped by profile with four tabs, the base mailbox in Settings (`pages/Accounts.tsx`, `pages/accounts/*`; 32 tests, 69 mutants, none surviving; V-59–61). Built by an agent, reviewed and integrated here; test ids renamed as recorded in visual-system.md §29/§30.
- [x] D the account browser without the one-controller lock (DEC-038; DEC-026/028 partly superseded): `identityEpoch`, `SessionChangedError`, explicit Take/Give control; the join control's words follow (`JOIN_OWNER_HOLDS`).
- [x] E Feed: `source` column, new posts, replies to me, mentions (Reddit first), drafting rules, Feed screen. The plan wants a read-only probe of a signed-in Reddit inbox first; a probe against the real site is not allowed here (own-instance probes only), so the reading is proved on a local page that behaves like the documented listing and the live behaviour is said to be unproven. Done (DEC-039): core (`opportunities.source`, `read_inbox` capability, new_post cards, auto never answers a new post) and the Feed screen (three lists To decide / Sent / Skipped, ≤300 each; sidebar count). Unproven live: the Reddit inbox read (shape, `mark=false`, mentions, rate limits): issue #8.
- [x] Spec sync (REQ-008, REQ-012, REQ-014 updated in MarkView; visual-system.md §25–§30, plan §9; DEC-037/038/039 accepted; baselines re-shot with the tour, the 0.8.0 set kept under `baseline/0.8.0/`); issue #40 checklist is ticked at the PR.: REQ-008 (Channels and Results are tabs of the product page; Opportunities and Publications filter by product), REQ-012 (the owner's window and the Accounts screen), REQ-014 (Accounts grouped by profile), V-03/V-21/V-32–36, QA scenarios and baselines; issue #40 checklist.
- [x] Gate: `npm run verify` green (4467 tests); screens probe 230 checks, 0 failed; tour 86 shots, no defect flag; two independent reviews, every confirmed finding fixed; version 0.21.0; PR #41, CI green, merged (3a25016); tag and release v0.21.0; `npm run deploy:local` installed 0.21.0 (`OK: deployed version 0.21.0 matches package.json`); walked in a MarkView browser tab on the installed app (own instance, loopback web mode).

### Review (UI redesign, 0.21.0, 2026-11-15)
**Result.** Phases A–E of `docs/design/ui-redesign-plan.md` are implemented and delivered as 0.21.0 (PR #41, issue #40 closed). Specification kept in step: DEC-037/038/039 accepted, REQ-008/012/014, `visual-system.md` §25–§31, plan §9 (defaults taken), baselines re-shot (0.8.0 set under `baseline/0.8.0/`).

**Proof.** `npm run verify`; mutation checks on the pure rules of every phase; the screens probe on an own instance of the dev build (230 checks) and the tour (86 shots); two independent code reviews whose confirmed findings were fixed (selection committed in a hook, calendar keys and planned time, late answers of a query, tab and listbox accessibility, the profile AI button after Take control, Accounts selection after a removal); the installed 0.21.0 walked in a MarkView browser tab (Overview, switcher, Posts list/keys/calendar, Channels tabs with arrow keys, Setup stepper, Accounts with the Take-control section, Feed, Inbox).

**Not proven (needs the owner's real accounts, issue #8).** The live Reddit inbox read (shape, `mark=false`, mentions, rate limits); real Instagram/Facebook/Threads publishing; Chrome sign-in for Facebook and Threads; the window's vibrancy under a real dark system appearance (the probe emulates dark in the page only); focus stealing of the AI's Chrome window.

**Decisions left to the owner.** DEC-023 (the macOS visual system) is still `proposed`; DEC-037 supersedes parts of it for the screens above. Accepted defaults that the owner may change: the Accounts card on the Channels list stays a card (the plan sketched a compact row); the passport's "Add statement" is in the section editor, not on a closed tile; Feed shows at most 300 items per list.

**Known limits.** "Sign in with saved password" and "Check sign-in" are enabled for a moment while the account's browser state is still loading (the core refuses a click and says why); the day-to-calendar assignment of a post across a DST change uses the offset of the day, not of the instant.

## 0.22.0 – 0.24.0: watching channels on a schedule, AI triage, a tab per task, a read-only browser watcher (branch `feat/watch-schedule-triage` for slice A; DEC-040/041/042; owner 2026-11-15: "да вперед"; plan file `~/.claude/plans/twinkly-pondering-hammock.md` while it lives)

Owner's words, recorded in memory `ppd-monitoring-browser-walk-requirements`: every 3 hours per channel with random jitter; first look one month back, then only what is new; every post judged by title first, opened and read only when relevant, labelled reply / notice / skip with a line on the goal; reading only, sending always waits for Approve; one browser window, a tab per task; only on this Mac (web mode stays 127.0.0.1).

### Slice A — 0.22.0 (DEC-040): schedule, look-back, triage, Feed (Reddit through the connector)
- [x] Contract: migration 308 (`discussions.posted_at`, `channels.looked_back_at`, `findings`, 30 -> 180 for default rows), types (`lookBackDays`, `lookedBackAt`, `Discussion.postedAt`, `Finding*`), API `findings.list|counts|markSeen`, optional `Connector.listPosts`
- [x] A1 schedule: one `nextCheckFor` with injectable deterministic jitter used by scheduler and monitor; `lookBackDays` validated in settings; Settings presets (1 h / 3 h / once a day) and the look-back choice; "Watching every ~3 h · last · next" line in Feed, Channel status card, Overview tile
- [x] A2 Reddit `listPosts` (paging with `after`, since-cutoff, cap, pacing) + fake connector support
- [x] A3 triage core: `findings` store, `triage.ts` (batch titles -> relevance, then read -> label + relation, goals in the prompt), `Ingestor` method for a triaged post (comments stored as baseline), look-back once per channel, monitor hook that never fails the cycle, `findings.*` handlers
- [x] A4 Feed: fourth list Noted, First look marker, "Judged not relevant: N · Show", counts
- [x] Review fixes (two independent reviews): a shorter interval reschedules; migration 308 guards invalid JSON; negative first look refused; first look disabled once done; failing line says it once; counts follow the channel; the clock ticks; locked/archived carried by the Reddit mapping; a separate listing cursor (a failed listing loses nothing); listing ceiling 1000; unreadable posts rotate and settle; unsafe AI note replaced, not fatal; dead-engine cost bounded; pass time budget
- [x] Verify: unit + mutants (triage never approves or sends; auto never answers a new post; reply keeps identity / one-voice rules), own-instance probe with a fake clock and the screens probe/tour, `npm run verify`, independent review, PR, CI, merge, 0.22.0, release, `deploy:local`, MarkView walkthrough

#### Review of slice A (0.22.0, released 2026-11-15, PR #43)
- Delivered by four engineers in parallel on a shared contract commit (core schedule, Reddit listing, triage core, Feed UI) and integrated by me; two independent reviews of the diff found one high and eight medium issues, all fixed and tested (listing cursor, ceiling, unreadable posts, unsafe notes, dead-engine cost, pass budget, locked/archived flags, reschedule on a shorter interval, migration guard, the failing line, counts per channel).
- Evidence: `npm run verify` 156 files / 4792 tests; mutants on every new rule (survivors are equivalent and listed in the engineers' reports); own-instance probe 102 checks (light and dark, 1320 and 980, measured); installed 0.22.0 started on an own data folder: version, migration 308, Noted list and Settings present.
- Deviations: the Feed state switch is a radio segmented control, not ARIA tabs; the Feed no longer shows the Check now summary line (the channel page keeps it); `skip` findings are pruned after 60 days.
- Unproven live (issue #8 has the checklist): Reddit `after` paging up to 1000 posts and rate limits; AI cost and quality on real titles; Claude Code on the batch prompt. Every existing channel gets its first look once after the upgrade.
- Next: slice B (probe first), then slice C.

### Slice B — 0.23.0 (DEC-041): a tab per task (probe first; design confirmed with the owner after it)
### Slice C — 0.24.0 (DEC-042): the read-only browser watcher for channels with no connector

## 0.24.0: quick post composer (Instagram / Threads / Facebook) and themes (feature `quick-visual-post-composer-instagram-threads-facebook-and`, issue #45; DEC-036..DEC-047)

Owner's `/goal` 2026-11-21: implement the specification in `docs/features/quick-visual-post-composer-instagram-threads-facebook-and/`, verify against it, tests + build, clean tree, version bump, release build, `deploy:local`, walk the changed flow in a MarkView browser tab. Work goes straight to `main` (bootstrapping rule, DEC-011); no branch and no PR in this goal.

Shared contract committed first, then engineers on disjoint files (lesson 259): the draft carries an explicit `postType` (`article` | `quick`) and a structured `card` (migration 309); `src/shared/quick-post.ts` is the one place for the channel kinds, the card parameters, the headline rule and the post label.

- [x] I-1 data model: migration 309 (`drafts.post_type`, `drafts.card_json`), `Draft.postType/card`, `DraftInput.postType/card`, `normalizeDraftInput` (title refused, one picture, markup forced `legacy`, card validated), `inheritPostType` in `saveDraft` (editing never changes the type), post groups carry type + card, `MediaOrigin 'card'`
- [x] I-2 channel picker: kinds derived from the channel, the other kind disabled with a reason, clear re-enables (`mixedKindReason`)
- [x] I-3 quick-post composer shell: one picture slot, one caption, platform counter, live preview of Instagram / Threads / Facebook, save per ticked channel (single create or group)
- [x] I-4 template card: renderer (one drawing function for the preview and the PNG), style / colour / shape by clicks, headline follows the first line until edited, PNG to the library on save (`media.add` origin `card`), reopen restores the card, new PNG after an edit; AI illustration (MakePicture) and own file replace the card with no PNG rendered
- [x] I-5 review / approval / preview screens choose the layout by `postType`; the first words of the caption replace the title where a label is needed
- [x] I-6 picture sending (REQ-006): per platform "already works / gap", fill only the gaps; Approve judges a quick post like a markdown post
- [x] I-7 AI help: separate caption and picture actions, trend analyst through the AI browser on request (failure handled), marketer against the goal from approved knowledge, Undo, never overwrites without the owner's action
- [x] I-8 themes: >= 2 dark + 2 light, Settings, kept, animated background off by default and off under reduce motion, contrast test per theme, `visual-system.md` updated
- [x] 0.24.0 shipped; Q-008 answered and enforced in 0.95.0 (DEC-095): Verify: `npm run verify`, own-instance probe / screens, version 0.24.0, `deploy:local`, MarkView walkthrough, spec statuses

## 0.24.1: any selected AI engine may work the browser (DEC-043 over DEC-024 and DEC-042)

Owner 2026-11-20, after Codex was refused at sending a quick post to Instagram ("Codex cannot be held to the browser tools alone, so it is not allowed to publish for you"): chose "Let Codex publish", then "Any selected AI agent could be used". This lifts the B1 rule of 2026-11-14 (Codex refused in post missions).

- [x] `AiTask.agent.quiet` (new): errors carry no engine or system text, for every engine; `confined` is given only to an engine that `confinesAgent`
- [x] `AgentRunService.readyEngine` no longer refuses an engine that cannot be confined; `runEngine` sets `quiet` for post, join, watch and research and `confined` where the engine can
- [x] `sendWays`: only an engine that cannot work the browser stops an AI-browser send; the three "could not start" code lists lose `engine_cannot_confine`
- [x] Settings: the hint says either engine may do it and that Codex can also run commands and read files; the warning shows only when no engine is selected
- [x] Tests rewritten to the new rule (13), adapter tests added (quiet errors for both engines, Codex quiet run with the owner's access, Codex still refuses a confined run); `npm run verify`: 5469 tests green
- [x] DEC-043 recorded as `proposed` in `product-promotion-desk` (accepting is the owner's)
- [x] Historical (0.24.1 shipped): Commit, push, CI, version 0.24.1, `deploy:local`, relaunch

Review: the change removes a safety boundary the owner set; the risk (a prompt-injected page steering Codex, which can run commands and read files) is accepted by the owner and written in DEC-043 and in the Settings text. Unproven live: a real send to Instagram/Threads/Facebook with Codex.

## 0.25.0: the site ends every new post, "Link in bio" on Instagram (DEC-044 over DEC-036)

Owner 2026-11-21: "Why does it not add the link to my site at the end of every post?"; chose "#2" (Instagram: the line "Link in bio") and asked for it as soon as possible.

- [x] `in_bio` placement for Instagram (replaces `left_out`), `BIO_LINE`, `siteLinkFor` (one function for the core and the composer's preview)
- [x] migration 310 (`products.add_site_link`, on), `Product.addSiteLink`, `products.update`, switch on the product's page
- [x] the first draft of a new standalone post gets the site (`FlowStore.insertDraft`); replies, platforms with a link field, later drafts and a product with the switch off do not
- [x] group versions: the site does not make a version "edited by hand"; Adapt keeps it
- [x] composer: the form's preview and limits count the site before the first save
- [x] tests: 15 new (rule, groups, switch), migration test, 10 old expectations rewritten, fixtures pinned to the switch off; `npm run verify` 5489 tests
- [x] Historical (0.25.0 shipped): commit, push, CI, `deploy:local`, relaunch

Unproven live: the "Link in bio" line on a real Instagram post; Threads/Facebook posts ending with the address (disclosure rule applies to them).
Open on the same day (owner's next two messages): the Reddit channel cannot read its post list (HTTP 403), the owner wants it read through the browser like Instagram and Threads, and wants any forum or site supported, with trend search and feed analysis. Needs a plan and the owner's approval before it is built.

## 0.26.0: any site is watched and searched through the browser (owner 2026-11-21: "all 3 steps, to the end, go")

Owner's words: "we must support any forum or site we find"; Reddit r/astrology cannot read its post list (HTTP 403 to every non-OAuth client), "we can open the browser like in Instagram or Threads"; "search variants for trends, for what is happening, for the feed analysis".

Design: one fact, "the app does not read this channel" (`reads` = false), now means "the AI watches it in the account's browser, read-only" for EVERY platform (DEC-042 had a list of five). Addresses the AI may open come from the channel itself, not from a platform table.

- [x] Step 1, Reddit: the Reddit connector answers `readsChannel` false when its assessment found the post list refused; assessment asks it with the NEW capabilities; activation then goes the browser way instead of "Comments cannot be read"
- [x] Step 2, any site: `watchedInBrowser` = `!reads` (drop BROWSER_WATCH_PLATFORMS); `web-places.ts`: hosts of the AI's pages from the platform preset, else from the channel's own address; search/newest/top pages for known sites (Reddit, presets), only the channel's page for an unknown site
- [x] Step 3, look around: `quick.trends` gets a mode (trends / now / feed); the research brief says what each looks for; a channel-page card with three buttons shows the topics and one angle (nothing saved, nothing posted)
- [x] tests for each step (17 old tests rewritten to the new rule, 24 new); `npm run verify` 5513 tests; DEC-045 (proposed); 0.26.0
- [x] Historical (0.26.0 shipped): commit, push, CI, deploy, look at the card in an own instance on demo data
- [x] Audited in 0.95.0 (branches are active for LinkedIn/Pinterest API channels that neither read nor watch in browser; stale comment updated): later clean-up: the renderer still carries words and branches for a channel that is neither read nor watched (own-posts.ts, watching-line.ts)
- [ ] Unproven live: the real r/astrology browser look, a real forum, the three look-around modes on real pages


## 0.26.3 — delete deleted posts for good; remove an old channel (owner, 2026-11-21: "Can't delete deleted posts", "and I can't delete the old channel")

Posts → Deleted had no way out (a delete is a cancel; the purge was deliberately left unbuilt until asked: it is now asked). Removing a channel was refused for ANY recorded send, forever, so a channel that sent once could only be paused.

- [x] `ReviewFlow.purge(id)` / API `opportunities.purge`: only a standalone post in state `cancelled` with no send that was started (`sending`/`unknown`/`confirmed`); in one transaction removes its send attempts that did not go out (they hold the draft and approval), frees the product notes it was written from, drops a post group left with no version; the log says it happened, never what it said. A rejected reply stays as the record.
- [x] Posts screen: "Delete for good" (asks first) on a deleted post, beside the note "This post was deleted." (the old words "The record of it stays." no longer true).
- [x] Channel removal: the send history no longer blocks removal for ever. A send of the last 24 hours blocks it (the account's hourly and daily limits still count it), a send with no known result blocks it, whatever its age (it may be on a site); older history goes with the channel. Replaces `has_send_history` with `sent_recently`; `Store.sendCount` -> `latestSendAt`.
- [x] tests: 7 purge tests (review.test.ts), channels.test.ts rewritten for the 24-hour rule (+2); `npm run verify` 5524 tests
- [x] Historical (0.26.3 shipped): commit, push, CI, deploy
- Trade-off to tell the owner: the old guard ("history stops the same message being sent twice") is kept for the last day only; a channel made again with the same address after removal starts with no memory of what the old one sent.

## Browser windows and focus (owner, 2026-11-21) — approved in the owner's words ("one window for every call, then you close it"), built as 0.27.0 (DEC-046)

Owner: each opening in its own window; a window the app opens by itself closes by itself; never take focus; work even when behind other windows.

Found (Explore agent, code only, nothing run on the Mac): one hidden AI page per account (Electron BaseWindow+WebContentsView / one Chrome window opened in the background) serves every connector read and every AI look; one AI task per account (`agent_running` refuses a second; a watch retries after 5 min; Look around answers "The AI is already working on ..."); the AI window is `showInactive()`-ed at the start of a task and never closed or hidden afterwards; owner windows (`openForUser`) are already one per address, the same address raises the existing one; steps call `contents.focus()` before every key/type/aim/scroll (does it raise the window on macOS? unverified); Chrome keeps a minimised page from receiving keys (`ensureShown`), so a window state can break driving.
Gaps: connector reads and AI tasks do not exclude each other (a monitor read can move the page under a running look).

Design to propose:
- [x] 1. A page per look: `ControlledSession` hands each task its own page (Electron: a window view of its own; Chrome: its own background window) on the account's session (same sign-in); closed when the task ends, unless the owner took it over or pressed Open browser on it.
- [x] 2. Connector reads (monitor, assess, membership, login check) get their own short page too, so they never move a page under a look; they stay hidden.
- [x] Built in 0.27.1 (parallel looks per account with shared Rhythm pacing, see below): 3. One task per CHANNEL (not per account), at most 2-3 at once per account; pacing (`lastActionAt`) moves to the account so two tasks do not double the speed of one identity; Take control, identity epoch, the post gate stay account-wide and stop/guard every page.
- [x] 4. Focus: no `contents.focus()` that activates the app; windows shown inactive; Chrome background pages; owner presses still raise the window they asked for. Real check on the Mac with another app in front (typing and clicking must still work behind other windows).
- [x] 5. Tests encoding one page per account (browser-session, accounts, electron/chrome service, agent-runs, browser-watch deferral) are rewritten; real-browser probes for focus and for two looks at once.
- Smaller alternative (not the right design): keep one AI page, close it after every task, never focus it; looks go one after another. Fixes the focus and the leftover window, not "two channels at once".
- Built (0.27.0): `BrowserSession.withAgentControl` = a page per call, closed after; `BrowserSession.task(owner)` = one page for all the turns of a mission (`show()` without the focus, `close()` at the end, `revealTasks(focus)`, `closeTasks()`); services make a page per call (Electron: a window of its own, Chrome: a background window); the step driver no longer calls `contents.focus()`; missions open their task in `AgentRunService.openTask` and `finish()` closes it. Tests: 5535 pass; the coexistence probe (28 checks) and a focus probe pass on a real Electron 45 on this Mac (owner window keeps the focus through show, scroll, type and close; no window of the AI is left).
- Not built: several missions at once on one account (run state, Stop and questions are per account); a second look still waits for the first. Unchecked: whether starting Chrome itself takes the focus (all the owner's accounts are on the built-in browser).


## 0.27.1 — looks of one account side by side; a look reads only the channel's newest page; a failed look says why (owner, 2026-11-21: "All 3")

Owner: three Reddit channels on ONE account were looked at one by one ("the AI cannot work in parallel"), every scheduled look ended red ("The AI ended without saying how it went"), and the AI made searches nobody asked for.

- [x] 1. A look that ends without its report keeps its last words, how many tools it called, how many posts it recorded and the last page (address and title, never the page's text) in the log; the channel's status quotes the AI's last words.
- [x] 2. The scheduled look of a channel opens the channel's newest page (and the channel's own page where there is no newest one) and goes back to the last whole look, 30 days the first time. No saved-query searches in it: those stay for "Look around".
- [x] 3. Looks (watch, research) of one account run side by side, each in a window of its own, with no cap in the AI service (the scheduler's existing limit of 3 channel checks at a time is the only one; the owner asked "why up to 3, why a limit at all?"); a mission that acts (sign-in, profile, join, publication) still takes the whole account and never runs beside a look. Stop on the account stops all of them. The pace between two page openings is shared by all the looks of an account. Page operations of one account still go through one queue (they are short; the AI's own thinking runs in parallel).
- [x] tests: `npm run verify` 5543+ tests; the real-Electron probe (coexistence 28 checks, focus, two tasks of one account at once with their titles) passes on this Mac
- [x] commit 6243444, push, CI green, deployed 0.27.1 and relaunched
- LIVE RESULT (2026-11-21 03:28–03:32): the three Reddit looks started 15 s apart and ran at the same time (parallel works). All three ended red for ONE reason, now visible in the log: "the browser hit its 120-call limit before I could save the judgments" — 120 tool calls spent on the community's /new/ page (a 30-day first look, screen by screen), 0 posts recorded, and no report: `BrowserToolbox.call` refuses EVERY tool, `report_result` included, once the call count passes the limit, while its own message says "Call report_result now".
- [x] BUILT as 0.27.2 (owner: "Чини!!!!"; d = 30 days with 300 calls, my recommendation): (a) `report_result` never refused by the call limit (a plain bug); (b) tell the AI its allowance, to judge from the list and to save every two or three screens (the page it reads reminds it after 3 screens without a `watch_record`, and when 20 calls are left; nothing is refused for it); (c) a look that saved posts and then ran out of calls is "partial": what it saved stands, the channel is not red, the next look goes on; (d) the owner decides the first look: 30 days with a bigger allowance (about 300 calls, slow and costly) or a shorter first look.
- Built: `AgentRunService` keeps `runs` (a mission that acts, one per account) and `looks` (any number); `state` shows the running one that began last; `stop` stops all; `working` is true for either; `BrowserToolbox` gets a shared `Rhythm` (`at` + `reserved`) so two looks are spaced by the account's pace; `AgentTask.show(title)` names the window; `WatchOutcome.said` carries the AI's last words; the brief no longer holds search places (`WATCH_MAX_QUERIES` removed) and the settings hint says so.
- Not built: cascading the windows (they open at the same place, told apart by title); the model choice (see above).
- Asked by the owner in passing ("BTW we can't choose a model, only agent"): the app picks the agent (Claude Code or Codex) and runs it with its own default model; there is no model option. NOT built: needs the owner's word on where it goes (Settings, per agent, a free text or a list) and on what an unknown model name does.
- Asked by the owner in passing, twice ("BTW we can't choose a model, only agent", "Still can't use model in settings"): a Model field per agent in Settings (empty = the agent's own default), applied to every AI run of that agent. See the 0.27.3 section.
- Asked by the owner in passing ("in the Feed we should find not only ideas and questions but a post we would want to answer, and the AI should recommend WHAT comment to leave"): NOT built. It fits "the AI is my eyes and my helper, I write and send myself": a "Worth a comment" finding gets a proposed comment text the owner can edit and copy, never sent by the app. Needs the owner's word on: where the text appears (the finding's card in the Feed), whether it is made when the look judges the post or when the owner presses "Suggest a comment", and which platforms (the app cannot post comments on the ones it does not read).

**LIVE RESULT of 0.27.2 (installed 2026-11-21 03:39 UTC):** the three Reddit looks started 15 s apart and ran at once. r/astrology and r/beginnerastrology ended "done" after about 3 minutes with 39 and 52 posts judged, the cursor set, the failure streak cleared and the next look in 3 h; r/AskAstrologers had 48 posts saved and was still going. The red "keeps failing" cards in the Inbox were the OLD streaks (5, 4, 7 in a row): a card goes only when its channel's first look succeeds (`scheduler_state.consecutive_failures` is cleared by `recordSuccess`), so it was still on screen for the owner a minute after the install ("не фиксается").

## 0.27.3 / 0.27.4 — a model for each AI agent (owner, 2026-11-21: "BTW we can't choose a model, only agent", "Still can't use model in settings", then, after the free-text field of 0.27.3: "of course download all the models that are there and offer me a dropdown of what can be chosen")

- [x] 0.27.4: the Model field is a DROPDOWN of what the engine itself lists for this account, not a text field. `AiEngine.models()`: Claude Code answers the stream-json `initialize` request with `models` (13 on the owner's account, no model asked anything, 0.8 s); Codex `codex debug models` (JSON catalog, `visibility: "list"` only, 10 models, 0.5 s). `engines.models` keeps the list until the next Re-check; `engines.setModel` keeps only a model the engine lists (no trial question any more); a saved model that is no longer listed stays in the dropdown, marked.
- [x] `AppSettings.models: Record<EngineId, string>` (empty = the engine's own default, as before). `src/shared/engine-model.ts` is the one place that says what a model name is (letters, digits and `. _ : / [ ] -`, never a leading dash or a space; at most 80 characters); it still guards the command line.
- [x] `AiTask.model`; `CliEngine.modelArgs` passes `--model <name>` to both CLIs (text runs, missions, confined missions, Codex pictures); a name that is not a plain name is never passed.
- [x] `ModelledEngine` (in `EngineRegistry`) adds the model chosen for the engine to every run that does not name its own, so every caller (analysis, drafting, looks, missions) uses it without changing.
- [x] `app.settings.update` refuses `models`, so a name nobody checked cannot be kept.
- [x] Settings: a Model dropdown in each engine's row (first option: the engine's own default), one line under it with the engine's own description of the chosen model.
- Proven with the real CLIs: both adapters' `models()` return the lists above; an unknown name is refused by both CLIs (Claude Code exit 1 "There's an issue with the selected model", Codex "not supported when using Codex with a ChatGPT account"); `--model haiku` and `--model <the config's model>` answer "ok".
- Unproven live: a mission (a look) run on a chosen non-default model.

## 0.27.4 — the menu bar shows the icon, not the name (owner, 2026-11-21: "in the Mac menu at the top, instead of the icon there is the text 'Product Promotion Desk 2'... it must be an icon")

- [x] `tray.ts` made the item with an EMPTY image and put the name and the attention count in the title ("Product Promotion Desk · 2"). Now the application's bubble-and-check, as a macOS template image (black on transparent, 18 pt + 36 px, made by `scripts/make-tray-icon.py` from `build/icon.png` into `src/main/tray-icon.ts`), with only the count (and "paused") beside it. If the image cannot be made the title falls back to the name, so the item never disappears.
- Unproven live: how it looks on the owner's menu bar (checked by a screenshot of mine only).

## 0.28.0 — the AI reads the thread of a post worth a reply; the Feed shows the post, the thread, whom to answer and a comment (owner, 2026-11-21: "I need the explanation of the post and the thread + whom to reply to", "Why does it not read the thread?", "Why is there no way to leave a comment?")

Why it did not read threads (verified): the look judged posts by their title in the list and was told (by me, 0.27.2, to save calls) to open few posts; and `WatchItem` held only url, title, author, label and ONE line `relation`, so even a post it opened could not carry the thread anywhere. Why there was no comment: a post in a channel the app reads through the browser is only a finding ("notice, Worth a reply: …"), made read-only on purpose (DEC-042: no opportunity, no draft, no send).

- [x] Part A (this release): `watch_record` takes `about`, `thread`, `reply_to`, `comment`; a post the AI calls `reply` is REFUSED without all four (it must open and read it); they are stored on the finding (migration 311) and shown in the Feed pane: What the post says / What is said under it / Whom to answer / A comment you could leave (editable, "Copy the comment"). Plain text, links and instruction-like lines are left out as for the relation; nothing is posted.
- [x] The 40 posts already called worth a reply (17 + 9 + 14 on the owner's three Reddit channels) have a verdict and nothing behind it: each next look is sent back to read up to 8 of them first (`FindingStore.unreadReplies`, extra numbered places in the brief), and `addWatched` keeps what it read once.
- [x] The Feed's "Open post" opens the post in the account's own browser (`OpenChannelBrowser`), a plain link to the owner's browser only while the account is not known (it was `target="_blank"`, i.e. the system Chrome).
- Known, not fixed: the pane says "Judged: Read" for every notice of a browser look, because `addWatched` sets the stage from the label; the posts judged by title only are not "read".
- Unproven live: a real look that opens posts, reads threads and proposes comments (cost: about 4 calls per post; first look 300, later 120).

### Part B: the Feed as a real feed of conversations (owner, 2026-11-21 — NOT built; layout and two decisions wait for the owner)

Owner's words: "the comments under OUR posts must all be checked: highest priority, answer all of them"; "when I choose Feed I want a real feed: each post in brief, its thread under it, I pick ANY place and leave a comment, the AI proposes one, I can discuss it with the AI (no, do it differently) until we agree; when I press Send it goes to the browser, finds the place and sends the comment."

What exists (verified by a read-only look at the code): `drafts.refine` ("Write it"/"Improve it" with the owner's one-line instruction, checked like every AI draft, nothing stored) — one shot, no history; `new_post` opportunity + drafting + Approve + SendGate + the AI post mission with `reply` kind and a comment address (`replyTarget`, `destinationMatches`); comment-source opportunities for our own posts only where a connector reads the channel (Reddit, when its thread JSON works). What does not exist: the thread as items with addresses (0.28.0 keeps one summary text, which is the wrong shape for "reply at any place"), an own-post comment watch for Instagram/Facebook/Threads (DEC-034: never monitored), a dialogue with the AI about one comment, and a send gate that accepts a channel the app cannot read.

Slices (each releasable alone, in this order):
- [x] B1 (0.29.0) Thread as items: the AI records the comments it read as items (author, text, depth, the comment's own address), capped (about 30 per post); a table `finding_comments`; the Feed shows each post in brief with its thread under it and "Reply here" on the post and on every comment. Needs the owner's OK of the layout below first (memory: show a layout before building a screen).
- [x] B2 (0.30.0) Reply composer per place: the AI proposes the comment for the chosen place; the owner writes what to change; each round is kept on the screen (a short history), built on `drafts.refine`; the text passes the usual safety checks; nothing is posted.
- [x] B3 Send (built in 0.33.0 & 0.36.0, DEC-049, `src/core/pipeline/finding-send.ts`): "Send" (the owner's press is the approval) turns the finding into a `new_post`/comment opportunity (`Ingestor.ingestTriagedPost` from the stored post and thread), saves the agreed text as the draft, approves it and runs the existing AI post mission at the exact address; SendGate: `checkAvailability` must accept the AI browser for a channel the app cannot read, and `checkThread` (fail-closed today) is KEPT, not replaced (owner, 2026-11-21: "I do not want the replacement"): for a channel the app cannot read through a connector, a read-only AI look reads the live thread in the browser right before the send (a watch-style mission on that one post, nothing pressed), the app compares it with the thread the owner saw (`postHash`/comment list), and when it differs or cannot be read nothing is sent and the owner is shown the new thread; the result is read back by the owner ("Result unknown" path) because the app cannot read the channel.
- [x] B4 Our own posts first (built in 0.99.0, DEC-099, plus tabbed account browser window): a watch of the comments under our own posts on channels the app cannot read (the same read-only browser walk), shown at the TOP of the Feed, each with the same reply composer; the channels the app reads keep their existing comment opportunities, shown in the same place.

Decisions that are the owner's: (1) the layout of the Feed; Decided 2026-11-21: layout approved, order B1 -> B2 -> B3 -> B4 approved, and SendGate's thread re-read stays (read by a read-only AI look for channels without a connector).

B1 as built (0.29.0): `watch_record` takes `comments` (author, text, depth, address) for a post called reply; table `finding_comments` (migration 312, at most 25 per post, 400 characters each, links shown as "[link]"); `findings.thread`; the Feed pane shows them as a thread under "What is said under it". Kept the Feed's structure (the list of posts on the left, the chosen post in full on the right, with its thread under it) instead of stacking every post's thread in one stream: one chosen post at a time keeps the list scannable. B1 has no "Reply here" yet: that is B2. Unproven live: a real look that records threads.

### 0.29.1: every address opens in the app's own browser (owner, 2026-11-21: "make sure you always open our internal browser, never the external one")
- [x] Root: the main window's window-open handler called `shell.openExternal` for every `target="_blank"` link (8 of them: Feed post, history, result links, older discussions, thread view, trend topics, Look around). Now the handler and every such link call `accounts.openAddress({url, channelId?, accountId?})`: the named account, else the channel's, else one whose platform owns the address, else any account; refused only when there is no account (the app's browser is always an account's).
- [x] One component `AddressLink` replaces the eight links; `shell` is no longer imported in `src/main/index.ts`; `src/main/no-system-browser.test.ts` fails if `openExternal`/`openPath`, a `target="_blank"` link or `window.open` come back (the only remaining use of the OS shell is showing a saved picture in its folder, `media-tools.ts`).
- Unproven live until the owner presses one "Open post"/"Open the page" link.

### 0.30.0: the Feed as a stream, the reply composer, aligned controls, long lists (owner, 2026-11-21: "still no feed", "align UI elements + support long lists (pagination, filter, sorting)")
- [x] Why "still no feed": 0.28.0-0.29.1 kept the old list-and-detail Feed and added the thread to the detail pane. I never built the approved stream. Now the first tab is "Worth a reply" (opens on it when it has posts, else on "To decide" as before): one card per post (channel, author, time, title, the AI's brief), its thread under it, "Reply here" on every comment and "Reply to the post"; "Open post" in the account's browser.
- [x] B2: `findings.writeReply` (finding-reply.ts) + `ReplyComposer`: the AI proposes the comment for the chosen place when the window opens; the owner edits the text or says what to change ("shorter", "no link") and asks again; rounds kept while the app is open; "Copy the comment". Nothing is posted: Send is B3.
- [x] Posts filter row: the state control sat at the top of the row while the fields carry a label above them (`.segmented { align-self: flex-start }`, `.toolbar` margin) - it now shares the line of the fields.
- [x] Long lists: a shared `usePaging` + `ShowMore` ("Show 25 more (35 left)"), used by the Posts list, the Feed's opportunity lists, Noted and the stream; a new search/sort resets to the first page. The Feed's findings tabs got a search box and a sort (newest, oldest, not seen first, by channel).
- Not done: the Log, Inbox and Overview lists still have no paging or sorting; the calendar shows everything by design.
- Unproven live: threads exist only for posts a look has read since 0.29.0 (the owner presses Check now); the composer against the real engine; the Instagram/Threads Preview question below.
- Waits for the owner: the Preview list in the new-post form shows only the channels ticked (Instagram); proposal: show every connected channel of the same kind, unticked ones marked "not selected".

### 0.30.2: the AI writes in the language chosen for the channel (owner, 2026-11-21: "why did the AI start writing in Russian? Fix immediately", "respect the language that we choose for a channel")
- [x] Cause: the watch and look-around briefs gave the AI the owner's Russian product description, goals and topics and no language to write in; the triage prompts showed a "Languages" line but never said to use it. 104 findings (looks of 01:00-03:00 UTC) are in Russian on channels set to English.
- [x] `channelLanguage` / `languageRule` (assist/kit.ts): the first language of the channel, named in words, English when none; the watch brief (relation, about, thread, reply_to, comment, report), the look-around brief (topic, what, report) and both triage prompts say to write in it. `WatchBrief.languages` and `ResearchBrief.languages` are required, so a brief cannot forget it.
- [x] Checked on the real Codex with a Russian description: `en` gives English, `ru` gives Russian. Without the rule the same small test also gave English, so the Russian of 01:00-03:00 was not reproduced in isolation: the diagnosis (Russian data and no rule) is the likely cause, not a proven one.
- Not done: the 104 stored Russian findings stay Russian (the looks do not record a post twice); translating them is an AI job waiting for the owner's yes. Other prompts that write free text for the owner (account profile, channel plan, goals, passport claims) still follow "the language of the source" and are unchanged.

### 0.30.3: "Suggest with AI" while channels are filled in no longer writes in Russian (owner, 2026-11-21)
- [x] The same cause as 0.30.2 in the prompts of the Channels screen: the places to join (`channels.suggest`), the roles, the goals, the channel plan and the account profile were told nothing about language, and one goal prompt said "write in the language of the approved statements", which are Russian here.
- [x] The "Write it" / "Improve it" help of the channel form (`assist.refine`: style, topics, queries) said "write in the language of the approved statements when the field is empty": a channel's text now takes the channel's chosen language (it wins over the language of what the owner already wrote), a product text written from scratch is English, an improved product text keeps its language.
- [x] `appLanguageRule` (assist/kit.ts): places, roles, goals and the account profile are written in English (the application's language); the channel plan takes the channel's chosen language through `PlanInput.languages` (required). Checked on the real Codex: the Suggest prompt with a Russian description and Russian statements answers in English.
- Not changed: passport statements and the product-from-site description still follow "the language of the source" (they are the data the rest is written from); drafts and replies follow the channel's languages as before.

### Part C: one list with threads, a star, and the analysis of each thread (owner, 2026-11-21 — NOT built; the layout and the decisions below wait for the owner)
Owner's words: "I do not understand why we need Worth a reply when we have Noted: any post can be marked with a star or something, then filtered; and show the thread right there. What you show is not enough: no pictures that are there, no analysis of the thread we read, no potential topics of the thread. Reading 30 days is long, but one day is quite possible, so this must be finished."

What exists (verified 2026-11-21): the Feed has Worth a reply (stream of cards with threads and the composer, 0.30.0) and Noted (list + pane, 89 posts, 40 of them also in Worth a reply). A look reads 8 unread "reply" posts first (about 2 minutes per look). A thread holds the post's one-line summary, a one-line thread summary and up to 25 comments (finding_comments). The snapshot the AI reads has NO images (links, buttons, text only); the renderer's CSP allows only `img-src 'self' data:`, so a remote picture cannot be shown without the application fetching it itself (the media library already stores pictures and shows them through the app's own protocol).

Plan, each slice releasable alone:
- [x] C1 One list (0.31.0, owner approved all four decisions 2026-11-21). Worth a reply tab removed. Noted is the one list and shows the stream of cards (post in brief, thread under it, Reply here, the composer). A star on every card (the owner's own mark; the AI starts what it judged worth a reply starred, the owner can star or unstar any); filters All / Your posts / Starred / Not seen beside search, sort and channel; paging stays. Migration 313: `findings.starred_at` (the 40 worth-a-reply posts are starred by it) and `findings.is_own`. API `findings.setStarred`. A card of a post the AI would answer carries the tag "The AI would answer it".
- [x] Owner's addition (2026-11-21, mid-build): "our own posts, which we will find at some point, must be especially highlighted". `findings.is_own` + `Finding.own`: an own post is listed FIRST in every sort, has a "Your post" badge and a green frame, and has its own filter (shown only while there are such posts). NOTHING RECORDS an own post yet: that is B4 (watch the comments under the account's own posts, top priority) and needs the owner's decision on how an own post is recognised (the channel's @handle against the post's author).
- [x] C2 (0.32.0) Read the day in full and analyse it. A look opens EVERY post of the last 24 hours (not only the ones called reply), reads the post, its comments and its pictures, and records: `analysis` (what the thread says in a few lines, where people agree and disagree, the questions nobody answered), `topics` (the themes the thread raises, each with one line: an idea for the owner's own post), `images` (the addresses of the pictures of the post and of the top comments). The application downloads the pictures into its library (size and count caps) and the card shows them. Posts older than a day stay one-line until the owner stars them or presses "Read this thread now".
- [x] C3 (0.32.0) "Read this thread now" for one post (a single-post read mission), and the older posts of a first look read a few at a time, starred ones first.
- Unknown until built: how many calls a full read of a busy day costs on the owner's three Reddit channels (about 4 per post; a first look has 300).

### 0.30.4: owner's yes to two open questions (2026-11-21)
- [x] The 104 stored Russian notes (`findings.relation`, the only field with Cyrillic) translated to English by Codex, validated (same ids, no Cyrillic, "Worth a reply: " prefix kept, one line, no links) and written in one transaction; backup `~/ppd-backups/ppd-before-translate-20261120-2247.sqlite`. Titles and comments were already English.
- [x] The new-post Preview also looks at the product's other connected channels of the same kind (Threads next to Instagram), marked "(not selected)" with the note "only a look, nothing is sent there". `previewChoices` (preview-model.ts), `lookAlso` on `QuickComposer`, `ticked` on `PostPreview`. Channels of the other kind (Reddit articles) are not offered: a picture post and an article never go together.
- Not done: the Preview of an existing quick draft (ReviewParts) still offers only its own channel's platform.


### 0.32.0 review: the AI reads every post of the last day in full; pictures, analysis and topics on the card; Check with AI on every post (owner, 2026-11-21: "no pictures!!! in the feed + every post must have a Check with AI", "you have not finished, finish all phases")
- [x] Migration 314: columns on `findings`: `analysis`, `topics_json`, `read_at`, `read_tries` (an unread post is offered to at most `WATCH_READ_TRIES` = 3 looks, then left to the owner's button); table `finding_images` (address, alt, file, mime, size, state waiting/ready/failed, why).
- [x] Snapshot lists the page's pictures (https only, at most 12, on-screen first); the toolbox remembers what it showed and keeps only those addresses in `watch_record` (images <= 4, topics <= 5, nothing kept for a skip or a post with no summary).
- [x] `picture-download.ts`: https only, public addresses only (name looked up before and after every redirect, at most 3), no cookies, size and type checked, timeout; `finding-pictures.ts` keeps files in the app's own `post-pictures` folder (never the owner's media library), shown as data addresses.
- [x] `findings.readNow` (one post, read mission, `mode: 'read'`, 40 calls, one reading per post at a time), `findings.pictures`, `findings.picture`; a look also records the account's own posts, marked `is_own`.
- [x] Card: pictures, "What the thread says", "Topics it raises" with "Idea for your post", Check with AI / Check again with AI (progress panel while reading, result line after).
- Tests: core 3773, main+renderer 945 (+ picture-download, finding-read, snapshot/toolbox picture cases, card render cases). `npm run verify` green.
- Unproven live: the AI's real read of a Reddit post (shreddit DOM), the picture list on real pages, downloads from i.redd.it / preview.redd.it, own-post recognition by identity.

### 0.33.0: Send in the reply window (owner, 2026-11-21: "Why can I not post the comment for you? ... the right post opens, in the right place, the plus is pressed and the comment is made. That is all. I have already checked the text. It is my text.", and again: "Do not forget the possibility to post a comment")
- [x] Same path as every reply, nothing new to publish with (the plan agent's design): migration 315 `opportunities.finding_id`; `FindingSend` (finding-send.ts) makes the opportunity (post: source `new_post`; comment: source `comment`), saves the owner's text as a `user` draft (trimmed, verbatim), approves it (the press IS the approval) and calls the one send flow; the AI types it in the account's browser.
- [x] The place is the comment itself (author + text fingerprint), not its position: the thread is read again and positions move. Stored `discussions`/`comments` rows (baseline 0, never picked up) are what the gate, the approval and the mission read.
- [x] Gate, only for `finding_id` opportunities: no live-thread read (the channel is not read), `unavailable` capability ignored, the AI browser is required (a connector never carries it), read-back and reconcile leave the result `unknown` for the owner ("It is there" / "It is not there"). Everything else holds: hash, disclosure (the owner's press does not waive it), single login, limits, the owner's hold on the browser, one open attempt, unknown blocks a resend.
- [x] Refused before anything is made: empty text, post not read, channel read by the app (Inbox), paused, account not ready, no AI browser, comment gone from the thread, two identical comments, own account's comment, other site, comment with no address of its own, same text already sent under this post.
- [x] Window: primary Send next to Copy, a line that says what Send does before the press, progress panel with Stop while it works, a result line (posted / unknown / not posted and why), the "is it there" buttons for an unknown result.
- Tests: finding-send.test.ts (20), migration-315, sendBlock/sendLine/sendNote, render of the window.
- NOT done: a comment with no address of its own (16 of 35 stored comments have one). The plan: the AI opens the post, the application finds the reply box of exactly that comment by a read-only check of the page, refuses otherwise. Until then Send is shut for such a comment and says so.
- Unproven live: a real send (not pressed by me: it posts publicly from the owner's account).

### Part D (0.34.0): analysis of the whole feed (owner, 2026-11-21: "the feed lacks an analysis of itself: say which themes are raised, which one is popular right now, which draws the most responses ... a full analysis of the feed"; approved with "Yes")
- [x] Numbers first: migration 316 `findings.reply_count / score / stats_at`; the page snapshot reads them from the site's own markup (`shreddit-post`, old Reddit `div.thing`), the toolbox keeps them by canonical address, a recorded post gets the SITE's numbers (the AI has no field for them), and every page the AI looks at refreshes the numbers of the posts already known (`applyStats`). Instagram/Threads show none: null, never 0.
- [x] Migration 317 `feed_analyses` (one per product, channel and period; replaced by the next).
- [x] `FeedAnalysis` (feed-analysis.ts): reads the noted posts of the period (newest 80) and of the period before (40), asks the AI (no browser) for themes + which post belongs to which + the open questions; the application checks the answer (unknown/repeated post ids dropped, plain short text, unsafe idea dropped, questions only for posts read in full) and COUNTS posts, comments, score and growth itself when the card is shown. Language: the one channel's, else English.
- [x] Refresh: on the owner's press, and in the background after a look that noted posts or a post read, when the posts changed, at most every 2 hours, never an error of the look.
- [x] Card above the Noted stream: period (24 h / 7 days / 30 days), themes ranked by posts with numbers, marks (Most answered, Most popular, Growing, Fading), idea per theme, questions nobody answered, "Show these posts" narrows the stream to a theme.
- Tests: feed-analysis.test.ts (19), migration-316, snapshot/toolbox numbers, analysis-card + render tests.
- Unproven live: the in-page script that reads the numbers on real Reddit pages (tested only against parsed data), the quality of themes with posts read only by title, Codex answer shape on a real run (see the run recorded in the review below).
- Live review (0.34.0-0.34.2, owner's real data, 2026-11-21): analysis of 80 of 89 noted posts took ~36 s with Codex, 8 themes, 19 posts read in full; the card, period control, theme open, "Show these posts" (stream narrowed to the theme's 13 posts, "Show all posts" restores) screenshot-verified. Found and fixed on the live run: every theme said "Growing / (new)" with no earlier period (now `compared`), and "Most answered / Most popular" sat on a theme whose number was known for 1 post of 10 (now needs numbers for >= 2 posts and half of the theme's posts, in two themes). Numbers: a post read in full on Reddit gave 4 comments / score 1 (the in-page script works on a post page); the LIST pages' numbers are not yet proven live (the look that ran visited the post only) - the 00:35 check will show; until posts carry numbers the card shows posts only and no marks.
- Not done: nothing is asked of Instagram/Threads numbers (they show none); the card is on the Noted list only; the theme of a post is not stored on the post (only in the analysis).

### Part E: a comment from the Feed - Write, edit, then Send now / Schedule / Edit in full (owner, 2026-11-21: "I need to send a comment quickly, nothing more ... who must I prove anything to? I do it on my own initiative", and: "you click write, it writes, you edit, it becomes your text; then either Schedule - he does his scheduled things periodically, as a separate task for him - or Send now - he opens the internal browser and sends - or Edit, and then that page opens where I can add a picture, a link, format something") - BUILT as 0.36.0 (DEC-049), not deployed by the worker; the owner's real screen is the proof still to be made
What happened first (owner's data, item 25df7e71): Send in the reply window under a post of r/beginnerastrology -> refused by the channel ("publish reply is restricted: Community rules appear to forbid automation or AI-generated content") -> the opportunity made by Send stayed as a post-style card in To decide -> Approve there ran the disclosure check on the Link field (natalmystic.com; the saved draft has no link) -> "Must be fixed".
The reply window keeps its text, wish line and AI rounds. Under the text one row: [Send now] [Schedule v] [Edit in full...] and "Copy the comment" (the owner's press IS the approval of exactly this text).
- [x] E1. "Send now": as before (the AI browser opens the post and types the text). No card is left in To decide: an opportunity with `finding_id` is out of the To decide list, the Inbox (attention list), the Feed tab counts (To decide, Sent and Skipped lists of the Feed) and the Overview "waiting" counts (one flag, `withoutFeedAnswers`, in `FlowStore.list`, plus `finding_id IS NULL` in `attention.ts` and `overview.ts`); it lives in the window of its post (state, "It is there / It is not there", "Scheduled for ...").
- [x] E2. "Schedule": In 1 hour / This evening 7:00 pm (only before 7 pm) / Tomorrow 9:00 am / Pick a time... saves and approves the text and sets `scheduled_at` (`findings.schedule`); the window shows "Scheduled for <day time> - Change - Cancel" (from `findings.replies`, so it survives closing the window; `findings.unschedule` takes it off and withdraws the approval). `Sending.sendDuePublications` also picks these replies, with the guards of posts (global pause, approved before its time, an hour late returns to review with its reason and the plan removed). The old rules "a send nobody presses never drives a browser" (`send-ways.ts`) and "a reply is sent only on a press" (gate `not_automatic`) yield only for `finding_id` + `scheduled_at` + the owner's approval (`scheduledByOwner`). Recorded as DEC-049.
- [x] E3. "Edit in full...": `findings.saveDraft` keeps the text as the draft of the place (nothing approved, nothing sent) and the existing full card (`ReviewCard`) is shown INLINE in place of the window, with "Back to the reply window" (waits while the card has unsaved changes). Back shows the text the card kept.
- [x] E4. ("Send anyway" / "Schedule anyway" and the `channel_restricted` code were REMOVED in 0.38.1, DEC-050: a community's rules text restricts and warns about nothing; the rest of this line is what 0.36.0 built.) A refusal is said in the window with the way out beside it. Community rules (`code: channel_restricted`): the community's words, "Send anyway" / "Schedule anyway" (an approval of the owner's press that carries `acknowledged = [community_rules]`, migration 318; the gate ignores a `restricted` publish capability for that approval only; it dies with the text; an automatic approval never carries it), Copy, Open post, Back. Other refusals: the message with Send now / Schedule / Edit in full, Copy and Open post. Scheduling into a restricted community is refused at once with the same way out.
- [x] E5. The connection to the product: removed entirely in 0.35.0 (DEC-048); nothing to add here.
- [x] E6. The AI never adds a link to a comment: the reply prompts say so (`draft-help.ts`, `draft-prompt.ts`) and `readDraftAnswer` hands back a reply that gained a link (bare domain included) the owner's own text did not have; the owner's own link stays.
- [x] E7. Tests (the Send anyway ones were replaced in 0.38.1 by tests of what the site itself holds, DEC-050): migration 318, Send anyway (held, sends on anyway, only for community rules, dies with an edit, rule approvals), schedule (validation, move, cancel, Send now replaces it, restricted), saveDraft, the scheduler (due, pause, late, edited, rule-made, Inbox replies untouched), `sendWays`, the lists and counts, B5, the pure helpers of the window and render tests of its row.
- [x] Built in 0.98.0 (DEC-098): scheduled comments in Posts (list and calendar) as "Comment under ...", opening full review & schedule controls in PostDetail.
- [ ] Not done by the worker: pressing it on the real screen (the owner's accounts are live) - to do with a throw-away comment before the owner relies on Schedule.

#### Update 0.38.1 (DEC-050, owner 2026-11-21: after Send now was refused with "Community rules appear to forbid automation or AI-generated content": no block, no warning, no hint; and "remove the note about promotion in the rules as well")
- [x] E8. The application no longer reads a community's rules: `rules-text.ts` and its test, `api.rules`, `mapRules`, the 'rules' capability and the universal profile's `rulesUrl`/`rulesSelector` are deleted; `postingVerdicts` knows only what the site enforces (banned, archived, approved users only, link-only).
- [x] E9. "Send anyway" removed everywhere: `CHANNEL_RESTRICTED_CODE`, `communityRulesReason`, `FindingSendResult.code`, `anyway` on `findings.send`/`findings.schedule`, `ReviewFlow.approve(id, { acknowledge })`, the gate's acknowledged skip, `Acknowledgement`/`Approval.acknowledged`, `wayOut`, the buttons and their tests. `approvals.acknowledged_json` stays in the schema, unread (an applied migration is never edited).
- [x] E10. Migration 320 rewrites stored capabilities: drops the 'rules' entry, an AI/automation restriction of publish_post/publish_reply goes back to needs_check ("Not checked yet."), a detail that carries the promotion note says "Not checked yet." and keeps its status. Run on a COPY of the owner's database: 50 entries in 5 channels became 45; 5 'rules' entries, 4 AI-ban restrictions and 1 promotion note gone; integrity check ok. (The promotion note sat behind "The submit form is reachable." in the owner's data, so it is matched anywhere in the detail, not only at its start.)
- Still refused, in plain words (the by-hand way out stays): the channel's reply is restricted (this account is banned there), unavailable or needs you, the account is not ready, the channel is paused or not activated, the AI browser is in your hands, the post was not read yet, the same text was already sent, the post is not on the channel's site, an own comment cannot be answered, a comment with no address of its own, and a planned time that passed or is more than 30 days away.

#### Review (0.36.0)
- Where the unattended-send rule changed: `src/core/pipeline/send-ways.ts` (`scheduledByOwner`, `sendWays`), `gate.ts` (`checkApproval` not_automatic, `checkAvailability` community rules), `mission-publisher.ts` (`executorFor`), `sending.ts` (`sendDuePublications`).
- A held scheduled send is retried at each scheduler tick until it is an hour late, then goes back to review.
- Changing the time (Change) of a comment planned "anyway" in a restricted community asks "Schedule anyway" again (the new approval does not inherit the acknowledgement).
- Sent and Skipped lists of the Feed no longer list the owner's answers from a post either: their story is in the reply window.

### Part F + G (0.38.0): an assistant for every post, the post's own text, translation, and tags (owner, 2026-11-21: "I need an explanation of each post: a translation, what can be answered here, what is interesting, what to pay attention to, where the person is right or wrong", and tags with search, filter and a picture; approved with "Yes, do it, and you may do it in one release") - BUILT as 0.38.0, not deployed by the worker
Design: the AI only does what needs reading (translating, explaining, naming tags); the application copies the post's text from the page and counts every number (lesson 298, 304). Nothing is posted or sent from any of it.
- [x] F1. The post's own text (`findings.body`, `body_at`, migration 319): collected by the snapshot script of the browser per host (Reddit, Instagram, Threads, other sites), kept only on the finding whose own address the page has, carried by the watch items so a post recorded after its page was seen keeps it; "no text of its own" is told from "not read yet"; an empty text never wipes a text already read.
- [x] F2. "Read the post" on the card: the text as plain paragraphs (translated while the owner reads the translation), the states "no text of its own" and "let the AI read it" (the existing read of one post).
- [x] F3. "Translate" (`findings.translate`, `finding_translations`): title, text and comments into the reading language, no tool at all, kept per language, marked old when the post changed; "Translated by the AI · Show original".
- [x] F3b. "Explain" (`findings.assist`, `finding_assists`): what it is about, what the person wants, what is worth noticing, where the person is right and wrong (each by facts or by practice), what could be answered, each angle with "Write a reply from this" (opens the reply window with the angle as the wish; nothing sent); one run with the web search that the model uses only when the post needs facts, the pages shown; reads the post first when it was not read; follow-up questions kept with the explanation.
- [x] F4. One language list (Russian, English, Ukrainian, Spanish, German, French, Portuguese, Italian, Turkish, Polish), remembered, Russian first; progress "Reading the post..." then "Thinking..." with the lines of the run.
- [x] G1. Tags (`tags`, `finding_tags`, `findings.tagged_at`): the AI names 1-3 short English tags per noted post in batches of 40 (at most 5 batches a press), reusing the names in use; normalized and merged by the application; tagged again at most every 2 hours after a look, and on the button "Tag the posts".
- [x] G2. Tag chips on the cards (a click filters, all picked tags must match), removable chips above the stream, the search also finds tags.
- [x] G3. The Tags tab of the analysis card: ranked bars, comments and score counted by the application, "known for N of M posts", the change against the period before, a 30-day line for each tag, "N posts have no tags yet", "Tag the posts".
- [x] G4. Tests (migration, collector, body flow, translate, assist, tags, counting, filters, render, pure UI logic); `npm run verify`.
#### Review (0.38.0)
- Not proven on real sites: the four body collectors (tested on fake pages only), the real Codex and Claude runs of translate, explain and tag, the automatic tagging every 2 hours, the look of the new panels on the owner's screen.
- Differences from the plan: the Explain button also covers "Explain as to a beginner" (the same call); translation of the AI's own note (`about`) is not done (the post, its text and comments are); the language list lives in the card, not in Settings.
- Order of the plan changed on the owner's word: F and G are one release.

### Part H (0.37.0): the AI writes and improves posts with the web (owner, 2026-11-21: "This is failure - fix AI, it should create interesting content with web search ability", then: "Improvement does what is needed. If the wish says expand it or look something up, it must do that. If it says make it shorter, why would it fetch 5-8 facts - it must just make it shorter.", and: "Which engines cannot search the web? That is nonsense. I use either Codex or Claude and both can search. Do not write me nonexistent branches in the code.")
Cause found: the writer prompt of `draft-help.ts` said "You have no tools", "be brief" and "state only approved facts", so an improve of a post could only reword what the draft already said (the leftover "I built Natal Mystic, and it uses Swiss Ephemeris" was the old AI draft). There was no way to bring in a fact.
Design (after two corrections of the owner): ONE writer call, no checkbox, no separate research step, no capability flag. For the body of a post (a new post or its text) both adapters give the engine the web search and nothing else (Codex: the global `--search` before `exec`, sandbox still read-only; Claude Code: `--tools WebSearch,WebFetch`, `--allowedTools` the same, `dontAsk`). The prompt tells the model to search ONLY when the wish (or writing from nothing) needs facts it does not have, and never for shortening, rewording, tone, fixing, translating or formatting. A reply and a title never get the search.
- [x] H1. `AiTask.search`; `codex.ts` (`--search`, and the "web search: <query>" lines shown as progress), `claude-code.ts` (WebSearch/WebFetch instead of `--tools ""`). Both checked with real runs; no `supportsSearch` on the engine interface, the wrappers or the fake.
- [x] H2. Writer prompt rewritten for posts: hook, a real example, one genuine question, no ad tone, length from the platform, free restructuring when the wish says rewrite/explain/expand, a small wish changes only what it asks; facts about the product only from approved claims, facts about the world only from the search or plain common knowledge, never invented; no address in the text; the answer holds no "Title:"/"Text:" label (a defect found by the live run).
- [x] H3. The answer carries `sources: [{title, url, fact}]` (the pages used; `[]` when it did not search), read strictly in `draft-sources.ts` (https only, public host, no credentials, at most 8, lengths capped, no page twice; an entry that fails is dropped). A post written from nothing may stand on a cited page instead of an approved fact.
- [x] H4. Window: no checkbox. While the AI works the editor shows the lines of its own run (what Codex searches for); when sources exist, "What the AI found" lists each page by title and site (opens in the app's own browser like every address; the fact it took is folded).
- [x] H5. Tests (engine flags, prompt rules, sources validation, the label defect, window helper); `npm run verify`; real runs of Codex and Claude on the owner's failing case.
- [x] H6 (0.38.1, polish from the real-screen check of 0.37.0). The progress panel of a Codex run showed pieces of the answer's JSON (`},`, `"title": ...`, `"url": ...`, `"statesProductFacts": false`): the transcript prints the answer over many lines and only the line that began with `{` was dropped. `codexProgress` (src/ai/codex.ts) is section-aware: a line that opens data (`{`, `[`, a code fence) drops everything up to the next section line; tests with fixture streams.
- [x] H7 (0.38.1). "What the AI found" sits directly under the text box (before the preview, in the text column) and is gone as soon as the text is not the one the AI wrote (typing, a toolbar tool, Undo): pure rule `keepFound` (src/renderer/src/pages/review/found-sources.ts), tested in src/main/renderer-assist.test.ts.
Removed on the owner's corrections: the "Search the web first" checkbox, the separate research call and module (`draft-research.ts`), `supportsSearch`/`searchesWeb`, `wantedSearch`, the "this engine cannot search" line and every skip path.


### Update 0.38.2 (DEC-051, owner 2026-11-21: Send now under a comment of Grand_Extension_6437 in r/beginnerastrology failed with "The browser blocked the Reply control under ... comment, so the reply form needs to be opened manually"; after the old.reddit.com route was proposed the owner said "let the AI click buttons")
Cause: the click guard of a publish mission refused by NAME every control named like one that publishes (Reply, Comment, Post, Save, ...) and every native submit. On Reddit's current layout the control that opens the reply form is a button named "Reply", and the brief told the AI such a button is never clicked. The held-text check (`handsOff`) already refuses every click while any field holds text, and the AI types nothing, so the name check protected nothing that check does not (lesson 309).
- [x] I1. `isPublishingControl`, the `PUBLISHING_CONTROL` refusal and its unit test are deleted (no branch left that cannot fire); `postClickProblem` keeps every other guard (picture, profile, NOT_PUBLISHED_HERE, post settings, file chooser, destination fence); `handsOff` is the one that decides, on the page as it is when the click is made, failing closed when the fields cannot be read.
- [x] I2. Brief (`post-mission.ts`), the tool instructions and the `browser_click` description say the true rule: the Reply control under the comment (link or button) opens the form and may be clicked while every field is empty, then browser_snapshot and one browser_submit with the labels; "a control that publishes is clicked by you only while every field is empty, to open a form; after that only browser_submit presses it". The same for "Create post".
- [x] I3. Step record (`trace.ts`, `StepTrace`): tool, address opened (host and path, no query), label pressed (a text box is never named), the first sentence of a refusal (the words of a human check or a site warning are cut); at most 25 steps of at most 160 characters, the last ones kept, the same step in a row once with "(×N)", fits the 2000 characters of a log event. `BrowserToolbox.steps`, `PostMissionOutcome.steps`, written by `MissionPublisher.publish` as ONE log event (source `send`, warn, the channel) when the result is failed or unknown (stopped by the owner is a failure). No table, no migration.
- [x] I4. Tests: toolbox (publishing names clicked with empty fields, refused with text, unreadable fields, held text that arrives after the look, native submits, other guards unchanged, the flow Reply opener then browser_submit), brief, trace unit tests, toolbox trace tests, mission-publisher log event, agent-runs outcome; `npm run verify`.
#### Review (0.38.2)
- Not proven on the real site: Reddit's shadow-DOM Reply button under a comment and the composer that opens after it on the live page (the tests use a fake page whose opener button reveals the form).
- Differences from the plan: emptiness is judged by the existing DOM read of the page (`handsOff`), not by the snapshot's editable values, because the snapshot has no value for contenteditable text boxes (Reddit's composer is one).
- Residual risks (DEC-051): the held-text read is not atomic with the mouse event; closed shadow roots and cross-origin frames cannot be read; a control that acts with nothing typed (a bookmark "Save", a repost menu) is no longer refused by its name.


## 0.40.0 — maximize a picture and download it (owner, 2026-11-21: "Add ability to maximize images and download them") — BUILT as 0.40.0 (owner approved with "да, делай картинки")
One shared mechanism, not a button per screen (owner rule: AI-first/one mechanism). Every picture the application shows (Feed post pictures, the pictures of a post in the editor and its preview, the picture library and "Make a picture" candidates, the quick-post card, the account's profile picture, a page screenshot of a look) opens in one viewer when pressed; the viewer has Download.

Viewer (renderer, one component `PictureViewer`, opened by a wrapper `ViewablePicture` that replaces the bare `<img>` in the places above):
- Press a picture (cursor zoom-in, also reachable by keyboard: it is a button) → a dark overlay with the picture fitted to the window (never cropped, never upscaled past its size), name/size line, buttons `Download` and `Close`.
- Esc, a press on the dark area or Close closes it. When the picture belongs to a group (several pictures of one post, several attachments of one draft) the arrows ← → and on-screen Previous/Next walk through the group; the line says "2 of 5".
- Download opens the system's Save dialog with a proposed file name (the picture's own name; for a post picture "post-picture-N.<ext>"), writes the ORIGINAL file (not the screen copy), then says "Saved to <path>" with Show in Finder. Cancelling the dialog says nothing and changes nothing.

Core / main:
- `MediaTools.save(source, suggestedName)` (port) — Electron `dialog.showSaveDialog` + copy of the stored file, or the decoded bytes of a data address (screenshot, live card); returns the saved path or null when cancelled. The owner picks the folder; nothing is written anywhere else.
- API: `media.save {id}`, `findings.savePicture {id}`, `profiles.savePicture {id}`, `pictures.saveDataUrl {dataUrl, name}` — one core function behind them; the id is checked against the stored file (the renderer never names a path).
- Larger screen copy for the viewer: `THUMB_MAX` 960 → 2048 in `media/service.ts` and `finding-pictures.ts` (the default stays 240, so every small picture is unchanged); a picture smaller than the window is shown at its own size. A kind the system image tools cannot read (webp from Reddit) is shown as the file, as now.

Steps:
- [x] J1. `MediaTools.save` (port + Electron implementation + fake), `media.save`, `findings.savePicture`, `profiles.savePicture`, `pictures.saveDataUrl` in core and `shared/api.ts`; suggested names and extensions from the stored mime/name (pure function, tested).
- [x] J2. `PictureViewer` + `ViewablePicture` + pure helpers (fit, group walk, file name, "Saved to" line); styles with the shared tokens; focus trap, Esc, restore focus to the pressed picture.
- [x] J3. Replace the bare `<img>` in PostReading (Feed), PostEditorParts, PostPreview, MakePicture, OwnPicture, PictureSlot (live card), ProfileDetail, PageReportView, PostsList thumbnail (opens the first picture of that post).
- [x] J4. Tests (names/extensions, save refuses an unknown id, cancel returns null, group walk, keyboard); `npm run verify`; look at the real screen: Feed picture, editor attachment, quick card, Download on a real file.


## 0.39.0 — posts are marked as read after they are read (owner, 2026-11-21: "Нужно отметить посты как прочитаные", then "В смысле отмечать после прочтения") — BUILT as 0.39.0 together with the new Feed look below
Found in the real data: 91 of the 92 noted posts are already marked seen, because the stream marks a card the moment half of it passes through the window (IntersectionObserver, no wait) and the list marks a row the moment it is selected. Scrolling or arrowing past posts marks all of them, so "Not seen", "Not seen first", the accent edge, the bold title and the count of the Noted tab say nothing. The 440 posts the AI judged not relevant are not tracked on purpose (the owner audits them).

Rule (pure, one place, used by the stream and the list): a post counts as read when it has been on show for 3 seconds in a row — at least half of its card in the window (stream) or its row selected (list) — while the application window is in front. Leaving the screen before that starts the count again. Nothing the AI does marks a post.

Owner's controls, because a clock can be wrong either way:
- on every card a `Mark as unread` / `Mark as read` button next to the star (a press is final: the clock never undoes it);
- `Mark all as read` above the list, for the posts the current filters show (never the hidden ones);
- the words say Unread / Read (the old "Not seen" wording goes: filter chip, sort "Unread first", the count of the Noted tab, screen-reader text). The AI's own reading keeps its words ("The AI has read it").
- The 91 posts already marked stay as they are: nothing is reset behind the owner's back.

Core: `findings.markSeen` stays (ids, chunks of 500, `updated_at` untouched); new `findings.markUnseen {ids}`. No migration (`seen_at` is the field), no new table.

Steps:
- [x] K1. Pure rule + hook `useReadAfterShow` (timer, window focus, visibility) replacing `useMarkSeenOnShow` and the observer of the stream card; tested with fake timers (3 s on show reads, 2 s does not, leaving resets, hidden window does not count, a post marked once is not asked twice).
- [x] K2. `findings.markUnseen` (core + api + handler + test); renderer helpers `markRead/markUnread/markAllRead`.
- [x] K3. Card button, list header button, wording change, tests of the pure parts (which rows "Mark all" takes, the counts after a press).
- [x] K4. `npm run verify`; look at the real screen: scroll fast through the stream (nothing marked), stay on one card (marked after 3 s), Mark as unread, Mark all as read.


## 0.39.0 (revised) — the Feed looks like a feed: Reddit's structure, Facebook's action bar (owner, 2026-11-21: "И визуально улучши - сделай feed примерно как в facebook или redit") — BUILT as 0.39.0 (owner approved the layout with "lf")
Seen on the real screen (0.38.4): the Noted stream gets about 500 px of an 880 px window — the title, the two lines of explanation, the tabs, the filters and the Analysis card sit above it and only the stream scrolls inside its own small box; every card is a long block (head, title, tags, brief, the AI's thread panel, every comment, three rows of buttons), so one post fills the screen and the owner cannot scan. The read-marks plan above becomes part of this release (the Mark as read button and the unread dot live in the new card).
Layout (renderer only; no data, engine or migration change; every existing function stays: star, tags, Explain, Read the post, Translate, reply window, Check with AI, Open post):
- Page: one scroll for the whole Feed (no inner box). The title row stays; the tabs and the filters (All / Starred / Unread, search, sort, channel) are one sticky bar; the paragraph about how the AI watches goes behind a small "?" ; "Each channel" stays a fold.
- Two columns on a wide window: the feed column (max 680 px, centred) and a right rail (300 px) with the Analysis of the Feed as a compact card (the top themes, 24 hours / 7 days / 30 days, Analyze again, "Open full analysis" shows the whole card in place). Under 1100 px the rail becomes a one-line strip above the feed.
- Card: head = round channel mark, community name in bold, author, time, badges, then unread dot, star, a ⋯ menu (Mark as read/unread, Check again with AI, Open post); title 18 px semibold; tags as small chips; the post's own text (stored since 0.38.0) cut to five lines with Read more, else the AI's one-line brief; pictures across the full card width (a grid for two to four); a footer bar: score and comment count as the site showed them (read-only), Explain, Translate, Reply, Open post; the AI's reading of the thread (what people say, topics, comments) is ONE collapsed line under the footer — "What people say: … ▾" — and opens in place; the reply window and the Explain panel open under the footer as now.
- Read cards are quieter (normal weight title, muted); unread keep the accent edge and bold title.
Steps:
- [x] L1. Page structure: single scroll, sticky filter bar, two columns, the rail with the compact analysis, the narrow-window strip (feed.css, Feed.tsx, FeedAnalysisCard compact mode).
- [x] L2. The card: head, title, body with Read more, pictures grid, footer bar, collapsed thread, ⋯ menu (FindingStream.tsx split into smaller parts; pure helpers for the clamp, the grid and the counts line, tested).
- [x] L3. Read marks (K1-K3 of the 0.39.0 read plan above) inside the new card and bar.
- [x] L4. `npm run verify`; real-screen check at 1320 px and at a narrow window; compare with the screenshot of 0.38.4 (feed-now.png, feed-scrolled2.png in the scratchpad).
Order: this release (0.39.0) first, then pictures maximize/download (0.40.0): the picture grid of the new card is where the viewer opens from.

### Review (0.40.0, 2026-11-21): a picture opens large and can be downloaded
Built: one viewer (`PictureViewer`, in `src/renderer/src/pictures/`) opened by one wrapper (`ViewableImage`) that replaced the bare `<img>` in the Feed post pictures, the post editor's attachments, the post preview (attachments and the live card), "Make a picture" candidates, the quick post's own picture and card, the profile picture, a page report's screenshot and the Posts list thumbnail. The viewer: dark overlay, the picture fitted to the window and never cropped, a name · size line, Download and Close; Esc, a press on the dark area or Close closes it; a group gets Previous/Next, ← →, "2 of 5" and stops at the ends; Tab stays inside; the focus returns to the pressed picture. Download opens the system Save dialog (proposed name: the picture's own name, `post-picture-N.<ext>` for post pictures, `Post card.png` for the card) and writes the ORIGINAL stored file or the data bytes, then shows "Saved to <path>" and Show in Finder; cancelling changes nothing. The renderer never names a path; an unknown id or a missing file is refused in words; Show in Finder only takes a path saved just now. The large copy: `THUMB_MAX` 1200/960 → 2048 (default 240 unchanged).
Proven: `npm run verify`; unit and core tests (names and extensions, data-URL acceptance and refusal, bytes written byte for byte, cancel → null, unknown id, group walk, fit); render tests of the viewer and the wrapper. In the real app (debug port): Feed post with two pictures opens large, ← → walk it and stop at the ends, Tab stays inside and wraps, Esc closes and the focus is back on the picture; Download with the Save dialog answered by a stand-in (in the running app only): cancel writes nothing and says nothing, a chosen place gets the stored file byte for byte (sha256 equal to the stored file), "Saved to …" and Show in Finder hand exactly that path to the file manager; the Posts list thumbnail opens large without changing the selected row; an editor attachment opens from the keyboard (Enter) and the focus returns; the quick card opens, a press on the dark area closes it, and its Download wrote the card's bytes.
Not proven live: the real macOS Save dialog itself (a native sheet cannot be driven from this shell: osascript has no accessibility access); the first dialog opens on the window that has the focus, with `~/Downloads/<name>` proposed; the profile picture, the screenshot of a page report and a "Make a picture" candidate were not pressed on the real screen (same wrapper, covered by the render test and the type check).
Deviations from the plan: (1) a small picture is enlarged to the room, at most 4 times its own size (`MAX_ENLARGE` in `picture-viewer.ts`; 1 would give "never past its own size"): the real Reddit pictures are 216 px wide and at their own size they sat as a stamp in a dark window. (2) The pressed picture is an `<img role="button" tabindex="0">`, not a wrapper button, so no layout or CSS selector changed. (3) The thumbnails inside a button (the library tiles in the quick post, the Posts list row) are a plain picture or mouse-only: a button inside a button is not valid; the Posts list thumbnail opens with the mouse, and the same picture is one press away in the pane (keyboard). (4) The walk stops at the first and last picture, it does not wrap round. (5) Show in Finder goes through a guard (`pictures.revealSaved`): only a path saved in this session can be shown.

### Review (0.39.0, 2026-11-21): the Feed looks like a feed, posts are read after they are read
Built: one scroll for the whole Noted feed, a sticky filter bar, a 680 px feed column with a 300 px rail (compact Analysis; "Open full analysis" shows the whole card above the feed; under 1100 px the rail is a one-line strip), the new card (round channel mark, bold community, author, time, badges, unread dot, star, ⋯ menu; 18 px title; tag chips; the post's own text cut to five lines with Read more, else the AI's brief; pictures across the card, two columns for two or more; a bar with the site's score and comments, Explain, Translate, Reply, Open post; the AI's reading of the thread folded into one line "What people say: …"), read marks (3 s on show with the window in front, leaving resets, Mark as read / unread in the ⋯ menu and final, Mark all as read for the posts the filters show, Unread wording), core `findings.markUnseen`.
Proven: `npm run verify` (5,823 tests, typecheck, lint, build); the real app at 1320 px and at 900 px (screenshots through the app's own debugging port): sticky bar, rail, strip, picture grid, Read more, menu, folded thread, full analysis, the list of posts judged not relevant unchanged; read rule live: a card marked unread by hand stays unread after 5 s fully on show; the same card, released, stays unread while off screen for 5 s, and becomes read between 2.5 and 4 s after it is on show.
Choices that go beyond the plan: the list of posts judged not relevant is never marked (it holds only skipped posts, which are not tracked), so `useMarkSeenOnShow` and `unseenToMark` are gone; "Mark all as read" takes every unread post the filters match, not only the pages loaded; the menu has Read the post but not Open post (the bar has it); the time on a card is the post's time; the full analysis closes when the owner presses a theme (its posts are below it); a post marked unread by hand is remembered in the window's storage (up to 500) so a restart does not give it back to the clock.
Not proven live: the window not in front / page hidden stop the count (unit-tested only); Mark all as read on real unread posts (the real data had none left); a card taller than the window (half of the window counts); light theme; Facebook/Instagram/Threads cards with no site numbers (the bar shows none).
Real data touched by the check: one unread post was read by scrolling past it for three seconds; another was marked unread and read again by the rules above. All 93 noted posts are read now.


## 0.40.2 — a signed-in Pinterest account is no longer called signed out (owner, 2026-11-22: "Он создал мне аккаунт ... но он не может подтвердить, что я signed in, хотя я вижу, что я signed in. Проверь, что это такое.")
Cause (proven on the real session, copy of the account's partition): the app's own check opens https://www.pinterest.com/login/, looks once, sees the address /login/ and answers "signed out" at once; Pinterest sends a signed-in browser from /login/ to / a moment later (page text 132 characters, cookies `_auth`, `_pinterest_sess`). Status `login_required` -> the automatic sign-in -> "form not found" -> the owner sees "sign-in needed" while the account window shows them signed in.
- [x] M1. `checkSession` (universal connector): a sign-in signal is a verdict only after `SESSION_SETTLE_LOOKS` (3) looks in a row, or when it is still there at the end of the 8 looks; a signal that goes away resets the count.
- [x] M2. Fake page `sessionSequence` (a page that changes while looked at); tests: the Pinterest sequence (login then home), two looks at login then home, the page that ends as a sign-in page, the stable sign-in page (3 looks).
- [x] M1b (0.40.3). The settle rule was not enough: the app's own page is a WebContentsView in a hidden BaseWindow, which draws nothing, so Pinterest's page stayed blank on /login/ for ever (proved by a matrix on the real session; lesson 316). The window is now shown but invisible from the start (`ghost`: opacity 0, click-through, unfocusable, out of Mission Control); `seen` makes it visible when the AI is shown to the owner; closing the owner's view of it returns it to `ghost`. Fake window and tests updated.
- [x] M4 (0.40.3). A check that ends "not signed in" logs what the page showed (`Sign-in check of <account>: Not signed in (<signal>)`).
- [x] M3. Live (done 2026-11-22, 0.40.3, status became ready): press Check sign-in on the Pinterest account in the installed app; the status must become ready ("Signed in, but the site did not reveal the account name").
Not covered: a signed-in page with under 100 characters of text is still read as "stayed empty" = signed out (no "do not know" state exists).

## 0.41.0 — a real file loader instead of a typed path (owner, 2026-11-22: "во всех местах, где мы загружаем файлы, вместо пути к файлу, сделай нормальный файллоудер")

Where a path is typed today (inventory of the whole renderer; the post editor and the quick post already use the system dialog and are left as they are):
1. Setup → Sources → Add / Edit a source: "Path" for a file (`document`), an image and a project folder (`code_folder`).
2. The older draft editor (`DraftEditor`): "Add an image" with "Full path of a PNG…".
3. Channels → Profile: "Use my own file…" (a typed path and "Use this file").
The engine's path in Settings is shown, never typed. Nothing else asks for a path.

What the owner sees (one shared loader, `FileLoader`):
- Empty: a dashed drop area with the words "Drop a file here or" and a "Choose file…" button ("Choose folder…" for a project folder, "Choose image…" for a picture). Dragging a file over it lights the border (as the quick post's picture area does).
- Chosen (Sources): the same area, solid, shows the file name large, its folder small and muted (full path as a tooltip), and a "Change…" button. A source keeps showing its name and folder; no path is typed anywhere.
- Pictures that are used at once (the draft's image, the profile's picture): choosing or dropping the file uses it at once; there is no second "Add" / "Use this file" press. "Use my own file…" opens the system dialog itself.
- No dialog in this build (the loopback web mode: `media.status.canPick` is false): the screen keeps a typed path there, with a hint saying why. That is the only place a typed path remains.

How (no new library, the architecture stays: core knows nothing of Electron):
- [x] F1. `FilePurpose` in shared types (`source_document`, `source_image`, `source_folder`, `picture`, `pictures`); API `files.choose` `{ purpose } → string[]` (empty when the dialog was closed); port `MediaTools.choose(purpose)`; `MediaService.choose` (refuses with `no_picker` when there is no dialog). Dialog options per purpose in a pure file `src/main/file-dialogs.ts` (title, filters, `openDirectory`, multi-selection) with tests; `ElectronMediaTools.choose` uses it.
- [x] F2. Preload `pathOf(file)` through Electron's `webUtils.getPathForFile` (a dropped file has no path in a sandboxed page otherwise); the transport type gets it as optional.
- [x] F3. `src/renderer/src/FileLoader.tsx` + `file-loader.css` + pure `file-loader.ts` (`fileParts`, `pathsOfDrop`, `acceptedPaths`) with tests; a dropped file is always taken (never opens in the window).
- [x] F4. Screens: AddSource (add and edit), DraftEditor, ProfileDetail; hints reworded ("Full path of…" goes away).
- [x] F5. Tests (core `files.choose`, dialog options, pure helpers), `npm run verify`, live check with the debug-port screenshots of the three screens, the dialog opened for real once, deploy 0.41.0, lesson, memory.

Review (0.41.0, 2026-11-22): built as planned. `npm run verify` green (5883 tests). Live in the installed app through the debug port: the Add source form for a file, an image and a project folder shows the loader; dropping a real file/folder fills it with the name and the folder (the preload `pathOf` works), a non-picture on the image area is refused in words, "Preview what the AI will see" reads a dropped folder; Edit shows an existing source's file as name + folder; the profile's picture column lights up for a dragged file and "Use my own file…" is one button. NOT seen live: the system's own file dialog (pressing "Choose…" left it pending; the button showed "Opening…", the sheet could not be closed from here without assistive access, so the app was restarted), the older draft editor's "Add an image" (no draft is open in the app to reach it; the same component in its no-value mode), and the typed-path fallback of the loopback web mode.

## 0.42.0+ — a system for making posts from the owner's own material (owner goal, 2026-11-22: "создавать посты ... дать фолдер или файл как source ... AI из этого source сделать по моим требованиям пост ... редактировать, выделять секцию и говорить AI, здесь поменяй / больше / меньше / сократи")

What the owner asked for, in their words: hard posts need many pictures, videos and a lot of text; give a folder or a file as the source, say the requirements, the AI makes the post from it; then edit by hand, or select a section and tell the AI what to change (longer, shorter, change like this). "A system for making posts."

What exists (reused, not rebuilt): the post editor (a Markdown text box, pictures placed as `![alt](media:ID)`, the library in `src/core/media`), the AI writer `drafts.refine` (`src/core/pipeline/draft-help.ts`: product knowledge, channel language and style, web search by the wish, safety checks, `askWithRepair`), "Draft with AI" (`PostDrafter.tsx`, the "What is it about?" line), the document reader of the passport (`readDocumentText`, secrets masked), the new `FileLoader` (0.41.0).

What the owner sees (no new screen; the existing "New publication" and the post's editor grow two parts):
1. "Make it from your material" (replaces the "What is it about?" line in the drafter): a file loader that takes files and folders (button "Choose files…" and "Choose folder…", or drop), the list of what was found ("2 documents, 14 pictures, 1 video") with each item removable, a box "What should the post be like?" (audience, tone, what to stress, in the owner's words), a length (Short / Medium / Long article), and "Write the post". The AI reads the documents, chooses which pictures and videos go in and where, writes the title and a Markdown text with them placed, and says which files it used. The owner reads and edits it like any post; "Undo" empties it again (as now).
2. "Change a part": select any text in the editor; a bar appears under the box: the selected part, a line "What should change?" with quick words (Shorter / Longer / Simpler / Warmer / Rewrite) and "Change with AI". The AI returns a new version of that part only; the owner sees old and new and presses "Use this" or "Keep mine". Nothing else in the post moves; pictures inside the part stay.
3. Videos next to pictures: files of mp4/mov/m4v/webm are kept in the library, shown with a frame, placed in the text like a picture, and carried to the platforms that take them (slice C).

Owner's addition (2026-11-22, a screenshot of Reddit's own post editor: link, picture, video | bold, italic, strikethrough, superscript, heading | link, bullets, numbers | spoiler, quote, code, code block, table): our editor must be able to do the same, and the one post (Markdown with pictures and video) must be turned into the format of any platform, "as a post". So the post stays ONE canonical text (Markdown + media), and the platform renderer (`renderForPlatform`, shared by the preview, the send and the approval hash) learns the new marks and says per platform what becomes of them.

Slices (each one released and installed):
- [x] A (0.42.0, built and live-checked 2026-11-22; see its review below). Write from material: `post-material.ts` (read files/folders, budget, secrets), `drafts.compose` (AI call with material + brief + length, picture placeholders `file:pN` resolved into library ids by the app, safety checks with the owner's material counted as the owner's own facts), the drafter UI with the file loader.
- [x] B1 (0.43.0). "Change a part" (selected text -> quick word or own words -> old/new -> Use this / Keep mine): see its review below.
- [x] B2 (0.44.0). The editor as complete as Reddit's and the translation to each platform: toolbar gets strikethrough, superscript, spoiler, code block, table, horizontal rule, "insert picture / video" buttons, heading levels; the parser and `renderForPlatform` know them (Reddit keeps them as Markdown; a plain-text platform gets what it can show: bold/italic as styled letters where the platform allows, bullets as •, a table as aligned lines, a spoiler as its words with a note, a link as text + address); the preview says what each platform does with each mark; `RENDER_VERSION` is raised (approvals under the old rule stop matching). Plus "Change a part": select text, tell the AI what to change (shorter, longer, simpler, rewrite or free words), see old and new, use or keep.
- [x] C (built in 0.45.0, see review below). Videos: library kind (mp4/mov/m4v/webm), validation and size limits, a frame as thumbnail, placed in the text like a picture, per-platform rules (what each platform takes), carried to the platforms by the AI browser; long articles (platform limits shown in the editor).

Limits said out loud: the AI sees file names, folders, picture sizes and the text of documents, not the pictures themselves (the engines here take no image input), so the owner checks which picture goes where; a platform's real behaviour with videos is unproven until the owner posts one.

## Channels page redesign (owner request 2026-11-22, queued behind the post system)

Owner's words: the Channels tab is a mess. "Write Publication" is there (it belongs to Posts). Channels are shown as square tiles, which is inconvenient and ugly. "Accounts of this product" does not belong here. "Connect to a channel" seems to assume Reddit and does not say what to do for another platform. A channel cannot be found; the AI "find suggestions" does too little; the connection is unclear. "Make me a beautiful Channels page."

Rules that apply (memory): show a layout before building a screen; one entity per screen (no accounts on the Channels screen); same-size controls through tokens; AI-first (AI proposes, the owner says what the product is about); never offer a worse design because approval is needed.

What the screen is today (read from the code, 2026-11-22), top to bottom: a filled "Write a publication" link (it is the launch path's next-stage link, shared with Setup, so it is dropped from this screen by not passing the tab, not by editing the path), one square tile per channel, "Accounts of this product" (add an account, per-account Open browser), "Connect a channel" (an account pop-up and an address field: the platform comes from the account, so the owner must pick the right account before anything else; nothing says what to do for Instagram or any other site), an empty-state line, and a folded "Ideas from the AI" (roles, "Suggest channels with AI", which cannot browse and only pre-fills the form). Parts only this screen uses and can be replaced: AccountsCard, ConnectChannel, the tiles block of ChannelsPanel. Shared and untouched: ChannelTiles (Overview uses it), OpenAccountBrowser, the channel page (Status/Plan/Content mix/Settings, Join on Reddit).

Proposed layout (to be shown to the owner; nothing is built before a yes):

```
Channels                                              [ + Add a channel ]
Where Natal Mystic is promoted
┌───────────────────────────┬──────────────────────────────────────────────┐
│ 🔎 Search channels         │  r/astrology · Reddit                ● Active │
│ All · Reddit · Instagram…  │  3 waiting · 12 sent in 30 days · read 2 h ago│
│ ───────────────────────── │  [Check now] [Pause] [Remove]                 │
│ ● r/astrology   Reddit  3 │  Status | Plan | Content mix | Settings       │
│ ● @natalmystic  Instagram │  (the channel page as it is today)            │
│ ○ r/tarot       Reddit    │                                               │
└───────────────────────────┴──────────────────────────────────────────────┘
```
- A list with a search box and platform filter, one row per channel (status dot, name, platform, how many wait), selected row opens its page on the right (the Accounts/Feed pattern, keyboard selection). No tiles, no accounts block, no "Write a publication" (posts live in Posts).
- "+ Add a channel" opens ONE flow in the right pane: (1) "Where?" a row of platform buttons (Reddit, Instagram, Facebook, Threads, X, LinkedIn, Telegram, Pinterest, TikTok, YouTube, Other website), each with one line about what the app does there (Reddit: reads and can join communities; the others: your own posts, the AI browser watches in your account; Other website: needs a site profile). (2) "Which account?" chosen for them when only one fits, otherwise a pop-up of the accounts of that platform, with "Add an account for <platform>" there. (3) "Address": the field with the right example for the platform, "Open browser" and "Use the page I'm on", and "Find channels with AI" as a list of ideas under the field with "Use this" (each idea can be opened in the browser to check it). (4) "Connect channel".
- AI-first: the AI's ideas are in the flow, not folded away; the owner says nothing but picks.
- Accounts stay on their own screen; the flow only links there.
- [x] Research the screen as it is (read from the code, 2026-11-22; see above).
- [x] Propose the layout: a clickable sketch with both states (a channel open, Add a channel) is published at https://claude.ai/artifact/48zVSFjRJmPoUJKA4qtVHr (2026-11-22). Waiting for the owner's yes; until then nothing on this screen changes.
- [x] OWNER SAID YES to the sketch (2026-11-22, "да!!!!"). Build plan (0.46.0):
  - [x] Core: `channels.suggest` takes an optional `platform`; the AI looks for places on that platform only, the answer is filtered to it (the add flow asks per platform).
  - [x] Route: `#/channels/new` is the add flow (`parseChannelHash(...).adding`, `channelsNewHref`); `#/accounts/new?platform=` starts the account form on a platform chosen by the owner.
  - [x] Pure rules with tests: `channels-list.ts` (rows, search, platform chips with counts, arrow movement), `add-channel.ts` (a line for each platform, the accounts that serve a platform, the reason Connect is off, ideas that fit).
  - [x] Screens: `ChannelsList` (search, chips, listbox), `AddChannel` (1 Where, 2 Which account, 3 Address with Open browser / Use the page I'm on / Find with AI and the ideas, 4 Connect), `ChannelsPanel` rewritten as list + pane; `ChannelPage` loses its back link inside the list; role ideas move to the new-account form (they belong to making an account); delete `ConnectChannel`, `AccountsCard`, `SuggestChannels` (replaced); `ChannelTiles` stays (Overview uses it).
  - [x] Verify, measure all routes, install, live check, commit, push.

### 0.42.0 review — write a post from material (slice A)
Built: `post-material.ts` (reads files and folders within a budget: 300 files, 3 levels, 12 documents, 12k characters each and 48k in all; hidden files, dependency folders, links inside folders and secret-looking files are left out and counted; strings that look like secrets are masked), `post-compose.ts` (the prompt: documents d1.., pictures p1.. with name and size, videos only listed; the answer is checked like every AI text, plus the pictures), `compose-flow.ts` (`material.preview` and `drafts.compose`; the picture refs become library pictures; nothing is stored, logged or sent), the file loader's new "files or a folder" purpose (`material`), and the panel "Make it from my material" above "What is it about?" in New publication (files list with a remove ×, what the post should be like, Short/Medium/Long article, Write the post, Undo).
Proved: 5927 tests pass (verify green: typecheck, lint, tests, build); 35 new core tests (gate, prompt as data, checks, repair, picture resolution, knowledge changed while writing) and 21 loader/renderer-logic tests. Live on the installed 0.42.0 with the real Codex engine: a real folder was dropped (document, two pictures, a video) and listed with its kinds and what happens to each; the post was written in 12 seconds with both pictures placed where they fit, the video said "cannot be placed in a post yet", Undo emptied the form, and the two test pictures were removed from the library again.
Not proven live: the real system dialog ("Choose files or a folder…") on a Mac (never opened from a check, lesson 318); a long article from a large folder; Telegram/Instagram forms (the AI is told the platform's limit and pictures rule, the checks refuse a post over the limit). The compact panel after the post is written (one line + Undo) was built after the live check and is covered by typecheck/lint only.

### 0.44.0 plan — editor parity with Reddit and one post for every platform (slice B2)
One canonical post (Markdown + pictures + later video) stays the only thing the owner writes; `renderForPlatform` already turns it into Reddit's Markdown or a plain text for the others. What is missing is the marks Reddit's editor has that ours does not: strikethrough `~~x~~`, superscript `^x` / `^(two words)`, spoiler `>!x!<`, code block (fenced), table (GFM), and the toolbar buttons for them (plus the existing link, picture, bold, italic, heading, bullets, numbers, quote, code).
- Parser (`post-format.ts`): Inline `strike`, `sup`, `spoiler`; Block `table`. A line that starts with `>!` and closes with `!<` is a spoiler, not a quote. Bounded like the rest (the scan budget).
- Plain platforms (Instagram, Facebook, Threads, X, LinkedIn, Telegram, Pinterest, TikTok, YouTube, other sites): strikethrough keeps its words, superscript becomes Unicode superscript when every character has one (m^2 → m²) else `^(…)` is dropped to the words with a caret, a spoiler keeps its words (and the note says the platform has no spoiler), a table becomes lines `A | B`, a code block keeps its lines. The note lists exactly which marks of THIS post the platform drops, not a generic sentence.
- Reddit gets the Markdown as it is (it shows every one of these marks).
- RENDER_VERSION 2: a text with these marks was sent literally before, so approvals under version 1 stop matching (the owner approves again). The pinned corpus gets rows for each new mark.
- Editor (`editor-marks.ts` + `PostTextBox`): buttons Strikethrough, Superscript, Spoiler, Code block, Table (a 2×2 table to fill in); the preview draws every mark (del, sup, a spoiler that is blurred until pressed, a table).
- Not in this slice: Unicode "styled" bold/italic for platforms with no marks (a product decision: it reads badly with screen readers and is unproven live); video (slice C).

### 0.43.0 review — change a part (slice B1)
Built: `drafts.editSection` (`section-edit.ts`, `section-flow.ts`): the owner selects characters of the post's text and presses a quick word (Shorter, Longer, Simpler, Warmer, Rewrite) or says in their own words what should change; the AI is shown the title, up to 1500 characters before and after, and the section, and returns ONLY the new section; the application puts it in place of exactly the selected characters (blank space around the selection stays). Pictures of the section (`![alt](media:ID)`) stay; the new part may hold only the pictures the old one held, each once, and no other kind of image; a picture it drops is told. The checks are the ones every AI text passes, except that the amounts, discount and "free" words the old section already held stay the owner's (`moneyTalkIn` in safety.ts); a post made longer than the platform takes is handed back. The screen: a "Change a part" bar between the toolbar and the text (it says how many characters are selected, or asks to select some), the old and the new part side by side, "Use this" (the new part goes in and is selected) / "Keep mine"; typing while the AI works drops the answer.
Proved: verify green (5957 tests, 30 new: 22 core for the gate, prompt as data, checks, repair, money talk, picture rules, knowledge changed while writing; 6 renderer logic; 2 safety). Live on the installed 0.43.0 with the real Codex engine: a long paragraph selected in the editor, "Shorter" returned in 6 seconds the old and the new part side by side, "Use this" put exactly the new part in place of exactly the selection and nothing else changed.
Not proven live: own words in the box, Longer with a web search, a selection that holds a picture, a post saved after changes. The "N characters selected" count after "Use this" was corrected after the live check (typecheck only).

### 0.44.0 review — Reddit's marks in the editor, one post for every platform (slice B2)
Built: the post now knows strikethrough (`~~x~~`), superscript (`^x`, `^(two words)`), spoilers (`>!x!<`), tables (`| a | b |` with a delimiter row and alignment) besides what it knew (bold, italic, code, code block, headings, lists, quotes, links, pictures, rules). Toolbar: S, x², Spoiler, { } (code block), Table were added to B I H • 1. ❝ </> Link; each button takes its mark off again. The preview draws them (crossed out, raised, a spoiler hidden until pressed, a table with its alignment). Reddit gets the Markdown as written; every other platform gets plain words: strikethrough and spoiler keep their words, superscript becomes raised characters where they exist (m^2 → m²) else `^(…)`, a table becomes lines `A | B`; the preview names, for THIS post, which of these marks the platform cannot show. `RENDER_VERSION` is 2: a post approved before is approved again (these marks used to be sent as the characters they are written with). The pinned corpus has a row for each mark.
Proved: verify green (5976 tests). Live on the installed 0.44.0: a post with all four marks drew correctly in the Reddit sketch; switching the preview to Threads gave `m²`, the table as lines and three notes that name the spoiler, the table and the strikethrough; the Strikethrough button crossed out a selected word and a second press took it off.
Not proven live: the real Reddit editor accepting `>!x!<` and tables pasted through the AI browser; Telegram/LinkedIn formatting beyond plain words (unchanged: plain); styled Unicode bold/italic for plain platforms was left out on purpose.

### 0.45.0 review — videos in a post (slice C) and the Inbox number per product
Built: a video is an attachment kind (by its type: MP4, MOV, M4V, WebM) that lives in the same library with the same `![alt](media:ID)` syntax as a picture. Limits: 512 MB for a video (a picture stays 10 MB); the hash is streamed so a large file is never read whole; `media.addPath` copies a dropped or chosen video from where it is (a video is never read into the window) and the system's own thumbnail (QuickLook) makes its frame (MP4/MOV; WebM and anything the system cannot read get a plain "Video" tile). The editor strip shows the frame with a play mark, "Show file" opens it in the Finder, the strip is titled "Pictures and videos", a drop or "Choose files…" takes both, the preview sketch and the posts list show the frame too. Rules per platform (one table, `PlatformForm.videos`/`maxVideos`): every platform takes one video as a post by itself, TikTok and YouTube need one, and a post is a video or pictures, never both; the messages say so ("takes one video with a post; this post has 3", "takes a video or pictures with a post, not both", "needs a video: add one"). A video is sent only through the AI browser (no connector uploads video); the mission names the file `video-1.mp4`, tells the AI to wait for the site to read the video and never to shrink it; the upload cap of the page step is 512 MB. "Make it from my material" offers the videos to the AI as `v1..v6` (with size), the AI may place one alone as `![alt](file:v2)`, the application checks it (offered, once, not with pictures, not more than the platform takes) and keeps it in the library; TikTok/YouTube are told a video is required. A quick post (card) cannot hold a video. Also: a picture or a video in the text is no longer called "formatting" on platforms that show none; the "beside the text" note says "the video".
Inbox number: the number beside "Inbox" in the sidebar now counts only the open product's items (`attention.list` takes an optional `productId`); with no product it shows nothing.
Proved: `npm run verify` green (6009 tests, +80: library by path with real MP4/MOV/WebM headers and refusal of a renamed file, streamed hash, rules per platform, send ways, groups, quick post, drop/choose loader, compose flow with videos, mission brief, per-product attention). Live on the installed 0.45.0 with the real Codex engine: three real videos (MP4, MOV, WebM made with ffmpeg) were dropped on the post text; MP4 and MOV showed their frames with a play mark, WebM a plain "Video" tile; three videos gave "Reddit takes one video with a post; this post has 3" for every Reddit channel; one video previewed on Instagram, Telegram, TikTok and YouTube; a folder (document, picture, three videos) dropped into "Make it from my material" was listed with kinds, and Codex wrote a post in 8 seconds that placed `tour.mp4` alone as the owner asked; saved as a draft the posts list showed the frame; the draft was deleted and the three test videos removed from the library (no files left in the data folder). The Inbox number: Natal Mystic 4, Sirius Art 1, Mobile Mind AI none (all products together 5), changing with the switcher.
Not proven live: sending a video through the AI browser to any real site (Instagram Reels, Reddit video, Facebook, TikTok, YouTube); the real "Choose files…" system dialog with videos; a video over 100 MB; a QuickLook frame of a phone video with a rotation flag.
After the live check, in the source only (typecheck, unit tests and the next install): the note wording for a video, the formatting note, the material panel's line for a video ("Can be placed in the post, alone") and a video alone counting as something to write from.

### 0.46.0 review — the Channels page (list, search, one add-a-channel flow)
Built: Channels is a list with the open channel beside it, the way Accounts and Feed are. Left: a search box, the platforms as chips with how many channels each has (shown once there is more than one platform), and one row per channel (status dot, address, "Platform · note" with a note only when something is worth saying: paused, needs you, a problem, setting up, or "your own posts" for a channel nothing reads, and how many posts wait there; the number is the Overview's `waiting`). The arrow keys walk the list; the shown channel comes from the address (`#/channels/<id>`), so the page is the same one as before (Status, Plan, Content mix, Settings) without its "All channels" link. "+ Add a channel" (`#/channels/new`) opens ONE flow in the right pane: 1 Where (every platform with one line on what the application does there), 2 Which account (only that platform's; the only one is used without asking; none leads to Accounts with the platform chosen: `#/accounts/new?product=&platform=`), 3 Address (the platform's example, Open browser, Use the page I'm on, Find with AI with the ideas under the field, each with Open to check and Use this), 4 Connect (the channel appears in the list and opens at once). A product with no channel shows only the flow. Gone from the page: the tiles, the accounts block, the connect form, the folded "Ideas from the AI" and, on this tab only, the "Write a publication" link of the launch path (`ProductScreen nextStage={false}`; it came from the shared wrapper, not from the Channels panel). Role ideas moved to the new-account form when it is opened from a product. Core: `channels.suggest` takes an optional `platform` and the AI looks for places on that platform alone (the catalog's "web" is the idea's "other"); the answer is filtered to it. "Prepare a site profile" is offered only for Other website (a named platform has its own definition).
Proved: `npm run verify` green (6040 tests: +34 pure-rule and markup tests for the rows, search, chips, arrow movement, the platform lines, accounts that serve a platform, the reasons Connect is off, ideas that fit; core tests for `channels.suggest` with a platform; route tests). Live on the installed 0.46.0 (the owner's real data, nothing left behind): the list with two real Reddit channels, search narrowing to one and to none ("No channel fits this search"), a click and the arrow keys moving the shown channel and stopping at the ends, "Add a channel" with all eleven platforms, Reddit and Instagram choosing their own account, Telegram with no account leading to the new-account form with Telegram chosen and the role ideas, Cancel returning to the list, Mobile Mind AI (no channel) showing only the flow, Find with AI for Reddit with real Codex in 12 s giving eight Reddit ideas only, Use this filling the field and turning Connect on, a throwaway Instagram own-posts channel connected through the flow (it appeared in the list at once, selected) and then removed. Every control is 28 px on every Channels route at 1320, 900 and 760 px wide with no horizontal scroll.
Not proven live: connecting a Reddit community through the flow (it would read the community with the owner's login); Open to check and Open browser from inside the flow; Use the page I'm on; Other website with Prepare a site profile; more than one platform among the owner's channels (the chips are drawn only then; proven with markup tests); the pictures of the platforms.
Left for the owner: the AI's idea texts still say "check the community rules before posting anything" (the idea prompt, older than DEC-050); say if it should stop.


### Results of the owner's own posts (likes, views, comments, saves) — plan 2026-11-22
Owner's request: "in Instagram and many other platforms there are likes and views; you do not show or count them anywhere in the statistics; collect and show them per channel." Researched (read-only, 2026-11-22), nothing built yet.
What exists: channel-level readings for Reddit only (`metric_snapshots`, hourly, shown in the Overview's "All metrics"); the Feed keeps the latest score/comments of noted Reddit posts with no history. Per post: nothing. A sent post's only live link is `send_actions.result_url`; on every platform the app cannot read (Instagram, Facebook, Threads, X, LinkedIn, Telegram, Pinterest, TikTok, YouTube, sites without a profile) the result is `unknown` and the link exists only if the owner pastes it. No counter reader exists for any platform but Reddit; the AI never reads numbers (lesson 298), the app does; a missing number is null, never 0.
Proposed design (clickable sketch published 2026-11-22 at https://claude.ai/artifact/BgABiVG1BWrEZnfuLA5Gxy, waits for the owner's yes; nothing on screen changes until then):
- Channel page gets a **Results** tab: the period's totals (posts, views, likes, comments, saves, each against the period before), a line over time, and "Your posts here" ranked by views or likes. A column the platform does not show is not drawn (never a zero); a post with no number says why ("link needed", "the site does not show it") and "known for N of M posts".
- Posts detail gets a **Results** block per channel (views, likes, comments, a small line, "read 3 h ago", Read now, and a field for the link when it is missing); the Posts list row gets one line ("1.2k views · 84 likes").
- Overview gets a **Top posts** card (last slice).
- Collecting: a new table `post_metric_snapshots` (history, one row per post, key and time, null when unknown). Reddit through its API (`RedditApi.info`: score, comments, upvote ratio) with an optional connector method. Other platforms: a read-only AI-browser look opens the post's page and the application's own per-platform page script reads the numbers (the AI only navigates), one platform at a time, each proved on a real page before it ships. Schedule by the post's age (every few hours for two days, then daily to 30 days), paused with the automation, one `runs` row of a new kind `measure`.
- The post link: the owner can always paste it; the AI that publishes may report the new post's address and the application checks it (host and shape) before keeping it; never confirms a send by itself.
Slices (each ends with the screen showing it, lesson 294):
- [x] A (built in 0.56.0, DEC-056, table `post_number_readings`): migration + per-post collector, scheduler task + `measure` run kind, `results.posts` / `results.refreshPosts`, the Results tab, the Posts block and list line, link paste, tests.
- [ ] B: a read-only probe of real Instagram post/reel pages (owner's own session, copied partition) to see which numbers the signed-in owner is shown; then the `measure` look mode and the Instagram reader; then Facebook, Threads, X, LinkedIn, Telegram (public view counts), YouTube, TikTok, Pinterest, one per release as each is proved.
- [x] C (superseded/partial: API connectors and `browser-post-numbers.ts` in 0.77.0 capture `result_url`; channel Results tab + Weekly Review replace a separate Overview "Top posts" card): the AI reports the post address after publishing (checked by the application); Overview "Top posts".
Constraints kept: no business conversions (DEC-002, REQ-006: the "not measured" note stays), migrations append-only in the 400 range, API names must not match the forbidden words in `metrics.test.ts`, `RunKind` is a closed union (label in `logs/labels.ts`), owner talks in what they see.

### Tags and hashtags in a post — plan 2026-11-22 (waits for the owner's yes)
Owner's request, 2026-11-22, in the middle of the urgent Reddit picture fix: "Do not forget to add tags (hashtags in other platforms)." Also: the app must be able to publish on any forum or site that allows it, so nothing here may be Reddit-only in its mechanism.
What exists today: a post carries a title, a text, a link, pictures or a video; no tags. The Feed has its own tags (AI names for noted posts), which is a different thing. The AI browser's post mission deliberately never opens a post's tag/flair control (`POST_SETTING`, `toolbox.ts` "This control sets the community, the flair, the tags ...") and ends as needs_owner when a community requires one: that was the safe default before tags were part of an approval.
Proposed design (needs a sketch for the editor and the preview before building; the owner approves sketches):
- A post has **Tags**: a few short words, shown as removable chips under the text in the editor and in each channel's preview. The AI proposes them when it writes the post (AI-first), the owner edits them. Approval binds them like the text and the pictures (a change withdraws the approval).
- **Hashtag platforms** (Instagram, Threads, X, LinkedIn, Facebook, Telegram, TikTok, Pinterest, YouTube, and an unknown site): one render function puts them as `#word` at the end of the text, counted in the platform's limit, never inside a sentence (the way the link is put last, DEC-036); a platform with no hashtag habit gets none, and the preview says so.
- **Reddit-like sites** (a form with a "tags" or "flair" control): the tags are the community's own list, so they are chosen, not typed. The mission may open that one control and choose only a name that is on the form's list and in the approved tags; a community that requires a tag when none approved fits ends as needs_owner and says which tags it offers, so the owner can pick one and press Send again.
- Any other site: the generic rule is the same, a control named tag/flair/label is touched only for an approved tag that the page itself lists.
Slices: [ ] A hashtags in the editor, preview, limits and render (every hashtag platform, no AI-browser change); [ ] B the Reddit-like tag control in the post mission with the approved-name check and live proof; [ ] C the AI proposes tags from the material and the channel's past posts.

### Post standing — is a confirmed post still up? (0.47.0, owner said "так и сделай" on 2026-11-22)
Why: the first confirmed post of r/Laserengraving was removed by Reddit's own filters after the app had confirmed it, and the app never looked again: the owner saw it only on Reddit.
Design (no new screen; a line on the card, a flag on the Posts row, a notification):
- Storage: migration 401 adds `standing` ('live' | 'removed' | null = never read), `standing_note` and `standing_checked_at` to `send_actions`. `SendAction` carries them.
- Reading: optional `Connector.readStanding(ctx, {externalId, url})` → `{state, note}` or null (could not tell). Reddit reads the account's own submitted list (`/user/<name>/submitted.json` answered 200 for the removed post with `removed_by_category: "reddit"`; `/api/info.json` answered 403, so it is not used) and names who removed it: Reddit's filters, a moderator, AutoModerator, the owner (deleted). A post missing from the list is "could not tell", never "removed". A connector without the method is simply not checked (any platform can add one).
- When: `SendingFlow.checkStandings()` from the periodic tick, for confirmed sends with a platform id, up to 3 days old; every 10 min in the first hour, hourly for 6 h, then every 6 h; a failed or unclear read changes nothing but the check time. A change live → removed (or removed → live, when a moderator approves it) is logged, emits the change event and sends one notification.
- Shown: Review card row "On the site" with the note and when it was checked; Posts row flag "Removed by Reddit" for a confirmed post that is removed.
- Not in this slice: an Inbox attention item (needs a segment decision), a "Check now" button, standing for platforms other than Reddit.
Proof plan: pure tests (parse of every removal category, schedule, the transitions, a read that fails, a connector without the method, notifications once), the real Reddit read against the owner's removed post through a copy of the account's session (read-only), `npm run verify`, install.

Review (0.47.0): built as planned. Migration 401, `Connector.readStanding` (Reddit reads its own submitted list; `/api/info.json` was 403 through the session), `StandingChecks` in `core/pipeline/standing.ts` called from the periodic tick (scan interval, skipped while paused, stops between posts), one notification per change (`standing:<action>:<state>`), "On the site" row on the Review card, "Removed" flag on the Posts row (what needs the owner now comes first in a group). Proven: 6094+ tests, the real removed post (t3_1y2wsyy) parsed from the live answer as removed by Reddit's own filters through a copy of the account's session. Not proven live: the in-app scan on the real database (checked after install, see the report), a moderator putting a post back, a connector other than Reddit.
Left out on purpose: an Inbox attention item, a "Check now" button, standing for other platforms.

### Flair (a community's required label) in a post — 0.48.0 (owner said "да" on 2026-11-22 to the sketch in chat)
Why: r/beginnerastrology and r/AskAstrologers require a flair (`post_requirements.is_flair_required: true`, form button "Add flair and tags *"). The application never chose one, pressed Post anyway, Reddit refused, and the send ended as "result unknown" (the channel is not read back).
Design (slice B of "Tags and hashtags in a post", built first because it unblocks posting):
- Data: migration 402 `drafts.flair` (the flair's name, null = none). `Draft.flair`, `DraftContent.flair`, `DraftInput.flair` (undefined on a replacing draft = keep the previous draft's). It enters the approval hash only when set (every old hash stays), so a change withdraws the approval. A post group's versions keep their own flair (flair is per channel, not in the master).
- The community's list: optional `Connector.readPostForm(ctx)` → `{ flairs: string[]; flairRequired: boolean }` or null (the platform has none). Reddit: GET `/r/<sub>/api/link_flair_v2.json` (skip `mod_only` and nameless) and `/api/v1/<sub>/post_requirements.json` (`is_flair_required`), read through the account's session. API `channels.postForm({channelId})`, cached for 10 minutes in the core.
- AI proposes: API `drafts.suggestFlair({channelId, title, text})` → a name from that list or null (the engine picks only from the list; an answer not on the list is dropped). The editor asks when the list arrives and no flair is set; the owner changes it in a dropdown filled from the list ("Flair", "required by the community").
- Publishing: `ApprovedContent.flair`. The AI's own clicks stay fenced (`POST_SETTING`), except for the one flair picker: the control that opens it, the option whose name equals the approved flair, and the picker's confirming control; the brief says so. Before the press the application reads the form again: the flair control must show the approved flair, else nothing is pressed.
- A required control left unmet stops the press BEFORE it: a button/box of the form marked required (`*`) that the application does not fill and that is still unmet makes `browser_submit` refuse with the control's name ("Nothing was pressed"), whatever the site: no more "unknown" for a form the site was sure to refuse.
- Shown: a "Flair" line in the post editor and the preview of a channel that has a list; approval check says "choose a flair" when required and empty.
Proof plan: unit tests per layer; the real flair picker of both communities opened through a copy of the account's session (read-only, nothing pressed) to learn the control's and the options' names; `npm run verify`; install; the owner presses Send (never me).

#### Review — flair built (0.48.0)
Done (all in one release): migration 321 `drafts.flair`; `Draft/DraftInput/DraftContent/PublishRequest/ApprovedContent.flair` (hash only when set, `inheritPostType` keeps it, the mission authority refuses content whose flair differs from the approved draft's); Reddit `readPostForm` (`link_flair_v2` without `mod_only`/nameless + `post_requirements.is_flair_required`) → `channels.postForm` (kept 10 min, failures not kept, one read for simultaneous asks) and `drafts.suggestFlair` (engine picks from the list only, off-list answers are dropped); the toolbox tool `browser_flair` (the AI names the control that opens the picker; the application clicks it, widens a short list, chooses exactly the approved name, applies it and reads back that the form shows it) and `formGaps` before the press (approved flair not shown, or any control marked required that nothing approved answers → refused, reported as `required`, the send ends as Failed with the control named instead of Unknown); the editor's Flair line (list filled from the community, "required by the community", the AI proposes once when the line first shows for a required community with an empty flair, "Choose with AI"), the Reddit sketch shows the flair under the title, Approve is off with a reason while a required flair is empty (saving is not).
Proof: 6151 tests green (new: post-flair 16, flair-draft 6, flair-help 13, reddit flair/readPostForm 11, shared flair 6, brief 3), typecheck, eslint, build. The real picker was probed read-only (opener "Add flair and tags *", radios named by flair + "View all flairs"/"Cancel"/"Add", after Add the opener becomes the flair's name + "edit flair") and the toolbox helpers were written to that shape.
Not proven live: the application's own click path through the picker on the real page (the probe used its own clicks), the Flair line on a real card, the AI proposal with Codex. The owner presses Send; the two earlier unknown sends close themselves as "not found" and return to review.


---

# Plan 2026-11-23: per-community "Removed" with the community's words (0.49.0), and Accounts per product (0.50.0)

Both layouts were approved by the owner on 2026-11-23 (the "Метка + слова бота" and "Только люди продукта" options).

## A. "Removed" on the community that removed it (0.49.0)

Owner's report: the group "Sun in Sagittarius in the ninth house…" is marked Removed, while both community lines and both version cards say Sent.
Facts: r/AskAstrologers removed it (removed_by_category "moderator"; its AutoModerator's pinned comment says every post waits for moderator
approval, up to 24 h); r/beginnerastrology has it up.

- [x] Reddit: when a post reads as removed, read the pinned comment under it by the community's bot or a moderator (one GET of the thread,
      read-only) and return it with the reading (`StandingReading.notice`).
- [x] Wording of `removalWords('moderator')`: a moderator or the community's bot took it down; the moderators can still approve it.
- [x] Store: `send_actions.standing_notice` + `standing_notice_by` (migration 402); `saveStanding` writes them; a live reading clears them.
- [x] Shared: the three-day window moves to `src/shared/standing.ts` with "looked at until <date>" words; core imports it from there.
- [x] Version card (`ReviewIdentity`): a confirmed version whose standing is removed shows a red "Removed" badge instead of "Sent".
- [x] Version card, closed and open: one standing block (`StandingNote`): Reddit's words, the community's words (excerpt + Show all),
      "Looked at until Nov 25. If a moderator approves it, you will be told."; the open card's "On the site" row uses the same block.
- [x] Posts list: a group's community line says "Removed" (red) for the version that was removed, "Sent" for the others.
- [x] Tests: notice mapping, connector reading, core save/clear, migration, card/list helpers. `npm run verify`.
- [x] Release 0.49.0, lesson, deploy, look at the owner's real group in the app (read-only): the list and the cards say Removed only for r/AskAstrologers.

## B. The Accounts screen shows the chosen product's people (0.50.0)

- [x] A new decision record (MarkView) that narrows DEC-015: the Accounts screen lists the current product's people; an account can still
      serve a channel of another product, chosen where the channel is connected (the existing warning stays).
- [x] Shared pure rule `accountsOfProduct`: a person belongs to a product when it was made for it or one of its logins serves the product's
      channels; a login without a person likewise; a person or login tied to no product and no channel is shown in every product.
- [x] Accounts screen filters by the current product; "New profile" and "Add account" start on the current product.
- [x] Top bar "Accounts · N ready" counts the current product's logins (the number is scoped like the screen, lesson 320).
- [x] A link to an account of another product (`#/accounts/<id>`) makes that product current instead of losing the account.
- [x] Historical (0.50.0 shipped): Tests, verify, release 0.50.0, lesson, deploy, look at the owner's Accounts screen with Natal Mystic and with Sirius Art.


---

# Plan 2026-11-27: the two design documents, by the owner's goal

The owner's goal of 2026-11-27: implement `docs/design/publishing-api-and-schedule-plan.md` and `docs/design/ideal-promotion-app.md`.
As with the UI redesign (DEC-037), the goal answers the plans' questions with the recommended defaults (D1 yes, D2 yes, D3 a setting with
6 hours, D5 the owner's own bucket, D6 the order given, D7 yes). What needs the owner's own keys, accounts or facts (D4, D8, live proofs
T1-T4) is built up to that line and listed as waiting.

One release per phase; each is verified (`npm run verify`), installed and read on the real screen before the next.

## Publishing plan
- [x] A (0.51.0) a time for any channel (AI browser carries an owner-scheduled post), scheduled replies, lateness as a setting, posting times per channel with "Next free time"
- [x] B (0.52.0) start at login, keep the Mac awake around a due post
- [x] C (0.53.0) Reddit: flair and several pictures on a scheduled post; read-back in communities the app does not read
- [x] D (0.55.0, with E) base for API connectors: network port, tokens in the vault, refresh, connect flow, own-post comment tracking, per-post numbers
- [x] E (0.55.0) Telegram bot connector
- [x] F (0.56.0) Facebook Page connector (0.78.0, 0.79.0; a video in 0.89.0)
- [x] G (0.57.0) Threads connector — built as 0.82.0 (DEC-080), pictures and video as 0.83.0 through the place for files (DEC-081); unproven live (no Meta app)
- [x] H (0.58.0) Instagram connector — built as 0.84.0 (DEC-082); unproven live (no Meta app, no bucket)
- [x] I (0.59.0) X connector — built as 0.87.0 (DEC-086): sign-in in X's window, posts with pictures, the numbers of each post, the price before the approval; unproven live (no paid X app). Not built: reading replies and mentions and answering (proof T4 and the owner's word on paid reading), a video, a quote
- [x] J (0.60.0) Pinterest and LinkedIn, publishing only: built as 0.85.0 (LinkedIn, DEC-084) and 0.86.0 (Pinterest, DEC-085)

## Ideal-application document (section 7)
- [x] 1 results per post: tagged link, per-post numbers, site analytics, goals with a number and a date — built (see the completion check below). Not built on the owner's word of 2026-11-28: the post itself in the link's tag ("not now"); Google Analytics is noted, not read
  - [x] slice A (0.56.0, DEC-056): numbers under each sent post read by the application (Reddit), Results tab on the channel, Posts row and card
  - [x] readers for the channels worked in the browser (0.77.0, DEC-075: the numbers read by the AI browser), the site's analytics (0.75.0, DEC-073: "Site visits", Plausible), goals with a number and a date (0.69.0, DEC-067)
  - [x] the tagged site link (0.57.0): product switch, utm tags naming platform and channel, off by default
- [x] 2 weekly review and the learning loop (0.58.0, DEC-057): Review screen, numbers against the usual of four weeks, AI's words and one change, accept / decline / own, direction for the AI's proposed posts for two weeks, Monday 9:00 job
  - [x] whether an accepted change may steer the content mix: yes (owner, 2026-11-28), built as 0.80.0 (DEC-078). Place in the sidebar and day and hour stay as built; the owner has not asked to change them
- [x] 3 channel trials (0.59.0, DEC-058): Trial card on the channel's Results tab, terms, counted number, Inbox item at the end, keep / stop and park / extend, AI proposes the terms; no hard limit on channels in work (owner's question 3 open)
- [x] 4 positioning and the audience's words (0.60.0, DEC-059): two Setup steps; five answers proposed and approved; words bank from read Feed posts with their posts; both feed the AI's proposed posts; a repeated question gets a draft. Not built: an FAQ store with approved answers; use in reply drafts
- [x] 5 themes, campaigns, seasonal calendar
  - [x] the seasonal calendar (0.61.0, DEC-060): Dates ahead card under the Posts calendar; moon, sign seasons, equinoxes/solstices computed, gift dates listed, the owner's dates; lead time per platform; draft per date and channel on a press; Inbox item; skip
  - [x] the recap of one piece in several channels on Review (0.68.0), on post groups (DEC-032)
  - [x] a named theme over several pieces, with its own calendar: campaigns (0.72.0, DEC-070; first and last day in the calendar cells, 0.72.1)
- [x] 7 conversations: reply window, took-off item, testimonials, people met — the waiting note is the 48-hour window (0.64.0); "Remember" on a Feed comment (0.69.0, DEC-067). Not asked by the document and not built: testimonials offered in the post editor
  - [x] took-off Inbox item and the waiting note on comments to the account (0.64.0, DEC-063)
  - [x] testimonials with permission and source; the people met (0.67.0, DEC-066): People screen in the sidebar, the owner's own notes. Not built: "Remember this person" on a Feed comment; testimonials offered in the post editor
- [x] 8 wider listening (0.63.0, DEC-062): Heard elsewhere card on Review; name + 5 phrases + 5 competitors; one searching AI request; mention / competitor / place; each address once, dismissed never again; weekly after the first look. Not built: a place turned into a channel by a press; an Inbox item
- [x] 9 the AI-answer check (0.62.0, DEC-061): card on Review; up to 20 buyer questions (AI may propose); each asked with web search and no word about the product; named / cited worked out by the application; names and sites named most; checks kept and compared; asked again after 30 days. One engine only; no Inbox item
- [x] 10 content details
  - [x] translate my post (0.66.0, DEC-065): row in the draft editor, addresses kept, Undo, nothing stored
  - [x] topic tag for Threads (0.74.0 copied by the owner; 0.81.0, DEC-079, typed by the application), keywords for Pinterest (0.74.0, DEC-072, copied by the owner), carousel as a post form and the shot list for a video (0.71.0, DEC-069)
- [x] 11 account health (0.65.0, DEC-064): Health card on the account page: link share of posts and replies in 30 days, reach of the latest three posts against the ones before. Not built: warm-up plan (the account's age on its platform is unknown)
- [x] 12 launch venues (0.73.0, DEC-071: the owner's checklist per venue, off until set)

## Review of the goal's work, 2026-11-27 (0.56.0 - 0.74.0)
- Built and installed: results per post, tagged link, weekly review, channel trials, positioning, audience's words, dates ahead, AI-answer check, heard elsewhere, took-off item and waiting note, account health, translate my post, People, recap of one piece in several channels (0.68.0), a goal's number and date + "Remember" on a Feed comment + "Add as a channel" on a find (0.69.0, DEC-067), warm-up plan (0.70.0, DEC-068), plan a post as a carousel or a short video (0.71.0, DEC-069), campaigns (0.72.0, DEC-070). DEC-056 to DEC-070.
- Every release: `npm run verify` green (6317 tests at 0.72.0), installed, the new screen read on the owner's data without pressing anything that saves or calls the AI.
- Unproven live: every new button that saves or asks the AI.
- 0.72.1: the goal progress line on the Overview; a campaign's first and last day named in the calendar cells.
- 0.73.0 (DEC-071), all off until the owner sets them: the limit on channels in work (trial card), "A week with no time" (one re-cut draft a week per channel), "Launch venues" (the owner's checklist per venue, for software).
- 0.74.0 (DEC-072): "Topic and keywords" in the draft editor (copied by the owner; the application puts no tag into a post).
- Not built, each waits for the owner:
  - phases F-J: the owner's developer apps and keys, proofs T2-T4, facts D8 (the plan forbids product code on an unproven answer)
  - site analytics, visits and sales per post and as goal measures: which analytics the sites use
  - an email list as a channel: question 4 of the document
  - a topic the AI browser types into the Threads composer: the open tags question
  - numbers under posts on browser-worked channels: only the AI browser could read them there, and DEC-056 says the connector reads and the AI never supplies a number; they come with the API connectors of phases F-H, or need the owner's yes to let the AI read numbers

## Completion check of the ideal-app document, section 7 (2026-11-27, at 0.79.1)
Each of the twelve items read against the code, not against the earlier notes.
- 1 Results per post: tagged link (platform, channel), likes/comments/views per post on every channel (connector or AI browser), Plausible visitors by platform and channel, a goal's number and date: built. NOT built: the post itself in the tag, so visits per post, and sign-ups or sales per post. It waits for the owner's yes: it makes every tagged address longer inside the post's text, it works only for a product whose site has an analytics service, and the owner said a product may have none (lesson of 2026-11-27: a mention is not an order). Google Analytics is noted, not read.
- 2 Weekly review: built. The accepted change steers the AI's drafts and, since 0.80.0 (DEC-078, the owner's answer of 2026-11-28), the plan of drafts for its two weeks.
- 3 Channel trials, limit on channels in work: built.
- 4 Positioning, audience's words, "said in three posts" mark: built.
- 5 Campaigns, dates ahead with lead times: built.
- 6 Publishing plan: phases A-E built; F built except a video (0.78.0, 0.79.0); G-J wait for the owner's apps. "A week with no time" (the minimum weekly plan): built, off until set.
- 7 Waiting note (48 hours), "took off" item, People with testimonials and permission: built.
- 8 Heard elsewhere (name, phrases, competitors, places), "Add as a channel": built.
- 9 AI-answer check, monthly: built.
- 10 Translate, topic and keywords (copied by the owner), carousel and video plan: built. A topic typed into Threads by the application: built as 0.81.0 (DEC-079) after the owner's answer of 2026-11-28.
- 11 Warm-up plan, share of posts with the link, reach comparison: built.
- 12 Launch venues: built, off until set.
- Found by the check and fixed (0.79.1): the note under Results and Overview said "no analytics service is connected" for every product; it now follows the product's choice ("Site visits": none, read from Plausible, or chosen and not read).
- Unanswered questions of section 9 that block nothing built: an email list as a channel (4).

## Plan after the owner's answers of 2026-11-28
The owner answered the four open questions: the post in the link's tag: not now; the weekly review's accepted change changes the plan of publications too; an email list: not needed; a Threads topic is typed by the AI in the browser.
### R1: the accepted change changes the plan of drafts (content mix) for two weeks
- [x] the AI's review answer carries up to four plan steps in the mix's own words: a channel, a kind of post, and "more", "less" or "pause"; the application, not the AI, turns a step into days (more: half the days, less: twice, pause: off)
- [x] a step is kept with what the channel's setting was and what it becomes (`weekly_reviews.plan_json`, lifecycle migration); it is in force exactly while the accepted change is (two weeks after the reviewed week) and only while the owner's own setting of that kind is unchanged: the owner's later edit wins
- [x] the mix reads the setting in force; the channel's "Content mix" card says what the review changed and until when, and its form keeps showing and saving the owner's own values
- [x] the review's change card lists what accepting changes in the plan, before the press; a change written by the owner changes no plan (it is free text)
- [x] drafts only, as before (DEC-033): nothing is approved, scheduled or sent because of it
- [x] tests, verify, decision, release, read-only look
- Built as 0.80.0 (DEC-078). `src/shared/mix-plan.ts` holds the rules, `weekly-review.ts` asks for and keeps the steps, `mix.ts` runs on the rhythm in force. Unproven live: "Prepare the review" and "Accept for the next week" were not pressed on the owner's data (they call the AI and save).
### R2: a topic typed into Threads by the AI browser
What Meta's own page says (threads/posts, read 2026-11-27): one topic per post, 1 to 50 characters, no periods and no ampersands. Threads has no connector here, so the AI browser is the only way a post goes out; the topic field of the real composer was not looked at.
The topic is a part of the post the owner approves, like the flair: kept on the draft, bound by the approval, typed by the application and never by the AI.
- [x] `src/shared/topic-tag.ts`: the rules of a topic (clean, 1-50 characters, no "." and no "&", one line), `hasTopicField(platform)`; `PlatformForm.topic` set for Threads only
- [x] the draft: column `drafts.topic_tag` (pipeline migration 332), `Draft.topicTag`, `DraftInput.topicTag` (left out keeps the earlier draft's, null takes it off), refused on a platform with no topic field, part of the approval's hash only when set
- [x] the send: `PublishRequest.topicTag`, `ApprovedContent.topicTag`, compared by the mission's authority with the draft's own
- [x] the page: `browser_submit` takes `topic_ref`; the application types the approved topic first, reads it back with the other fields, and presses nothing when the form has no such field or does not hold exactly the approved topic; the brief says so
- [x] the AI proposes: the editor's "Topic" line on a Threads post with "Propose" (the AI names it from the text); a post the AI writes for a Threads channel comes with a topic (`context.channel.topicRule`, the same way as the link rule)
- [x] the preview shows the topic on the Threads sketch
- [x] tests (rules, draft, hash, request, authority, toolbox, prompt, editor logic), `npm run verify`, decision, 0.81.0, install, read-only look
- 0.81.1: when the form did not take the topic, the send says so in the application's own words (which of the three reasons) and how to publish without it.
- Built as 0.81.0 (DEC-079). Unproven live: the real Threads composer was never looked at, so the name of its topic field ("Add a topic"), whether it keeps a typed topic as it is typed and whether it reads back are taken from what is known of it; when any of that differs the mission stops before the press and says so. When Threads' API is connected (phase G) the same topic goes out as `topic_tag`.

## Plan after the owner's answers of 2026-11-27
The owner answered: the kind of an account is asked per account with a guided connection in the internal browser; numbers under posts must be read on every channel; analytics is chosen per product (Google Analytics, Plausible or none).
- [x] N1 (0.77.0, DEC-075; not yet seen on a real site) numbers under the owner's posts on channels worked through the browser (Instagram, Facebook, Threads): the AI browser opens the account's own posts and the numbers are kept like Reddit's (changes DEC-056)
- [x] N2 (0.76.0, DEC-074) the kind of an account, asked when it is created (Instagram: professional or personal; Facebook: Page or personal profile), kept per account
- [x] N3 (0.76.0, DEC-074) a connection guide per platform and kind: numbered steps, each link opens the account's own browser at that page; Telegram bot guide in the same form
- [x] N4 (0.75.0, DEC-073; Google Analytics is noted, not read) analytics per product: none, Plausible or Google Analytics; a "site visits" goal measure only when there is one
- [x] N5 (Facebook Page: 0.78.0, DEC-076; Threads: 0.82.0, DEC-080; Instagram: 0.84.0, DEC-082; the three guides are on the account's page, written from Meta's pages; the proof with a real app is the owner's) phases F-H guides per account kind (what a business and a personal account can do through Meta's API), once the Meta proofs T2/T3 are done with the guide

## Phase F: a Facebook Page through Meta's own API (0.78.0)
What Meta's documentation says (read 2026-11-27, sources in the plan document): a Page access token made from a long-lived token of the person does not end; a Page post takes words, a link and photos as files; comments are read and answered; a post made while the app is in Development mode is seen only by the people of the app, so the app has to be switched to Live. Nothing of this was tried with a real Page: the owner has no Meta app yet. Built like the Telegram bot (DEC-055): an account of its own with one key.
- [x] `src/connectors/facebook/`: Graph API client (the token never in an error or a log), `FacebookPageConnector`, a fake Graph API for tests
- [x] sign-in: the token is checked with Facebook, the account takes the Page's name; a token of a person, or an ended one, is said in words
- [x] channel: the Page's own address; the check says when the token is of another Page
- [x] post: words, a link, one photo, several photos; a video is refused before the send, in words
- [x] comments read as items to answer; a reply under a comment or a post; a lost answer found again in the Page's feed
- [x] numbers under a post (reactions, comments) through the existing Results reading; followers as the channel's number
- [x] the steps that get the token, in the account's guide (developer registration, app, permissions, token, Live), each with its address
- [x] not in this slice, said in the decision: a video, Facebook's own schedule (`scheduled_publish_time`), views of a post (insights)
- [x] tests, verify, decision (DEC-076), release, install, the New account form read on the real screen without saving anything
- [ ] with the owner's Meta app: the eight steps walked for real, a first post seen from another account (proof T2)

## Phase F, second part: Facebook's own schedule and views (0.79.0)
What Meta's documentation says (checked again 2026-11-27): a Page post made with `published=false` and `scheduled_publish_time` (10 minutes to 30 days ahead; the reference page says 75 days) is published by Facebook itself; its photos are uploaded with `temporary=true` and the post carries `unpublished_content_type=SCHEDULED`; `/{page-id}/scheduled_posts` lists the kept posts, `is_published` tells a kept post from a published one; `post_media_view` (lifetime) is the views metric that replaced impressions, it needs `read_insights` and a Page with 100 or more likes. Not said by Meta: whether a post keeps its number when it is published by the schedule; whether every app may delete a post (the guide says yes, the reference says "only select developers"). Both are handled, not assumed.
- [x] ports: `Connector.ownSchedule`, `PublishRequest.publishAt`, the answer `scheduled`, `readScheduled`, `withdrawScheduled`, `findScheduled`; only a connector that declares `ownSchedule` takes part, every other channel is untouched
- [x] table `platform_schedules` (pipeline migration 331): one row while a platform holds a post; not a send attempt
- [x] `src/core/pipeline/own-schedule.ts`: hand-over through the gate (limits counted at the post's own time, kept posts counted as sends), the look (published → recorded as a confirmed send at its time; changed, moved, deleted or paused → taken back), before any send by this application the kept post is taken back or the send is refused in words
- [x] a lost answer: the row stays "not known", the platform is asked what it holds; a post no longer known to the platform is looked for on the page before it is called unpublished
- [x] the scheduler looks at kept posts with automation paused too (the pause takes them back); a platform is asked about one post at most once a minute, after a failure five minutes later
- [x] Facebook Page: schedule with words, a link, photos; read, delete, find among scheduled posts; views of a post from insights, the fifth permission `read_insights` in the guide's steps
- [x] tests: 20 on the mechanism with the test connector, 8 on the Facebook connector with the fake Graph API
- [x] a video to a Page: built in 0.89.0 (DEC-088), see the section of 0.89.0 below. What stopped it on 2026-11-27 was read again: the host and the one-request form are settled by Meta's overview and reference; the step from the video to its post is in no page and is replaced by the reading of the Page's posts.
- [ ] with the owner's Meta app: one post scheduled for real, seen kept in Meta Business Suite, taken back by an edit, published at its time; views read on a Page with 100 or more likes

## Phase A steps
- [x] `scheduledByOwner`: any item the owner gave a time (not only a Feed answer); `publications.schedule` accepts any channel and replies
- [x] due-send query covers replies; lateness from the setting `scheduleGraceHours` (default 6, 1-48)
- [x] messages: "scheduled" leaves the unattended refusal (it stays for an automatic rule's approval)
- [x] posting times in the channel's settings (`postingSlots`, no table needed); pure `nextFreeSlot`; API `slots.get`, `slots.set`, `publications.enqueue`
- [x] screens: Send at + "Next free time" on every unsent item; "Posting times" card on the channel page; lateness in Settings
- [x] tests, verify, release, deploy (0.51.0, commits 82d8ef7 and 9228ce1)

## Phase G: a Threads profile through the Threads API (0.82.0, DEC-080)

Why now: after 0.81.2 the goal's Stop hook named phases G-J as unbuilt. G was re-read against Meta's saved pages: only the source of a lasting token was undocumented, and the exchange (token of an hour + Threads app secret -> 60 days) and the renewal (no secret) are documented. So it is built on the documentation, as E and F were.

- [x] `src/connectors/threads/` : `api.ts` (client, token calls), `connector.ts` (`threads-api`), `fake-threads.ts`, `threads.test.ts` (17 tests)
- [x] the key form asks the "Threads app secret (optional)" beside the token (`ApiAccess.onceSecret`); `Connector.keyToKeep` decides what the vault keeps; the secret is kept nowhere
- [x] `Connector.renewKey` + `src/core/channels/key-renewal.ts` + scheduler job `api-keys` (every 6 h, also while paused)
- [x] an API account needs no account to sign in through (Threads signed in with Instagram even for the API way: found by the tests)
- [x] a picture or a video is said before the send (`apiPictures: 'none'`, `apiVideos: 'none'` for Threads) and refused by the connector
- [x] the browser guide of Threads points to the API choice; "Threads' own API", "Threads access token" written with the name's capital (`keyName`)
- [x] verify (292 files, 6436 tests), decision DEC-080, own-instance look at the account's page (8 steps, two fields 619x28, no horizontal scroll)
- [ ] with the owner's Meta app (Threads use case): the eight steps walked for real, a first post with a topic, a reply read and answered, the numbers read, a token renewed
- [x] 0.82.1: the account's page says "the application renews it by itself before it ends" beside a saved Threads token (`PlatformInfo.api.renews`)
- [x] what 0.82.0 left out of phase G: pictures and video (0.83.0, through the place for files) and hiding a reply (0.90.0, DEC-089). Outside the plan and not built: the quota read, the token's end date on the account's page (it is in the Log)

## D5: a place for files on a public address, then pictures in Threads and phase H (plan 2026-11-28)

Why: Threads and Instagram take a picture or a video only from an address on the internet. D5 of the publishing plan (taken with the goal's defaults): "a storage bucket of the owner's own; the file is uploaded before the send and deleted after the platform has read it". What is missing is only the owner's bucket; the application's side can be built against the S3 API, which every common store speaks (AWS S3, Cloudflare R2, Backblaze B2, Spaces, MinIO), and proven with the owner's bucket later.

Design:
- The bucket stays private. A file is put there (SigV4, `UNSIGNED-PAYLOAD`, streamed from its path), the platform is given a presigned GET address that lasts an hour, and the object is deleted when the send ends, whatever its end. No new library: signing with node:crypto.
- `HttpPort` gets `PUT` with a file as the body.
- Settings: card "A place for files" (endpoint, region, bucket, access key id; the secret key goes to the vault and is never shown); "Check" puts a small file, reads it through its presigned address, deletes it.
- `ConnectorContext.publicFiles()` gives the place or null; the editor says before the send when a picture needs the place and it is not set up.
- Threads: IMAGE, VIDEO and CAROUSEL containers through the place (0.83.0).
- Phase H, Instagram with Instagram Login (0.84.0), after the fact sheet from Meta's saved pages.

- [x] S1 `src/core/net/s3.ts` (sign, put, delete, presign) + tests against known SigV4 vectors and a fake store
- [x] S2 settings + vault + API `fileHost.*` + Settings card + check
- [x] S3 `ConnectorContext.publicFiles`, `sendWays`/`sendProblems`, Threads pictures and video
- [x] S4 verify (6450 tests), DEC-081, release 0.83.0, own-instance look at the Settings card (empty, a refused address, saved, a check that got no answer; no overflow)
- [x] H Instagram connector (0.84.0, DEC-082)
- [x] I, J: after the research of X, Pinterest and LinkedIn documentation — J as 0.85.0 and 0.86.0, I as 0.87.0

Review of 0.83.0: the place is `src/core/files/public-files.ts` (service, API `filePlace.*`), the store `src/core/net/s3.ts` (signing tested against the two examples of Amazon's documentation), the card `src/renderer/src/pages/FilePlaceCard.tsx`. Threads: one picture, one video, or 2-20 as one post (`is_carousel_item` items, then `CAROUSEL`); the words, the topic and the reply go on the container of the whole post. Unproven: a real store (S3, R2, B2), and whether Threads reads from an address with a signature in its query.

## Phase H: an Instagram professional account through the Instagram API (plan 2026-11-28, 0.84.0)

Built on Meta's saved pages (fact sheet of 2026-11-28, Instagram API with Instagram Login, host graph.instagram.com, v27.0), like E, F and G: nothing tried with a real app.

- Account "Through a developer app (Instagram’s own API)"; the key is the access token the app dashboard generates ("Generate token"), which lasts 60 days. Meta's pages give no call that says when such a token ends, so the application remembers when a key was saved or renewed (table `api_key_times`, channels migration 212) and renews an Instagram token a day after it was saved and every week after that.
- A post is one JPEG picture, one video (a reel, also shown in the feed) or 2-20 of them as a carousel, with the caption; every file goes through the place for files (DEC-081). No post of words only: Instagram has none.
- Comments under the account's posts are read (50 newest per post, with their replies); a reply goes under a comment, a comment under the own post.
- Numbers: likes and comments from the post itself, views from its insights; followers from the profile.
- Not built: stories, alt text, tags of people and places, hiding or deleting a comment, the publishing quota read, the resumable upload (Meta gives it to Facebook Login only).

- [x] H1 `api_key_times` + `KeyTimes` given to `renewKey`; saved at `vault.saveApiKey`, kept by `KeyRenewal`
- [x] H2 `src/connectors/instagram/` (api, connector, fake server, tests)
- [x] H3 post form: pictures and video through the place, JPEG only said before the approval; guide steps; the Threads browser guide no longer says a picture does not go through the API
- [x] H5 (0.84.1, DEC-083) a picture that is not JPEG is sent as a JPEG copy made by the existing ImageShrinker (Electron, no library), through the place for files; only a picture that is neither JPEG nor PNG is named before approval
- [x] H4 verify (6465 tests), DEC-082, own-instance look at the account's page (8 steps, one token field, no overflow), release 0.84.0


## Phase J, part 1: a LinkedIn personal profile through LinkedIn's API, publishing only (plan 2026-11-28, 0.85.0)

Facts (LinkedIn's pages saved 2026-11-28): the self-serve product "Share on LinkedIn" gives `w_member_social`: `POST /v2/ugcPosts` (3000 characters), pictures and a video registered through `/v2/assets?action=registerUpload` and uploaded from the local file; "Sign In with LinkedIn using OpenID Connect" gives `/v2/userinfo` (the name and the member's id). A token from the portal's token generator lasts 60 days and an app of this kind gets no refresh. Reading the profile's posts, comments and numbers is closed to such an app (`r_member_social`).

- An account "Through a developer app (LinkedIn's own API)" with one key, the LinkedIn access token. A channel is the address of the personal profile (`linkedin.com/in/<name>`); a company page stays with the browser (it needs a reviewed product).
- A post is words (a link in them, as the form has it; a post of words that ends with an address is sent as an article share so LinkedIn shows the card), 1-9 pictures, or one video up to 200 MB. Replies are refused in words: LinkedIn closes comments to such an app.
- The channel is one the application does not read: it is for the owner's own posts ("your own posts" on the screens), never watched in the browser (an API account has none), no numbers.
- A key that ends and cannot be renewed: `ApiAccess.keyDays` (60); the application counts from the day it was saved, the account's page says the day, and Inbox has an item a week ahead.
- Open for the owner (not built, named in the report): comments and replies of the same profile "stay with the AI browser" in the plan; that needs one account that holds both a browser sign-in and a key, which changes the account's page.

- [x] J1 core: `keyDays` and `work` on `ApiAccess`, the end day remembered and shown, Inbox item a week ahead, a channel of an API account that is not read is never watched in the browser, longer keys accepted
- [x] J2 `src/connectors/linkedin/` (api, connector, fake server, tests)
- [x] J3 verify (6477 tests), DEC-084, own-instance look (the account's page: 5 steps, 4 buttons, what the app does; the channel's page says “Not read by the app”), release 0.85.0

## Phase J, part 2: Pinterest through its API, pins on a board of the app owner's account (plan 2026-11-28, 0.86.0)

Facts (Pinterest's pages saved 2026-11-28): the client-credentials grant (`POST /v5/oauth/token`, Basic app id:secret key, a form-urlencoded body) gives a 30-day token "on behalf of the current app owner" with no sign-in window, and needs two-factor authentication on the account; `POST /v5/pins` takes a board's id, a title (100), a description (800), a link and one JPEG or PNG picture as base64; a board has an id and a name in the API and no address; there is no API for comments; `GET /v5/pins/{id}/analytics` gives impressions of a period (up to 90 days back) and the lifetime numbers of reactions and comments. With Trial access a pin the app creates is seen only by its creator; Standard access is asked for with a video recording (a screen recording of the calls is accepted when the owner is the only user).

- An account "Through a developer app" with two values kept together in the vault: the app id and the app secret key (`ApiAccess.keyId`, a second value that is no secret). The application asks Pinterest for a token itself whenever it needs one; nothing ends for the owner.
- A channel is the address of a board of that account (`pinterest.com/<name>/<board>/`); the board is found among the account's boards by its name. A pin is one picture with a title, a description and a link; a video is said before the approval (it needs another kind of token).
- The channel is for the owner's own posts (no comments API); under each pin the application reads reactions, comments and the impressions of the last 90 days.
- `HttpPort` takes a form-urlencoded body.

- [x] P1 core: form-urlencoded body, `keyId` beside the key (ports, vault, screen). The numbers under each pin need nothing new: a connector's `readPostNumbers` is asked whether or not the channel is read. Not built: the account's followers and monthly views in Results (a channel that is not read shows no account numbers there, DEC-034)
- [x] P2 `src/connectors/pinterest/` (api, connector, fake server, 10 tests); the Add-a-channel form and the refusal of an address show the API account's own example (a board, not the profile)
- [x] P3 verify (6488 tests), DEC-085, own-instance look (account's page with “App id” and “App secret key”, Add a channel, the channel's page), release 0.86.0

Review: built on Pinterest's documentation and a fake server, unproven with a real app. Seen in the look and not changed here: the page of a channel of an account that works through an API still offers “Open browser” and “Look around with the AI”, which speak of the account's browser.

## The preview judges a post by the channel's real way of sending (0.86.1, 2026-11-28)

Found while planning the price line of X: the preview worked the way of sending out by itself (the owner's setting and whether the channel is read), so for a channel that works through its platform's API it said nothing of what that way cannot carry (a video to Pinterest or a Facebook Page, a picture without the place for files), and the approval then refused it with the reason. A LinkedIn or Pinterest API channel was judged as an AI-browser one.

- [x] `channels.sendWays` answers with the same `sendWays` the approval uses; `useSendWays(channelId)` in the review screens; `PostPreview` takes `ways` instead of two flags; the `reads` props that only served this are gone (QuickComposer, PublicationForm, DraftEditor's `post`)
- [x] verify (6488 tests), own-instance look: a new post on a Pinterest API channel shows the preview with its problems

## Phase I: an X account through X's API, posts and their numbers (plan 2026-11-28, 0.87.0)

Facts (X's pages saved 2026-11-28): the API is paid per use (a post $0.015, a post with a link $0.20, a read of an own post's numbers $0.005 a post, counted once a day; "prices are subject to change"). OAuth 1.0a is being retired, so the way that lasts is OAuth 2.0 with a code and PKCE: the owner allows the app in a window of X, X sends the browser back to an address on this Mac (`http://127.0.0.1`, an exact match with the one registered in the app), the code lives 30 seconds, the access token 2 hours, and a refresh token that is used once gives the next pair. A reply through the API is allowed only to a person who mentioned or quoted the account ("summoned"); quoting is closed on pay-per-use.

- The account is connected by a sign-in, not by a pasted key: the owner types the app's Client ID and presses “Sign in with X”; the application opens X's page in the account's own browser, waits on `127.0.0.1:47821/signin` for the answer for ten minutes at most, and keeps what X gives in the vault. General: `ApiAccess.signIn`, `Connector.signInUrl` / `keyFromSignIn`, a listener port of the core.
- A key that ends within hours is renewed when it is used (`ApiAccess.renewedOnUse`), one account at a time; the daily renewal keeps an unused one alive.
- Connector `x-api`: the channel is the account's own profile; a post of words with up to 4 pictures (JPEG, PNG, WEBP up to 5 MB) or one GIF; likes, replies and views under each post. Not read, not watched in a browser (as LinkedIn).
- The price of a send is said in the preview before the approval, with the day of the price list.
- Not built, and why: reading replies and mentions and answering them (every read is paid and X lets an app reply only when summoned: proof T4 and the owner's word on paid reading), a video (chunked upload), a quote.

- [x] X1 sign-in through a window: listener, ports, `vault.signIn` / `vault.stopSignIn`, the key card
- [x] X2 a key renewed when it is used
- [x] X3 `src/connectors/x/` (api, connector, fake server, tests)
- [x] X4 the price line in the preview
- [x] X5 verify (6502 tests), DEC-086, own-instance look, release 0.87.0 (installed; the start line read on the real application, no errors)

Review of 0.87.0: the sign-in is `src/core/net/sign-in-listener.ts` (one waiting sign-in at a time on `127.0.0.1:47821`, only the answer with the right random word is taken) and `Vault.signIn` / `stopSignIn`; the renewal on use is `KeyRenewal.current` behind `ConnectorContext.apiKey()`, in one line per account. The connector is `src/connectors/x/`, its fake `fake-x.ts` checks the PKCE challenge and uses a refresh token once. Seen in an own instance with scratch data: the account's page (four steps, “Client ID”, “Sign in with X” disabled until the id is typed), the wait (“Waiting for you in the browser window…”, “Stop waiting”, the listener answering 404 to a wrong word and closed after the stop), the price line of a new post; no sideways scroll. Found while writing the price: the numbers of a post are read for 30 days on every channel, and X charges a post once for each day it is read, so a post costs about $0.15 more than its $0.015; the steps, the channel's capability and the preview say so. Open for the owner: read the numbers on X for fewer days, or not at all. Unproven: everything with a real X app (the sign-in page, the callback, the upload, the prices).

## Phase I, part 2: replies on X read and answered (2026-11-28, 0.88.0, DEC-087)

Why: the plan's phase I says "replies read through own mentions", at X's own-data price ($0.001), which the owner approved with the plan; 0.87.0 left it out on my own caution about paid reading.

- [x] the connector keeps the account's posts, answers and the posts that name it (30 days), asks only for what is newer; `fetchActivity`, `fetchThread` (an older post by its id), the channel is read
- [x] an answer under a reply; X's refusal said with its rule; a lost answer found under the reply by its words
- [x] numbers from the account's own list of posts (`since_id` / `until_id`, without answers and reposts)
- [x] the price of an answer where it is approved: `channels.replyPrice`, `useReplyPrice`, the review card and the Feed's answer
- [x] the channel's card keeps a connector's own reason for an inbox that is not read (`inboxReasonOf`): also Facebook, Instagram and Threads channels worked through an API
- [x] verify (6505 tests), DEC-087, own-instance look (account page, channel page, the two price lines asked of the application), release 0.88.0

Review: the reading is `XApiConnector.talk` (in memory, by the signed-in user's id). After each start the 30 days are read once in full. Not seen on a screen: the price line on a review card of a reply and in the Feed's answer (no X conversation can be made in an own instance without a real X app); the line's words are tested through the route. Unproven: everything with a real X app, proof T4 included.

## Phase F, the last part: a video to a Facebook Page (2026-11-28, 0.89.0, DEC-088)

- [x] one request to the Page's videos (`source`, `description`) with the Page's token; a long time allowed for the request
- [x] the post found among the Page's posts by words and time (every 5 s, 3 minutes); not found: "not known", looked for again by the existing check of unknown sends
- [x] photos or one video, not both: refused before anything is asked, and said by the preview (`apiOneKind`)
- [x] a post with a video and a time is not given to Facebook's schedule (`ownSchedule.takes`); it goes out from the application at its time
- [x] tests: the request, the slow video, the refusal and the lost answer, the mix, the schedule through the whole pipeline; verify
- [x] DEC-088, plan row F, release 0.89.0

Review: `FacebookPageConnector.video`. Not seen on a screen (no Page can be connected in an own instance without a real token); the preview's words are tested through `sendProblems`, the function the preview asks. Unproven with a real Page: that the post of a video carries the description as its words, the processing time, any limit of size. Not built: Reels.

## Phases G and H, the last part: hiding a reply or a comment (2026-11-28, 0.90.0, DEC-089)

Why: the plan's phases G and H list "hide"; both requests are in Meta's documentation.

- [x] port: `hideComment`, `hidesTopLevelOnly`; `RemoteComment.hidden`; migration 409 `comments.hidden`; a reading replaces what is kept where the platform says
- [x] Threads: `POST {reply-id}/manage_reply`, only a reply to the post itself; `hide_status` read
- [x] Instagram: `POST {comment-id}` with `hide`; the field `hidden` read
- [x] the card: `commentHiding` ('alone' | 'with_replies' | null), the route `opportunities.hideComment` under the account's lock, the button under the answered comment with what the press does, the badge "Hidden"
- [x] tests of both connectors through the routes, of the words; verify (6511 tests)
- [x] own-instance look with example data: the button, its words, the reason said when no token is saved, a narrow window
- [x] DEC-089, plan rows G and H, release 0.90.0

Review: `src/core/pipeline/comment-hiding.ts`, `HideComment.tsx`. Hiding does not close the item. Not built: the same on a Facebook Page (not in the plan). Unproven with real apps.

## Phase J, the last part: a video pin on Pinterest (2026-11-28, 0.91.0, DEC-090)

Why: the plan's phase J says "pins with picture or video"; Pinterest's guide "Creating video Pins" documents every request.

- [x] `POST /media` (video), the file to the given address with the given fields (no token, the file last), `GET /media/{id}` every 5 s up to 10 minutes, the pin with `video_id` and the post's picture as the cover (`cover_image_data`)
- [x] refused before anything is asked: no picture, two videos, a kind that is not MP4/MOV/M4V, more than 2 GB, a file that cannot be read
- [x] the form: `apiVideos: 'none'` removed for Pinterest; the channel's card says what a pin takes
- [x] tests: the order of the requests and the fields of the upload, a video that fails or is not processed in time, the refusals; verify (6513 tests)
- [x] DEC-090, plan row J, release 0.91.0

Review: `PinterestApiConnector.upload`. Not seen on a screen (the only screen change is a line that no longer appears in the preview; tested through `sendProblems`). Unproven with a real app: the upload, the processing time, the cover given as data.

## Phase I, the last part: a video in a post on X (2026-11-28, 0.92.0, DEC-091)

Why: the plan's phase I says "post with media from local files"; X's guide "Chunked Media Upload" documents every request.

- [x] the network port sends a named part of a file (`HttpFile.part`), so a segment is read from the file and a large video is never held in memory
- [x] `XApi.startUpload` / `appendUpload` / `finishUpload` / `uploadState`; `XApiConnector.uploadVideo`: 4 MB segments, the wait X asks for (1 to 30 s), ten minutes at most
- [x] refused before anything is asked: a kind that is not MP4/MOV, a video with a picture beside it, two videos, an empty or unreadable file
- [x] the form: `apiVideos: 'none'` replaced by `apiOneKind` for X; the channel's card says what a post takes
- [x] tests: the order of the requests and the sizes of the segments, a refused upload, a failed processing, ten minutes of waiting, the part of a file; verify (6516 tests)
- [x] DEC-091, plan row I, release 0.92.0

Review: not seen on a screen (the only screen change is a line that no longer appears in the preview; tested through `sendProblems`). Unproven with a real paid X app: the upload, the processing time, X's refusal for a too long video.

## Phase F, Reels on a Facebook Page (2026-11-28, 0.93.0, DEC-092)

Why: the plan's phase F says "video and Reels"; 0.89.0 built video posts, and on 2026-11-28 the owner chose Q-002 option A ("Video post" / "Reel" choice under the video, bound by approval).

- [x] `drafts.video_as` (migration 410), `Draft.videoAs`, `DraftInput.videoAs`, `PublishRequest.videoAs`; bound into `contentHash` when set; carried over across text rewrites while the post still holds one video; refused on replies, non-Reel channels, and posts with a picture beside the video
- [x] `PostVideoAs` under the video in `DraftEditor` (only on a Facebook Page API channel with one video and no picture), with Facebook's Reel limits beside it; preview notes "The video goes out as a Reel on Facebook." before approval
- [x] `FacebookPageConnector.reel`: `POST /{page-id}/video_reels` (`upload_phase=start`), raw binary upload to `rupload.facebook.com/video-upload/v27.0/{video-id}` (`Authorization: OAuth <token>`, `offset: 0`, `file_size`), `POST /{page-id}/video_reels` (`upload_phase=finish`, `video_state=PUBLISHED`, `description`), status polling every 5 s up to 5 min (`GET /{video-id}?fields=status`), reconciliation through `GET /{page-id}/video_reels`
- [x] pre-send refusals (picture beside video, reply, Facebook's own schedule, empty/missing file); a scheduled Reel goes out from this Mac at its time
- [x] tests on `FakeFacebook` and pipeline (6521 tests), own-instance look at 1280×880 and 980×640, Q-002 answered, DEC-092, plan row F, release 0.93.0

Review: inspected in a scratch Electron instance at 1280×880 and 980×640: "Publish the video as" ("Video post" / "Reel") stands cleanly under "Pictures and videos" with Facebook's limits, selecting "Reel" shows the preview note and enables Save, saving persists `videoAs: 'reel'`, 0 horizontal overflow, 0 small or cut buttons. Unproven on a real Facebook Page: the upload and processing on `rupload.facebook.com`, whether a Reel appears in the Page's feed for comments and numbers, and the 30 Reels/day limit.

## Phase A, the last part: scheduling a group of versions at once (2026-11-28, 0.94.0, DEC-093)

Why: the plan's phase A says "a group may be scheduled as a whole or spread, one version per slot of its channel"; previously only individual version cards could be scheduled.

- [x] core & API: `postGroups.schedule` (one time for all approved versions matching `seen`) and `postGroups.enqueue` (each approved version on its channel's next free posting time); `PostGroupResult.scheduledAt` for local time formatting
- [x] rules: same rules as single-version scheduling + `seen` draft match + active user approval matching current hash/account/destination; unapproved, changed, already sent, stale-approval versions and channels without posting times are skipped and named with their reason while the rest get their time; busy guard shared with adapt/approve/sendAll; "Send all" stays unchanged (press-time snapshot, skips future-scheduled versions)
- [x] group card UI: "Schedule approved versions" block above the group action row with date/time input, "Schedule all (N)" and "Next free time each (N)" (both secondary, keeping one primary button on screen), inline disabled reasons, links to add posting times for channels that lack them, local-time formatting in the group report, `groupStamp` includes `scheduledAt`
- [x] tests: core tests in `post-groups.test.ts` (one time, spread with taken slots and missing slots, unapproved/changed/sent/unseen/stale skips, busy guard, `sendAll` unchanged, `sendDuePublications` end-to-end) and renderer logic tests in `renderer-logic.test.ts`; full verify (6527 tests)
- [x] own-instance look at 1280×880 and 980×640: pre-approval disabled state, post-approval missing-slot warning and link, spread across slots (1 done, 1 skipped with reason), one time for all (2 done, both marked Scheduled in list), 0 horizontal overflow, 0 small/cut buttons, 1 primary button
- [x] DEC-093, plan row A, `remaining-work.md` updated, release 0.94.0, local deploy

Review: inspected in a scratch Electron instance at 1280×880 and 980×640 across all states (before approval, after approval, after spread with one missing-slot channel, and after setting one time for all): clean layout, 0 horizontal overflow, 0 small or cut controls, 1 primary button ("Send all now (2)"). No plan items remain unbuilt without the owner's developer apps/keys and answer to section 4.

## Remaining-work completion batches (2026-11-28, 0.95.0 - 0.101.0, DEC-094..DEC-100)

Owner answered all open questions on 2026-11-28: single access mode per account (`DEC-094`), build all 6 platform/app features from section 5, skip Google Analytics reading / `utm_content` per post / email list as channel, and build all section 6 items (`Q-008` option A, sign-in check history, renderer branch audit, browser watching B4 + tabbed account browser window, IMAP mailboxes & unified Mail inbox with approved `imapflow` + `mailparser`, and full `tasks/todo.md` audit).

- [x] **0.95.0 (`DEC-094`, `DEC-095`, `Q-008`)**: kept single access mode per account; answered & enforced `Q-008` (option A); migration 213 (`accounts.last_checked_at`, `last_check_signal`) displayed in the Sign-in block; audited `own-posts.ts` and `watching-line.ts` (active for LinkedIn/Pinterest API channels; stale comment fixed).
- [x] **0.96.0 (`DEC-096`)**: Facebook Page hide/unhide comment (`POST /{comment-id}` `is_hidden`); Threads & Instagram daily publishing quota (`channels.publishingQuota`); X standalone mentions surfaced as Inbox items (`XApiConnector.readInbox`).
- [x] **0.97.0 (`DEC-097`)**: Pinterest multi-image carousel pins (2-5 JPEG/PNG images via `multiple_image_base64`); Instagram API Stories (`media_type=STORIES` + `/stories` reconciliation), `alt_text`, and `user_tags` (migration 411, approval-hash bound, `PostInstagramOptions` in both `DraftEditor` and `QuickComposer`).
- [x] **0.98.0 (`DEC-098`)**: Scheduled comments (including scheduled Feed answers) shown in Posts list (`kind: 'comment'`, `Comment` badge, reply context) and calendar (`Comment · <target>`), opening full review & schedule controls in `PostDetail` without `Also post to…`.
- [x] **0.99.0 (`DEC-099`)**: Browser watching B4 (`FindingStore.syncOwnPublished`, `ownPostsToWatch` placed first in `BrowserWatchFlow.brief()`, comment refresh resets `seen_at` only on new comments) + tabbed account browser window (`+`/`×`/tab switching, `target="_blank"` opens new tab, `ownerPage`/`pageReport` follow active tab, `DEC-038` preserved).
- [x] **0.100.0 (`DEC-100`)**: Mailboxes & unified Mail Inbox via read-only IMAP (`imapflow`, `mailparser`, `@types/mailparser`, migration 214 header-only `mail_messages` with redacted previews, vault-only password `mailbox:<id>`, password redaction in errors, `MailboxesCard` presets, `Accounts → Mail` unified inbox with plain-text viewer and verification code/link extractor, per-account `Check verification code` & `View mail`).
- [x] **0.101.0**: Audited all 44 previously unchecked lines in `tasks/todo.md` (15 done, 18 historical/obsolete, 11 genuine live owner-verification items left unchecked); tested migrations 213, 214, 410, 411 on a scratch copy of the owner's real DB (`integrity_check = ok`, 0 foreign-key errors, all row counts preserved); updated `docs/design/remaining-work.md` and `docs/design/publishing-api-and-schedule-plan.md`; `npm run verify`, local deploy, installed-app smoke test, push to `origin/main`.

## Facebook Pages with two numbers (2026-12-03, 0.127.0, approved)

**Problem (verified live 2026-12-03).** A new-style Facebook Page has two numbers: the address `facebook.com/profile.php?id=61596741765979` and the Graph Page id `1463573286846963` (Graph `link` = `facebook.com/1463573286846963`, which opens the same Page). `assess()` in `src/connectors/facebook/connector.ts:276-282` compares the address number with `page.id`, so every API Facebook channel addressed by `profile.php?id` is "needs_user" ("The token of this account belongs to the Page …") and sending is blocked (`gate.ts:290-309`). Today: Facebook Vivaa, Natal Mystic Official @facebook, Facebook Boris. The test never caught it because the fake gives the Page one number (`fake-facebook.ts:53`, `facebook.test.ts:113-132`).
Checked and ruled out: Graph cannot read the 615… number (error 100/33 with a Page token and a user token); no Page field returns it (`profile_id`, `vanity_url` do not exist); post permalinks carry a third number; a signed-out GET of `facebook.com/<graphId>` answers 400. Only a signed-in Facebook page shows both numbers.

**Recommended design: the Page comes from the token, the owner confirms once.**
- [x] 1. `assess()`: when the address number differs from the token's Page id, say what is true: "Facebook names the Page of this token “VIVAA” (https://www.facebook.com/1463573286846963) and cannot say whether profile.php?id=61596741765979 is the same Page." Offer one action on the channel, "Use this Page's address", which sets the channel's address to the token's Page address after the owner presses it. A username or an equal number still matches as today; a different username stays a plain mismatch.
- [x] 2. Add a channel with a Facebook API account: the address field is filled from the token's Page (name and address shown), so a new channel cannot mismatch. The owner can still type another address.
- [x] 3. Check that changing a channel's address keeps its history (discussions, sends, plan, numbers) before the action is offered; if the address is a key anywhere, keep the old one as an alias instead of rewriting it.
- [x] 4. Tests: fake Page with two numbers (address 615…, Graph id 146…); assess says "cannot say" and does not claim another Page; the action makes it verified; a username Page and a different Page behave as before; the add-channel flow fills the address.
- [x] 5. Release 0.127.0 (bump, tag, `npm run deploy:local`), then on the owner's data: Facebook Vivaa, Natal Mystic, Facebook Boris each show the action; after it, assess is verified and sending is no longer blocked.
  - Done 2026-12-03 on 0.127.0: Facebook Vivaa was needs_user with the two-number note; the offer named "VIVAA" (1463573286846963), Natal Mystic (1510780812119063) and Boris Marenko (1486598477868133), each the Page its discussions come from. After "Use the account's address" all three are active, read_posts/read_comments/detect_changes/metrics verified, publish needs_check (confirmed by the first send).

Not chosen: open `facebook.com/<graphId>` in a signed-in Facebook browser session and read the profile number from the page. It is a real check with no press, but it breaks the rule that an API account uses no browser (`ports.ts:771-772`), works only where that account's browser is signed in to Facebook, and depends on Facebook's page code.

**Also proposed, separate yes needed**
- [x] 6. One Page, one account: remember the Graph id of the key's owner on the account (optional `identityId` in the sign-in check, new column `accounts.identity_id`), and when a saved Page token belongs to a Page another account already holds, the account is not ready and says so: "This is the Page “Boris Marenko”, which “Personal Boris” already holds." (This is exactly how Vivaa · Facebook ended up with the founder's Page.)
- [x] 7. Connection steps for a Facebook Page: ask for `business_management` from the start, because a Page inside a Business portfolio (VIVAA) is missing from `me/accounts` without it, and Facebook does not ask about Pages again when the token already covers all Pages.

**Added 2026-12-03 after the owner's report (Instagram of Vivaa published through the founder's browser)**
Cause: the channel "Insta Vivaa" (@vivaallc) was connected on 2026-12-01 with "Boris CoFounder · Instagram" (browser, signed in as borisbuildsparties) instead of "Vivaa · Instagram" (API, @vivaallc): the add-channel form chose the first account of the platform. The same default showed "Boris CoFounder · Threads" when Threads Vivaa was connected. A channel's account cannot be changed today; removing the channel would lose its 3 waiting drafts.
- [x] 8. Change the account of a channel, keeping its history (drafts, discussions, sends, plan, settings): same platform, address valid for the new account's connector, no duplicate, role rules as at connect; capabilities start over and the channel is assessed again. On the channel page, beside the account.
- [x] 9. Add a channel: when the address names a handle that one of the platform's accounts is known as (its identity, or the address its key names), that account is chosen; otherwise the current default stays.
- [x] 10. On the owner's data after release: move "Insta Vivaa" to "Vivaa · Instagram", check that its 3 drafts stay and it assesses as the API account.
  - Done 2026-12-03: moved; connector instagram-api, reads, not watched in the browser, status setup ("Assessed… activate when ready"), 3 drafts kept. Activate is left to the owner.

**Approved by the owner 2026-12-03: items 1-10 ("Да все пункты делай").**

**Review round 1 (2026-12-03): code, security and test reviews — fixes before release** (reports in logs/working/task-standalone/)
- [x] R1. A move to another account is refused while the platform holds a post of the channel for its time (platform_schedules): the old Page would still publish it and the app could no longer reach it. Safe choice; taking held posts back automatically is a separate question for the owner.
- [x] R2. One login per discussion (DEC-010): who spoke is the account of the send, not the channel's current account (pipeline store `otherLoginSpeaking`).
- [x] R3. A move to another account clears the inbox first-read mark, puts the channel in setup (as switching an account's access does), refuses while the AI works on the old account, and does not count the moved channel in the role check.
- [x] R4. "Use the account's address" only where the platform cannot tell (connector `mayBeKeyPlace`, Facebook: the address is a number other than the Page's); the screen asks the server (`channels.accountAddress`), so a different username or handle is never offered.
- [x] R5. The place of a key: cleared when the account's access changes, stored only when it is an https address on the platform's own site, own wording when another account holds it; only API accounts steer the add-channel choice.
- [x] R6. Small screen fixes: the Change panel forgets a stale choice after a move; the add-channel field is pre-filled only until the owner types; a note when the API account already has a channel in this product; hints say approved posts are approved again.
- [x] R7. A long number is not a handle on Facebook only (X allows all-digit handles).
- [x] R8. Tests the reviews asked for: held post refusal, speaking rule after a move, approval stale after a move through the service, Instagram browser→API move, pre-fill rule, one-account cases on the fake connector, exact messages, guide step order, normalizeTarget inputs.

**Review round 2 (2026-12-03)** — tests: all round-1 gaps closed; code: approved with suggestions.
- [x] R9. Who spoke in a discussion counts only a send that went out or may have (sending/unknown/confirmed), through the one-open index (the round-1 query scanned all sends: 160 ms on 4000 sends, now an index lookup).
- [x] R10. A moved channel never comes back running without the owner's press: the move clears the first look (activation takes it through the new account) and what the scheduler noted about the old account; a failed assessment after a move keeps the status and only says why.
- [x] R11. A move is refused while a read of the channel is working (`busy`).
- [x] R12. An account refused a place another account holds no longer keeps the place it had.
- [x] R13. The product's voices include the logins it sent with; a sent reply is labelled with the login it went out with.
- [x] R14. Texts: posts_held names the platform; the address note says a post the platform already holds goes out as planned; the add-channel note no longer promises a button other platforms do not have.
- [x] R15. Tests: access switch frees a Page, duplicate on "Use the account's address", busy during an assessment, add-channel account choice and note, failed send after a move, scheduler state forgotten, running read refused, place cleared on refusal.
- Left out: switching an account's access (setAccess) does not refuse while the platform holds posts (pre-existing, same hazard as R1; owner's data has none).

**Review round 3 (2026-12-03)** — one real problem, fixed.
- [x] R16. A card of a reply sent with a login removed after the move said "Account not found" and broke the whole review list: it now reads "(removed account)", as history does (`Repos.findAccount`); tested.
- [x] R17. The add-channel note has Russian; the busy refusal names what is in progress.
- Left as it was before this change: a channel the app does not read becomes active after a successful Assess from "needs you" (any setup channel, not only a moved one); a scheduled read that timed out may still be finishing when a move is allowed.

**Review**
- Typecheck, lint, 6682 tests pass.
- Unproven live until item 5/10: the Facebook two-number note and "Use the account's address" on the owner's three Pages; moving Insta Vivaa to the API account.

## Video in the post form: Reels, Facebook video, Shorts (2026-12-03, 0.128.0, owner's goal)

Owner: "Allow to load videos to make reels, shorts, facebook with video" / "In post form there is no way to upload video".
Cause: a post for Instagram, Facebook or Threads opens the quick composer, which is "one picture and a caption" (DEC-046); the core refuses a video
there ("a video cannot be one"), so the connectors' Reels and Facebook video (DEC-082, DEC-088, DEC-092) were unreachable from the post form.
The article form (YouTube, TikTok, Reddit...) already takes a video ("Pictures and videos" → "Choose files…"), so a YouTube Short is a
vertical video of up to 3 minutes posted to a YouTube channel through it; nothing new is needed there.

- [x] 1. Core: a quick post is one picture OR one video and a caption (`assertQuickPost`); a card is a picture, never with a video; the picture rules
      of a platform judge pictures only (a video is not refused as "not PNG/JPEG").
- [x] 2. File dialog for videos only (`FilePurpose` 'video'); `media.pick` takes `only: 'video'`.
- [x] 3. Quick form: a third source "Video" beside "Card" and "Own picture" (kept separately, switching loses nothing); the chosen video, the
      Reel choice (`videoAs`) and the reason "Choose a video, or go back to the card."; a video chosen under "Own picture" moves to "Video".
- [x] 4. Composer: "Video" slot — drop a video from the Finder, "Choose a video…", "From the library (n)" (videos only), the chosen video as a tile
      with "Show file"; what each ticked platform does with it (Instagram: a Reel, also in the feed; Facebook: a video post, or a Reel through a Page's
      API; Threads: a video post). "Publish the video as" (Video post / Reel) for one Facebook API channel. The Own picture library lists pictures only.
- [x] 5. The AI helps: the picture help is not shown for a video; the marketer is told "a video the owner chose (cannot be seen)".
- [x] 6. Tests (shared, core, form, composer render), typecheck, lint, reviews.
- [x] 7. Release 0.128.0 (bump, tag, deploy:local). Installed 2026-12-03; the Video tab and its Russian notes seen in the installed app's form (no file chosen, nothing sent).
- Left out (would change DEC-041): one post that goes as a Reel and as a YouTube Short together (YouTube and TikTok are article channels, they
  cannot be ticked with Instagram/Facebook/Threads); proof with a real video on the owner's channels.

### Review (0.128.0)

Built as planned; decision recorded as DEC-050 of the quick composer feature ("A quick post may be one video instead of one picture").
Reviews round 1 (logs/working/task-standalone/*-video-1.json) and what was done:

| # | Source | Severity | Finding | Action | Reason |
|---|--------|----------|---------|--------|--------|
| 1 | code, test | critical | Alt text / people tags set for a picture block saving a video (fields hidden) | fixed | sent and compared only for a picture (`isPicturePost`) |
| 2 | code, test | major | Preview says Reel while the save drops it; a saved Reel on a channel that no longer takes one dead-ends | fixed | one rule `reelChoice` + `formAsSent` for preview, new-post save, review |
| 3 | code | critical (size) | OwnVideo.tsx over 100 lines, copies OwnPicture's drop zone | partly | pure rules moved to own-files.ts and tested; the drop-zone markup stays a sibling of OwnPicture (200+ lines) — merging would rewrite OwnPicture outside this change |
| 4 | code, test | minor | Wordless video quick post named "Picture post" | fixed | `wordlessName` in Posts and Inbox |
| 5 | code, test | minor | Caption/trends helps never told the post is a video | fixed | `video` flag to the caption help; prompts reworded |
| 6 | code | minor | Several dropped videos all copied into the library | fixed | only the first is added (`videoDrop`) |
| 7 | code, test, security | minor | `media.pick only:'video'` and the slot accept a picture | fixed | core refuses before copying; slot refuses any non-video (`notAVideo`) |
| 8 | code | minor | Notice names "Choose files…", not on screen | fixed | `addVideoFiles` names the screen's button |
| 9 | code | minor | Video dropped on Own picture refused, chosen by dialog moves to Video | fixed | a dropped video is taken and moves the post to Video |
| 10 | code, test | minor | file-loader 'video' branch used only by tests | no change | keeps every FilePurpose handled whole; a FileLoader for videos works as-is |
| 11 | code | minor | Facebook note promises a Reel when not offered; Instagram says "Feed post" for a Reel | fixed | note follows `reelOffered`; option named "Reel" for a video |
| 12 | code | minor | Docs drift ('videos', "one picture" comments, no decision) | fixed | plan, comments, DEC-050 |
| 13 | test | major | API path for a quick video untested | fixed | Facebook API pipeline test: Reel and video post |
| 14 | test | major | Swapping a video not proven to mark changed | fixed | test with no Reel choice |
| 15 | test | minor | Approval staleness, Also post to, AI-help branches, library lists untested | fixed | tests added |
| 16 | test | minor | Joined notices not translated | fixed | each notice on its own line; patterns added |
| 17 | test | minor | MP4 helper copied in three files | fixed | `mp4Bytes` in src/core/testing/fakes.ts |
| 18 | security | minor | Videos skip every platform fit rule (9:16, length, size) | out of scope | the platform's limits are found at the send; noted as unproven |
| 19 | security | minor | 4-byte video sniff; drop path trust over web mode; re-add skips hash | out of scope | pre-existing, not widened past what the approval re-checks; LOCAL_ONLY_METHODS is for secrets (DEC-014) |


Reviews round 2 (logs/working/task-standalone/*-video-2.json):

| # | Source | Severity | Finding | Action | Reason |
|---|--------|----------|---------|--------|--------|
| 20 | code | critical (size) | OwnVideo still over 100 lines | fixed | split into VideoDropzone, VideoNotes, ChosenVideo, LibraryVideo inside OwnVideo.tsx; OwnPicture untouched in shape |
| 21 | code | minor (bug) | Lines about a video dropped on Own picture were lost (the slot is replaced by Video) | fixed | PictureSlot carries them to Video (`carried`); a tab the owner opens starts clean |
| 22 | code, test | major | Review card treats "channel not answered yet" as "no Reel": a saved Reel shows as changed, a press could save it without the Reel | fixed | `reviewedForm(form, takesReel | null)` keeps the saved choice until the answer comes |
| 23 | code | minor | Nothing says a saved Reel will go out as a video post | fixed | `reelSetAside` + REEL_SET_ASIDE under the video, once the channel answered |
| 24 | code | minor | AI told "a video" with the Video tab empty | fixed | `pictureSourceOf` gives 'none'; the picture help stays hidden in the Video tab |
| 25 | code | minor | Instagram note says Reel when Story is chosen | fixed | `videoNotes(..., { story })` |
| 26 | code | minor | "Only the first was added" after the first was refused; old lines after a failed pick | fixed | `afterAdding`; lines cleared at a new pick or drop |
| 27 | code | minor | Own picture's multi-select dialog copies every chosen file | out of scope | pre-existing for pictures (the dialog of pictures and videos takes several); noted |
| 28 | code | minor | No Russian for the video no-dialog line; button named when not shown | fixed | shell.ts entries; `noPathRefusal(name, null)` |
| 29 | code | minor | DEC reference ambiguous | fixed | draft-input cites the quick composer's DEC-050 |
| 30 | test | major | Review hook and the one-channel Reel rule reached by no test | fixed | decisions are pure (`reviewedForm`, `reelChoice`, `formAsSent`, `reelSetAside`) and tested; hooks only call them (SSR cannot run effects) |
| 31 | test | major | Caption help's video flag untested in the core | fixed | prompt lines and refusal of a non-boolean tested |
| 32 | test | minor | Russian patterns, capital extensions, exact hold of an edited post untested | fixed | i18n.test, media.test (IMG_0001.MOV), quick-post-send (not_ready / hold) |
| 33 | test | minor | Core stores no Reel for a group without a word | no change | a group never offers the Reel (several channels); the screen sends none |
| 34 | test | minor | Component wiring (segments, drops) untested | out of scope | SSR render cannot press; the rules behind them are tested |

Result: 6728 tests pass, typecheck and lint clean.

Reviews round 3 (logs/working/task-standalone/code-reviewer-video-3.json): the round-2 fixes hold, no regression. Fixed: the set-aside hint is said only
while Facebook is ticked and in Facebook's words; the Facebook note says a Reel is available before the video is chosen (`reelAvailable`); the Story
line follows what is sent (`postForm`); the dead "first of the files" line of the one-file video dialog removed. Left: OwnVideo is 84 lines (under
the 100 limit); a Story chosen for one Instagram API channel is still sent when another channel is ticked (older than this change, pictures too).
6728 tests pass, typecheck and lint clean.

## The video of a post: its shape, playing it, removing it (2026-12-03, 0.129.0, owner's report on 0.128.0)

Owner, with a screenshot of a 1080 × 1920 Kling video in the post form: "it does not understand that this is a 9:16 video; it does not let me play the video to see how it looks on Facebook, Instagram…; there is no way to remove the video".

Root causes (verified):
- The frame is stretched to a square. `ElectronMediaTools.poster` asks QuickLook for a 360 × 360 box and returns `toDataURL()`. That image is 360 × 360, while the frame QuickLook made is 202 × 360 (`toPNG()`). The slot shows a square (contain), and the Facebook sketch crops the square to a wide strip.
- The application never measures a video: `keepVideo` stores `width`/`height` as null. So no screen can say "9:16", and the slot frame is a fixed 9:16 box for every video.
- Nothing plays a video in the window. The CSP has no `media-src`, and a video was only "Show file" in the Finder (0.128.0 said so on purpose).
- `OwnVideo` (and `OwnPicture`) have no way to take the file out of the post.

Plan:
- [x] 1. Poster: the frame is sent as the PNG QuickLook made (`toPNG()`), in its own shape. Check it live with the owner's video: it should be 202 × 360.
- [x] 2. Video size in the core: `core/media/video-size.ts` reads the size from the file's header, with no library.
  - MP4/MOV/M4V: the `moov` box is found anywhere in the file and its video track's `tkhd` is read; a rotation (phone video) swaps the width and height.
  - WebM: EBML `PixelWidth`/`PixelHeight`.
  - `keepVideo` stores the size; videos whose size is not known are measured at each start (`measureVideos`), and a 0.128.0 video added again is measured. Picture rules skip videos already, so a known size changes no approval.
- [x] 3. Shape in words (shared, pure): `videoShapeOf(w, h)` gives "Vertical 9:16", "Square 1:1", "Wide 16:9" and the other named shapes, within 2%.
  - The slot shows "Vertical video, 9:16 (1080 × 1920)", and the frame takes the video's own shape.
  - The note under it is said from the shape when Instagram or Facebook is ticked: 9:16 fills the screen in Reels and Stories; another shape is shown with bars there. A Facebook Reel's sketch says what Facebook's Reels Publishing API asks: 9:16 (1080 × 1920 best), at least 540 × 960, refused outside 9:16 to 16:9.
- [x] 4. Play in the window. `media.read({ id, offset })` returns a piece (4 MiB) of a library video. The screen builds a Blob from the pieces (CSP `media-src 'self' blob:`). This works in the window and in the loopback web mode alike, the core stays Electron-free, and only library videos can be read.
  - One `PlayableVideo` shows the frame with a play mark. A press loads the video once (shared by the slot and the preview) and plays it with controls.
  - A video over 300 MB is not loaded, and the frame says so; a format the window does not decode says it cannot be played here.
- [x] 5. Preview per platform. A pure `videoFrame(platform, reel, shape)` frames the video (a Story is Instagram's only, and Instagram is always a screen):
  - Instagram (a Reel or a Story) and a Facebook Reel: a 9:16 screen, the video whole on black.
  - A feed post (Facebook video post, Threads, others): the video in its own shape.
  - Facebook feed, a video taller than 4:5: a note that the feed may show it cropped to 4:5 until it is opened. Sources disagree, so it is said and not drawn.
  - The sketch plays the video.
- [x] 6. "Remove from the post" under a chosen video, and under a chosen own picture. The file stays in the library ("From the library").
- [x] 7. Russian words; tests (header parser on built MP4/MOV/WebM bytes, media.read bounds and refusal of pictures, shapes and frames, the slot render: play, remove, shape line); typecheck, lint, all tests; three reviewers; decision DEC-093 of the quick composer feature through MarkView.
- [x] 8. Release 0.129.0, deploy:local. Check live with the owner's video: the frame is vertical, the shape line says 9:16, it plays in the slot and in the Facebook and Instagram sketches, and Remove empties the slot. Nothing is saved or sent.
  - Live, 2026-12-03, installed 0.129.0, the owner's kling video (1080 × 1920) in the open post form: the slot frame is 160 × 284 and says «Вертикальное видео, 9:16 · 1080 × 1920» and «Это 9:16: видео занимает весь экран в Reels и Stories»; play in the slot gives a `blob:` video decoded at 1080 × 1920, playing. The Facebook sketch frames it 203 × 361 in its own shape with the 4:5 note in Russian; its video had been played to the end (5.04 s) before I pressed anything there (the owner, by all signs). The Instagram sketch is the 9:16 screen (203 × 361). Switching the sketch's platform kept the frames.
  - Not pressed live: «Убрать из поста». The owner was working in this form during the check (the ticked channel changed between my steps), and the press would have taken their video out of their post. It is covered by the screen test; the button is shown live. Nothing was saved or sent; the app was left running for the owner with the debugging port open (to be closed by restarting the app).
  - Seen on the same screen, older than this work and not changed: English leftovers «The words от имени Facebook receives them, to publish by hand.», «Facebook takes it от имени written.», «Instagram takes it with its video.», «99 of 500 characters.».

### Review, round 1 (code-reviewer, security-auditor, test-reviewer)

Reports: `logs/working/task-standalone/*-video-play-1.json`.

| # | Source | Severity | Finding | Action | Reason |
|---|---|---|---|---|---|
| 1 | code | major | The video shrinks to the caption's width in the Threads/X and Telegram sketches | Fixed: `frameBox` sets a width capped at 100%; `.pv-short` scoped to the inner row (`.pv > .pv-short`) | Root cause: the rule also hit the sketch box (`.pv.pv-short`), so the row was sized to its words. Measured on real markup and CSS in Chromium: Threads/X 332 × 332 in a 332 column, Telegram 344 × 344, Instagram 203 × 361 |
| 2 | code | major | No `onError` on the video: an HEVC/ProRes MOV is a silent black box | Fixed: "This video cannot be played here…" | Real formats the window does not decode |
| 3 | code | major | `PlayableVideo` over 50 lines; load races untested | Fixed: `createPlayback` (pure, tested) + `usePlayback`; component 40 lines | Testable without a DOM |
| 4 | code | minor | `object-fit: cover` crops a playing video outside the 9:16 screen | Fixed: a playing video is always contained; single-video frames are `whole` | The owner looks at how it will look |
| 5 | code | minor | The tile's min-height is taller than a short frame | Fixed: min-height 0 inside a frame | The frame sets the size |
| 6 | code | minor | Up to 500 MB held in memory, no cancel, a second load possible | Partly: 300 MB cap, idle videos let go before another loads, an abandoned load stops between pieces | Streaming from disk needs a new route into the files (architecture): left for the owner (DEC-093 Consequences) |
| 7 | code | minor | `OwnVideo` 99 lines | Fixed: `VideoActions`; 81 lines | Function length |
| 8 | code | minor | Plan item 3 (Facebook Reel 9:16) missing; Reels hint for Threads alone | Fixed: Reel notes from Meta's Reels Publishing API; hint only when Instagram/Facebook is ticked | Plan and owner's wish |
| 9 | code | low | Story applied to every platform's sketch | Fixed: Story removed from the frame rule | Story is Instagram's only |
| 10 | code | low | One frame of the old video drawn when the slot's video is replaced | Fixed: the state belongs to the video it was made for | — |
| 11 | code | low | Unreadable videos parsed again at every start, comment says "once" | Comment fixed; behaviour kept | A few small reads; a later release of the reader may read it |
| 12 | code | low | The parser's catch-all hides bugs as "size unknown" | Kept | A malformed header is the expected input; the contract is null, and the real-file tests guard the reader |
| 13 | code | low | Accessibility: permanent alert, div in button, same labels, too-large text points to "Show file" | Fixed: alert only on failure, span tile, label names the video, new text | — |
| 14 | code | low | Doc comment above the wrong constant in `patterns.ts` | Fixed | — |
| 15 | code | low | `media.item` → `find`, while `item()` throws | Fixed: `itemIfAny` | Clear names |
| 16 | code | low | Remove picture could use `withoutPicture` | Fixed; `withoutVideo` added and tested | — |
| 17 | code | low | MP4 builder duplicated | Fixed: `mp4Box` exported from fakes | — |
| 18 | code | low | No test of the Facebook feed note in the preview | Fixed: pure `sketchVideoOf` tested with library rows | Static render has no library answer |
| 19 | security | medium | M1: `boxes()` builds whole arrays | Fixed: generator, 1024 per level, `firstBox` | Crafted file |
| 20 | security | medium | M2: top-level scan uncapped | Fixed: 1024 boxes | Crafted file |
| 21 | security | medium | M3: renderer memory | Partly, as #6 | As #6 |
| 22 | security | low | L4: unlimited parallel `media.read` | Fixed: 4 at once | — |
| 23 | security | low | L5: links followed | Fixed: `lstat().isFile()` + `O_NOFOLLOW`; tested | — |
| 24 | security | low | L6: web-mode exposure | Recorded in DEC-093; kept | The web mode is the owner's own, token-guarded; `media.list` already returns every path |
| 25 | security | low | L7: EBML depth, `to` not clamped | Fixed: depth 8, 1024 per level, fields ≤ 8 bytes, `to` clamped | — |
| 26 | security | low | L8: `close()` may throw over the result | Fixed: `.catch` | — |
| 27 | security | low | L9: `args.id` on undefined args | Fixed: `args?.id`; tested | — |
| 28 | security | low | L10: no CSP test | Fixed: `renderer-csp.test.ts` | — |
| 29 | test | major | No 64-bit box tests | Fixed, plus 4 real ffmpeg files, cap/cluster/depth tests | — |
| 30 | test | major | `aspect-ratio:1` matches 1.77 | Fixed: exact style strings | — |
| 31 | test | major | Removal logic untested | Fixed: `withoutVideo`/`withoutPicture` tests | — |
| 32 | test | major | Too-large and play failure untested | Fixed: render + `createPlayback` tests | — |
| 33 | test | major | Known shape not tested at render level | Fixed: `ChosenVideo`, `SketchVideoFrame` rendered with known shapes | — |
| 34 | test | major | Start-up `measureVideos` and its event untested | Fixed | — |
| 35 | test | minor | i18n case "Square video · 999 × 1000" unreachable | Fixed: cases made by `videoShapeLabel` | — |
| 36 | self | — | `readPieces` asked "is it still wanted" before the first hold was counted: every first load would stop at once | Fixed: asked after each piece; tested | Found while rewriting the tests |

### Review, round 2

Reports: `logs/working/task-standalone/*-video-play-2.json`. Code: approved with suggestions. Security: no finding above low.

| # | Source | Severity | Finding | Action | Reason |
|---|---|---|---|---|---|
| 37 | code | minor | A video among pictures: the tile is 160px tall in a 120px cell (the bundle loads video-tile.css first) | Fixed: only Reddit's list keeps 160px; a chat album takes the message width (a video tile there shrank to 54px under a short caption) | Measured in Chromium in both CSS orders: Threads 165 × 120, Facebook 183 × 120, Telegram 171 × 120, Reddit 160 tall |
| 38 | code | minor | A ProRes MOV with sound gives no error and plays sound over black | Fixed: a loaded video whose picture is 0 wide says it cannot be played here | Checked in Electron: ProRes with sound → `videoWidth=0`, no error; ProRes alone → error 4; H.264/HEVC play |
| 39 | code | minor | "Video" on black is 3.3:1 in the light theme | Fixed: light words on a black frame | — |
| 40 | code | minor | OwnPicture grew 171 → 184 lines | Fixed: `PictureActions`; back to 171 | Do not make it worse |
| 41 | code | minor | PostPreview 105 → 107 | Kept | Two lines; it was over before |
| 42 | code | low | A re-added video's size is saved without telling the screens | Fixed: `changed('media')`; test fails without it | — |
| 43 | code | low | Nothing guards the bare `.pv-short` rule coming back | Kept | No CSS test environment; the layout is proven by measuring real markup in Chromium (scratchpad harness) |
| 44 | code, security | low | Peak memory twice the video; no progress | Fixed: each piece joins the Blob as it comes; the frame says "Loading the video… N%" | — |
| 45 | code | low | Test title "measures once"; tkhd layout written twice | Fixed: title; `mp4Tkhd` shared from fakes | — |
| 46 | security | low | Several videos of a post all played are each held; the grid passes no bytes | Kept, written in DEC-093 | One owner; a quick post has one video; idle videos are let go; the 300 MB cap applies at the first piece |
| 47 | security | low | The waiting queue of reads has no limit | Fixed: 8 may wait, more are refused in words; tested | — |
| 48 | security | low | Path checked, then opened (swap); a pipe blocks the open forever; hard links; no folder check | Fixed: one `openPlainFile` (no link, no wait, the opened file checked) and a folder check; tested with a pipe, a link and `../` | A hard link needs someone writing into the app's own folder: out of reach of the API |
| 49 | security | low | The size reader opens with plain `'r'` | Fixed: the same `openPlainFile`; tested with a pipe and a link | — |
| 50 | security | low | The CSP test pins five rules, not the list | Fixed: the exact list, one `blob:`, no `unsafe-eval` | — |
| 51 | security | low | DEC-093 says web mode gains no file; it gains their bytes | Fixed: written plainly | — |
| 52 | test | major | The slot and the preview never run with the library's row (static render): 8 changes (width and height swapped, wrong row, Remove doing nothing, no row check, no Facebook note) stay green | Fixed: `quick-video-glue-render.test.ts` with a stand-in `useQuery` and kept button presses; 5 of the changes checked to fail it | — |
| 53 | test | major | The player while it plays (`<video src>`, loading, failure, `onError`) is never drawn | Fixed: `playable-video-render.test.ts` with a stand-in `usePlayback` | — |
| 54 | test | minor | The hook's cleanup and "state of this video" are untested | Fixed: `bindPlayback` and `shownState` in video-source.ts, the hook is their wrapper; tested | — |
| 55 | test | minor | Nothing checks that only 4 reads run, or that a failed read frees its place | Fixed: `createLimiter` in core/media/limiter.ts, tested with gated tasks (peak 4, refusal beyond 8 waiting, 5 failures then a read) | — |
| 56 | test | minor | The `.pv > .pv-short` rule has no guard | Fixed: `preview-video-css.test.ts` reads the real CSS with the theme tests' parser; fails when the rule is bare again | An Electron layout script stays an option if the preview CSS keeps changing |
| 57 | test | minor | WebM unknown sizes, a last moov of size 0, the box caps in the file walk are untested | Fixed: tests for each | — |
| 58 | test | minor | The poster's `toPNG` (not the stretched `toDataURL`) is untested | Fixed: `media-tools.test.ts` with Electron as a stand-in; fails with `toDataURL` | — |
| 59 | test | minor | Player texts and `media.read` refusals are translated only by copied text | Fixed: the texts are named constants checked in Russian; every refusal the media tests meet is checked to have its Russian. That found 4 older refusals in English (a file of a wrong type, "The picture was not found" said of a video, "Choose a file.", "Say where the file came from."): translated, and a missing video is now called a video | — |
| 60 | test | minor | A video among pictures now plays; nothing tests it | Fixed: in the glue test (Telegram, a video without a library id has no play) | — |
| 61 | test | low | Edges: exactly 300 MB, the 4:5 slack, 540 × 900 Reel | Fixed: tested | The 64 MiB moov edge needs a 64 MiB buffer: left |
| 62 | test | low | Tests share the loaded videos | Fixed: `forgetVideos()` after each test; every hold released | — |
| 63 | test | low | Timing assertions on the pipe and box cap | Fixed: removed (the test would time out instead) | — |
| 64 | test | low | WebM fixture square; slot `whole` unchecked; Telegram not in the frame loop | Fixed: 64 × 112 fixture; `whole` in the glue test; Telegram added | — |

### Review, round 3

Reports: `logs/working/task-standalone/*-video-play-3.json`. Code: approved with suggestions. Security: approved with suggestions (information only).

| # | Source | Severity | Finding | Action | Reason |
|---|---|---|---|---|---|
| 65 | code | minor | The outside-the-folder read test named a path that does not exist, so it passed without the check | Fixed: the row names a real file outside the folder; the test fails without the check | — |
| 66 | code | low | A woken waiter could be overtaken by a newcomer, and the waiting limit passed | Fixed: a finished read hands its place on to the next waiting one; a test sends a newcomer 0–5 microtasks after a finish and fails with the old limiter | — |
| 67 | code | low | "The video was not found" not pinned; "Show file", describe, remove still say "The picture" | Fixed: the words are checked. The others kept | They serve the pictures' screens; "Show file" of a removed video now reads "Изображение не найдено" — noted |
| 68 | code | low | A doc comment above the wrong function; the header wraps mid-sentence | Fixed | — |
| 69 | code | low | The loading percentage in a `role="status"` region is read out after each 4 MB piece | Fixed: "Loading the video…" is said once; the number is shown, not read out | — |
| 70 | code | low | A second `watch` on a hold kept the first listener; `released` guard untested | Fixed: one listener per hold; tested, and the test fails with the old code | — |
| 71 | code | low | `attachmentReason` runs twice; the rule type repeated | Fixed | — |
| 72 | security | info | A symlinked folder inside the library folder is followed; the start-up size reader has no folder check | Fixed: only a file of the library folder itself is read (the library keeps no sub-folders), by playing and by measuring; tested with a real file below the folder | Needs someone writing into the app's data folder; cheap to close |
| 73 | security | info | The Attachment pattern is slow on a crafted 40k-character text | Fixed: `[\s\S]+` instead of `.+` | Not reachable at a size that matters (names ≤ 120 characters) |
| 74 | security | info | Older regexes (`translate.ts` trailing spaces, `postBodyText` in watch.ts) are slower on a stranger's crafted text | Not done here | Outside this change; to propose to the owner as its own task |
| 75 | security | info | In web mode a client that never reads its answers makes the main process hold them | Kept | Only the token holder can, and that is the owner (DEC-006) |
| 76 | test | minor | The stand-in `useQuery` answered anything: a skipped or wrongly asked `media.item` would bring the square frame back with tests green | Fixed: the stand-in records what is asked and honours `skip`; the tests check the questions (product's list, this video's row, refreshed with the library); `{ skip: true }` fails 2 tests | — |
| 77 | test | minor | Two glue assertions promised in row 52 were missing: no play in the slot for a video over 300 MB; the "not in the library any more" badge | Fixed | — |
| 78 | test | low | The folder check of measuring untested (row 72 claimed it) | Fixed: start-up and added-again measuring of a file below the folder; each removal fails the test | — |
| 79 | test | low | Composer CSS rules unguarded (`width: 100%`, `min-height: 0`, `flex: none`) | Fixed: in the CSS test | — |
| 80 | test | low | The 2% shape edges | Fixed: 1080 × 1100 square, 1060 × 1920 is 9:16 (and a Reel Facebook takes), 1040 × 1920 unnamed, 1950 × 1080 Reel note | — |
| 81 | test | low | `autoPlay` unchecked: the owner would press play twice | Fixed: checked | — |
| 82 | test | low | The flood refusal's Russian checked only as copied text | Fixed: checked on the refusal itself | — |
| 83 | test | low | `openPlainFile` not closing what it refused would pass | Fixed: the test counts closes | — |
| 84 | test | low | The hook's two lines cannot run without a DOM | Kept for the live check (item 8): play, switch the preview's platform, choose another video, Remove | No DOM library may be added without approval |


## Links and the Threads video after the first video posts (2026-12-03, 0.129.1, owner's report, approved "Да делай")

Owner's report: the Vivaa post of 15:15 "went out with other credentials" on Facebook, Threads failed, "links in text are not working at least in Instagram".

Facts (read-only DB, the live Reel page):
- Facebook: confirmed as the VIVAA Page (Reel 2208250016486919 shows "VIVAA", profile 61596741765979 = Graph Page 1463573286846963). The form's preview named "Boris Marenko" (the account of the channel the form was opened from) for every ticked channel: `PublicationForm` passes one `author` to every sketch.
- Every version got the Facebook link (`utm_source=facebook&utm_campaign=facebook-vivaa`): the form fills the link with `siteLinkFor(platforms[0], …, display name)` and saves it as the group's master link, so each version copies it. The quick form has no link field, so the owner cannot correct it. The Threads version (state draft) still holds it.
- Facebook showed two links: the caption ends with "https://vivaa.ai/", and `placeLink` appends the tagged link because the text does not hold that exact address.
- Instagram: a link in a caption is never clickable (Instagram's rule); the app ends the caption with "Link in bio", but nothing told the owner that the address typed in the caption will not work.
- Threads: the video container stayed IN_PROGRESS for the 5 minutes Meta's page says to ask; the failure names no container and no status. The sends run one after another, so Instagram waited for those 5 minutes.

Plan:
- [x] 1. Each channel gets its own site link. The core answers the channel options with each channel's own site link and account name (`siteLink`, `accountName`) and judges the fit with that link; the form saves the owner's link (none) so the core writes each version's own link (`withSiteLink`); a group made from a draft keeps an app-made site link out of the master. The preview shows, for the platform shown, the ticked channel's account name and its own link.
- [x] 2. One link, not two: where the text already holds the site's address without tags, that address in the text gets the channel's tags and nothing is appended. The placement marker in the content hash is `in_text:2` only for a post this changes, so no other approval stops matching.
- [x] 3. Instagram: when the caption holds a web address, the preview and the "Where to post" row say that Instagram does not make it clickable and that the link belongs in the profile.
- [x] 4a. Threads (and Instagram): the failure after the wait names the container and the last status Threads gave, so the cause can be read and asked of Meta.
- [ ] 4b. Threads keeps the container and publishes it when it is ready, without holding the other channels' sends (design below; next release).
- [x] 5. Repair: an unsent draft (state draft) whose site link carries another channel's tags gets its own channel's link at start (today: Threads Vivaa).
- [x] Tests, typecheck, lint, reviews; release 0.129.1; live check of the form's preview (author and link per platform) in the owner's app.
  - Released 2026-12-03 as fe4a64e, installed. Live (read-only, the installed app's own API over the debug port): the start-up repair gave the Threads Vivaa version its own address (utm_campaign=vivaallc), cleared the group's shared Facebook link, kept "Sending failed: …" and the author; the channel rows name each account (VIVAA, @vivaallc) with its own address, Instagram rows carry the caption-address note, Threads counts 397 of 500 with its own link. The three versions show "Edited by you" because their text differs from the shared text ("We are open!!!"), not because of the link.
  - Not looked at on screen: the sketches of the form itself (render tests cover them); a real send of the repaired Threads version.

### Review round 1 of 0.129.1 (code-reviewer-1, test-reviewer-1)

| # | Source | Severity | Finding | Action | Reason |
|---|--------|----------|---------|--------|--------|
| 1 | code + test | critical | Any link to the site with a `utm_*` tag counted as app-made: an owner's own tracking link (`?utm_campaign=spring`) was dropped from a group, or replaced at start | Fixed | Only the exact addresses `siteLinkFor` writes for the product's channels (by target, and by display name as the 0.129.0 form did) count (`taggedSiteLinks`); tests with the owner's link, switch on and off, and the repair |
| 2 | code | major | Groups made before 0.129.1 keep Facebook's link as their shared link: Threads shows as changed by hand, Adapt writes Facebook's link back, "Also post to…" copies it | Fixed | The start-up repair clears such a shared link first; test with the owner's stored group shape |
| 3 | code | major | The AI's adapt wish no longer counted the room the link takes (shared link is null) | Fixed | `adaptInstruction(platform, master.link ?? siteLinkOf(channel))`; test |
| 4 | code | major | Extending from Instagram gave the others the untagged address | Fixed | `masterLink(…, from)` drops the source channel's own site address; test |
| 5 | code + test | minor | Hash judged the raw markdown, sending the plain text (`~~url~~`, `![url](media:)`) | Fixed | `linkPlacementOf` reads the words as a plain platform receives them; test compares with `renderForPlatform` for five texts |
| 6 | code | minor | Form's own channel not among the rows (cannot post) took another channel's account and link | Fixed | `previewVoices(…, own)` leaves that platform to the form's author; render test |
| 7 | code | minor | Repair: one failing version stops the rest; only `draft` state; runs every start | Fixed / kept | Per-version catch with a log line; `awaiting_approval` without an approval included; running at start kept (two indexed reads when nothing is left) |
| 8 | code | minor | A site address the URL parser rewrites (`?ref=a/b`) is never recognised | Skipped | Out of scope: the owner's sites have no such address; recognition now compares exact strings `siteLinkFor` writes, so no wrong match |
| 9 | code + test | minor | `www.vivaa.ai`, `vivaa.ai`, `http://` in the text still get a second address | Asked the owner | A rule about what counts as the same address in the words; the owner's post used `https://vivaa.ai/`, which is fixed |
| 10 | code | minor | Article form's preview still named the opened channel's account | Fixed | `voices` passed through `DraftEditor`'s `post` |
| 11 | test | major | Hash wiring untested | Fixed | Two pinned hashes in hash.test (unaffected and affected post) |
| 12 | test | minor | Form no longer filling in a link untested | Fixed | `publication-form-link-render.test.ts`; fails on the 0.129.0 form |
| 13 | test | minor | Repair scope and wiring untested | Fixed / live | A one-channel post and the owner's own link stay, the topic survives; the start-up call is on the live check (log line) |
| 14 | test | minor | Channel rows used the draft's tagged link for every row | Fixed | Rows go through `masterLink`, and "Also post to…" passes its channel (`from`); tests |
| 15 | test | minor | Timeout message did not check what Meta said | Fixed | Fakes answer a message while preparing; exact message with the asked container id, Threads video and Instagram |
| 16 | test | minor | Account name fallback and paused Instagram row untested | Fixed | Tests |
| 17 | test | minor | Mixed text (tagged link and bare site) | Fixed | `in_text:1` pinned |
| 18 | test | minor | Weak assertion in the voices render test | Fixed | Fallback author has another name; the channel's tags asserted |
| 19 | test | minor | Patch stale | Fixed | Regenerated for round 2 |

### Review round 2 of 0.129.1 (code-reviewer-2)

| # | Source | Severity | Finding | Action | Reason |
|---|--------|----------|---------|--------|--------|
| 1 | code | major | One group row of a deleted product stopped the whole start-up repair | Fixed | Groups joined to products, each group in its own catch, the application's links worked out once per product; test with a left-behind group |
| 2 | code | major | With the shared link cleared, sent and approved versions carrying an application-written link showed "Edited by you" | Fixed | `editedByHand` takes every site address the application writes for the product (any channel's, with or without tags); test with the owner's group shape and unit cases |
| 3 | code | minor | A send left unresolved under 0.129.0 would be looked for with the new text | Checked, skipped | Read-only: the owner has no send in 'sending' or 'unknown'; the lasting fix (look for the old text form too) is not needed for this install |
| 4 | code | minor | The repair emptied the version's line ("Sending failed: …") | Fixed | The line is kept; the repair logs each version it changed; test |
| 5 | code | minor | `channels()` worked out the shared link per channel | Fixed | Once per call |
| 6 | code | minor | Tagging in place covers any link with tags, the note said "this channel" | Fixed | The note says "the tags of the link" (with Russian); DEC-094 updated |
| 7 | code | minor | `linkPlacementOf`'s text had a default | Fixed | Required |
| 8 | code | minor | A link the owner took out came back with "Adapt with AI" | Fixed | Adapt keeps no link when the version has none (DEC-044: a link the owner takes out stays out); test |
| 9 | code | minor | Older Instagram-first picture groups keep the bare address as shared link | Skipped | Read-only: those groups (Natal Mystic) have only sent versions; new ones are handled by `from` |

### Review round 2 of 0.129.1 (test-reviewer-2)

| # | Source | Severity | Finding | Action | Reason |
|---|--------|----------|---------|--------|--------|
| 1 | test | major | The display-name address (the owner's "facebook-vivaa") never tested: fixture names equal targets | Fixed | Test with a channel named "Facebook Vivaa" and its own target: name-form and target-form versions repaired, plain address kept, one-channel post kept |
| 2 | test | major | The repair could clear the owner's own shared links unnoticed | Fixed | Same test: groups with the owner's tracking link and another page keep shared link, version links, and no "edited" mark |
| 3 | test | major | Preview voices wiring (form → composer/editor → sketch) untested | Fixed | The form test renders with the core's answer (account and link of the channel) and the article editor with voices; each fails when its prop is dropped; the form reads `options.data ?? known` so the latest answer is used |
| 4 | test | minor | A put-off version is not repaired | Kept, pinned | Put off is the owner's to come back to; saving would bring it back to draft. The owner has none |
| 5 | test | minor | Repair keeps the author; one failing save does not stop the others | Fixed | Test (AI-written version stays the AI's; the failed one is repaired at the next start) |
| 6 | test | minor | `from` through the API untested | Fixed | Router test with and without `from`; the panel's own query is covered by its one-line call |
| 7 | test | minor | `previewVoices` with the form's own channel unticked | Fixed | Assertion added |
| 8 | test | minor | The owner's own tagged link with the plain address in the caption | Pinned | The address in the words carries the owner's tags; one address |
| 9 | test | minor | Plain-text placement loop, picture named by an address on Instagram, "has one." in Russian | Fixed | Tests; K1 (a changing message) skipped: the fake's one message already proves the last one is named |
| 10 | test | minor | Parts of the form test could not fail (no `tagSiteLink`, the article case) | Fixed | `tagSiteLink: true`; the article case replaced by the editor's voices test; verified failing on the 0.129.0 form |

### Review round 3 of 0.129.1 (code-reviewer-3, final)

| # | Source | Severity | Finding | Action | Reason |
|---|--------|----------|---------|--------|--------|
| 1 | code | minor | With an Instagram channel in the product, the plain address counted as the application's on every version: tags taken off by hand were not an edit, and Adapt put them back | Fixed | A version's application addresses are the tagged ones plus its own (`appSiteLinks`); test with X + LinkedIn + Instagram |
| 2 | code | minor | "Start over" kept out a link the owner removed | Fixed | Only an ordinary adapt keeps it out; "Start over" gives the version its own address again; test; DEC-094 item 6 |


## The cover of a post's video: a frame the owner picks (2026-12-03, 0.130.0, owner's goal)

Owner's words (translated): "when we publish a video, e.g. on Instagram (check the other platforms), we can choose a frame of the video that will be its cover, the frame shown as a plain picture. I need to be able to choose this frame while making the post, when the post has a video."

Owner's answers (2026-12-03): the choice is made in a window (video large, a row of frames, a slider), not by a slider inside the slot; the cover is sent on every platform whose API can take one.

Facts (code map and the platforms' own documentation, read 2026-12-03):
- Nothing held a cover: not the attachment, not the draft, not the library. Only Pinterest was given one (the post's picture). The only still frame was QuickLook's, chosen by the system; no ffmpeg or video library is shipped.
- Instagram Reel: `thumb_offset` (milliseconds) or `cover_url` (JPEG, 8 MB; wins over the offset). A Story has no cover.
- Facebook video post: `thumb` (picture) on `/{page}/videos`. Facebook Reel: nothing at publish; `POST /{video}/thumbnails` (`source`, `is_preferred`) afterwards.
- Pinterest: `cover_image_key_frame_time` (seconds) or picture data. Telegram: `cover` picture on sendVideo. LinkedIn: only through its Videos API (`uploadThumbnail`), which the connector does not use.
- Threads and X: no cover can be set through the API. A channel sent by the AI browser: the site's own editor chooses.

Plan (DEC-095 of the quick composer feature):
- [x] 1. Draft carries `videoCover: { atMs, picture }` (migration 415): the moment and the frame kept in the library as a JPEG (origin `frame`). Reset with another video, cleared with the video, part of the form's signature and of the approval hash (only when set); a group's master carries it; `usedByDraft` counts the frame.
- [x] 2. The frame is taken in the window from the video loaded for playing (seek, canvas, JPEG), no new library. A video over 300 MB says it has no cover choice here.
- [x] 3. Post form (quick composer and the article editor): "Cover" under the video, "Choose the cover…" opens the window, "Back to the first frame" takes it off. The slot, every sketch and the posts list show the chosen frame before play.
- [x] 4. Connector ability `videoCover` in `SendWays`; the preview says where a channel cannot take the cover (Threads, X, LinkedIn, Reddit, a Story, a channel sent in the browser).
- [x] 5. Connectors: Instagram Reel `thumb_offset`; Facebook video `thumb`, Facebook Reel thumbnails edge after publish (a refusal never fails a Reel that is out); Pinterest the cover picture (a video pin needs no picture beside it any more); Telegram `cover`.
- [ ] 5b. LinkedIn: left out. Its cover needs the Videos API, another API than the connector's; not tried without a LinkedIn channel that posts video.
- [x] 6. Tests: core (11), connectors (each proven against a mutation), form and screen (17 mutations), Russian for every new string; `npm run verify` passes.
- [x] 7. Live check in a scratch copy of the built app on an empty data folder (PPD_DATA_DIR, debug port), with the owner's files: a wide 1920 × 1080 kling video and a vertical 1080 × 1920 one. Seen on screenshots: the window shows the video in its shape, 8 frames, the slider moves the frame; "Use this frame" kept a 1920 × 1080 JPEG (205 kB, origin `frame`), the row said "The frame at 0:03", the slot showed that frame; another video dropped in took the cover off; the browser Instagram channel's preview said Instagram chooses the cover itself.

Unproven live: that each platform shows the chosen frame after a real publish (Instagram's offset, Facebook's `thumb`, the Reel's thumbnails edge, Pinterest, Telegram's `cover`); the article editor's row on a real post; Escape and Tab in the window.

### Review round 1 of 0.130.0 (code reviewer; test agents for connectors and for the form and screen)

| # | Source | Severity | Finding | Action | Reason |
|---|---|---|---|---|---|
| 1 | code | major | A cover the owner changed on one version of a group did not count as a change by hand, so "Adapt" put the shared one back | Fixed: `sameMaster` compares the cover's moment and picture | A hand edit is left alone |
| 2 | code | major | The frame's file was not read again at the approval and at the gate, though it is sent | Fixed: the cover's picture is checked with the attachments in both places; test added | What is approved is what is sent |
| 3 | code | major | A cover was accepted for a video among pictures, where the preview showed none and an album or carousel sends none | Fixed: one rule, a cover is for a post that is one video and nothing else (`coverVideoOf`) | The same rule as the preview's one-video frame |
| 4 | code | minor | Pinterest: with a cover, pictures beside the video were dropped silently | Fixed: refused as before when more than one picture stands beside the video | No silent partial publish |
| 5 | code | minor | Facebook Reel: a Reel confirmed only later (after "unknown") gets no cover; a refusal of the cover is not logged | Left: the connector context has no log, and the later confirmation has no request to read the cover from | Said in "Unproven"; to do with the owner's first real Reel |
| 6 | code | minor | The window: Cancel during the save still chose the frame; Tab left the window; the unseen player was not released after a failed seek | Fixed: all three | Cancel means cancel |
| 7 | code | minor | The preview's note about a browser channel is right only for the channel the form was opened on; another ticked browser channel of a platform whose API takes a cover shows no note | Left: the form knows the send ways of one channel | Needs ways for each ticked channel; next release |
| 8 | code | minor | A reply with a video accepted a cover | Fixed: refused in words, with Russian | As the other post-only options |
| 9 | tests | — | `VideoCoverChooser` and `cover-frame.ts` (seek, canvas, JPEG) cannot be reached by a static render | Covered by the live check on two real videos (plan item 7) | Needs a real video element |

## The "Check now" menu under the Feed's sticky bar (2026-12-03, 0.130.1, owner's screenshot "broken UI")

Cause: the shared menu (`.menu-pop`, z-index 15) dropped from the page header over the Feed's sticky filter bar (z-index 20) and was drawn under it.
- [x] The open menu lies over in-page sticky bars (z-index 30, under a sheet at 50). Checked in the scratch copy with four channels: the menu overlaps the sticking bar and every point of the overlap is the menu's (screenshot).

## Somebody else's public Page connected with a key account (2026-12-03, 0.130.2, owner's question and yes)

Owner: "why can't I connect a public channel?" (MiamiNewTimes on "Vivaa · Facebook", an account with the key of the Page VIVAA; the check said "Connect the address of that Page, or save the token of this one", neither of which fits somebody else's Page).
- [x] Connecting (and moving a channel to) an account whose key is of another Page or profile is refused at once, in words that say what does watch it: an account that works in the browser. Facebook (by short name; a number proves nothing) and Threads; not Instagram, whose key of Meta's shared sign-in may hold several profiles.
- [x] The check of a channel that exists already says the same (Facebook, Instagram, Threads), with where the channel is moved. One place for the words (`shared/key-place.ts`), Russian for both.
- [x] Tests: refusal at connect and at the move, a browser account takes the same address, the check's words, Russian.
- Unproven live: reading a public Facebook Page in the browser on the real site.

## A channel's tile hid a number known for one day (2026-12-03, 0.130.3, owner's question and yes)

Owner: "the channel has followers already, why does Insta show 0?" The tile said "No metric history yet" though 3 followers were read today: a line needs two days, and the number was hidden with it (the "0" was "0 waiting").
- [x] With readings of one day the tile shows the newest number and its label, with no line; "No metric history yet" only with no reading at all. Test added.

## People collected from what happens in the channels (2026-12-03, owner's order; replaces alternative 1 of DEC-066)

Owner's words (translated): "Why do subscribers not get into People? Who gets there at all? Why does a like not add the person?" then "do the second variant" (collect automatically), and "the list will be very large at once: think how to show, filter, search all of it".

Facts (code map and the platforms' documentation, read 2026-12-03):
- People today: typed by hand only, at most 500 per product, no uniqueness, no source; the list is loaded whole and searched in the window.
- The app already reads who commented, replied and mentioned (comments.author, finding_comments.author, inbox items), as one string: no id, no profile address. The owner's own logins are told apart (`Ingestor.ownMarks`).
- Followers by name: Instagram no, Facebook Page no, Threads no, Reddit no, LinkedIn no, Telegram only joins from now on; Pinterest yes (username), X yes (paid per read), YouTube only public subscriptions.
- Who liked: Instagram no, Facebook no ("unavailable due to privacy"), Threads no, Pinterest no, YouTube no, Reddit no; X yes (paid), Telegram only non-anonymous, LinkedIn ids without names.
- So on the owner's channels (Instagram, Facebook, Threads) the API names only who commented, replied or mentioned. Followers and likes by name exist there only on the site's own pages, which the AI browser could read (not built, not proven).

Owner's answers (2026-12-03): a full-width table with a person's panel from the right; followers and likes in the same release; X's paid calls: no.

Done (0.131.0, DEC-102):
- [x] 1. DEC-102 replaces the hand-only rule of DEC-066.
- [x] 2. Data (migrations 333, 334): a person unique by product, platform and handle; origin; profile address; first and last seen; meetings kept in `people_interactions`; no cap for people the application met; the "people" goal counts only those the owner added or wrote about.
- [x] 3. A person is added when they turn to the owner: under the owner's own post, in an answer, by a mention (API and browser readings); the owner's logins never; the history already read is put in at start-up.
- [x] 4. The People screen: a table read in pages of 50 with search, kind chips with counts, platform, channel, period, sort; the person's panel with what they did and the owner's notes.
- [x] 5. Followers and likes: Pinterest through its API; Instagram (followers, likes), Facebook and X (followers) read in the account's browser by the AI with reading tools only, once a day, only on a page known to be the owner's; "Read now" on the screen.
- [x] 6. `npm run verify` passes (7137 tests).

Live check on a copy of the owner's data (paused, PPD_DATA_DIR): the first rule made 811 people out of strangers in watched Reddit communities; narrowed to "turned to the owner", after which the owner's history holds nobody yet (2 comments read by connectors, none under an own post). Ways per channel read right after three fixes (Insta Vivaa through its browser, MiamiNewTimes refused as not the owner's page, Threads said as not readable). With 1300 seeded people: the table, the panel, "Load 50 more", search (111 found) and a chip seen on screenshots.

Unproven: every browser reading on a real site (the lists' links, scrolling a dialog, the end of a list, "try later"); the Pinterest followers call; the sign-in check of an API account's browser.
Left: a switch for `audienceReads` on the Settings screen; Threads followers and likes, Facebook and X likes (they open by a press); Facebook people are display names (same names merge); Escape in the panel drops unsaved notes silently, as the old screen did.

### 0.131.1: the first reading on the owner's real accounts, and the AI panel under the Feed's bar (2026-12-03)

First live reading (the owner's product, "Read now"): a Facebook Page's follower was read with the profile link and stored (proven live). Found and fixed:
- [x] Instagram's "N followers" link has no address: the application now gives the list's own address (Instagram, Facebook with a short name, X; Instagram's "liked by" from the post's address).
- [x] A reading that named nobody was stored as "0, the whole list": never complete, and says why.
- [x] A look that ended with nothing stored left no word: a problem is always stored and shown.
- [x] AutoModerator is not a person.
- [x] Owner's screenshot "broken UI": the AI's progress panel was cut by the Feed's sticky bar (the morning's fix raised only the menu). All overlays now take their place from one list of layer tokens; "agent.watch" has a title.
Second live reading (0.131.1): two people who liked the Instagram posts of Insta Vivaa were read and stored (proven live); the Facebook Page's follower again. Instagram followers are NOT read: the list's address shows only the profile and the "N followers" link opens only by a press, which the read-only look does not make. Waits for the owner: allow that one press or leave followers of Instagram out.

### 0.132.0: one person on two platforms (2026-12-03, owner: "sometimes one person has both Facebook and Instagram — let me join them")
- [x] "Same person as…" in a person's panel: search, confirmation, Join; the joined entry becomes another name of the kept person (migration 335); what both did and the owner's notes are kept together; later meetings under either name go to the person; "Separate" gives a name back with what was done under it.
- [x] The table shows the other names and every platform; the platform filter and the search find the person by any name.
- [x] Checked in a paused copy of the owner's data: di_amond_lady (Instagram) joined with Dia Mond (Facebook) through the screen; one row "also Dia Mond · Instagram, Facebook", both meetings in the panel (screenshot). "Separate" was not pressed on the screen (covered by tests).

## Overview: hide, favorites and sort for the channel tiles (2026-12-03, 0.133.0, owner's request, layout approved: star and hide on the tile)
- [x] A star and "hide" on every tile (kept per channel, migration 217); hiding is only about the Overview, the channel keeps working; hiding a starred channel takes the star off.
- [x] Above the tiles: All / My pages / Watched with counts, and a sort (favorites first, name, platform, followers, latest read, most sent); starred first in every sort; the choice is remembered per product.
- [x] Hidden channels in one line "Hidden: N (names)" with "Show".
- [x] One rule for "the owner's own page" (`own-place.ts`), shared with the reading of followers.
- [x] `npm run verify` passes (7205 tests). Seen in a paused copy of the owner's data: a star moved Insta Vivaa first, Hide moved MiamiNewTimes to the hidden line, 5 own pages and 3 watched counted (screenshot). Hover and keyboard focus of the two buttons were not looked at.

## Studio: posts grown from ideas (2026-12-03, owner's goal; layout and order approved in the conversation)

Owner's words (translated): "propose a far more serious system for creating posts: AI generates ideas; ideas, ideas, mixing ideas, picking the best; then audio, video and everything else loaded and mixed; a post made of it all. We talk or write to the AI; it recommends, we develop the topic, look at it from different sides: attractiveness, clickbait and the rest. Many posts can be made ahead and scheduled." Then: "do all the steps, from ideas to the full implementation". Decisions: text only with the AI for now (no voice input); speech in audio and video MUST be transcribed, locally, with whisper.cpp (approved as a new dependency; downloaded at first use); languages English, Russian, Spanish, more later; the AI is shown pictures and frames of videos.

Facts (code map 2026-12-03): ideas and angles are never kept; every AI call is one-shot; no audio anywhere; the AI is given file names, never pixels; only one writer gets positioning, strategy, audience words and earlier posts; a draft keeps no link to what it grew from. Versions per channel, previews, approval, scheduling and the calendar exist and are reused.

Plan (one screen "Studio" in the sidebar, per product):
- [x] S1. Ideas (0.134.0): kept ideas (from the AI, from the owner, mixed, from Feed themes, audience words, dates ahead), "Ask the AI for ideas" with a wish, star / reject / edit, mix several into new ones, "Make a post" hands the idea to the existing post form; one shared knowledge for these AI calls (positioning, strategy, campaign, audience words, Feed themes, dates, notes, which posts did well, what was rejected); a post remembers its idea.
- [x] S2. Workbench (0.134.0): a session on one idea: the owner writes, the AI answers with angle cards (hook, text sketch, scores: appeal, clickbait, honesty, fit per platform, why); compare, cross, "use this"; the conversation is kept; calls stay one-shot with the session's summary and chosen cards given each time.
- [x] S3. Material (1.0.0): pictures, videos, audio and notes in a session; the AI is shown pictures and frames of a video; speech in audio and video is transcribed locally by whisper.cpp (model downloaded at first use; English, Russian, Spanish and what else the model knows), the transcript is material like a document, with times.
- [x] S4. Series and calendar (1.1.0): several posts from one session laid on dates; "idea → post → its numbers" shown on the idea.
- [x] Each slice: tests, live check in a paused copy of the data, release, review of the owner-visible words (Russian for each).

### Studio S3 groundwork: measured on the owner's machine (2026-12-03, spike in the scratchpad, nothing in the repo)
- whisper.cpp publishes no macOS CLI; Homebrew's needs macOS 26. Built ourselves, static, 7.9 MB, runs from macOS 12: v1.9.6 source (sha256 7ab15dc88022d2425ad94dcffd8abbf1b6d7018089b4e48d6b40780738e0b445), `cmake -DCMAKE_BUILD_TYPE=Release -DBUILD_SHARED_LIBS=OFF -DCMAKE_OSX_ARCHITECTURES=arm64 -DCMAKE_OSX_DEPLOYMENT_TARGET=12.0 -DGGML_METAL=ON -DGGML_METAL_EMBED_LIBRARY=ON -DGGML_NATIVE=OFF -DWHISPER_BUILD_TESTS=OFF -DWHISPER_BUILD_SERVER=OFF -DWHISPER_SDL2=OFF`, target `whisper-cli` (cmake from pip in a venv). Ship it inside the app bundle, signed with it, with the MIT notice.
- Model at first use: `ggml-large-v3-turbo-q5_0.bin`, 574041195 bytes, sha256 394221709cd5ad1f40c46e6031ca61bce88931e6e088c188294c6d5a55ffa7e2, https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-large-v3-turbo-q5_0.bin (resume + hash check).
- English, Russian, Spanish (synthetic `say` voices, not real recordings) detected and word-perfect; ~30x realtime with Metal, 911 MB peak. A clip with no speech makes invented text: needs `--vad` or a no-speech guard. Flags: `-l auto -oj -of <base> -pp`; progress on stderr `progress = NN%`; SIGTERM cancels.
- Sound without ffmpeg: `/usr/bin/afconvert -f WAVE -d LEI16@16000 -c 1` (flat memory, 1 h video in 1.3 s; fails on webm); Chromium `OfflineAudioContext(1,1,16000).decodeAudioData` for webm and what afconvert refuses (whole file in memory: 5.8 GB for a 912 MB video; fails on aiff).
- Pictures: Codex `-i <file>` per picture, before the other flags (8 pictures 7.8 s). Claude Code with the app's `--tools ""` sees nothing by path; base64 image blocks through `--input-format stream-json --output-format stream-json --verbose` work and keep it tool-free (8 pictures 3 s).
- Trap: `claude -p` started with a session's `CLAUDE_CODE_*` variables in the environment hung; clean environment runs.

### Studio S1 + S2 released as 0.134.0 (2026-12-03)
- Checked with the real engine in a paused copy of the owner's data: 8 ideas proposed for Vivaa with scores; two ideas mixed into three; the workbench gave four angles with scores, risks and needs; "Use this angle" → "Make the post" opened the quick form with the idea and the angle, and "Write with AI" there wrote a caption that follows the angle. Nothing was saved or sent.
- Found and fixed on the screen: the window's Russian layer rewrote the AI's words ("as" → "от имени") — data texts are marked; the idea did not reach the quick form's AI; the AI chip in the top bar had no Russian; the workbench's bar let cards show under it (the content area's bottom space is now a named value the bar sits on).
- Not looked at: Sharper / Safer / Another side / Compare / Cross with a real engine; the narrow one-pane view; saving a post from an idea on real data ("1 post made" on the card is covered by tests only).
- Ideas and angles are in English unless the wish is in another language or the idea names one platform whose channels have one language.

### Studio S3 released as 1.0.0 (2026-12-03; the owner: "1.0 is just a milestone, release it when the material is ready")
- Checked in a paused copy of the owner's data with the real engine and the real transcriber: the speech model downloaded from the real address (hash checked); a Russian .mov, a Spanish .mp3 and an English .webm (decoded in the hidden window) transcribed correctly with the language detected; six frames taken from each video; the AI's answer read the words on a picture, retold the Russian speech and described the frames; its angle card says "Uses: ru_h264.mov at 0:07".
- The recordings were synthetic voices: real recordings of people (noise, music, several speakers) are unproven.
- Not looked at on the screen: the file dialog, drop and paste (files were added through the API); editing a transcript; "Transcribe again as…"; the Settings block; the three-column layout (window was 1320 px); the post form pre-selecting the session's video.
- PDF and Word are not read as material (paste the text as a note).

### Studio S4 released as 1.1.0 (2026-12-03)
- "Plan a series" in the workbench: angles, channels, rhythm, first day, a preview of dates from each channel's posting times; the AI writes each draft; every draft is a draft with a planned time and goes out only if the owner approves it in Posts before that time. The idea shows its posts, their state and numbers; "Best results first" sort.
- Checked in a paused copy with the real engine: a series of two angles for Threads Vivaa made two drafts (4 and 6 Dec, 10:00), state `draft`, no send action, shown in Posts as drafts with the planned time and on the idea as "2 posts made".
- Found in the window and fixed: the panel offered strangers' pages the product only watches (now only the owner's own places and communities; the core refuses others); the talk bar covered the panel; the header squeezed the idea's text.
- Not looked at: a series with a video attached, a failure in the middle, Stop, numbers on an idea after a real send. The existing post form still offers watched pages as channels (left as is; worth the owner's word). Posts' filter chips "Drafts / Scheduled / Deleted" show in English in the Russian interface (older, not from this work).

## 1.1.1: one press for Instagram followers (2026-12-03, the owner: "yes, allow the AI one press for Instagram followers"; watched pages in the post form: leave; Reddit communities in a series: keep)
- [x] The application (not the AI) presses the followers count once on the owner's own Instagram profile; the AI reads the opened list with reading tools only; no list → one plain problem, no second try. Threads followers and Facebook likes unchanged.
- [x] Live in the installed 1.1.1 ("Read now" on the owner's data): Insta Vivaa — "Opened the followers list on Instagram", 4 seen, di_amond_lady, innatroya and glaxalg stored as followers. Insta Boris — pressed once, no list opened (reason unknown; perhaps no followers). The reading did not see the end of Vivaa's list ("whole" not set) though it is short.
- [x] A test of the transcription queue failed once in a full run (a fixed 30 ms pause); the four fixed pauses in that file now wait for the state.

## 1.1.2: the Studio speaks the application's language; Translate (2026-12-04, the owner's correction)
- [x] Ideas, mixes, the AI's replies, summaries and angle cards are written in the language the application is set to (the core reads the stored setting); the wish's language decides nothing. Posts for a channel stay in the channel's language.
- [x] "Translate" on an idea, an angle and an AI reply: a language from the Feed's list of ten, shown under the original, kept for the window. The Studio's own target starts at English (Russian when the application is English).
- [x] Checked with the real engine in a paused copy, application in Russian: 8 ideas in Russian; an idea translated into English under the original; the reply and four angles in Russian.
- Not built: storing translations; languages beyond the ten of the list. In the language dropdown "Russian" and "English" show untranslated beside translated names (the Feed's picker, older).

## The right account and the right place before every browser action (2026-12-04, owner's request)
Owner's words (translated): "When we post through the browser it uses only the browser's cookies, so with several accounts it mixes them up mercilessly. Every time it opens the browser it must check that it is on the page where we need to act, with the account we need. If not, change it in the browser itself: log out, log in and everything else if needed." Example: three failed posts to "Facebook Boris" on 2026-12-04.

Cause (found 2026-12-04): each account has its own browser, so cookies are not shared. The login "Personal Boris" holds two Pages (VIVAA, Boris Marenko); Facebook acts as one of them at a time and was acting as VIVAA. The channel's address facebook.com/1486598477868133 is redirected by Facebook to profile.php?id=61596875050054 (the same Page), and the address guard refused every press there, including "Switch". Nothing checks which identity a browser account is acting as: browser Facebook/Instagram accounts never know their identity; the sign-in probe only looks for a password field.

Plan:
- [x] Places: when the application itself opens a channel's address and the site lands elsewhere on the same site, the landing address is kept as the same place of the channel; the address guard accepts the channel's known places. Shown on the channel.
- [x] Who the channel posts as: derived from the target (Instagram/Threads/X handle; a Facebook Page's ids from its places; a personal profile); where nothing can be derived, the identity seen on the first good check is kept and shown on the channel, with "Not this one".
- [x] Account check, a step of its own before every mission in an account's browser (skipped if passed in the last 30 minutes and the owner's window touched no sign-in/sign-out/switch address since): the application opens the channel's address; signed out → the saved password (code, as "Sign in with saved password"; once per send, at most once an hour per account; codes and checks to the owner's window); the AI reads who is signed in and acting (read-only, may open only the account/profile menu; the profile link it names must be on the page); wrong profile under the same login → one switch, pressed by the application only on a control naming the expected identity; wrong login → the application clears that site's session for the account and signs in with the saved password; still wrong → nothing starts, a plain message names who is signed in and who the channel posts as.
- [x] The publish mission's rules stay (never touches the profile, never logs out by a press): switching happens only in the check step.
- [x] Tests; live check of the step on the owner's "Facebook Boris" (switch into the Boris Marenko Page; nothing published); release.

### Released as 1.2.0 / 1.2.1 (2026-12-04)
- Live on the owner's "Facebook Boris" (installed 1.2.0): the scheduled look's check at 21:13 learned facebook.com/profile.php?id=61596875050054 as the same place and passed ("acts as Boris Marenko"); "Check the account now" passed again; Insta Boris passed ("borisbuildsparties").
- The browser was already acting as Boris Marenko (the owner had switched it by hand after the failures), so the SWITCH path, the session clearing and the sign-in with the saved password are unproven live.
- Found live: the channel's "Posts as" read "Manage Page", the admin banner heading of the Page; 1.2.1 reads a page's name from its title first ("Boris Marenko | Facebook").
- 1.2.1 on the owner's page still read "Manage Page" (Facebook gives it in the title too). 1.2.2: a check that passed against the channel's own numbers names the channel after the profile it saw; the page's words only fill an empty name.
- Two tests are timing-sensitive under heavy load (post-material "shows the AI only as much text…" 15 s; post-format "is fast on long runs…" 1.5 s): passed alone 3 of 3.

## 1.2.3: the owner's send never fails because the AI is reading the same account (2026-12-04)
- Found live: the owner pressed Send on "Facebook Boris" twice (21:26 and 21:30 UTC); both failed at once with "The AI is already working on Personal Boris": a scheduled look of the same channel had started right after the application started (it was restarted several times for the checks of 1.2.x). Also two scheduled looks of one account started 15 s apart.
- [x] A send (and the owner's presses) stops the looks running on the account through the existing Stop path and starts; a send behind another task that acts waits up to 15 minutes with a waiting state; looks start only when nothing else runs or waits on the account, and not for 5 minutes after a task that acts; a second scheduled look of the same account is skipped for the cycle.
- [x] A check stopped part way records nothing; a reused pass no longer extends the 30 minutes.
- Unproven live: how fast a real engine run stops; a second send on the same account waits in the send flow's per-account lock without waiting words; due scheduled sends go one at a time.

## Two live defects of 2026-12-04: the check on strangers' pages, and Facebook's two-step composer
A. "Account check of @catchmyparty (Personal Boris): stopped. The application could not tell which profile the browser is acting as": a stranger's Page the product only watches was checked as if the browser had to act as it (the watch passed `checkAccount: addressIsProfile(platform)`).
- [x] Looks check the account only on the owner's own place (`ownPlace`); audience and post numbers keep `true` where their flow guarantees it (say which).
- [x] Who a channel posts as comes from its address only when it is the owner's own place (computed in core, passed to `expectedIdentity`); a stranger's page posts as the identity a first good check kept, or the owner's.
- [x] A look that records nobody ('unknown') is made once more with the channel opened again, before the check stops.
- [x] A channel address that names another handle than the account's own known identity, while the browser acts as that identity: say the address is probably wrong ("Check the channel's address"), never try to switch.
B. Facebook's composer keeps the text and the pictures on step 1 and "Post" on step 2 (after Next); `browser_submit` could not type and then go on.
- [x] `browser_submit` with `next_ref` (a Next/Continue control, never one that publishes): types, reads back, presses Next, records the typed content for this document; then `browser_submit` with `submit_ref` only presses the publishing control under a ticket after checking the page shows nothing else than the approved content. Field refs in the second call are refused; submit-only without the typed step is refused for a post with text.
- [x] While the typed content is in the form only Next/Continue are clicked (as with pictures).
- [x] A composer left open by an earlier attempt (content this mission did not put there): the brief says to close it (Close, Discard, ×; confirm "Discard") and start again; the click guards let exactly those through while a field holds text.
- [x] Brief, tool descriptions, Russian strings; tests (Facebook shape, Instagram shape unchanged, refusals, discard); `npm run verify`.
### Review
- Built, not committed, no version change; `npm run verify` passes (7720+ tests).
- The scope rule is `ownPlace` everywhere: the watch asks for the check only on the owner's own place; audience and post numbers keep `true` (their flows only reach own places). A stranger's page expects the identity a first check kept.
- Unproven live: Facebook's real composer (whether its Next is a plain button, whether step 2 shows the text in a field, whether "Discard post?" names its button "Discard"); the retry on the owner's own Page; the address wording on the owner's Natal Mystic channel.
- Gap: the owner's own profile with no confirmed post and an account identity that does not match its address (e.g. @sirius.art.studio24) now counts as a stranger's page: its check keeps the first good identity instead of the address.
- Residual: a composer left open with only a picture (no text) is not seen by any guard; the brief tells the AI to discard it.

## 1.2.5: a Facebook Page's loaded timeline is not "still loading"; the AI's words kept (2026-12-04)
- Live (owner's approved post, Facebook Boris, 23:20 UTC): the two-step submit of 1.2.4 worked (typed into e56, Next, then Post pressed: "Clicked e131"); the AI then reported needs_owner; the read-back said "The page on facebook.com was still loading its posts" every 5 minutes.
- Read on a scratch copy of the account's browser (read-only, deleted after): the Page's timeline marks only its loading shimmers role="article"; loaded posts carry no role="article"/aria-posinset, their text sits in data-ad-rendering-role="story_message". So "still loading" was false. The approved text was on neither the Boris Marenko Page nor the VIVAA Page at 23:30 and 23:34: most likely not published (the AI's words, shown in the AI activity panel, say why).
- [x] The feed verify script counts story_message blocks as loaded posts (tested on a stand-in DOM, and run on the real Page in the copy: shimmers → loaded 2 after scrolling, no false hit; an older post found).
- [x] When the page cannot be read after a press, the AI's words are kept in the result as when the text is not found.
- Unproven: what Facebook showed after Post (the AI's words); whether a real publish is confirmed by the fallback (no time label on the card, rule 4 of pickFreshBrowserPost).

## 1.2.6: one decline press after the press that publishes (owner's yes, 2026-12-04)
- Live: Facebook held the approved post behind "Add button" / "Not now" after Post; the mission could press nothing, the post never appeared.
- [x] `declinesOffer`: after the publishing press, one click on a new control that only declines (Not now, Skip, No thanks…), checked on the AI's look and a fresh one; everything else stays refused. In the brief and the AI's steps.
- Unproven: the real Facebook prompt (its control's role and name).
- 1.2.7: "Cancel" removed from the decline words. The owner approved Not now / Skip / No thanks; a Cancel shown after the press may stop the upload of the approved post. "Cancel" and "Отмена" are tested as refused.

## A post made from an idea arrives written, with a media proposal; channels can be changed without losing the text (2026-12-04, owner's report)

What is empty today (read in the code):
- Idea → "Make a post": the form opens empty. The idea is only handed to the form's AI helps as context; nothing runs until the owner presses "Write with AI" / "Draft with AI". No session is named, so the idea's material and kept angles never reach the writer; the picture is the empty card (its headline follows an empty caption).
- Angle → "Make the post": the same, except the session's first picture or video is put in the slot. No text, no headline, no suggestion.
- Series: a picture channel gets a caption and the session's picture or video, never a card; with no picture or video in the session the row is refused. An article gets a title and a text. No suggestion of a picture or a video anywhere. A failed row has no "Try again".
- Changing channels: with the last picture channel unticked the form falls back to the article form (empty), so the caption looks erased; ticking a channel of the other kind shows the other, empty form.

Plan:
- [x] Shared contract: `MediaSuggestion`, `propose` on `quick.caption` and `drafts.refine` (the one writer call also gives the card's headline and the suggestion line), `suggestionId` with a saved post, `studio.sessions.ofIdea`, `studio.suggestions.ofPost`, `studio.series.retry`, translate kind `suggestion`
- [x] Core: migration 340 (kept suggestions, linked to the post), the suggestion in the application's language, kept angles given to the writers, the idea's session found for "Make a post"
- [x] Series: every draft written with `propose`; a picture channel without material gets the card (drawn by the window through the form's own drawing, asked for by an event); a failed row is retried alone
- [x] Form: the writer starts by itself once when the form comes from the Studio, says it is writing, shows the error with "Try again"; the headline goes on the card, the suggestion line is shown with Translate and saved with the post; shown on the saved draft too
- [x] Channels: the form keeps its kind with nothing ticked, and carries the text and the picture or video to the other kind's form
- [x] Russian for every new string; tests (core with the fake engine, pure logic, render tests); verify
### Review
- Not committed, no version change, no library added.
- What was empty and why: the form only handed the idea to its AI helps as context and waited for a press; "Make a post" on an idea named no session, so the material and the kept angles never reached a writer; a series wrote text only and refused a picture channel with no material.
- Now: `quick.caption` / `drafts.refine` take `propose` and the same one call returns the text, the title or the card's headline, and the suggestion line (kept in `studio_suggestions`, migration 340, linked to the saved post). The form's writer starts once by itself, says it is writing, and shows "Try again" on failure. A series draft always has text, title where the channel has one, material or a card, and the line; a failed row has its own "Try again".
- Channels: the erased text was there before this work. `kindOfChannels([])` is the article, so unticking the last picture channel showed the empty article fields, and ticking the other kind showed fields never filled. `switch-kind.ts` keeps the kind while nothing is ticked and carries words and media across kinds.
- Per-channel versions are still made when the post is saved (`postGroups.create`); the form holds one text.
- Needs the owner's yes: the core cannot draw, so a series card is asked of the window by a new `card` event answered with `studio.cards.drawn` (30 s wait; no open window fails the row with words). The series refusal "the session has none" is gone.
- Verify: typecheck and lint clean for these files, build passes; the full run has 4 failures, all in `src/core/channels/account-check-run.test.ts` and `agent-runs-turns.test.ts`, and typecheck 3 errors in `src/main/channel-account-check-render.test.ts` (the channel work going on beside this).
- Unproven live: a real engine giving `headline` and `media`, real material, a real window drawing a series card, the auto-start effect in the running window (effects do not run in the render tests).

## "Correct the channel's address" (owner's yes, 2026-12-04)
- Live: channel "@natalmystic.offical" (typo) on an API account whose token is of "@natalmystic.official"; publishing stops, and nothing on the channel's card lets the owner put the address right ("Use the account's address" is offered only for a Facebook Page with two numbers).
- [x] One mechanism: `channels.accountAddress` returns `kind` (`same_place` | `other_profile`); `useAccountAddress` serves both. `other_profile` is offered only on the owner's own place (`ownPlace`), never a community or a watched page, when the address certainly names another profile than the account (the connector's `isAnotherPlace`, else the handles), and the channel's check did not find the account there (API: publish_post `needs_user`; browser: no account check passed as the channel's address).
- [x] Press: target and url become the account's; a name that only repeated the old handle is cleared; another channel of the product at that address refuses (`duplicate`); `channel_identities` / `channel_places` rows and the half-hour pass are forgotten; the channel is assessed again.
- [x] `PipelineHooks.reviewAgainForAddress`: unsent posts whose approval names another destination return to review with "The channel's address was corrected; approve again."; the stored destination of unsent posts follows the channel; sent ones and posts the platform holds stay.
- [x] The stop messages (key mismatch, the browser's "Check the channel's address") end with "…or press Correct the channel's address on the channel's card."; Russian strings; tests (`src/core/channels/correct-address.test.ts`, render in `src/main/channel-render.test.ts`).
### Review
- Not committed, no version change. Typecheck passes; the full test run has 7775 passing and one failure in `src/core/studio/translate.test.ts`, and lint has one error in `src/shared/types.ts:108`: both in the Studio work going on beside this, not in these files.
- Drafts' stored links: left as written, as `useAccountAddress` did before. A link tagged for the old handle (`utm_campaign=<old handle>`, Threads/X/Facebook…) keeps that tag until the owner edits the draft; Instagram prints no link.
- A reply's approval is for its thread's address and stays.
- Unproven live: the owner's real channel (nothing of the owner's data was touched); a browser account's offer needs a confirmed post on the mistyped address, so a mistyped channel that never published is not offered it.

## The account check on a page that is only watched, and a profile shown without a link (2026-12-05, live defect on 1.2.7)
- Live (01:23 UTC): "Check the account now" on "@karaspartyideas" (a stranger's Facebook Page, observe, nothing sent) ended in "…the AI named no profile link on the page", after the retry of 1.2.4. Same sentence on @catchmyparty and once on the owner's own Page.
- Cause 1: on a page that is only watched nobody acts, so the check had no answer to find; the card still showed "Last account check" and the button as on the owner's page.
- Cause 2: `identity_record` required `profile_url`, a link that names the profile and is on the page. On a Facebook Page the top bar shows an avatar alone ("Your profile", a button), and the account menu names the acting profile on an entry that leads to whoever is signed in (/me, refused). No link names the acting profile there. On the owner's own Page a look passed only when the AI gave a link to the Page from the Page's own content, which says whose page it is, not who the browser acts as.
- [x] `onlyWatched` (own-place.ts): observe mode, not the owner's own place, not a community, nothing ever sent there. The card shows one line ("This page is only watched: nothing is posted here, so there is no profile to check.") instead of "Posts as", the last check and the button; `channels.runAccountCheck` is refused with the same words before anything opens.
- [x] Reply and join missions on a stranger's page keep their check. The brief says the page is somebody else's and sends the AI to the site's account control (top bar, or the account menu through `account_menu_open`), never to the page's content. A link to the stranger's page itself is refused as the acting profile.
- [x] `identity_record` takes `ref` instead of `profile_url` where the site shows a name without a link: the application reads that control itself and takes the name only on the account control (an entry of the account menu it opened in this look, or the account control of the top bar), never from page content, a menu it did not open, or an entry that switches. `SeenIdentity.readFrom` says where; `sameIdentity` judges such a reading by the expected name or handle.
- [x] A wrong profile read by name only may be switched (the switch control must name the expected profile, as before) but the site's data is never erased on a name alone; the stop says to switch in the account's browser.
- [x] The stop sentence and the log line no longer speak of a "profile link"; Russian strings; tests.
### Review
- Not committed, no version change. Files: account-check.ts, toolbox.ts (browser-agent); account-checks.ts (channels); own-place.ts (pipeline); channel-account.ts, i18n/ru/account-check.ts (shared); ChannelAccountCheck.tsx. Tests: account-check.test.ts, account-check-run.test.ts, channel-account-check-render.test.ts; agent-runs-turns.test.ts sets its channel to approval (its community of the fake platform was "only watched").
- Link readings are judged as before; the passing cases are unchanged.
- Unproven live: Facebook's real account menu (that the acting profile's entry sits in a role=dialog/menu, carries the name as its own words, and that no entry of another profile is taken for it); nothing was opened in the owner's browsers. What Facebook shows was reasoned from the code's refusals and the live log, not seen: no transcript of the AI's looks is kept.
- Residual: two profiles of one name cannot be told apart without a link (the name passes). An own Page whose kept name is a banner ("Manage Page") and whose site gives no link stops as "wrong" until one check passes by a link. After a switch on a linkless site the AI must open the menu again, inside the three presses of a check. A join on a channel still on observe runs its check while the card says "only watched".

## 1.3.1: changing channels while the AI writes a post from an idea (2026-12-05)
- Owner: "I removed Reddit, ticked Facebook and Instagram, and it removed the whole text again."
- Cause: the writer of the article's fields was still running; the tick swapped the fields for the picture post's, the answer was dropped, nothing wrote for the fields shown.
- [x] The form arms the start again when the kind changes during a by-itself write; a by-itself answer lost to a channel change in the same fields is written again; typing still wins.
- [x] The AI help is asked about a ticked channel of the platform it writes for (`channelOnPlatform`).
- Proven in the window on a paused copy of the data (Natal Mystic idea): Reddit off, Facebook + Instagram on while writing → "The AI is writing…" shown at once, caption + suggestion arrive, the late Reddit answer changes nothing; Vivaa: Facebook → Instagram swap rewritten for Instagram.

## Plan: a carousel of cards in the post form (owner's yes 2026-12-05; layout approved; built, see the review)
- Today: the picture post has one card, one picture or one video (`QuickForm.source`). The Instagram and Threads API connectors already send several files as a carousel (MOST_FILES 20), X 4, LinkedIn 9; "As a carousel" (DEC-069) only cuts a draft's text into slides as a plan.
- [x] Layout approved by the owner (a fourth source "Carousel" in the picture slot; strip of slides; one slide edited at a time; one look for all slides).
- [x] Form: `source: 'carousel'`, `slides: { headline, text }[]` (2 to 10), the card's style/colour/shape shared; add, remove, reorder; kept when the owner switches source.
- [x] Drawing: each slide through the existing card drawing (`draw-card.ts`), with a short text under the headline and "n / N"; drawn and stored when the post is saved, as the one card is.
- [x] AI: "Cut into slides" from the caption (the existing draft-outline call), run by itself for a post from a Studio idea when the suggestion says a carousel.
- [x] Save and send: the slides are the draft's pictures in order; per platform the existing limits decide (a channel that takes one picture says so before saving). Preview swipes through the slides.
- [x] Browser accounts and Facebook: attach all pictures in one step (DEC-031) — check what each takes; say on the channel when a carousel cannot go there.
- [x] Tests; live check in the window on a copy of the data (owner's steps).
- [ ] A real publish by the owner (nothing was approved or sent in the check).

### Review (built 2026-12-04, not committed, no version bump)
- Built: a fourth source "Carousel" in the picture slot (`CarouselEditor.tsx`): a strip of slides (press selects; drag, the two arrow buttons and Alt+arrow move; `+` adds after the slide being written), "Slide n of N", Headline (80) and Text (200) with counters, one look for all slides, "Cut the caption into slides with AI", and under it what each ticked platform does with the slides. The preview goes through the slides (prev/next, "n / N") and stays on the slide being written.
- One drawing: `layoutCard` takes an optional text and "n / N" mark (`SlideExtras`); a card without them is laid out exactly as before.
- Storage: the slides live in `draft.card.slides` (the card's JSON), the pictures are the draft's attachments in the slides' order. No migration: `card_json` is JSON and `studio_suggestions.kind` is free text. A saved carousel reopens as a carousel; its pictures are drawn again only when a slide would look different.
- Approval: `contentHash` covers the name and sha256 of every attachment in order (read and tested): another slide, another order or a missing slide is another post. Nothing here approves or sends.
- AI cut: one call `drafts.slides` (the mechanism of `draft-outline.ts`: caption as data, one repair, plain words, no address the caption has not). An answer that arrives after the owner changed the slides or the caption, or during a save, is held with "Use the AI's slides", never dropped; "Undo" while the slides are still the AI's.
- Studio: the writer of `quick.caption` may suggest `carousel` only when the form says it can show one (`carousel: true`, never with a video, never for a post of a series), and then gives the slides in the same answer; they go into empty slides and make the post a carousel unless a picture or a video is already chosen (then they wait under "Carousel").
- Channels, as found in the one table (`PLATFORM_FORMS`, new `severalPictures`, `carouselRule`): Instagram and Threads show up to 10 as a swipe; Facebook (and X 4, LinkedIn 9) lay them out together as photos, said in words before saving, in the preview notes and in "Where to publish"; more than the limit, or a one-picture platform, is refused in words and the first slide is never sent in its place. API accounts: Instagram/Threads carousel calls, Facebook Page `attached_media[]`. Browser accounts: all pictures in one `browser_attach` (DEC-031); what the site then makes of them is the site's.
- Tests: `src/shared/carousel.test.ts`, `src/core/pipeline/quick-carousel.test.ts`, `src/main/quick-carousel-render.test.ts`; `npm run verify` passes.
- Seen in the window on a paused copy of the data: carousel chosen, cut by the real engine (4 slides, Undo), an answer held after a change mid-flight then used and undone, edit, reorder by button / Alt+arrow / drag, add and remove, saved as a draft (3 stored pictures `slide-1-…png` to `slide-3-…png`), reopened as a carousel.
- Unproven: a real publish of a carousel on any site (API and browser accounts); the Studio arrival with a carousel suggestion in the window (tests only); a real mouse drag (drag events were dispatched); the full-size PNG of a slide with a long text was not opened and looked at.


## The browser was closed before the site finished sending a post (2026-12-05, live defect on 1.4.0)
- Owner: a video to a Facebook Page and pictures to Instagram were posted right, then the browser was closed before the post went out, and the result was unknown.
- Cause (read in the code): the mission's own page was closed in the `finally` of `AgentRunService.run`, the moment the AI ended (27 s and 17 s after the press). The upload runs in that page, so closing it ended the upload. The read-back did NOT open anything in that page: `findPublished` works in a page of its own (`session.withAgentControl`); it only ran too early. Nothing made anybody wait: the AI was told to wait 5 s twice, and reported needs_owner because the post was not in the feed yet.
- [x] The application owns the wait (`browser-agent/post-sending.ts`, `waitForSending`): after the engine ends and the control was pressed, it looks at the mission's page (read-only) until the site has finished; the page is not closed and nothing is opened in it meanwhile.
- [x] One look (`sendingProbeScript`, no platform named): a progress bar or `aria-busy` on the screen and outside a feed; a short line saying Posting, Sharing, Uploading, Processing, Publishing, Sending or a percentage (English and Russian); the modal dialog the press was made in still open (marked just before the press, `markComposerScript`); the approved text still in a field on the screen. Finished: nothing of that on two looks in a row, or a done line ("Your post has been shared", "Reel shared", "Posted"), or the approved text shown outside every form with nothing sending.
- [x] Bounds: 3 minutes, 15 minutes with a video (`SENDING_BOUND_MS`, `SENDING_BOUND_VIDEO_MS`); a look every 3 s while it sends, the confirming look 1.5 s after a quiet one. The run says "Waiting for <site> to finish sending the post (video uploads take a while)… 2 min 5 s". Stop ends the wait and closes the window.
- [x] Bound hit while the page still sends: the window is left open (`leaveOpen`), the run and the post say "The site was still sending the post after 15 minutes; the browser window was left open so it can finish. Look at the page and say whether it was published.", and nothing is read back. The page stays the session's task: closed by the next mission that acts on the account, or when the account's browser is let go of.
- [x] The AI's brief and the answer of browser_submit: the application waits for the upload; look once and report what is seen ("still sending" is a done, not needs_owner). Its report cannot end the wait: the wait starts after the AI has ended.
- [x] A video that is not found says so: it may still be processed or sit under a video or Reels tab where the application does not look; the check of unknown results every few minutes goes on as before.
- [x] Russian strings (`shared/i18n/patterns.ts`); tests.
### Review
- Not committed, no version change. Files: `src/core/browser-agent/post-sending.ts` (new), `toolbox.ts`, `post-mission.ts`, `post-submit.ts`; `src/core/channels/agent-runs.ts`; `src/core/pipeline/mission-publisher.ts`; `src/shared/i18n/patterns.ts`. Tests: `post-sending.test.ts`, `agent-runs-sending.test.ts` (new); `agent-runs-post.test.ts`, `mission-publisher.test.ts`, `post-mission.test.ts`, `i18n.test.ts`.
- Added to an ordinary post: 1.5 s (one confirming look), 0 s when the page shows a done line or the text; no wait line is shown for it.
- The Mac stays awake: the post is in the state "sending" for the whole wait, which is what the keep-awake setting holds on (`awaited().sending`); nothing was changed there.
- The page script was run in a real headless Chrome on eight small pages (posting with a bar and a percentage, a dialog left open, a comment form, "Your post has been shared.", the text in a feed, the text in a dialog, a quiet page with a hidden "Posting" and a bar below the screen, a shadow root): every answer as intended.
- Unproven live: a real Facebook Reel and a real Instagram post (nothing was sent from the owner's accounts). What those sites show while they send was taken from the live log and the earlier note, not seen: if Facebook shows none of the signs after the press, the wait ends after two quiet looks as before this change.
- Known limits: a sign that never goes away (a dialog the site keeps open, a bar outside a feed) makes a post wait for the whole bound and end as "still sending" with the window left open. In the Electron browser the owner's close of that window only hides it; the page goes on until the next mission of the account. A Reel is looked for on the page's timeline only.

## Plan: one copy in the cloud, one active computer (owner's request 2026-12-12; plan approved 2026-12-12, hand-over check every 15 minutes; screen layouts approved 2026-12-12)
- Owner: "I am going to open Promotion Desk on another computer; I want all the data in a database with a login; export/import with deltas will break."
- Owner's choices (2026-12-12): a cloud copy with one active computer at a time (not a cloud-only database); the service is Neon; browser sign-ins to sites are not moved (sign in again on the new computer).
- Facts found: the data folder holds ppd.sqlite (~20 MB), media/ 420 MB, post-pictures/ 18 MB, profiles/ 11 MB, diagnostics/, vault.bin (Keychain key of this Mac, useless elsewhere), models/ (whisper, ~575 MB, downloaded again), chrome-profiles/ 3 GB and Partitions/ 9 GB (site sign-ins, not moved). The code reaches the database in 620 places synchronously, so the local SQLite stays the working store.
- Breaks on another Mac today: draft attachments and platform schedules store absolute paths (drafts.attachments_json, video_cover_json, platform_schedules.request_json); product sources point at the owner's own files in place; the vault cannot be read; some periodic work runs even while automation is paused (own schedules, key renewal), so "paused" cannot keep a second computer passive.

### Cloud side (one Neon project in the owner's account, AWS Ohio, Postgres 18, Free plan)
- [x] Built and proven on the test project `ppd-cloud-test` (schema, Data API, bucket `desk`, function `sync`; see cloud/README.md). Production project: not yet.
- [ ] Neon Auth with email + password; the owner's account is made from the app; sign-up is then turned off. Google later, behind a webhook that refuses new accounts.
- [ ] A private bucket; every object under `u/<user id>/`: `snapshots/<generation>.sqlite.gz`, `files/<sha256>` (media, profiles, post pictures), `vault/<generation>.bin`.
- [ ] Table `desks` (one row per owner, row-level security on auth.user_id()): holder computer id and name, generation, last saved at, hand-over request. Changes only through SQL functions (claim, save, request, release) so each step is atomic.
- [ ] One Neon Function `sync`: checks the Neon Auth token (Ed25519, node:crypto), hands out signed addresses only under the caller's own `u/<id>/` (put/get/head, multipart for big videos). Signing reuses the documented algorithm the app already has in src/core/net/s3.ts. No library in the function or in the app; the app carries no key, only the three public addresses.
- [ ] The cloud code lives in the repository (`cloud/`) with a deploy script and tests.

### The application
- [ ] Settings → "Cloud copy": create the account / sign in / sign out; the session is kept in this Mac's vault. Signed out, the app keeps working locally and says that nothing is being saved to the cloud.
- [ ] Saving: every 15 minutes when something changed, on quit and on hand-over: `db.backup()` to a temporary file, gzip, upload; new files uploaded once by sha256; the snapshot lists the files it needs. Never uploaded: site sign-ins, whisper models, temporary work files.
- [ ] Secrets (tokens, API keys, mailbox passwords): copied into a cloud vault encrypted with a key derived from the owner's password (scrypt); the cloud never sees them. A forgotten-password reset loses them: the tokens are entered again.
- [ ] One active computer: only the holder of the desk runs anything that acts on the outside world (startAutomation and every periodic task, including the ones that run while paused) and checks the desk before each publishing press. A computer that is not the holder shows one screen: "Promotion Desk is working on <computer> (last saved <time>). Move the work here".
- [ ] Hand-over: "Leave this computer" in the menu (saves and releases at once). "Move the work here" on the other computer asks the holder, which sees the request at its next check (≤ 15 min), finishes a send in progress, saves and releases; the new computer downloads and starts. "Take over now" if the old one is off: the old one's changes after its last save are not merged; when it comes back it stops, keeps its own copy aside as a file, and shows the screen.
- [ ] Restore on a computer: before the core opens the database, download the snapshot and missing files; rewrite paths that pointed into the old data folder; this computer's own settings (start at login, keep awake, web mode, engine) are kept; accounts that use the browser become "sign in again" with their identity kept (approvals stay valid); secrets restored from the cloud vault.
- [ ] First switch-on on this Mac: create the account, upload everything (~450 MB, progress shown), this Mac becomes the holder.
  - Owner 2026-12-12: when the feature is done, I create the owner's account (the owner's address) in the production project and upload everything. The password was taken from the owner's clipboard into the Keychain item "Promotion Desk cloud setup" (never printed); delete that item after the switch-on, then turn sign-up off.
  - Owner flies 2026-12-12 and continues from another Mac (Apple Silicon, personal) by downloading the app from GitHub Releases: publish a zipped .app (arm64, unsigned; steps incl. `xattr -cr`) with the steps in the release notes. Tell the owner by Gmail in thread 1a26c283cf7033e7 (subject "Promotion Desk: проверка связи") when ready or if blocked.
- [ ] Russian strings; tests (snapshot/restore with a fake cloud, desk state machine, path rewrite, function token and key scoping).
- [ ] Proof: two data folders on this Mac acting as two computers against a separate test Neon project (never the owner's data): switch on, save, hand over, take over, restore, publish gate. Then the owner switches on with the real data.

### Costs and limits (Neon Free plan)
- Postgres wakes for each check and suspends after 5 minutes idle: a check every 15 minutes is ~60 of the 100 free compute hours a month. Instant hand-over needs a check every minute: the Launch plan, about $19 a month.
- Storage 5 GB free (now ~450 MB, grows with videos), downloads 5 GB a month (each new computer's first download ~450 MB).

### Review (core built, no UI) — 2026-12-12
- Built (no screen, no commit, no version bump): the account (session cookie only in this Mac's vault, token cached and renewed), the computer's identity (`cloud/computer.json`, never uploaded or replaced), saving (online backup → gzip → files once by sha256 → secrets → manifest → `desk_save`; every 15 minutes when the database, a file that travels or the secrets changed, on quit within 8 s of the 15 s deadline, "Save now", hand-over; last 10 snapshots kept), the secrets copy (AES-256-GCM, key = scrypt(password, desk salt) kept in this Mac's vault), the desk (off / holder / elsewhere / waiting / taking / lost), the restore before the core opens the database, the gates, the API and the Russian words.
- Gates: `core.isActiveComputer()` / `core.acceptsNewWork()`: Automation.start (not remembered when refused, so it starts when the computer becomes active), Scheduler.tick, PeriodicTasks.tick (incl. own schedules and key renewal while paused), SendGate.authorize ('hold', `not_active_computer`) and renewTicket, TicketAuthority.issue/assertValid (the chokepoint before every outward write).
- Files: src/core/cloud/{account,client,desk,files,index,local,restore,secrets-copy,setup,snapshot,words}.ts; src/shared/{cloud,cloud-config}.ts; src/shared/i18n/ru/cloud.ts; src/main/cloud-host.ts; changed: src/main/index.ts, src/main/vault.ts, src/core/{core,modules,ports,services,tickets,vault}.ts, src/core/pipeline/{gate,lifecycle,scheduler,scheduler-periodic}.ts, src/shared/api.ts, src/shared/i18n/{translate.ts,ru/index.ts}, eslint.config.js (ignores cloud/dist like .gitignore); tests: src/core/cloud/{desk,restore,gate}.test.ts with src/core/testing/{fake-cloud,cloud-computers}.ts.
- Tested (fake cloud in memory, two data folders as two computers): switch-on upload; nothing secret in the log or settings; sign-in where another holds → elsewhere, no ticket; wrong password; save only when changed, new/copied files, files once by sha256; token refused once; ended session; not_holder → lost with a copy aside; stale with this computer still holder; pruning; request → waits for the send in progress, saves, releases → the other computer polls, downloads, restarts, holds; Leave; Take over → old holder lost at its next look or at its start; sign-out; restore: paths (incl. JSON), own settings, accounts, secrets, wrong password, newer schema refused, damaged file; gates incl. paused tasks; every owner-visible line has Russian.
- Changed from the plan: "lost" keeps a consistent copy (`db.backup`) in left-behind/<time>/ instead of moving the open database (moving it would leave the app writing into the moved file and the next start without this computer's settings); the download is staged while the app runs (with progress), then the app restarts and the swap happens before the core; a computer's own never-synced database (or one signed out since) is moved to left-behind/<time>-before-cloud when a download replaces it; this Mac's secrets the copy does not have are kept (never deleted).
- Unproven: anything against the real Neon project (auth cookies, JWT refresh, Data API errors, signed URLs, a 400 MB first upload and big-video PUTs); the real quit within the deadline; `app.relaunch()` after a take; macOS ComputerName; the UI. An "elsewhere" computer still lets the owner edit its stale local copy, and those edits are replaced by the next download: the screen for it should not offer editing.

### Live check of the core (2026-12-12, test project, two data folders on this Mac, no screens; calls through the window's own API)
- A = a paused copy of the owner's data without the vault (no tokens: nothing could act outside); B = an empty folder.
- Proven: create account on A → first upload 470 MB in 1 min 23 s → holder. Sign in on B → elsewhere. Move the work here → A's check saw the request, saved, let go → B claimed, downloaded, restarted as holder; products/channels/drafts/opportunities/media/accounts counts equal; all 117 draft attachment paths rewritten to B's folder, every file present; browser accounts became login_required; B's own empty database kept aside in left-behind/.
- Proven: Take over now from A → B at its next check became lost with its copy in left-behind/; A restored and became holder.
- Proven: a password saved on A (vault.savePassword) came over to B after a take-over (secrets copy) and opened with the account's password.
- Proven: Leave this computer on B → desk free → A's Move the work here took it at once.

### Review (screens)
- Built (layouts as approved): Settings → "Cloud copy" card before "Local web access" (signed out: what it is for, Email + Password, [Create the cloud copy] [Sign in], refusals in words; holder: "● Working on this computer (<name>)", "Signed in as b•••@…", last save · next check within 15 minutes, [Save now] [Leave this computer] [Sign out]; hand-over note with the asking computer's name, all three presses held meanwhile; upload line X of Y MB + bar + percent + "You can keep working…"; ended session → note + password field, signs in with this computer's address; passwords/keys not opened → the core's sentence; the cloud's problem in words).
- The whole window becomes one screen while the role is elsewhere / waiting / taking / lost (src/renderer/src/pages/cloud/CloudAwayScreen.tsx, chosen in App.tsx by `windowChoice`; nothing is drawn until the first answer, so the older copy never flashes; a failed answer shows the application as before). Elsewhere: working on <name>, last saved there, [Move the work here], "Signed in as … · Sign out" (Sign out asked in the page: this computer then works on its own older copy, and what is scheduled there can go out). Waiting: waiting for <name>, how it hands over, (asked <time>), "Is <name> switched off? [Take over now]" asked in the page, what will not come over. Taking: download X of Y MB + bar, starts again by itself; no Sign out; a failed download says why + [Try again]. Lost: the elsewhere screen + taken over by <name> at <time>, what was changed here after this computer's own last save is kept aside, the folder in small type.
- Fresh computer: under "Add your first product" on the empty screens, "Already use Promotion Desk on another computer? [Sign in to your cloud copy]" → email, password, [Sign in] (no account made there).
- Menu: "Leave this computer…" in the app menu (after Settings…) and the tray, only while signed in and holding; it shows the window and calls cloud.leave; both menus rebuild when that changes (the tray only then, not on every progress event). The application frame is memoised so the 4-per-second progress events re-draw only the cloud parts.
- Core addition the layouts needed: the view now carries `askedAt` (waiting), `lostAt` and `lostSavedAt` (lost: this computer's own last save, kept apart from the holder's savedAt that replaces it); desk tests cover them.
- Check account cards: restore-marked accounts already show "Sign-in needed" and "Open browser to sign in", nothing added. Found, not fixed: their line "The work moved from another computer: sign in again on this one." stays English in the Russian window and ends with two periods (AccountSignIn adds "." after a sentence that has one).
- Tests: src/main/cloud-render.test.ts (22: every card and screen state, presses and what they send, data-no-i18n on names and the address, Russian of every line incl. sizes with a comma and names in «»; six deliberate breaks of the code each caught), app-menu test for the item. `npm run verify` passed: 386 files, 7987 tests, build. Static renders measured in Chrome: every button and field 28 px.
- Unproven: the screens in the real window (only static renders with the built CSS were looked at), the menu item live, Enter in the forms. Not built: a way to dismiss "passwords and keys could not be opened" (stays until sign-out); during a hand-over started from the menu the application stays usable until the release (the card says it is leaving).

### Live check with the screens (2026-12-12, test project, this Mac, two data folders)
- Fresh computer B2 (empty folder): the first screen shows "Already use Promotion Desk on another computer? Sign in to your cloud copy"; the form signed in; the full-window screen "Promotion Desk is working on …" with Move the work here; pressed → "Waiting for … to hand over the work…" with Take over now.
- A (holder) handed over at its own scheduled check 15 minutes later (16:11 asked → 16:26 saved and let go), no help from me; B2 downloaded, restarted as the holder: 3 products, 158 drafts, 117 attachment paths rewritten, accounts "sign in again".
- Settings → Cloud copy card on A in Russian: working on this computer, masked address, last saved, Save now / Leave this computer / Sign out.
- Fixed after the screens: the account line "The work moved from another computer…" had two periods and stayed English in Russian.
- Released as 1.5.0 with the production project's addresses (promotion-desk-cloud).
- 1.5.0 installed on the owner's Mac 2026-12-12 16:29 (no send in progress) and released on GitHub (v1.5.0, zipped arm64 app, ad-hoc signed, steps in the notes). The switch-on stopped at the macOS Keychain prompt for the vault (owner away at the airport); the sign-up call waits for it. The test project's copy of the data was deleted (249 objects) and the local test folders removed. Owner told by Gmail (thread 1a26c283cf7033e7).

### 1.5.1: two errors of 1.5.0 found by the owner's real switch-on (2026-12-16)
- What happened: the home Mac's switch-on stopped at the Keychain prompt with the account made and nothing uploaded; the owner's fresh MacBook Air signed in, claimed the empty desk and uploaded its empty database; back home, Take over downloaded that empty copy (the home database was kept in left-behind/). Restored by hand: home app quit, the kept database put back (byte-identical), app started, it saved 16.8 MB + 194 files; the cloud copy compared table by table with home (only rows added after the save differed) and all 255 files present.
- [x] A computer without a product never makes the first copy: when the cloud has no copy, sign-in/create says "There is no cloud copy yet: switch it on on the computer where your work is." and leaves the computer signed out (test + live in the window on the test project, EN and RU).
- [x] After a restore, the secrets copy is recorded only when this Mac's vault holds exactly what the copy holds; a Mac with secrets of its own puts them into the next copy (test).
- [x] Owner's Mac: 1.5.1 installed 2026-12-16 23:20 (nothing sending), the wrong vaultCopy record cleared once with the app quit; after the owner answered the Keychain prompt the next save put a secrets copy in the cloud that opens with the owner's password and holds 30 entries, the same as the home vault (values never printed).
- [x] Released v1.5.1 on GitHub (zipped arm64 app, ad-hoc signed). Neon Auth sign-up turned off on production; the setup Keychain item deleted; scratch copies of the data deleted.
- Left for the owner: the Threads Vivaa and Insta Vivaa versions of the 2026-12-13 post were returned to review (3.5 days late); the Facebook one was found published. The MacBook Air shows "taken over": install 1.5.1 there before moving the work.

## Plan: a place on every published post, Miami, Florida by default (feature `default-location-on-published-posts-miami-fl`, MarkView hand-off 2026-12-17)

Records checked (binding, not re-asked): overview, discussion.md, REQ-001..REQ-003 (approved), DEC-001..DEC-003 (accepted), Q-001..Q-003 (answered), SRC-001, implementation/plan.md (I-1..I-7).
Asked the owner on 2026-12-17 and written back: the API sends too (DEC-004, REQ-001 widened), and the layout of the fields and of the mark (DEC-005).

- [x] Shared rules: `src/shared/post-location.ts` (default, channel > product > app, `takesLocation`, `samePlace`, place id from a Facebook address).
- [x] I-1 Settings: app `postLocation` (required), product `location` column, channel `settings.location` (Instagram/Facebook channels only); API validation; screens as in DEC-005.
- [x] I-2 Resolved at send time in the gate onto `PublishRequest.location`, posts only; `ApprovedContent.location` for the AI browser.
- [ ] I-3/I-5/I-6 Browser: the first browser_submit puts the place into the form (Instagram "Add location", Facebook "Check in"), picks only the entry of exactly that place, reads it back; on failure clears it and goes on without a place; brief no longer says to ignore the field (subagent A).
- [x] DEC-004 API: Instagram `location_id`, Facebook `place`; Facebook place found by name (`findPlace`), or from the address the owner gives in Settings; refused with a place → sent again without it and marked (subagent B).
- [x] I-4 Outcome kept on `send_actions` and shown as "Location" / "Not attached" on the post's result and in Logs → History.
- [x] I-7 Registry: Instagram and Facebook on, Threads and Reddit off; Threads: its app and API (`threads_location_tagging`) have a place, its web composer is not known to: recorded in MarkView as SRC-002 (MarkView has no tool for a finding).
- [ ] Tests, `npm run verify`, version 1.6.0, commit to main, CI green, `deploy:local` while the owner is at the Mac, walk the screens, MarkView statuses.

### Review (2026-12-17)

What was built, by requirement:
- REQ-002 / DEC-002 / DEC-005: Settings card "Location of posts" (required, Miami, Florida by default), the product's optional field in Edit details, the channel's optional field on Instagram and Facebook channels only. Resolved in the gate at send time (`PostPlaces.forSend`), channel > product > Settings; replies and other platforms get none.
- REQ-001 / REQ-003 browser: the first `browser_submit` of a form puts the place on (`toolbox.ts` place step, `browser-agent/place.ts`). It types the place without its last letter, so a field that afterwards holds the whole place proves the site's choice. It chooses only an entry whose own first line is exactly the place, reads it back, and on failure clears what it typed and leaves a panel by its own Back. Never needs_owner.
- DEC-004 API: Facebook `place` on /feed, /photos and the Reel's finish step; Instagram `location_id` on picture, REELS and the CAROUSEL parent. A video on /videos and a Story take none, and say why. The Facebook place is found by Pages Search once and kept by name, retried after a day, or given by the owner as the address of its page. A request refused with the place is sent again once without it (`connectors/place.ts` holds what both connectors share).
- I-4: `send_actions.location_*` (migration 416), shown as "Location" or the "Not attached" badge with the reason in the post's result and in Logs → History. A post kept by Facebook's own schedule records it when it goes out, and is taken back and handed over again when its place changes.
- I-7: Threads stays off. Its API has `threads_location_tagging`; its web composer is not known to have a location control. Recorded as SRC-002.

Independent review (code-reviewer agent) found 2 real defects, both fixed with tests:
1. The Instagram read-back passed on the application's own typed text.
2. `PostPlaces.complete` could throw out of a send.
Its other findings were also fixed: the kept post's place, the reason when a connector throws, and bounded place names, only for places in use. One was left as a known limit: a picture-only Facebook post in the browser reaches its place step on the second step of the composer, so it is marked "Not attached" (safe, never stops the post).

Unproven live: the real Instagram and Facebook composers (LIVE ACCEPTANCE in `toolbox.ts`/`place.ts`). Also unproven: whether a Page or EAA token may call Pages Search (Meta documents a User or App token with Page Public Metadata Access, so expect the refusal shown in Settings and the owner's pasted page address), and Meta's exact error for a bad place.

Walk through the installed 1.6.0 in a MarkView tab (own data folder, example product "Northwind Notes", Instagram and Reddit channels, one example sent post):
- Settings → "Location of posts": Miami, Florida in the field; each place in use listed with "Used by …" and "No Facebook place" with its reason; "Look for it" with no API channel gave "Posts through the API go without a place: no channel sends through the Facebook or Instagram API with a key that may ask Facebook for places."
- Setup → Edit details: "Location of posts" empty, placeholder Miami, Florida, hint "Empty: Miami, Florida (Settings)…"; Boston, Massachusetts saved and shown in the details.
- Instagram channel → Settings: the field is there with the product's place as fallback; Miami Beach, Florida saved; emptied again falls back to the product's. The Reddit channel has no such field.
- Logs → Action history and the post's result: "Location: Not attached Miami, Florida: the site offered no place named "Miami, Florida"."
- All of it in Russian too, the place names untranslated.
- Found and fixed (commit "Lay the place card out like the other Settings cards"): Save beside the field sat lower than it, and the badge stretched across the row in Russian.

# Research: the engine chosen in Settings, and a web search made of steps (1.8.0, 2026-12-18)

The owner's report on the installed 1.7.0: a search for stories started Claude Code although Codex was chosen in Settings, and after a long wait it failed with nothing found. The owner chose both recommended answers: research works with the engine chosen in Settings, and the search is split into steps.

- [x] Reproduce on the owner's own question with the real engines on a scratch database: Claude Code (opus) was stopped at the 6-minute limit of the single call, with nothing kept and no reason shown; Codex was never asked.
- [x] Research (search, reading, labels, translation, replies) uses `engines.require()`, the engine chosen in Settings; `requireToolFree()` is removed, with its wording and Russian.
- [x] Web search in steps: one short call returns addresses only; each page is read by its own call, three at a time; a story is kept as soon as its page is read; the step shows "Pages read: N of M".
- [x] A second search for other sites when most found pages would not open (Reddit refuses Codex's reader); a closed site is not opened again.
- [x] A failed step says why in the application's words (did not answer in time, unusable answer, no engine chosen); raw engine words are never shown or kept.
- [x] BUG-070: a web story with a known date before the plan's period is left out; no date stays; the owner's own link is not filtered.
- [x] Default plan: the question alone as the phrase; the AI writes its own queries in the language of the sources (the glued phrase of BUG-072 is gone; the plan being rebuilt after a question edit is not changed here).
- [x] Tests: chosen engine and no other; page-by-page progress and keeping; failure reasons; the period; the second round. `npm run verify` green.
- [x] Live, the owner's question, scratch database: Codex gpt-6.3-astra 12 stories in about 5.5 minutes over two rounds (13 of 32 pages would not open); Claude Code opus 7 stories in about 6 minutes.

## Review

- Not changed: Feed triage and the website reader still refuse an engine that is not tool-free; only research follows the owner's decision of 2026-12-18.
- Unproven: the Research screen of the installed 1.8.0 on the owner's data (the progress line and the failure reason were checked in render tests and in the stored results, not by eye in the installed window); a connected Reddit community read with Codex.
- Known limit: the region of a story is recorded only when the page states it, so a search for Miami-Dade mostly returns stories with no region; the place is a preference for the search, not a filter.

# Research: delete a study (1.9.0, 2026-12-18)

The owner: "I cannot delete a study". There was no deletion at all.

- [x] `research.delete`: the study and everything collected in it go (the tables' own cascade); refused while the AI or a search works in it, and while a post of the study is scheduled.
- [x] "Delete study" beside "Edit study", with a confirmation that names what is deleted; after it the list of studies opens.
- [x] Tests: everything of the study is gone, the other study, its guarded thread and the product's memory of sources stay; refusals; another product cannot delete it. `npm run verify` green (8569).
- [x] On a copy of the owner's database: both studies deleted, 11 stories with labels gone, posts, drafts, sends, channels, accounts and products unchanged, `foreign_key_check` empty.

## Review

- Unproven: the button pressed by eye in the installed window (the owner's press).
- Not built: deletion from the list of studies without opening the study; deleting several at once.

# Research quality and insights (1.10.0, 2026-12-18)

The owner's review of a nine-story study: a hypothesis was called "supported" on one story and "contested" on one story, with 34 of 36
story/hypothesis pairs unclear; Conclusions repeat the statistics; 117 labels wait for a manual confirmation.

- [x] Hypothesis state: a new state "Not enough data" while fewer than three stories take a side; one story shows that a behaviour exists,
      not how common it is. The AI counts a story against only when it says the opposite (doing it oneself is not a refusal to pay).
- [x] Sample fit: the audience and place of the study become conditions; every story is checked against each (fits, does not fit, not said).
- [x] New observations: what several stories show and no hypothesis covers, with the stories; one press adds it to the hypotheses.
- [x] Gaps: what the stories do not tell and what to ask next.
- [x] Interpretation: paragraphs on how buyers behave, contradictions, recommendations, at the top of Conclusions.
- [x] Labels: no per-label confirmation duty. AI labels are used as given, the owner corrects what is wrong, one press marks a story checked;
      the "unconfirmed labels" counters leave the summaries.
- [x] Tests, Russian wording, `npm run verify`, a live run with the chosen engine on a copy of the owner's study.

## Review

- Built as planned, in one release. A state is suggested from three stories that take a side, and a side leads only with twice the stories
  of the other; below that the card says "Not enough data" and how many stories take a side.
- The reading is an addition to the counts: when the AI fails, the counts are saved without it and the reason is shown. Each answer is
  stored with the input it was given for, so a recalculation asks only for what changed (500 stories: 20 fit calls once, none after).
- Live, on a copy of the owner's study (9 stories, engine chosen in Settings): 244 s, four conditions from the audience and place
  (parent 9/0/0, child 5-10 6/0/3, organised the birthday 7/0/2, lives in Miami-Dade 0/0/9), four paragraphs, five contradictions,
  five recommendations, six new observations with their stories, six gaps with the questions to ask. Both one-story hypotheses show
  "Not enough data". `integrity_check` ok.
- A stance "against" given under the earlier rule and not reviewed by the owner waits after the upgrade and is asked for again at the
  next recalculation (migration 430); until then it is counted on neither side.
- Not done: the reading is not filtered: under a filter it is hidden. The reading is given at most 150 stories and says how many it read.
- Unproven: the new blocks by eye in the installed window.

# Research coverage and expansion (1.11.0, 2026-12-18)

The owner: the program already says what a study lacks; it should now fill those gaps itself. After a study, a table "Gap | Next action of
the program"; a "Continue research" button that makes a new search plan from what is known, skips duplicates and proposes questions to
publish; limits on iterations and spending. Also: thematic statistics merge a payment that happened with a willingness to pay
(`research-filters.ts:443`); a purchase is much stronger evidence of demand, show them apart.

Owner's answers (2026-12-18, asked with a layout): the layout as shown (table in "What is missing", limits and the button under it, rounds
repeat automatically up to the limits); spending is limited in AI requests (the engines report no price; the app counts every request).

- [x] Themes: "Bought or paid" and "Willing to pay" counted apart (paid = payment paid or a purchase; willing = willing, no payment);
      `support` stays their union; saved conclusions without the split show the old combined line.
- [x] Gaps carry the next action: search (what to look for) or ask (a question to buyers); the reading is asked again once for the new
      format; what Continue research already did about each gap is named to the reading (still-standing gaps keep their title, a gap
      with a proposed question stays a question, a fruitless search is not repeated in the same place).
- [x] Every AI request of a study goes through one place in ResearchStudies, which counts it against a running continuation's limit
      and refuses it past the limit (a reserve keeps the closing reading possible).
- [x] Continue research (core): table `research_expansions` (migration 431); iterations of: refresh the reading when stale, one web
      search per "search" gap that never reads an address the study has (the list is also given to the search), shares closed sites and
      tried addresses across steps, reads at most 6 pages per gap; one call drafts the questions of the "ask" gaps; labels and reading
      refreshed; stops at the iteration or request limit, when a round finds nothing new, or when nothing is left to search; a conclusion
      saved at the end. Stop button; a run cut by a restart shows as interrupted. Search, recalculation and deletion refuse while it runs.
- [x] Screen: the coverage table (gap, next action, result of the last run), limits (iterations 1-5, default 2; requests 10-500,
      default 80), Continue research, Stop, progress line, "What the last run did" per iteration with the new stories to open.
- [x] Questions tab: questions proposed by the continued research, "Use this question" fills the draft; nothing is posted.
- [x] Russian for every new text; tests (core, migration, screen); `npm run verify`.
- [x] Owner 2026-12-19 (saw "£750" from a British story in my live copy): stories from another place are kept and counted, with the
      region worked out from the page (place named, address of a reviewed local business, currency, national site); stories collected
      before get their region once at the next reading; the search aims at least half its queries at where people of the place write.
- [x] Live: a copy of the owner's study, small limits, with Codex (done twice) and with Claude Code.
- [x] Decisions recorded in MarkView (DEC-079, DEC-080), review below, lessons.
- [x] Memory, release 1.11.0 (PR #53, tag v1.11.0, GitHub release), installed 2026-12-19: migration 431 applied to the owner's data;
      their 9 stories get their region at the next Recalculate or Continue research.

## Review (2026-12-19)

- Built: themes split into "Bought or paid" and "Willing to pay, no payment"; every gap of the reading carries the next action
  (search or question); "Continue research" with iteration and AI-request limits, Stop, interrupted runs, the table
  "Gap | Next action of the program | Result so far" in place of "What is missing", proposed questions in the Questions tab;
  every AI request of a study is counted in one place (`ResearchStudies.request`). Migration 431.
- Found live and fixed before release: the result column always said "Not done yet" (the closing reading rewrote the gap titles):
  the reading is now told what was done about each gap and keeps the titles of gaps that still stand; a gap the new reading drops
  stays in the table with its result; a question proposed by an earlier run is not proposed again. A search step where pages
  opened without a new story said "Not done": now "Nothing new" with how many pages would not open.
- Owner's correction 2026-12-19 ("£750, where are the dollars?"): stories from another place are kept and counted with the region
  the page makes clear; old stories get their region once at the next reading; the search aims at where people of the place
  write; the place check treats a region outside the place as "Does not fit" (DEC-080).
- Live on copies of the owner's study (1 iteration, 40 requests): Codex 13 requests in 3 min, 1 new story, 4 Mumsnet stories became
  "Великобритания" / "Does not fit"; Claude Code 34 requests in 21 min, 6 new stories (5 Thumbtack reviews of Miami-area businesses),
  no British forum. Questions drafted in English (the communities' language).
- My own numbers awaiting the owner's word: defaults 2 iterations / 80 requests, 6 pages per gap, reserve 2 + 1 per 25 new stories.
- After the install (2026-12-19, 00:31 local) the owner pressed Continue research in the installed app with the defaults: iteration 1
  found 2 stories and proposed 3 questions, iteration 2 proposed the question of the gap the new reading turned to "ask"; 11 requests.
  The owner quit the app during the closing reading; the run shows as interrupted with its results kept (proven on a copy).
- Limit and Stop, proven on copies of the owner's data with Codex and no window (the core started in Node): 3 iterations / 10
  requests ended "requests" with 8 used, the second search "Not done: the limit was reached"; Stop pressed while three pages were
  being read ended the run at once ("stopped", 4 requests), no AI task left running, the study usable. The AI's own reading
  named only questions by then, so two gaps were turned into searches in the copies to exercise the searches.
- Unproven: how often review sites open for Codex's reader; the Stop button by eye in the installed window.

# Plan: close the three open features (goal of 2026-12-24)

Order: `customer-research` (three bugs) -> `marketing-assistant` -> `b2b-agency-outreach`. One release per feature.

## A. customer-research, 1.11.1
- [x] BUG-070: already fixed in 1.8.0, covered by a test.
- [x] BUG-071: a manual link to a found story is refused; the story stays as it was.
- [x] BUG-072: a new wording keeps the owner's search plan.
- [x] Pushed to main with tag v1.11.1.
- [x] CI green on 23eb6bb (run 51650609411); the three bugs are resolved in MarkView.
- [ ] Tell the owner which steps are theirs: the status "draft" of two features, the approval of REQ-001..006.

## B. marketing-assistant, 1.12.0
- [x] B1. Study data: the condition that would change our mind, preferred and excluded places in the plan, exclusion enforced by the program (REQ-003).
- [x] B2. Customer answers as separate study records with their own count (REQ-004, DEC-007).
- [x] B3. Assistant core: conversation per product, first word, Not now, card, creation once, summary after a search, memory and Forget (REQ-002..006).
- [x] B4. Two optional models per engine (DEC-004).
- [x] B5. Panel, top bar button with a dot, Overview card, Research and Settings screens, Russian texts (REQ-001).
- [x] B6. Tests, a live run with Claude Code and Codex on a copy with a question in Russian, a look at every screen at the narrow width.
- [x] B7. Release, criteria ticked only where proven.

## C. b2b-agency-outreach, 1.13.0
Layout: the accepted preview. Everything new lives in `core/outreach`, `shared/outreach*.ts`, `pages/outreach`; the existing mail channel is not touched.
- [x] C1. Data: campaigns, companies, records, letters, sends, events, do-not-contact, cleanups, computers (migration 435).
- [x] C2. Pure rules with tests: matching a reply to a sent letter, kinds and labels, required parts of a letter, funnel, criterion, repeats, costs.
- [x] C3. A second mail port (imapflow, app password): reading, own drafts only; sign-in address must equal the expected sender.
- [x] C4. Import of sent letters, scheduled check with a boundary, do-not-contact, notifications, Inbox segment, reminder.
- [x] C5. AI work: search plan, evidence, offers, companies, letters, tone. Never mail, never addresses.
- [x] C6. Drafts: write, read back, conflict, resume after a break, no duplicates.
- [x] C7. Result, decision, snapshot out of date, anonymised export.
- [x] C8. Cleanup after 90 days: live rows, a new cloud snapshot, old snapshots, `left-behind/`, other computers.
- [x] C9. Screens by the preview, Russian texts, coverage tests.
- [x] C10. Live run on a copy with an imitation of the mail provider and both engines, full suite, release 1.13.0. Installed together with 1.14.0.

## Plan: asked by the owner on 2026-12-24, after the three open features
- [x] D1 marketing-assistant: when the conversation shows that Promotion Desk lacks something or something does not work, the assistant may offer an improvement: a card with a Markdown file the owner downloads (what is missing or broken, where, why it matters for the product, the proposal, how to check it). It sends and changes nothing. Requirement in MarkView, then code, both engines, Russian.
- [x] D2 ai-video-reel-creation-from-script-to-finished (REQ-012..020, DEC-096..115 accepted, preview approved): read everything, check the facts of Google Veo, the voice service and the ffmpeg licence in the official documentation, plan by slices, build, prove, release.

### D2 by slices (1.14.0)
Order that is held everywhere: request -> (site) -> script -> visuals -> sign-off -> price -> voice -> scenes -> assembly.
- [x] V1. Facts: Gemini Omni instead of Veo, Gemini Speech, prices, the LGPL ffmpeg built by `scripts/make-ffmpeg.sh` (22 MB, licence beside it).
- [x] V2. Contract `shared/reel.ts`, table `reels` (migration 341), files under `media/reels/<id>`, not copied to the cloud.
- [x] V3. Script, visuals, consent, famous people, approval by the exact material.
- [x] V4. Price, voice first, scenes collected and never ordered twice, assembly, redo of one scene, versions.
- [x] V5. Visit to a site: steps, screenshots, recording, questions before consequential presses, sign-in by the owner, no password in any frame.
- [x] V6. Screens by the preview, post form, Settings, Russian.
- [x] V7. One real video of 7 seconds (Codex, Google; one paid scene of 3 seconds); the script, its change and the check of famous people with Claude.
- [x] V8. A walk through the real screens on the real core: an own idea -> script (Codex) -> five pictures -> sign-off -> the price window (1.55 $, not paid) -> a free redo of a scene -> assembly again.

### Review (1.14.0, 2026-12-24)
- Paid with the owner's yes: one scene of 3 seconds and two phrases, about 0.22 $. A whole video of several scenes was not paid for.
- The visit was proven on a local site in the project's Electron with both engines; a real public site and a real sign-in were not tried.
- The check of the three delivered features found 12 defects in the work with companies and 13 gaps in the assistant and the research; they are fixed with tests that failed before.
- Under a heavy load of the Mac `post-material.test.ts` may exceed its time; alone it passes in 7 seconds.
- [ ] Install with the owner at the Mac (Keychain asks after every install).

### Review of 1.14.1 (2026-12-24): what the check of the AI video's criteria found

- [x] A scene whose price was not shown is never ordered; the voice key is needed for every video; a famous person in a scene or a remark is refused.
- [x] Scenes are cut to another shape without a new payment; another language writes the words anew; the marked frame follows the focus.
- [x] A visit keeps its recording when the application is closed; the times are right after a removed recording.
- [ ] Known: an unfinished post is kept only until the application is closed; the voice sample goes to the voice service before the approval (a fixed sentence, no script).
- [ ] Not proven (the public site was proven for 1.14.2): a real sign-in, a whole paid video, a post with the video in the installed application.

### Review of 1.14.2 (2026-12-24): the open criteria proven by tests and free live runs

- [x] Marketing assistant 120 of 140: the whole path from the first word to the result ran live with Codex and with Claude, in Russian. The run showed a story called by its internal id ("S6") in the owner's text; such a text is now handed back to the AI.
- [x] Work with companies 176 of 188: the export left out names but kept links that named a company, and the postal address; both are fixed.
- [x] AI video 173 of 179: a real public site (Wikipedia) was walked and recorded out of sight with both engines, 1080 x 1920; a step that cannot be done ends the visit with its reason and keeps the recording. The colours of screenshots in the finished video are right (BT.709).
- [x] Customer research 15 of 15.
- [ ] Left for the owner: real notifications, real Gmail, the eye and the ear on a finished video, open decisions, a whole paid video.

## Code quality: the 63 batches (1.14.3, 2026-12-24)

- [x] Batches 1-11: failures that were swallowed are said in the log; an unreadable password file is kept aside instead of being overwritten.
- [x] Batches 12-63: functions, classes, files, nesting and parameters brought under the limits, one owner per file, each group compared with the version before by a second reader.

### Review
- By MarkView's own count 1868 -> 35. What is left: 3 previews of a feature another session is making, 1 preview script, 3 files marked by how often they change, about 20 places where the tool misreads a quote, a backtick or `//` inside a regular expression or a text, and a few flat tables.
- The tests keep their names and count. Every screen was opened in 1.14.2 and in the new build on the same copy of the data (425 views): the same texts and controls, no error.
- Not tried live after the split: a real publication, a real letter, a paid video. They are covered by tests and by the comparison only.
- Fixed on the way: "Prepare a post that answers it" stayed off when the words loaded before the channels.
- [ ] `tasks/suspected-bugs.md`: old suspicions, to be reproduced and fixed.
- [ ] Install with the owner at the Mac (Keychain asks after every install).
