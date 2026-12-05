FROM rust:1-slim-bookworm AS builder
WORKDIR /app

COPY Cargo.toml Cargo.lock ./
COPY crates/control-plane/Cargo.toml ./crates/control-plane/Cargo.toml
COPY crates/control-plane/src ./crates/control-plane/src
COPY crates/control-plane/templates ./crates/control-plane/templates

RUN cargo build --release --bin control-plane

FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/*
COPY --from=builder /app/target/release/control-plane /usr/local/bin/control-plane

EXPOSE 8080
ENV CONTROL_PLANE_BIND=0.0.0.0:8080
CMD ["control-plane"]
