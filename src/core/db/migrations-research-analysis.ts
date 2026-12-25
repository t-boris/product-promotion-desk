import type { Migration } from './migrations'

/** Customer research, what is concluded and how it is kept safe: labels, assumptions, privacy, continued runs, the owner's decisions. A part of the lifecycle range (see migrations-lifecycle.ts). */
export const RESEARCH_ANALYSIS_MIGRATIONS: Migration[] = [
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
  }
]
