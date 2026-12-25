// Client-side streaming transport for the F1 chat assistant (`POST /api/v1/chat`, SSE).
//
// This talks directly to the data engine from the browser (unlike lib/engine.ts, which is
// server-only), so the caller must pass a client-visible engine URL, e.g.
// env.NEXT_PUBLIC_DATA_ENGINE_URL from a server component.
//
// MCP: the backend already runs the tool-calling loop against the F1 MCP tools and streams
// `tool_call` / `tool_result` events below; nothing further is needed here to surface them.
//
// RAG: the data engine retrieves knowledge-base excerpts for each question, folds them into the
// model's context and announces them with a `sources` event, which the UI shows as citations.

export type ChatRole = "user" | "assistant";

export type ChatMessage = {
    role: ChatRole;
    content: string;
};

export type ChatUsage = { promptTokens: number; completionTokens: number };

export type ChatSource = { source: string; score: number };

export type ChatEvent =
    | { type: "sources"; sources: ChatSource[] }
    | { type: "token"; content: string }
    | { type: "thinking"; content: string }
    | { type: "tool_call"; id: string; name: string; arguments: unknown }
    | { type: "tool_result"; id: string; name: string; isError: boolean; content: string }
    | { type: "done"; model: string; rounds: number; usage: ChatUsage }
    | { type: "error"; message: string };

export type StreamChatOptions = {
    engineUrl: string;
    model?: string;
    signal?: AbortSignal;
};

// Async generator over the engine's SSE stream: one ChatEvent per `event:`/`data:` block.
export async function* streamChat(
    messages: ChatMessage[],
    { engineUrl, model, signal }: StreamChatOptions,
): AsyncGenerator<ChatEvent> {
    let res: Response;
    try {
        res = await fetch(new URL("/api/v1/chat", engineUrl), {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ messages, model }),
            signal,
        });
    } catch {
        yield { type: "error", message: `Could not reach the chat API at ${engineUrl}.` };
        return;
    }

    if (!res.ok || !res.body) {
        yield { type: "error", message: `Chat request failed (${res.status}).` };
        return;
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";

    while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        let sep: number;
        while ((sep = buffer.indexOf("\n\n")) !== -1) {
            const block = buffer.slice(0, sep);
            buffer = buffer.slice(sep + 2);
            const event = parseSseBlock(block);
            if (event) yield event;
        }
    }
}

function parseSseBlock(block: string): ChatEvent | null {
    let eventName = "";
    let dataLine = "";
    for (const line of block.split("\n")) {
        if (line.startsWith("event:")) eventName = line.slice(6).trim();
        else if (line.startsWith("data:")) dataLine += line.slice(5).trim();
    }
    if (!eventName || !dataLine) return null;

    let data: Record<string, unknown>;
    try {
        data = JSON.parse(dataLine);
    } catch {
        return null;
    }

    switch (eventName) {
        case "sources":
            return {
                type: "sources",
                sources: Array.isArray(data.sources)
                    ? data.sources.map((s: Partial<ChatSource>) => ({
                          source: String(s.source ?? ""),
                          score: Number(s.score ?? 0),
                      }))
                    : [],
            };
        case "token":
            return { type: "token", content: String(data.content ?? "") };
        case "thinking":
            return { type: "thinking", content: String(data.content ?? "") };
        case "tool_call":
            return {
                type: "tool_call",
                id: String(data.id ?? ""),
                name: String(data.name ?? ""),
                arguments: data.arguments,
            };
        case "tool_result":
            return {
                type: "tool_result",
                id: String(data.id ?? ""),
                name: String(data.name ?? ""),
                isError: Boolean(data.is_error),
                content: String(data.content ?? ""),
            };
        case "done":
            return {
                type: "done",
                model: String(data.model ?? ""),
                rounds: Number(data.rounds ?? 0),
                usage: {
                    promptTokens: Number(
                        (data.usage as { prompt_tokens?: number } | undefined)?.prompt_tokens ?? 0,
                    ),
                    completionTokens: Number(
                        (data.usage as { completion_tokens?: number } | undefined)
                            ?.completion_tokens ?? 0,
                    ),
                },
            };
        case "error":
            return { type: "error", message: String(data.message ?? "Unknown error.") };
        default:
            return null;
    }
}

export type ChatStatus = {
    ollama_url: string;
    model: string;
    model_available: boolean;
    models: string[];
    num_ctx: number;
};

export type ChatStatusResult = { ok: true; status: ChatStatus } | { ok: false; message: string };

// GET /api/v1/chat/status — whether Ollama is reachable and the configured model is installed.
export async function fetchChatStatus(
    engineUrl: string,
    signal?: AbortSignal,
): Promise<ChatStatusResult> {
    let res: Response;
    try {
        res = await fetch(new URL("/api/v1/chat/status", engineUrl), { signal });
    } catch {
        return { ok: false, message: `Could not reach the chat API at ${engineUrl}.` };
    }
    const body = await res.json().catch(() => null);
    if (!res.ok) {
        const message = body?.detail?.message ?? `Chat status check failed (${res.status}).`;
        return { ok: false, message };
    }
    return { ok: true, status: body as ChatStatus };
}

// POST /api/v1/chat/suggestions — up to three follow-up questions; empty on any failure.
export async function fetchSuggestions(
    engineUrl: string,
    messages: ChatMessage[],
    signal?: AbortSignal,
): Promise<string[]> {
    try {
        const res = await fetch(new URL("/api/v1/chat/suggestions", engineUrl), {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ messages }),
            signal,
        });
        if (!res.ok) return [];
        const body = (await res.json()) as { suggestions?: unknown };
        return Array.isArray(body.suggestions) ? body.suggestions.map(String).slice(0, 3) : [];
    } catch {
        return [];
    }
}
