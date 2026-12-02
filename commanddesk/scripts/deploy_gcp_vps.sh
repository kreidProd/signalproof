#!/usr/bin/env bash
# Provision or update CommandDesk's lightweight Rust server (`local_api` + `dist/`)
# on a Google Cloud Compute Engine Ubuntu VM (default e2-micro).
# Usage:
#   COMMANDDESK_API_TOKEN="..." [DOMAIN="ops.rebootmedia.us"] ./scripts/deploy_gcp_vps.sh
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CD_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
ZONE="${GCP_ZONE:-us-south1-a}"
VM_NAME="${GCP_VM_NAME:-commanddesk-vps}"
MACHINE_TYPE="${GCP_MACHINE_TYPE:-e2-micro}"
ENV_FILE="${REBOOT_HUB_ENV:-/Users/kendallreid/dev/reboot-automation-hub/.env}"
LINUX_TARGET="${RUST_LINUX_TARGET:-x86_64-unknown-linux-gnu}"

if [[ -z "${COMMANDDESK_API_TOKEN:-}" ]]; then
  echo "Error: COMMANDDESK_API_TOKEN must be set before deploying." >&2
  exit 1
fi
if [[ ! -f "${ENV_FILE}" ]]; then
  echo "Error: Reboot env file not found at ${ENV_FILE}" >&2
  exit 1
fi

get_env_val() {
  local key="$1"
  grep -E "^${key}=" "${ENV_FILE}" | head -n1 | cut -d= -f2- | sed -E "s/^['\"]|['\"]$//g" || true
}

echo "Building frontend dist/ and Linux Rust binary (${LINUX_TARGET})..."
cd "${CD_ROOT}"
npm run build
cargo build --release --manifest-path src-tauri/Cargo.toml --bin local_api --target "${LINUX_TARGET}"

BIN_PATH="src-tauri/target/${LINUX_TARGET}/release/local_api"
if [[ ! -f "${BIN_PATH}" ]]; then
  echo "Error: compiled binary not found at ${BIN_PATH}" >&2
  exit 1
fi

if ! gcloud compute instances describe "${VM_NAME}" --zone="${ZONE}" >/dev/null 2>&1; then
  echo "Creating GCE VM ${VM_NAME} (${MACHINE_TYPE}) in ${ZONE}..."
  gcloud compute instances create "${VM_NAME}" \
    --zone="${ZONE}" \
    --machine-type="${MACHINE_TYPE}" \
    --image-family=ubuntu-2404-lts-amd64 \
    --image-project=ubuntu-os-cloud \
    --boot-disk-size=10GB \
    --tags=http-server,https-server
fi

TMP_ENV="$(mktemp)"
trap 'rm -f "${TMP_ENV}"' EXIT
chmod 600 "${TMP_ENV}"
cat > "${TMP_ENV}" <<EOF
COMMANDDESK_BIND_ALL=1
COMMANDDESK_API_PORT=4141
COMMANDDESK_DIST_DIR=/opt/commanddesk/dist
COMMANDDESK_DB_PATH=/var/lib/commanddesk/commanddesk.db
COMMANDDESK_API_TOKEN=${COMMANDDESK_API_TOKEN}
SUPABASE_URL=$(get_env_val SUPABASE_URL)
SUPABASE_SERVICE_ROLE_KEY=$(get_env_val SUPABASE_SERVICE_ROLE_KEY)
ROOFER_CRM_SUPABASE_URL=$(get_env_val ROOFER_CRM_SUPABASE_URL)
ROOFER_CRM_SERVICE_ROLE_KEY=$(get_env_val ROOFER_CRM_SERVICE_ROLE_KEY)
CLARITY_API_TOKEN_SNS=$(get_env_val CLARITY_API_TOKEN_SNS)
EOF

echo "Uploading binary, dist/, and env to ${VM_NAME}..."
gcloud compute ssh "${VM_NAME}" --zone="${ZONE}" --command="sudo mkdir -p /opt/commanddesk/dist /var/lib/commanddesk && sudo chown -R \$USER /opt/commanddesk /var/lib/commanddesk"
gcloud compute scp --zone="${ZONE}" "${BIN_PATH}" "${VM_NAME}:/opt/commanddesk/local_api"
gcloud compute scp --recurse --zone="${ZONE}" "${CD_ROOT}/dist/"* "${VM_NAME}:/opt/commanddesk/dist/"
gcloud compute scp --zone="${ZONE}" "${TMP_ENV}" "${VM_NAME}:/tmp/commanddesk.env"

gcloud compute ssh "${VM_NAME}" --zone="${ZONE}" --command="
  sudo mv /tmp/commanddesk.env /etc/commanddesk.env && sudo chmod 600 /etc/commanddesk.env
  sudo tee /etc/systemd/system/commanddesk.service >/dev/null <<'UNIT'
[Unit]
Description=CommandDesk Rust Server
After=network-online.target

[Service]
EnvironmentFile=/etc/commanddesk.env
ExecStart=/opt/commanddesk/local_api --port 4141
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
UNIT
  sudo systemctl daemon-reload
  sudo systemctl enable --now commanddesk
  sudo systemctl restart commanddesk
"

if [[ -n "${DOMAIN:-}" ]]; then
  echo "Configuring Caddy HTTPS for ${DOMAIN}..."
  gcloud compute ssh "${VM_NAME}" --zone="${ZONE}" --command="
    if ! command -v caddy >/dev/null 2>&1; then
      sudo apt-get update && sudo apt-get install -y caddy
    fi
    printf '%s {\n  reverse_proxy 127.0.0.1:4141\n}\n' '${DOMAIN}' | sudo tee /etc/caddy/Caddyfile >/dev/null
    sudo systemctl reload caddy
  "
fi

echo "Done. Check health: gcloud compute ssh ${VM_NAME} --zone=${ZONE} --command='curl -fsS http://127.0.0.1:4141/api/health'"
