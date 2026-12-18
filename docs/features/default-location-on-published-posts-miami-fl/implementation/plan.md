---
type: plan
feature: default-location-on-published-posts-miami-fl
title: Default location on published posts (Miami, FL)
issues:
  - id: I-1
    title: "Location settings: global default, product and channel overrides"
    summary: Add an application-wide location setting with default value "Miami, Florida" and optional location fields on product and channel settings, editable by the owner in the settings UI. Implement a resolver that returns the effective location for a channel at publish time, checking the channel first, then the product, then the global value. Cover the resolver with unit tests for all override and clear cases. The approval step gets no per-post location field.
    requirements: [REQ-002]
    decisions: [DEC-002]
  - id: I-2
    title: Carry effective location in ApprovedContent at publish time
    summary: Extend ApprovedContent with an optional location extra, handled like flair and topicTag. When a post (kind = post) starts publishing, fill the extra from the resolver. Replies and comments never get it. Platforms without verified location support ignore it. Because the value is resolved at publish time, a settings change made after approval still takes effect.
    requirements: [REQ-001, REQ-002]
    decisions: [DEC-002, DEC-003]
  - id: I-3
    title: Application-driven location setter with read-back verification
    summary: In post-submit, add a step run by the application (not the AI) that finds the composer's location input (NON_POST_TEXT_FIELD already recognises it), types the effective location, picks only the suggestion that matches it, and reads back the selected place. If the field is missing, no suggestion matches, or the read-back fails, the step clears any partial value and returns a 'not attached' outcome. It never chooses another place and never raises needs_owner.
    requirements: [REQ-003]
    decisions: [DEC-001, DEC-002]
  - id: I-4
    title: Record 'location not attached' marker on post results
    summary: "Add a location outcome to the post's publish result: attached (with the place), not attached (with the reason), or not applicable (platform unsupported or reply). Show the 'location not attached' marker to the owner wherever post results are displayed. Platforms without location support are never marked as failures."
    requirements: [REQ-001, REQ-003]
    decisions: [DEC-001, DEC-003]
  - id: I-5
    title: "Instagram: enable location step in recipe and post mission"
    summary: Update the Instagram PLATFORM_RECIPE so the AI no longer treats 'Add location' as something to ignore, and let the location step run in the flow alongside Next/Continue without triggering needs_owner. Call the application location setter at the correct point in the Instagram composer, before Share. Add tests and a manual verification checklist.
    requirements: [REQ-001, REQ-003]
    decisions: [DEC-001, DEC-003]
  - id: I-6
    title: "Facebook: enable location (check-in) step in recipe and post mission"
    summary: Update the Facebook recipe and post mission to open the composer's location/check-in control and call the application location setter before Post. Existing needs_owner handling for other unexpected dialogs, such as audience review, stays in place, but a location failure alone never triggers it. Add tests and a manual verification checklist.
    requirements: [REQ-001, REQ-003]
    decisions: [DEC-001, DEC-003]
  - id: I-7
    title: Platform location-support registry; Threads investigation
    summary: "Add an explicit per-platform flag for verified location support: Instagram and Facebook on, Reddit and Threads off. Only flagged platforms run the location step or can get the 'not attached' marker. Investigate whether the Threads composer has a location field and record the result, so Threads can be enabled later as a follow-up."
    requirements: [REQ-001]
    decisions: [DEC-003]
updated: 2026-12-17
schema: 1
---

# Implementation plan — Default location on published posts (Miami, FL)

## I-1: Location settings: global default, product and channel overrides

Add an application-wide location setting with default value "Miami, Florida" and optional location fields on product and channel settings, editable by the owner in the settings UI. Implement a resolver that returns the effective location for a channel at publish time, checking the channel first, then the product, then the global value. Cover the resolver with unit tests for all override and clear cases. The approval step gets no per-post location field.

Requirements: REQ-002
Decisions: DEC-002

## I-2: Carry effective location in ApprovedContent at publish time

Extend ApprovedContent with an optional location extra, handled like flair and topicTag. When a post (kind = post) starts publishing, fill the extra from the resolver. Replies and comments never get it. Platforms without verified location support ignore it. Because the value is resolved at publish time, a settings change made after approval still takes effect.

Requirements: REQ-001, REQ-002
Decisions: DEC-002, DEC-003

## I-3: Application-driven location setter with read-back verification

In post-submit, add a step run by the application (not the AI) that finds the composer's location input (NON_POST_TEXT_FIELD already recognises it), types the effective location, picks only the suggestion that matches it, and reads back the selected place. If the field is missing, no suggestion matches, or the read-back fails, the step clears any partial value and returns a 'not attached' outcome. It never chooses another place and never raises needs_owner.

Requirements: REQ-003
Decisions: DEC-001, DEC-002

## I-4: Record 'location not attached' marker on post results

Add a location outcome to the post's publish result: attached (with the place), not attached (with the reason), or not applicable (platform unsupported or reply). Show the 'location not attached' marker to the owner wherever post results are displayed. Platforms without location support are never marked as failures.

Requirements: REQ-001, REQ-003
Decisions: DEC-001, DEC-003

## I-5: Instagram: enable location step in recipe and post mission

Update the Instagram PLATFORM_RECIPE so the AI no longer treats 'Add location' as something to ignore, and let the location step run in the flow alongside Next/Continue without triggering needs_owner. Call the application location setter at the correct point in the Instagram composer, before Share. Add tests and a manual verification checklist.

Requirements: REQ-001, REQ-003
Decisions: DEC-001, DEC-003

## I-6: Facebook: enable location (check-in) step in recipe and post mission

Update the Facebook recipe and post mission to open the composer's location/check-in control and call the application location setter before Post. Existing needs_owner handling for other unexpected dialogs, such as audience review, stays in place, but a location failure alone never triggers it. Add tests and a manual verification checklist.

Requirements: REQ-001, REQ-003
Decisions: DEC-001, DEC-003

## I-7: Platform location-support registry; Threads investigation

Add an explicit per-platform flag for verified location support: Instagram and Facebook on, Reddit and Threads off. Only flagged platforms run the location step or can get the 'not attached' marker. Investigate whether the Threads composer has a location field and record the result, so Threads can be enabled later as a follow-up.

Requirements: REQ-001
Decisions: DEC-003
