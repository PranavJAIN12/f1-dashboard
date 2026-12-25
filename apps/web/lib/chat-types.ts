// UI-side chat message types (conversation state lives in memory only).
import type { ChatSource, ChatUsage } from "@/lib/chat";

export type ToolEvent = {
    id: string;
    name: string;
    arguments: unknown;
    result?: string;
    isError?: boolean;
};

export type UiMessage = {
    id: number;
    role: "user" | "assistant";
    text: string;
    thinking?: string;
    tools: ToolEvent[];
    sources?: ChatSource[];
    suggestions?: string[];
    usage?: ChatUsage;
    pending?: boolean;
    stopped?: boolean;
    error?: string;
};
