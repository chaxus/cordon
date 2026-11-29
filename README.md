# Cordon

<p align="center">
  <a href="https://cordon.chaxus.com">
    <img src="public/og-preview.jpg" alt="Cordon — Hand-written WebGPU FPS" width="100%" />
  </a>
</p>

<!-- Tip: drag & drop a 20–30s 60fps MP4 into any GitHub Issue/PR comment to get a permanent
     https://github.com/user-attachments/assets/... URL and paste it on its own line below
     for a native auto-playing gameplay video without bloating git history. -->

<p align="center">
  <a href="https://cordon.chaxus.com"><img src="https://img.shields.io/badge/PLAY_NOW-cordon.chaxus.com-d97736?style=for-the-badge" alt="Play Cordon" /></a>
  <img src="https://img.shields.io/badge/WebGPU-No_Three.js-0b0d0f?style=for-the-badge" alt="WebGPU Only" />
  <img src="https://img.shields.io/badge/Assets-0_KB_External-0b0d0f?style=for-the-badge" alt="Zero External Assets" />
  <img src="https://img.shields.io/badge/Main_Bundle-~265_KB_gzip-0b0d0f?style=for-the-badge" alt="~265 KB gzip" />
  <img src="https://img.shields.io/badge/License-MIT-0b0d0f?style=for-the-badge" alt="MIT License" />
</p>

**Cordon** is an open-source first-person shooter running in the browser on a **hand-written WebGPU + WGSL renderer**.
No Three.js at runtime, no WebGL fallback, and **zero external 3D models, textures, or audio files** — latest browsers only.

|                 |                                                              |
| --------------- | ------------------------------------------------------------ |
| **Play**        | [cordon.chaxus.com](https://cordon.chaxus.com)               |
| **Author site** | [chaxus.com](https://chaxus.com/) — listed under Works       |
| **Pages**       | Cloudflare project `cordon`                                  |
| **Repo**        | [github.com/chaxus/cordon](https://github.com/chaxus/cordon) |

## Highlights

- **Hand-written WebGPU + WGSL pipeline**: PBR lighting, sky & interior IBL, PCSS cascaded shadows with a static shadow caster cache, planar wet-apron reflections, 4× MSAA, HDR post-processing (`shader-f16` where supported), `GPURenderBundle` static world caching, and a single `queue.submit()` per frame (**6.7–7.4 ms** GPU p50 on Apple M3 at 1280×720, within the 8.3 ms 120 FPS budget).
- **100% procedural viewmodels & weapons**: 4 weapons (`TR-4` rifle, `VX-9` PDW/SMG, `M87` pump shotgun, `P12` sidearm) built purely in code with genuinely hollow magazine wells/loading ports, continuous 3-bone GPU-skinned arms, analytic 2-bone IK, and staged + shell-by-shell tube reloads.
- **Zero-asset Web Audio & tactical radio DSP**: Real-time synthesized gunshots, storm ambience, and a dedicated radio DSP channel (`320 Hz–2.95 kHz` bandpass + soft saturation, live carrier noise, music/storm ducking, thunder/hit EMI crackle, encrypted comms signal mode, and neural-ranked browser TTS).
- **Instant repeat visits**: Service Worker precache + IndexedDB procedural bake cache (**0 KB** network on repeat load, ~1.1 s startup).

## Documentation

|                                                              |                                                                    |
| ------------------------------------------------------------ | ------------------------------------------------------------------ |
| [`changelogs/`](changelogs/)                                 | Process notes for each piece of work                               |
| [`docs/performance-roadmap.md`](docs/performance-roadmap.md) | Measured baseline and the plan to 120 FPS                          |
| [`docs/aaa-gap-analysis.md`](docs/aaa-gap-analysis.md)       | What current AAA shooters do that we don't, and what WebGPU allows |
| [`docs/tech-selection.md`](docs/tech-selection.md)           | TypeScript + WebGPU vs Rust / wasm, and the recommendation         |
| [`docs/architecture.md`](docs/architecture.md)               | Layering, RenderList contract, and cleanup priorities              |
| [`docs/design-notes.md`](docs/design-notes.md)               | Condensed engineering decisions worth keeping                      |
| [`docs/radio-comms-design.md`](docs/radio-comms-design.md)   | Web Audio tactical radio DSP, encrypted signal & neural TTS design |
| [`AGENTS.md`](AGENTS.md)                                     | Orientation for coding agents (and people)                         |

## Languages

UI ships the same eight locales as [ran.chaxus.com](https://ran.chaxus.com/) (`en`, `zh-CN`, `ja`, `es`, `pt`, `ko`, `de`, `fa`).
Preference is stored as `ran-locale` (and a `.chaxus.com` cookie) so it can sync with [chaxus.com](https://chaxus.com) and ran.
Radio comms default to **Signal** (procedural encrypted tactical comms bursts synced to localized subtitles) and can be switched in Settings to **Voice** (neural-ranked `SpeechSynthesis` with English fallback if the locale voice pack is missing) or **Off**.
Catalogs live under `src/i18n/locales/`; see [`AGENTS.md`](AGENTS.md) for how to add a language.

## Play locally

```bash
pnpm install
pnpm dev
```

| Command          | Purpose                                                           |
| ---------------- | ----------------------------------------------------------------- |
| `pnpm typecheck` | `tsc --noEmit`                                                    |
| `pnpm test`      | vitest (shim parity, gpu unit tests, gameplay)                    |
| `pnpm build`     | typecheck + production build                                      |
| `pnpm test:e2e`  | Playwright against `pnpm preview` (build first)                   |
| `pnpm bench`     | Alternating benches (`scripts/bench.mjs`; needs a running server) |
| `pnpm deploy`    | Build and publish to Cloudflare Pages project `cordon`            |

Debug: `?noaudio=1`, `?dynres=0`, `?q=<tier>`, `?cells=<m>`, `?lang=<BCP-47>` (e.g. `zh-CN`); `window.__stats()`, `window.__G`.

Production custom domain: **https://cordon.chaxus.com**.

## Licence

MIT — see [LICENSE](LICENSE) and [NOTICE](NOTICE).
