#!/usr/bin/env bash
# Deploy CommandDesk Cloud (PWA + Reboot Ops + SignalProof) to Google Cloud Run.
# Requires gcloud CLI authenticated and COMMANDDESK_API_TOKEN set (or auto-generated).
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CD_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
REGION="${GCP_REGION:-us-south1}"
SERVICE="${CLOUDRUN_SERVICE:-commanddesk-cloud}"
ENV_FILE="${REBOOT_HUB_ENV:-/Users/kendallreid/dev/reboot-automation-hub/.env}"

if [[ ! -f "${ENV_FILE}" ]]; then
  echo "Error: Reboot env file not found at ${ENV_FILE}" >&2
  exit 1
fi

get_env_val() {
  local key="$1"
  grep -E "^${key}=" "${ENV_FILE}" | head -n1 | cut -d= -f2- | sed -E "s/^['\"]|['\"]$//g" || true
}

API_TOKEN="${COMMANDDESK_API_TOKEN:-$(openssl rand -hex 24)}"
SUPABASE_URL_VAL="$(get_env_val SUPABASE_URL)"
SUPABASE_KEY_VAL="$(get_env_val SUPABASE_SERVICE_ROLE_KEY)"
CRM_URL_VAL="$(get_env_val ROOFER_CRM_SUPABASE_URL)"
CRM_KEY_VAL="$(get_env_val ROOFER_CRM_SERVICE_ROLE_KEY)"
CLARITY_SNS_VAL="$(get_env_val CLARITY_API_TOKEN_SNS)"

echo "Deploying ${SERVICE} to Cloud Run (${REGION})..."
cd "${CD_ROOT}"
gcloud run deploy "${SERVICE}" \
  --source . \
  --region "${REGION}" \
  --platform managed \
  --allow-unauthenticated \
  --quiet \
  --port 4141 \
  --memory 1Gi \
  --min-instances 0 \
  --max-instances 2 \
  --set-env-vars "COMMANDDESK_BIND=0.0.0.0,COMMANDDESK_API_TOKEN=${API_TOKEN},SUPABASE_URL=${SUPABASE_URL_VAL},SUPABASE_SERVICE_ROLE_KEY=${SUPABASE_KEY_VAL},ROOFER_CRM_SUPABASE_URL=${CRM_URL_VAL},ROOFER_CRM_SERVICE_ROLE_KEY=${CRM_KEY_VAL},CLARITY_API_TOKEN_SNS=${CLARITY_SNS_VAL}"

SERVICE_URL="$(gcloud run services describe "${SERVICE}" --region "${REGION}" --format 'value(status.url)')"
echo ""
echo "Deployed CommandDesk Cloud:"
echo "  URL: ${SERVICE_URL}"
echo "  On iPhone Safari: open ${SERVICE_URL} -> Share -> Add to Home Screen"
echo "  Token configured (saved in Cloud Run env COMMANDDESK_API_TOKEN)."
