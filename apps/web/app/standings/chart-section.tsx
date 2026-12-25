import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { StateMessage } from "@/components/data-state";
import { teamColour } from "@/lib/analytics";
import { getStandingsProgression } from "@/lib/engine";
import type { Standings } from "@/lib/schemas";
import { ProgressionChart } from "./chart";

const CHART_DRIVERS = 10;

// Slower than the tables (one upstream call per round), so it streams in after them.
export async function ProgressionSection({
    year,
    drivers,
}: {
    year: number;
    drivers: Standings["drivers"];
}) {
    const res = await getStandingsProgression(year);
    if (!res.ok)
        return (
            <StateMessage tone="unavailable" title="Points progression unavailable">
                {res.error.message} Reload the page to try again.
            </StateMessage>
        );

    const top = drivers.slice(0, CHART_DRIVERS);
    const seen = new Set<string>();
    const series = top.map((d, i) => {
        const dashed = !!d.team && seen.has(d.team);
        if (d.team) seen.add(d.team);
        return {
            code: d.abbreviation,
            colour: d.team_colour ?? teamColour(d.team, i),
            dashed,
        };
    });
    const rows = res.data.rounds.map((r) => ({
        round: r.round,
        event: r.event_name,
        ...Object.fromEntries(top.map((d) => [d.abbreviation, r.points[d.abbreviation] ?? 0])),
    }));

    return (
        <Card>
            <CardHeader>
                <CardTitle>Points progression</CardTitle>
                <p className="text-xs text-muted-foreground">
                    Top {top.length} drivers after each of {rows.length} completed rounds. Teammates
                    are drawn dashed.
                </p>
            </CardHeader>
            <CardContent>
                <ProgressionChart rows={rows} series={series} />
            </CardContent>
        </Card>
    );
}
