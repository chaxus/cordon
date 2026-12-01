# Cordon

[![Play](https://img.shields.io/badge/play-cordon.chaxus.com-0b0d0f?style=flat-square)](https://cordon.chaxus.com)
[![Source](https://img.shields.io/badge/source-github.com%2Fchaxus%2Fcordon-0b0d0f?style=flat-square)](https://github.com/chaxus/cordon)
[![License: MIT](https://img.shields.io/badge/license-MIT-0b0d0f?style=flat-square)](LICENSE)

<p align="center">
  <a href="README.md">English</a> |
  <a href="README.zh-CN.md">简体中文</a> |
  <a href="README.ja.md">日本語</a> |
  <b>Español</b> |
  <a href="README.pt.md">Português</a> |
  <a href="README.ko.md">한국어</a> |
  <a href="README.de.md">Deutsch</a> |
  <a href="README.fa.md">فارسی</a>
</p>

**Cordon** es un disparo en primera persona gratuito en el navegador. Sin descargas de texturas, modelos ni audio:
edificios, armas, materiales, sonidos y música se generan en tu navegador.

**Jugar:** [cordon.chaxus.com](https://cordon.chaxus.com) — hace falta un navegador con WebGPU (Chrome, Edge, Safari o
Firefox recientes). Puedes instalarlo como PWA; las visitas siguientes cargan desde el service worker.

## El juego

Dentro del cordón, las máquinas siguen la última orden que recibieron. Tres misiones en un puerto bajo la lluvia, en
orden; cada salida lleva a la siguiente:

| Misión                               | Objetivo                                                                            |
| ------------------------------------ | ----------------------------------------------------------------------------------- |
| **Patio de vías** (North Spur)       | Coge la tarjeta de la puerta y mantén el panel mientras carga                       |
| **Oficina del puerto** (North Basin) | Apaga tres balizas                                                                  |
| **Muelle 9** (patio de contenedores) | Corta dos alimentaciones, destruye los núcleos del mástil y llega al barco a tiempo |

Cinco armas con nombres ficticios inspirados en armas conocidas: rifle tipo AK, SMG tipo MP5, escopeta de corredera,
pistola tipo Glock y francotirador de cerrojo tipo AWM con mira. Cajas de munición y botiquines están marcados en el
mundo y se toman con la tecla de uso. Hay run diario, desafíos, ocho idiomas de UI y opciones de accesibilidad.

### Controles

|                         | Teclado y ratón                         | Mando                         | Táctil                     |
| ----------------------- | --------------------------------------- | ----------------------------- | -------------------------- |
| Mover / mirar           | `W` `A` `S` `D` / ratón                 | sticks                        | pulgar izq. / der.         |
| Disparar / apuntar      | botón izq. / der.                       | RT / LT                       | `FIRE` / `AIM`             |
| Recargar                | `R`                                     | `X`                           | `RLD`                      |
| Usar / coger            | `E` (mantener objetivos, tocar pickups) | `Y`                           | `USE` (aparece al alcance) |
| Saltar, sprint, agachar | `Space`, `Shift`, `C` o `Ctrl`          | A, L3, B                      | `JUMP`                     |
| Armas                   | `1`–`5`, rueda, `Q` anterior            | D-pad → siguiente, ↓ anterior | tocar la tira de armas     |
| Cuerpo a cuerpo, modo   | `F` o `V`, `B`                          | RB o R3, D-pad ←              | botón de modo (rifle, SMG) |
| Lanzagranadas, EMP      | `G`, `T`                                | LB, D-pad ↑                   | —                          |
| Pausa                   | `Esc` o `P`                             | Start                         | `II`                       |

Las teclas se reasignan en Ajustes, junto con calidad (low–ultra; `core/prelude.ts`), sensibilidad, FOV, invertir Y,
asistencia al apuntar (off por defecto), volumen, voz de radio, idioma, mapa, mutaciones, pantalla completa y accesibilidad.
En móvil va mejor en horizontal; el vertical también funciona.

## Qué incluye

- **Renderizador** (`src/engine/gpu`): iluminación PBR, cielo y probes interiores por edificio, sombras suaves en
  cascada, reflexión planar en suelo mojado, charcos con ripples, materiales horneados procedurales (suelo y paredes a
  2048 en high), post HDR, MSAA, resolución dinámica y bajada automática de calidad.
- **Viewmodel**: armas procedurales con bordes redondeados, madera y cerakote, desgaste por curvatura, brazos con skin
  y guantes, luz fija a cámara, retroceso, respiración, sway de mira e inercia de movimiento.
- **Todo procedural**: edificios con ventanas y plantas reales, props, enemigos, materiales, más de 60 SFX sintetizados
  y una partitura dinámica.
- **Carga**: el service worker precachea el build; los resultados procedurales se cachean para la siguiente visita.

## Estructura del proyecto

| Ruta                            | Qué                                                                     |
| ------------------------------- | ----------------------------------------------------------------------- |
| `src/engine/gpu`                | Renderizador WebGPU (WGSL en `gpu/wgsl`); solo lee `RenderList`         |
| `src/engine/render`             | Escena → extracción de `RenderList`, calidad automática                 |
| `src/engine/systems`            | Sistemas: jugador, arma, enemigos, HUD, audio, input, misiones, pickups |
| `src/engine/world`              | Niveles, edificios, suelo, agua                                         |
| `src/engine/props`, `materials` | Props y materiales horneados procedurales                               |
| `src/i18n`                      | Ocho locales                                                            |
| `build/`                        | Pasos de build de `vite.config.ts`: service worker, licencias, chunks   |
| `public/`                       | Manifest, iconos, `robots.txt`, `sitemap.xml`, `llms.txt`               |
| `e2e/`, `scripts/`              | Tests Playwright, benches                                               |
| `docs/`, `changelogs/`          | Diseño y hojas de ruta; nota de proceso por cada cambio                 |

Los agentes (y las personas) empiezan en [`AGENTS.md`](AGENTS.md); [`llms.txt`](public/llms.txt) describe el juego para
búsqueda con IA.

## Desarrollo

```bash
pnpm install
pnpm dev
```

| Comando          | Propósito                                                    |
| ---------------- | ------------------------------------------------------------ |
| `pnpm typecheck` | `tsc --noEmit`                                               |
| `pnpm lint`      | oxlint (`--deny-warnings`)                                   |
| `pnpm fmt:check` | oxfmt                                                        |
| `pnpm test`      | vitest: paridad del shim, unidades GPU, gameplay             |
| `pnpm build`     | typecheck + build de producción                              |
| `pnpm test:e2e`  | Playwright contra `pnpm preview` (build antes)               |
| `pnpm bench`     | Benches alternados (`scripts/bench.mjs`, servidor en marcha) |
| `pnpm deploy`    | Build y publicación en Cloudflare Pages                      |

Parámetros de depuración: `?q=<low|medium|high|ultra>`, `?level=<railyard|office|berth4>`, `?lang=<locale>`,
`?noaudio=1`, `?dynres=0`, `?seed=<n>`, `?cells=<m>`, `?show=weapon`. En consola: `window.__stats()`,
`window.__G`.

Más lectura: [performance roadmap](docs/performance-roadmap.md), [AAA gap](docs/aaa-gap-analysis.md),
[tech selection](docs/tech-selection.md), [architecture](docs/architecture.md), [design notes](docs/design-notes.md).

## Idiomas

Inglés, 简体中文, 日本語, Español, Português, 한국어, Deutsch y فارسی — los mismos ocho que
[ran.chaxus.com](https://ran.chaxus.com/). Se guarda en `ran-locale` (y cookie `.chaxus.com`) y se comparte con
[chaxus.com](https://chaxus.com) y ran. La voz de radio usa las voces del navegador y cae a inglés si falta el paquete.

## Licencia

MIT — ver [LICENSE](LICENSE) y [NOTICE](NOTICE). Por [chaxus](https://chaxus.com/) ·
[github.com/chaxus/cordon](https://github.com/chaxus/cordon).
