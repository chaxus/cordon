# Locale picker uses ranui r-select

## Context

The settings language control was a native `<select>` (OS frosted menu), then briefly a wrapping `.seg` chip row. Eight (and growing) locales are a true select — better as ranui `r-select`, which the ranui demo itself uses for language and which styles the panel with theme tokens instead of OS chrome.

## Approach

Import `ranui/select`, render `<r-select data-act="locale">` with one `<r-option>` per `LOCALES` entry, listen for `change` (`detail.value`). Style the trigger like the neighbouring `.seg` tray (full width, ~40px, no outlined input border); portal list uses an opaque ink plate; selected option gets a bone chip via `r-dropdown-item` `sheet` (and native `title` tooltips are stripped on `show`). Short sets (map / graphics / radio) stay `.seg`.

## Verification

- `pnpm exec vitest run src/engine/guards.test.ts src/i18n/`
- `pnpm typecheck`
- Manual: Settings → Language closed/open vs Map/Graphics chips
