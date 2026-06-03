import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import { ArrowLeft, Loader2, Send, Sparkles, Youtube, Clock, BookOpen, ChevronDown, ChevronUp } from "lucide-react";
import { getVideo } from "@/lib/video.functions";
import { askQuestion } from "@/lib/chat.functions";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";

export const Route = createFileRoute("/video/$id")({
  head: () => ({
    meta: [
      { title: "Chat — YouTube Course Chatbot" },
      { name: "description", content: "Chat with your YouTube video using AI." },
    ],
  }),
  component: VideoChat,
});

interface Message {
  id?: string;
  role: "user" | "assistant";
  content: string;
  sources?: any[];
}

function VideoChat() {
  const { id } = Route.useParams();
  const queryClient = useQueryClient();
  const fetchVideo = useServerFn(getVideo);
  const ask = useServerFn(askQuestion);

  const { data, isLoading } = useQuery({
    queryKey: ["video", id],
    queryFn: () => fetchVideo({ data: { id } }),
  });

  const [input, setInput] = useState("");
  const [pending, setPending] = useState(false);
  const [optimistic, setOptimistic] = useState<Message[]>([]);
  const scrollRef = useRef<HTMLDivElement>(null);

  const messages: Message[] = [
    ...((data?.messages ?? []) as Message[]),
    ...optimistic,
  ];

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [messages.length, pending]);

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = input.trim();
    if (!q || pending) return;
    setInput("");
    setOptimistic((m) => [...m, { role: "user", content: q }]);
    setPending(true);
    try {
      await ask({ data: { videoId: id, question: q } });
      setOptimistic([]);
      await queryClient.invalidateQueries({ queryKey: ["video", id] });
    } catch (err: any) {
      toast.error(err?.message || "Failed to get answer");
      setOptimistic((m) => m.slice(0, -1));
    } finally {
      setPending(false);
    }
  };

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <Loader2 className="size-8 animate-spin text-primary" />
      </div>
    );
  }
  if (!data) return null;

  const v = data.video;
  const concepts: string[] = Array.isArray(v.key_concepts) ? (v.key_concepts as unknown as string[]) : [];
  const suggestions = [
    "Give me a summary of this video",
    "What are the key takeaways?",
    "Explain the main concept simply",
    "What examples were given?",
  ];

  return (
    <div className="min-h-screen flex flex-col lg:flex-row">
      {/* Sidebar */}
      <aside className="lg:w-96 lg:h-screen lg:sticky lg:top-0 border-b lg:border-b-0 lg:border-r border-border bg-sidebar overflow-y-auto">
        <div className="p-6 space-y-6">
          <Link to="/" className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground transition-colors">
            <ArrowLeft className="size-4" />
            New video
          </Link>

          {v.thumbnail && (
            <a href={v.url} target="_blank" rel="noreferrer" className="block relative rounded-xl overflow-hidden group">
              <img src={v.thumbnail} alt={v.title || ""} className="w-full aspect-video object-cover" />
              <div className="absolute inset-0 bg-gradient-to-t from-black/60 to-transparent" />
              <div className="absolute bottom-2 right-2 bg-black/70 text-white text-xs px-2 py-1 rounded flex items-center gap-1">
                <Youtube className="size-3" /> Watch
              </div>
            </a>
          )}

          <div>
            <h2 className="font-semibold leading-snug line-clamp-3">{v.title}</h2>
          </div>

          {v.summary_short && (
            <Section icon={<Sparkles className="size-4" />} title="Summary">
              <p className="text-sm text-muted-foreground leading-relaxed">{v.summary_short}</p>
            </Section>
          )}

          {v.summary_long && (
            <Section icon={<BookOpen className="size-4" />} title="Detailed Summary" collapsible>
              <p className="text-sm text-muted-foreground leading-relaxed whitespace-pre-wrap">{v.summary_long}</p>
            </Section>
          )}

          {concepts.length > 0 && (
            <Section icon={<Sparkles className="size-4" />} title="Key Concepts">
              <div className="flex flex-wrap gap-1.5">
                {concepts.map((c, i) => (
                  <span key={i} className="text-xs px-2.5 py-1 rounded-full bg-accent text-accent-foreground border border-border">
                    {c}
                  </span>
                ))}
              </div>
            </Section>
          )}
        </div>
      </aside>

      {/* Chat area */}
      <main className="flex-1 flex flex-col lg:h-screen">
        <div ref={scrollRef} className="flex-1 overflow-y-auto px-4 py-8 lg:px-10">
          <div className="max-w-3xl mx-auto space-y-6">
            {messages.length === 0 && (
              <div className="text-center space-y-6 pt-8">
                <div className="inline-flex items-center justify-center size-14 rounded-2xl glass">
                  <Sparkles className="size-6 text-primary" />
                </div>
                <div>
                  <h3 className="text-2xl font-semibold">Ask anything about this video</h3>
                  <p className="text-muted-foreground mt-1">Answers are grounded in the transcript with timestamps.</p>
                </div>
                <div className="grid sm:grid-cols-2 gap-2 max-w-xl mx-auto">
                  {suggestions.map((s) => (
                    <button
                      key={s}
                      onClick={() => setInput(s)}
                      className="text-left text-sm glass rounded-xl px-4 py-3 hover:border-primary/50 transition-colors"
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {messages.map((m, i) => (
              <MessageBubble key={m.id ?? i} message={m} />
            ))}

            {pending && (
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="size-4 animate-spin" />
                Searching transcript & generating answer...
              </div>
            )}
          </div>
        </div>

        <form onSubmit={send} className="border-t border-border bg-background/80 backdrop-blur-md px-4 py-4 lg:px-10">
          <div className="max-w-3xl mx-auto flex gap-2 items-end">
            <Textarea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  send(e as any);
                }
              }}
              placeholder="Ask about the video..."
              disabled={pending}
              rows={1}
              className="resize-none min-h-[48px] max-h-40 bg-input"
            />
            <Button
              type="submit"
              disabled={pending || !input.trim()}
              size="lg"
              className="h-12 rounded-xl"
              style={{ background: "var(--gradient-primary)", color: "var(--primary-foreground)" }}
            >
              <Send className="size-4" />
            </Button>
          </div>
        </form>
      </main>
    </div>
  );
}

function Section({
  icon,
  title,
  children,
  collapsible = false,
}: {
  icon: React.ReactNode;
  title: string;
  children: React.ReactNode;
  collapsible?: boolean;
}) {
  const [open, setOpen] = useState(!collapsible);
  return (
    <div className="space-y-2">
      <button
        type="button"
        onClick={() => collapsible && setOpen((o) => !o)}
        className={`flex items-center gap-2 w-full text-xs font-semibold uppercase tracking-wider text-muted-foreground ${collapsible ? "cursor-pointer hover:text-foreground" : "cursor-default"}`}
      >
        {icon}
        <span className="flex-1 text-left">{title}</span>
        {collapsible && (open ? <ChevronUp className="size-3" /> : <ChevronDown className="size-3" />)}
      </button>
      {open && children}
    </div>
  );
}

function MessageBubble({ message }: { message: Message }) {
  const [showSources, setShowSources] = useState(false);
  const isUser = message.role === "user";
  return (
    <div className={`flex ${isUser ? "justify-end" : "justify-start"}`}>
      <div className={`max-w-[85%] ${isUser ? "" : "w-full"}`}>
        <div
          className={
            isUser
              ? "rounded-2xl rounded-tr-sm px-4 py-3 text-sm"
              : "glass rounded-2xl rounded-tl-sm px-5 py-4 text-sm"
          }
          style={isUser ? { background: "var(--gradient-primary)", color: "var(--primary-foreground)" } : undefined}
        >
          {isUser ? (
            <div className="whitespace-pre-wrap">{message.content}</div>
          ) : (
            <div className="prose prose-sm prose-invert max-w-none prose-p:my-2 prose-headings:my-3">
              <ReactMarkdown>{message.content}</ReactMarkdown>
            </div>
          )}
        </div>

        {!isUser && message.sources && message.sources.length > 0 && (
          <div className="mt-2 ml-2">
            <button
              onClick={() => setShowSources((s) => !s)}
              className="text-xs text-muted-foreground hover:text-foreground inline-flex items-center gap-1.5 transition-colors"
            >
              <Clock className="size-3" />
              {message.sources.length} sources
              {showSources ? <ChevronUp className="size-3" /> : <ChevronDown className="size-3" />}
            </button>
            {showSources && (
              <div className="mt-2 space-y-2">
                {message.sources.map((s: any) => (
                  <div key={s.index} className="text-xs glass rounded-lg p-3 space-y-1">
                    <div className="flex items-center gap-2 text-primary font-medium">
                      <Clock className="size-3" />
                      Source {s.index} · {s.timeLabel}
                    </div>
                    <div className="text-muted-foreground line-clamp-3">{s.content}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
