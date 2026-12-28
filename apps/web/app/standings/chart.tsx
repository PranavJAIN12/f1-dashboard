"use client";

import {
    CartesianGrid,
    Line,
    LineChart,
    ResponsiveContainer,
    Tooltip,
    XAxis,
    YAxis,
} from "recharts";

export type ProgressionSeries = { code: string; colour: string; dashed: boolean };

const AXIS_TICK = { fill: "hsl(var(--muted-foreground))", fontSize: 11 };

export function ProgressionChart({
    rows,
    series,
}: {
    rows: Record<string, number | string>[];
    series: ProgressionSeries[];
}) {
    return (
        <div
            className="h-80"
            role="img"
            aria-label="Championship points after each round, top drivers"
        >
            <ResponsiveContainer width="100%" height="100%">
                <LineChart data={rows} margin={{ right: 12 }}>
                    <CartesianGrid
                        vertical={false}
                        stroke="hsl(var(--border))"
                        strokeDasharray="3 3"
                    />
                    <XAxis
                        dataKey="round"
                        tick={AXIS_TICK}
                        axisLine={{ stroke: "hsl(var(--border))" }}
                        tickLine={false}
                        tickFormatter={(r: number) => `R${r}`}
                    />
                    <YAxis tick={AXIS_TICK} axisLine={false} tickLine={false} width={40} />
                    <Tooltip
                        contentStyle={{
                            background: "hsl(var(--card))",
                            border: "1px solid hsl(var(--border))",
                            borderRadius: 8,
                            fontSize: 12,
                        }}
                        itemSorter={(item) => -Number(item.value)}
                        labelFormatter={(round, items) =>
                            String(items?.[0]?.payload?.event ?? `Round ${round}`)
                        }
                    />
                    {series.map((s) => (
                        <Line
                            key={s.code}
                            dataKey={s.code}
                            name={s.code}
                            stroke={s.colour}
                            strokeDasharray={s.dashed ? "5 3" : undefined}
                            strokeWidth={2}
                            dot={false}
                            isAnimationActive={false}
                        />
                    ))}
                </LineChart>
            </ResponsiveContainer>
        </div>
    );
}
