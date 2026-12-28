"use client";

import { useState } from "react";
import {
    Bar,
    BarChart,
    CartesianGrid,
    Cell,
    Line,
    LineChart,
    ResponsiveContainer,
    Tooltip,
    XAxis,
    YAxis,
} from "recharts";
import { cn } from "@/lib/utils";
import type { DegradationRow, PaceRow, PositionRow } from "@/lib/analytics";
import { compoundColour } from "@/lib/analytics";
import { formatLapTime } from "@/lib/format";

const AXIS_TICK = { fill: "hsl(var(--muted-foreground))", fontSize: 11 };
const AXIS_LINE = { stroke: "hsl(var(--border))" };
const TOOLTIP_STYLE = {
    background: "hsl(var(--card))",
    border: "1px solid hsl(var(--border))",
    borderRadius: 8,
    fontSize: 12,
};
const grid = <CartesianGrid vertical={false} stroke="hsl(var(--border))" strokeDasharray="3 3" />;

export function PaceChart({ rows, colours }: { rows: PaceRow[]; colours: Record<string, string> }) {
    return (
        <div
            role="img"
            aria-label="Gap to the fastest median lap, by driver"
            style={{ height: Math.max(240, rows.length * 26 + 40) }}
        >
            <ResponsiveContainer width="100%" height="100%">
                <BarChart data={rows} layout="vertical" margin={{ left: 8, right: 24 }}>
                    <CartesianGrid
                        horizontal={false}
                        stroke="hsl(var(--border))"
                        strokeDasharray="3 3"
                    />
                    <XAxis
                        type="number"
                        tick={AXIS_TICK}
                        axisLine={AXIS_LINE}
                        tickLine={false}
                        tickFormatter={(v: number) => `+${v.toFixed(1)}s`}
                    />
                    <YAxis
                        type="category"
                        dataKey="driver"
                        tick={AXIS_TICK}
                        axisLine={AXIS_LINE}
                        tickLine={false}
                        width={42}
                        interval={0}
                    />
                    <Tooltip
                        contentStyle={TOOLTIP_STYLE}
                        cursor={{ fill: "hsl(var(--muted))" }}
                        formatter={(value, _name, item) => [
                            `+${Number(value).toFixed(3)}s (${formatLapTime((item.payload as PaceRow).median)})`,
                            "Gap to fastest",
                        ]}
                    />
                    <Bar dataKey="gap" radius={[0, 3, 3, 0]}>
                        {rows.map((r) => (
                            <Cell key={r.driver} fill={colours[r.driver] ?? "#9ca3af"} />
                        ))}
                    </Bar>
                </BarChart>
            </ResponsiveContainer>
        </div>
    );
}

export function PositionChart({
    rows,
    drivers,
}: {
    rows: PositionRow[];
    drivers: { code: string; colour: string; dashed: boolean }[];
}) {
    const [hidden, setHidden] = useState<Set<string>>(new Set());
    const [focus, setFocus] = useState<string | null>(null);
    const toggle = (code: string) =>
        setHidden((prev) => {
            const next = new Set(prev);
            if (!next.delete(code)) next.add(code);
            return next;
        });

    return (
        <div>
            <div
                className="mb-3 flex flex-wrap gap-1.5"
                role="group"
                aria-label="Show or hide drivers"
            >
                {drivers.map((d) => (
                    <button
                        key={d.code}
                        type="button"
                        aria-pressed={!hidden.has(d.code)}
                        onClick={() => toggle(d.code)}
                        onMouseEnter={() => setFocus(d.code)}
                        onMouseLeave={() => setFocus(null)}
                        className={cn(
                            "flex items-center gap-1.5 rounded border px-1.5 py-0.5 text-[0.7rem] font-medium",
                            hidden.has(d.code) && "opacity-40",
                        )}
                    >
                        <span
                            aria-hidden="true"
                            className="h-2 w-2 rounded-full"
                            style={{ background: d.colour }}
                        />
                        {d.code}
                    </button>
                ))}
            </div>
            <div className="h-96" role="img" aria-label="Race position of each driver, lap by lap">
                <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={rows} margin={{ right: 12 }}>
                        {grid}
                        <XAxis
                            dataKey="lap"
                            type="number"
                            domain={[0, "dataMax"]}
                            tick={AXIS_TICK}
                            axisLine={AXIS_LINE}
                            tickLine={false}
                            allowDecimals={false}
                        />
                        <YAxis
                            reversed
                            domain={[1, drivers.length]}
                            ticks={Array.from({ length: drivers.length }, (_, i) => i + 1)}
                            interval={0}
                            tick={AXIS_TICK}
                            axisLine={AXIS_LINE}
                            tickLine={false}
                            width={28}
                            allowDecimals={false}
                        />
                        <Tooltip
                            contentStyle={TOOLTIP_STYLE}
                            itemSorter={(item) => Number(item.value)}
                            labelFormatter={(lap) => (lap === 0 ? "Grid" : `Lap ${lap}`)}
                        />
                        {drivers
                            .filter((d) => !hidden.has(d.code))
                            .map((d) => (
                                <Line
                                    key={d.code}
                                    dataKey={d.code}
                                    name={d.code}
                                    stroke={d.colour}
                                    strokeDasharray={d.dashed ? "5 3" : undefined}
                                    strokeWidth={focus === null || focus === d.code ? 2 : 1}
                                    strokeOpacity={focus === null || focus === d.code ? 1 : 0.2}
                                    dot={false}
                                    connectNulls
                                    isAnimationActive={false}
                                />
                            ))}
                    </LineChart>
                </ResponsiveContainer>
            </div>
        </div>
    );
}

export function DegradationChart({ rows }: { rows: DegradationRow[] }) {
    return (
        <div
            className="h-64"
            role="img"
            aria-label="Tyre degradation in seconds per lap, by compound"
        >
            <ResponsiveContainer width="100%" height="100%">
                <BarChart data={rows} margin={{ right: 12 }}>
                    {grid}
                    <XAxis
                        dataKey="compound"
                        tick={AXIS_TICK}
                        axisLine={AXIS_LINE}
                        tickLine={false}
                    />
                    <YAxis
                        tick={AXIS_TICK}
                        axisLine={AXIS_LINE}
                        tickLine={false}
                        width={48}
                        tickFormatter={(v: number) => `${v.toFixed(2)}s`}
                    />
                    <Tooltip
                        contentStyle={TOOLTIP_STYLE}
                        cursor={{ fill: "hsl(var(--muted))" }}
                        formatter={(value, _name, item) => [
                            `${Number(value).toFixed(3)} s/lap · ${(item.payload as DegradationRow).stints} stints`,
                            "Degradation",
                        ]}
                    />
                    <Bar dataKey="slope" radius={[3, 3, 0, 0]}>
                        {rows.map((r) => (
                            <Cell key={r.compound} fill={compoundColour(r.compound)} />
                        ))}
                    </Bar>
                </BarChart>
            </ResponsiveContainer>
        </div>
    );
}
