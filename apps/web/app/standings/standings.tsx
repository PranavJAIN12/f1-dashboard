import { Suspense } from "react";
import { ErrorState } from "@/components/data-state";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from "@/components/ui/table";
import { teamColour } from "@/lib/analytics";
import { getStandings } from "@/lib/engine";
import { ProgressionSection } from "./chart-section";

function Swatch({ colour }: { colour: string }) {
    return (
        <span
            aria-hidden="true"
            className="h-3 w-1 shrink-0 rounded-sm"
            style={{ background: colour }}
        />
    );
}

const gap = (leader: number, points: number) => (leader === points ? "-" : `-${leader - points}`);
const num = "text-right tabular-nums";

export async function Standings({
    year,
    view,
}: {
    year: number;
    view: "drivers" | "constructors";
}) {
    const res = await getStandings(year);
    if (!res.ok) return <ErrorState error={res.error} />;
    const { drivers, constructors, round, event_name } = res.data;

    return (
        <div className="flex flex-col gap-5">
            <Card>
                <CardHeader>
                    <CardTitle>
                        {view === "drivers"
                            ? "Drivers' championship"
                            : "Constructors' championship"}
                    </CardTitle>
                    <p className="text-xs text-muted-foreground">
                        After round {round}, {event_name}. Race and sprint points.
                    </p>
                </CardHeader>
                <CardContent className="overflow-auto">
                    <Table>
                        <TableHeader>
                            <TableRow>
                                <TableHead className="w-12">Pos</TableHead>
                                <TableHead>{view === "drivers" ? "Driver" : "Team"}</TableHead>
                                {view === "drivers" && <TableHead>Team</TableHead>}
                                <TableHead className="text-right">Points</TableHead>
                                <TableHead className="text-right">Gap</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {view === "drivers"
                                ? drivers.map((d, i) => (
                                      <TableRow key={d.abbreviation}>
                                          <TableCell className="tabular-nums">
                                              {d.position ?? i + 1}
                                          </TableCell>
                                          <TableCell>
                                              <span className="flex items-center gap-2">
                                                  <Swatch
                                                      colour={
                                                          d.team_colour ?? teamColour(d.team, i)
                                                      }
                                                  />
                                                  <span className="font-medium">
                                                      {d.full_name ?? d.abbreviation}
                                                  </span>
                                                  <span className="text-xs text-muted-foreground">
                                                      {d.abbreviation}
                                                  </span>
                                              </span>
                                          </TableCell>
                                          <TableCell className="text-muted-foreground">
                                              {d.team ?? "-"}
                                          </TableCell>
                                          <TableCell className={`${num} font-semibold`}>
                                              {d.points}
                                          </TableCell>
                                          <TableCell className={`${num} text-muted-foreground`}>
                                              {gap(drivers[0].points, d.points)}
                                          </TableCell>
                                      </TableRow>
                                  ))
                                : constructors.map((t, i) => (
                                      <TableRow key={t.team}>
                                          <TableCell className="tabular-nums">
                                              {t.position ?? i + 1}
                                          </TableCell>
                                          <TableCell>
                                              <span className="flex items-center gap-2">
                                                  <Swatch
                                                      colour={
                                                          t.team_colour ?? teamColour(t.team, i)
                                                      }
                                                  />
                                                  <span className="font-medium">{t.team}</span>
                                              </span>
                                          </TableCell>
                                          <TableCell className={`${num} font-semibold`}>
                                              {t.points}
                                          </TableCell>
                                          <TableCell className={`${num} text-muted-foreground`}>
                                              {gap(constructors[0].points, t.points)}
                                          </TableCell>
                                      </TableRow>
                                  ))}
                        </TableBody>
                    </Table>
                </CardContent>
            </Card>

            <Suspense fallback={<Skeleton className="h-96 w-full" aria-busy="true" />}>
                <ProgressionSection year={year} drivers={drivers} />
            </Suspense>
        </div>
    );
}
