#!/usr/bin/env bash
set -euo pipefail

DRY_RUN="${DRY_RUN:-0}"
HETZNER_HOST="${HETZNER_HOST:-}"
HETZNER_USER="${HETZNER_USER:-root}"
DEPLOY_DIR="${DEPLOY_DIR:-/opt/signalproof}"
SIDECAR_MAX_RAM="3200m"

usage() {
  cat <<'EOF'
Usage: deploy_hetzner.sh [--dry-run] [--host <hostname>] [--user <ssh-user>]
Deploys SignalProof control-plane and sidecar onto a 4 GB Hetzner node.
EOF
}

parse_args() {
  while [[ $# -gt 0 ]]; do
    case "$1" in
      --dry-run)
        DRY_RUN=1
        shift
        ;;
      --host)
        HETZNER_HOST="${2:?Missing value for --host}"
        shift 2
        ;;
      --user)
        HETZNER_USER="${2:?Missing value for --user}"
        shift 2
        ;;
      -h|--help)
        usage
        exit 0
        ;;
      *)
        echo "Unknown argument: $1" >&2
        usage >&2
        exit 1
        ;;
    esac
  done
}

run_cmd() {
  if [[ "${DRY_RUN}" == "1" ]]; then
    echo "[dry-run] $*"
  else
    "$@"
  fi
}

main() {
  parse_args "$@"

  if [[ -z "${HETZNER_HOST}" ]]; then
    if [[ "${DRY_RUN}" == "1" ]]; then
      HETZNER_HOST="example-4gb-hetzner.internal"
    else
      echo "HETZNER_HOST or --host is required" >&2
      exit 1
    fi
  fi

  local remote="${HETZNER_USER}@${HETZNER_HOST}"
  echo "Deploying SignalProof to ${remote} (sidecar mem_limit=${SIDECAR_MAX_RAM})"

  run_cmd ssh "${remote}" "mkdir -p ${DEPLOY_DIR}"
  run_cmd rsync -az --delete \
    --exclude ".git" \
    --exclude ".venv" \
    --exclude "target" \
    --exclude "web-ops/node_modules" \
    ./ "${remote}:${DEPLOY_DIR}/"

  run_cmd ssh "${remote}" \
    "cd ${DEPLOY_DIR} && SIDECAR_MEM_LIMIT=${SIDECAR_MAX_RAM} docker compose up -d --build"

  run_cmd ssh "${remote}" \
    "curl -fsS http://127.0.0.1:8090/healthz && curl -fsS http://127.0.0.1:8080/healthz"

  echo "SignalProof deployment complete."
}

main "$@"
