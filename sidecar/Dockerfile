FROM mcr.microsoft.com/playwright/python:v1.50.0-noble

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1

WORKDIR /app

RUN groupadd --gid 10001 signalproof \
    && useradd --uid 10001 --gid 10001 --create-home --shell /bin/bash signalproof

RUN pip install --no-cache-dir \
    "playwright==1.50.0" \
    "fastapi>=0.115.0" \
    "uvicorn[standard]>=0.30.0" \
    "httpx>=0.27.0" \
    "pydantic>=2.8.0"

COPY --chown=signalproof:signalproof . /app/sidecar/

USER signalproof

EXPOSE 8001

CMD ["uvicorn", "sidecar.app:app", "--host", "0.0.0.0", "--port", "8001"]
