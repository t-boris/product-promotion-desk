---
type: feature
id: default-location-on-published-posts-miami-fl
title: Default location on published posts (Miami, FL)
status: resolved
owner: Boris Tsekinovsky
created: 2026-12-17
provenance: Created from the feature intake
understanding:
  Problem: known
  Target Users: known
  Primary Workflow: known
  Permissions: n/a
  Failure Scenarios: known
  Data Model: known
  Notifications: n/a
  Security: known
  Analytics: n/a
  Dependencies: known
  Acceptance Criteria: known
schema: 1
understanding_notes:
  Problem: Посты выходят без локации; владелец хочет локацию на каждом посте, где платформа это позволяет.
  Target Users: Владелец, публикующий посты через приложение.
  Primary Workflow: Приложение (не ИИ) вводит локацию, выбирает подсказку, проверяет и публикует; сначала Instagram и Facebook.
  Permissions: Новых ролей и прав нет.
  Failure Scenarios: Если локацию поставить не удалось — публикуем без неё и помечаем в результате поста; needs_owner из-за локации не вызывается.
  Data Model: Глобальная настройка (Miami, Florida) + переопределение у продукта и у канала; канал важнее продукта. Порядок «канал > продукт» — мой вывод из того, что канал принадлежит продукту.
  Notifications: Отдельных уведомлений нет; пометка видна в результате поста.
  Security: Локация — значение из настроек, ИИ не выбирает место сам, как и с flair/topic.
  Analytics: Только пометка «локация не поставлена» у поста.
  Dependencies: Есть ли поле локации у Threads и других платформ, нужно проверить отдельно для каждой; Reddit — нет поля.
  Acceptance Criteria: Критерии заданы в REQ-001…REQ-003.
questions_left: 0
issue: "#46"
updated: 2026-12-17
---

# Default location on published posts (Miami, FL)

## Idea

Whenever the application publishes a post to a platform that lets a post carry a location (Instagram and Facebook; possibly others later), it must always attach one. Unless something else is set, the location is "Miami, Florida". This covers posts sent in the account's browser (the AI's post mission) and posts sent through the Instagram and Facebook APIs (DEC-004).

## Problem

Posts are currently published with no location. The browser agent is explicitly told to ignore the "Add location" field, and any step other than Next/Continue sends the post to needs_owner. Posts therefore miss local reach and geo-discovery that the owner wants on every post.

## Scope

IN: automated post publication (kind = post) through the browser post mission on platforms whose composer offers a location field, Instagram and Facebook first; a default location value of "Miami, Florida"; choosing a location from the platform's suggestions; checking that the location was applied. OUT: replies/comments; profile/account "place" fields (sign-up and profile missions); platforms without a location field (e.g. Reddit); per-photo EXIF geotags; any location-based targeting or ads.

## Existing behaviour

- PLATFORM_RECIPES brief the AI per platform (reddit, instagram, facebook, threads). The Instagram recipe explicitly says the caption box is never "Add location". After pictures are attached the AI may click only Next/Continue; anything else the page needs → report needs_owner. (`src/core/browser-agent/post-mission.ts`)
- NON_POST_TEXT_FIELD (line ~571) classifies "Add location" / "местоположение" inputs as auxiliary fields that are never the post text: a location input is recognised but nothing ever types into it. (`src/core/browser-agent/toolbox.ts`)
- ApprovedContent (what the owner approved: title, text, link, destination, attachments, flair, topicTag). Optional extras like flair (Reddit) and topicTag (Threads) follow one pattern: approved value → the application (not the AI) sets it on the form and reads it back. Location would naturally be such an approved field. (`src/core/browser-agent/post-submit.ts`)
- ProfileFields.place ('City and country, in words') exists on account profiles, but it is used only for profile and sign-up missions, not for posts. (`src/shared/types.ts`)
- The Facebook recipe already sends the post to needs_owner on unexpected dialogs (e.g. audience review). The same mechanism is available if the location can't be set. (`src/core/browser-agent/post-mission.ts`)
