import { cn } from "@/lib/utils";

export type ContextUsage = {
    /** Tokens in the last request: instructions, knowledge excerpts, history and tool data. */
    promptTokens: number;
    /** Tokens the model generated in the last turn. */
    completionTokens: number;
    /** Estimated tokens of conversation text that the next message will carry. */
    carriedTokens: number;
    limit: number;
    /** False until the model has reported real token counts for this chat. */
    measured: boolean;
};

function formatPercent(value: number): string {
    if (value > 0 && value < 1) return "<1%";
    return `${Math.round(value)}%`;
}

// Gauge of how much of the model's context window the last turn used, with details on hover or focus.
export function ContextRing({ usage }: { usage: ContextUsage }) {
    const { promptTokens, completionTokens, carriedTokens, limit, measured } = usage;
    const used = promptTokens + completionTokens;
    const ratio = limit > 0 ? Math.min(used / limit, 1) : 0;
    const percent = ratio * 100;
    const radius = 8;
    const circumference = 2 * Math.PI * radius;
    const tone = percent >= 90 ? "text-red-500" : percent >= 70 ? "text-amber-500" : "text-accent";
    const label = measured
        ? `Context window ${formatPercent(percent)} used by the last turn`
        : "Context window usage, no messages yet";
    const pct = (n: number) => formatPercent(limit > 0 ? (n / limit) * 100 : 0);

    return (
        <div className="group relative" tabIndex={0} aria-label={label}>
            <div className="flex cursor-default items-center gap-2">
                <svg
                    width="22"
                    height="22"
                    viewBox="0 0 22 22"
                    aria-hidden="true"
                    className={cn("-rotate-90", tone)}
                >
                    <circle
                        cx="11"
                        cy="11"
                        r={radius}
                        fill="none"
                        strokeWidth="3"
                        className="stroke-muted"
                    />
                    <circle
                        cx="11"
                        cy="11"
                        r={radius}
                        fill="none"
                        strokeWidth="3"
                        strokeLinecap="round"
                        stroke="currentColor"
                        strokeDasharray={circumference}
                        strokeDashoffset={circumference * (1 - ratio)}
                        className="transition-[stroke-dashoffset] duration-500"
                    />
                </svg>
                <span className="text-xs tabular-nums text-muted-foreground">
                    {measured ? formatPercent(percent) : "–"}
                </span>
            </div>

            <div
                role="tooltip"
                className="invisible absolute right-0 top-full z-20 mt-2 w-72 rounded-md border bg-card p-3 text-xs text-foreground opacity-0 shadow-lg transition-opacity group-focus-within:visible group-focus-within:opacity-100 group-hover:visible group-hover:opacity-100"
            >
                <p className="mb-2 font-medium">Context window</p>
                {measured ? (
                    <dl className="space-y-1">
                        <Row
                            label="Last turn"
                            value={`${used.toLocaleString()} tokens · ${pct(used)}`}
                        />
                        <Row label="Prompt" value={promptTokens.toLocaleString()} sub />
                        <Row label="Reply" value={completionTokens.toLocaleString()} sub />
                        <Row
                            label="Remaining"
                            value={`${Math.max(limit - used, 0).toLocaleString()} tokens`}
                        />
                        <Row label="Window size" value={`${limit.toLocaleString()} tokens`} />
                        <Row
                            label="Carried to next message"
                            value={`~${carriedTokens.toLocaleString()} · ${pct(carriedTokens)}`}
                        />
                    </dl>
                ) : (
                    <p className="text-muted-foreground">
                        Window size {limit.toLocaleString()} tokens. Usage appears after the first
                        answer.
                    </p>
                )}
                <p className="mt-2 border-t pt-2 text-muted-foreground">
                    Per conversation, not a daily limit. The prompt includes instructions, knowledge
                    excerpts and live-data results; those results are not repeated in later
                    messages. Start a new chat to reset.
                </p>
                {percent >= 90 && (
                    <p className="mt-2 font-medium text-red-500">
                        Almost full — start a new chat to avoid cut-off answers.
                    </p>
                )}
            </div>
        </div>
    );
}

function Row({ label, value, sub }: { label: string; value: string; sub?: boolean }) {
    return (
        <div className={cn("flex justify-between gap-3", sub && "pl-3 text-muted-foreground")}>
            <dt>{label}</dt>
            <dd className="tabular-nums">{value}</dd>
        </div>
    );
}
