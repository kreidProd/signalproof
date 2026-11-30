# TASK CARD — Slice CD-1.1 (MAI-124): Scaffold CommandDesk

- **Allowed files:** `.gitignore`, `.harness/*`, `commanddesk/package.json`, `commanddesk/tsconfig.json`, `commanddesk/vite.config.ts`, `commanddesk/eslint.config.js`, `commanddesk/index.html`, `commanddesk/scripts/gen_icons.py`, `commanddesk/src/**/*`, `commanddesk/src-tauri/**/*`
- **Verify:**
  - `python3 scripts/gen_icons.py`
  - `npm install`
  - `PATH="/Users/kendallreid/.cargo/bin:$PATH" cargo test` (in `commanddesk/src-tauri`)
  - `npm run build`
  - `node /Users/kendallreid/.gemini/harness/gate.mjs` (`rung=DONE`)
