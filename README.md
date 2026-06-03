# 🎓 YouTube Course Chatbot

An AI-powered web application that turns any YouTube video into an interactive knowledge base. Paste a video URL, and the app extracts the transcript, builds a vector index, generates a structured summary, and lets you chat with the content using **Retrieval-Augmented Generation (RAG)**.

Built with **TanStack Start**, **Supabase (pgvector)**, **Google Gemini**, and **OpenAI embeddings** — all running on a modern serverless edge stack.

---

## ✨ Features

- 🎥 **YouTube ingestion** — paste any URL with captions enabled and the app handles the rest.
- 📝 **Automatic transcript extraction** with timestamped segments.
- ✂️ **Smart chunking** — 1000-character chunks with 200-character overlap for context continuity.
- 🧠 **Vector embeddings** via `text-embedding-3-small` (1536-dim) stored in Supabase pgvector.
- ⚡ **HNSW index** for fast cosine-similarity retrieval.
- 🤖 **Gemini 2.5 Flash** generates concise summaries and answers strictly grounded in the video.
- 💬 **Chat interface** with markdown rendering, source citations, and expandable timestamp references.
- 📊 **Real-time pipeline status** (Fetching → Chunking → Embedding → Storing → Summarizing).
- 🌙 **Dark-mode SaaS UI** built with Tailwind v4 and shadcn/ui.
- 🔒 **Row-Level Security** on every public table.

---

## 🏗️ Architecture

```
YouTube URL
     ↓
Extract Transcript  (youtube-transcript)
     ↓
Chunk Transcript    (1000 char / 200 overlap)
     ↓
Generate Embeddings (OpenAI text-embedding-3-small)
     ↓
Store in pgvector   (Supabase + HNSW index)
     ↓
User Question
     ↓
Retrieve Top-K Chunks (cosine similarity via match_video_chunks RPC)
     ↓
Gemini 2.5 Flash    (answer + cite sources)
```

### Tech Stack

| Layer            | Technology                                                  |
| ---------------- | ----------------------------------------------------------- |
| Framework        | **TanStack Start v1** (React 19 + Vite 7, SSR on Edge)      |
| Styling          | **Tailwind CSS v4** + shadcn/ui + custom semantic tokens    |
| Database         | **Supabase Postgres** with `pgvector` extension             |
| Vector Index     | **HNSW** (cosine distance, 1536 dims)                       |
| Embeddings       | OpenAI `text-embedding-3-small`                             |
| LLM              | Google **Gemini 2.5 Flash** (via Lovable AI Gateway)        |
| Transcripts      | `youtube-transcript`                                        |
| Auth             | Supabase Auth (publishable + service role separation)       |
| Server Logic     | TanStack `createServerFn` (typed RPC, edge-compatible)      |
| Markdown         | `react-markdown` for chat rendering                         |

---

## 📁 Folder Structure

```
.
├── src/
│   ├── routes/
│   │   ├── __root.tsx              # Root layout, providers, error boundary
│   │   ├── index.tsx               # Landing page + URL input + processing dashboard
│   │   └── video.$id.tsx           # Per-video chat interface
│   ├── lib/
│   │   ├── video.functions.ts      # processVideo: full ingestion pipeline (RPC)
│   │   ├── chat.functions.ts       # askQuestion: RAG retrieval + Gemini answer
│   │   └── youtube.server.ts       # Transcript extraction (server-only)
│   ├── integrations/supabase/
│   │   ├── client.ts               # Browser client (publishable key)
│   │   ├── client.server.ts        # Admin client (service role, server-only)
│   │   ├── auth-middleware.ts      # requireSupabaseAuth for protected RPCs
│   │   ├── auth-attacher.ts        # Attaches bearer token to serverFn calls
│   │   └── types.ts                # Auto-generated DB types
│   ├── components/ui/              # shadcn/ui primitives
│   ├── styles.css                  # Tailwind v4 + design tokens (oklch)
│   ├── router.tsx                  # Router setup (QueryClient in context)
│   ├── start.ts                    # Start instance (middleware registration)
│   └── server.ts                   # Edge worker entry with error capture
├── supabase/
│   ├── config.toml                 # Local Supabase config
│   └── migrations/                 # SQL migrations (schema + RLS + RPC)
├── package.json
├── vite.config.ts
└── README.md
```

---

## 🗄️ Database Schema

Three tables, all protected by RLS:

### `videos`
Stores metadata, full transcript, AI-generated summary, and processing status.

| Column        | Type        | Notes                                |
| ------------- | ----------- | ------------------------------------ |
| `id`          | uuid PK     |                                      |
| `youtube_url` | text        | Original input URL                   |
| `video_id`    | text        | Parsed YouTube ID                    |
| `title`       | text        | Fetched from YouTube                 |
| `transcript`  | text        | Full concatenated transcript         |
| `summary`     | text        | Gemini-generated structured summary  |
| `status`      | text        | `pending`/`processing`/`ready`/`error` |
| `created_at`  | timestamptz |                                      |

### `video_chunks`
Stores each chunk with its embedding for similarity search.

| Column       | Type           | Notes                                  |
| ------------ | -------------- | -------------------------------------- |
| `id`         | uuid PK        |                                        |
| `video_id`   | uuid FK        | references `videos(id)` on delete cascade |
| `content`    | text           | Chunk text                             |
| `start_time` | numeric        | Seconds offset in the original video   |
| `embedding`  | vector(1536)   | OpenAI embedding                       |

**Index:** `HNSW (embedding vector_cosine_ops)` for sub-millisecond retrieval.

### `chat_messages`
Conversation history with source references.

| Column     | Type        | Notes                              |
| ---------- | ----------- | ---------------------------------- |
| `id`       | uuid PK     |                                    |
| `video_id` | uuid FK     |                                    |
| `role`     | text        | `user` or `assistant`              |
| `content`  | text        | Message body (markdown)            |
| `sources`  | jsonb       | Array of `{content, start_time}`   |

### `match_video_chunks` RPC
```sql
SELECT content, start_time,
       1 - (embedding <=> query_embedding) AS similarity
FROM video_chunks
WHERE video_id = match_video_id
ORDER BY embedding <=> query_embedding
LIMIT 5;
```

---

## 🔄 RAG Pipeline (Detailed)

### Ingestion (`processVideo` server function)
1. **Parse** the YouTube URL → extract video ID.
2. **Fetch transcript** via `youtube-transcript` (timestamped segments).
3. **Chunk** the transcript into ~1000-char windows with 200-char overlap, preserving the start timestamp of the first segment in each window.
4. **Embed** each chunk in batches using OpenAI's `text-embedding-3-small` (1536 dimensions).
5. **Insert** chunks + embeddings into `video_chunks`.
6. **Summarize** the full transcript with Gemini 2.5 Flash → store on the `videos` row.
7. **Update status** to `ready`.

### Question Answering (`askQuestion` server function)
1. **Embed the user question** with the same embedding model.
2. **Retrieve top-5 chunks** via the `match_video_chunks` RPC (cosine similarity).
3. **Construct prompt** including: system instructions (“answer only from context”), retrieved chunks with timestamps, and the question.
4. **Generate answer** with Gemini 2.5 Flash.
5. **Persist** both user + assistant messages, including the source chunks used.
6. **Return** the answer plus source references for UI display.

The model is strictly instructed to refuse questions that can't be answered from the retrieved context — preventing hallucinations.

---

## 🖥️ User Interface

### Landing Page (`/`)
- Hero with paste-URL input.
- Animated pipeline status card showing each stage in real time.
- Navigates to `/video/{id}` once `status = ready`.

### Video Chat (`/video/$id`)
- **Left panel:** AI-generated summary, video metadata, embedded YouTube player.
- **Right panel:** Chat interface with:
  - Markdown rendering (code blocks, lists, emphasis)
  - Expandable “Sources” section per answer
  - Timestamp links that jump to that moment in the video

All styling uses semantic design tokens defined in `src/styles.css` (oklch-based palette, dark-first).

---

## 🚀 Setup Instructions

### Prerequisites
- Node 20+ and [Bun](https://bun.sh)
- A Supabase project with `pgvector` enabled
- Access to an LLM gateway (Lovable AI Gateway, or supply OpenAI + Gemini keys)

### 1. Install dependencies
```bash
bun install
```

### 2. Configure environment
Create a `.env` file (the integration auto-generates `VITE_SUPABASE_*` keys):

```env
VITE_SUPABASE_URL=https://<project>.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=<anon-key>
SUPABASE_SERVICE_ROLE_KEY=<service-role-key>
LOVABLE_API_KEY=<provisioned-by-platform>
```

> 🔐 `LOVABLE_API_KEY` and `SUPABASE_SERVICE_ROLE_KEY` are server-only. Never expose them with a `VITE_` prefix.

### 3. Apply database migrations
Migrations under `supabase/migrations/` create:
- `vector` extension
- `videos`, `video_chunks`, `chat_messages` tables
- HNSW index
- `match_video_chunks` RPC
- RLS policies + GRANTs

Apply with `supabase db push` or via the Lovable Cloud integration (automatic).

### 4. Run the dev server
```bash
bun run dev
```

App is live at `http://localhost:8080`.

### 5. Build for production
```bash
bun run build
```

Deploys as an edge worker (Cloudflare-compatible).

---

## ⚠️ Limitations

- **Captions required.** Videos with auto-captions disabled (`YoutubeTranscriptDisabledError`) cannot be processed.
- **Language.** Best results with English transcripts; Gemini handles multilingual input but retrieval quality depends on embedding coverage.
- **Long videos** (>2 hours) take longer to embed; the pipeline batches but is bounded by embedding API rate limits.

---

## 🔐 Security Notes

- Service role key never reaches the browser bundle (enforced via `*.server.ts` import-graph boundary).
- All public tables have RLS enabled with explicit `GRANT` statements.
- Server functions use `requireSupabaseAuth` middleware where user context is required.
- Webhook-style routes (if added) live under `/api/public/*` and must verify signatures.

---

## 📦 Key Dependencies

```json
{
  "@tanstack/react-start": "^1.x",
  "@tanstack/react-router": "^1.x",
  "@tanstack/react-query": "^5.x",
  "@supabase/supabase-js": "^2.x",
  "youtube-transcript": "^1.x",
  "react-markdown": "^9.x",
  "tailwindcss": "^4.x",
  "zod": "^3.x"
}
```

---

## 📜 License

MIT — build, remix, ship.

---

**Made with ❤️ using Lovable.**
