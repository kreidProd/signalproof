# Multi-stage build for CommandDesk Cloud (Axum + SQLite + PWA frontend)
FROM node:22-slim AS web
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY index.html tsconfig.json vite.config.ts eslint.config.js ./
COPY public ./public
COPY src ./src
RUN npm run build

FROM rust:bookworm AS rust
WORKDIR /app/src-tauri
RUN apt-get update && apt-get install -y --no-install-recommends \
    pkg-config libssl-dev libwebkit2gtk-4.1-dev libgtk-3-dev \
    libayatana-appindicator3-dev librsvg2-dev \
    && rm -rf /var/lib/apt/lists/*
COPY src-tauri/Cargo.toml src-tauri/Cargo.lock ./
COPY src-tauri/src ./src
COPY src-tauri/migrations ./migrations
COPY src-tauri/tests ./tests
COPY src-tauri/tauri.conf.json src-tauri/build.rs ./
COPY src-tauri/icons ./icons
RUN cargo build --release --bin local_api

FROM debian:bookworm-slim AS runtime
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates curl python3 libwebkit2gtk-4.1-0 libgtk-3-0 \
    && rm -rf /var/lib/apt/lists/*
COPY --from=rust /app/src-tauri/target/release/local_api /usr/local/bin/local_api
COPY --from=web /app/dist /app/dist
COPY scripts/reboot_sop_runner.py scripts/reboot_client_connectors.py /app/scripts/

ENV COMMANDDESK_BIND=0.0.0.0
ENV PORT=4141
ENV COMMANDDESK_DIST_DIR=/app/dist
ENV COMMANDDESK_DB_PATH=/tmp/commanddesk.db

EXPOSE 4141
CMD ["local_api"]
