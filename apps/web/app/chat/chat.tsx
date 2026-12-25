"use client";

import { useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { BookOpen, Bot, ChevronDown, SendHorizontal, User, Wrench } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { StateMessage } from "@/components/data-state";
import { cn } from "@/lib/utils";
import { fetchChatStatus, streamChat, type ChatMessage, type ChatSource } from "@/lib/chat";

type ToolEvent = {
    id: string;
    name: string;
    arguments: unknown;
    result?: string;
    isError?: boolean;
};

type UiMessage = {
    id: number;
    role: "user" | "assistant";
    text: string;
    tools: ToolEvent[];
    sources?: ChatSource[];
    pending?: boolean;
    error?: string;
};

const suggestions = [
    "Who led the most laps last race?",
    "Compare pace between two drivers",
    "Explain tyre degradation",
];

const intro: UiMessage = {
    id: 0,
    role: "assistant",
    text: "Hi! I'm your F1 assistant. Ask me about the season, a race or a driver.",
    tools: [],
};

export function Chat({ engineUrl }: { engineUrl: string }) {
    const [messages, setMessages] = useState<UiMessage[]>([intro]);
    const [draft, setDraft] = useState("");
    const [busy, setBusy] = useState(false);
    const [unavailable, setUnavailable] = useState<string | null>(null);
    const historyRef = useRef<ChatMessage[]>([]);
    const endRef = useRef<HTMLDivElement>(null);
    const nextId = useRef(1);

    useEffect(() => {
        endRef.current?.scrollIntoView({ block: "end" });
    }, [messages]);

    useEffect(() => {
        const controller = new AbortController();
        fetchChatStatus(engineUrl, controller.signal).then((result) => {
            if (controller.signal.aborted) return;
            if (!result.ok) setUnavailable(result.message);
            else if (!result.status.model_available)
                setUnavailable(`Model "${result.status.model}" is not pulled in Ollama yet.`);
        });
        return () => controller.abort();
    }, [engineUrl]);

    async function send(text: string) {
        const value = text.trim();
        if (!value || busy) return;
        setDraft("");
        setBusy(true);

        historyRef.current = [...historyRef.current, { role: "user", content: value }];
        const userId = nextId.current++;
        const assistantId = nextId.current++;
        setMessages((prev) => [
            ...prev,
            { id: userId, role: "user", text: value, tools: [] },
            { id: assistantId, role: "assistant", text: "", tools: [], pending: true },
        ]);

        function update(patch: Partial<UiMessage>) {
            setMessages((prev) => prev.map((m) => (m.id === assistantId ? { ...m, ...patch } : m)));
        }
        function updateTool(toolId: string, patch: Partial<ToolEvent>) {
            setMessages((prev) =>
                prev.map((m) =>
                    m.id !== assistantId
                        ? m
                        : {
                              ...m,
                              tools: m.tools.map((t) => (t.id === toolId ? { ...t, ...patch } : t)),
                          },
                ),
            );
        }

        let answer = "";
        for await (const event of streamChat(historyRef.current, { engineUrl })) {
            switch (event.type) {
                case "token":
                    answer += event.content;
                    update({ text: answer });
                    break;
                case "sources":
                    update({ sources: event.sources });
                    break;
                case "tool_call":
                    setMessages((prev) =>
                        prev.map((m) =>
                            m.id !== assistantId
                                ? m
                                : {
                                      ...m,
                                      tools: [
                                          ...m.tools,
                                          {
                                              id: event.id,
                                              name: event.name,
                                              arguments: event.arguments,
                                          },
                                      ],
                                  },
                        ),
                    );
                    break;
                case "tool_result":
                    updateTool(event.id, { result: event.content, isError: event.isError });
                    break;
                case "error":
                    update({ pending: false, error: event.message });
                    setBusy(false);
                    return;
                case "done":
                    historyRef.current = [
                        ...historyRef.current,
                        { role: "assistant", content: answer },
                    ];
                    update({ pending: false });
                    setBusy(false);
                    return;
                case "thinking":
                    break;
            }
        }
        update({ pending: false });
        setBusy(false);
    }

    return (
        <Card className="flex h-[calc(100dvh-14rem)] min-h-[24rem] flex-col overflow-hidden">
            {unavailable && (
                <div className="border-b p-4">
                    <StateMessage tone="unavailable" title="Assistant unavailable" bare>
                        {unavailable}
                    </StateMessage>
                </div>
            )}
            <div
                role="log"
                aria-live="polite"
                aria-label="Conversation"
                className="flex-1 space-y-4 overflow-y-auto p-5"
            >
                {messages.map((m) => (
                    <div
                        key={m.id}
                        className={cn(
                            "flex items-start gap-3",
                            m.role === "user" && "flex-row-reverse",
                        )}
                    >
                        <span
                            aria-hidden="true"
                            className={cn(
                                "flex h-8 w-8 shrink-0 items-center justify-center rounded-md border",
                                m.role === "user"
                                    ? "bg-accent text-accent-foreground"
                                    : "bg-muted text-muted-foreground",
                            )}
                        >
                            {m.role === "user" ? (
                                <User className="h-4 w-4" />
                            ) : (
                                <Bot className="h-4 w-4" />
                            )}
                        </span>
                        <div
                            className={cn(
                                "max-w-[80%] space-y-2",
                                m.role === "user" && "items-end",
                            )}
                        >
                            {m.tools.map((t) => (
                                <ToolChip key={t.id} tool={t} />
                            ))}
                            {(m.text || m.pending) && (
                                <div
                                    className={cn(
                                        "rounded-lg border px-3 py-2 text-sm",
                                        m.role === "user"
                                            ? "whitespace-pre-wrap border-transparent bg-accent-soft text-accent-soft-foreground"
                                            : "bg-muted text-foreground [&_a]:underline [&_ol]:list-decimal [&_ol]:pl-5 [&_p+p]:mt-2 [&_table]:my-2 [&_table]:text-xs [&_td]:border [&_td]:px-2 [&_td]:py-1 [&_th]:border [&_th]:px-2 [&_th]:py-1 [&_ul]:list-disc [&_ul]:pl-5",
                                    )}
                                >
                                    {m.role === "user" || !m.text ? (
                                        m.text || (m.pending && "…")
                                    ) : (
                                        <ReactMarkdown remarkPlugins={[remarkGfm]}>
                                            {m.text}
                                        </ReactMarkdown>
                                    )}
                                </div>
                            )}
                            {m.sources && m.sources.length > 0 && <Sources sources={m.sources} />}
                            {m.error && (
                                <StateMessage tone="failure" title="Could not answer" bare>
                                    {m.error}
                                </StateMessage>
                            )}
                        </div>
                    </div>
                ))}
                <div ref={endRef} />
            </div>

            <div className="space-y-3 border-t bg-surface-sunken p-4">
                {messages.length === 1 && (
                    <div className="flex flex-wrap gap-2">
                        {suggestions.map((s) => (
                            <Button key={s} variant="outline" size="sm" onClick={() => send(s)}>
                                {s}
                            </Button>
                        ))}
                    </div>
                )}
                <form
                    className="flex items-end gap-2"
                    onSubmit={(e) => {
                        e.preventDefault();
                        send(draft);
                    }}
                >
                    <textarea
                        value={draft}
                        onChange={(e) => setDraft(e.target.value)}
                        onKeyDown={(e) => {
                            if (e.key === "Enter" && !e.shiftKey) {
                                e.preventDefault();
                                send(draft);
                            }
                        }}
                        rows={1}
                        aria-label="Message"
                        placeholder="Ask about a race, driver or strategy…"
                        className="max-h-32 min-h-10 flex-1 resize-none rounded-md border border-input bg-card px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    />
                    <Button
                        type="submit"
                        size="icon"
                        aria-label="Send"
                        disabled={!draft.trim() || busy}
                    >
                        <SendHorizontal className="h-4 w-4" />
                    </Button>
                </form>
            </div>
        </Card>
    );
}

// MCP tool calls stream as `tool_call`/`tool_result` events; shown as a collapsible chip so the
// user can see what data the assistant looked up without cluttering the answer.
function ToolChip({ tool }: { tool: ToolEvent }) {
    const [open, setOpen] = useState(false);
    const status = tool.result === undefined ? "running" : tool.isError ? "failed" : "done";

    return (
        <div className="rounded-md border bg-card text-xs">
            <button
                type="button"
                onClick={() => setOpen((v) => !v)}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-muted-foreground hover:text-foreground"
            >
                <Wrench className="h-3.5 w-3.5 shrink-0" />
                <span className="font-mono">{tool.name}</span>
                <span
                    className={cn(
                        "ml-auto rounded px-1.5 py-0.5 text-[0.65rem] font-medium uppercase",
                        status === "running" && "bg-muted",
                        status === "done" && "bg-accent-soft text-accent-soft-foreground",
                        status === "failed" && "bg-muted font-semibold text-foreground",
                    )}
                >
                    {status}
                </span>
                <ChevronDown
                    className={cn(
                        "h-3.5 w-3.5 shrink-0 transition-transform",
                        open && "rotate-180",
                    )}
                />
            </button>
            {open && (
                <div className="space-y-1 border-t px-3 py-2 font-mono text-[0.7rem]">
                    <p className="whitespace-pre-wrap break-all text-muted-foreground">
                        {JSON.stringify(tool.arguments)}
                    </p>
                    {tool.result && (
                        <p className="max-h-40 overflow-y-auto whitespace-pre-wrap break-all">
                            {tool.result}
                        </p>
                    )}
                </div>
            )}
        </div>
    );
}

// Knowledge-base excerpts (RAG) the assistant was given for this answer.
function Sources({ sources }: { sources: ChatSource[] }) {
    return (
        <div className="flex flex-wrap items-center gap-1.5 text-[0.7rem] text-muted-foreground">
            <BookOpen className="h-3.5 w-3.5 shrink-0" aria-label="Sources" />
            {sources.map((s) => (
                <span key={s.source} className="rounded border bg-card px-1.5 py-0.5">
                    {s.source}
                </span>
            ))}
        </div>
    );
}
