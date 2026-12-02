#!/usr/bin/env bash
set -euo pipefail

DRY_RUN="${DRY_RUN:-0}"
GCP_PROJECT="${GCP_PROJECT:-}"
GCP_REGION="${GCP_REGION:-us-central1}"
GCP_ZONE="${GCP_ZONE:-us-central1-a}"
VM_NAME="${VM_NAME:-signalproof-vm}"
IP_NAME="${IP_NAME:-signalproof-ip}"
DEPLOY_DIR="${DEPLOY_DIR:-/opt/signalproof}"
SIDECAR_MAX_RAM="${SIDECAR_MAX_RAM:-3200m}"
SIDECAR_MAX_CONTEXTS="${SIDECAR_MAX_CONTEXTS:-}"
CO_TENANT="${CO_TENANT:-0}"
CONTROL_PLANE_PORT="${CONTROL_PLANE_PORT:-8090}"
SIDECAR_HOST_PORT="${SIDECAR_HOST_PORT:-18001}"
USE_IAP="${USE_IAP:-1}"
DOMAIN="${DOMAIN:-}"

usage() {
  cat <<'EOF'
Usage: deploy_gcp.sh [--dry-run] [--co-tenant] [--no-iap]
                     [--project <id>] [--region <region>] [--zone <zone>]
                     [--vm-name <name>] [--ip-name <name>] [--domain <host>]
                     [--control-plane-port <port>]
Provisions a GCP e2-medium VM (2 vCPU, 4 GB RAM, Ubuntu 24.04), reserves a static IP,
opens HTTP/HTTPS firewall ports, and deploys SignalProof via Docker Compose.
With --co-tenant, skips Caddy (host Caddy owns :80/:443), binds control-plane to
127.0.0.1:<port> (default 8090) and sidecar to 127.0.0.1:18001, and defaults
SIDECAR_MAX_CONTEXTS=2.
EOF
}

parse_args() {
  while [[ $# -gt 0 ]]; do
    case "$1" in
      --dry-run) DRY_RUN=1; shift ;;
      --co-tenant) CO_TENANT=1; shift ;;
      --no-iap) USE_IAP=0; shift ;;
      --project) GCP_PROJECT="${2:?Missing --project}"; shift 2 ;;
      --region) GCP_REGION="${2:?Missing --region}"; shift 2 ;;
      --zone) GCP_ZONE="${2:?Missing --zone}"; shift 2 ;;
      --vm-name) VM_NAME="${2:?Missing --vm-name}"; shift 2 ;;
      --ip-name) IP_NAME="${2:?Missing --ip-name}"; shift 2 ;;
      --domain) DOMAIN="${2:?Missing --domain}"; shift 2 ;;
      --control-plane-port) CONTROL_PLANE_PORT="${2:?Missing --control-plane-port}"; shift 2 ;;
      -h|--help) usage; exit 0 ;;
      *) echo "Unknown argument: $1" >&2; usage >&2; exit 1 ;;
    esac
  done
}

resolve_domain() {
  if [[ -n "${DOMAIN}" ]]; then
    return
  fi
  if [[ -f ".env" ]]; then
    local pub_url
    pub_url="$(grep -E '^PUBLIC_BASE_URL=' .env | head -n1 | cut -d= -f2- | tr -d '[:space:]' || true)"
    if [[ -n "${pub_url}" ]]; then
      DOMAIN="${pub_url#https://}"
      DOMAIN="${DOMAIN#http://}"
      DOMAIN="${DOMAIN%%/*}"
    fi
  fi
  DOMAIN="${DOMAIN:-reports.signalproof.io}"
}

run_cmd() {
  if [[ "${DRY_RUN}" == "1" ]]; then
    echo "[dry-run] $*"
  else
    "$@"
  fi
}

gcloud_proj_args() {
  if [[ -n "${GCP_PROJECT}" ]]; then
    printf '%s\n' "--project=${GCP_PROJECT}"
  fi
}

main() {
  parse_args "$@"
  resolve_domain

  if [[ "${DRY_RUN}" != "1" ]] && ! command -v gcloud >/dev/null 2>&1; then
    echo "Error: gcloud CLI not found. Install Google Cloud SDK and run 'gcloud auth login'." >&2
    exit 1
  fi

  local proj_args=()
  while IFS= read -r line; do
    [[ -n "$line" ]] && proj_args+=("$line")
  done < <(gcloud_proj_args)

  local iap_args=()
  if [[ "${USE_IAP}" == "1" ]]; then
    iap_args+=("--tunnel-through-iap")
  fi

  if [[ -z "${SIDECAR_MAX_CONTEXTS}" ]]; then
    if [[ "${CO_TENANT}" == "1" ]]; then
      SIDECAR_MAX_CONTEXTS="2"
    else
      SIDECAR_MAX_CONTEXTS="4"
    fi
  fi

  echo "=== 1. Reserve Static IP (${IP_NAME} in ${GCP_REGION}) ==="
  if [[ "${DRY_RUN}" == "1" ]]; then
    echo "[dry-run] gcloud compute addresses create ${IP_NAME} --region=${GCP_REGION} ${proj_args[*]:-}"
    STATIC_IP="203.0.113.10"
  else
    if ! gcloud compute addresses describe "${IP_NAME}" --region="${GCP_REGION}" ${proj_args[@]+"${proj_args[@]}"} >/dev/null 2>&1; then
      gcloud compute addresses create "${IP_NAME}" --region="${GCP_REGION}" ${proj_args[@]+"${proj_args[@]}"}
    fi
    STATIC_IP="$(gcloud compute addresses describe "${IP_NAME}" --region="${GCP_REGION}" ${proj_args[@]+"${proj_args[@]}"} --format='value(address)')"
  fi
  echo ">>> Static IP: ${STATIC_IP}"
  echo ">>> DNS A record: ${DOMAIN} -> ${STATIC_IP}"

  echo "=== 2. Ensure HTTP/HTTPS Firewall Rule ==="
  if [[ "${DRY_RUN}" == "1" ]]; then
    echo "[dry-run] gcloud compute firewall-rules create allow-signalproof-http-https --allow=tcp:80,tcp:443 --target-tags=http-server,https-server"
  elif ! gcloud compute firewall-rules describe allow-signalproof-http-https ${proj_args[@]+"${proj_args[@]}"} >/dev/null 2>&1; then
    gcloud compute firewall-rules create allow-signalproof-http-https \
      --allow=tcp:80,tcp:443 \
      --target-tags=http-server,https-server \
      --description="Allow HTTP/HTTPS for SignalProof Caddy" \
      ${proj_args[@]+"${proj_args[@]}"}
  fi

  echo "=== 3. Ensure e2-medium VM (${VM_NAME} in ${GCP_ZONE}) ==="
  if [[ "${DRY_RUN}" == "1" ]]; then
    echo "[dry-run] gcloud compute instances create ${VM_NAME} --zone=${GCP_ZONE} --machine-type=e2-medium --image-family=ubuntu-2404-lts-amd64 --image-project=ubuntu-os-cloud --boot-disk-size=30GB --tags=http-server,https-server --address=${STATIC_IP}"
  elif ! gcloud compute instances describe "${VM_NAME}" --zone="${GCP_ZONE}" ${proj_args[@]+"${proj_args[@]}"} >/dev/null 2>&1; then
    gcloud compute instances create "${VM_NAME}" \
      --zone="${GCP_ZONE}" \
      --machine-type=e2-medium \
      --image-family=ubuntu-2404-lts-amd64 \
      --image-project=ubuntu-os-cloud \
      --boot-disk-size=30GB \
      --tags=http-server,https-server \
      --address="${STATIC_IP}" \
      ${proj_args[@]+"${proj_args[@]}"}
  fi

  echo "=== 4. Install Docker & Docker Compose on VM ==="
  local docker_install_cmd='if ! command -v docker >/dev/null 2>&1; then curl -fsSL https://get.docker.com | sh && sudo usermod -aG docker "$USER"; fi && if ! swapon --show | grep -q .; then sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile && echo "/swapfile none swap sw 0 0" | sudo tee -a /etc/fstab >/dev/null; fi && sudo apt-get update -qq && sudo apt-get install -y -qq python3-httpx && sudo mkdir -p /opt/signalproof && sudo chown -R "$USER":"$USER" /opt/signalproof'
  run_cmd gcloud compute ssh "${VM_NAME}" --quiet --zone="${GCP_ZONE}" ${iap_args[@]+"${iap_args[@]}"} ${proj_args[@]+"${proj_args[@]}"} --command="${docker_install_cmd}"

  echo "=== 5. Sync Repo & .env to ${DEPLOY_DIR} ==="
  local archive="/tmp/signalproof-deploy.tar.gz"
  COPYFILE_DISABLE=1 run_cmd tar -h --exclude=".git" --exclude=".venv" --exclude="target" --exclude="node_modules" --exclude="web-ops/node_modules" --exclude="web-ops/dist" --exclude=".wrangler" --exclude="seed_domains.txt" --exclude="commanddesk" --exclude="docker-compose.override.yml" --exclude=".tmp-*" -czf "${archive}" .
  run_cmd gcloud compute scp --quiet "${archive}" "${VM_NAME}:/tmp/signalproof-deploy.tar.gz" --zone="${GCP_ZONE}" ${iap_args[@]+"${iap_args[@]}"} ${proj_args[@]+"${proj_args[@]}"}
  run_cmd rm -f "${archive}"

  echo "=== 6. Boot Compose, Verify Health & Watchdog Cron ==="
  local extract_cmd="tar -xzf /tmp/signalproof-deploy.tar.gz -C ${DEPLOY_DIR} && rm -f /tmp/signalproof-deploy.tar.gz && cd ${DEPLOY_DIR} && if [ -f .env ]; then chmod 600 .env; fi"
  local remote_boot_cmd
  if [[ "${CO_TENANT}" == "1" ]]; then
    remote_boot_cmd="${extract_cmd} && SIDECAR_MEM_LIMIT=${SIDECAR_MAX_RAM} SIDECAR_MAX_CONTEXTS=${SIDECAR_MAX_CONTEXTS} CONTROL_PLANE_HOST_PORT=${CONTROL_PLANE_PORT} SIDECAR_HOST_PORT=${SIDECAR_HOST_PORT} sudo -E docker compose -f docker-compose.yml -f docker-compose.cotenant.yml up -d --build && curl -fsS --retry 20 --retry-delay 6 --retry-all-errors http://127.0.0.1:${CONTROL_PLANE_PORT}/healthz && curl -fsS --retry 10 --retry-delay 3 --retry-all-errors http://127.0.0.1:${SIDECAR_HOST_PORT}/healthz && (crontab -l 2>/dev/null | grep -v 'agents.watchdog'; echo '*/5 * * * * cd ${DEPLOY_DIR} && CONTROL_PLANE_URL=http://127.0.0.1:${CONTROL_PLANE_PORT} SIDECAR_URL=http://127.0.0.1:${SIDECAR_HOST_PORT} /usr/bin/python3 -m agents.watchdog >> ${DEPLOY_DIR}/watchdog.log 2>&1') | crontab -"
  else
    remote_boot_cmd="${extract_cmd} && sed -i 's/^:80 {/${DOMAIN} {/' Caddyfile && COMPOSE_PROFILES=standalone SIDECAR_MEM_LIMIT=${SIDECAR_MAX_RAM} SIDECAR_MAX_CONTEXTS=${SIDECAR_MAX_CONTEXTS} sudo -E docker compose up -d --build && curl -fsS --retry 20 --retry-delay 6 --retry-all-errors --resolve ${DOMAIN}:443:127.0.0.1 https://${DOMAIN}/healthz && (crontab -l 2>/dev/null | grep -v 'agents.watchdog'; echo '*/5 * * * * cd ${DEPLOY_DIR} && /usr/bin/python3 -m agents.watchdog >> ${DEPLOY_DIR}/watchdog.log 2>&1') | crontab -"
  fi
  run_cmd gcloud compute ssh "${VM_NAME}" --quiet --zone="${GCP_ZONE}" ${iap_args[@]+"${iap_args[@]}"} ${proj_args[@]+"${proj_args[@]}"} --command="${remote_boot_cmd}"

  if [[ "${CO_TENANT}" == "1" ]]; then
    echo "SignalProof co-tenant standby deployment complete on 127.0.0.1:${CONTROL_PLANE_PORT} (sidecar ${SIDECAR_MAX_RAM}, ${SIDECAR_MAX_CONTEXTS} contexts)."
    echo "When your domain is ready, point ${DOMAIN} -> ${STATIC_IP} and add to host /etc/caddy/Caddyfile:"
    echo "  ${DOMAIN} { reverse_proxy 127.0.0.1:${CONTROL_PLANE_PORT} }"
  else
    echo "SignalProof GCP deployment complete! Point ${DOMAIN} -> ${STATIC_IP}"
  fi
}

main "$@"
