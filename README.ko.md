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
  <b>한국어</b> |
  <a href="README.de.md">Deutsch</a> |
  <a href="README.fa.md">فارسی</a>
</p>

**Cordon**은 무료 브라우저 1인칭 슈터입니다. 텍스처·모델·오디오 다운로드 없음 — 건물, 무기, 재질, 효과음, 음악은
모두 브라우저에서 생성됩니다.

**플레이:** [cordon.chaxus.com](https://cordon.chaxus.com) — WebGPU를 지원하는 최신 Chrome, Edge, Safari 또는
Firefox가 필요합니다. 브라우저 메뉴에서 PWA로 설치할 수 있으며, 재방문 시 Service Worker에서 로드합니다.

## 게임

봉쇄선 안에서 기계들은 마지막으로 받은 명령을 계속 따릅니다. 비 오는 항구의 미션 세 개를 순서대로 진행하며, 각
출구가 다음으로 이어집니다.

| 미션                          | 목표                                                         |
| ----------------------------- | ------------------------------------------------------------ |
| **철도 야드** (North Spur)    | 게이트 키카드를 얻고, 게이트 패널을 길게 눌러 충전           |
| **항구 사무소** (North Basin) | 비콘 세 개 끄기                                              |
| **Pier 9** (컨테이너 야드)    | 전원 두 줄 차단, 신호 마스트 코어 파괴 후 제시간에 배로 탈출 |

가상의 이름을 쓴 무기 다섯 정 — AK계 소총, MP5계 SMG, 펌프 샷건, Glock계 권총, 스코프가 달린 AWM계 볼트액션.
탄약 상자와 의료키트는 월드에 표시되며 사용 키로 집습니다. 일일 런, 챌린지, UI 8개 언어, 접근성 옵션이 있습니다.

### 조작

|                  | 키보드와 마우스                   | 게임패드            | 터치                     |
| ---------------- | --------------------------------- | ------------------- | ------------------------ |
| 이동 / 시점      | `W` `A` `S` `D` / 마우스          | 스틱                | 왼엄지 / 오른엄지        |
| 사격 / 조준      | 좌 / 우 버튼                      | RT / LT             | `FIRE` / `AIM`           |
| 재장전           | `R`                               | `X`                 | `RLD`                    |
| 사용 / 줍기      | `E` (목표 길게, 픽업 짧게)        | `Y`                 | `USE` (범위 안이면 표시) |
| 점프, 질주, 앉기 | `Space`, `Shift`, `C` 또는 `Ctrl` | A, L3, B            | `JUMP`                   |
| 무기             | `1`–`5`, 휠, `Q` 이전             | 십자 → 다음, ↓ 이전 | 무기 바 탭               |
| 근접, 사격 모드  | `F` 또는 `V`, `B`                 | RB 또는 R3, 십자 ←  | 모드 버튼 (소총, SMG)    |
| 유탄발사기, EMP  | `G`, `T`                          | LB, 십자 ↑          | —                        |
| 일시정지         | `Esc` 또는 `P`                    | Start               | `II`                     |

키는 설정에서 다시 묶을 수 있습니다. 화질(low–ultra, `core/prelude.ts`), 감도, 시야, Y 반전, 조준 보조(기본 끔),
볼륨, 무전 음성, 언어, 맵, 돌연변이, 전체 화면, 접근성도 여기 있습니다. 휴대폰은 가로가 좋고, 세로도 됩니다.

## 구성

- **렌더러** (`src/engine/gpu`): 물리 기반 조명, 하늘과 건물별 실내 프로브, 캐스케이드 소프트 섀도, 젖은 바닥의 평면
  반사, 빗물 잔물결 웅덩이, 절차적 베이크 재질(high에서 바닥·벽 2048), HDR 후처리, MSAA, 동적 해상도, 자동 화질
  단계.
- **뷰모델**: 둥근 모서리의 절차적 무기, 나무·세라코트, 곡률 기반 가장자리 마모, 스키닝된 팔과 장갑, 카메라 고정
  라이트, 반동, 호흡, 조준 흔들림, 이동 관성.
- **전부 절차적**: 실제 창과 층이 있는 건물, 소품, 적, 재질, 60+ 합성 효과음, 동적 스코어.
- **로딩**: Service Worker가 빌드를 프리캐시; 절차 결과는 다음 방문용으로 캐시.

## 프로젝트 구조

| 경로                            | 내용                                                        |
| ------------------------------- | ----------------------------------------------------------- |
| `src/engine/gpu`                | WebGPU 렌더러 (WGSL은 `gpu/wgsl`); `RenderList`만 읽음      |
| `src/engine/render`             | 씬 → `RenderList` 추출, 자동 화질                           |
| `src/engine/systems`            | 플레이어, 무기, 적, HUD, 오디오, 입력, 미션, 픽업           |
| `src/engine/world`              | 레벨, 건물, 바닥, 물                                        |
| `src/engine/props`, `materials` | 절차적 소품과 베이크 재질                                   |
| `src/i18n`                      | 로케일 8개                                                  |
| `build/`                        | `vite.config.ts` 빌드: Service Worker, 라이선스, 청크       |
| `public/`                       | 매니페스트, 아이콘, `robots.txt`, `sitemap.xml`, `llms.txt` |
| `e2e/`, `scripts/`              | Playwright, 벤치                                            |
| `docs/`, `changelogs/`          | 설계·로드맵; 변경마다 프로세스 기록                         |

에이전트(와 사람)는 [`AGENTS.md`](AGENTS.md)부터. [`llms.txt`](public/llms.txt)는 AI용 설명입니다.

## 개발

```bash
pnpm install
pnpm dev
```

| 명령어           | 용도                                       |
| ---------------- | ------------------------------------------ |
| `pnpm typecheck` | `tsc --noEmit`                             |
| `pnpm lint`      | oxlint (`--deny-warnings`)                 |
| `pnpm fmt:check` | oxfmt                                      |
| `pnpm test`      | vitest: shim 대등, GPU, 게임플레이         |
| `pnpm build`     | typecheck + 프로덕션 빌드                  |
| `pnpm test:e2e`  | `pnpm preview` 위 Playwright (먼저 빌드)   |
| `pnpm bench`     | 교차 벤치 (`scripts/bench.mjs`, 서버 필요) |
| `pnpm deploy`    | 빌드 후 Cloudflare Pages 게시              |

디버그 URL: `?q=<low|medium|high|ultra>`, `?level=<railyard|office|berth4>`, `?lang=<locale>`,
`?noaudio=1`, `?dynres=0`, `?seed=<n>`, `?cells=<m>`, `?show=weapon`. 콘솔: `window.__stats()`,
`window.__G`.

더 읽기: [performance roadmap](docs/performance-roadmap.md), [AAA gap](docs/aaa-gap-analysis.md),
[tech selection](docs/tech-selection.md), [architecture](docs/architecture.md), [design notes](docs/design-notes.md).

## 언어

영어, 简体中文, 日本語, Español, Português, 한국어, Deutsch, فارسی — [ran.chaxus.com](https://ran.chaxus.com/)과
같은 여덟 가지. `ran-locale`(및 `.chaxus.com` 쿠키)에 저장되어 [chaxus.com](https://chaxus.com)과 ran과 공유됩니다.
무전 음성은 브라우저 음성을 쓰고, 팩이 없으면 영어로 떨어집니다.

## 라이선스

MIT — [LICENSE](LICENSE), [NOTICE](NOTICE) 참고. [chaxus](https://chaxus.com/) ·
[github.com/chaxus/cordon](https://github.com/chaxus/cordon).
