import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import {
  callGemini,
  chunkSegments,
  extractVideoId,
  fetchTranscript,
  fetchVideoTitle,
  generateEmbeddings,
} from "./youtube.server";

export const processVideo = createServerFn({ method: "POST" })
  .inputValidator((input: { url: string }) => z.object({ url: z.string().min(5) }).parse(input))
  .handler(async ({ data }) => {
    const videoId = extractVideoId(data.url);
    if (!videoId) {
      throw new Error("Could not extract a valid YouTube video ID from the URL.");
    }

    // Check if already processed
    const { data: existing } = await supabaseAdmin
      .from("videos")
      .select("id, status")
      .eq("video_id", videoId)
      .maybeSingle();

    if (existing && existing.status === "ready") {
      return { id: existing.id, videoId, cached: true };
    }

    // Create or reset row
    const meta = await fetchVideoTitle(videoId);
    let rowId: string;
    if (existing) {
      rowId = existing.id;
      await supabaseAdmin.from("videos").update({ status: "processing", error: null }).eq("id", rowId);
      await supabaseAdmin.from("video_chunks").delete().eq("video_id", rowId);
    } else {
      const { data: inserted, error } = await supabaseAdmin
        .from("videos")
        .insert({
          video_id: videoId,
          url: data.url,
          title: meta.title,
          thumbnail: meta.thumbnail,
          status: "processing",
        })
        .select("id")
        .single();
      if (error) throw new Error(`Failed to create video row: ${error.message}`);
      rowId = inserted.id;
    }

    try {
      // 1. Fetch transcript
      const segments = await fetchTranscript(videoId);
      if (!segments.length) throw new Error("No transcript available for this video.");
      const fullText = segments.map((s) => s.text).join(" ");

      // 2. Chunk
      const chunks = chunkSegments(segments);

      // 3. Embed
      const embeddings = await generateEmbeddings(chunks.map((c) => c.content));

      // 4. Store chunks
      const rows = chunks.map((c, i) => ({
        video_id: rowId,
        chunk_index: c.index,
        content: c.content,
        start_time: c.startTime,
        end_time: c.endTime,
        embedding: embeddings[i] as any,
      }));
      // Batch inserts
      const BATCH = 50;
      for (let i = 0; i < rows.length; i += BATCH) {
        const { error } = await supabaseAdmin.from("video_chunks").insert(rows.slice(i, i + BATCH));
        if (error) throw new Error(`Failed to store chunks: ${error.message}`);
      }

      // 5. Generate summary
      const summaryPrompt = `You will receive a YouTube video transcript. Produce a JSON object with these fields:
- "short": A 1-2 sentence summary
- "long": A detailed 4-6 sentence summary
- "concepts": An array of 4-8 key concepts/topics covered (short strings)

Transcript:
"""
${fullText.slice(0, 30000)}
"""

Return ONLY valid JSON.`;

      const summaryRaw = await callGemini({
        system: "You are an expert at summarizing educational video content. Always respond with valid JSON.",
        user: summaryPrompt,
        json: true,
      });

      let summary = { short: "", long: "", concepts: [] as string[] };
      try {
        const parsed = JSON.parse(summaryRaw);
        summary = {
          short: String(parsed.short || ""),
          long: String(parsed.long || ""),
          concepts: Array.isArray(parsed.concepts) ? parsed.concepts.map(String) : [],
        };
      } catch {
        summary.long = summaryRaw.slice(0, 1000);
      }

      await supabaseAdmin
        .from("videos")
        .update({
          transcript: fullText,
          summary_short: summary.short,
          summary_long: summary.long,
          key_concepts: summary.concepts,
          status: "ready",
        })
        .eq("id", rowId);

      return { id: rowId, videoId, cached: false };
    } catch (err: any) {
      console.error("processVideo failed:", err);
      await supabaseAdmin
        .from("videos")
        .update({ status: "error", error: err?.message || "Unknown error" })
        .eq("id", rowId);
      throw new Error(err?.message || "Failed to process video");
    }
  });

export const getVideo = createServerFn({ method: "POST" })
  .inputValidator((input: { id: string }) => z.object({ id: z.string().uuid() }).parse(input))
  .handler(async ({ data }) => {
    const { data: video, error } = await supabaseAdmin
      .from("videos")
      .select("*")
      .eq("id", data.id)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!video) throw new Error("Video not found");

    const { data: messages } = await supabaseAdmin
      .from("chat_messages")
      .select("id, role, content, sources, created_at")
      .eq("video_id", data.id)
      .order("created_at", { ascending: true });

    return { video, messages: messages ?? [] };
  });
