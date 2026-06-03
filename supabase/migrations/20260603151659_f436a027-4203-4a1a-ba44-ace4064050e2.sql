
CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE public.videos (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  video_id TEXT NOT NULL UNIQUE,
  url TEXT NOT NULL,
  title TEXT,
  thumbnail TEXT,
  transcript TEXT,
  summary_short TEXT,
  summary_long TEXT,
  key_concepts JSONB DEFAULT '[]'::jsonb,
  status TEXT NOT NULL DEFAULT 'pending',
  error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.videos TO anon, authenticated;
GRANT ALL ON public.videos TO service_role;
ALTER TABLE public.videos ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Videos are public" ON public.videos FOR ALL USING (true) WITH CHECK (true);

CREATE TABLE public.video_chunks (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  video_id UUID NOT NULL REFERENCES public.videos(id) ON DELETE CASCADE,
  chunk_index INT NOT NULL,
  content TEXT NOT NULL,
  start_time NUMERIC,
  end_time NUMERIC,
  embedding vector(1536),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.video_chunks TO anon, authenticated;
GRANT ALL ON public.video_chunks TO service_role;
ALTER TABLE public.video_chunks ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Chunks are public" ON public.video_chunks FOR ALL USING (true) WITH CHECK (true);
CREATE INDEX video_chunks_embedding_idx ON public.video_chunks USING hnsw (embedding vector_cosine_ops);
CREATE INDEX video_chunks_video_id_idx ON public.video_chunks(video_id);

CREATE TABLE public.chat_messages (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  video_id UUID NOT NULL REFERENCES public.videos(id) ON DELETE CASCADE,
  role TEXT NOT NULL,
  content TEXT NOT NULL,
  sources JSONB DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.chat_messages TO anon, authenticated;
GRANT ALL ON public.chat_messages TO service_role;
ALTER TABLE public.chat_messages ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Messages are public" ON public.chat_messages FOR ALL USING (true) WITH CHECK (true);
CREATE INDEX chat_messages_video_id_idx ON public.chat_messages(video_id, created_at);

CREATE OR REPLACE FUNCTION public.match_video_chunks(
  query_embedding vector(1536),
  match_video_id uuid,
  match_count int DEFAULT 5
)
RETURNS TABLE (
  id uuid,
  chunk_index int,
  content text,
  start_time numeric,
  end_time numeric,
  similarity float
)
LANGUAGE sql STABLE
SET search_path = public
AS $$
  SELECT
    c.id,
    c.chunk_index,
    c.content,
    c.start_time,
    c.end_time,
    1 - (c.embedding <=> query_embedding) AS similarity
  FROM public.video_chunks c
  WHERE c.video_id = match_video_id
  ORDER BY c.embedding <=> query_embedding
  LIMIT match_count;
$$;
