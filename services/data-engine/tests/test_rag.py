"""Tests for knowledge-base retrieval and its chat integration (Ollama embeddings replaced by fakes)."""
import asyncio
import json

import httpx
import numpy as np
import pytest
from fastapi.testclient import TestClient

from app import ollama, rag
from app.main import app


@pytest.fixture(autouse=True)
def fresh_index():
    rag.reset()
    yield
    rag.reset()


def embeddings_down(monkeypatch):
    async def down(texts):
        raise httpx.ConnectError("down")

    monkeypatch.setattr(rag, "embed", down)


def test_knowledge_base_is_chunked_by_heading():
    chunks = rag.load_chunks()
    assert len(chunks) >= 10
    assert any(c.source == "regulations › Points system" for c in chunks)


def test_keyword_fallback_finds_the_right_chunk(monkeypatch):
    embeddings_down(monkeypatch)
    top = asyncio.run(rag.retrieve("How does the undercut work in pit stop strategy?"))
    assert "strategy-and-tyres › Undercut and overcut" in [c.source for c in top]


def test_irrelevant_or_trivial_queries_return_nothing(monkeypatch):
    embeddings_down(monkeypatch)
    assert asyncio.run(rag.retrieve("hi")) == []
    assert asyncio.run(rag.retrieve("xyzzy plugh")) == []


def test_vector_search_ranks_by_cosine_similarity(monkeypatch):
    chunks = rag.load_chunks()
    target = next(i for i, c in enumerate(chunks) if c.source.endswith("DRS"))

    async def fake_embed(texts):
        out = np.zeros((len(texts), len(chunks)), dtype=np.float32)
        if len(texts) == 1:
            out[0, target] = 1.0
        else:
            out[np.arange(len(texts)), np.arange(len(texts))] = 1.0
        return out

    monkeypatch.setattr(rag, "embed", fake_embed)
    result = asyncio.run(rag.retrieve("anything"))
    assert [c.source for c in result] == [chunks[target].source] and result[0].score == 1.0


def test_chat_streams_sources_and_injects_context(monkeypatch):
    embeddings_down(monkeypatch)
    sent = []

    async def fake_stream(http, model, messages, tools):
        sent.append(messages)
        yield {"message": {"content": "The points system awards 25-18-15 to the top three."}, "done": True}

    monkeypatch.setattr(ollama, "stream_chat", fake_stream)
    res = TestClient(app).post("/api/v1/chat", json={"messages": [
        {"role": "user", "content": "What is the points system for a Grand Prix?"}]})
    blocks = [b.split("\n", 1) for b in res.text.strip().split("\n\n")]
    assert blocks[-2][0] == "event: sources"
    sources = json.loads(blocks[-2][1].removeprefix("data: "))["sources"]
    assert sources[0]["source"] == "regulations › Points system"
    assert any(m["role"] == "system" and "25-18-15" in m["content"] for m in sent[0])
