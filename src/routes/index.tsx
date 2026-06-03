import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { Youtube, Sparkles, Brain, MessageSquare, Loader2, ArrowRight } from "lucide-react";
import { processVideo } from "@/lib/video.functions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "YouTube Course Chatbot — Chat with any YouTube video" },
      {
        name: "description",
        content: "Paste a YouTube URL and chat with the video using AI-powered Retrieval-Augmented Generation.",
      },
      { property: "og:title", content: "YouTube Course Chatbot" },
      { property: "og:description", content: "Turn any YouTube video into a chatbot using RAG and AI." },
    ],
  }),
  component: Home,
});

const STAGES = [
  "Fetching transcript",
  "Creating embeddings",
  "Building knowledge base",
  "Generating summary",
];

function Home() {
  const navigate = useNavigate();
  const process = useServerFn(processVideo);
  const [url, setUrl] = useState("");
  const [loading, setLoading] = useState(false);
  const [stage, setStage] = useState(0);

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!url.trim() || loading) return;
    setLoading(true);
    setStage(0);

    // Cycle visual stages while waiting
    const stageTimer = setInterval(() => {
      setStage((s) => Math.min(s + 1, STAGES.length - 1));
    }, 2500);

    try {
      const result = await process({ data: { url: url.trim() } });
      clearInterval(stageTimer);
      navigate({ to: "/video/$id", params: { id: result.id } });
    } catch (err: any) {
      clearInterval(stageTimer);
      setLoading(false);
      toast.error(err?.message || "Failed to process video");
    }
  };

  return (
    <main className="min-h-screen flex flex-col items-center justify-center px-4 py-16 relative overflow-hidden">
      <div className="absolute inset-0 pointer-events-none" style={{ background: "var(--gradient-glow)", opacity: 0.4 }} />
      <div className="relative z-10 w-full max-w-3xl space-y-12">
        <div className="text-center space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-700">
          <div className="inline-flex items-center gap-2 glass rounded-full px-4 py-1.5 text-sm text-muted-foreground">
            <Sparkles className="size-3.5 text-primary" />
            <span>Powered by RAG + Gemini</span>
          </div>
          <h1 className="text-5xl md:text-7xl font-bold tracking-tight">
            Chat with any <span className="gradient-text">YouTube</span> video
          </h1>
          <p className="text-lg text-muted-foreground max-w-xl mx-auto">
            Paste a YouTube URL, and we'll turn the transcript into an interactive knowledge base you can ask anything.
          </p>
        </div>

        <form
          onSubmit={onSubmit}
          className="glass rounded-2xl p-2 flex flex-col sm:flex-row gap-2 shadow-[var(--shadow-card)] animate-in fade-in slide-in-from-bottom-6 duration-700 delay-150"
        >
          <div className="flex items-center gap-3 flex-1 px-4">
            <Youtube className="size-5 text-primary shrink-0" />
            <Input
              type="url"
              required
              placeholder="https://youtube.com/watch?v=..."
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              disabled={loading}
              className="border-0 bg-transparent shadow-none focus-visible:ring-0 px-0 text-base h-12"
            />
          </div>
          <Button
            type="submit"
            disabled={loading}
            size="lg"
            className="h-12 px-6 rounded-xl text-base font-medium"
            style={{ background: "var(--gradient-primary)", color: "var(--primary-foreground)" }}
          >
            {loading ? (
              <>
                <Loader2 className="size-4 animate-spin" />
                Processing
              </>
            ) : (
              <>
                Process Video
                <ArrowRight className="size-4" />
              </>
            )}
          </Button>
        </form>

        {loading && (
          <div className="glass rounded-2xl p-6 space-y-3 animate-in fade-in duration-300">
            {STAGES.map((label, i) => (
              <div key={label} className="flex items-center gap-3 text-sm">
                {i < stage ? (
                  <div className="size-5 rounded-full bg-primary/20 flex items-center justify-center">
                    <div className="size-2 rounded-full bg-primary" />
                  </div>
                ) : i === stage ? (
                  <Loader2 className="size-5 animate-spin text-primary" />
                ) : (
                  <div className="size-5 rounded-full border border-border" />
                )}
                <span className={i <= stage ? "text-foreground" : "text-muted-foreground"}>{label}</span>
              </div>
            ))}
          </div>
        )}

        {!loading && (
          <div className="grid sm:grid-cols-3 gap-4 animate-in fade-in slide-in-from-bottom-8 duration-700 delay-300">
            <Feature icon={<Brain className="size-5" />} title="Smart Summary" desc="Short & detailed summaries plus key concepts." />
            <Feature icon={<MessageSquare className="size-5" />} title="Chat Naturally" desc="Ask anything — answers grounded in the video." />
            <Feature icon={<Sparkles className="size-5" />} title="With Sources" desc="Every answer cites the exact transcript moment." />
          </div>
        )}
      </div>
    </main>
  );
}

function Feature({ icon, title, desc }: { icon: React.ReactNode; title: string; desc: string }) {
  return (
    <div className="glass rounded-xl p-5 space-y-2">
      <div className="size-9 rounded-lg flex items-center justify-center text-primary" style={{ background: "oklch(0.28 0.05 295 / 0.5)" }}>
        {icon}
      </div>
      <div className="font-semibold">{title}</div>
      <div className="text-sm text-muted-foreground">{desc}</div>
    </div>
  );
}
