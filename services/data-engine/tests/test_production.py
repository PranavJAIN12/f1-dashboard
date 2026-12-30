"""Production-readiness tests: health/readiness, security headers, error hygiene, validation, feature flags."""
from fastapi.testclient import TestClient

from app import openf1_service as svc
from app.main import app

client = TestClient(app)


def test_health_and_ready_return_safe_metadata():
    health = client.get("/health")
    assert health.status_code == 200
    assert health.json()["status"] == "ok"
    assert health.headers.get("X-Content-Type-Options") == "nosniff"
    assert health.headers.get("X-Frame-Options") == "DENY"
    assert health.headers.get("X-Request-ID")

    ready = client.get("/ready")
    assert ready.status_code == 200
    body = ready.json()
    assert body["status"] == "ready"
    assert body["cache_mode"] in ("disk", "memory")
    assert isinstance(body["ai_chat_enabled"], bool)
    assert "OLLAMA" not in str(body).upper()


def test_safe_error_does_not_leak_exception_details(monkeypatch):
    def boom(year):
        raise RuntimeError("secret-internal-token-12345")

    monkeypatch.setattr("app.api.routes.schedule", boom)
    res = client.get("/api/v1/races?year=2024")
    assert res.status_code == 500
    assert "secret-internal-token-12345" not in res.text
    assert res.json()["detail"]["code"] == "internal_error"


def test_query_validation_rejects_out_of_range_season_and_round():
    assert client.get("/api/v1/teams?year=2020&round=1").status_code == 422
    assert client.get("/api/v1/teams?year=2024&round=99").status_code == 422
    assert client.get("/api/v1/analytics/pace?year=2022&round=1").status_code == 422
    assert client.get("/api/v1/analytics/tyre-strategy?year=2024&round=0").status_code == 422
    assert client.post(
        "/api/v1/analytics/driver-comparison",
        json={"year": 2020, "round": 1, "driver_a": "VER", "driver_b": "HAM"},
    ).status_code == 422


def test_chat_endpoints_return_503_when_disabled(monkeypatch):
    monkeypatch.setenv("ENABLE_AI_CHAT", "false")
    status = client.get("/api/v1/chat/status")
    assert status.status_code == 503
    assert status.json()["detail"]["code"] == "ai_chat_disabled"

    chat = client.post("/api/v1/chat", json={"messages": [{"role": "user", "content": "hi"}]})
    assert chat.status_code == 503
    assert chat.json()["detail"]["code"] == "ai_chat_disabled"

    suggestions = client.post(
        "/api/v1/chat/suggestions",
        json={"messages": [{"role": "user", "content": "hi"}]},
    )
    assert suggestions.status_code == 503
    assert suggestions.json()["detail"]["code"] == "ai_chat_disabled"


def test_memory_cache_works_when_disk_disabled(monkeypatch):
    monkeypatch.setattr(svc, "_disk_cache_enabled", False)
    key = "test-mem-cache-key"
    svc._mem_cache.pop(key, None)
    svc._write_cache(key, svc.CACHE / f"{key}.json", [{"ok": True}])
    assert svc._read_cache(key, svc.CACHE / f"{key}.json", 60) == [{"ok": True}]
    svc._mem_cache.pop(key, None)


def test_provider_non_retryable_error_fails_fast(monkeypatch):
    calls = []

    class FakeResp:
        status_code = 400
        headers = {}

    class FakeClient:
        def get(self, url):
            calls.append(url)
            return FakeResp()

    monkeypatch.setattr(svc, "_client", FakeClient())
    monkeypatch.setattr(svc, "_throttle", lambda: None)
    try:
        svc._get_json("https://example.invalid/bad")
    except svc.ProviderError as exc:
        assert exc.status_code == 502
        assert exc.detail["code"] == "upstream_error"
    else:
        raise AssertionError("Expected ProviderError")
    assert len(calls) == 1
