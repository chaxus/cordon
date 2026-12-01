# 2026-12-01 — Brighter GitHub icon chip

## Context

Title screenshots after the icon-only change were hard to read: the octocat sat at ~0.78 opacity on a black
fallback (WebGPU device lost in the capture VM), so the control disappeared into the ink.

## Thinking and evaluation

| Option                              | Verdict  | Why                                    |
| ----------------------------------- | -------- | -------------------------------------- |
| Raise opacity only                  | Rejected | Still a bare glyph on black            |
| White icon in a bordered plate chip | Chosen   | Reads on lit quay _and_ black fallback |
| Restore URL text                    | Rejected | Owner asked for icon-only              |

## Approach

- `.m-gh`: 36×36 (32 in source row) plate with border, fill, inset highlight; icon at `--signal`.
- Slightly larger topbar glyph + drop-shadow for edge definition.

## Problems and fixes

- Capture environment still may show “Device was destroyed”; contrast fix is independent of that GPU path.

## Verification

- Local preview screenshot after rebuild (this change).
- `pnpm fmt` / lint / typecheck as part of the PR.

## Leftovers

- Optional: title scrim when `#view` has no live frame (GPU lost) so the whole card stays readable.
