"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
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
    Wrench,
} from "lucide-react";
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
    thinking?: string;
    tools: ToolEvent[];
    sources?: ChatSource[];
    pending?: boolean;
    stopped?: boolean;
    error?: string;
};

const STORAGE_KEY = "apex-chat-v1";

const suggestions = [
    "Who led the most laps last race?",
    "Compare pace between two drivers",
    "Explain tyre degradation",
];

const markdownStyles =
    "[&_a]:underline [&_code]:rounded [&_code]:bg-card [&_code]:px-1 [&_ol]:list-decimal [&_ol]:pl-5 [&_p+p]:mt-2 [&_table]:my-2 [&_table]:text-xs [&_td]:border [&_td]:px-2 [&_td]:py-1 [&_th]:border [&_th]:px-2 [&_th]:py-1 [&_ul]:list-disc [&_ul]:pl-5";

function toHistory(messages: UiMessage[]): ChatMessage[] {
    return messages.filter((m) => m.text.trim()).map((m) => ({ role: m.role, content: m.text }));
}

function statusLabel(m: UiMessage): string {
    const running = m.tools.find((t) => t.result === undefined);
    if (running) return `Running ${running.name}…`;
    if (m.thinking) return "Thinking…";
    return "Working…";
}

export function Chat({ engineUrl }: { engineUrl: string }) {
    const [messages, setMessages] = useState<UiMessage[]>([]);
    const [draft, setDraft] = useState("");
    const [busy, setBusy] = useState(false);
    const [unavailable, setUnavailable] = useState<string | null>(null);
    const [hydrated, setHydrated] = useState(false);
    const messagesRef = useRef<UiMessage[]>([]);
    const nextId = useRef(1);
    const abortRef = useRef<AbortController | null>(null);
    const endRef = useRef<HTMLDivElement>(null);
    const inputRef = useRef<HTMLTextAreaElement>(null);

    useEffect(() => {
        messagesRef.current = messages;
        endRef.current?.scrollIntoView({ block: "end" });
    }, [messages]);

    // Restore the previous conversation; interrupted replies are closed out as stopped.
    useEffect(() => {
        // Deferred so server and first client render match before localStorage is read.
        queueMicrotask(() => {
            try {
                const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]") as UiMessage[];
                if (Array.isArray(saved)) {
                    const restored = saved.map((m) =>
                        m.pending ? { ...m, pending: false, stopped: true } : m,
                    );
                    nextId.current = restored.reduce((max, m) => Math.max(max, m.id), 0) + 1;
                    setMessages(restored);
                }
            } catch {
                localStorage.removeItem(STORAGE_KEY);
            }
            setHydrated(true);
        });
    }, []);

    useEffect(() => {
        if (!hydrated || busy) return;
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(messages));
        } catch {
            // Storage full or unavailable: the chat still works, it just is not persisted.
        }
    }, [messages, busy, hydrated]);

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
            else if (!result.status.model_available)
                setUnavailable(`Model "${result.status.model}" is not pulled in Ollama yet.`);
        });
        return () => controller.abort();
    }, [engineUrl]);

    const run = useCallback(
        async (base: UiMessage[]) => {
            const assistantId = nextId.current++;
            setBusy(true);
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
            try {
                for await (const event of streamChat(toHistory(base), {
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
                            patch((m) => ({ ...m, pending: false }));
                            return;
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
                inputRef.current?.focus();
            }
        },
        [engineUrl],
    );

    function send(text: string) {
        const value = text.trim();
        if (!value || busy) return;
        setDraft("");
        void run([
            ...messagesRef.current,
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

    function newChat() {
        abortRef.current?.abort();
        setMessages([]);
        setDraft("");
        localStorage.removeItem(STORAGE_KEY);
        inputRef.current?.focus();
    }

    const lastAssistantId = [...messages].reverse().find((m) => m.role === "assistant")?.id;

    return (
        <Card className="flex h-[calc(100dvh-14rem)] min-h-[24rem] flex-col overflow-hidden">
            <div className="flex items-center justify-between border-b px-4 py-2">
                <span className="text-xs text-muted-foreground">
                    {busy ? "Generating…" : "Local model · Ollama"}
                </span>
                <Button
                    variant="ghost"
                    size="sm"
                    onClick={newChat}
                    disabled={messages.length === 0}
                >
                    <SquarePen className="mr-1.5 h-3.5 w-3.5" />
                    New chat
                </Button>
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
                aria-live="polite"
                aria-busy={busy}
                aria-label="Conversation"
                className="flex-1 space-y-4 overflow-y-auto p-5"
            >
                <Bubble role="assistant">
                    <div className="rounded-lg border bg-muted px-3 py-2 text-sm text-foreground">
                        Hi! I&apos;m your F1 assistant. Ask me about the season, a race or a driver.
                    </div>
                </Bubble>
                {messages.map((m) => (
                    <Bubble key={m.id} role={m.role}>
                        {m.role === "assistant" && m.thinking && (
                            <Thinking text={m.thinking} live={!!m.pending && !m.text} />
                        )}
                        {m.tools.map((t) => (
                            <ToolChip key={t.id} tool={t} />
                        ))}
                        {m.role === "user" ? (
                            <p className="whitespace-pre-wrap rounded-lg border border-transparent bg-accent-soft px-3 py-2 text-sm text-accent-soft-foreground">
                                {m.text}
                            </p>
                        ) : m.text ? (
                            <div
                                className={cn(
                                    "rounded-lg border bg-muted px-3 py-2 text-sm text-foreground",
                                    markdownStyles,
                                )}
                            >
                                <ReactMarkdown remarkPlugins={[remarkGfm]}>{m.text}</ReactMarkdown>
                            </div>
                        ) : (
                            m.pending && (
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
                            <div className="flex items-center gap-1">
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
                    </Bubble>
                ))}
                <div ref={endRef} />
            </div>

            <div className="space-y-3 border-t bg-surface-sunken p-4">
                {messages.length === 0 && (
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
        </Card>
    );
}

function Bubble({ role, children }: { role: "user" | "assistant"; children: React.ReactNode }) {
    return (
        <div className={cn("flex items-start gap-3", role === "user" && "flex-row-reverse")}>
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
            <div className={cn("min-w-0 max-w-[80%] space-y-2", role === "user" && "items-end")}>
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
