# Cordon

[![Play](https://img.shields.io/badge/play-cordon.chaxus.com-0b0d0f?style=flat-square)](https://cordon.chaxus.com)
[![Source](https://img.shields.io/badge/source-github.com%2Fchaxus%2Fcordon-0b0d0f?style=flat-square)](https://github.com/chaxus/cordon)
[![License: MIT](https://img.shields.io/badge/license-MIT-0b0d0f?style=flat-square)](LICENSE)

<p align="center">
  <a href="README.md">English</a> |
  <a href="README.zh-CN.md">简体中文</a> |
  <b>日本語</b> |
  <a href="README.es.md">Español</a> |
  <a href="README.pt.md">Português</a> |
  <a href="README.ko.md">한국어</a> |
  <a href="README.de.md">Deutsch</a> |
  <a href="README.fa.md">فارسی</a>
</p>

**Cordon** は、無料のブラウザ一人称シューターです。テクスチャ／モデル／音声のダウンロードなし——建物・武器・質感・効果音・音楽はすべてブラウザ内で生成されます。

**プレイ：** [cordon.chaxus.com](https://cordon.chaxus.com) — WebGPU 対応の最近の Chrome / Edge / Safari / Firefox が必要です。ブラウザのメニューから PWA としてインストールでき、再訪問は Service Worker から読み込みます。

## ゲーム

封鎖線の内側では、機械は最後に受けた命令に従い続けます。雨の港で 3 つのミッションを順番に進め、各出口が次へつながります。

| ミッション                    | 目標                                                                |
| ----------------------------- | ------------------------------------------------------------------- |
| **貨物ヤード**（North Spur）  | ゲートのキーカードを取り、ゲートパネルを長押しして充電する          |
| **港湾事務所**（North Basin） | ビーコンを 3 つ停止する                                             |
| **Pier 9**（コンテナヤード）  | 電源を 2 系統切断し、信号マストのコアを破壊して、時間内に船へ逃げる |

架空名の武器が 5 丁——AK 系ライフル、MP5 系 SMG、ポンプショットガン、Glock 系ピストル、スコープ付き AWM 系ボルトアクション。弾薬箱と医療キットはワールドに表示され、使用キーで取得。デイリーラン、チャレンジ、8 言語 UI、アクセシビリティ設定もあります。

### 操作

|                                | キーボード／マウス                  | ゲームパッド         | タッチ                        |
| ------------------------------ | ----------------------------------- | -------------------- | ----------------------------- |
| 移動／視点                     | `W` `A` `S` `D`／マウス             | スティック           | 左親指／右親指                |
| 射撃／照準                     | 左／右ボタン                        | RT／LT               | `FIRE`／`AIM`                 |
| リロード                       | `R`                                 | `X`                  | `RLD`                         |
| 使用／取得                     | `E`（目標は長押し、拾得はタップ）   | `Y`                  | `USE`（範囲内で表示）         |
| ジャンプ、スプリント、しゃがみ | `Space`、`Shift`、`C` または `Ctrl` | A、L3、B             | `JUMP`                        |
| 武器                           | `1`–`5`、ホイール、`Q` 前の武器     | 十字 → 次、↓ 前      | 武器ストリップをタップ        |
| 近接、射撃モード               | `F` または `V`、`B`                 | RB または R3、十字 ← | モードボタン（ライフル、SMG） |
| グレネードランチャー、EMP      | `G`、`T`                            | LB、十字 ↑           | —                             |
| 一時停止                       | `Esc` または `P`                    | Start                | `II`                          |

キーは設定で再割り当てできます。画質（low〜ultra、`core/prelude.ts`）、感度、視野、Y 反転、エイムアシスト（既定オフ）、音量、無線ボイス、言語、マップ、ミューテーション、フルスクリーン、アクセシビリティもここです。スマホは横向きがおすすめです（縦向きも可）。

## 内容

- **レンダラー**（`src/engine/gpu`）：物理ベース照明、空と建物ごとの室内プローブ、カスケードソフトシャドウ、濡れ地面の平面反射、雨の波紋の水たまり、手続きベイク材質（high では地面・壁 2048）、HDR ポスト、MSAA、動的解像度、自動画質ステップ。
- **ビューモデル**：角丸の手続き武器、木／セラコート、曲率ベースのエッジ摩耗、スキン腕とグローブ、カメラ固定ライト、反動、呼吸、照準揺れ、移動慣性。
- **すべて手続き**：実窓と階のある建物、小物、敵、材質、60+ の合成 SE、動的スコア。
- **読み込み**：Service Worker がビルドをプリキャッシュ；手続き結果は次回訪問用にキャッシュ。

## プロジェクト構成

| パス                            | 内容                                                                    |
| ------------------------------- | ----------------------------------------------------------------------- |
| `src/engine/gpu`                | WebGPU レンダラー（WGSL は `gpu/wgsl`）；`RenderList` のみ読む          |
| `src/engine/render`             | シーン → `RenderList` 抽出、自動画質                                    |
| `src/engine/systems`            | ゲームシステム：プレイヤー、武器、敵、HUD、音声、入力、ミッション、拾得 |
| `src/engine/world`              | レベル、建物、地面、水面                                                |
| `src/engine/props`, `materials` | 手続き小物とベイク材質                                                  |
| `src/i18n`                      | 8 ロケール                                                              |
| `build/`                        | `vite.config.ts` のビルド：Service Worker、ライセンス、チャンク         |
| `public/`                       | マニフェスト、アイコン、`robots.txt`、`sitemap.xml`、`llms.txt`         |
| `e2e/`、`scripts/`              | Playwright、ベンチ                                                      |
| `docs/`、`changelogs/`          | 設計とロードマップ；変更ごとのプロセス記録                              |

エージェント（と人）は [`AGENTS.md`](AGENTS.md) から。[`llms.txt`](public/llms.txt) は AI 向けの説明です。

## 開発

```bash
pnpm install
pnpm dev
```

| コマンド         | 用途                                                |
| ---------------- | --------------------------------------------------- |
| `pnpm typecheck` | `tsc --noEmit`                                      |
| `pnpm lint`      | oxlint（`--deny-warnings`）                         |
| `pnpm fmt:check` | oxfmt                                               |
| `pnpm test`      | vitest：shim 対比、GPU、ゲームプレイ                |
| `pnpm build`     | typecheck + 本番ビルド                              |
| `pnpm test:e2e`  | `pnpm preview` 上の Playwright（先にビルド）        |
| `pnpm bench`     | 交互ベンチ（`scripts/bench.mjs`、サーバ起動が必要） |
| `pnpm deploy`    | ビルドして Cloudflare Pages へ                      |

デバッグ用 URL：`?q=<low|medium|high|ultra>`、`?level=<railyard|office|berth4>`、`?lang=<locale>`、
`?noaudio=1`、`?dynres=0`、`?seed=<n>`、`?cells=<m>`、`?show=weapon`。コンソール：`window.__stats()`、
`window.__G`。

関連：[performance roadmap](docs/performance-roadmap.md)、[AAA gap](docs/aaa-gap-analysis.md)、
[tech selection](docs/tech-selection.md)、[architecture](docs/architecture.md)、[design notes](docs/design-notes.md)。

## 言語

英語、简体中文、日本語、Español、Português、한국어、Deutsch、فارسی —— [ran.chaxus.com](https://ran.chaxus.com/) と同じ 8 つ。`ran-locale`（と `.chaxus.com` cookie）に保存され、[chaxus.com](https://chaxus.com) と ran で共有されます。無線ボイスはブラウザの音声を使い、パックが無いとき英語にフォールバックします。

## ライセンス

MIT — [LICENSE](LICENSE) と [NOTICE](NOTICE) を参照。[chaxus](https://chaxus.com/) ·
[github.com/chaxus/cordon](https://github.com/chaxus/cordon)。
