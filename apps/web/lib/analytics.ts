import { paceStats } from "@/lib/compare";
import type { LapRow, PitStop, SessionResult } from "@/lib/schemas";
import { timedLaps } from "@/lib/telemetry";

// Approximate lap-time gain per lap as fuel burns off; removed so degradation is not understated.
const FUEL_CORRECTION = 0.03;
const MIN_STINT_LAPS = 6;
const CLEAN_LAP_LIMIT = 1.07;

const TEAM_COLOURS: [RegExp, string][] = [
    [/red bull/i, "#3671C6"],
    [/ferrari/i, "#E8002D"],
    [/mercedes/i, "#27F4D2"],
    [/mclaren/i, "#FF8000"],
    [/aston/i, "#229971"],
    [/alpine/i, "#FF87BC"],
    [/williams/i, "#64C4FF"],
    [/haas/i, "#B6BABD"],
    [/racing bulls|alphatauri|rb\b|visa/i, "#6692FF"],
    [/sauber|kick|audi/i, "#52E252"],
    [/cadillac/i, "#9aa0a6"],
];
const FALLBACK = ["#a78bfa", "#f472b6", "#fbbf24", "#34d399", "#60a5fa", "#fb7185"];

export const COMPOUND_COLOURS: Record<string, string> = {
    SOFT: "#ef4444",
    MEDIUM: "#facc15",
    HARD: "#e5e7eb",
    INTERMEDIATE: "#22c55e",
    WET: "#3b82f6",
};

export const compoundColour = (compound: string | null) =>
    COMPOUND_COLOURS[(compound ?? "").toUpperCase()] ?? "#9ca3af";

export function teamColour(team: string | null, index = 0): string {
    return (
        TEAM_COLOURS.find(([pattern]) => team && pattern.test(team))?.[1] ??
        FALLBACK[index % FALLBACK.length]
    );
}

export type DriverInfo = {
    code: string;
    team: string | null;
    colour: string;
    finish: number | null;
};

// Team colour per driver; a second driver of a team is dashed in line charts instead of recoloured.
export function driverInfo(results: SessionResult[]): DriverInfo[] {
    return results.map((r, i) => ({
        code: r.abbreviation,
        team: r.team,
        colour: teamColour(r.team, i),
        finish: r.position,
    }));
}

export type PaceRow = {
    driver: string;
    laps: number;
    fastest: number | null;
    median: number;
    consistency: number | null;
    gap: number;
};

// Race pace ranking by median clean lap, with the gap to the quickest driver.
export function racePace(laps: LapRow[], drivers: DriverInfo[]): PaceRow[] {
    const rows = drivers.flatMap((d) => {
        const stats = paceStats(laps, d.code);
        return stats.median === null
            ? []
            : [
                  {
                      driver: d.code,
                      laps: stats.laps,
                      fastest: stats.fastest,
                      median: stats.median,
                      consistency: stats.consistency,
                  },
              ];
    });
    const best = Math.min(...rows.map((r) => r.median));
    return rows.map((r) => ({ ...r, gap: r.median - best })).sort((a, b) => a.median - b.median);
}

export type PositionRow = Record<string, number | null> & { lap: number };

// Running order per lap (lap 0 is the starting grid) for the position chart.
export function positionRows(laps: LapRow[], results: SessionResult[]): PositionRow[] {
    const byLap = new Map<number, PositionRow>();
    const row = (lap: number) => {
        let r = byLap.get(lap);
        if (!r) byLap.set(lap, (r = { lap }));
        return r;
    };
    for (const r of results) if (r.grid) row(0)[r.abbreviation] = r.grid;
    for (const l of laps) if (l.position !== null) row(l.lap_number)[l.driver] = l.position;
    return [...byLap.values()].sort((a, b) => a.lap - b.lap);
}

export type Stint = { compound: string | null; from: number; to: number; laps: number };

export function stintsByDriver(laps: LapRow[], drivers: DriverInfo[]) {
    return drivers
        .map((d) => {
            const own = laps
                .filter((l) => l.driver === d.code)
                .sort((a, b) => a.lap_number - b.lap_number);
            const stints: Stint[] = [];
            let currentId: string | null = null;
            for (const l of own) {
                // A new stint starts when the stint counter changes (or the compound, if it is missing).
                const id = l.stint !== null ? `s${l.stint}` : `c${l.compound}`;
                const last = stints.at(-1);
                if (last && id === currentId) {
                    last.to = l.lap_number;
                    last.laps = last.to - last.from + 1;
                } else {
                    stints.push({
                        compound: l.compound,
                        from: l.lap_number,
                        to: l.lap_number,
                        laps: 1,
                    });
                    currentId = id;
                }
            }
            return { driver: d.code, finish: d.finish, stints };
        })
        .filter((s) => s.stints.length > 0)
        .sort((a, b) => (a.finish ?? 99) - (b.finish ?? 99));
}

export type DegradationRow = {
    compound: string;
    stints: number;
    laps: number;
    slope: number; // Seconds lost per lap of tyre age, fuel corrected; positive means the tyre is fading.
    base: number; // Median clean lap time on this compound.
};

function slopeOf(points: { x: number; y: number }[]) {
    const n = points.length;
    const mx = points.reduce((s, p) => s + p.x, 0) / n;
    const my = points.reduce((s, p) => s + p.y, 0) / n;
    const num = points.reduce((s, p) => s + (p.x - mx) * (p.y - my), 0);
    const den = points.reduce((s, p) => s + (p.x - mx) ** 2, 0);
    return den === 0 ? null : num / den;
}

const medianOf = (values: number[]) => {
    const sorted = [...values].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

// Per-compound tyre degradation: regress clean lap time on tyre age within each long stint.
export function degradation(laps: LapRow[], drivers: DriverInfo[]): DegradationRow[] {
    const perCompound = new Map<string, { slopes: number[]; laps: number; times: number[] }>();
    for (const d of drivers) {
        const timed = timedLaps(laps, d.code);
        if (timed.length === 0) continue;
        const fastest = Math.min(...timed.map((l) => l.lap_time_seconds as number));
        const stints = new Map<string, LapRow[]>();
        for (const l of timed) {
            if (l.is_pit_out_lap || !l.compound || l.stint === null || l.tyre_life === null)
                continue;
            if ((l.lap_time_seconds as number) > fastest * CLEAN_LAP_LIMIT) continue;
            const key = `${l.stint}|${l.compound.toUpperCase()}`;
            stints.set(key, [...(stints.get(key) ?? []), l]);
        }
        for (const [key, rows] of stints) {
            if (rows.length < MIN_STINT_LAPS) continue;
            const slope = slopeOf(
                rows.map((l) => ({ x: l.tyre_life as number, y: l.lap_time_seconds as number })),
            );
            if (slope === null) continue;
            const compound = key.split("|")[1];
            const entry = perCompound.get(compound) ?? { slopes: [], laps: 0, times: [] };
            entry.slopes.push(slope + FUEL_CORRECTION);
            entry.laps += rows.length;
            entry.times.push(...rows.map((l) => l.lap_time_seconds as number));
            perCompound.set(compound, entry);
        }
    }
    return [...perCompound.entries()]
        .map(([compound, e]) => ({
            compound,
            stints: e.slopes.length,
            laps: e.laps,
            slope: medianOf(e.slopes),
            base: medianOf(e.times),
        }))
        .sort((a, b) => a.base - b.base);
}

export type SectorRow = {
    driver: string;
    sectors: [number | null, number | null, number | null];
    ideal: number | null;
};

export function sectorTable(laps: LapRow[], drivers: DriverInfo[]): SectorRow[] {
    return drivers
        .map((d) => {
            const sectors = paceStats(laps, d.code).sectors;
            const ideal = sectors.every((s) => s !== null)
                ? (sectors as number[]).reduce((a, b) => a + b, 0)
                : null;
            return { driver: d.code, sectors, ideal };
        })
        .filter((r) => r.sectors.some((s) => s !== null))
        .sort((a, b) => (a.ideal ?? Infinity) - (b.ideal ?? Infinity));
}

export type PitRow = { driver: string; stops: number; median: number | null; best: number | null };

export function pitSummary(pits: PitStop[], results: SessionResult[]): PitRow[] {
    const codeById = new Map(results.map((r) => [r.driver_id, r.abbreviation]));
    const byDriver = new Map<string, number[]>();
    for (const p of pits) {
        const code = codeById.get(p.driver_id) ?? p.driver_id;
        const list = byDriver.get(code) ?? [];
        list.push(p.stationary_seconds ?? NaN);
        byDriver.set(code, list);
    }
    return [...byDriver.entries()]
        .map(([driver, times]) => {
            const valid = times.filter((t) => Number.isFinite(t));
            return {
                driver,
                stops: times.length,
                median: valid.length ? medianOf(valid) : null,
                best: valid.length ? Math.min(...valid) : null,
            };
        })
        .sort((a, b) => (a.best ?? Infinity) - (b.best ?? Infinity));
}
