import type { Migration } from './migrations'

/** The marketing assistant. A part of the lifecycle range (see migrations-lifecycle.ts). */
export const ASSISTANT_MIGRATIONS: Migration[] = [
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
  }
]
