# Cordon

[![Play](https://img.shields.io/badge/play-cordon.chaxus.com-0b0d0f?style=flat-square)](https://cordon.chaxus.com)
[![Source](https://img.shields.io/badge/source-github.com%2Fchaxus%2Fcordon-0b0d0f?style=flat-square)](https://github.com/chaxus/cordon)
[![License: MIT](https://img.shields.io/badge/license-MIT-0b0d0f?style=flat-square)](LICENSE)

<p align="center">
  <a href="README.md">English</a> |
  <a href="README.zh-CN.md">简体中文</a> |
  <a href="README.ja.md">日本語</a> |
  <a href="README.es.md">Español</a> |
  <b>Português</b> |
  <a href="README.ko.md">한국어</a> |
  <a href="README.de.md">Deutsch</a> |
  <a href="README.fa.md">فارسی</a>
</p>

**Cordon** é um tiro em primeira pessoa gratuito no navegador. Sem downloads de texturas, modelos ou áudio: edifícios,
armas, materiais, sons e música são gerados no seu navegador.

**Jogar:** [cordon.chaxus.com](https://cordon.chaxus.com) — precisa de um browser com WebGPU (Chrome, Edge, Safari ou
Firefox recentes). Pode instalar como PWA; visitas seguintes carregam pelo service worker.

## O jogo

Dentro do cordão, as máquinas ainda seguem a última ordem que receberam. Três missões num porto à chuva, em ordem; cada
saída leva à seguinte:

| Missão                                | Objetivo                                                                        |
| ------------------------------------- | ------------------------------------------------------------------------------- |
| **Pátio ferroviário** (North Spur)    | Pegue o cartão do portão e segure o painel enquanto carrega                     |
| **Escritório do porto** (North Basin) | Desligue três beacons                                                           |
| **Cais 9** (pátio de contentores)     | Corte duas alimentações, destrua os núcleos do mastro e chegue ao barco a tempo |

Cinco armas com nomes fictícios inspirados em armas conhecidas: rifle estilo AK, SMG estilo MP5, espingarda de bombeamento,
pistola estilo Glock e sniper de ferrolho estilo AWM com mira. Caixas de munição e kits médicos estão marcados no mundo
e recolhem-se com a tecla de uso. Há run diário, desafios, oito idiomas de UI e acessibilidade.

### Controlos

|                         | Teclado e rato                         | Comando                      | Toque                      |
| ----------------------- | -------------------------------------- | ---------------------------- | -------------------------- |
| Mover / olhar           | `W` `A` `S` `D` / rato                 | sticks                       | polegar esq. / dir.        |
| Disparar / mirar        | botão esq. / dir.                      | RT / LT                      | `FIRE` / `AIM`             |
| Recarregar              | `R`                                    | `X`                          | `RLD`                      |
| Usar / pegar            | `E` (segurar objetivos, tocar pickups) | `Y`                          | `USE` (aparece ao alcance) |
| Saltar, sprint, agachar | `Space`, `Shift`, `C` ou `Ctrl`        | A, L3, B                     | `JUMP`                     |
| Armas                   | `1`–`5`, roda, `Q` anterior            | D-pad → seguinte, ↓ anterior | tocar a barra de armas     |
| Corpo a corpo, modo     | `F` ou `V`, `B`                        | RB ou R3, D-pad ←            | botão de modo (rifle, SMG) |
| Lança-granadas, EMP     | `G`, `T`                               | LB, D-pad ↑                  | —                          |
| Pausa                   | `Esc` ou `P`                           | Start                        | `II`                       |

As teclas podem ser remapeadas em Definições, com qualidade (low–ultra; `core/prelude.ts`), sensibilidade, FOV,
inverter Y, assistência de mira (off por omissão), volume, voz do rádio, idioma, mapa, mutações, ecrã inteiro e
acessibilidade. Em telemóvel funciona melhor em landscape; portrait também serve.

## O que inclui

- **Renderizador** (`src/engine/gpu`): iluminação PBR, céu e probes interiores por edifício, sombras suaves em cascata,
  reflexão planar no chão molhado, poças com ripples, materiais proceduralmente baked (chão e paredes a 2048 em high),
  pós HDR, MSAA, resolução dinâmica e descida automática de qualidade.
- **Viewmodel**: armas procedurais com cantos arredondados, madeira e cerakote, desgaste por curvatura, braços com skin
  e luvas, luz fixa à câmara, recuo, respiração, sway de mira e inércia de movimento.
- **Tudo procedural**: edifícios com janelas e andares reais, props, inimigos, materiais, 60+ SFX sintetizados e
  partitura dinâmica.
- **Carregamento**: o service worker faz precache do build; resultados procedurais ficam em cache para a visita seguinte.

## Estrutura do projeto

| Caminho                         | O quê                                                                  |
| ------------------------------- | ---------------------------------------------------------------------- |
| `src/engine/gpu`                | Renderizador WebGPU (WGSL em `gpu/wgsl`); lê só `RenderList`           |
| `src/engine/render`             | Cena → extração de `RenderList`, qualidade automática                  |
| `src/engine/systems`            | Sistemas: jogador, arma, inimigos, HUD, áudio, input, missões, pickups |
| `src/engine/world`              | Níveis, edifícios, chão, água                                          |
| `src/engine/props`, `materials` | Props e materiais baked procedurais                                    |
| `src/i18n`                      | Oito locales                                                           |
| `build/`                        | Passos de build do `vite.config.ts`: service worker, licenças, chunks  |
| `public/`                       | Manifest, ícones, `robots.txt`, `sitemap.xml`, `llms.txt`              |
| `e2e/`, `scripts/`              | Testes Playwright, benches                                             |
| `docs/`, `changelogs/`          | Notas de design e roadmaps; nota de processo por cada mudança          |

Agentes (e pessoas) começam em [`AGENTS.md`](AGENTS.md); [`llms.txt`](public/llms.txt) descreve o jogo para IA.

## Desenvolvimento

```bash
pnpm install
pnpm dev
```

| Comando          | Propósito                                                   |
| ---------------- | ----------------------------------------------------------- |
| `pnpm typecheck` | `tsc --noEmit`                                              |
| `pnpm lint`      | oxlint (`--deny-warnings`)                                  |
| `pnpm fmt:check` | oxfmt                                                       |
| `pnpm test`      | vitest: paridade do shim, unidades GPU, gameplay            |
| `pnpm build`     | typecheck + build de produção                               |
| `pnpm test:e2e`  | Playwright contra `pnpm preview` (build antes)              |
| `pnpm bench`     | Benches alternados (`scripts/bench.mjs`, servidor a correr) |
| `pnpm deploy`    | Build e publicação no Cloudflare Pages                      |

Parâmetros de debug: `?q=<low|medium|high|ultra>`, `?level=<railyard|office|berth4>`, `?lang=<locale>`,
`?noaudio=1`, `?dynres=0`, `?seed=<n>`, `?cells=<m>`, `?show=weapon`. Na consola: `window.__stats()`,
`window.__G`.

Leitura adicional: [performance roadmap](docs/performance-roadmap.md), [AAA gap](docs/aaa-gap-analysis.md),
[tech selection](docs/tech-selection.md), [architecture](docs/architecture.md), [design notes](docs/design-notes.md).

## Idiomas

Inglês, 简体中文, 日本語, Español, Português, 한국어, Deutsch e فارسی — os mesmos oito de
[ran.chaxus.com](https://ran.chaxus.com/). Guardados em `ran-locale` (e cookie `.chaxus.com`), partilhados com
[chaxus.com](https://chaxus.com) e ran. A voz do rádio usa as vozes do browser e cai para inglês se faltar o pacote.

## Licença

MIT — ver [LICENSE](LICENSE) e [NOTICE](NOTICE). Por [chaxus](https://chaxus.com/) ·
[github.com/chaxus/cordon](https://github.com/chaxus/cordon).
