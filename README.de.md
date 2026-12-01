# Cordon

[![Play](https://img.shields.io/badge/play-cordon.chaxus.com-0b0d0f?style=flat-square)](https://cordon.chaxus.com)
[![Source](https://img.shields.io/badge/source-github.com%2Fchaxus%2Fcordon-0b0d0f?style=flat-square)](https://github.com/chaxus/cordon)
[![License: MIT](https://img.shields.io/badge/license-MIT-0b0d0f?style=flat-square)](LICENSE)

<p align="center">
  <a href="README.md">English</a> |
  <a href="README.zh-CN.md">简体中文</a> |
  <a href="README.ja.md">日本語</a> |
  <a href="README.es.md">Español</a> |
  <a href="README.pt.md">Português</a> |
  <a href="README.ko.md">한국어</a> |
  <b>Deutsch</b> |
  <a href="README.fa.md">فارسی</a>
</p>

**Cordon** ist ein kostenloser Ego-Shooter im Browser. Keine Downloads von Texturen, Modellen oder Audio: Gebäude,
Waffen, Materialien, Sounds und Musik entstehen im Browser.

**Spielen:** [cordon.chaxus.com](https://cordon.chaxus.com) — braucht einen Browser mit WebGPU (aktuelles Chrome, Edge,
Safari oder Firefox). Als PWA aus dem Browser-Menü installierbar; erneute Besuche laden über den Service Worker.

## Das Spiel

Innerhalb des Absperrungsrings folgen die Maschinen weiterhin dem letzten Befehl. Drei Missionen in einem regnerischen
Hafen, der Reihe nach; jeder Ausgang führt zur nächsten:

| Mission                       | Ziel                                                                    |
| ----------------------------- | ----------------------------------------------------------------------- |
| **Güterbahnhof** (North Spur) | Keycard für das Tor holen, dann das Torpanel halten, bis es geladen ist |
| **Hafenamt** (North Basin)    | Drei Beacon ausschalten                                                 |
| **Pier 9** (Containerhof)     | Zwei Stromzuleitungen kappen, Mastkerne zerstören, rechtzeitig zum Boot |

Fünf Waffen mit fiktiven Namen nach bekannten Vorbildern: AK-artiges Gewehr, MP5-artiges SMG, Pumpgun, Glock-artige
Pistole und AWM-artiger Bolt-Action-Scharfschütze mit Zielfernrohr. Munitionskisten und Medkits sind in der Welt
markiert und werden mit der Benutzen-Taste genommen. Dazu Daily Run, Challenges, acht UI-Sprachen und Barrierefreiheit.

### Steuerung

|                          | Tastatur und Maus                           | Gamepad                      | Touch                     |
| ------------------------ | ------------------------------------------- | ---------------------------- | ------------------------- |
| Bewegen / Blick          | `W` `A` `S` `D` / Maus                      | Sticks                       | linker / rechter Daumen   |
| Schießen / Zielen        | links / rechts                              | RT / LT                      | `FIRE` / `AIM`            |
| Nachladen                | `R`                                         | `X`                          | `RLD`                     |
| Benutzen / Aufnehmen     | `E` (halten bei Zielen, tippen bei Pickups) | `Y`                          | `USE` (in Reichweite)     |
| Springen, Sprint, Ducken | `Space`, `Shift`, `C` oder `Ctrl`           | A, L3, B                     | `JUMP`                    |
| Waffen                   | `1`–`5`, Rad, `Q` vorherige                 | D-Pad → nächste, ↓ vorherige | Waffenleiste tippen       |
| Nahkampf, Feuermodus     | `F` oder `V`, `B`                           | RB oder R3, D-Pad ←          | Modus-Taste (Gewehr, SMG) |
| Granatwerfer, EMP        | `G`, `T`                                    | LB, D-Pad ↑                  | —                         |
| Pause                    | `Esc` oder `P`                              | Start                        | `II`                      |

Tasten sind in den Einstellungen umbelegbar, dazu Qualität (low–ultra; `core/prelude.ts`), Empfindlichkeit, FOV, Y
invertieren, Zielhilfe (standardmäßig aus), Lautstärke, Funkstimme, Sprache, Karte, Mutationen, Vollbild und
Barrierefreiheit. Am Handy am besten quer; Hochformat geht auch.

## Inhalt

- **Renderer** (`src/engine/gpu`): physikalische Beleuchtung, Himmel und Interior-Probes je Gebäude, kaskadierte weiche
  Schatten, planare Reflexion auf nassem Boden, Pfützen mit Regenwellen, prozedural gebackene Materialien (Boden und
  Wände auf high bei 2048), HDR-Post, MSAA, dynamische Auflösung und automatische Qualitätsstufen.
- **Viewmodel**: prozedurale Waffen mit abgerundeten Kanten, Holz und Cerakote, krümmungsbasiertem Kantenverschleiß,
  geskinnten Armen und Handschuhen, kamerafestem Licht, Rückstoß, Atmung, Zielschwanken und Bewegungsinertia.
- **Alles prozedural**: Gebäude mit echten Fenstern und Stockwerken, Props, Gegner, Materialien, 60+ synthetisierte
  Effekte und ein dynamischer Score.
- **Laden**: Service Worker precacht den Build; prozedurale Ergebnisse werden für den nächsten Besuch gecacht.

## Projektstruktur

| Pfad                            | Was                                                                    |
| ------------------------------- | ---------------------------------------------------------------------- |
| `src/engine/gpu`                | WebGPU-Renderer (WGSL in `gpu/wgsl`); liest nur `RenderList`           |
| `src/engine/render`             | Szene → `RenderList`-Extraktion, automatische Qualität                 |
| `src/engine/systems`            | Systeme: Spieler, Waffe, Gegner, HUD, Audio, Input, Missionen, Pickups |
| `src/engine/world`              | Level, Gebäude, Boden, Wasser                                          |
| `src/engine/props`, `materials` | Prozedurale Props und gebackene Materialien                            |
| `src/i18n`                      | Acht Locales                                                           |
| `build/`                        | Build-Schritte für `vite.config.ts`: Service Worker, Lizenzen, Chunks  |
| `public/`                       | Manifest, Icons, `robots.txt`, `sitemap.xml`, `llms.txt`               |
| `e2e/`, `scripts/`              | Playwright-Tests, Benches                                              |
| `docs/`, `changelogs/`          | Design und Roadmaps; Prozessnotiz zu jeder Änderung                    |

Agenten (und Menschen) starten bei [`AGENTS.md`](AGENTS.md); [`llms.txt`](public/llms.txt) beschreibt das Spiel für KI.

## Entwicklung

```bash
pnpm install
pnpm dev
```

| Befehl           | Zweck                                                  |
| ---------------- | ------------------------------------------------------ |
| `pnpm typecheck` | `tsc --noEmit`                                         |
| `pnpm lint`      | oxlint (`--deny-warnings`)                             |
| `pnpm fmt:check` | oxfmt                                                  |
| `pnpm test`      | vitest: Shim-Parität, GPU-Units, Gameplay              |
| `pnpm build`     | typecheck + Produktionsbuild                           |
| `pnpm test:e2e`  | Playwright gegen `pnpm preview` (zuerst bauen)         |
| `pnpm bench`     | Wechselnde Benches (`scripts/bench.mjs`, Server nötig) |
| `pnpm deploy`    | Bauen und auf Cloudflare Pages veröffentlichen         |

Debug-URL-Parameter: `?q=<low|medium|high|ultra>`, `?level=<railyard|office|berth4>`, `?lang=<locale>`,
`?noaudio=1`, `?dynres=0`, `?seed=<n>`, `?cells=<m>`, `?show=weapon`. Konsole: `window.__stats()`,
`window.__G`.

Weiterlesen: [performance roadmap](docs/performance-roadmap.md), [AAA gap](docs/aaa-gap-analysis.md),
[tech selection](docs/tech-selection.md), [architecture](docs/architecture.md), [design notes](docs/design-notes.md).

## Sprachen

Englisch, 简体中文, 日本語, Español, Português, 한국어, Deutsch und فارسی — dieselben acht wie
[ran.chaxus.com](https://ran.chaxus.com/). Gespeichert als `ran-locale` (und Cookie `.chaxus.com`), geteilt mit
[chaxus.com](https://chaxus.com) und ran. Funkstimme nutzt Browserstimmen und fällt auf Englisch zurück, wenn das
Sprachpaket fehlt.

## Lizenz

MIT — siehe [LICENSE](LICENSE) und [NOTICE](NOTICE). Von [chaxus](https://chaxus.com/) ·
[github.com/chaxus/cordon](https://github.com/chaxus/cordon).
