"""Retrieval-augmented generation for the F1 chat assistant.

Scaffold only. `retrieve()` is the single entry point `app/api/chat.py` calls before it builds
the conversation; its default implementation returns no chunks, which is a no-op, so the chat
endpoint and its tests keep working unmodified until this is filled in.

Fill in:
  - `embed`    one string -> one embedding vector (pick a model/provider).
  - `ingest`   chunk, embed and upsert documents into a vector store (pgvector, Chroma, FAISS, ...).
  - `retrieve` embed the query, run similarity search, return the top matches as `RagChunk`s.

Keep `retrieve`'s signature and return type stable so the chat endpoint does not need to change
again once this is implemented.
"""
from __future__ import annotations

from dataclasses import dataclass


@dataclass
class RagChunk:
    text: str
    source: str
    score: float = 0.0


def embed(text: str) -> list[float]:
    """Embed a single string. Plug in the embedding model/provider here."""
    raise NotImplementedError("Wire up an embedding model/provider here.")


def ingest(documents: list[dict[str, str]]) -> None:
    """Chunk, embed and upsert documents (each e.g. {"text": ..., "source": ...})."""
    raise NotImplementedError("Wire up a vector store here.")


def retrieve(query: str, *, top_k: int = 5) -> list[RagChunk]:
    """Return the most relevant chunks for `query`. Empty list = no RAG context (default, no-op)."""
    return []
