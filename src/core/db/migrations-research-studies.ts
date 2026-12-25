import type { Migration } from './migrations'

/** Customer research, its studies and evidence: questions, stories, search plans, drafts, reply threads. A part of the lifecycle range (see migrations-lifecycle.ts). */
export const RESEARCH_STUDY_MIGRATIONS: Migration[] = [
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
  }
]
