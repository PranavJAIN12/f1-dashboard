import logging
from typing import Annotated

from fastapi import APIRouter, HTTPException, Path, Query
from pydantic import BaseModel, Field
from app.contracts import (
    DriversResponse, LapsResponse, PitStopsResponse, RaceDetailResponse, RacesResponse, ResultsResponse,
    SessionCode, TelemetryCompareResponse, TelemetryResponse, TrackResponse, WeatherResponse,
)
from app.openf1_service import FIRST_SEASON, standings as championship, standings_progression, race, results, laps, pit_stops as extract_pit_stops, telemetry, weather as weather_data, schedule
from collections import defaultdict
from statistics import mean

log = logging.getLogger("apex.api")
router = APIRouter()

Year = Annotated[int, Path(ge=FIRST_SEASON, le=2100, description="Season year. OpenF1 has data from 2023.")]
YearQuery = Annotated[int, Query(ge=FIRST_SEASON, le=2100, description="Season year. OpenF1 has data from 2023.")]
Round = Annotated[int, Path(ge=1, le=40, description="1-based race weekend within the season, excluding testing.")]
RoundQuery = Annotated[int, Query(alias="round", ge=1, le=40, description="1-based race weekend within the season.")]
Session = Annotated[SessionCode, Query(description="R race, Q qualifying, S sprint, SQ sprint qualifying, FP1-FP3 practice.")]
DriverCode = Annotated[str, Path(min_length=2, max_length=3, description="Three-letter driver acronym, e.g. VER.")]

def safe(fn):
    try:
        return fn()
    except HTTPException:
        raise
    except Exception:
        log.exception("Unhandled error in API route")
        raise HTTPException(500, {"code": "internal_error", "message": "Internal server error."})

class DriverComparison(BaseModel):
    year: int = Field(ge=FIRST_SEASON, le=2100)
    round: int = Field(ge=1, le=40)
    driver_a: str = Field(min_length=2, max_length=3)
    driver_b: str = Field(min_length=2, max_length=3)

class AskRequest(BaseModel):
    question: str = Field(min_length=1, max_length=2000)
    year: int | None = Field(default=None, ge=FIRST_SEASON, le=2100)
    round: int | None = Field(default=None, ge=1, le=40)

# RACES
@router.get("/races", tags=["Races"], summary="List races for a season", response_model=RacesResponse)
def list_races(year: int = Query(2024, ge=FIRST_SEASON, le=2100)):
    return safe(lambda: {"year": year, "races": schedule(year)})

@router.get("/races/{year}/{round_number}", tags=["Races"], summary="Get race details", response_model=RaceDetailResponse)
def race_details(year: Year, round_number: Round):
    def work():
        detail = race(year, round_number)
        return {"race": detail, "sessions": detail["sessions"]}
    return safe(work)

@router.get("/races/{year}/{round_number}/results", tags=["Races"], summary="Get session results", response_model=ResultsResponse)
def race_results(year: Year, round_number: Round, session: Session = "R"):
    def work():
        ref, rows = results(year, round_number, session)
        return {"race": ref, "session": session, "results": rows}
    return safe(work)

@router.get("/races/{year}/{round_number}/laps", tags=["Races"], summary="Get lap data", response_model=LapsResponse)
def race_laps(year: Year, round_number: Round, session: Session = "R",
              driver: Annotated[str | None, Query(min_length=2, max_length=3)] = None,
              lap_from: Annotated[int | None, Query(ge=1)] = None,
              lap_to: Annotated[int | None, Query(ge=1)] = None):
    def work():
        ref, rows = laps(year, round_number, session)
        if driver: rows = [x for x in rows if x["driver"] == driver.upper()]
        if lap_from: rows = [x for x in rows if x["lap_number"] and x["lap_number"] >= lap_from]
        if lap_to: rows = [x for x in rows if x["lap_number"] and x["lap_number"] <= lap_to]
        return {"race": ref, "session": session, "laps": rows}
    return safe(work)

@router.get("/races/{year}/{round_number}/pit-stops", tags=["Races"], summary="Get pit-stop data", response_model=PitStopsResponse)
def pit_stops(year: Year, round_number: Round, session: Session = "R"):
    def work():
        ref, rows = extract_pit_stops(year, round_number, session)
        return {"race": ref, "session": session, "pit_stops": rows}
    return safe(work)

@router.get("/races/{year}/{round_number}/weather", tags=["Races"], summary="Get session weather", response_model=WeatherResponse)
def weather(year: Year, round_number: Round, session: Session = "R"):
    def work():
        ref, rows = weather_data(year, round_number, session)
        return {"race": ref, "session": session, "weather": rows}
    return safe(work)

@router.get("/races/{year}/{round_number}/sessions", tags=["Races"], summary="Get session metadata", response_model=RaceDetailResponse)
def sessions(year: Year, round_number: Round):
    return race_details(year, round_number)

# DRIVERS
@router.get("/drivers", tags=["Drivers"], summary="List drivers", response_model=DriversResponse)
def drivers(year: int = Query(2024, ge=FIRST_SEASON, le=2100), round_number: int = Query(8, alias="round", ge=1, le=40)):
    return safe(lambda: {"drivers": results(year, round_number)[1]})

@router.get("/drivers/{driver_id}", tags=["Drivers"], summary="Get driver profile")
def driver(driver_id: DriverCode, year: YearQuery = 2024, round_number: RoundQuery = 8):
    def work():
        rows = results(year, round_number)[1]
        x = next((r for r in rows if r["driver_id"] == driver_id.upper()), None)
        if not x: raise HTTPException(404, {"code": "not_found", "message": "Driver not found"})
        return x
    return safe(work)

@router.get("/drivers/{driver_id}/results", tags=["Drivers"], summary="Get driver results")
def driver_results(driver_id: DriverCode, year: YearQuery = 2024, round_number: RoundQuery = 8):
    return safe(lambda: {"driver": driver_id.upper(),
        "results": [r for r in results(year, round_number)[1] if r["driver_id"] == driver_id.upper()]})

@router.get("/drivers/{driver_id}/laps", tags=["Drivers"], summary="Get driver laps")
def driver_laps(driver_id: DriverCode, year: YearQuery = 2024, round_number: RoundQuery = 8):
    return safe(lambda: {"driver": driver_id.upper(),
        "laps": [r for r in laps(year, round_number)[1] if r["driver"] == driver_id.upper()]})

@router.get("/drivers/{driver_id}/telemetry", tags=["Drivers"], summary="Get driver telemetry", response_model=TelemetryResponse)
def driver_telemetry(driver_id: DriverCode, lap: int = Query(..., ge=1), session: Session = "R",
                     year: YearQuery = 2024,
                     round_number: RoundQuery = 8):
    return safe(lambda: lap_telemetry(year, round_number, driver_id, lap, session))

# TEAMS
@router.get("/teams", tags=["Teams"], summary="List teams")
def teams(year: YearQuery = 2024, round_number: RoundQuery = 8):
    def work():
        grouped = defaultdict(list)
        for r in results(year, round_number)[1]:
            if r["team"]: grouped[r["team"]].append(r)
        return {"teams": [{"team": k, "drivers": v} for k, v in grouped.items()]}
    return safe(work)

@router.get("/teams/{team_id}", tags=["Teams"], summary="Get team profile")
def team(team_id: str, year: YearQuery = 2024, round_number: RoundQuery = 8):
    return safe(lambda: {"team": team_id,
        "drivers": [r for r in results(year, round_number)[1] if (r["team"] or "").lower() == team_id.lower()]})

@router.get("/teams/{team_id}/results", tags=["Teams"], summary="Get team results")
def team_results(team_id: str, year: YearQuery = 2024, round_number: RoundQuery = 8):
    return safe(lambda: {"team": team_id,
        "results": [r for r in results(year, round_number)[1] if (r["team"] or "").lower() == team_id.lower()]})

# ANALYTICS
def pace_data(year, rnd):
    rows = laps(year, rnd)[1]
    g = defaultdict(list)
    for r in rows:
        t = r["lap_time_seconds"]
        if t and 60 < t < 300: g[r["driver"]].append(t)
    return {d: {"laps": len(v), "best_lap_seconds": min(v),
                "average_lap_seconds": mean(v), "median_lap_seconds": sorted(v)[len(v)//2]}
            for d, v in g.items()}

@router.get("/standings/{year}", tags=["Races"], summary="Championship standings after the latest finished race")
def standings_table(year: Year):
    return safe(lambda: championship(year))

@router.get("/standings/{year}/progression", tags=["Races"], summary="Driver points after each finished race")
def standings_history(year: Year):
    return safe(lambda: standings_progression(year))

@router.get("/analytics/pace", tags=["Analytics"], summary="Analyse race pace")
def pace(year: YearQuery = 2024, round_number: RoundQuery = 8):
    return safe(lambda: {"metrics": pace_data(year, round_number)})

@router.post("/analytics/driver-comparison", tags=["Analytics"], summary="Compare two drivers")
def comparison(body: DriverComparison):
    return safe(lambda: {"driver_a": body.driver_a.upper(), "driver_b": body.driver_b.upper(),
                         "metrics": {body.driver_a.upper(): pace_data(body.year, body.round).get(body.driver_a.upper()),
                                     body.driver_b.upper(): pace_data(body.year, body.round).get(body.driver_b.upper())}})

@router.get("/analytics/sector-times", tags=["Analytics"], summary="Get best sector times")
def sectors(year: YearQuery = 2024, round_number: RoundQuery = 8):
    def work():
        out = {}
        for r in laps(year, round_number)[1]:
            best = out.setdefault(r["driver"], {})
            for i in (1, 2, 3):
                v = r[f"sector_{i}"]
                if v is not None:
                    best[f"best_sector_{i}"] = min(v, best.get(f"best_sector_{i}", v))
        for best in out.values():
            for i in (1, 2, 3):
                best.setdefault(f"best_sector_{i}", None)
        return {"sector_times": out}
    return safe(work)

@router.get("/analytics/tyre-strategy", tags=["Analytics"], summary="Analyse tyre strategy")
def tyre_strategy(year: YearQuery = 2024, round_number: RoundQuery = 8):
    def work():
        rows = laps(year, round_number)[1]
        g = defaultdict(list)
        for r in rows:
            if r["driver"] and r["compound"]: g[r["driver"]].append(r["compound"])
        return {"strategy": {d: list(dict.fromkeys(v)) for d, v in g.items()}}
    return safe(work)

def _stint_laps(year, round_number):
    """Laps per (driver, stint), in lap order."""
    out = defaultdict(list)
    for r in sorted(laps(year, round_number)[1], key=lambda r: r["lap_number"]):
        if r["driver"] and r["stint"] is not None:
            out[(r["driver"], r["stint"])].append(r)
    return out

@router.get("/analytics/stints", tags=["Analytics"], summary="Analyse tyre stints")
def stints(year: YearQuery = 2024, round_number: RoundQuery = 8):
    def work():
        out = defaultdict(list)
        for (driver, stint), rows in _stint_laps(year, round_number).items():
            out[driver].append({"stint": stint, "compound": rows[0]["compound"],
                                "start_lap": rows[0]["lap_number"], "end_lap": rows[-1]["lap_number"],
                                "laps": len(rows)})
        return {"stints": dict(out)}
    return safe(work)

FUEL_CORRECTION = 0.03  # seconds gained per lap as fuel burns off
MIN_STINT_LAPS = 6

def _slope(points):
    n = len(points)
    mx, my = sum(x for x, _ in points) / n, sum(y for _, y in points) / n
    den = sum((x - mx) ** 2 for x, _ in points)
    return None if den == 0 else sum((x - mx) * (y - my) for x, y in points) / den

@router.get("/analytics/degradation", tags=["Analytics"], summary="Estimate tyre degradation")
def degradation(year: YearQuery = 2024, round_number: RoundQuery = 8):
    """Seconds lost per lap of tyre age for each long stint (fuel corrected); positive means the tyre is fading."""
    def work():
        stint_laps = _stint_laps(year, round_number)
        fastest = {}
        for (driver, _), rows in stint_laps.items():
            times = [r["lap_time_seconds"] for r in rows if r["lap_time_seconds"]]
            if times: fastest[driver] = min(fastest.get(driver, min(times)), min(times))
        out = []
        for (driver, stint), rows in stint_laps.items():
            clean = [r for r in rows if r["lap_time_seconds"] and r["tyre_life"] is not None
                     and not r["is_pit_out_lap"] and r["lap_time_seconds"] <= fastest[driver] * 1.07]
            if len(clean) < MIN_STINT_LAPS: continue
            slope = _slope([(r["tyre_life"], r["lap_time_seconds"]) for r in clean])
            if slope is not None:
                out.append({"driver": driver, "stint": stint, "compound": rows[0]["compound"],
                            "laps": len(clean), "seconds_per_lap": round(slope + FUEL_CORRECTION, 4)})
        return {"degradation": out}
    return safe(work)

@router.get("/analytics/position-changes", tags=["Analytics"], summary="Calculate position changes")
def position_changes(year: YearQuery = 2024, round_number: RoundQuery = 8):
    def work():
        rows = laps(year, round_number)[1]
        first, last = {}, {}
        for r in rows:
            if r["driver"] and r["position"] and r["lap_number"]:
                first.setdefault(r["driver"], r["position"]); last[r["driver"]] = r["position"]
        return {"position_changes": {d: {"start_position": first[d], "finish_position": last[d],
                "positions_gained": first[d]-last[d]} for d in first}}
    return safe(work)

@router.get("/analytics/gap-analysis", tags=["Analytics"], summary="Calculate pace gaps")
def gaps(year: YearQuery = 2024, round_number: RoundQuery = 8):
    def work():
        m = pace_data(year, round_number)
        best = min((x["median_lap_seconds"] for x in m.values()), default=None)
        return {"reference_median_seconds": best,
                "gaps": {d: x["median_lap_seconds"]-best for d, x in m.items()} if best else {}}
    return safe(work)

# TELEMETRY
def lap_telemetry(year, round_number, driver, lap, session):
    ref, meta, samples = telemetry(year, round_number, driver.upper(), lap, session)
    return {"race": ref, "session": session, **meta, "telemetry": samples}

# Fixed paths must be declared before /telemetry/{driver_id}, which would otherwise capture them.
@router.get("/telemetry/compare", tags=["Telemetry"], summary="Compare two telemetry traces", response_model=TelemetryCompareResponse)
def telemetry_compare(driver_a: Annotated[str, Query(min_length=2, max_length=3)],
                      driver_b: Annotated[str, Query(min_length=2, max_length=3)],
                      lap_a: Annotated[int, Query(ge=1)], lap_b: Annotated[int, Query(ge=1)],
                      session: Session = "R", year: int = Query(2024, ge=FIRST_SEASON, le=2100),
                      round_number: int = Query(8, alias="round", ge=1, le=40)):
    return safe(lambda: {"driver_a": lap_telemetry(year, round_number, driver_a, lap_a, session),
                         "driver_b": lap_telemetry(year, round_number, driver_b, lap_b, session)})

@router.get("/telemetry/track", tags=["Telemetry"], summary="Get track coordinates", response_model=TrackResponse)
def track(driver: Annotated[str, Query(min_length=2, max_length=3)], lap: Annotated[int, Query(ge=1)],
          session: Session = "R", year: int = Query(2024, ge=FIRST_SEASON, le=2100),
          round_number: int = Query(8, alias="round", ge=1, le=40)):
    def work():
        ref, _, samples = telemetry(year, round_number, driver.upper(), lap, session)
        return {"race": ref, "session": session, "driver": driver.upper(), "lap": lap,
                "points": [{"x": p["x"], "y": p["y"], "distance": p["distance"]} for p in samples]}
    return safe(work)

@router.get("/telemetry/{driver_id}", tags=["Telemetry"], summary="Get driver telemetry", response_model=TelemetryResponse)
def telemetry_api(driver_id: DriverCode, lap: int = Query(..., ge=1), session: Session = "R",
                  year: int = Query(2024, ge=FIRST_SEASON, le=2100),
                  round_number: int = Query(8, alias="round", ge=1, le=40)):
    return driver_telemetry(driver_id, lap, session, year, round_number)

@router.get("/telemetry/{driver_id}/lap/{lap_number}", tags=["Telemetry"], summary="Get telemetry for one lap", response_model=TelemetryResponse)
def telemetry_lap(driver_id: DriverCode, lap_number: Annotated[int, Path(ge=1)], session: Session = "R",
                  year: int = Query(2024, ge=FIRST_SEASON, le=2100),
                  round_number: int = Query(8, alias="round", ge=1, le=40)):
    return driver_telemetry(driver_id, lap_number, session, year, round_number)

# LIVE
@router.get("/live/session", tags=["Live"], summary="Live session state")
def live_session(): return {"status": "not_configured", "message": "Live ingestion is a later phase."}
@router.get("/live/leaderboard", tags=["Live"], summary="Live leaderboard")
def live_leaderboard(): return {"status": "not_configured", "leaderboard": []}
@router.get("/live/timing", tags=["Live"], summary="Live timing")
def live_timing(): return {"status": "not_configured", "timing": []}
@router.get("/live/pit-stops", tags=["Live"], summary="Live pit stops")
def live_pits(): return {"status": "not_configured", "pit_stops": []}
@router.get("/live/track-status", tags=["Live"], summary="Live track status")
def live_track_status(): return {"status": "not_configured", "track_status": None}

# AI
@router.post("/ai/ask", tags=["AI Analyst"], summary="Ask the F1 analyst")
def ai_ask(body: AskRequest):
    return {"answer": f"AI provider not configured. Received: {body.question}",
            "sources": ["APEX analytics API"]}

@router.post("/ai/race-summary", tags=["AI Analyst"], summary="Generate race summary")
def ai_summary(year: YearQuery = 2024, round_number: RoundQuery = 8):
    return safe(lambda: {"answer": f"{race(year, round_number)['event_name']} race summary: winner was "
                                    f"{results(year, round_number)[1][0]['full_name']}.",
                         "sources": ["OpenF1 race results"]})

@router.post("/ai/driver-analysis", tags=["AI Analyst"], summary="Generate driver analysis")
def ai_driver(driver_id: str = Query(..., min_length=2, max_length=3), year: YearQuery = 2024, round_number: RoundQuery = 8):
    def work():
        match = next((r for r in results(year, round_number)[1] if r["driver_id"] == driver_id.upper()), None)
        if not match:
            raise HTTPException(404, {"code": "not_found", "message": "Driver not found"})
        return {"answer": str(match), "sources": ["OpenF1 session results"]}
    return safe(work)

@router.post("/ai/strategy-analysis", tags=["AI Analyst"], summary="Generate strategy analysis")
def ai_strategy(year: YearQuery = 2024, round_number: RoundQuery = 8):
    return {"answer": "Use /analytics/tyre-strategy for structured strategy evidence.",
            "sources": ["/api/v1/analytics/tyre-strategy"]}
