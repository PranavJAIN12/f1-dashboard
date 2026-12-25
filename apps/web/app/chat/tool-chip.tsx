"use client";

import { useState } from "react";
import { ChevronDown, Wrench } from "lucide-react";
import { cn } from "@/lib/utils";
import type { ToolEvent } from "@/lib/chat-types";

function humanize(name: string): string {
    const words = name.replace(/^get_/, "").replace(/_/g, " ");
    return words.charAt(0).toUpperCase() + words.slice(1);
}

function describeArguments(args: unknown): string {
    if (!args || typeof args !== "object") return "";
    return Object.entries(args as Record<string, unknown>)
        .filter(([, v]) => v !== null && v !== undefined && v !== "")
        .map(([k, v]) => `${k.replace(/_/g, " ")} ${String(v)}`)
        .join(" · ");
}

function parse(result?: string): unknown {
    if (!result) return undefined;
    try {
        return JSON.parse(result);
    } catch {
        return undefined;
    }
}

function summarize(tool: ToolEvent, data: unknown): string {
    if (tool.result === undefined) return "Running…";
    if (tool.isError) return "Failed";
    if (Array.isArray(data)) return `${data.length} rows`;
    if (data && typeof data === "object") {
        const list = Object.values(data).find(Array.isArray);
        if (list) return `${list.length} rows`;
    }
    return "Done";
}

// A collapsible record of one MCP tool call: a readable summary, with the raw JSON on demand.
export function ToolChip({ tool }: { tool: ToolEvent }) {
    const [open, setOpen] = useState(false);
    const data = open ? parse(tool.result) : undefined;
    const status = tool.result === undefined ? "running" : tool.isError ? "failed" : "done";
    const detail = describeArguments(tool.arguments);

    return (
        <div className="rounded-md border bg-card text-xs">
            <button
                type="button"
                onClick={() => setOpen((v) => !v)}
                aria-expanded={open}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-muted-foreground hover:text-foreground"
            >
                <Wrench
                    className={cn("h-3.5 w-3.5 shrink-0", status === "running" && "animate-pulse")}
                />
                <span className="min-w-0 truncate">
                    <span className="font-medium text-foreground">{humanize(tool.name)}</span>
                    {detail && <span className="ml-1.5">{detail}</span>}
                </span>
                <span
                    className={cn(
                        "ml-auto shrink-0 rounded px-1.5 py-0.5 text-[0.65rem] font-medium",
                        status === "running" && "bg-muted",
                        status === "done" && "bg-accent-soft text-accent-soft-foreground",
                        status === "failed" && "bg-muted font-semibold text-foreground",
                    )}
                >
                    {summarize(tool, data ?? parse(tool.result))}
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
                        {tool.name}({JSON.stringify(tool.arguments)})
                    </p>
                    {tool.result && (
                        <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-all">
                            {data ? JSON.stringify(data, null, 2) : tool.result}
                        </pre>
                    )}
                </div>
            )}
        </div>
    );
}
