import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
    formatDateRange,
    formatElapsed,
    formatLapTime,
    formatSeconds,
    formatSessionTime,
    formatUtcDate,
    formatUtcDateTime,
    formatUtcTime,
} from "../lib/format.ts";
import { cn } from "../lib/utils.ts";

describe("format helpers", () => {
    it("formats lap times and handles invalid values", () => {
        assert.equal(formatLapTime(90.412), "1:30.412");
        assert.equal(formatLapTime(65.005), "1:05.005");
        assert.equal(formatLapTime(null), "—");
        assert.equal(formatLapTime(undefined), "—");
        assert.equal(formatLapTime(Number.NaN), "—");
    });

    it("formats elapsed and signed session times", () => {
        assert.equal(formatElapsed(75), "01:15");
        assert.equal(formatElapsed(3723), "1:02:03");
        assert.equal(formatSessionTime(-90), "-01:30");
        assert.equal(formatSessionTime(90), "01:30");
        assert.equal(formatSessionTime(null), "—");
    });

    it("formats seconds with configurable precision", () => {
        assert.equal(formatSeconds(12.345), "12.3 s");
        assert.equal(formatSeconds(12.345, 3), "12.345 s");
        assert.equal(formatSeconds(undefined), "—");
    });

    it("formats UTC dates, times, and ranges deterministically", () => {
        assert.equal(formatUtcTime("2026-03-08T15:04:05Z"), "15:04:05");
        assert.equal(formatUtcDate("2026-03-08T15:04:05Z"), "2026-03-08");
        assert.equal(
            formatDateRange("2026-03-06T00:00:00Z", "2026-03-08T00:00:00Z"),
            "6\u20138 Mar",
        );
        assert.equal(
            formatDateRange("2026-03-30T00:00:00Z", "2026-04-01T00:00:00Z"),
            "30 Mar \u2013 1 Apr",
        );
        assert.equal(formatUtcDateTime("2026-04-20T15:00:00Z"), "20 Apr, 15:00 UTC");
    });

    it("merges Tailwind classes cleanly", () => {
        assert.equal(cn("px-2 py-1", "px-4"), "py-1 px-4");
    });
});
