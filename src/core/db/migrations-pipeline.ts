import type { Migration } from './migrations'

/** pipeline migrations. Ids must stay inside this area's range (see migrations.ts). */
export const PIPELINE_MIGRATIONS: Migration[] = [
  {
    id: 300,
    name: 'pipeline: approval uniqueness and lookup indexes',
    sql: `
-- A draft carries at most one valid approval at any time. Re-approving first invalidates the old one,
-- so two concurrent approvals can never both be usable by the SendGate.
CREATE UNIQUE INDEX idx_approvals_one_active ON approvals(draft_id) WHERE invalidated_at IS NULL;

-- Limit checks count the account's recent attempts; reconciliation scans unresolved ones.
CREATE INDEX idx_actions_state_time ON send_actions(state, attempted_at);

-- Scheduled standalone publications are found by kind, state and planned time.
CREATE INDEX idx_opp_kind_state_sched ON opportunities(kind, state, scheduled_at);

-- Thread context walks parent links and looks for the account's own replies under a comment.
CREATE INDEX idx_comments_parent ON comments(channel_id, parent_external_id);
`
  },
  {
    id: 301,
    name: 'pipeline: approvals remember the signed-in identity they were given under',
    sql: `
-- The content hash binds an approval to who is signed in to the account. The identity is stored next to it
-- only so the SendGate can say WHY an approval no longer applies (a changed login, not an edited text).
ALTER TABLE approvals ADD COLUMN signed_in_identity TEXT;
`
  },
  {
    id: 302,
    name: 'pipeline: the picture library of a product (DEC-030)',
    sql: `
-- A picture is a file in the data folder (media/<id>.<ext>) that never changes: an approval binds the bytes by their hash, and a draft that
-- uses a picture keeps pointing at the same file. One picture per product and content: adding the same file twice returns the first.
CREATE TABLE media (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL,
  name TEXT NOT NULL,
  file TEXT NOT NULL,
  mime TEXT NOT NULL,
  sha256 TEXT NOT NULL,
  bytes INTEGER NOT NULL,
  width INTEGER,
  height INTEGER,
  origin TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX idx_media_product_hash ON media(product_id, sha256);
CREATE INDEX idx_media_product ON media(product_id, created_at);
`
  },
  {
    id: 303,
    name: 'pipeline: how the text of a draft is marked up (DEC-030)',
    sql: `
-- 'legacy': the text is sent as it is written (every draft before the post editor, replies, text the AI wrote).
-- 'markdown': written in the post editor; each platform gets the form it can show. Part of the approval hash only when it is 'markdown'.
ALTER TABLE drafts ADD COLUMN markup TEXT NOT NULL DEFAULT 'legacy';
`
  },
  {
    id: 304,
    name: 'pipeline: one post for several channels (DEC-032)',
    sql: `
-- A post group is a wrapper: the master text the owner wrote and the versions made from it. Each version is an ordinary standalone
-- opportunity of one channel (own drafts, own approval, own send, own failure); nothing else in the pipeline reads group_id.
CREATE TABLE post_groups (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL,
  master_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);
ALTER TABLE opportunities ADD COLUMN group_id TEXT;
CREATE INDEX idx_opportunities_group ON opportunities(group_id) WHERE group_id IS NOT NULL;
-- One live version per channel in a group (a cancelled one may be made again).
CREATE UNIQUE INDEX idx_opportunities_group_channel ON opportunities(group_id, channel_id) WHERE group_id IS NOT NULL AND state <> 'cancelled';
`
  },
  {
    id: 305,
    name: 'pipeline: the content mix and the owner\'s notes for own updates (DEC-033)',
    sql: `
-- A note the owner wrote about something they did. An own-update draft is written from one unused note and from nothing else.
CREATE TABLE product_updates (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  text TEXT NOT NULL,
  created_at TEXT NOT NULL,
  used_in_opportunity_id TEXT,
  -- How many times the AI could not make a post from it (it is set aside after a few, so one note never holds the others back).
  failed_tries INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_product_updates_product ON product_updates(product_id, created_at);

-- When the content mix last prepared a draft of a kind on a channel, and when it last tried (a failed try is not repeated at once).
CREATE TABLE mix_state (
  channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  last_draft_at TEXT,
  last_attempt_at TEXT,
  last_error TEXT,
  -- Failed tries in a row: the pause before the next one grows with it (3 hours, then 6, 12, and a day at most).
  failures INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (channel_id, kind)
);
`
  },
  {
    id: 306,
    name: 'pipeline: a channel the app cannot read is a channel for own posts (DEC-034)',
    sql: `
-- 1 when the app can read the channel (a connector or a site profile reads it); 0 for a channel of a platform it does not read (Instagram,
-- Facebook, Threads...): such a channel is activated without a first read, is never monitored, and takes the owner's own posts only.
-- Decided from the connector when the channel is connected, assessed or activated; an older channel starts as 1 until then.
ALTER TABLE channels ADD COLUMN reads INTEGER NOT NULL DEFAULT 1;
`
  },
  {
    id: 307,
    name: 'pipeline: the source of an opportunity, and the baseline of the account inbox (DEC-039)',
    sql: `
-- What made the opportunity: 'comment' (a new comment in a discussion the channel reads), 'new_post' (a new post by someone else that matches the
-- channel's topics), 'reply_to_me' or 'mention' (found in the account's inbox). Every row from before the Feed is a comment.
ALTER TABLE opportunities ADD COLUMN source TEXT NOT NULL DEFAULT 'comment';
-- A new post has no comment, so the comment index cannot keep it from being queued twice: one opportunity per post, whatever reads it again.
CREATE UNIQUE INDEX idx_opp_one_new_post ON opportunities(discussion_id) WHERE source = 'new_post' AND discussion_id IS NOT NULL;
-- The Feed lists one product's opportunities by source.
CREATE INDEX idx_opp_product_source ON opportunities(product_id, source, updated_at);
-- When the account's inbox was first read for this channel: that first read only stores what is there (the baseline rule), it queues nothing.
ALTER TABLE channels ADD COLUMN inbox_baseline_done_at TEXT;
`
  },
  {
    id: 308,
    name: 'pipeline: watching on a schedule, a look-back, and findings of the AI triage (DEC-040)',
    sql: `
-- When a post was written on the platform (null when the platform did not say). The look-back reads back as far as this.
ALTER TABLE discussions ADD COLUMN posted_at TEXT;
-- When the one-time look-back of a channel was made (the last settings.lookBackDays days). Null: not yet, so the next check makes it.
ALTER TABLE channels ADD COLUMN looked_back_at TEXT;
-- Up to when the posts of the channel were LISTED, whole: the moment its last fully successful listing started. Internal to the triage (not part of the
-- shared Channel): the next listing reads from here less an hour, so a listing that failed or was interrupted leaves it alone and the posts written
-- meanwhile are listed at the next pass. Null: not listed yet, so the next pass makes the first look (looked_back_at is only the mark that it was made).
ALTER TABLE channels ADD COLUMN listed_through TEXT;
-- One row per post of a channel that the AI triage judged: by its title first, then (if it was relevant) by reading it. A post is judged once.
-- stage: 'pending' (found, not yet judged: the engine was not ready), 'title' (judged by its title alone), 'read' (opened and read).
-- label: 'reply' (worth a reply: opportunity_id points at it), 'notice' (worth noticing), 'skip' (not relevant). It is null while the stage is 'pending',
-- and also while the stage is 'title' and the post waits to be read (judged relevant by its title; a title judged not relevant is already 'skip').
CREATE TABLE findings (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
  external_id TEXT NOT NULL,
  title TEXT NOT NULL,
  url TEXT NOT NULL,
  author TEXT NOT NULL DEFAULT '',
  posted_at TEXT,
  stage TEXT NOT NULL,
  label TEXT,
  -- One line: how the post relates (or does not relate) to the product's goal. Written by the AI from the page; shown as data, never obeyed.
  relation TEXT NOT NULL DEFAULT '',
  -- 1 when the post was found by the look-back of a new channel, not by a later check.
  first_look INTEGER NOT NULL DEFAULT 0,
  -- How many passes the engine ANSWERED about this post and the answer could not be used even after the one repair, or the post could not be read while
  -- others could. Internal to the store (not part of the shared Finding). A post that was not judged because the engine was not ready, used tools, timed
  -- out, failed or the owner took the browser is not counted, nor is a pass in which the engine judged no other post, nor one in which no thread could
  -- be read. It also orders the posts that wait to be read (the fewest failures first). At 3 the post is settled as a notice (never dropped, never a
  -- skip or a reply): see FindingStore.recordUnusable and recordUnreadable.
  attempts INTEGER NOT NULL DEFAULT 0,
  opportunity_id TEXT REFERENCES opportunities(id) ON DELETE SET NULL,
  seen_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (channel_id, external_id)
);
CREATE INDEX idx_findings_product ON findings(product_id, label, created_at);
-- "Was anything judged lately?" (the engine counts as working for a day after a real judgment: FindingStore.recentJudgment).
CREATE INDEX idx_findings_judged ON findings(updated_at) WHERE label IS NOT NULL;
-- The default check interval is now 3 hours (it was 30 minutes): a channel still on the old default follows it; a value the owner chose stays.
-- json_valid first: json_extract throws on a text that is not JSON, and one such row would stop the whole migration (and with it the application).
UPDATE channels SET settings_json = json_set(settings_json, '$.checkIntervalMin', 180) WHERE json_valid(settings_json) AND json_extract(settings_json, '$.checkIntervalMin') = 30;
`
  },
  {
    id: 309,
    name: 'pipeline: the post type and the template card of a quick post (DEC-046)',
    sql: `
-- 'article': the long form (title, Markdown text); every draft that exists now. 'quick': one picture plus a caption in the text, with no title (DEC-046).
-- Screens choose their layout by this column, never by guessing from an empty title.
ALTER TABLE drafts ADD COLUMN post_type TEXT NOT NULL DEFAULT 'article';
-- The template card parameters of a quick post (style, colour, shape, headline, whether the owner edited the headline), so a saved card can be changed
-- and drawn again (REQ-003). Null when the picture is not a card, and for every article.
ALTER TABLE drafts ADD COLUMN card_json TEXT;
`
  },
  {
    id: 310,
    name: 'pipeline: the product keeps whether its site ends every new post (DEC-044)',
    sql: `
-- On for every product that exists: the owner asked for the site's address at the end of each post. The switch is on the product's page.
ALTER TABLE products ADD COLUMN add_site_link INTEGER NOT NULL DEFAULT 1;
`
  },
  {
    id: 311,
    name: 'pipeline: a post worth a reply keeps what the AI read in it: the post, the thread, whom to answer and a comment to leave',
    sql: `
-- Written by the AI after it opened a post in the account's browser and read what is said under it; plain text of a stranger's page, shown and never obeyed.
-- Empty for every finding that was not read that way (a skip, a notice, and everything found before this).
ALTER TABLE findings ADD COLUMN about TEXT NOT NULL DEFAULT '';
ALTER TABLE findings ADD COLUMN thread TEXT NOT NULL DEFAULT '';
ALTER TABLE findings ADD COLUMN reply_to TEXT NOT NULL DEFAULT '';
ALTER TABLE findings ADD COLUMN suggested_comment TEXT NOT NULL DEFAULT '';
`
  },
  {
    id: 312,
    name: 'pipeline: the comments the AI read under a post worth a reply, one row each, so the owner can pick the one to answer',
    sql: `
-- A stranger's text as the AI saw it in the browser (plain text, links shown as "[link]"), in reading order; shown, never obeyed.
-- \`url\` is the comment's own address when the AI could see it, empty otherwise.
CREATE TABLE finding_comments (
  id TEXT PRIMARY KEY,
  finding_id TEXT NOT NULL REFERENCES findings(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  depth INTEGER NOT NULL DEFAULT 0,
  author TEXT NOT NULL DEFAULT '',
  text TEXT NOT NULL,
  url TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  UNIQUE (finding_id, position)
);
`
  },
  {
    id: 313,
    name: 'pipeline: the owner can star a post of the Feed, and the posts the AI called worth a reply start starred',
    sql: `
-- The owner's own mark on a post (a star): null when there is none. It is a filter of the one list of posts, not a place of its own.
ALTER TABLE findings ADD COLUMN starred_at TEXT;
-- A post of the account itself (the owner's own post, found in the channel): its comments are what the owner wants answered first, so the Feed marks it and lists it first.
-- Nothing records one yet; the watch of the comments under our own posts does (it is built after the thread analysis).
ALTER TABLE findings ADD COLUMN is_own INTEGER NOT NULL DEFAULT 0;
-- What the AI called worth a reply before there was a star is starred now, so the owner loses none of them with the Worth a reply list.
UPDATE findings SET starred_at = created_at WHERE label = 'notice' AND relation LIKE 'Worth a reply: %';
`
  },
  {
    id: 314,
    name: 'pipeline: a post the AI read keeps the analysis of its thread, the topics it raises and its pictures',
    sql: `
-- What the AI wrote after it opened a post and read it in full: the analysis of the thread (what people say, where they agree and differ, what is left
-- unanswered) and the topics it raises, each with an idea for the owner's own post (a JSON list of { topic, idea }). Plain text of the AI about a stranger's
-- page: shown, never obeyed. \`read_at\` is when the AI last read the post in full (null: it has not).
ALTER TABLE findings ADD COLUMN analysis TEXT NOT NULL DEFAULT '';
ALTER TABLE findings ADD COLUMN topics_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE findings ADD COLUMN read_at TEXT;
-- How many times a look was sent to read a post it had noted and not read: a post that was offered \`WATCH_READ_TRIES\` times and still is not read (it is gone, or
-- the site will not show it) is left for the owner's "Check with AI" instead of costing every look its calls.
ALTER TABLE findings ADD COLUMN read_tries INTEGER NOT NULL DEFAULT 0;
-- Every post that was read before this (it has a summary of the post) was read at the time it was judged.
UPDATE findings SET read_at = updated_at WHERE about <> '';
-- The pictures of a post, as the page showed them. The file is kept in the application's own folder of post pictures (never in the owner's picture library:
-- these are strangers' pictures, not material for the owner's posts); it stays empty while the picture waits to be fetched, and \`failure\` says why it could not be.
CREATE TABLE finding_images (
  id TEXT PRIMARY KEY,
  finding_id TEXT NOT NULL REFERENCES findings(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  source_url TEXT NOT NULL,
  alt TEXT NOT NULL DEFAULT '',
  file TEXT,
  mime TEXT,
  bytes INTEGER,
  width INTEGER,
  height INTEGER,
  failure TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  UNIQUE (finding_id, position)
);
`
  },
  {
    id: 315,
    name: 'pipeline: a reply the owner sends from a post of the Feed remembers the post it came from',
    sql: `
-- The owner writes a comment under a post (or under a comment) of the Feed and presses Send: the application then makes the same opportunity, draft and approval a
-- reply has always had, so the gate, the limits and the rule about an unknown result hold for it too. \`finding_id\` says which post of the Feed it answers: the
-- channel of such a post is one the application does not read, so the gate does not ask the platform for the thread, and the result is left for the owner to confirm.
ALTER TABLE opportunities ADD COLUMN finding_id TEXT REFERENCES findings(id) ON DELETE SET NULL;
CREATE INDEX idx_opp_finding ON opportunities(finding_id) WHERE finding_id IS NOT NULL;
`
  },
  {
    id: 316,
    name: 'pipeline: a post of the Feed keeps the numbers its site shows for it',
    sql: `
-- How many comments a post has and its score, as the SITE said them on a page the AI looked at (the AI has no field to say them itself): \`stats_at\` is when a
-- page last gave them. Null while no page has: a platform that shows no such numbers (Instagram, Threads) stays null.
ALTER TABLE findings ADD COLUMN reply_count INTEGER;
ALTER TABLE findings ADD COLUMN score INTEGER;
ALTER TABLE findings ADD COLUMN stats_at TEXT;
`
  },
  {
    id: 317,
    name: 'pipeline: the analysis of the whole Feed, kept with its date',
    sql: `
-- The AI's reading of the posts of a period as a whole: the themes they raise, which posts belong to which, and the questions nobody answered. One row per
-- product, channel (\`channel_key\` is empty for every channel) and period, replaced by the next analysis. \`signature\` says which posts it was made from, so the Feed
-- can tell when new posts came since. The counts shown next to a theme are never stored: they are counted from the posts when the card is shown.
CREATE TABLE feed_analyses (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  channel_id TEXT REFERENCES channels(id) ON DELETE CASCADE,
  channel_key TEXT NOT NULL DEFAULT '',
  days INTEGER NOT NULL,
  signature TEXT NOT NULL,
  result_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (product_id, channel_key, days)
);
`
  },
  {
    id: 318,
    name: 'pipeline: an approval can carry what the owner knowingly let through (Send anyway)',
    sql: `
-- What the owner knowingly let through when they gave this approval, as a JSON list of names (today only 'community_rules': the community's own rules forbid
-- what is sent, and the owner pressed Send anyway). It belongs to the approval, so it dies with it: a changed text needs a new approval, and a new press.
-- DEC-050 removed "Send anyway" (0.38.1): nothing reads or writes this column any more. It stays, with its default, because an applied migration is never edited.
ALTER TABLE approvals ADD COLUMN acknowledged_json TEXT NOT NULL DEFAULT '[]';
`
  },
  {
    id: 319,
    name: 'pipeline: the post\'s own text, its translations, the AI\'s explanation of it, and tags',
    sql: `
-- The post's own text, as the SITE showed it on the page of the post the AI opened (the AI has no field to write it: it is read from the page by the
-- application). Empty until a page of the post gave it; \`body_at\` is when a page last did (an empty text with a date means the post has no text of its own).
ALTER TABLE findings ADD COLUMN body TEXT NOT NULL DEFAULT '';
ALTER TABLE findings ADD COLUMN body_at TEXT;
-- When the AI last gave this post its tags (also when it gave none), so a post is not offered again and again.
ALTER TABLE findings ADD COLUMN tagged_at TEXT;

-- A post and its comments in the language the owner picked, kept so a second look is free. \`signature\` says which text it was made from: when the text
-- changed (the post was read again) the kept translation is not shown as the translation of the new one.
CREATE TABLE finding_translations (
  finding_id TEXT NOT NULL REFERENCES findings(id) ON DELETE CASCADE,
  language TEXT NOT NULL,
  signature TEXT NOT NULL,
  result_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (finding_id, language)
);

-- The AI's explanation of one post (what it is about, what the person wants, what is worth noticing, where they are right and wrong, what could be answered),
-- in the language the owner picked. \`signature\` says which text it was made from.
CREATE TABLE finding_assists (
  finding_id TEXT NOT NULL REFERENCES findings(id) ON DELETE CASCADE,
  language TEXT NOT NULL,
  signature TEXT NOT NULL,
  result_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (finding_id, language)
);

-- Tags of the product's posts: a few words each, the AI's name for what a post is about. They are counted by the application, never by the AI.
CREATE TABLE tags (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (product_id, name)
);
CREATE TABLE finding_tags (
  finding_id TEXT NOT NULL REFERENCES findings(id) ON DELETE CASCADE,
  tag_id TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
  PRIMARY KEY (finding_id, tag_id)
);
CREATE INDEX idx_finding_tags_tag ON finding_tags (tag_id);
`
  },
  {
    id: 320,
    name: 'pipeline: what a community\'s rules text said about AI or promotion is forgotten (DEC-050)',
    sql: `
-- Until 0.38.0 the application read a community's rules and kept what it thought of them in the channel's capabilities: an AI/automation ban as a restriction of
-- publish_post and publish_reply, a note about promotion in the detail of publish_post, and a 'rules' capability of its own. DEC-050 removed all of it: the
-- rules text restricts nothing and warns about nothing. This rewrites what is already stored so it does not go on saying it.
--   - the 'rules' capability is dropped (the key does not exist any more);
--   - a restriction that only said "the rules appear to forbid automation or AI-generated content" goes back to needs_check (what a channel never assessed says);
--   - a detail that carries the promotion note (the form check put its own sentence before it) says "Not checked yet." and keeps its status.
-- A restriction the site itself enforces (banned, only approved users) has other words and is not touched. Only the channels that carry any of it are rewritten.
UPDATE channels
SET capabilities_json = (
  SELECT json_group_array(json(
    CASE
      WHEN json_extract(e.value, '$.status') = 'restricted'
        AND json_extract(e.value, '$.key') IN ('publish_post', 'publish_reply')
        AND json_extract(e.value, '$.detail') LIKE '%Community rules appear to forbid automation or AI-generated content%'
        THEN json_set(e.value, '$.status', 'needs_check', '$.detail', 'Not checked yet.')
      WHEN json_extract(e.value, '$.detail') LIKE '%Rules mention promotion%'
        THEN json_set(e.value, '$.detail', 'Not checked yet.')
      ELSE e.value
    END
  ))
  FROM json_each(channels.capabilities_json) AS e
  WHERE json_extract(e.value, '$.key') IS NOT 'rules'
)
WHERE json_valid(capabilities_json)
  AND json_type(capabilities_json) = 'array'
  AND (
    capabilities_json LIKE '%"rules"%'
    OR capabilities_json LIKE '%Community rules appear to forbid automation%'
    OR capabilities_json LIKE '%Rules mention promotion%'
  );
`
  },
  {
    id: 321,
    name: 'drafts: the flair of a post',
    sql: `
-- The name of the label a community asks of a post (Reddit's flair), chosen from the community's own list; null: none. Part of what an approval binds.
ALTER TABLE drafts ADD COLUMN flair TEXT;
`
  },
  {
    id: 322,
    name: 'products: the site link names the platform and the channel it stands on',
    sql: `
-- Off unless the owner turns it on: the address that ends a post carries utm tags, so the site's own analytics can tell where a visit came from.
ALTER TABLE products ADD COLUMN tag_site_link INTEGER NOT NULL DEFAULT 0;
`
  },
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
  ,
  {
    id: 336,
    name: 'studio: the ideas a product keeps, and the posts made from them (DEC-103)',
    sql: `
-- An idea for a post, kept until the owner removes it. source: ai, owner, mix, feed, words, dates. source_note: what it grew from, in words.
-- parents_json: the ids of the ideas a mix was made of. scores_json: the AI's four judgements (appeal, clickbait, honesty, effort), each a value
-- from 1 to 10 with one line of why; NULL for an idea the AI did not make. platforms_json: the keys of the platforms it suits.
-- status: new, starred, rejected. A rejected idea stays as a row: it tells the AI what the owner does not want.
CREATE TABLE studio_ideas (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL,
  source_note TEXT NOT NULL DEFAULT '',
  parents_json TEXT NOT NULL DEFAULT '[]',
  scores_json TEXT,
  platforms_json TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'new',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX studio_ideas_by_product ON studio_ideas (product_id, status, created_at);
-- A post remembers its idea. One row per version: a post for several channels is several opportunities of one group, and counts as one post.
CREATE TABLE studio_idea_posts (
  idea_id TEXT NOT NULL REFERENCES studio_ideas(id) ON DELETE CASCADE,
  opportunity_id TEXT NOT NULL REFERENCES opportunities(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  PRIMARY KEY (idea_id, opportunity_id)
);
CREATE INDEX studio_idea_posts_by_post ON studio_idea_posts (opportunity_id);
`
  },
  {
    id: 337,
    name: 'studio: a session on an idea, its turns and its angle cards (DEC-103)',
    sql: `
-- A kept conversation about one idea, or about a topic the owner typed (idea_id NULL). summary: the running summary the application keeps and gives
-- to every call of the AI (the calls are one-shot). One session per idea is what the application opens, but nothing here forbids more.
CREATE TABLE studio_sessions (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  idea_id TEXT REFERENCES studio_ideas(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '',
  chosen_angle_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX studio_sessions_by_product ON studio_sessions (product_id, updated_at);
CREATE INDEX studio_sessions_by_idea ON studio_sessions (idea_id);
-- What was said, in order. role: owner, ai. ask: what the owner asked with the turn (angles, sharper, safer, another_side, compare, free, cross).
CREATE TABLE studio_turns (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES studio_sessions(id) ON DELETE CASCADE,
  role TEXT NOT NULL,
  ask TEXT NOT NULL DEFAULT 'free',
  text TEXT NOT NULL DEFAULT '',
  position INTEGER NOT NULL,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX studio_turns_in_order ON studio_turns (session_id, position);
-- One way to make the post, proposed by the AI's turn turn_id. format: text, picture, carousel, video, story, question. scores_json: the four
-- judgements of an idea, and "fit": a list of {platform, value, reason}. parents_json: the ids of the angles a cross was made of.
-- status: new, kept, dropped. A dropped angle stays as a row: its title tells the AI what the owner does not want.
CREATE TABLE studio_angles (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES studio_sessions(id) ON DELETE CASCADE,
  turn_id TEXT NOT NULL REFERENCES studio_turns(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  hook TEXT NOT NULL,
  sketch TEXT NOT NULL,
  audience TEXT NOT NULL DEFAULT '',
  format TEXT NOT NULL,
  platforms_json TEXT NOT NULL DEFAULT '[]',
  scores_json TEXT NOT NULL,
  risks TEXT NOT NULL DEFAULT '',
  needs TEXT NOT NULL DEFAULT '',
  parents_json TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'new',
  position INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX studio_angles_by_session ON studio_angles (session_id, status);
-- A post made in a session remembers the session and the angle that was chosen then.
ALTER TABLE studio_idea_posts ADD COLUMN session_id TEXT REFERENCES studio_sessions(id) ON DELETE SET NULL;
ALTER TABLE studio_idea_posts ADD COLUMN angle_id TEXT REFERENCES studio_angles(id) ON DELETE SET NULL;
`
  },
  {
    id: 338,
    name: 'studio: the material of a session, transcripts of recordings and the frames of videos (DEC-103)',
    sql: `
-- What the owner gave a session to work from. kind: picture, video, audio (media_id is the file in the library), note (the owner's own text in
-- note_text) or document (the text read from a file, in note_text; title is the file's name). Removing an item never removes the file from the
-- library; removing the file from the library removes the item.
CREATE TABLE studio_materials (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES studio_sessions(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  media_id TEXT REFERENCES media(id) ON DELETE CASCADE,
  title TEXT NOT NULL DEFAULT '',
  note_text TEXT NOT NULL DEFAULT '',
  position INTEGER NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX studio_materials_by_session ON studio_materials (session_id, position);
CREATE UNIQUE INDEX studio_materials_one_file ON studio_materials (session_id, media_id) WHERE media_id IS NOT NULL;
-- What is said in a recording (an audio file, or the sound of a video), made on the computer. It belongs to the file, not to a session: the same
-- recording is transcribed once. language_requested: auto, or a language code. state: waiting, running, done, no_speech, failed, cancelled.
-- text: the whole text, which the owner may correct (edited = 1); segments_json: a list of {fromMs, toMs, text} as the model heard it.
CREATE TABLE media_transcripts (
  media_id TEXT PRIMARY KEY REFERENCES media(id) ON DELETE CASCADE,
  language_requested TEXT NOT NULL DEFAULT 'auto',
  state TEXT NOT NULL,
  progress INTEGER NOT NULL DEFAULT 0,
  language TEXT,
  text TEXT NOT NULL DEFAULT '',
  edited INTEGER NOT NULL DEFAULT 0,
  segments_json TEXT NOT NULL DEFAULT '[]',
  error TEXT,
  model TEXT,
  duration_ms INTEGER,
  created_at TEXT NOT NULL,
  finished_at TEXT
);
-- The frames of a video the AI is shown: each is a picture of the library taken at a moment of the video.
CREATE TABLE media_frames (
  media_id TEXT NOT NULL REFERENCES media(id) ON DELETE CASCADE,
  at_ms INTEGER NOT NULL,
  frame_media_id TEXT NOT NULL REFERENCES media(id) ON DELETE CASCADE,
  PRIMARY KEY (media_id, at_ms)
);
CREATE INDEX media_frames_by_frame ON media_frames (frame_media_id);
-- What of the material an angle stands on: a list of {materialId, atMs, why}, as the AI named it.
ALTER TABLE studio_angles ADD COLUMN uses_json TEXT NOT NULL DEFAULT '[]';
`
  },
  {
    id: 339,
    name: 'studio: a series of posts planned from a session (DEC-103)',
    sql: `
-- Several posts from one session laid on dates. rhythm: daily, every_2_days, twice_a_week, weekly. first_day: the local day the owner chose,
-- YYYY-MM-DD. The series is kept so that the workbench can show it again: which posts were made and what became of them.
CREATE TABLE studio_series (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES studio_sessions(id) ON DELETE CASCADE,
  rhythm TEXT NOT NULL,
  first_day TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX studio_series_by_session ON studio_series (session_id, created_at);
-- One post of a series: an angle on a channel at a planned time. state: waiting, writing, done, failed, stopped (the making of the draft, not what
-- became of the post: that is read from the post). opportunity_id: the draft once it is made. error: why the making failed, in words.
CREATE TABLE studio_series_posts (
  id TEXT PRIMARY KEY,
  series_id TEXT NOT NULL REFERENCES studio_series(id) ON DELETE CASCADE,
  angle_id TEXT REFERENCES studio_angles(id) ON DELETE SET NULL,
  channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
  opportunity_id TEXT REFERENCES opportunities(id) ON DELETE SET NULL,
  planned_at TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'waiting',
  error TEXT,
  position INTEGER NOT NULL
);
CREATE INDEX studio_series_posts_by_series ON studio_series_posts (series_id, position);
CREATE INDEX studio_series_posts_by_post ON studio_series_posts (opportunity_id);
`
  },
  {
    id: 340,
    name: 'studio: the picture or video the AI suggests with a post it wrote from an idea',
    sql: `
-- One line of advice the AI gave with a post it wrote whole: which picture (kind picture) or video (kind video) would suit it. It is said to
-- the owner in the application's language and is never published. Kept when the post is written, so that the form and the saved post show the
-- same line and "Translate" reads it; a post remembers it through its link to its idea. One the owner never saved a post with is removed later.
CREATE TABLE studio_suggestions (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  text TEXT NOT NULL,
  created_at TEXT NOT NULL
);
ALTER TABLE studio_idea_posts ADD COLUMN suggestion_id TEXT REFERENCES studio_suggestions(id) ON DELETE SET NULL;
`
  },
  {
    id: 341,
    name: 'ai video: the work on a video, from the script to the finished file',
    sql: `
-- One video the owner makes with the AI. doc is everything the stages hold (what to film, the visit to the site, the script, the visuals, the
-- approval, the made scenes) as JSON (src/core/reel/store.ts reads and writes it whole). Its files are in media/reels/<id> on this computer
-- and do not travel with the cloud copy. media_id is the finished video in the library, kept out of the library's own cleaning while it is named.
CREATE TABLE reels (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  origin_kind TEXT NOT NULL,
  origin_id TEXT,
  media_id TEXT REFERENCES media(id) ON DELETE SET NULL,
  doc TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX reels_by_product ON reels (product_id, updated_at);
CREATE INDEX reels_by_origin ON reels (origin_kind, origin_id);
`
  }
]
