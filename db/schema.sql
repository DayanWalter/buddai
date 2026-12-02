-- BuddAI MVP schema (Priority 1.1)
-- Embeddings: gemini-embedding-001 @ 1536; HNSW + cosine

CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE IF NOT EXISTS buddies (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name       text NOT NULL,
  icon       text,
  kind       text NOT NULL CHECK (kind IN ('system', 'user')),
  owner_id   text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS videos (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  buddy_id     uuid NOT NULL REFERENCES buddies(id) ON DELETE CASCADE,
  url          text NOT NULL,
  video_id     text NOT NULL,
  title        text,
  status       text NOT NULL CHECK (status IN ('pending', 'processing', 'ready', 'failed')),
  error        text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz,
  UNIQUE (buddy_id, video_id)
);

CREATE TABLE IF NOT EXISTS chunks (
  id          bigserial PRIMARY KEY,
  video_id    uuid NOT NULL REFERENCES videos(id) ON DELETE CASCADE,
  content     text NOT NULL,
  embedding   vector(1536),
  start_ms    int,
  end_ms      int,
  chunk_index int NOT NULL
);

CREATE INDEX IF NOT EXISTS chunks_video_id_idx ON chunks (video_id);

CREATE INDEX IF NOT EXISTS chunks_embedding_hnsw_idx
  ON chunks USING hnsw (embedding vector_cosine_ops);

CREATE TABLE IF NOT EXISTS chat_user_inputs (
  id                      bigserial PRIMARY KEY,
  buddy_id                uuid REFERENCES buddies(id) ON DELETE SET NULL,
  message                 text NOT NULL,
  interaction_id          text,
  previous_interaction_id text,
  created_at              timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS chat_user_inputs_created_at_idx
  ON chat_user_inputs (created_at DESC);
