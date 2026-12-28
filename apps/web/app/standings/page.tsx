import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import type { ReactNode } from "react";
import { ErrorState, StateMessage } from "@/components/data-state";
import { Skeleton } from "@/components/ui/skeleton";
import { getRaces } from "@/lib/engine";
import { parseSeason, raceStatuses, seasonOptions } from "@/lib/selection";
import { cn } from "@/lib/utils";
import { SeasonControl } from "./controls";
import { Standings } from "./standings";

type Value = string | string[] | undefined;
type Props = { searchParams: Promise<{ year?: Value; view?: Value }> };

function Page({ children }: { children: ReactNode }) {
    return (
        <div className="content">
            <div className="eyebrow">Championship</div>
            <h1>Standings</h1>
            <p className="sub">
                Driver and constructor points, including sprints, after each completed round.
            </p>
            {children}
        </div>
    );
}

export default async function StandingsPage({ searchParams }: Props) {
    await connection(); // Depends on provider data, so it must not run at build time.
    const query = await searchParams;
    const selection = parseSeason(query.year);
    if (!selection.ok)
        return (
            <Page>
                <StateMessage tone="invalid" title="Season not available">
                    {selection.message}
                </StateMessage>
            </Page>
        );
    const year = selection.season;
    const view =
        (Array.isArray(query.view) ? query.view[0] : query.view) === "constructors"
            ? "constructors"
            : "drivers";

    const calendar = await getRaces(year);
    if (!calendar.ok)
        return (
            <Page>
                <ErrorState error={calendar.error} />
            </Page>
        );
    const statuses = raceStatuses(calendar.data.races);
    const completed = calendar.data.races.filter((_, i) => statuses[i] === "completed");

    return (
        <Page>
            <div className="section flex flex-col gap-5">
                <div className="flex flex-wrap items-end justify-between gap-4">
                    <SeasonControl year={year} seasons={seasonOptions()} />
                    <nav
                        aria-label="Championship"
                        className="flex gap-1 rounded-md border p-1 text-sm"
                    >
                        {(["drivers", "constructors"] as const).map((v) => (
                            <Link
                                key={v}
                                href={`/standings?year=${year}&view=${v}`}
                                aria-current={view === v ? "page" : undefined}
                                className={cn(
                                    "rounded px-3 py-1.5 capitalize",
                                    view === v
                                        ? "bg-accent text-accent-foreground"
                                        : "text-muted-foreground hover:text-foreground",
                                )}
                            >
                                {v}
                            </Link>
                        ))}
                    </nav>
                </div>
                {completed.length === 0 ? (
                    <StateMessage tone="empty" title="No completed races">
                        No {year} race weekend has finished yet, so there are no standings.
                    </StateMessage>
                ) : (
                    <Suspense
                        key={`${year}-${view}`}
                        fallback={<Skeleton className="h-96 w-full" aria-busy="true" />}
                    >
                        <Standings year={year} view={view} />
                    </Suspense>
                )}
            </div>
        </Page>
    );
}
