import type { Migration } from './migrations'

/** Work with companies. A part of the lifecycle range (see migrations-lifecycle.ts). */
export const OUTREACH_MIGRATIONS: Migration[] = [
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
