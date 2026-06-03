import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { callGemini, formatTime, generateEmbeddings } from "./youtube.server";

export const askQuestion = createServerFn({ method: "POST" })
  .inputValidator((input: { videoId: string; question: string }) =>
    z.object({
      videoId: z.string().uuid(),
      question: z.string().min(1).max(2000),
    }).parse(input),
  )
  .handler(async ({ data }) => {
    // Store user message
    await supabaseAdmin.from("chat_messages").insert({
      video_id: data.videoId,
      role: "user",
      content: data.question,
    });

    // Embed question
    const [qEmbedding] = await generateEmbeddings([data.question]);

    // Retrieve top-K chunks
    const { data: matches, error } = await supabaseAdmin.rpc("match_video_chunks", {
      query_embedding: qEmbedding as any,
      match_video_id: data.videoId,
      match_count: 5,
    });
    if (error) throw new Error(`Retrieval failed: ${error.message}`);

    const chunks = matches ?? [];
    const context = chunks
      .map(
        (c: any, i: number) =>
          `[Source ${i + 1} | ${formatTime(c.start_time)} - ${formatTime(c.end_time)}]\n${c.content}`,
      )
      .join("\n\n");

    const system = `You are a helpful assistant that answers questions about a YouTube video using ONLY the provided transcript excerpts.

Rules:
- Answer using only information present in the transcript excerpts below.
- If the information is not present, respond exactly: "I could not find that information in the video transcript."
- Be clear, concise, and use markdown formatting (lists, bold) where helpful.
- Do not fabricate facts or invent timestamps.`;

    const user = `Transcript excerpts:\n\n${context}\n\n---\nUser question: ${data.question}`;

    const answer = await callGemini({ system, user });

    const sources = chunks.map((c: any, i: number) => ({
      index: i + 1,
      chunkIndex: c.chunk_index,
      startTime: c.start_time,
      endTime: c.end_time,
      timeLabel: `${formatTime(c.start_time)} - ${formatTime(c.end_time)}`,
      content: c.content,
      similarity: c.similarity,
    }));

    const { data: stored } = await supabaseAdmin
      .from("chat_messages")
      .insert({
        video_id: data.videoId,
        role: "assistant",
        content: answer,
        sources: sources as any,
      })
      .select("id, role, content, sources, created_at")
      .single();

    return { answer, sources, message: stored };
  });
