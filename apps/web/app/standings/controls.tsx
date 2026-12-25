"use client";

import { Choice, useNavigate } from "../telemetry/controls";

export function SeasonControl({ year, seasons }: { year: number; seasons: number[] }) {
    const { go, pending } = useNavigate("/standings");
    return (
        <div className="flex items-end gap-3" aria-busy={pending}>
            <Choice
                id="standings-season"
                label="Season"
                value={String(year)}
                options={seasons.map((s) => ({ value: String(s), label: String(s) }))}
                onChange={(value) => go({ year: value })}
            />
        </div>
    );
}
