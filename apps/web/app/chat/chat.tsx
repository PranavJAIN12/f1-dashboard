"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
    BookOpen,
    Bot,
    Brain,
    Check,
    ChevronDown,
    Copy,
    RefreshCw,
    SendHorizontal,
    Square,
    SquarePen,
    User,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { StateMessage } from "@/components/data-state";
import { cn } from "@/lib/utils";
import {
    fetchChatStatus,
    fetchSuggestions,
    streamChat,
    type ChatMessage,
    type ChatSource,
} from "@/lib/chat";
import { type UiMessage } from "@/lib/chat-types";
import { ContextRing, type ContextUsage } from "./context-ring";
import { Markdown } from "./markdown";
import { ToolChip } from "./tool-chip";

const DEFAULT_CONTEXT = 32768;

const starters = [
    "Who led the most laps last race?",
    "Compare pace between two drivers",
    "Explain tyre degradation",
];

function toHistory(messages: UiMessage[]): ChatMessage[] {
    return messages.filter((m) => m.text.trim()).map((m) => ({ role: m.role, content: m.text }));
}

// Shown only before any reasoning or tool call exists; after that the reasoning block and the
// tool chips each report their own progress.
function statusLabel(m: UiMessage): string | null {
    return m.thinking || m.tools.length > 0 ? null : "Working…";
}

// Ollama's own token counts from the last reply; the next message carries only the text of the
// conversation (tool results are not resent), estimated here at about 4 characters per token.
function contextUsage(messages: UiMessage[], limit: number): ContextUsage {
    const last = [...messages].reverse().find((m) => m.usage && m.usage.promptTokens > 0);
    return {
        promptTokens: last?.usage?.promptTokens ?? 0,
        completionTokens: last?.usage?.completionTokens ?? 0,
        carriedTokens: Math.round(messages.reduce((sum, m) => sum + m.text.length, 0) / 4),
        limit,
        measured: !!last,
    };
}

export function Chat({ engineUrl }: { engineUrl: string }) {
    const [messages, setMessages] = useState<UiMessage[]>([]);
    const [draft, setDraft] = useState("");
    const [busy, setBusy] = useState(false);
    const [unavailable, setUnavailable] = useState<string | null>(null);
    const [numCtx, setNumCtx] = useState(DEFAULT_CONTEXT);
    const [announcement, setAnnouncement] = useState("");
    const messagesRef = useRef<UiMessage[]>([]);
    const nextId = useRef(1);
    const abortRef = useRef<AbortController | null>(null);
    const endRef = useRef<HTMLDivElement>(null);
    const inputRef = useRef<HTMLTextAreaElement>(null);

    useEffect(() => {
        messagesRef.current = messages;
        endRef.current?.scrollIntoView({ block: "end" });
    }, [messages]);

    useEffect(() => {
        const el = inputRef.current;
        if (!el) return;
        el.style.height = "auto";
        el.style.height = `${el.scrollHeight}px`;
    }, [draft]);

    useEffect(() => {
        const controller = new AbortController();
        fetchChatStatus(engineUrl, controller.signal).then((result) => {
            if (controller.signal.aborted) return;
            if (!result.ok) setUnavailable(result.message);
            else {
                setNumCtx(result.status.num_ctx || DEFAULT_CONTEXT);
                if (!result.status.model_available)
                    setUnavailable(`Model "${result.status.model}" is not pulled in Ollama yet.`);
            }
        });
        return () => controller.abort();
    }, [engineUrl]);

    const run = useCallback(
        async (base: UiMessage[]) => {
            const assistantId = nextId.current++;
            setBusy(true);
            setAnnouncement("Generating answer");
            setMessages([
                ...base,
                { id: assistantId, role: "assistant", text: "", tools: [], pending: true },
            ]);

            const patch = (fn: (m: UiMessage) => UiMessage) =>
                setMessages((prev) => prev.map((m) => (m.id === assistantId ? fn(m) : m)));

            const controller = new AbortController();
            abortRef.current = controller;
            let answer = "";
            let reasoning = "";
            let finished = false;
            try {
                stream: for await (const event of streamChat(toHistory(base), {
                    engineUrl,
                    signal: controller.signal,
                })) {
                    switch (event.type) {
                        case "token":
                            answer += event.content;
                            patch((m) => ({ ...m, text: answer }));
                            break;
                        case "thinking":
                            reasoning += event.content;
                            patch((m) => ({ ...m, thinking: reasoning }));
                            break;
                        case "sources":
                            patch((m) => ({ ...m, sources: event.sources }));
                            break;
                        case "tool_call":
                            patch((m) => ({
                                ...m,
                                tools: [
                                    ...m.tools,
                                    { id: event.id, name: event.name, arguments: event.arguments },
                                ],
                            }));
                            break;
                        case "tool_result":
                            patch((m) => ({
                                ...m,
                                tools: m.tools.map((t) =>
                                    t.id === event.id
                                        ? { ...t, result: event.content, isError: event.isError }
                                        : t,
                                ),
                            }));
                            break;
                        case "error":
                            patch((m) => ({ ...m, pending: false, error: event.message }));
                            return;
                        case "done":
                            finished = true;
                            patch((m) => ({ ...m, pending: false, usage: event.usage }));
                            break stream;
                    }
                }
                patch((m) => ({ ...m, pending: false }));
            } catch (error) {
                const aborted = error instanceof DOMException && error.name === "AbortError";
                patch((m) => ({
                    ...m,
                    pending: false,
                    stopped: aborted,
                    error: aborted ? undefined : "The connection was interrupted.",
                }));
            } finally {
                abortRef.current = null;
                setBusy(false);
                setAnnouncement(finished ? "Answer ready" : "Generation ended");
                inputRef.current?.focus();
            }

            if (finished && answer) {
                const history = [
                    ...toHistory(base),
                    { role: "assistant" as const, content: answer },
                ];
                const suggestions = await fetchSuggestions(engineUrl, history);
                if (suggestions.length) patch((m) => ({ ...m, suggestions }));
            }
        },
        [engineUrl],
    );

    function send(text: string) {
        const value = text.trim();
        if (!value || busy) return;
        setDraft("");
        void run([
            ...messagesRef.current.map((m) => ({ ...m, suggestions: undefined })),
            { id: nextId.current++, role: "user", text: value, tools: [] },
        ]);
    }

    function regenerate() {
        if (busy) return;
        const current = messagesRef.current;
        const lastUser = current.map((m) => m.role).lastIndexOf("user");
        if (lastUser === -1) return;
        void run(current.slice(0, lastUser + 1));
    }

    function startNewChat() {
        if (busy) return;
        setMessages([]);
        setDraft("");
        inputRef.current?.focus();
    }

    const lastAssistantId = [...messages].reverse().find((m) => m.role === "assistant")?.id;

    return (
        <Card className="flex h-[calc(100dvh-14rem)] min-h-[28rem] overflow-hidden">
            <div className="flex min-w-0 flex-1 flex-col">
                <div className="flex items-center justify-between gap-2 border-b px-4 py-2">
                    <span className="truncate text-xs text-muted-foreground">
                        {busy ? "Generating…" : "Local model · Ollama"}
                    </span>
                    <div className="flex items-center gap-3">
                        <ContextRing usage={contextUsage(messages, numCtx)} />
                        <Button
                            variant="ghost"
                            size="sm"
                            onClick={startNewChat}
                            disabled={busy || messages.length === 0}
                        >
                            <SquarePen className="mr-1.5 h-3.5 w-3.5" />
                            New chat
                        </Button>
                    </div>
                </div>
                {unavailable && (
                    <div className="border-b p-4">
                        <StateMessage tone="unavailable" title="Assistant unavailable" bare>
                            {unavailable}
                        </StateMessage>
                    </div>
                )}
                <div
                    role="log"
                    aria-live="off"
                    aria-busy={busy}
                    aria-label="Conversation"
                    className="flex-1 space-y-4 overflow-y-auto p-3 sm:p-5"
                >
                    <Bubble role="assistant">
                        <div className="rounded-lg border bg-muted px-3 py-2 text-sm text-foreground">
                            Hi! I&apos;m your F1 assistant. Ask me about the season, a race or a
                            driver.
                        </div>
                    </Bubble>
                    {messages.map((m) => (
                        <Bubble key={m.id} role={m.role}>
                            {m.role === "assistant" && m.thinking && (
                                <Thinking
                                    text={m.thinking}
                                    live={
                                        !!m.pending &&
                                        !m.text &&
                                        m.tools.every((t) => t.result !== undefined)
                                    }
                                />
                            )}
                            {m.tools.map((t) => (
                                <ToolChip key={t.id} tool={t} />
                            ))}
                            {m.role === "user" ? (
                                <p className="whitespace-pre-wrap break-words rounded-lg border border-transparent bg-accent-soft px-3 py-2 text-sm text-accent-soft-foreground">
                                    {m.text}
                                </p>
                            ) : m.text ? (
                                <div className="rounded-lg border bg-muted px-3 py-2 text-sm text-foreground">
                                    <Markdown text={m.text} />
                                </div>
                            ) : (
                                m.pending &&
                                statusLabel(m) && (
                                    <p className="animate-pulse rounded-lg border bg-muted px-3 py-2 text-sm text-muted-foreground">
                                        {statusLabel(m)}
                                    </p>
                                )
                            )}
                            {m.stopped && (
                                <p className="text-xs text-muted-foreground">Generation stopped.</p>
                            )}
                            {m.sources && m.sources.length > 0 && !m.pending && (
                                <Sources sources={m.sources} />
                            )}
                            {m.error && (
                                <StateMessage tone="failure" title="Could not answer" bare>
                                    {m.error}
                                </StateMessage>
                            )}
                            {m.role === "assistant" && !m.pending && (
                                <div className="flex flex-wrap items-center gap-1">
                                    {m.text && <CopyButton text={m.text} />}
                                    {m.id === lastAssistantId && !busy && (
                                        <Button
                                            variant="ghost"
                                            size="sm"
                                            onClick={regenerate}
                                            aria-label="Regenerate response"
                                        >
                                            <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
                                            Regenerate
                                        </Button>
                                    )}
                                </div>
                            )}
                            {m.id === lastAssistantId &&
                                !busy &&
                                m.suggestions &&
                                m.suggestions.length > 0 && (
                                    <div className="flex flex-wrap gap-2 pt-1">
                                        {m.suggestions.map((s) => (
                                            <Button
                                                key={s}
                                                variant="outline"
                                                size="sm"
                                                className="h-auto whitespace-normal py-1.5 text-left"
                                                onClick={() => send(s)}
                                            >
                                                {s}
                                            </Button>
                                        ))}
                                    </div>
                                )}
                        </Bubble>
                    ))}
                    <div ref={endRef} />
                </div>
                <div role="status" aria-live="polite" className="sr-only">
                    {announcement}
                </div>

                <div className="space-y-3 border-t bg-surface-sunken p-3 sm:p-4">
                    {messages.length === 0 && (
                        <div className="flex flex-wrap gap-2">
                            {starters.map((s) => (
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
                            ref={inputRef}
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
                            placeholder="Ask about a race, driver or strategy…  (Shift+Enter for a new line)"
                            className="max-h-40 min-h-10 flex-1 resize-none rounded-md border border-input bg-card px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        />
                        {busy ? (
                            <Button
                                type="button"
                                size="icon"
                                variant="outline"
                                aria-label="Stop generating"
                                onClick={() => abortRef.current?.abort()}
                            >
                                <Square className="h-4 w-4" />
                            </Button>
                        ) : (
                            <Button
                                type="submit"
                                size="icon"
                                aria-label="Send"
                                disabled={!draft.trim()}
                            >
                                <SendHorizontal className="h-4 w-4" />
                            </Button>
                        )}
                    </form>
                </div>
            </div>
        </Card>
    );
}

function Bubble({ role, children }: { role: "user" | "assistant"; children: React.ReactNode }) {
    return (
        <div
            className={cn("flex items-start gap-2 sm:gap-3", role === "user" && "flex-row-reverse")}
        >
            <span
                aria-hidden="true"
                className={cn(
                    "flex h-8 w-8 shrink-0 items-center justify-center rounded-md border",
                    role === "user"
                        ? "bg-accent text-accent-foreground"
                        : "bg-muted text-muted-foreground",
                )}
            >
                {role === "user" ? <User className="h-4 w-4" /> : <Bot className="h-4 w-4" />}
            </span>
            <div
                className={cn(
                    "min-w-0 max-w-[88%] space-y-2 sm:max-w-[80%]",
                    role === "user" && "items-end",
                )}
            >
                {children}
            </div>
        </div>
    );
}

function CopyButton({ text }: { text: string }) {
    const [copied, setCopied] = useState(false);
    return (
        <Button
            variant="ghost"
            size="sm"
            aria-label="Copy response"
            onClick={() => {
                void navigator.clipboard.writeText(text).then(() => {
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1500);
                });
            }}
        >
            {copied ? (
                <Check className="mr-1.5 h-3.5 w-3.5" />
            ) : (
                <Copy className="mr-1.5 h-3.5 w-3.5" />
            )}
            {copied ? "Copied" : "Copy"}
        </Button>
    );
}

// The model's reasoning, collapsed by default so the answer stays the focus.
function Thinking({ text, live }: { text: string; live: boolean }) {
    const [open, setOpen] = useState(false);
    return (
        <div className="rounded-md border bg-card text-xs">
            <button
                type="button"
                onClick={() => setOpen((v) => !v)}
                aria-expanded={open}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-muted-foreground hover:text-foreground"
            >
                <Brain className={cn("h-3.5 w-3.5 shrink-0", live && "animate-pulse")} />
                <span>{live ? "Thinking…" : "Reasoning"}</span>
                <ChevronDown
                    className={cn(
                        "ml-auto h-3.5 w-3.5 shrink-0 transition-transform",
                        open && "rotate-180",
                    )}
                />
            </button>
            {open && (
                <p className="max-h-48 overflow-y-auto whitespace-pre-wrap border-t px-3 py-2 text-muted-foreground">
                    {text}
                </p>
            )}
        </div>
    );
}

// Knowledge-base excerpts (RAG) the answer drew on.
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
