# 2026-12-03 — README opening is what the player does

## Context

The product-only README (`2026-12-03-readme-product-only`) still opened with a genre label: “a free first-person shooter in the browser.” That sentence does not tell a player what they will do. The mission table already lists the three harbour objectives.

## Thinking and evaluation

| Option                                                 | Decision | Why                                                                    |
| ------------------------------------------------------ | -------- | ---------------------------------------------------------------------- |
| Leave the genre line and rely on the mission table     | Rejected | The first sentence is what search and GitHub show                      |
| Repeat weapon names and language count in the opening  | Rejected | Those facts stay in the sections below; the opening should be the play |
| Opening names the three objectives, then the play link | Chosen   | Same facts as the mission table, in player order                       |

## Approach

- Replaced the opening paragraph in `README.md` and `README.{zh-CN,ja,es,pt,ko,de,fa}.md`.
- New line: take the keycard and open the gate, shut down three beacons, cut two power feeds, reach the boat before time runs out, then open the site and play.
- Mission table, weapons, and controls are unchanged.

## Problems and fixes

None. Copy only.

## Verification

- Compared each opening to the mission table in the same file (keycard/gate, three beacons, two power feeds, boat).
- Ran `pnpm fmt` on the edited markdown.
- Did not run site e2e; README is not in the production bundle.

## Leftovers

- `index.html` title, FAQ, and `public/meta.json` still say “free first-person shooter.” Those are site metadata, not this README sentence.
