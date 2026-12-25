"""Retrieval-augmented generation for the F1 chat assistant.

The knowledge base is the Markdown files in `knowledge/` (one chunk per `# Heading` section).
`retrieve()` is the single entry point `app/api/chat.py` calls before it builds the conversation.

Retrieval is hybrid with graceful degradation:
  - Embeddings come from Ollama (`RAG_EMBED_MODEL`, default `nomic-embed-text`; `ollama pull` it once)
    and are ranked by cosine similarity.
  - If the embedding model is unavailable, a keyword (TF-IDF) ranking over the same chunks is used,
    so chat never breaks because of RAG. Embedding is retried after `RAG_RETRY_SECONDS`.
"""
from __future__ import annotations

import logging
import math
import os
import re
import time
from collections import Counter
from dataclasses import dataclass, field
from pathlib import Path

import httpx
import numpy as np

from app import ollama

log = logging.getLogger("apex.rag")

KNOWLEDGE_DIR = Path(os.getenv("RAG_KNOWLEDGE_DIR", Path(__file__).resolve().parent.parent / "knowledge"))
EMBED_MODEL = os.getenv("RAG_EMBED_MODEL", "nomic-embed-text")
MIN_SIMILARITY = float(os.getenv("RAG_MIN_SIMILARITY", "0.5"))
RELATIVE_MARGIN = 0.04
RETRY_SECONDS = float(os.getenv("RAG_RETRY_SECONDS", "60"))

STOPWORDS = frozenset(
    "the and for are but not you all can had her was one our out has have how what when who why with "
    "that this from they will would there their about which does did into than then them these those "
    "been being were your more some any also very just like tell give show explain".split()
)


@dataclass
class RagChunk:
    text: str
    source: str
    score: float = 0.0


@dataclass
class _Index:
    chunks: list[RagChunk] = field(default_factory=list)
    term_counts: list[Counter] = field(default_factory=list)
    doc_freq: Counter = field(default_factory=Counter)
    vectors: np.ndarray | None = None  # L2-normalised, one row per chunk
    embed_retry_at: float = 0.0


_index: _Index | None = None


def tokenize(text: str) -> list[str]:
    return [t for t in re.findall(r"[a-z0-9]+", text.lower()) if len(t) > 2 and t not in STOPWORDS]


def load_chunks(directory: Path = KNOWLEDGE_DIR) -> list[RagChunk]:
    """Split every Markdown file into one chunk per top-level heading."""
    chunks: list[RagChunk] = []
    for path in sorted(directory.glob("*.md")):
        for section in re.split(r"^# ", path.read_text(encoding="utf-8"), flags=re.M):
            title, _, body = section.partition("\n")
            if title.strip() and body.strip():
                chunks.append(RagChunk(text=f"{title.strip()}\n{body.strip()}", source=f"{path.stem} › {title.strip()}"))
    return chunks


def _get_index() -> _Index:
    global _index
    if _index is None:
        idx = _Index(chunks=load_chunks())
        for chunk in idx.chunks:
            counts = Counter(tokenize(chunk.text))
            idx.term_counts.append(counts)
            idx.doc_freq.update(counts.keys())
        _index = idx
    return _index


def reset() -> None:
    """Drop the in-memory index (used after editing the knowledge base, and by tests)."""
    global _index
    _index = None


async def embed(texts: list[str]) -> np.ndarray:
    """Embed texts with Ollama; returns an L2-normalised (n, dim) array."""
    async with httpx.AsyncClient(base_url=ollama.OLLAMA_BASE_URL, timeout=httpx.Timeout(60, connect=3)) as http:
        res = await http.post("/api/embed", json={"model": EMBED_MODEL, "input": texts})
        res.raise_for_status()
    vectors = np.asarray(res.json()["embeddings"], dtype=np.float32)
    if vectors.ndim != 2 or len(vectors) != len(texts):
        raise ValueError("Unexpected embedding response shape.")
    return vectors / np.maximum(np.linalg.norm(vectors, axis=1, keepdims=True), 1e-9)


async def _ensure_vectors(idx: _Index) -> bool:
    if idx.vectors is not None:
        return True
    if not idx.chunks or time.monotonic() < idx.embed_retry_at:
        return False
    try:
        idx.vectors = await embed([c.text for c in idx.chunks])
        return True
    except (httpx.HTTPError, ValueError, KeyError) as e:
        idx.embed_retry_at = time.monotonic() + RETRY_SECONDS
        log.warning("RAG embeddings unavailable (%s); using keyword retrieval.", e)
        return False


def _keyword_search(idx: _Index, query: str, top_k: int) -> list[RagChunk]:
    terms = set(tokenize(query))
    n = len(idx.chunks)
    scored: list[tuple[float, int]] = []
    for i, counts in enumerate(idx.term_counts):
        length = sum(counts.values()) or 1
        score = sum(
            (counts[t] / length) * math.log(1 + n / idx.doc_freq[t]) for t in terms if t in counts
        )
        if score > 0:
            scored.append((score, i))
    scored.sort(reverse=True)
    best = scored[0][0] if scored else 1.0
    # Scores are normalised to 0..1 relative to the best match; drop weak tails.
    return [RagChunk(idx.chunks[i].text, idx.chunks[i].source, round(s / best, 3))
            for s, i in scored[:top_k] if s / best >= 0.3]


async def retrieve(query: str, *, top_k: int = 4) -> list[RagChunk]:
    """Return the most relevant knowledge-base chunks for `query` (empty list = no context)."""
    idx = _get_index()
    if not idx.chunks or not query.strip():
        return []
    if await _ensure_vectors(idx):
        try:
            q = (await embed([query]))[0]
        except (httpx.HTTPError, ValueError, KeyError):
            return _keyword_search(idx, query, top_k)
        sims = idx.vectors @ q
        order = np.argsort(-sims)[:top_k]
        # Keep only chunks close to the best match so loosely related excerpts are not cited.
        cutoff = max(MIN_SIMILARITY, float(sims[order[0]]) - RELATIVE_MARGIN)
        return [RagChunk(idx.chunks[i].text, idx.chunks[i].source, round(float(sims[i]), 3))
                for i in order if sims[i] >= cutoff]
    return _keyword_search(idx, query, top_k)


def cited_sources(chunks: list[RagChunk], answer: str, *, used_tools: bool) -> list[RagChunk]:
    """Chunks the answer actually draws on: their heading words appear in it.

    When live-data tools were called the answer comes from them, so a chunk must also be a strong match.
    """
    words = set(tokenize(answer))
    cited = []
    for chunk in chunks:
        heading = tokenize(chunk.source.split("›")[-1])
        if heading and words.issuperset(heading) and (not used_tools or chunk.score >= 0.6):
            cited.append(chunk)
    return cited
