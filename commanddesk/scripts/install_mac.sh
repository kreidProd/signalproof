#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
APP_SRC="${REPO_ROOT}/src-tauri/target/release/bundle/macos/CommandDesk.app"
APP_DST="/Applications/CommandDesk.app"
MCP_BIN_SRC="${REPO_ROOT}/src-tauri/target/release/commanddesk-mcp"
MCP_BIN_DST="${APP_DST}/Contents/MacOS/commanddesk-mcp"

if [[ ! -d "${APP_SRC}" ]]; then
  echo "Error: Release bundle not found at ${APP_SRC}" >&2
  echo "Build first with: (cd ${REPO_ROOT} && npm run tauri build)" >&2
  exit 1
fi

echo "Installing CommandDesk.app to ${APP_DST}..."
rm -rf "${APP_DST}"
cp -R "${APP_SRC}" "${APP_DST}"

if [[ -f "${MCP_BIN_SRC}" && ! -f "${MCP_BIN_DST}" ]]; then
  cp "${MCP_BIN_SRC}" "${MCP_BIN_DST}"
  chmod +x "${MCP_BIN_DST}"
fi

echo ""
echo "Installed ${APP_DST} successfully."
echo ""
echo "=== mcpServers JSON Config (Antigravity / Claude Desktop / Gemini CLI) ==="
cat <<'EOF'
{
  "mcpServers": {
    "commanddesk": {
      "command": "/Applications/CommandDesk.app/Contents/MacOS/commanddesk-mcp",
      "args": []
    }
  }
}
EOF
echo ""
echo "Config file locations:"
echo "  - Antigravity:    ~/.gemini/antigravity/mcp_config.json"
echo "  - Claude Desktop: ~/Library/Application Support/Claude/claude_desktop_config.json"
echo "  - Gemini CLI:     ~/.gemini/settings.json"
