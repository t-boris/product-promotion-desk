import type { Migration } from './migrations'

/** How a product is promoted and whom it meets: positioning, calendar, goals, themes, site visits, people. A part of the pipeline range (see migrations-pipeline.ts). */
export const PROMOTION_MIGRATIONS: Migration[] = [
  {
    id: 323,
    name: 'positioning of a product and the audience\'s own words',
    sql: `
-- Five answers about the product's place (DEC-059). The proposal of the AI and what the owner approved are kept apart: a new proposal never
-- replaces what is in force.
CREATE TABLE product_positioning (
  product_id TEXT PRIMARY KEY REFERENCES products(id) ON DELETE CASCADE,
  proposed_json TEXT,
  proposed_at TEXT,
  approved_json TEXT,
  approved_at TEXT
);
-- What the audience asks, objects to and calls things, taken from the posts the Feed read. hidden: the owner took it out; kept so it is not offered again.
CREATE TABLE audience_words (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  text TEXT NOT NULL,
  hidden INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX audience_words_by_product ON audience_words (product_id, hidden);
CREATE TABLE audience_word_posts (
  word_id TEXT NOT NULL REFERENCES audience_words(id) ON DELETE CASCADE,
  finding_id TEXT NOT NULL REFERENCES findings(id) ON DELETE CASCADE,
  PRIMARY KEY (word_id, finding_id)
);
-- The read posts a collection has taken already.
CREATE TABLE audience_word_seen (
  finding_id TEXT PRIMARY KEY REFERENCES findings(id) ON DELETE CASCADE,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  seen_at TEXT NOT NULL
);
`
  }
  ,
  {
    id: 324,
    name: 'the seasonal calendar of a product',
    sql: `
-- The calendars the owner follows for a product (DEC-060): moon, zodiac, seasons, gifts. The dates themselves are computed, not stored.
CREATE TABLE product_calendars (
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  PRIMARY KEY (product_id, kind)
);
-- The owner's own dates: every year (year NULL) or once.
CREATE TABLE product_dates (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  month INTEGER NOT NULL,
  day INTEGER NOT NULL,
  year INTEGER,
  created_at TEXT NOT NULL
);
-- The post prepared for a date and a channel, and the dates the owner skipped.
CREATE TABLE seasonal_posts (
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  event_key TEXT NOT NULL,
  channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
  opportunity_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (product_id, event_key, channel_id)
);
CREATE TABLE seasonal_skipped (
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  event_key TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (product_id, event_key)
);
`
  }
  ,
  {
    id: 325,
    name: 'the people met while promoting a product',
    sql: `
-- The owner's own notes about people (DEC-066): typed by hand, never given to the AI. owed '' : nothing is owed. permission: none, asked, given.
CREATE TABLE people (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  handle TEXT NOT NULL,
  platform TEXT NOT NULL DEFAULT '',
  where_met TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  owed TEXT NOT NULL DEFAULT '',
  testimonial TEXT NOT NULL DEFAULT '',
  testimonial_source TEXT NOT NULL DEFAULT '',
  permission TEXT NOT NULL DEFAULT 'none',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX people_by_product ON people (product_id, updated_at);
`
  }
  ,
  {
    id: 326,
    name: 'a number and a date on a promotion goal',
    sql: `
-- DEC-067: what the application counts for a goal, the number to reach and the local day it is due by; the count starts at since_at.
CREATE TABLE goal_targets (
  goal_id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  measure TEXT NOT NULL,
  number INTEGER NOT NULL,
  by_day TEXT NOT NULL,
  since_at TEXT NOT NULL
);
CREATE INDEX goal_targets_by_product ON goal_targets (product_id);
`
  }
  ,
  {
    id: 327,
    name: 'a warm-up plan the owner started for an account',
    sql: `
-- DEC-068: the day the plan was started; how far it is is counted from what the account sent since.
CREATE TABLE account_warmups (
  account_id TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  started_at TEXT NOT NULL
);
`
  }
  ,
  {
    id: 328,
    name: 'themes: named stretches of days of a product',
    sql: `
-- DEC-070: from_day and to_day are local days, both included.
CREATE TABLE themes (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  message TEXT NOT NULL DEFAULT '',
  from_day TEXT NOT NULL,
  to_day TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX themes_by_product ON themes (product_id, from_day);
`
  }
  ,
  {
    id: 329,
    name: 'the owner\'s choices about how a product is worked, and the launch venues\' ticks',
    sql: `
-- DEC-071: all off until the owner sets them. channel_limit NULL: no limit.
CREATE TABLE product_choices (
  product_id TEXT PRIMARY KEY REFERENCES products(id) ON DELETE CASCADE,
  channel_limit INTEGER,
  low_time INTEGER NOT NULL DEFAULT 0,
  software INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE launch_venues (
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  venue TEXT NOT NULL,
  steps_json TEXT NOT NULL DEFAULT '[]',
  PRIMARY KEY (product_id, venue)
);
`
  }
  ,
  {
    id: 330,
    name: 'site visits: where a product\'s site is counted and the last reading',
    sql: `
-- DEC-073: source is none, plausible or google. The key is in the vault (visits:<product id>), never here.
CREATE TABLE site_visits (
  product_id TEXT PRIMARY KEY REFERENCES products(id) ON DELETE CASCADE,
  source TEXT NOT NULL DEFAULT 'none',
  site_id TEXT NOT NULL DEFAULT '',
  host TEXT NOT NULL DEFAULT '',
  read_at TEXT,
  error TEXT,
  total INTEGER,
  rows_json TEXT NOT NULL DEFAULT '[]'
);
`
  }
  ,
  {
    id: 331,
    name: 'posts a platform keeps and publishes at their time by itself',
    sql: `
-- DEC-077: one row while a platform holds an approved post for its time. It is not a send attempt: a row of send_actions is written when the
-- platform has published it. external_id is NULL while the answer to the hand-over is not known. No reference to opportunities: a deleted
-- item must still be taken back from the platform.
CREATE TABLE platform_schedules (
  opportunity_id TEXT PRIMARY KEY,
  channel_id TEXT NOT NULL,
  account_id TEXT NOT NULL,
  draft_id TEXT NOT NULL,
  approval_id TEXT NOT NULL,
  content_hash TEXT NOT NULL,
  destination TEXT NOT NULL,
  authorization_basis TEXT NOT NULL,
  knowledge_version_id TEXT,
  request_json TEXT NOT NULL,
  external_id TEXT,
  publish_at TEXT NOT NULL,
  handed_at TEXT NOT NULL,
  problem TEXT
);
CREATE INDEX platform_schedules_account ON platform_schedules (account_id, publish_at);
`
  },
  {
    id: 332,
    name: 'drafts: the topic of a post',
    sql: `
-- The one topic a post is filed under where the platform's composer has a field for it (Threads); null: none. Part of what an approval binds.
ALTER TABLE drafts ADD COLUMN topic_tag TEXT;
`
  },
  {
    id: 333,
    name: 'people the application met: who commented, answered, named the owner, follows or liked, and each such meeting',
    sql: `
-- A person is now also added by the application when it reads that they met the product. origin: 'owner' (typed by the owner's hand) or 'app'.
-- handle_key: the handle in lower case without "@" or "u/" in front; with the platform it says who is the same person.
ALTER TABLE people ADD COLUMN origin TEXT NOT NULL DEFAULT 'owner';
ALTER TABLE people ADD COLUMN handle_key TEXT NOT NULL DEFAULT '';
ALTER TABLE people ADD COLUMN profile_url TEXT NOT NULL DEFAULT '';
-- Kept from people_interactions: the first and the last meeting, the kind of the last one and how many are kept.
ALTER TABLE people ADD COLUMN first_seen_at TEXT;
ALTER TABLE people ADD COLUMN last_seen_at TEXT;
ALTER TABLE people ADD COLUMN last_kind TEXT NOT NULL DEFAULT '';
ALTER TABLE people ADD COLUMN times INTEGER NOT NULL DEFAULT 0;
ALTER TABLE people ADD COLUMN follows INTEGER NOT NULL DEFAULT 0;
ALTER TABLE people ADD COLUMN followed_at TEXT;
-- When the owner added the person or first wrote about them; null for a person the owner never touched. The "people" goal counts by it.
ALTER TABLE people ADD COLUMN owner_at TEXT;
-- Set when the owner deleted a person the application met: the row stays so that the same person is not added again, and no list shows it.
ALTER TABLE people ADD COLUMN removed_at TEXT;
UPDATE people SET owner_at = created_at, handle_key = lower(trim(handle));
-- As far as SQL can (lower() knows only ASCII): the application repairs the rest when it starts.
UPDATE people SET handle_key = substr(handle_key, 4) WHERE handle_key LIKE '/u/%';
UPDATE people SET handle_key = substr(handle_key, 3) WHERE handle_key LIKE 'u/%';
UPDATE people SET handle_key = substr(handle_key, 2) WHERE handle_key LIKE '@%';
CREATE INDEX people_by_last_seen ON people (product_id, last_seen_at);
CREATE INDEX people_by_times ON people (product_id, times);
CREATE INDEX people_by_handle ON people (product_id, platform, handle_key);
-- One row per meeting. kind: comment, reply, mention, follow, like. source_key names what was read (a comment of a channel, a comment of a
-- post the AI read, a follow through a channel, a like of a post), so reading the same thing again adds nothing.
CREATE TABLE people_interactions (
  id INTEGER PRIMARY KEY,
  person_id TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  channel_id TEXT REFERENCES channels(id) ON DELETE SET NULL,
  at TEXT NOT NULL,
  url TEXT NOT NULL DEFAULT '',
  post_title TEXT NOT NULL DEFAULT '',
  text TEXT NOT NULL DEFAULT '',
  source_key TEXT NOT NULL,
  UNIQUE (product_id, source_key)
);
CREATE INDEX people_interactions_by_person ON people_interactions (person_id, at);
CREATE INDEX people_interactions_by_kind ON people_interactions (product_id, kind, at);
CREATE INDEX people_interactions_by_channel ON people_interactions (product_id, channel_id);
-- The people are filled from what was read since the last time: comments by when they were last seen, the comments the AI read by when they were stored.
CREATE INDEX idx_comments_channel_last_seen ON comments (channel_id, last_seen_at);
CREATE INDEX idx_finding_comments_created ON finding_comments (created_at);
`
  },
  {
    id: 334,
    name: 'audience readings: when the followers and the likes of a channel were last read',
    sql: `
-- One row per channel whose audience was read or tried. *_tried_at: the last reading that ran, whatever it found (the next one waits a day from it);
-- *_read_at: the last one that gave people. followers_complete: the list was read to its end. problem: what stopped the last reading, in words.
CREATE TABLE audience_reads (
  channel_id TEXT PRIMARY KEY REFERENCES channels(id) ON DELETE CASCADE,
  followers_read_at TEXT,
  followers_tried_at TEXT,
  followers_seen INTEGER NOT NULL DEFAULT 0,
  followers_complete INTEGER NOT NULL DEFAULT 0,
  likes_read_at TEXT,
  likes_tried_at TEXT,
  problem TEXT NOT NULL DEFAULT ''
);
`
  }
  ,
  {
    id: 335,
    name: 'people: two entries that are one human on two platforms are joined, and can be separated again',
    sql: `
-- A joined entry stays as a row: it is another name of the person it points to (always a person that is not joined itself: no chains). Its meetings
-- are kept on that person; no list shows it as a row.
ALTER TABLE people ADD COLUMN merged_into TEXT REFERENCES people(id) ON DELETE SET NULL;
CREATE INDEX people_by_merged ON people (product_id, merged_into);
-- Whether this very name follows, as the last reading of a followers list said. \`follows\` is what the list shows: of a person with other names,
-- whether any of the names follows. Without it a whole list of one platform could not take a follow away from one name and leave the other's.
ALTER TABLE people ADD COLUMN name_follows INTEGER NOT NULL DEFAULT 0;
UPDATE people SET name_follows = follows;
-- The entry a meeting was first recorded under (the name it was met as), so that separating a name gives it back exactly its own meetings.
ALTER TABLE people_interactions ADD COLUMN met_as TEXT;
UPDATE people_interactions SET met_as = person_id;
`
  }
]
