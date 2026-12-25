import { cn } from "@/lib/utils";

// Circular gauge of how much of the model's context window the conversation uses.
export function ContextRing({ used, limit }: { used: number; limit: number }) {
    const ratio = limit > 0 ? Math.min(used / limit, 1) : 0;
    const percent = Math.round(ratio * 100);
    const radius = 8;
    const circumference = 2 * Math.PI * radius;
    const tone = percent >= 90 ? "text-red-500" : percent >= 70 ? "text-amber-500" : "text-accent";
    const label = `Context window ${percent}% used (${used.toLocaleString()} of ${limit.toLocaleString()} tokens)`;

    return (
        <div className="flex items-center gap-2" title={label}>
            <svg
                width="22"
                height="22"
                viewBox="0 0 22 22"
                role="img"
                aria-label={label}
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
            <span className="text-xs tabular-nums text-muted-foreground">{percent}%</span>
            {percent >= 90 && (
                <span className="hidden text-xs text-red-500 sm:inline">
                    Context almost full — start a new chat
                </span>
            )}
        </div>
    );
}
