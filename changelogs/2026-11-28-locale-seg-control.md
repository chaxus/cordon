# Locale picker matches settings segment style

## Context

The settings language control was a native `<select>`. On macOS/Chrome the open menu uses the OS frosted panel and system blue highlight, which clashes with Cordon’s dark bone/ink HUD (map and graphics already use `.seg` chips).

## Approach

Replace the select with a wrapping `.seg` button group (`data-act="locale"`), same pressed/hover treatment as graphics quality. Sync `aria-pressed` on locale change; guard test expects the button markup.

## Verification

- `pnpm exec vitest run src/engine/guards.test.ts src/i18n/`
- `pnpm typecheck`
