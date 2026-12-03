# 2026-12-03 — README opening sells the experience

## Context

The product-only README (`2026-12-03-readme-product-only`) still opened with a genre label: “a free first-person shooter in the browser.” That tells a player nothing. A first rewrite listed the objectives (keycard, beacons, power feeds, boat); the owner said it still read like a checklist, not like a person selling a game.

## Thinking and evaluation

| Option                                                 | Decision | Why                                                                    |
| ------------------------------------------------------ | -------- | ---------------------------------------------------------------------- |
| Leave the genre line and rely on the mission table     | Rejected | The first sentence is what search and GitHub show                      |
| Repeat weapon names and language count in the opening  | Rejected | Those facts stay in the sections below; the opening should be the play |
| Opening names the three objectives, then the play link | Chosen   | Same facts as the mission table, in player order                       |

## Approach

- Replaced the opening paragraph in `README.md` and `README.{zh-CN,ja,es,pt,ko,de,fa}.md`.
- New opening: the cordon is up and the machines still follow their last order; you go in alone in the rain, through the railyard, the harbour office and Pier 9, to a boat that will not wait; three missions, five weapons, free, open the page. Place names match each locale's mission table.
- Mission table, weapons, and controls are unchanged.

## Problems and fixes

None. Copy only.

## Verification

- Compared each opening to the premise and mission table in the same file (cordon, machines on their last order, three places, boat, single player, five weapons).
- Ran `pnpm fmt` on the edited markdown.
- Did not run site e2e; README is not in the production bundle.

## Leftovers

- `index.html` title, FAQ, and `public/meta.json` still say “free first-person shooter.” Those are site metadata, not this README sentence.
