import type { Migration } from './migrations'

/** The Studio and AI videos: ideas, sessions, material, series, reels. A part of the pipeline range (see migrations-pipeline.ts). */
export const STUDIO_MIGRATIONS: Migration[] = [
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
