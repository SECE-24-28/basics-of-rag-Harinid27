import { YoutubeTranscript } from "youtube-transcript";

const LOVABLE_AI_URL = "https://ai.gateway.lovable.dev/v1";

export function extractVideoId(url: string): string | null {
  const patterns = [
    /(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/embed\/|youtube\.com\/v\/)([a-zA-Z0-9_-]{11})/,
    /^([a-zA-Z0-9_-]{11})$/,
  ];
  for (const p of patterns) {
    const m = url.match(p);
    if (m) return m[1];
  }
  return null;
}

export interface TranscriptSegment {
  text: string;
  offset: number; // ms or seconds depending on lib version
  duration: number;
}

export async function fetchTranscript(videoId: string): Promise<TranscriptSegment[]> {
  const items = await YoutubeTranscript.fetchTranscript(videoId);
  // youtube-transcript returns offset in seconds for some versions, ms for others.
  // Normalize to seconds.
  return items.map((it: any) => {
    let offset = Number(it.offset) || 0;
    let duration = Number(it.duration) || 0;
    if (offset > 100000) {
      // looks like ms
      offset = offset / 1000;
      duration = duration / 1000;
    }
    return {
      text: String(it.text || "").replace(/&amp;/g, "&").replace(/&#39;/g, "'").replace(/&quot;/g, '"'),
      offset,
      duration,
    };
  });
}

export interface Chunk {
  index: number;
  content: string;
  startTime: number;
  endTime: number;
}

const CHUNK_SIZE = 1000;
const CHUNK_OVERLAP = 200;

export function chunkSegments(segs: TranscriptSegment[]): Chunk[] {
  // Build a flat string with offset map.
  const parts: { text: string; start: number; end: number }[] = segs.map((s) => ({
    text: s.text,
    start: s.offset,
    end: s.offset + s.duration,
  }));

  // Each "char" in joined string maps to a segment index for timing lookup
  const joined: string[] = [];
  const charSegIdx: number[] = [];
  parts.forEach((p, idx) => {
    const piece = (joined.length ? " " : "") + p.text;
    for (let i = 0; i < piece.length; i++) {
      joined.push(piece[i]);
      charSegIdx.push(idx);
    }
  });
  const fullText = joined.join("");
  if (!fullText.trim()) return [];

  const chunks: Chunk[] = [];
  let start = 0;
  let chunkIdx = 0;
  while (start < fullText.length) {
    const end = Math.min(start + CHUNK_SIZE, fullText.length);
    const content = fullText.slice(start, end).trim();
    if (content) {
      const segStart = parts[charSegIdx[start] ?? 0]?.start ?? 0;
      const segEnd = parts[charSegIdx[end - 1] ?? parts.length - 1]?.end ?? segStart;
      chunks.push({ index: chunkIdx++, content, startTime: segStart, endTime: segEnd });
    }
    if (end >= fullText.length) break;
    start = end - CHUNK_OVERLAP;
  }
  return chunks;
}

export async function generateEmbeddings(texts: string[]): Promise<number[][]> {
  const apiKey = process.env.LOVABLE_API_KEY;
  if (!apiKey) throw new Error("LOVABLE_API_KEY not configured");

  // Process in batches to keep payload small
  const out: number[][] = [];
  const BATCH = 32;
  for (let i = 0; i < texts.length; i += BATCH) {
    const batch = texts.slice(i, i + BATCH);
    const res = await fetch(`${LOVABLE_AI_URL}/embeddings`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "openai/text-embedding-3-small",
        input: batch,
      }),
    });
    if (!res.ok) {
      const t = await res.text();
      throw new Error(`Embedding API error ${res.status}: ${t}`);
    }
    const data = await res.json();
    for (const d of data.data) out.push(d.embedding);
  }
  return out;
}

export async function callGemini(opts: {
  system: string;
  user: string;
  json?: boolean;
}): Promise<string> {
  const apiKey = process.env.LOVABLE_API_KEY;
  if (!apiKey) throw new Error("LOVABLE_API_KEY not configured");

  const body: any = {
    model: "google/gemini-2.5-flash",
    messages: [
      { role: "system", content: opts.system },
      { role: "user", content: opts.user },
    ],
  };
  if (opts.json) body.response_format = { type: "json_object" };

  const res = await fetch(`${LOVABLE_AI_URL}/chat/completions`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const t = await res.text();
    if (res.status === 429) throw new Error("Rate limit exceeded. Please try again shortly.");
    if (res.status === 402) throw new Error("AI credits exhausted. Please add credits to your workspace.");
    throw new Error(`AI gateway error ${res.status}: ${t}`);
  }
  const data = await res.json();
  return data.choices?.[0]?.message?.content ?? "";
}

export async function fetchVideoTitle(videoId: string): Promise<{ title: string; thumbnail: string }> {
  try {
    const res = await fetch(`https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${videoId}&format=json`);
    if (res.ok) {
      const data = await res.json();
      return {
        title: data.title || `YouTube Video ${videoId}`,
        thumbnail: data.thumbnail_url || `https://img.youtube.com/vi/${videoId}/hqdefault.jpg`,
      };
    }
  } catch {
    // ignore
  }
  return {
    title: `YouTube Video ${videoId}`,
    thumbnail: `https://img.youtube.com/vi/${videoId}/hqdefault.jpg`,
  };
}

export function formatTime(seconds: number): string {
  const s = Math.floor(seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
  return `${m}:${String(sec).padStart(2, "0")}`;
}
