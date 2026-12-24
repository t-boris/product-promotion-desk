import type { Migration } from './migrations'

/** lifecycle migrations. Ids must stay inside this area's range (see migrations.ts). */
export const LIFECYCLE_MIGRATIONS: Migration[] = [
  {
    id: 400,
    name: 'scheduler state and lifecycle indexes',
    sql: `
-- Per-channel scheduling state that must survive a restart: the failure streak drives the exponential
-- backoff, and auto_resume remembers that the scheduler stopped the channel because of an account or
-- capability problem, so it may resume the channel by itself once that problem is gone.
CREATE TABLE scheduler_state (
  channel_id TEXT PRIMARY KEY REFERENCES channels(id) ON DELETE CASCADE,
  consecutive_failures INTEGER NOT NULL DEFAULT 0,
  auto_resume INTEGER NOT NULL DEFAULT 0,
  last_error TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL
);

-- Action history and daily digests read these ranges.
CREATE INDEX IF NOT EXISTS idx_actions_attempted_at ON send_actions(attempted_at);
CREATE INDEX IF NOT EXISTS idx_comments_channel_seen ON comments(channel_id, first_seen_at);
`
  },
  {
    id: 401,
    name: 'post standing: is a confirmed post still up',
    sql: `
-- What the platform says about a confirmed post when it is looked at again (a site can remove a post after it was published):
-- 'live' or 'removed', why in words, and when it was last looked at. Null: never read (a platform that cannot be read is not checked).
ALTER TABLE send_actions ADD COLUMN standing TEXT;
ALTER TABLE send_actions ADD COLUMN standing_note TEXT;
ALTER TABLE send_actions ADD COLUMN standing_checked_at TEXT;
`
  },
  {
    id: 402,
    name: "post standing: the community's own words under a removed post",
    sql: `
-- What the community wrote under a post it took down (its bot's or a moderator's pinned comment) and who wrote it. Null: none, or the post is up.
ALTER TABLE send_actions ADD COLUMN standing_notice TEXT;
ALTER TABLE send_actions ADD COLUMN standing_notice_by TEXT;
`
  },
  {
    id: 403,
    name: 'results per post: what the site shows under a sent post, now and over time',
    sql: `
-- The latest reading stands on the send itself (what a row and a card show); NULL: the site does not show it, or it was never read.
ALTER TABLE send_actions ADD COLUMN likes INTEGER;
ALTER TABLE send_actions ADD COLUMN comments INTEGER;
ALTER TABLE send_actions ADD COLUMN views INTEGER;
ALTER TABLE send_actions ADD COLUMN numbers_read_at TEXT;
-- Every reading, for the line over time.
CREATE TABLE post_number_readings (
  action_id TEXT NOT NULL REFERENCES send_actions(id) ON DELETE CASCADE,
  read_at TEXT NOT NULL,
  likes INTEGER,
  comments INTEGER,
  views INTEGER,
  PRIMARY KEY (action_id, read_at)
);
`
  },
  {
    id: 404,
    name: 'weekly review: the words and the one change of a week',
    sql: `
-- One row per product and week (the local date of its Monday). The numbers of the page are counted from the sends when it is shown; kept here are
-- the AI's words, the one change and what the owner answered. by_owner: the owner wrote the change themselves.
CREATE TABLE weekly_reviews (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  week_key TEXT NOT NULL,
  worked_json TEXT NOT NULL DEFAULT '[]',
  did_not_json TEXT NOT NULL DEFAULT '[]',
  change_text TEXT NOT NULL DEFAULT '',
  change_why TEXT NOT NULL DEFAULT '',
  change_state TEXT NOT NULL DEFAULT 'proposed',
  by_owner INTEGER NOT NULL DEFAULT 0,
  decided_at TEXT,
  prepared_at TEXT,
  UNIQUE (product_id, week_key)
);
`
  },
  {
    id: 405,
    name: 'channel trials: what is expected of a channel, for how long, and the verdict',
    sql: `
-- One running trial per channel (verdict NULL); the earlier ones are kept with their verdict. own_result: the owner's own number, typed with
-- the verdict when the trial is judged by something the application cannot see. final_measured: the trial's number at the verdict.
CREATE TABLE channel_trials (
  id TEXT PRIMARY KEY,
  channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
  hypothesis TEXT NOT NULL,
  weeks INTEGER NOT NULL,
  hours_per_week INTEGER NOT NULL,
  metric TEXT NOT NULL,
  own_label TEXT,
  threshold INTEGER NOT NULL,
  started_at TEXT NOT NULL,
  ends_at TEXT NOT NULL,
  verdict TEXT,
  decided_at TEXT,
  own_result INTEGER,
  final_measured INTEGER
);
CREATE INDEX channel_trials_by_channel ON channel_trials (channel_id, started_at);
`
  }
  ,
  {
    id: 406,
    name: 'the AI-answer check: buyer questions, checks over time',
    sql: `
-- The questions a buyer would ask (DEC-061), in the owner's order.
CREATE TABLE answer_questions (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  text TEXT NOT NULL,
  position INTEGER NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX answer_questions_by_product ON answer_questions (product_id, position);
-- One check: every question asked once through an engine with web search. finished_at NULL: cut short (the application was closed).
CREATE TABLE answer_runs (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  engine TEXT NOT NULL,
  started_at TEXT NOT NULL,
  finished_at TEXT
);
CREATE INDEX answer_runs_by_product ON answer_runs (product_id, started_at);
-- What was answered. product_named and product_cited are worked out by the application, not by the engine.
CREATE TABLE answer_results (
  run_id TEXT NOT NULL REFERENCES answer_runs(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  question TEXT NOT NULL,
  state TEXT NOT NULL,
  answer TEXT NOT NULL,
  named_json TEXT NOT NULL,
  sources_json TEXT NOT NULL,
  product_named INTEGER NOT NULL,
  product_cited INTEGER NOT NULL,
  error TEXT,
  PRIMARY KEY (run_id, position)
);
`
  }
  ,
  {
    id: 407,
    name: 'wider listening: watched terms and what was found on the open web',
    sql: `
-- The phrases and competitors the owner watches for a product (DEC-062); the product's name is always watched.
CREATE TABLE listen_terms (
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  text TEXT NOT NULL,
  position INTEGER NOT NULL,
  PRIMARY KEY (product_id, kind, position)
);
-- One row per address found. dismissed: the owner took it off the list; kept so the address is not offered again.
CREATE TABLE listen_finds (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  url TEXT NOT NULL,
  title TEXT NOT NULL,
  term TEXT NOT NULL,
  said TEXT NOT NULL,
  found_at TEXT NOT NULL,
  dismissed INTEGER NOT NULL DEFAULT 0,
  UNIQUE (product_id, url)
);
CREATE TABLE listen_state (
  product_id TEXT PRIMARY KEY REFERENCES products(id) ON DELETE CASCADE,
  last_at TEXT,
  last_error TEXT
);
`
  },
  {
    id: 408,
    name: 'weekly review: the steps an accepted change makes in the plan of drafts',
    sql: `
-- Owner's answer of 2026-11-28: an accepted change changes the content mix too. One JSON list per review; each step keeps the channel, the kind,
-- the setting it was proposed against and what it becomes. Nothing in channels is rewritten.
ALTER TABLE weekly_reviews ADD COLUMN plan_json TEXT NOT NULL DEFAULT '[]';
`
  },
  {
    id: 409,
    name: 'comments: hidden from other readers by the account',
    sql: `
-- Whether the account hid the comment on its platform (DEC-089): set by the owner's press here, and by what the platform says when it is read.
ALTER TABLE comments ADD COLUMN hidden INTEGER NOT NULL DEFAULT 0;
`
  },
  {
    id: 410,
    name: 'drafts: the form the post\'s video goes out in',
    sql: `
-- 'reel' when the owner chose that the post's one video goes out as a Reel (DEC-092); NULL: the usual video post.
ALTER TABLE drafts ADD COLUMN video_as TEXT;
`
  },
  {
    id: 411,
    name: 'drafts: Instagram Stories, alt text and people tags',
    sql: `
-- Instagram API publishing options (DEC-097): 'story' for a 24-hour Story (NULL: feed post/reel/carousel), optional picture alt_text, and picture user_tags JSON.
ALTER TABLE drafts ADD COLUMN post_form TEXT;
ALTER TABLE drafts ADD COLUMN alt_text TEXT;
ALTER TABLE drafts ADD COLUMN user_tags_json TEXT NOT NULL DEFAULT '[]';
`
  },
  {
    id: 412,
    name: 'product promotion strategy: active strategy, AI proposal and custom notes',
    sql: `
-- Systematized promotion strategy per product (DEC-101): active primary/secondary strategy from the catalog,
-- AI-generated recommendation & alternatives, owner notes, and automatic selection metadata.
CREATE TABLE product_strategies (
  product_id TEXT PRIMARY KEY REFERENCES products(id) ON DELETE CASCADE,
  active_id TEXT,
  secondary_id TEXT,
  rationale TEXT NOT NULL DEFAULT '',
  custom_notes TEXT NOT NULL DEFAULT '',
  chosen_by TEXT NOT NULL DEFAULT 'owner',
  chosen_at TEXT,
  proposed_id TEXT,
  proposed_secondary_id TEXT,
  proposed_rationale TEXT NOT NULL DEFAULT '',
  proposed_alternatives_json TEXT NOT NULL DEFAULT '[]',
  proposed_at TEXT
);
`
  },
  {
    id: 413,
    name: 'profiles: personal vs business profile kind',
    sql: `
-- Distinguishes individual human profiles ('personal', default for all existing profiles) from official
-- product/brand profiles ('business') that use Platform APIs / brand Pages without fictional personal details.
ALTER TABLE profiles ADD COLUMN kind TEXT NOT NULL DEFAULT 'personal';
`
  },
  {
    id: 414,
    name: 'channels: optional display name chosen by the owner',
    sql: `
-- Owner-chosen display name for a channel (e.g. a readable name instead of a raw URL).
-- NULL falls back to channel.target; target and url stay untouched for connectors and duplicate checks.
ALTER TABLE channels ADD COLUMN name TEXT;
`
  },
  {
    id: 415,
    name: 'drafts: the cover of the post\'s video',
    sql: `
-- The frame the owner chose as the cover of the post's one video: {"atMs": moment, "picture": the frame as a picture of the library}. NULL: none.
ALTER TABLE drafts ADD COLUMN video_cover_json TEXT;
`
  },
  {
    id: 416,
    name: 'the place of published posts: a product\'s own, and what became of a post\'s place',
    sql: `
-- The place the product's posts are published with when a channel has none of its own; NULL: the application's (Settings).
ALTER TABLE products ADD COLUMN location TEXT;
-- What became of the place of a published post: 'attached' (location_note is the place) or 'not_attached' (location_note says the place and
-- why). NULL: no place applied to this send (a reply, a platform that takes none, a send from before this column).
ALTER TABLE send_actions ADD COLUMN location_state TEXT;
ALTER TABLE send_actions ADD COLUMN location_place TEXT;
ALTER TABLE send_actions ADD COLUMN location_note TEXT;
`
  },
  {
    id: 417,
    name: 'product research studies, question history and linked sends',
    sql: `
CREATE TABLE research_studies (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  audience TEXT NOT NULL DEFAULT '',
  geography TEXT NOT NULL DEFAULT '',
  language TEXT NOT NULL DEFAULT '',
  period TEXT NOT NULL DEFAULT '',
  hypothesis TEXT NOT NULL DEFAULT '',
  pending_decision TEXT NOT NULL DEFAULT '',
  stage TEXT NOT NULL DEFAULT 'question' CHECK (stage IN ('question','search','own_question','replies','summary','decision','ended')),
  paused INTEGER NOT NULL DEFAULT 0 CHECK (paused IN (0,1)),
  new_replies INTEGER NOT NULL DEFAULT 0 CHECK (new_replies >= 0),
  summary_version INTEGER,
  summary_stale INTEGER NOT NULL DEFAULT 0 CHECK (summary_stale IN (0,1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX research_by_product ON research_studies(product_id, updated_at DESC);

-- The newest version is the current question. Evidence can reference (study_id, version)
-- even when two edits have the same timestamp or the owner restores an earlier wording.
CREATE TABLE research_questions (
  study_id TEXT NOT NULL REFERENCES research_studies(id) ON DELETE CASCADE,
  version INTEGER NOT NULL CHECK (version > 0),
  question TEXT NOT NULL CHECK (length(trim(question)) > 0),
  created_at TEXT NOT NULL,
  PRIMARY KEY (study_id, version)
);

-- Keep only the relationship. The ordinary send queue owns the time, status and cancellation.
CREATE TABLE research_posts (
  study_id TEXT NOT NULL REFERENCES research_studies(id) ON DELETE CASCADE,
  opportunity_id TEXT PRIMARY KEY REFERENCES opportunities(id) ON DELETE CASCADE
);
CREATE INDEX research_posts_by_study ON research_posts(study_id);
`
  },
  {
    id: 418,
    name: 'research evidence kept as summaries, owner corrections, conclusion snapshots and research threads',
    sql: `
-- One record per source of a study (DEC-066): a summary, extracted fields, at most one short quote, the link and its metadata.
-- There is no column for a full text, and the length checks refuse one in any other column whoever writes it.
-- address is the canonical address: the same publication found again is the same row. region '' and published_at NULL mean unknown.
CREATE TABLE research_evidence (
  id TEXT PRIMARY KEY,
  study_id TEXT NOT NULL REFERENCES research_studies(id) ON DELETE CASCADE,
  address TEXT NOT NULL CHECK (length(address) BETWEEN 1 AND 2100),
  url TEXT NOT NULL CHECK (length(url) BETWEEN 1 AND 2100),
  origin TEXT NOT NULL CHECK (origin IN ('web_search','community','reply','owner_link')),
  channel_id TEXT REFERENCES channels(id) ON DELETE SET NULL,
  channel TEXT NOT NULL DEFAULT '' CHECK (length(channel) <= 80),
  title TEXT NOT NULL DEFAULT '' CHECK (length(title) <= 140),
  published_at TEXT,
  region TEXT NOT NULL DEFAULT '' CHECK (length(region) <= 80),
  summary TEXT NOT NULL CHECK (length(summary) BETWEEN 1 AND 500),
  relevance TEXT NOT NULL DEFAULT '' CHECK (length(relevance) <= 240),
  situation TEXT NOT NULL DEFAULT '' CHECK (length(situation) <= 240),
  difficulty TEXT NOT NULL DEFAULT '' CHECK (length(difficulty) <= 240),
  action TEXT NOT NULL DEFAULT '' CHECK (length(action) <= 240),
  outcome TEXT NOT NULL DEFAULT '' CHECK (length(outcome) <= 240),
  spending TEXT NOT NULL DEFAULT '' CHECK (length(spending) <= 240),
  quote TEXT NOT NULL DEFAULT '' CHECK (length(quote) <= 200),
  included INTEGER NOT NULL DEFAULT 1 CHECK (included IN (0,1)),
  source_state TEXT NOT NULL DEFAULT 'verifiable' CHECK (source_state IN ('verifiable','unverifiable')),
  unverifiable_at TEXT,
  first_seen_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (study_id, address)
);

-- What the owner corrected, beside what was extracted: a later search rewrites the extracted value and never this one.
CREATE TABLE research_corrections (
  evidence_id TEXT NOT NULL REFERENCES research_evidence(id) ON DELETE CASCADE,
  field TEXT NOT NULL CHECK (field IN ('summary','relevance','region','situation','difficulty','action','outcome','spending','quote')),
  value TEXT NOT NULL CHECK (length(value) <= 500),
  corrected_at TEXT NOT NULL,
  PRIMARY KEY (evidence_id, field)
);

-- A conclusion as it was made, with a copy of the records it stood on. Later changes to those records do not reach it.
CREATE TABLE research_conclusions (
  id TEXT PRIMARY KEY,
  study_id TEXT NOT NULL,
  question_version INTEGER NOT NULL,
  text TEXT NOT NULL CHECK (length(text) BETWEEN 1 AND 4000),
  evidence TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (study_id, question_version) REFERENCES research_questions(study_id, version) ON DELETE CASCADE
);
CREATE INDEX research_conclusions_by_study ON research_conclusions(study_id, created_at);
CREATE TRIGGER research_conclusions_are_final BEFORE UPDATE ON research_conclusions
BEGIN
  SELECT RAISE(ABORT, 'A recorded conclusion is never rewritten.');
END;

-- A thread that belongs to a study. The generic reader of channels keeps third parties' words in it only as the research rules allow.
CREATE TABLE research_threads (
  study_id TEXT NOT NULL REFERENCES research_studies(id) ON DELETE CASCADE,
  channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
  external_id TEXT NOT NULL CHECK (length(external_id) > 0),
  url TEXT NOT NULL DEFAULT '',
  registered_at TEXT NOT NULL,
  PRIMARY KEY (channel_id, external_id)
);
CREATE INDEX research_threads_by_study ON research_threads(study_id);
`
  },
  {
    id: 419,
    name: 'last search plan and per-source outcomes for each study question',
    sql: `
CREATE TABLE research_searches (
  study_id TEXT NOT NULL,
  question_version INTEGER NOT NULL,
  plan TEXT NOT NULL,
  run_id TEXT,
  results TEXT NOT NULL,
  PRIMARY KEY (study_id, question_version),
  FOREIGN KEY (study_id, question_version) REFERENCES research_questions(study_id, version) ON DELETE CASCADE
);
`
  },
  {
    id: 420,
    name: 'isolated research question drafts, local review bindings and verified owner links',
    sql: `
-- Historical channel/account snapshots deliberately survive changes or removal of a channel.
-- No opportunities, pipeline drafts, approvals, schedules or send actions reference these IDs.
CREATE TABLE research_draft_versions (
  id TEXT PRIMARY KEY,
  study_id TEXT NOT NULL,
  version INTEGER NOT NULL CHECK (version > 0),
  question_version INTEGER NOT NULL,
  channel_id TEXT NOT NULL,
  account_id TEXT NOT NULL,
  target_json TEXT NOT NULL,
  title TEXT NOT NULL,
  text TEXT NOT NULL,
  created_at TEXT NOT NULL,
  rejected_at TEXT,
  UNIQUE (study_id, version),
  FOREIGN KEY (study_id, question_version) REFERENCES research_questions(study_id, version) ON DELETE CASCADE
);
CREATE TRIGGER research_questions_immutable BEFORE UPDATE ON research_questions
BEGIN SELECT RAISE(ABORT, 'Research question versions are immutable'); END;
CREATE TRIGGER research_draft_content_immutable BEFORE UPDATE OF id, study_id, version, question_version, channel_id, account_id, target_json, title, text, created_at ON research_draft_versions
BEGIN SELECT RAISE(ABORT, 'Research draft versions are immutable'); END;

CREATE TABLE research_draft_reviews (
  id TEXT PRIMARY KEY,
  draft_id TEXT NOT NULL REFERENCES research_draft_versions(id) ON DELETE CASCADE,
  content_hash TEXT NOT NULL,
  reviewed_at TEXT NOT NULL,
  invalidated_at TEXT
);
CREATE UNIQUE INDEX research_one_current_review ON research_draft_reviews(draft_id) WHERE invalidated_at IS NULL;

-- A review is a local acknowledgement, never send authorization. Invalidate it atomically
-- with changes, including edits made from other application screens or a change and reversal.
CREATE TRIGGER research_review_new_draft AFTER INSERT ON research_draft_versions
BEGIN
  UPDATE research_draft_reviews SET invalidated_at = NEW.created_at WHERE invalidated_at IS NULL
    AND draft_id IN (SELECT id FROM research_draft_versions WHERE study_id = NEW.study_id AND id <> NEW.id);
END;
CREATE TRIGGER research_review_new_question AFTER INSERT ON research_questions
BEGIN
  UPDATE research_draft_reviews SET invalidated_at = NEW.created_at WHERE invalidated_at IS NULL
    AND draft_id IN (SELECT id FROM research_draft_versions WHERE study_id = NEW.study_id);
END;
CREATE TRIGGER research_review_rejected AFTER UPDATE OF rejected_at ON research_draft_versions WHEN NEW.rejected_at IS NOT NULL
BEGIN
  UPDATE research_draft_reviews SET invalidated_at = NEW.rejected_at WHERE draft_id = NEW.id AND invalidated_at IS NULL;
END;
CREATE TRIGGER research_review_channel_changed AFTER UPDATE OF account_id, product_id, platform, connector_id, target, url ON channels
WHEN OLD.account_id IS NOT NEW.account_id OR OLD.product_id IS NOT NEW.product_id OR OLD.platform IS NOT NEW.platform
  OR OLD.connector_id IS NOT NEW.connector_id OR OLD.target IS NOT NEW.target OR OLD.url IS NOT NEW.url
BEGIN
  UPDATE research_draft_reviews SET invalidated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE invalidated_at IS NULL
    AND draft_id IN (SELECT id FROM research_draft_versions WHERE channel_id = OLD.id);
END;
CREATE TRIGGER research_review_channel_deleted AFTER DELETE ON channels
BEGIN
  UPDATE research_draft_reviews SET invalidated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE invalidated_at IS NULL
    AND draft_id IN (SELECT id FROM research_draft_versions WHERE channel_id = OLD.id);
END;
CREATE TRIGGER research_review_account_changed AFTER UPDATE OF identity, label, platform, role_name, profile_id, kind ON accounts
WHEN OLD.identity IS NOT NEW.identity OR OLD.label IS NOT NEW.label OR OLD.platform IS NOT NEW.platform
  OR OLD.role_name IS NOT NEW.role_name OR OLD.profile_id IS NOT NEW.profile_id OR OLD.kind IS NOT NEW.kind
BEGIN
  UPDATE research_draft_reviews SET invalidated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE invalidated_at IS NULL
    AND draft_id IN (SELECT id FROM research_draft_versions WHERE account_id = OLD.id);
END;
CREATE TRIGGER research_review_profile_changed AFTER UPDATE OF role_name, kind ON profiles WHEN OLD.role_name IS NOT NEW.role_name OR OLD.kind IS NOT NEW.kind
BEGIN
  UPDATE research_draft_reviews SET invalidated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE invalidated_at IS NULL
    AND draft_id IN (SELECT id FROM research_draft_versions WHERE account_id IN (SELECT id FROM accounts WHERE profile_id = OLD.id));
END;
CREATE TRIGGER research_review_language_changed AFTER UPDATE OF language ON research_studies WHEN OLD.language IS NOT NEW.language
BEGIN
  UPDATE research_draft_reviews SET invalidated_at = NEW.updated_at WHERE invalidated_at IS NULL
    AND draft_id IN (SELECT id FROM research_draft_versions WHERE study_id = OLD.id);
END;
CREATE TRIGGER research_review_product_changed AFTER UPDATE OF name ON products WHEN OLD.name IS NOT NEW.name
BEGIN
  UPDATE research_draft_reviews SET invalidated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE invalidated_at IS NULL
    AND draft_id IN (SELECT d.id FROM research_draft_versions d JOIN research_studies s ON d.study_id = s.id WHERE s.product_id = OLD.id);
END;

-- Explicitly owner-supplied links verified by a connector read. A found search source can
-- be guarded by research_threads without being a linked question thread.
CREATE TABLE research_linked_threads (
  id TEXT PRIMARY KEY,
  study_id TEXT NOT NULL,
  question_version INTEGER NOT NULL,
  target_json TEXT NOT NULL,
  external_id TEXT NOT NULL,
  url TEXT NOT NULL,
  provenance TEXT NOT NULL CHECK (provenance = 'owner_link'),
  original_author_matches INTEGER NOT NULL CHECK (original_author_matches IN (0,1)),
  verified_at TEXT NOT NULL,
  UNIQUE (study_id, external_id),
  FOREIGN KEY (study_id, question_version) REFERENCES research_questions(study_id, version) ON DELETE CASCADE
);
CREATE INDEX research_link_by_thread ON research_linked_threads(external_id);
`
  },
  {
    id: 421,
    name: 'linked thread reply collection, minimized message history and isolated original-author clarification drafts',
    sql: `
-- Monitoring state on each verified existing thread attached to a study (REQ-021).
ALTER TABLE research_linked_threads ADD COLUMN last_run_at TEXT;
ALTER TABLE research_linked_threads ADD COLUMN last_success_at TEXT;
ALTER TABLE research_linked_threads ADD COLUMN last_error TEXT;
ALTER TABLE research_linked_threads ADD COLUMN last_error_kind TEXT;
ALTER TABLE research_linked_threads ADD COLUMN thread_state TEXT NOT NULL DEFAULT 'verifiable' CHECK (thread_state IN ('verifiable','removed'));
ALTER TABLE research_linked_threads ADD COLUMN removed_at TEXT;
ALTER TABLE research_linked_threads ADD COLUMN new_replies INTEGER NOT NULL DEFAULT 0 CHECK (new_replies >= 0);
ALTER TABLE research_linked_threads ADD COLUMN incomplete_last_read INTEGER NOT NULL DEFAULT 0 CHECK (incomplete_last_read IN (0,1));

-- Stable (channel, thread, message) records for linked threads.
-- No full third-party body column and no third-party username/handle column exist here (DEC-066, REQ-021).
-- author_key is a per-study salted hash used only to group multiple replies from one respondent into one story.
CREATE TABLE research_thread_messages (
  id TEXT PRIMARY KEY,
  study_id TEXT NOT NULL REFERENCES research_studies(id) ON DELETE CASCADE,
  linked_thread_id TEXT NOT NULL REFERENCES research_linked_threads(id) ON DELETE CASCADE,
  channel_id TEXT NOT NULL,
  thread_external_id TEXT NOT NULL CHECK (length(thread_external_id) > 0),
  message_external_id TEXT NOT NULL CHECK (length(message_external_id) > 0),
  parent_external_id TEXT,
  author_key TEXT NOT NULL,
  story_key TEXT,
  evidence_id TEXT REFERENCES research_evidence(id) ON DELETE SET NULL,
  is_own INTEGER NOT NULL DEFAULT 0 CHECK (is_own IN (0,1)),
  url TEXT NOT NULL CHECK (length(url) BETWEEN 1 AND 2100),
  posted_at TEXT,
  content_hash TEXT NOT NULL,
  excerpt TEXT NOT NULL DEFAULT '' CHECK ((is_own = 0 AND length(excerpt) <= 200) OR (is_own = 1 AND length(excerpt) <= 2000)),
  state TEXT NOT NULL DEFAULT 'active' CHECK (state IN ('active','deleted','unavailable')),
  unavailable_at TEXT,
  first_seen_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (study_id, channel_id, thread_external_id, message_external_id)
);
CREATE INDEX research_thread_messages_by_thread ON research_thread_messages(linked_thread_id, first_seen_at);
CREATE INDEX research_thread_messages_by_story ON research_thread_messages(linked_thread_id, story_key);
CREATE INDEX research_thread_messages_by_evidence ON research_thread_messages(evidence_id);

-- Isolated contextual clarification drafts tied to the linked thread's original author account.
-- No opportunities, pipeline drafts, approvals, schedules or send actions reference these IDs.
CREATE TABLE research_clarification_drafts (
  id TEXT PRIMARY KEY,
  study_id TEXT NOT NULL REFERENCES research_studies(id) ON DELETE CASCADE,
  linked_thread_id TEXT NOT NULL REFERENCES research_linked_threads(id) ON DELETE CASCADE,
  evidence_id TEXT NOT NULL REFERENCES research_evidence(id) ON DELETE CASCADE,
  target_message_id TEXT NOT NULL REFERENCES research_thread_messages(id) ON DELETE CASCADE,
  target_url TEXT NOT NULL CHECK (length(target_url) BETWEEN 1 AND 2100),
  version INTEGER NOT NULL CHECK (version > 0),
  channel_id TEXT NOT NULL,
  account_id TEXT NOT NULL,
  author_json TEXT NOT NULL,
  text TEXT NOT NULL CHECK (length(trim(text)) > 0 AND length(text) <= 10000),
  created_at TEXT NOT NULL,
  rejected_at TEXT,
  UNIQUE (target_message_id, version)
);
CREATE INDEX research_clarifications_by_study ON research_clarification_drafts(study_id, linked_thread_id);
CREATE TRIGGER research_clarification_content_immutable BEFORE UPDATE OF id, study_id, linked_thread_id, evidence_id, target_message_id, target_url, version, channel_id, account_id, author_json, text, created_at ON research_clarification_drafts
BEGIN SELECT RAISE(ABORT, 'Research clarification draft versions are immutable'); END;

CREATE TABLE research_clarification_reviews (
  id TEXT PRIMARY KEY,
  clarification_id TEXT NOT NULL REFERENCES research_clarification_drafts(id) ON DELETE CASCADE,
  content_hash TEXT NOT NULL,
  reviewed_at TEXT NOT NULL,
  invalidated_at TEXT
);
CREATE UNIQUE INDEX research_one_current_clarification_review ON research_clarification_reviews(clarification_id) WHERE invalidated_at IS NULL;

CREATE TRIGGER research_clarification_review_new_draft AFTER INSERT ON research_clarification_drafts
BEGIN
  UPDATE research_clarification_reviews SET invalidated_at = NEW.created_at WHERE invalidated_at IS NULL
    AND clarification_id IN (SELECT id FROM research_clarification_drafts WHERE target_message_id = NEW.target_message_id AND id <> NEW.id);
END;
CREATE TRIGGER research_clarification_review_rejected AFTER UPDATE OF rejected_at ON research_clarification_drafts WHEN NEW.rejected_at IS NOT NULL
BEGIN
  UPDATE research_clarification_reviews SET invalidated_at = NEW.rejected_at WHERE clarification_id = NEW.id AND invalidated_at IS NULL;
END;
CREATE TRIGGER research_clarification_review_message_changed AFTER UPDATE OF content_hash, state, url ON research_thread_messages
WHEN OLD.content_hash IS NOT NEW.content_hash OR OLD.state IS NOT NEW.state OR OLD.url IS NOT NEW.url
BEGIN
  UPDATE research_clarification_reviews SET invalidated_at = NEW.updated_at WHERE invalidated_at IS NULL
    AND clarification_id IN (SELECT id FROM research_clarification_drafts WHERE target_message_id = OLD.id);
END;
CREATE TRIGGER research_clarification_review_channel_changed AFTER UPDATE OF account_id, product_id, platform, connector_id, target, url ON channels
WHEN OLD.account_id IS NOT NEW.account_id OR OLD.product_id IS NOT NEW.product_id OR OLD.platform IS NOT NEW.platform
  OR OLD.connector_id IS NOT NEW.connector_id OR OLD.target IS NOT NEW.target OR OLD.url IS NOT NEW.url
BEGIN
  UPDATE research_clarification_reviews SET invalidated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE invalidated_at IS NULL
    AND clarification_id IN (SELECT id FROM research_clarification_drafts WHERE channel_id = OLD.id);
END;
CREATE TRIGGER research_clarification_review_channel_deleted AFTER DELETE ON channels
BEGIN
  UPDATE research_clarification_reviews SET invalidated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE invalidated_at IS NULL
    AND clarification_id IN (SELECT id FROM research_clarification_drafts WHERE channel_id = OLD.id);
END;
CREATE TRIGGER research_clarification_review_account_changed AFTER UPDATE OF identity, label, platform, role_name, profile_id, kind ON accounts
WHEN OLD.identity IS NOT NEW.identity OR OLD.label IS NOT NEW.label OR OLD.platform IS NOT NEW.platform
  OR OLD.role_name IS NOT NEW.role_name OR OLD.profile_id IS NOT NEW.profile_id OR OLD.kind IS NOT NEW.kind
BEGIN
  UPDATE research_clarification_reviews SET invalidated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE invalidated_at IS NULL
    AND clarification_id IN (SELECT id FROM research_clarification_drafts WHERE account_id = OLD.id);
END;
CREATE TRIGGER research_clarification_review_profile_changed AFTER UPDATE OF role_name, kind ON profiles WHEN OLD.role_name IS NOT NEW.role_name OR OLD.kind IS NOT NEW.kind
BEGIN
  UPDATE research_clarification_reviews SET invalidated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE invalidated_at IS NULL
    AND clarification_id IN (SELECT id FROM research_clarification_drafts WHERE account_id IN (SELECT id FROM accounts WHERE profile_id = OLD.id));
END;
`
  },
  {
    id: 422,
    name: 'research story labels, assumption context, owner review and immutable analysis decisions',
    sql: `
ALTER TABLE research_corrections ADD COLUMN kind TEXT NOT NULL DEFAULT 'corrected' CHECK (kind IN ('confirmed','corrected'));
CREATE TABLE research_question_context (
  study_id TEXT NOT NULL,
  question_version INTEGER NOT NULL,
  hypothesis TEXT NOT NULL,
  PRIMARY KEY (study_id, question_version),
  FOREIGN KEY (study_id, question_version) REFERENCES research_questions(study_id, version) ON DELETE CASCADE
);
INSERT INTO research_question_context
SELECT s.id, MAX(q.version), s.hypothesis FROM research_studies s JOIN research_questions q ON q.study_id = s.id GROUP BY s.id;

CREATE TABLE research_story_analysis (
  evidence_id TEXT PRIMARY KEY REFERENCES research_evidence(id) ON DELETE CASCADE,
  question_version INTEGER,
  labelled INTEGER NOT NULL DEFAULT 0 CHECK (labelled IN (0,1)),
  payment TEXT NOT NULL DEFAULT 'no_data' CHECK (payment IN ('paid','willing','free','no_data')),
  price TEXT NOT NULL DEFAULT '' CHECK (length(price) <= 80),
  scenario TEXT NOT NULL DEFAULT 'other' CHECK (scenario IN ('purchase','alternative','search','other')),
  theme TEXT NOT NULL DEFAULT '' CHECK (length(theme) <= 120)
);
-- For existing replies the verified thread provides their actual question version.
-- Other pre-existing evidence has no reliable question version, so leave it unknown.
INSERT INTO research_story_analysis (evidence_id, question_version)
SELECT e.id, (SELECT l.question_version FROM research_thread_messages m
  JOIN research_linked_threads l ON l.id = m.linked_thread_id WHERE m.evidence_id = e.id LIMIT 1)
FROM research_evidence e;
CREATE TABLE research_story_stances (
  evidence_id TEXT NOT NULL REFERENCES research_evidence(id) ON DELETE CASCADE,
  assumption_id TEXT NOT NULL,
  question_version INTEGER NOT NULL,
  statement TEXT NOT NULL CHECK (length(statement) BETWEEN 1 AND 240),
  ai_stance TEXT NOT NULL DEFAULT 'unclear' CHECK (ai_stance IN ('for','against','unclear')),
  PRIMARY KEY (evidence_id, assumption_id, question_version)
);
CREATE TABLE research_label_reviews (
  evidence_id TEXT NOT NULL REFERENCES research_evidence(id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  value TEXT NOT NULL CHECK (length(value) <= 240),
  kind TEXT NOT NULL CHECK (kind IN ('confirmed','corrected')),
  PRIMARY KEY (evidence_id, label)
);
CREATE TABLE research_label_correction_events (
  id TEXT PRIMARY KEY,
  evidence_id TEXT NOT NULL REFERENCES research_evidence(id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  created_at TEXT NOT NULL
);
ALTER TABLE research_conclusions ADD COLUMN analysis_json TEXT;
CREATE TABLE research_owner_decisions (
  id TEXT PRIMARY KEY,
  study_id TEXT NOT NULL,
  question_version INTEGER NOT NULL,
  snapshot_id TEXT REFERENCES research_conclusions(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (status IN ('decided','insufficient','open')),
  decision TEXT NOT NULL CHECK (length(decision) <= 2000),
  next_test TEXT NOT NULL CHECK (length(next_test) <= 2000),
  conclusion_correction TEXT NOT NULL DEFAULT '' CHECK (length(conclusion_correction) <= 2000),
  created_at TEXT NOT NULL,
  FOREIGN KEY (study_id, question_version) REFERENCES research_questions(study_id, version) ON DELETE CASCADE
);
CREATE INDEX research_decisions_by_study ON research_owner_decisions (study_id, created_at);
CREATE TRIGGER research_decisions_are_final BEFORE UPDATE ON research_owner_decisions
BEGIN
  SELECT RAISE(ABORT, 'A recorded decision is never rewritten.');
END;
`
  },
  {
    id: 423,
    name: 'research owner-confirmed assumption evidence states',
    sql: `
CREATE TABLE research_assumption_states (
  study_id TEXT NOT NULL REFERENCES research_studies(id) ON DELETE CASCADE,
  assumption_id TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('no_data','supported','contested','mixed')),
  confirmed_at TEXT NOT NULL,
  PRIMARY KEY (study_id, assumption_id)
);
`
  },
  {
    id: 424,
    name: 'shared research read guards, version associations and reply extraction recovery',
    sql: `
-- Search observations in multiple studies may protect the same thread. Explicit question links remain exclusive per product.
ALTER TABLE research_threads RENAME TO research_threads_old;
CREATE TABLE research_threads (
  study_id TEXT NOT NULL REFERENCES research_studies(id) ON DELETE CASCADE,
  channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
  external_id TEXT NOT NULL CHECK (length(external_id) > 0),
  url TEXT NOT NULL DEFAULT '',
  registered_at TEXT NOT NULL,
  PRIMARY KEY (study_id, channel_id, external_id)
);
INSERT INTO research_threads SELECT * FROM research_threads_old;
DROP TABLE research_threads_old;
CREATE INDEX research_threads_by_study ON research_threads(study_id);
CREATE INDEX research_threads_by_channel ON research_threads(channel_id, external_id);

ALTER TABLE research_thread_messages ADD COLUMN extraction_pending INTEGER NOT NULL DEFAULT 0 CHECK (extraction_pending IN (0,1));
ALTER TABLE research_studies ADD COLUMN label_issue TEXT;
-- Existing excerpts were raw body slices. A story already carries the bounded quote; keep message identity and context metadata only.
UPDATE research_thread_messages SET excerpt = '';
ALTER TABLE research_linked_threads ADD COLUMN original_is_own INTEGER NOT NULL DEFAULT 0 CHECK (original_is_own IN (0,1));
UPDATE research_linked_threads SET original_is_own = original_author_matches;
CREATE TABLE research_evidence_versions (
  evidence_id TEXT NOT NULL REFERENCES research_evidence(id) ON DELETE CASCADE,
  question_version INTEGER NOT NULL,
  PRIMARY KEY (evidence_id, question_version)
);
INSERT OR IGNORE INTO research_evidence_versions SELECT evidence_id, question_version FROM research_story_analysis WHERE question_version IS NOT NULL;
INSERT OR IGNORE INTO research_evidence_versions SELECT evidence_id, question_version FROM research_story_stances;
CREATE TABLE research_retired_reviews (
  id TEXT PRIMARY KEY,
  evidence_id TEXT NOT NULL REFERENCES research_evidence(id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  value TEXT NOT NULL,
  kind TEXT NOT NULL,
  retired_at TEXT NOT NULL
);
`
  },
  {
    id: 425,
    name: 'research product source observations and quote cleanup',
    sql: `
-- Persist source identities independently of a linked question or particular study.
CREATE TABLE research_source_observations (
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  address TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('own', 'removed')),
  revision INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (product_id, address, kind)
);
UPDATE research_evidence SET quote = '' WHERE id IN (SELECT evidence_id FROM research_corrections WHERE field = 'quote');
DELETE FROM research_retired_reviews WHERE label = 'quote';
-- The old guard covered only a subsequent connector write. Minimize copies
-- already present in the generic reader, including shared product channels.
CREATE TEMP TABLE research_migration_guard AS
SELECT DISTINCT s.product_id, c.platform, t.external_id, t.url
FROM research_threads t JOIN research_studies s ON s.id = t.study_id JOIN channels c ON c.id = t.channel_id
UNION
SELECT s.product_id, 'reddit',
  't3_' || replace(CASE WHEN instr(e.address, '/_/') > 0 THEN substr(e.address, 1, instr(e.address, '/_/') - 1) ELSE e.address END,
                  'https://reddit.com/comments/', ''), e.address
FROM research_evidence e JOIN research_studies s ON s.id = e.study_id
WHERE e.address LIKE 'https://reddit.com/comments/%';
CREATE TEMP TABLE research_migration_accounts AS
SELECT DISTINCT product_id, account_id FROM (
  SELECT product_id, id AS account_id FROM accounts
  UNION SELECT product_id, account_id FROM channels
  UNION SELECT o.product_id, a.account_id FROM send_actions a JOIN opportunities o ON o.id = a.opportunity_id WHERE a.state = 'confirmed'
);
CREATE TEMP TABLE research_migration_identities AS
SELECT DISTINCT m.product_id,
  CASE WHEN lower(trim(a.identity)) LIKE '/u/%' THEN substr(lower(trim(a.identity)), 4)
       WHEN lower(trim(a.identity)) LIKE 'u/%' THEN substr(lower(trim(a.identity)), 3)
       WHEN lower(trim(a.identity)) LIKE '@%' THEN substr(lower(trim(a.identity)), 2)
       ELSE lower(trim(a.identity)) END AS identity
FROM research_migration_accounts m JOIN accounts a ON a.id = m.account_id
WHERE trim(coalesce(a.identity, '')) <> '';
CREATE TEMP TABLE research_migration_records AS
SELECT 'discussion' AS kind, d.id, c.product_id, c.id AS channel_id, d.external_id, d.author, 0 AS own
FROM discussions d JOIN channels c ON c.id = d.channel_id
WHERE EXISTS (SELECT 1 FROM research_migration_guard g WHERE g.product_id = c.product_id AND g.platform = c.platform AND g.external_id = d.external_id)
UNION ALL
SELECT 'finding', f.id, c.product_id, c.id, f.external_id, f.author, f.is_own
FROM findings f JOIN channels c ON c.id = f.channel_id
WHERE EXISTS (SELECT 1 FROM research_migration_guard g WHERE g.product_id = c.product_id AND g.platform = c.platform
  AND (g.external_id = f.external_id OR (g.url <> '' AND g.url = f.url)
    OR (g.platform = 'reddit' AND substr(g.external_id, 1, 3) = 't3_'
      AND instr(lower(f.url) || '/', '/comments/' || substr(g.external_id, 4) || '/') > 0)));
UPDATE research_migration_records AS r SET own = 1 WHERE EXISTS (
  SELECT 1 FROM research_migration_identities i WHERE i.product_id = r.product_id AND i.identity =
    CASE WHEN lower(trim(r.author)) LIKE '/u/%' THEN substr(lower(trim(r.author)), 4)
         WHEN lower(trim(r.author)) LIKE 'u/%' THEN substr(lower(trim(r.author)), 3)
         WHEN lower(trim(r.author)) LIKE '@%' THEN substr(lower(trim(r.author)), 2)
         ELSE lower(trim(r.author)) END
) OR EXISTS (
  SELECT 1 FROM send_actions a JOIN opportunities o ON o.id = a.opportunity_id
  JOIN channels sc ON sc.id = o.channel_id JOIN channels rc ON rc.id = r.channel_id
  WHERE a.state = 'confirmed' AND a.result_external_id = r.external_id
  AND sc.platform = rc.platform AND (o.product_id = r.product_id OR a.account_id = rc.account_id)
);
UPDATE discussions SET
  title = CASE WHEN trim(title) = '' THEN '' ELSE '[source text omitted]' END,
  body = CASE WHEN trim(body) = '' THEN '' ELSE '[source text omitted]' END
WHERE id IN (SELECT id FROM research_migration_records WHERE kind = 'discussion' AND own = 0);
UPDATE comments AS m SET body = CASE WHEN trim(body) = '' THEN '' ELSE '[source text omitted]' END
WHERE m.is_own = 0 AND EXISTS (
  SELECT 1 FROM research_migration_records r WHERE r.kind = 'discussion' AND r.id = m.discussion_id
    AND NOT EXISTS (
      SELECT 1 FROM research_migration_identities i WHERE i.product_id = r.product_id AND i.identity =
        CASE WHEN lower(trim(m.author)) LIKE '/u/%' THEN substr(lower(trim(m.author)), 4)
             WHEN lower(trim(m.author)) LIKE 'u/%' THEN substr(lower(trim(m.author)), 3)
             WHEN lower(trim(m.author)) LIKE '@%' THEN substr(lower(trim(m.author)), 2)
             ELSE lower(trim(m.author)) END
    ) AND NOT EXISTS (
      SELECT 1 FROM send_actions a JOIN opportunities o ON o.id = a.opportunity_id
      JOIN channels sc ON sc.id = o.channel_id JOIN channels rc ON rc.id = r.channel_id
      WHERE a.state = 'confirmed' AND a.result_external_id = m.external_id
      AND sc.platform = rc.platform AND (o.product_id = r.product_id OR a.account_id = rc.account_id)
    )
);
UPDATE findings SET title = CASE WHEN trim(title) = '' THEN '' ELSE '[source text omitted]' END,
  body = CASE WHEN trim(body) = '' THEN '' ELSE '[source text omitted]' END,
  relation = CASE WHEN trim(relation) = '' THEN '' ELSE '[source text omitted]' END
WHERE id IN (SELECT id FROM research_migration_records WHERE kind = 'finding' AND own = 0);
UPDATE findings SET about = '', thread = '', reply_to = '', suggested_comment = '', analysis = '', topics_json = '[]'
WHERE id IN (SELECT id FROM research_migration_records WHERE kind = 'finding');
UPDATE finding_comments AS m SET text = CASE WHEN trim(text) = '' THEN '' ELSE '[source text omitted]' END
WHERE EXISTS (SELECT 1 FROM research_migration_records r WHERE r.kind = 'finding' AND r.id = m.finding_id
  AND NOT EXISTS (SELECT 1 FROM research_migration_identities i WHERE i.product_id = r.product_id AND i.identity =
    CASE WHEN lower(trim(m.author)) LIKE '/u/%' THEN substr(lower(trim(m.author)), 4)
         WHEN lower(trim(m.author)) LIKE 'u/%' THEN substr(lower(trim(m.author)), 3)
         WHEN lower(trim(m.author)) LIKE '@%' THEN substr(lower(trim(m.author)), 2)
         ELSE lower(trim(m.author)) END));
DROP TABLE research_migration_records;
DROP TABLE research_migration_identities;
DROP TABLE research_migration_accounts;
DROP TABLE research_migration_guard;
`
  },
  {
    id: 426,
    name: 'invalidate research draft reviews on channel disclosure language change',
    sql: `
CREATE TRIGGER research_review_channel_language_changed AFTER UPDATE OF settings_json ON channels
WHEN json_extract(OLD.settings_json, '$.languages') IS NOT json_extract(NEW.settings_json, '$.languages')
BEGIN
  UPDATE research_draft_reviews SET invalidated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE invalidated_at IS NULL
    AND draft_id IN (SELECT id FROM research_draft_versions WHERE channel_id = OLD.id);
END;
`
  },
  {
    id: 427,
    name: 'research privacy audit and stable alias and label associations',
    sql: `
ALTER TABLE research_evidence_versions ADD COLUMN labels_pending INTEGER NOT NULL DEFAULT 0 CHECK (labels_pending IN (0,1));
UPDATE research_evidence_versions AS v SET labels_pending = 1
WHERE EXISTS (SELECT 1 FROM research_story_analysis a WHERE a.evidence_id = v.evidence_id AND a.labelled = 0 AND a.question_version = v.question_version);
CREATE TABLE research_evidence_aliases (
  alias_id TEXT PRIMARY KEY REFERENCES research_evidence(id) ON DELETE CASCADE,
  target_id TEXT NOT NULL REFERENCES research_evidence(id) ON DELETE CASCADE
);
-- For previously merged aliases the retained address and the unique linked message identify the target.
INSERT OR IGNORE INTO research_evidence_aliases (alias_id, target_id)
SELECT alias.id, m.evidence_id FROM research_evidence alias JOIN research_thread_messages m ON m.study_id = alias.study_id
  AND m.url = alias.address
WHERE alias.source_state = 'unverifiable' AND m.evidence_id IS NOT NULL AND m.evidence_id <> alias.id;
DELETE FROM research_corrections WHERE evidence_id IN (SELECT alias_id FROM research_evidence_aliases);
DELETE FROM research_label_reviews WHERE evidence_id IN (SELECT alias_id FROM research_evidence_aliases);
ALTER TABLE research_conclusions ADD COLUMN privacy_redacted_at TEXT;
ALTER TABLE research_conclusions ADD COLUMN privacy_fields_json TEXT NOT NULL DEFAULT '[]';
DROP TRIGGER research_conclusions_are_final;
CREATE TRIGGER research_conclusions_are_final BEFORE UPDATE ON research_conclusions
WHEN research_privacy_redaction_allowed() = 0 OR OLD.id <> NEW.id OR OLD.study_id <> NEW.study_id
  OR OLD.question_version <> NEW.question_version OR OLD.created_at <> NEW.created_at
BEGIN
  SELECT RAISE(ABORT, 'A recorded conclusion is never rewritten.');
END;
CREATE TEMP TABLE research_migration_guard AS
SELECT DISTINCT s.product_id, c.platform, t.external_id, t.url
FROM research_threads t JOIN research_studies s ON s.id = t.study_id JOIN channels c ON c.id = t.channel_id
UNION
SELECT s.product_id, 'reddit',
  't3_' || replace(CASE WHEN instr(e.address, '/_/') > 0 THEN substr(e.address, 1, instr(e.address, '/_/') - 1) ELSE e.address END,
                  'https://reddit.com/comments/', ''), e.address
FROM research_evidence e JOIN research_studies s ON s.id = e.study_id
WHERE e.address LIKE 'https://reddit.com/comments/%';
CREATE TEMP TABLE research_migration_accounts AS
SELECT DISTINCT product_id, account_id FROM (
  SELECT product_id, id AS account_id FROM accounts
  UNION SELECT product_id, account_id FROM channels
  UNION SELECT o.product_id, a.account_id FROM send_actions a JOIN opportunities o ON o.id = a.opportunity_id WHERE a.state = 'confirmed'
);
CREATE TEMP TABLE research_migration_identities AS
SELECT DISTINCT m.product_id, a.platform,
  CASE WHEN lower(trim(a.identity)) LIKE '/u/%' THEN substr(lower(trim(a.identity)), 4)
       WHEN lower(trim(a.identity)) LIKE 'u/%' THEN substr(lower(trim(a.identity)), 3)
       WHEN lower(trim(a.identity)) LIKE '@%' THEN substr(lower(trim(a.identity)), 2)
       ELSE lower(trim(a.identity)) END AS identity
FROM research_migration_accounts m JOIN accounts a ON a.id = m.account_id
WHERE trim(coalesce(a.identity, '')) <> '';
CREATE TEMP TABLE research_migration_records AS
SELECT 'discussion' AS kind, d.id, c.product_id, c.id AS channel_id, d.external_id, d.author, 0 AS own
FROM discussions d JOIN channels c ON c.id = d.channel_id
WHERE EXISTS (SELECT 1 FROM research_migration_guard g WHERE g.product_id = c.product_id AND g.platform = c.platform AND g.external_id = d.external_id)
UNION ALL
SELECT 'finding', f.id, c.product_id, c.id, f.external_id, f.author, 0 AS own
FROM findings f JOIN channels c ON c.id = f.channel_id
WHERE EXISTS (SELECT 1 FROM research_migration_guard g WHERE g.product_id = c.product_id AND g.platform = c.platform
  AND (g.external_id = f.external_id OR (g.url <> '' AND g.url = f.url)
    OR (g.platform = 'reddit' AND substr(g.external_id, 1, 3) = 't3_'
      AND instr(lower(f.url) || '/', '/comments/' || substr(g.external_id, 4) || '/') > 0)));
UPDATE research_migration_records AS r SET own = 1 WHERE EXISTS (
  SELECT 1 FROM research_migration_identities i WHERE i.product_id = r.product_id AND i.platform = (SELECT platform FROM channels WHERE id = r.channel_id) AND i.identity =
    CASE WHEN lower(trim(r.author)) LIKE '/u/%' THEN substr(lower(trim(r.author)), 4)
         WHEN lower(trim(r.author)) LIKE 'u/%' THEN substr(lower(trim(r.author)), 3)
         WHEN lower(trim(r.author)) LIKE '@%' THEN substr(lower(trim(r.author)), 2)
         ELSE lower(trim(r.author)) END
) OR EXISTS (
  SELECT 1 FROM send_actions a JOIN opportunities o ON o.id = a.opportunity_id
  JOIN channels sc ON sc.id = o.channel_id JOIN channels rc ON rc.id = r.channel_id
  WHERE a.state = 'confirmed' AND a.result_external_id = r.external_id
  AND sc.platform = rc.platform AND (o.product_id = r.product_id OR a.account_id = rc.account_id)
);
UPDATE discussions SET
  title = CASE WHEN trim(title) = '' THEN '' ELSE '[source text omitted]' END,
  body = CASE WHEN trim(body) = '' THEN '' ELSE '[source text omitted]' END
WHERE id IN (SELECT id FROM research_migration_records WHERE kind = 'discussion' AND own = 0);
UPDATE comments AS m SET is_own = 0, body = CASE WHEN trim(body) = '' THEN '' ELSE '[source text omitted]' END
WHERE EXISTS (
  SELECT 1 FROM research_migration_records r WHERE r.kind = 'discussion' AND r.id = m.discussion_id
    AND NOT EXISTS (
      SELECT 1 FROM research_migration_identities i WHERE i.product_id = r.product_id AND i.platform = (SELECT platform FROM channels WHERE id = r.channel_id) AND i.identity =
        CASE WHEN lower(trim(m.author)) LIKE '/u/%' THEN substr(lower(trim(m.author)), 4)
             WHEN lower(trim(m.author)) LIKE 'u/%' THEN substr(lower(trim(m.author)), 3)
             WHEN lower(trim(m.author)) LIKE '@%' THEN substr(lower(trim(m.author)), 2)
             ELSE lower(trim(m.author)) END
    ) AND NOT EXISTS (
      SELECT 1 FROM send_actions a JOIN opportunities o ON o.id = a.opportunity_id
      JOIN channels sc ON sc.id = o.channel_id JOIN channels rc ON rc.id = r.channel_id
      WHERE a.state = 'confirmed' AND a.result_external_id = m.external_id
      AND sc.platform = rc.platform AND (o.product_id = r.product_id OR a.account_id = rc.account_id)
    )
);
UPDATE findings SET is_own = 0, title = CASE WHEN trim(title) = '' THEN '' ELSE '[source text omitted]' END,
  body = CASE WHEN trim(body) = '' THEN '' ELSE '[source text omitted]' END,
  relation = CASE WHEN trim(relation) = '' THEN '' ELSE '[source text omitted]' END
WHERE id IN (SELECT id FROM research_migration_records WHERE kind = 'finding' AND own = 0);
UPDATE findings SET about = '', thread = '', reply_to = '', suggested_comment = '', analysis = '', topics_json = '[]'
WHERE id IN (SELECT id FROM research_migration_records WHERE kind = 'finding');
UPDATE finding_comments AS m SET text = CASE WHEN trim(text) = '' THEN '' ELSE '[source text omitted]' END
WHERE EXISTS (SELECT 1 FROM research_migration_records r WHERE r.kind = 'finding' AND r.id = m.finding_id
  AND NOT EXISTS (SELECT 1 FROM research_migration_identities i WHERE i.product_id = r.product_id AND i.platform = (SELECT platform FROM channels WHERE id = r.channel_id) AND i.identity =
    CASE WHEN lower(trim(m.author)) LIKE '/u/%' THEN substr(lower(trim(m.author)), 4)
         WHEN lower(trim(m.author)) LIKE 'u/%' THEN substr(lower(trim(m.author)), 3)
         WHEN lower(trim(m.author)) LIKE '@%' THEN substr(lower(trim(m.author)), 2)
         ELSE lower(trim(m.author)) END));
DROP TABLE research_migration_records;
DROP TABLE research_migration_identities;
DROP TABLE research_migration_accounts;
DROP TABLE research_migration_guard;
`
  },
  {
    id: 428,
    name: 'research: reduce every generic copy of a guarded thread once',
    sql: `
-- Earlier versions reduced discussions, comments, findings and finding_comments of a thread a study guards. What a stranger said is also kept
-- in people_interactions, finding_images, finding_translations and finding_assists. Which rows belong to a guarded thread is decided by the
-- application (the same function that guards a thread when it is named for a study), so this only leaves the request: research takes it at
-- its next start and removes it.
INSERT INTO settings (key, value) VALUES ('research.minimize_guarded_copies', 'pending')
ON CONFLICT(key) DO UPDATE SET value = excluded.value;
`
  },
  {
    id: 429,
    name: 'research assumption state remembers the stories it was confirmed for',
    sql: `
-- The stories counted for and against when the owner confirmed the state. NULL for a state confirmed before this
-- was recorded: such a card is marked only when the suggested state differs from the confirmed one.
ALTER TABLE research_assumption_states ADD COLUMN evidence_key TEXT;
`
  },
  {
    id: 430,
    name: 'research: the state "not enough data", the fit of the sample and the reading of the stories',
    sql: `
-- An assumption may be confirmed as "insufficient": stories take a side, but too few to call it. The states the owner confirmed stay.
CREATE TABLE research_assumption_states_next (
  study_id TEXT NOT NULL REFERENCES research_studies(id) ON DELETE CASCADE,
  assumption_id TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('no_data','insufficient','supported','contested','mixed')),
  confirmed_at TEXT NOT NULL,
  evidence_key TEXT,
  PRIMARY KEY (study_id, assumption_id)
);
INSERT INTO research_assumption_states_next (study_id, assumption_id, state, confirmed_at, evidence_key)
  SELECT study_id, assumption_id, state, confirmed_at, evidence_key FROM research_assumption_states;
DROP TABLE research_assumption_states;
ALTER TABLE research_assumption_states_next RENAME TO research_assumption_states;

-- What the AI reads in a study as a whole. One row per study, replaced at each recalculation; a saved conclusion keeps its own copy.
-- criteria_key and insights_key name the input the stored answer was given for, so an unchanged input is not asked about again.
CREATE TABLE research_insights (
  study_id TEXT PRIMARY KEY REFERENCES research_studies(id) ON DELETE CASCADE,
  criteria_key TEXT,
  criteria_json TEXT NOT NULL DEFAULT '[]',
  insights_key TEXT,
  insights_json TEXT,
  issue TEXT,
  updated_at TEXT NOT NULL
);

-- A stance "against" was given under a looser rule until now: doing a thing oneself counted as a refusal to pay for it. Each such stance
-- the owner has not reviewed is asked for again at the next recalculation; until then it waits and is counted on neither side.
UPDATE research_evidence_versions SET labels_pending = 1 WHERE EXISTS (
  SELECT 1 FROM research_story_stances s
  WHERE s.evidence_id = research_evidence_versions.evidence_id AND s.question_version = research_evidence_versions.question_version
    AND s.ai_stance = 'against'
    AND NOT EXISTS (SELECT 1 FROM research_label_reviews r WHERE r.evidence_id = s.evidence_id
      AND r.label = 'stance:' || s.question_version || ':' || s.assumption_id));

-- How one story answers each condition of the study's audience and place. input_key names the conditions and the story text it was given for.
CREATE TABLE research_story_fit (
  evidence_id TEXT PRIMARY KEY REFERENCES research_evidence(id) ON DELETE CASCADE,
  input_key TEXT NOT NULL,
  fit_json TEXT NOT NULL
);
`
  },
  {
    id: 431,
    name: 'research: continued research runs with their limits and what each round did; when the region of a story was worked out',
    sql: `
-- One press of "Continue research" (DEC-079): the limits the owner set, the AI requests it made, how it ended, and per round what it did
-- about each gap (rounds_json). A run still 'running' when the application starts again was cut by the restart.
CREATE TABLE research_expansions (
  id TEXT PRIMARY KEY,
  study_id TEXT NOT NULL,
  question_version INTEGER NOT NULL,
  iterations INTEGER NOT NULL CHECK (iterations BETWEEN 1 AND 5),
  requests INTEGER NOT NULL CHECK (requests BETWEEN 10 AND 500),
  used INTEGER NOT NULL DEFAULT 0,
  state TEXT NOT NULL CHECK (state IN ('running','ended')),
  outcome TEXT CHECK (outcome IN ('iterations','requests','no_new','nothing_to_search','nothing_missing','stopped','interrupted','failed')),
  detail TEXT,
  rounds_json TEXT NOT NULL DEFAULT '[]',
  started_at TEXT NOT NULL,
  finished_at TEXT,
  FOREIGN KEY (study_id, question_version) REFERENCES research_questions(study_id, version) ON DELETE CASCADE
);
CREATE INDEX research_expansions_by_study ON research_expansions(study_id, question_version, started_at);
-- When the region of a story was worked out from its page (the place it names, the currency of its amounts or a national site). Stories
-- read before that rule have none: the next reading of the stories works their region out once from what was saved.
ALTER TABLE research_evidence ADD COLUMN region_checked_at TEXT;
`
  },
  {
    id: 432,
    name: 'research: the condition that would change the owner\'s mind, and the answers customers gave in person',
    sql: `
ALTER TABLE research_studies ADD COLUMN change_condition TEXT NOT NULL DEFAULT '';
-- What a customer told the owner in person, entered by the owner. Never counted with the public stories (research_evidence).
CREATE TABLE research_customer_answers (
  id TEXT PRIMARY KEY,
  study_id TEXT NOT NULL REFERENCES research_studies(id) ON DELETE CASCADE,
  who TEXT NOT NULL CHECK (length(who) BETWEEN 1 AND 160),
  answered_on TEXT NOT NULL,
  answer TEXT NOT NULL CHECK (length(answer) BETWEEN 1 AND 1500),
  assumption_id TEXT,
  assumption TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX research_customer_answers_by_study ON research_customer_answers(study_id, answered_on);
`
  },
  {
    id: 433,
    name: 'assistant: the conversation, proposals, cards and memory of each product',
    sql: `
CREATE TABLE assistant_messages (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  -- The study a summary tells about: the summary goes with it.
  study_id TEXT REFERENCES research_studies(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('owner', 'assistant')),
  kind TEXT NOT NULL CHECK (kind IN ('text', 'first', 'summary')),
  body TEXT NOT NULL DEFAULT '',
  data_json TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'done' CHECK (status IN ('done', 'waiting', 'failed')),
  error TEXT,
  reply_to TEXT REFERENCES assistant_messages(id) ON DELETE CASCADE,
  forgotten INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX assistant_messages_by_product ON assistant_messages(product_id);
-- The leading proposal of a product. facts_key: the product's facts when it was prepared; prepared_on: the day a request was made without a press.
CREATE TABLE assistant_products (
  product_id TEXT PRIMARY KEY REFERENCES products(id) ON DELETE CASCADE,
  state TEXT NOT NULL DEFAULT 'none' CHECK (state IN ('ready', 'waiting', 'failed', 'nothing', 'none')),
  proposal_id TEXT REFERENCES assistant_messages(id) ON DELETE SET NULL,
  facts_key TEXT,
  prepared_on TEXT,
  error TEXT,
  unseen INTEGER NOT NULL DEFAULT 0
);
-- A proposal the owner put aside, with the facts it rested on as id and hash: it may come back when one of them differs.
CREATE TABLE assistant_set_aside (
  message_id TEXT PRIMARY KEY REFERENCES assistant_messages(id) ON DELETE CASCADE,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  step TEXT NOT NULL,
  title TEXT NOT NULL,
  facts_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE assistant_memory (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  entry TEXT NOT NULL CHECK (length(entry) BETWEEN 1 AND 400),
  created_at TEXT NOT NULL,
  changed_at TEXT
);
CREATE TABLE assistant_memory_messages (
  memory_id TEXT NOT NULL REFERENCES assistant_memory(id) ON DELETE CASCADE,
  message_id TEXT NOT NULL REFERENCES assistant_messages(id) ON DELETE CASCADE,
  PRIMARY KEY (memory_id, message_id)
) WITHOUT ROWID;
CREATE TABLE assistant_cards (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  message_id TEXT NOT NULL REFERENCES assistant_messages(id) ON DELETE CASCADE,
  card_json TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'open' CHECK (state IN ('open', 'replaced', 'created')),
  study_id TEXT REFERENCES research_studies(id) ON DELETE SET NULL
);
-- One row per ended search, so that no end is told twice. Searches cut off before this version existed are taken as told.
CREATE TABLE assistant_searches (
  search_key TEXT PRIMARY KEY,
  study_id TEXT NOT NULL REFERENCES research_studies(id) ON DELETE CASCADE
);
INSERT INTO assistant_searches (search_key, study_id)
  SELECT 'closed:' || run_id, study_id FROM research_searches WHERE run_id IS NOT NULL GROUP BY run_id;
`
  },
  {
    id: 434,
    name: 'assistant: the marketing terms the owner has been taught, shared by all products',
    sql: `
CREATE TABLE assistant_terms (
  -- The words of the term without case and punctuation.
  term_key TEXT PRIMARY KEY,
  term TEXT NOT NULL,
  -- General knowledge only: the example from a product stays in the message of that product.
  definition TEXT NOT NULL,
  -- "remembered" is only named, "repeat" gets a full lesson again when it is needed.
  state TEXT NOT NULL DEFAULT 'explained' CHECK (state IN ('explained', 'remembered', 'repeat')),
  -- How many messages reminded of it since the lesson or the last check.
  reminders INTEGER NOT NULL DEFAULT 0,
  explained_at TEXT NOT NULL,
  -- When a check gave the state; empty when a lesson or the owner's own choice did.
  checked_at TEXT
);
`
  },
  {
    id: 435,
    name: 'work with companies: campaigns, their companies, letters, mail and what is left after the cleanup',
    sql: `
-- The brand facts and the working mailbox of a product, apart from the read-only mail channel. The app password is in the vault.
CREATE TABLE outreach_products (
  product_id TEXT PRIMARY KEY REFERENCES products(id) ON DELETE CASCADE,
  brand_json TEXT NOT NULL DEFAULT '{}',
  mailbox_json TEXT NOT NULL DEFAULT '{}'
);
CREATE TABLE outreach_campaigns (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  state TEXT NOT NULL DEFAULT 'active' CHECK (state IN ('active', 'paused', 'closed', 'cleaned')),
  data_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  closed_at TEXT,
  -- When everything of single companies is deleted: 90 days after the closure.
  cleanup_at TEXT
);
CREATE INDEX outreach_campaigns_product ON outreach_campaigns(product_id);
CREATE TABLE outreach_companies (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES outreach_campaigns(id) ON DELETE CASCADE,
  data_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX outreach_companies_campaign ON outreach_companies(campaign_id);
-- Queries, findings, options, offers, trials, steps, orders, payments, costs and snapshots.
CREATE TABLE outreach_records (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES outreach_campaigns(id) ON DELETE CASCADE,
  company_id TEXT REFERENCES outreach_companies(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  data_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX outreach_records_campaign ON outreach_records(campaign_id, kind);
CREATE TABLE outreach_letters (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES outreach_campaigns(id) ON DELETE CASCADE,
  company_id TEXT NOT NULL REFERENCES outreach_companies(id) ON DELETE CASCADE,
  contact_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('first', 'reply')),
  data_json TEXT NOT NULL,
  -- What the mailbox was last seen to hold for this letter, written before the mailbox is touched.
  draft_json TEXT,
  created_at TEXT NOT NULL
);
-- One first letter for one person of a campaign, however often it is asked for.
CREATE UNIQUE INDEX outreach_letters_first ON outreach_letters(campaign_id, contact_id) WHERE kind = 'first';
CREATE TABLE outreach_sends (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES outreach_campaigns(id) ON DELETE CASCADE,
  company_id TEXT NOT NULL REFERENCES outreach_companies(id) ON DELETE CASCADE,
  -- One sent message is one send, however often it is imported.
  message_key TEXT NOT NULL,
  sent_at TEXT NOT NULL,
  data_json TEXT NOT NULL,
  UNIQUE (campaign_id, message_key)
);
CREATE TABLE outreach_events (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES outreach_campaigns(id) ON DELETE CASCADE,
  company_id TEXT REFERENCES outreach_companies(id) ON DELETE SET NULL,
  message_key TEXT NOT NULL,
  received_at TEXT NOT NULL,
  data_json TEXT NOT NULL,
  notified_at TEXT,
  UNIQUE (campaign_id, message_key)
);
-- Who asked not to be written to, by this product. It outlives the campaign and says nothing but the address, the product and the day.
CREATE TABLE outreach_no_contact (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  address TEXT NOT NULL,
  -- The event that asked for it, while the campaign has it.
  event_id TEXT,
  created_at TEXT NOT NULL,
  UNIQUE (product_id, address)
);
-- The computers this database was open on: each may keep a copy a cleanup has to reach.
CREATE TABLE outreach_computers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  cloud INTEGER NOT NULL DEFAULT 0,
  last_at TEXT NOT NULL
);
-- A cleanup goes copy by copy, and is finished only when every copy was reached.
CREATE TABLE outreach_cleanups (
  campaign_id TEXT PRIMARY KEY REFERENCES outreach_campaigns(id) ON DELETE CASCADE,
  started_at TEXT NOT NULL,
  cloud_at TEXT,
  -- The computers that still have a copy, as a JSON list of ids.
  computers_json TEXT NOT NULL,
  error TEXT,
  finished_at TEXT
);
`
  }
]
