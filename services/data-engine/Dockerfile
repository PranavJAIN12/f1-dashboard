FROM python:3.12-slim AS builder

ENV PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

WORKDIR /build
COPY requirements.txt .
RUN python -m venv /opt/venv \
    && /opt/venv/bin/pip install --upgrade pip \
    && /opt/venv/bin/pip install -r requirements.txt

FROM python:3.12-slim AS runtime

ENV PATH="/opt/venv/bin:$PATH" \
    PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    OPENF1_CACHE_DIR=/app/cache \
    ENABLE_AI_CHAT=false \
    LOG_LEVEL=INFO

RUN groupadd --system apex && useradd --system --gid apex --home-dir /app apex \
    && mkdir -p /app/cache \
    && chown -R apex:apex /app

WORKDIR /app
COPY --from=builder /opt/venv /opt/venv
COPY --chown=apex:apex app ./app
COPY --chown=apex:apex knowledge ./knowledge

USER apex
EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
    CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/health', timeout=3)"

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--proxy-headers"]
