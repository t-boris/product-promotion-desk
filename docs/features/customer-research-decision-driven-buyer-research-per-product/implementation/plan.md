---
type: plan
feature: customer-research-decision-driven-buyer-research-per-product
title: Customer Research — decision-driven buyer research per product (v1, VIVAA Reddit pilot)
issues:
  - id: I-1
    title: Research study data model and per-product card
    summary: Add persisted research study entities scoped to a product (question with version history, audience, geography, language, period, hypothesis, pending decision, stage, pause state), the study list in the product's Research section, and isolation so studies and sources never leak across products even with shared accounts. Editing the question after collection keeps prior wording and marks the summary as needing review; pausing stops new jobs and surfaces scheduled posts with the standard cancel option.
    requirements: [REQ-018]
    decisions: [DEC-063]
  - id: I-2
    title: Read-only story search with web search plus chosen communities
    summary: "Build the search run: proposed phrases, owner-chosen communities, language and period shown and editable before running; execute via existing per-product AI web search and Reddit connector reads only, treating content as untrusted plain text. Record origin, link, date, channel, relevance reason; dedupe by address, never resurrect excluded findings; distinguish empty, unreachable, missing-login and partial failures with retry."
    requirements: [REQ-019]
    decisions: [DEC-063, DEC-064]
  - id: I-3
    title: Finding storage minimisation, PII scrubbing and curation
    summary: Store per finding only summary, extracted fields, at most one short PII-free quote and link metadata; never persist full third-party text, children's names, contacts or exact birth dates. Findings are included by default; owner can exclude, restore or correct, persisted across re-search. Detect deleted originals, mark them unverifiable and exclude from later conclusions without altering earlier ones. Shared scrubbing pipeline reused by reply collection.
    requirements: [REQ-019, REQ-021]
    decisions: [DEC-065, DEC-066]
  - id: I-4
    title: Approved research question post through the send gate
    summary: "Let the owner draft a neutral past-experience question from an available product account to one Reddit community: show community rules and eligibility (no send if forbidden/unclear), author name and role, disclosed affiliation, editable/rejectable draft. Route through the existing approval/send gate; changes to text, account or target invalidate approval; store link or verifiable status, block retry on uncertain outcome, enforce one product login per thread."
    requirements: [REQ-020]
    decisions: [DEC-063]
  - id: I-5
    title: Reply collection for the research thread
    summary: Attach replies of the confirmed thread to the study on the existing ~3h monitoring schedule and via manual refresh; dedupe by channel/thread/message id, update on edit, mark deleted replies and exclude them from new conclusions. Exclude own messages from evidence, group multiple messages per story, disable auto-replies, allow owner clarification drafts via approval from the same author, keep data on refresh failure, allow manual link attachment. Show last successful read, new-reply count and errors; apply storage minimisation.
    requirements: [REQ-021]
    decisions: [DEC-063, DEC-066]
  - id: I-6
    title: AI story labelling, traceable summary and owner decision
    summary: Label each included story immediately with AI (situation, difficulty, action, outcome, payment status distinguishing paid / willing / free / no data, stance per assumption), mark unconfirmed labels, let owner confirm/correct with persistence across recalculation and count corrections for pilot metrics. Produce themes drilling down to sources with counter-examples, gaps and sample bounds, separating found discussions from replies; no market extrapolation. Owner records decision and next test or 'insufficient data'; new replies mark summary stale; never modify passport or posts.
    requirements: [REQ-022]
    decisions: [DEC-063, DEC-065, DEC-066]
  - id: I-7
    title: Five linked tabs UI with consistent counts and drill-down
    summary: "Implement study header and the Assumptions, Questions, Answers, Statistics and Conclusions tabs over the same records: evidence states (no data/supported/contested/mixed, owner-confirmed, no numeric score), question versions with linked answers, per answer–assumption for/against/unclear marks, statistics counting threads, unique messages and stories separately with unknown row and unconfirmed-label counts, click-through to exact records, filters persisting across tabs, explained empty states, no region defaulting to Miami, and the 3→2→3 consistency scenario."
    requirements: [REQ-023, REQ-022]
    decisions: [DEC-065]
updated: 2026-12-18
schema: 1
---

# Implementation plan — Customer Research — decision-driven buyer research per product

## I-1: Research study data model and per-product card

Add persisted research study entities scoped to a product (question with version history, audience, geography, language, period, hypothesis, pending decision, stage, pause state), the study list in the product's Research section, and isolation so studies and sources never leak across products even with shared accounts. Editing the question after collection keeps prior wording and marks the summary as needing review; pausing stops new jobs and surfaces scheduled posts with the standard cancel option.

Requirements: REQ-018
Decisions: DEC-063

## I-2: Read-only story search with web search plus chosen communities

Build the search run: proposed phrases, owner-chosen communities, language and period shown and editable before running; execute via existing per-product AI web search and Reddit connector reads only, treating content as untrusted plain text. Record origin, link, date, channel, relevance reason; dedupe by address, never resurrect excluded findings; distinguish empty, unreachable, missing-login and partial failures with retry.

Requirements: REQ-019
Decisions: DEC-063, DEC-064

## I-3: Finding storage minimisation, PII scrubbing and curation

Store per finding only summary, extracted fields, at most one short PII-free quote and link metadata; never persist full third-party text, children's names, contacts or exact birth dates. Findings are included by default; owner can exclude, restore or correct, persisted across re-search. Detect deleted originals, mark them unverifiable and exclude from later conclusions without altering earlier ones. Shared scrubbing pipeline reused by reply collection.

Requirements: REQ-019, REQ-021
Decisions: DEC-065, DEC-066

## I-4: Approved research question post through the send gate

Let the owner draft a neutral past-experience question from an available product account to one Reddit community: show community rules and eligibility (no send if forbidden/unclear), author name and role, disclosed affiliation, editable/rejectable draft. Route through the existing approval/send gate; changes to text, account or target invalidate approval; store link or verifiable status, block retry on uncertain outcome, enforce one product login per thread.

Requirements: REQ-020
Decisions: DEC-063

## I-5: Reply collection for the research thread

Attach replies of the confirmed thread to the study on the existing ~3h monitoring schedule and via manual refresh; dedupe by channel/thread/message id, update on edit, mark deleted replies and exclude them from new conclusions. Exclude own messages from evidence, group multiple messages per story, disable auto-replies, allow owner clarification drafts via approval from the same author, keep data on refresh failure, allow manual link attachment. Show last successful read, new-reply count and errors; apply storage minimisation.

Requirements: REQ-021
Decisions: DEC-063, DEC-066

## I-6: AI story labelling, traceable summary and owner decision

Label each included story immediately with AI (situation, difficulty, action, outcome, payment status distinguishing paid / willing / free / no data, stance per assumption), mark unconfirmed labels, let owner confirm/correct with persistence across recalculation and count corrections for pilot metrics. Produce themes drilling down to sources with counter-examples, gaps and sample bounds, separating found discussions from replies; no market extrapolation. Owner records decision and next test or 'insufficient data'; new replies mark summary stale; never modify passport or posts.

Requirements: REQ-022
Decisions: DEC-063, DEC-065, DEC-066

## I-7: Five linked tabs UI with consistent counts and drill-down

Implement study header and the Assumptions, Questions, Answers, Statistics and Conclusions tabs over the same records: evidence states (no data/supported/contested/mixed, owner-confirmed, no numeric score), question versions with linked answers, per answer–assumption for/against/unclear marks, statistics counting threads, unique messages and stories separately with unknown row and unconfirmed-label counts, click-through to exact records, filters persisting across tabs, explained empty states, no region defaulting to Miami, and the 3→2→3 consistency scenario.

Requirements: REQ-023, REQ-022
Decisions: DEC-065
