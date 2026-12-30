"""Streaming chat endpoint: Ollama model + the F1 MCP tools, delivered as server-sent events.

POST /api/v1/chat   body: {"messages": [{"role": "user", "content": "..."}], "model": optional}
GET  /api/v1/chat/status

The browser sends the conversation so far; the server runs the tool-calling loop against the
MCP server and streams everything as it happens. Event types (`event:` name, JSON `data:`):

  sources      {"sources": [{"source", "score"}]}       knowledge-base excerpts given to the model (RAG)
  token        {"content": str}                         answer text delta
  thinking     {"content": str}                         reasoning delta (models that expose it)
  tool_call    {"id", "name", "arguments"}              the model asked for a tool
  tool_result  {"id", "name", "is_error", "content"}    full tool output (not truncated)
  done         {"model", "rounds"}                      finished
  error        {"message"}                              failed; the stream ends
"""
from __future__ import annotations

import asyncio
import json
import logging
import os
import time
from datetime import date
from typing import Any, AsyncIterator, Literal

from fastapi import APIRouter, HTTPException
from fastapi.responses import StreamingResponse
from mcp import Client
from pydantic import BaseModel, Field, model_validator

from app import ollama, rag
from app.mcp.server import mcp

log = logging.getLogger("apex.chat")
router = APIRouter()

MAX_TOOL_ROUNDS = 8

# Historical race data does not change, so identical tool calls within a few minutes reuse the result.
TOOL_CACHE_TTL = 600.0
TOOL_CACHE_MAX = 128
_tool_cache: dict[tuple[str, str], tuple[float, str]] = {}
_warmed: set[str] = set()


def ai_chat_enabled() -> bool:
    return os.getenv("ENABLE_AI_CHAT", "true").strip().lower() in ("1", "true", "yes", "on")


def _require_chat_enabled() -> None:
    if not ai_chat_enabled():
        raise HTTPException(
            503,
            {"code": "ai_chat_disabled", "message": "AI chat is disabled in this deployment."},
        )


def _prune_tool_cache(now: float) -> None:
    expired = [k for k, (ts, _) in _tool_cache.items() if now - ts >= TOOL_CACHE_TTL]
    for k in expired:
        _tool_cache.pop(k, None)
    while len(_tool_cache) >= TOOL_CACHE_MAX:
        oldest = min(_tool_cache, key=lambda k: _tool_cache[k][0])
        _tool_cache.pop(oldest, None)

SYSTEM_PROMPT = """You are the APEX Formula 1 analyst. Today is {today}.
Answer using the tools provided; they return real OpenF1 data for completed sessions from 2023 onwards.
- Never invent results, lap times or statistics. If neither a tool nor the knowledge base supports an answer, say you don't know instead of guessing.
- Rounds are race-weekend numbers within a season. If you only know a race name or date, call list_races first to find its round.
- Drivers are identified by 3-letter codes (VER, HAM, LEC, NOR, ...). Teams by name (e.g. Red Bull Racing).
- Prefer the smallest tool that answers the question. Telemetry tools return very large responses; use them only when the user asks about telemetry.
- If a tool returns an error, read it, fix the arguments and try again, or explain the limitation.
- Lap times are in seconds. Keep answers concise and cite the race and session you used."""

RAG_PROMPT = """Knowledge base excerpts relevant to the question (rules, strategy, terminology, dashboard info):
{context}

Use them for general F1 knowledge and mention the topic when you rely on them. They are not race data: results and statistics must still come from the tools."""


class ChatMessage(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(min_length=1, max_length=20000)


class ChatRequest(BaseModel):
    messages: list[ChatMessage] = Field(min_length=1, max_length=100)
    model: str | None = Field(None, description="Ollama model name; defaults to OLLAMA_MODEL.")

    @model_validator(mode="after")
    def last_is_user(self):
        if self.messages[-1].role != "user":
            raise ValueError("The last message must be from the user.")
        return self


def sse(event: str, data: dict[str, Any]) -> str:
    return f"event: {event}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n"


def ollama_tools(tools) -> list[dict[str, Any]]:
    return [{"type": "function", "function": {
        "name": t.name, "description": t.description or "", "parameters": t.input_schema,
    }} for t in tools]


def result_text(result) -> str:
    return "\n".join(c.text for c in result.content if getattr(c, "type", None) == "text")


async def run_chat(request: ChatRequest) -> AsyncIterator[dict[str, Any]]:
    """The tool-calling loop. Yields (event, data) pairs."""
    model = request.model or ollama.OLLAMA_MODEL
    convo: list[dict[str, Any]] = [{"role": "system", "content": SYSTEM_PROMPT.format(today=date.today().isoformat())}]

    # RAG: ground general F1 knowledge (rules, strategy, glossary) in the knowledge base.
    # The previous user turn is included so short follow-ups ("and in the wet?") still retrieve well.
    user_turns = [m.content for m in request.messages if m.role == "user"]
    try:
        chunks = await rag.retrieve(" ".join(user_turns[-2:]))
    except Exception:
        log.exception("RAG retrieval failed; continuing without context")
        chunks = []
    if chunks:
        context = "\n\n".join(f"[{c.source}]\n{c.text}" for c in chunks)
        convo.append({"role": "system", "content": RAG_PROMPT.format(context=context)})

    convo += [m.model_dump() for m in request.messages]

    used_tools = False
    async with Client(mcp) as tool_client, ollama.new_client() as http:
        tools = ollama_tools((await tool_client.list_tools()).tools)

        for round_number in range(1, MAX_TOOL_ROUNDS + 1):
            content, thinking, calls = "", "", []
            usage = {"prompt_tokens": 0, "completion_tokens": 0}
            try:
                async for chunk in ollama.stream_chat(http, model, convo, tools):
                    msg = chunk.get("message") or {}
                    if msg.get("thinking"):
                        thinking += msg["thinking"]
                        yield "thinking", {"content": msg["thinking"]}
                    if msg.get("content"):
                        content += msg["content"]
                        yield "token", {"content": msg["content"]}
                    calls += msg.get("tool_calls") or []
                    if chunk.get("done"):
                        usage = {"prompt_tokens": chunk.get("prompt_eval_count") or 0,
                                 "completion_tokens": chunk.get("eval_count") or 0}
            except ollama.OllamaError as e:
                # Handled here: raised inside the MCP client context it would surface as an ExceptionGroup.
                yield "error", {"message": str(e)}
                return

            if not calls:
                cited = rag.cited_sources(chunks, content, used_tools=used_tools)
                if cited:
                    yield "sources", {"sources": [{"source": c.source, "score": c.score} for c in cited]}
                yield "done", {"model": model, "rounds": round_number, "usage": usage}
                return

            assistant: dict[str, Any] = {"role": "assistant", "content": content, "tool_calls": calls}
            if thinking:
                assistant["thinking"] = thinking
            convo.append(assistant)

            for index, call in enumerate(calls):
                fn = call.get("function") or {}
                name, arguments = fn.get("name", ""), fn.get("arguments") or {}
                call_id = call.get("id") or f"call_{round_number}_{index}"
                yield "tool_call", {"id": call_id, "name": name, "arguments": arguments}
                used_tools = True
                cache_key = (name, json.dumps(arguments, sort_keys=True, default=str))
                cached = _tool_cache.get(cache_key)
                if cached and time.monotonic() - cached[0] < TOOL_CACHE_TTL:
                    text, is_error = cached[1], False
                else:
                    try:
                        result = await tool_client.call_tool(name, arguments)
                        text, is_error = result_text(result), bool(result.is_error)
                    except Exception as e:  # unknown tool, bad arguments from the model, etc.
                        text, is_error = f"Tool call failed: {e}", True
                    if not is_error:
                        now = time.monotonic()
                        _prune_tool_cache(now)
                        _tool_cache[cache_key] = (now, text)
                yield "tool_result", {"id": call_id, "name": name, "is_error": is_error, "content": text}
                convo.append({"role": "tool", "tool_name": name, "content": text})

    yield "error", {"message": f"Stopped after {MAX_TOOL_ROUNDS} tool rounds without a final answer."}


async def event_stream(request: ChatRequest) -> AsyncIterator[str]:
    try:
        async for event, data in run_chat(request):
            yield sse(event, data)
    except ollama.OllamaError as e:
        yield sse("error", {"message": str(e)})
    except Exception:
        log.exception("chat stream failed")
        yield sse("error", {"message": "Unexpected error while generating the answer."})


@router.post("/chat", tags=["Chat"], summary="Chat with the F1 analyst (server-sent events stream)")
async def chat(body: ChatRequest):
    _require_chat_enabled()
    return StreamingResponse(event_stream(body), media_type="text/event-stream",
                             headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


class SuggestRequest(BaseModel):
    messages: list[ChatMessage] = Field(min_length=1, max_length=100)


@router.post("/chat/suggestions", tags=["Chat"], summary="Suggest follow-up questions for a conversation")
async def chat_suggestions(body: SuggestRequest):
    _require_chat_enabled()
    transcript = "\n".join(f"{m.role}: {m.content[:1500]}" for m in body.messages[-4:])
    data = await ollama.complete_json(
        ollama.OLLAMA_MODEL,
        "Here is the end of a conversation with a Formula 1 assistant:\n" + transcript +
        '\n\nSuggest 3 short follow-up questions the user could ask next (max 10 words each). '
        'Reply as JSON: {"suggestions": ["...", "...", "..."]}')
    items = data.get("suggestions") if isinstance(data, dict) else None
    clean = [str(q).strip() for q in items if str(q).strip()][:3] if isinstance(items, list) else []
    return {"suggestions": clean}


@router.get("/chat/status", tags=["Chat"], summary="Check Ollama connectivity and the configured model")
async def chat_status():
    _require_chat_enabled()
    async with ollama.new_client() as http:
        try:
            models = await ollama.list_models(http)
        except ollama.OllamaError as e:
            raise HTTPException(503, {"code": "ollama_unavailable", "message": str(e)})
    configured = ollama.OLLAMA_MODEL
    if configured not in _warmed:
        _warmed.add(configured)
        asyncio.create_task(ollama.warm(configured))
    available = configured in models or f"{configured}:latest" in models
    return {"ollama_url": ollama.OLLAMA_BASE_URL, "model": configured, "model_available": available,
            "models": models, "num_ctx": ollama.OLLAMA_NUM_CTX}
