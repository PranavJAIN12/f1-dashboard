from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def lap(n, stint, compound, tyre_life, seconds, driver="VER", pit_out=False):
    return {"driver": driver, "lap_number": n, "stint": stint, "compound": compound, "tyre_life": tyre_life,
            "lap_time_seconds": seconds, "is_pit_out_lap": pit_out, "position": 1}


def patch_laps(monkeypatch):
    # Stint 1: 8 laps losing 0.1 s per lap of tyre age; stint 2: too short to estimate.
    rows = [lap(i, 1, "SOFT", i, 90 + 0.1 * i) for i in range(1, 9)]
    rows += [lap(9, 2, "HARD", 1, 95, pit_out=True), lap(10, 2, "HARD", 2, 91)]
    monkeypatch.setattr("app.api.routes.laps", lambda y, r: ({}, rows))


def test_stints_group_laps_by_stint(monkeypatch):
    patch_laps(monkeypatch)
    body = client.get("/api/v1/analytics/stints?year=2024&round=1").json()
    assert body["stints"]["VER"] == [
        {"stint": 1, "compound": "SOFT", "start_lap": 1, "end_lap": 8, "laps": 8},
        {"stint": 2, "compound": "HARD", "start_lap": 9, "end_lap": 10, "laps": 2},
    ]


def test_degradation_is_fuel_corrected_and_skips_short_stints(monkeypatch):
    patch_laps(monkeypatch)
    items = client.get("/api/v1/analytics/degradation?year=2024&round=1").json()["degradation"]
    assert len(items) == 1 and items[0]["compound"] == "SOFT" and items[0]["laps"] == 8
    assert abs(items[0]["seconds_per_lap"] - 0.13) < 1e-6


def test_standings_use_the_latest_race_championship_tables(monkeypatch):
    from types import SimpleNamespace as NS

    from app import openf1_service as svc
    from app import openf1_schemas as s

    session = NS(session_key=1, date_end=None)
    monkeypatch.setattr(svc, "_completed_races", lambda y: [(1, NS(meeting_name="Bahrain GP"), session)])
    monkeypatch.setattr(svc, "_ttl", lambda sess: 1)
    monkeypatch.setattr(svc, "_drivers", lambda sess: {
        1: NS(driver_number=1, name_acronym="VER", full_name="Max Verstappen", team_name="Red Bull Racing", team_colour="3671C6")})

    def fake_fetch(endpoint, model, ttl, **params):
        if endpoint == "championship_drivers":
            return [s.ChampionshipDriver(driver_number=1, points_current=26, position_current=1)]
        return [s.ChampionshipTeam(team_name="Red Bull Racing", points_current=44, position_current=1)]

    monkeypatch.setattr(svc, "fetch", fake_fetch)
    body = client.get("/api/v1/standings/2024").json()
    assert body["round"] == 1 and body["event_name"] == "Bahrain GP"
    assert body["drivers"][0] | {} == {"position": 1, "abbreviation": "VER", "full_name": "Max Verstappen",
                                       "team": "Red Bull Racing", "team_colour": "3671C6", "points": 26}
    assert body["constructors"] == [{"position": 1, "team": "Red Bull Racing", "team_colour": "3671C6", "points": 44}]
