import { ErrorState, StateMessage } from "@/components/data-state";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from "@/components/ui/table";
import {
    compoundColour,
    degradation,
    driverInfo,
    pitSummary,
    positionRows,
    racePace,
    sectorTable,
    stintsByDriver,
} from "@/lib/analytics";
import { formatLapTime } from "@/lib/format";
import type { SessionCode, SessionInfo } from "@/lib/schemas";
import { loadPitStops } from "../races/[round]/data";
import { loadLaps, loadResults } from "../telemetry/data";
import { DegradationChart, PaceChart, PositionChart } from "./charts";

type Props = { year: number; round: number; code: SessionCode; session: SessionInfo };

const RACE_SESSIONS: SessionCode[] = ["R", "S"];
const seconds = (v: number | null, digits = 3) => (v === null ? "-" : v.toFixed(digits));

function Section({
    title,
    description,
    children,
}: {
    title: string;
    description: string;
    children: React.ReactNode;
}) {
    return (
        <Card>
            <CardHeader>
                <CardTitle>{title}</CardTitle>
                <p className="text-xs text-muted-foreground">{description}</p>
            </CardHeader>
            <CardContent>{children}</CardContent>
        </Card>
    );
}

function Stat({ label, value, detail }: { label: string; value: string; detail?: string }) {
    return (
        <Card className="p-4">
            <div className="label">{label}</div>
            <div className="mt-1 text-2xl font-bold tabular-nums">{value}</div>
            {detail ? <div className="mt-0.5 text-xs text-muted-foreground">{detail}</div> : null}
        </Card>
    );
}

export async function Workspace({ year, round, code, session }: Props) {
    const isRace = RACE_SESSIONS.includes(code);
    const [results, lapData, pitData] = await Promise.all([
        loadResults(year, round, code, session.date_end),
        loadLaps(year, round, code, session.date_end),
        isRace ? loadPitStops(year, round, code, session.date_end) : Promise.resolve(null),
    ]);
    if (!results.ok) return <ErrorState error={results.error} />;
    if (!lapData.ok) return <ErrorState error={lapData.error} />;

    const laps = lapData.data.laps;
    const drivers = driverInfo(results.data.results);
    if (laps.length === 0)
        return (
            <StateMessage tone="empty" title="No lap data">
                The timing provider has no laps for this session.
            </StateMessage>
        );

    // Teammates share a colour, so the second driver of a team is drawn dashed.
    const seenTeams = new Set<string>();
    const styled = drivers.map((d) => {
        const dashed = !!d.team && seenTeams.has(d.team);
        if (d.team) seenTeams.add(d.team);
        return { code: d.code, colour: d.colour, dashed };
    });
    const colours = Object.fromEntries(drivers.map((d) => [d.code, d.colour]));

    const pace = racePace(laps, drivers);
    const sectors = sectorTable(laps, drivers);
    const stints = stintsByDriver(laps, drivers);
    const wear = degradation(laps, drivers);
    const pits = pitData?.ok ? pitSummary(pitData.data.pit_stops, results.data.results) : [];
    const positions = positionRows(laps, results.data.results);
    const totalLaps = Math.max(...laps.map((l) => l.lap_number));

    const fastest = results.data.results
        .filter((r) => r.fastest_lap !== null)
        .sort((a, b) => (a.fastest_lap as number) - (b.fastest_lap as number))[0];
    const movers = results.data.results
        .filter((r) => r.grid && r.position)
        .map((r) => ({ code: r.abbreviation, gained: (r.grid as number) - (r.position as number) }))
        .sort((a, b) => b.gained - a.gained);
    const quickestStop = pits.find((p) => p.best !== null);
    const bestSector = (i: 0 | 1 | 2) =>
        sectors
            .filter((s) => s.sectors[i] !== null)
            .reduce<(typeof sectors)[number] | null>(
                (best, s) =>
                    best === null || (s.sectors[i] as number) < (best.sectors[i] as number)
                        ? s
                        : best,
                null,
            );
    const purple = [bestSector(0), bestSector(1), bestSector(2)];

    return (
        <div className="flex flex-col gap-5">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <Stat
                    label="Fastest lap"
                    value={fastest ? formatLapTime(fastest.fastest_lap) : "-"}
                    detail={fastest?.abbreviation}
                />
                <Stat
                    label="Best pace"
                    value={pace[0] ? formatLapTime(pace[0].median) : "-"}
                    detail={pace[0] ? `${pace[0].driver} · median clean lap` : undefined}
                />
                {isRace ? (
                    <>
                        <Stat
                            label="Biggest mover"
                            value={movers[0] && movers[0].gained > 0 ? `+${movers[0].gained}` : "-"}
                            detail={movers[0] && movers[0].gained > 0 ? movers[0].code : undefined}
                        />
                        <Stat
                            label="Quickest stop"
                            value={quickestStop ? `${seconds(quickestStop.best, 2)}s` : "-"}
                            detail={quickestStop?.driver}
                        />
                    </>
                ) : (
                    <>
                        <Stat label="Drivers" value={String(pace.length)} />
                        <Stat label="Laps" value={String(totalLaps)} detail="longest run" />
                    </>
                )}
            </div>

            <Section
                title={isRace ? "Race pace" : "Session pace"}
                description="Gap to the quickest median clean lap. Laps in traffic, pit-out laps and laps over 107% of a driver's best are excluded."
            >
                {pace.length ? (
                    <div className="grid gap-5 lg:grid-cols-2">
                        <PaceChart rows={pace} colours={colours} />
                        <div className="max-h-[32rem] overflow-auto">
                            <Table>
                                <TableHeader>
                                    <TableRow>
                                        <TableHead>Driver</TableHead>
                                        <TableHead className="text-right">Median</TableHead>
                                        <TableHead className="text-right">Best</TableHead>
                                        <TableHead className="text-right">Consistency</TableHead>
                                    </TableRow>
                                </TableHeader>
                                <TableBody>
                                    {pace.map((r) => (
                                        <TableRow key={r.driver}>
                                            <TableCell className="font-medium">
                                                {r.driver}
                                            </TableCell>
                                            <TableCell className="text-right tabular-nums">
                                                {formatLapTime(r.median)}
                                            </TableCell>
                                            <TableCell className="text-right tabular-nums">
                                                {formatLapTime(r.fastest)}
                                            </TableCell>
                                            <TableCell className="text-right tabular-nums">
                                                ±{seconds(r.consistency)}s
                                            </TableCell>
                                        </TableRow>
                                    ))}
                                </TableBody>
                            </Table>
                        </div>
                    </div>
                ) : (
                    <StateMessage tone="empty" title="No clean laps" bare>
                        No driver has enough timed laps to rank pace.
                    </StateMessage>
                )}
            </Section>

            {isRace && positions.length > 1 ? (
                <Section
                    title="Position changes"
                    description="Running order after each lap, starting from the grid. Click a driver to hide or show them."
                >
                    <PositionChart rows={positions} drivers={styled} />
                </Section>
            ) : null}

            {stints.length ? (
                <Section
                    title="Tyre strategy"
                    description="Stints per driver, in finishing order. Each segment is a set of tyres; the number is its laps."
                >
                    <div className="flex flex-col gap-1.5">
                        {stints.map((row) => (
                            <div key={row.driver} className="flex items-center gap-3">
                                <span className="w-10 shrink-0 text-xs font-medium">
                                    {row.driver}
                                </span>
                                <div
                                    className="flex h-6 flex-1 overflow-hidden rounded bg-muted"
                                    role="img"
                                    aria-label={`${row.driver}: ${row.stints
                                        .map((s) => `${s.compound ?? "unknown"} ${s.laps} laps`)
                                        .join(", ")}`}
                                >
                                    {row.stints.map((s) => (
                                        <div
                                            key={s.from}
                                            title={`${s.compound ?? "Unknown"} · laps ${s.from}-${s.to}`}
                                            className="flex items-center justify-center border-r border-background text-[0.65rem] font-semibold text-black/80"
                                            style={{
                                                width: `${(s.laps / totalLaps) * 100}%`,
                                                background: compoundColour(s.compound),
                                            }}
                                        >
                                            {s.laps}
                                        </div>
                                    ))}
                                </div>
                            </div>
                        ))}
                    </div>
                    <div className="mt-3 flex flex-wrap gap-3 text-xs text-muted-foreground">
                        {["SOFT", "MEDIUM", "HARD", "INTERMEDIATE", "WET"].map((c) => (
                            <span key={c} className="flex items-center gap-1.5">
                                <span
                                    aria-hidden="true"
                                    className="h-2.5 w-2.5 rounded-sm"
                                    style={{ background: compoundColour(c) }}
                                />
                                {c.charAt(0) + c.slice(1).toLowerCase()}
                            </span>
                        ))}
                    </div>
                </Section>
            ) : null}

            {isRace && wear.length ? (
                <Section
                    title="Tyre degradation"
                    description="Median time lost per lap of tyre age, from stints of 6+ clean laps, corrected for fuel burn (0.03 s/lap). An estimate; traffic and track evolution add noise."
                >
                    <div className="grid gap-5 lg:grid-cols-2">
                        <DegradationChart rows={wear} />
                        <Table>
                            <TableHeader>
                                <TableRow>
                                    <TableHead>Compound</TableHead>
                                    <TableHead className="text-right">Stints</TableHead>
                                    <TableHead className="text-right">Median lap</TableHead>
                                    <TableHead className="text-right">Loss / lap</TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {wear.map((w) => (
                                    <TableRow key={w.compound}>
                                        <TableCell className="font-medium">{w.compound}</TableCell>
                                        <TableCell className="text-right tabular-nums">
                                            {w.stints}
                                        </TableCell>
                                        <TableCell className="text-right tabular-nums">
                                            {formatLapTime(w.base)}
                                        </TableCell>
                                        <TableCell className="text-right tabular-nums">
                                            {w.slope.toFixed(3)}s
                                        </TableCell>
                                    </TableRow>
                                ))}
                            </TableBody>
                        </Table>
                    </div>
                </Section>
            ) : null}

            {sectors.length ? (
                <Section
                    title="Best sectors"
                    description="Each driver's best time per sector and the ideal lap made of them. Purple marks the fastest sector overall."
                >
                    <div className="overflow-auto">
                        <Table>
                            <TableHeader>
                                <TableRow>
                                    <TableHead>Driver</TableHead>
                                    <TableHead className="text-right">Sector 1</TableHead>
                                    <TableHead className="text-right">Sector 2</TableHead>
                                    <TableHead className="text-right">Sector 3</TableHead>
                                    <TableHead className="text-right">Ideal lap</TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {sectors.map((r) => (
                                    <TableRow key={r.driver}>
                                        <TableCell className="font-medium">{r.driver}</TableCell>
                                        {r.sectors.map((s, i) => (
                                            <TableCell
                                                key={i}
                                                className={
                                                    purple[i]?.driver === r.driver
                                                        ? "text-right font-semibold tabular-nums text-purple-500"
                                                        : "text-right tabular-nums"
                                                }
                                            >
                                                {seconds(s)}
                                            </TableCell>
                                        ))}
                                        <TableCell className="text-right tabular-nums">
                                            {r.ideal === null ? "-" : formatLapTime(r.ideal)}
                                        </TableCell>
                                    </TableRow>
                                ))}
                            </TableBody>
                        </Table>
                    </div>
                </Section>
            ) : null}

            {isRace && pits.length ? (
                <Section
                    title="Pit stops"
                    description="Stationary time per stop (the time the car is stopped in its box), quickest first."
                >
                    <div className="overflow-auto">
                        <Table>
                            <TableHeader>
                                <TableRow>
                                    <TableHead>Driver</TableHead>
                                    <TableHead className="text-right">Stops</TableHead>
                                    <TableHead className="text-right">Best</TableHead>
                                    <TableHead className="text-right">Median</TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {pits.map((p) => (
                                    <TableRow key={p.driver}>
                                        <TableCell className="font-medium">{p.driver}</TableCell>
                                        <TableCell className="text-right tabular-nums">
                                            {p.stops}
                                        </TableCell>
                                        <TableCell className="text-right tabular-nums">
                                            {p.best === null ? "-" : `${seconds(p.best, 2)}s`}
                                        </TableCell>
                                        <TableCell className="text-right tabular-nums">
                                            {p.median === null ? "-" : `${seconds(p.median, 2)}s`}
                                        </TableCell>
                                    </TableRow>
                                ))}
                            </TableBody>
                        </Table>
                    </div>
                </Section>
            ) : null}
        </div>
    );
}
