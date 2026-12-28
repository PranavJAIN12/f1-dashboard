"use client";

import { useRef, useState, type ComponentProps, type ReactNode } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { BarChart3, Check, Copy } from "lucide-react";
import { cn } from "@/lib/utils";

function textOf(node: ReactNode): string {
    if (typeof node === "string" || typeof node === "number") return String(node);
    if (Array.isArray(node)) return node.map(textOf).join("");
    if (node && typeof node === "object" && "props" in node)
        return textOf((node as { props: { children?: ReactNode } }).props.children);
    return "";
}

function CopyIcon({ text, label }: { text: string; label: string }) {
    const [copied, setCopied] = useState(false);
    return (
        <button
            type="button"
            aria-label={label}
            onClick={() => {
                void navigator.clipboard.writeText(text).then(() => {
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1500);
                });
            }}
            className="flex items-center gap-1 rounded px-1.5 py-0.5 text-[0.7rem] text-muted-foreground hover:text-foreground"
        >
            {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
            {copied ? "Copied" : "Copy"}
        </button>
    );
}

function CodeBlock({ children }: ComponentProps<"pre">) {
    const code = textOf(children).replace(/\n$/, "");
    return (
        <div className="my-2 overflow-hidden rounded-md border bg-card">
            <div className="flex justify-end border-b px-1 py-0.5">
                <CopyIcon text={code} label="Copy code" />
            </div>
            <pre className="overflow-x-auto p-3 font-mono text-xs">{children}</pre>
        </div>
    );
}

// A markdown table that can also be shown as a bar chart of one numeric column.
function DataTable({ children }: ComponentProps<"table">) {
    const ref = useRef<HTMLTableElement>(null);
    const [chart, setChart] = useState<{
        rows: { label: string; values: number[] }[];
        columns: string[];
    } | null>(null);
    const [column, setColumn] = useState(0);
    const [open, setOpen] = useState(false);

    function toggle() {
        if (open) return setOpen(false);
        const table = ref.current;
        if (!table) return;
        const headers = [...table.querySelectorAll("thead th")].map((h) => h.textContent ?? "");
        const body = [...table.querySelectorAll("tbody tr")].map((tr) =>
            [...tr.children].map((td) => td.textContent?.trim() ?? ""),
        );
        const numeric = headers
            .map((_, i) => i)
            .filter(
                (i) =>
                    i > 0 &&
                    body.length > 0 &&
                    body.every((r) => Number.isFinite(parseFloat(r[i]?.replace(/,/g, "") ?? ""))),
            );
        setChart({
            columns: numeric.map((i) => headers[i]),
            rows: body.map((r) => ({
                label: r[0],
                values: numeric.map((i) => parseFloat(r[i].replace(/,/g, ""))),
            })),
        });
        setColumn(0);
        setOpen(true);
    }

    const canChart = (rows: number) => rows >= 3;
    const data = chart?.rows.map((r) => ({ label: r.label, value: r.values[column] })) ?? [];

    return (
        <div className="my-2">
            <div className="overflow-x-auto">
                <table ref={ref} className="w-full border-collapse text-xs">
                    {children}
                </table>
            </div>
            <button
                type="button"
                onClick={toggle}
                aria-expanded={open}
                className="mt-1 flex items-center gap-1 text-[0.7rem] text-muted-foreground hover:text-foreground"
            >
                <BarChart3 className="h-3 w-3" />
                {open ? "Hide chart" : "Show as chart"}
            </button>
            {open && chart && (
                <div className="mt-2 rounded-md border bg-card p-2">
                    {chart.columns.length === 0 || !canChart(chart.rows.length) ? (
                        <p className="p-2 text-xs text-muted-foreground">
                            This table has no numeric column with enough rows to chart.
                        </p>
                    ) : (
                        <>
                            {chart.columns.length > 1 && (
                                <select
                                    aria-label="Chart column"
                                    value={column}
                                    onChange={(e) => setColumn(Number(e.target.value))}
                                    className="mb-2 rounded border bg-card px-1 py-0.5 text-xs"
                                >
                                    {chart.columns.map((c, i) => (
                                        <option key={c} value={i}>
                                            {c}
                                        </option>
                                    ))}
                                </select>
                            )}
                            <div className="h-48">
                                <ResponsiveContainer width="100%" height="100%">
                                    <BarChart data={data}>
                                        <CartesianGrid strokeDasharray="3 3" vertical={false} />
                                        <XAxis dataKey="label" tick={{ fontSize: 10 }} />
                                        <YAxis tick={{ fontSize: 10 }} width={40} />
                                        <Tooltip />
                                        <Bar
                                            dataKey="value"
                                            name={chart.columns[column]}
                                            fill="hsl(var(--accent))"
                                            radius={[3, 3, 0, 0]}
                                        />
                                    </BarChart>
                                </ResponsiveContainer>
                            </div>
                        </>
                    )}
                </div>
            )}
        </div>
    );
}

const components: Components = {
    pre: CodeBlock,
    table: DataTable,
    th: (props) => <th className="border px-2 py-1 text-left font-semibold" {...props} />,
    td: (props) => <td className="border px-2 py-1" {...props} />,
    a: (props) => <a target="_blank" rel="noreferrer" className="underline" {...props} />,
    ul: (props) => <ul className="list-disc space-y-1 pl-5" {...props} />,
    ol: (props) => <ol className="list-decimal space-y-1 pl-5" {...props} />,
    code: ({ className, ...props }) => (
        <code
            className={cn("rounded bg-card px-1 font-mono text-[0.85em]", className)}
            {...props}
        />
    ),
};

export function Markdown({ text }: { text: string }) {
    return (
        <div className="space-y-2 break-words [&_pre_code]:bg-transparent [&_pre_code]:p-0">
            <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
                {text}
            </ReactMarkdown>
        </div>
    );
}
