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
  <a href="README.de.md">Deutsch</a> |
  <b>فارسی</b>
</p>

**Cordon** یک شوتر اول‌شخص رایگان در مرورگر است. بدون دانلود بافت، مدل یا صدا: ساختمان‌ها، سلاح‌ها، متریال‌ها،
افکت‌ها و موسیقی همه در مرورگر تولید می‌شوند.

**بازی:** [cordon.chaxus.com](https://cordon.chaxus.com) — به مرورگر با WebGPU نیاز دارد (Chrome، Edge، Safari یا
Firefox تازه). می‌توانید آن را به‌صورت PWA نصب کنید؛ بازدیدهای بعدی از Service Worker بار می‌شوند.

## بازی

داخل محدودهٔ cordon، ماشین‌ها هنوز آخرین دستوری را که گرفته‌اند اجرا می‌کنند. سه مأموریت در بندر بارانی، به‌ترتیب؛ هر
خروجی به بعدی می‌رسد:

| مأموریت                     | هدف                                                                       |
| --------------------------- | ------------------------------------------------------------------------- |
| **محوطهٔ ریلی** (North Spur) | کارت دروازه را بردارید، سپس پنل را نگه دارید تا شارژ شود                  |
| **دفتر بندر** (North Basin) | سه بیکن را خاموش کنید                                                     |
| **اسکله ۹** (محوطهٔ کانتینر) | دو تغذیهٔ برق را قطع کنید، هسته‌های دکل را نابود کنید، به‌موقع به قایق برسید |

پنج سلاح با نام‌های خیالی الهام‌گرفته از اسلحه‌های شناخته‌شده — تفنگ الگوی AK، SMG الگوی MP5، شاتگان پمپی، تپانچه
الگوی Glock و اسنایپر bolt-action الگوی AWM با اسکوپ. جعبه‌های مهمات و کیت پزشکی در دنیا علامت‌گذاری شده‌اند و با کلید
استفاده برداشته می‌شوند. ران روزانه، چالش‌ها، هشت زبان UI و دسترس‌پذیری هم هست.

### کنترل‌ها

|                      | صفحه‌کلید و ماوس                          | گیم‌پد                | لمس                       |
| -------------------- | ---------------------------------------- | -------------------- | ------------------------- |
| حرکت / نگاه          | `W` `A` `S` `D` / ماوس                   | استیک‌ها              | شست چپ / راست             |
| شلیک / نشانه‌گیری     | دکمهٔ چپ / راست                           | RT / LT              | `FIRE` / `AIM`            |
| پر کردن مجدد         | `R`                                      | `X`                  | `RLD`                     |
| استفاده / برداشتن    | `E` (نگه‌داشتن برای هدف، ضربه برای پیکاپ) | `Y`                  | `USE` (در برد ظاهر می‌شود) |
| پرش، دویدن، خم شدن   | `Space`، `Shift`، `C` یا `Ctrl`          | A، L3، B             | `JUMP`                    |
| سلاح‌ها                | `1`–`5`، چرخ، `Q` قبلی                   | D-pad → بعدی، ↓ قبلی | نوار سلاح را بزنید         |
| نزدیک‌جنگی، حالت شلیک | `F` یا `V`، `B`                          | RB یا R3، D-pad ←    | دکمهٔ حالت (تفنگ، SMG)     |
| نارنجک‌انداز، EMP     | `G`، `T`                                 | LB، D-pad ↑          | —                         |
| مکث                  | `Esc` یا `P`                             | Start                | `II`                      |

کلیدها در تنظیمات قابل تغییرند؛ کیفیت (low تا ultra؛ در `core/prelude.ts`)، حساسیت، میدان دید، معکوس Y، کمک
نشانه‌گیری (پیش‌فرض خاموش)، صدا، صدای رادیو، زبان، نقشه، جهش‌ها، تمام‌صفحه و دسترس‌پذیری هم آنجا هستند. روی گوشی افقی
بهتر است؛ عمودی هم کار می‌کند.

## محتوا

- **رندرر** (`src/engine/gpu`): نورپردازی فیزیکی، آسمان و پروب داخلی هر ساختمان، سایهٔ نرم آبشاری، بازتاب صفحه‌ای روی
  زمین خیس، گودال با موج باران، متریال پختهٔ رویه‌ای (زمین و دیوار در high روی ۲۰۴۸)، زنجیرهٔ پس‌پردازش HDR، MSAA،
  وضوح پویا و کاهش خودکار کیفیت.
- **ویومدل**: سلاح‌های رویه‌ای با لبهٔ گرد، چوب و cerakote، سایش لبه بر اساس انحنا، بازو و دستکش اسکین‌شده، نور ثابت
  به دوربین، لگد، نفس، نوسان نشانه و اینرسی حرکت.
- **همه‌چیز رویه‌ای**: ساختمان با پنجره و طبقهٔ واقعی، اشیاء صحنه، دشمنان، متریال، بیش از ۶۰ افکت صوتی سنتزشده و موسیقی پویا.
- **بارگذاری**: Service Worker بیلد را precache می‌کند؛ نتایج رویه‌ای برای بازدید بعدی کش می‌شوند.

## ساختار پروژه

| مسیر                            | چیست                                                        |
| ------------------------------- | ----------------------------------------------------------- |
| `src/engine/gpu`                | رندرر WebGPU (WGSL در `gpu/wgsl`)؛ فقط `RenderList` می‌خواند |
| `src/engine/render`             | صحنه → استخراج `RenderList`، کیفیت خودکار                   |
| `src/engine/systems`            | سیستم‌ها: بازیکن، سلاح، دشمن، HUD، صدا، ورودی، مأموریت، پیکاپ |
| `src/engine/world`              | سطح، ساختمان، زمین، آب                                      |
| `src/engine/props`, `materials` | اشیاء صحنه و متریال پختهٔ رویه‌ای                             |
| `src/i18n`                      | هشت locale                                                  |
| `build/`                        | مراحل بیلد `vite.config.ts`: Service Worker، مجوزها، chunk  |
| `public/`                       | مانیفست، آیکون، `robots.txt`، `sitemap.xml`، `llms.txt`     |
| `e2e/`، `scripts/`              | تست Playwright، بنچ                                         |
| `docs/`، `changelogs/`          | طراحی و نقشهٔ راه؛ یادداشت فرآیند برای هر تغییر              |

ایجنت‌ها (و انسان‌ها) از [`AGENTS.md`](AGENTS.md) شروع می‌کنند؛ [`llms.txt`](public/llms.txt) بازی را برای AI توصیف
می‌کند.

## توسعه

```bash
pnpm install
pnpm dev
```

| فرمان            | هدف                                            |
| ---------------- | ---------------------------------------------- |
| `pnpm typecheck` | `tsc --noEmit`                                 |
| `pnpm lint`      | oxlint (`--deny-warnings`)                     |
| `pnpm fmt:check` | oxfmt                                          |
| `pnpm test`      | vitest: هم‌ترازی shim، واحد GPU، گیم‌پلی         |
| `pnpm build`     | typecheck + بیلد تولید                         |
| `pnpm test:e2e`  | Playwright روی `pnpm preview` (اول بیلد)       |
| `pnpm bench`     | بنچ متناوب (`scripts/bench.mjs`، سرور لازم است) |
| `pnpm deploy`    | بیلد و انتشار روی Cloudflare Pages             |

پارامترهای دیباگ: `?q=<low|medium|high|ultra>`، `?level=<railyard|office|berth4>`، `?lang=<locale>`،
`?noaudio=1`، `?dynres=0`، `?seed=<n>`، `?cells=<m>`، `?show=weapon`. در کنسول: `window.__stats()`،
`window.__G`.

مطالعهٔ بیشتر: [performance roadmap](docs/performance-roadmap.md)، [AAA gap](docs/aaa-gap-analysis.md)،
[tech selection](docs/tech-selection.md)، [architecture](docs/architecture.md)، [design notes](docs/design-notes.md).

## زبان‌ها

انگلیسی، 简体中文، 日本語، Español، Português، 한국어، Deutsch و فارسی — همان هشت‌تای
[ran.chaxus.com](https://ran.chaxus.com/). در `ran-locale` (و کوکی `.chaxus.com`) ذخیره می‌شود و با
[chaxus.com](https://chaxus.com) و ran مشترک است. صدای رادیو از صداهای مرورگر استفاده می‌کند و اگر بسته نباشد به انگلیسی
برمی‌گردد.

## مجوز

MIT — [LICENSE](LICENSE) و [NOTICE](NOTICE). از [chaxus](https://chaxus.com/) ·
[github.com/chaxus/cordon](https://github.com/chaxus/cordon).
