# Cordon

[![Live](https://img.shields.io/badge/live-cordon.chaxus.com-0b0d0f?style=flat-square)](https://cordon.chaxus.com)

**Cordon** is a first-person shooter that runs in the browser on a hand-written WebGPU renderer.
No Three.js at runtime, no WebGL fallback — latest browsers only.

|                 |                                                              |
| --------------- | ------------------------------------------------------------ |
| **Play**        | [cordon.chaxus.com](https://cordon.chaxus.com)               |
| **Author site** | [chaxus.com](https://chaxus.com/) — listed under Works       |
| **Pages**       | Cloudflare project `cordon`                                  |
| **Repo**        | [github.com/chaxus/cordon](https://github.com/chaxus/cordon) |

## A technical exploration

Uncompromising image quality at 120 FPS on the latest browsers:

- **Image quality**: physically based lighting, sky and interior IBL, PCSS cascaded shadows, planar reflections on the wet apron, procedural baked materials, a full HDR post chain, 4× MSAA. Next: wet surfaces with puddles and ripples, TAA / temporal upscaling, froxel volumetric fog, contact shadows, baked probe GI.
- **Performance**: dynamic resolution and automatic quality drop today. Toward 120 FPS: render bundles, one storage buffer per frame, simulation and rendering in workers (OffscreenCanvas), GPU-driven culling, LOD, TAAU in place of MSAA.
- **Loading**: a service worker and PWA for instant repeat visits, procedural meshes and textures cached in OPFS, pipelines compiled up front, and the rest of the level generated on demand and in idle time.

|                                                              |                                                                    |
| ------------------------------------------------------------ | ------------------------------------------------------------------ |
| [`changelogs/`](changelogs/)                                 | Process notes for each piece of work                               |
| [`docs/performance-roadmap.md`](docs/performance-roadmap.md) | Measured baseline and the plan to 120 FPS                          |
| [`docs/aaa-gap-analysis.md`](docs/aaa-gap-analysis.md)       | What current AAA shooters do that we don't, and what WebGPU allows |
| [`docs/tech-selection.md`](docs/tech-selection.md)           | TypeScript + WebGPU vs Rust / wasm, and the recommendation         |
| [`docs/architecture.md`](docs/architecture.md)               | Layering, RenderList contract, and cleanup priorities              |
| [`docs/design-notes.md`](docs/design-notes.md)               | Condensed engineering decisions worth keeping                      |
| [`AGENTS.md`](AGENTS.md)                                     | Orientation for coding agents (and people)                         |

## Languages

UI ships the same eight locales as [ran.chaxus.com](https://ran.chaxus.com/) (`en`, `zh-CN`, `ja`, `es`, `pt`, `ko`, `de`, `fa`).
Preference is stored as `ran-locale` (and a `.chaxus.com` cookie) so it can sync with [chaxus.com](https://chaxus.com) and ran.
Radio voice uses the browser SpeechSynthesis pack for the active locale; if that pack is missing, TTS falls back to English voice and English copy (subtitles stay localized).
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
