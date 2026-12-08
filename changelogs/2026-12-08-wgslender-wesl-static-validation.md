# 2026-12-08 — Industry-Standard WGSL Toolchain: wgslender + WESL + Static Validation

## Summary

Replaced the hand-rolled regex WGSL minifier (`build/wgsl-minify.ts`) with an industry-standard WGSL toolchain:

1. **Parser-backed minification (`wgslender@1.6.0`, CC0-1.0)**: Replaced regex comment/whitespace stripping in `build/wgsl-minify.ts` with `wgslender`'s WASM WGSL parser (`minifyWhitespace: true, minifyIdentifiers: false, minifySyntax: false, treeShaking: false`), handling nested block comments (`/* /* ... */ */`), `//` inside block comments, and WGSL token boundaries per spec. Minifies both `.wgsl?raw` and `.wesl?static` outputs during `vite build`.
2. **Modular WGSL + Dead Code Elimination (`wesl@0.7.31` + `wesl-plugin@0.6.81`, MIT)**: Added `wesl.toml` (`edition = "2026_pre"`, `root = "src/engine/gpu/wgsl"`) and wired `viteWesl({ extensions: [staticBuildExtension] })` in `vite.config.ts`. Migrated `src/engine/gpu/wgsl/post/froxel-inject.wgsl` → `froxel-inject.wesl` with `import package::sky::horizon::horizonColorP;`, replacing manual string concatenation in `src/engine/gpu/froxel.ts`.
3. **Static WGSL compilation & semantic validation (`wgslender.validate()`)**: Added `src/engine/gpu/wgsl-validate.test.ts` validating every assembled shader in `allShaderSources(false)` (f32) and `allShaderSources(true)` (f16) plus WESL static linking + DCE at `pnpm test` time without needing a WebGPU browser context.

## Genuine Shader Bugs & Structural Fixes Caught

- **Variable/struct shadowing in `post/ssao.wgsl` and `post/composite.wgsl`**: `wgslender.validate()` flagged `let P = ...` shadowing module-scope `struct P` from `post/uniforms.wgsl`. Renamed local `P` → `vp` in both shaders.
- **Function-body string splicing in `bake/`**: Replaced the 4 half-open brace fragments (`paint-head.wgsl`, `paint-tail.wgsl`, `hazard-head.wgsl`, `hazard-tail.wgsl`) and bare-statement `n3.wgsl` with valid WGSL modules (`struct N3Out` + `fn evalN3(...)` in `n3.wgsl`, plus complete `paint.wgsl` and `hazard.wgsl`). Every `.wgsl` file in `src/engine/gpu/wgsl/` is now a syntactically valid top-level WGSL module.
- **Test discovery**: Included `build/**/*.test.ts` in `vitest.config.ts` so `build/wgsl-minify.test.ts` runs as part of `pnpm test`.

## Verification

- `pnpm fmt:check`: 478 files clean
- `pnpm lint`: 382 files, 0 warnings, 0 errors
- `pnpm typecheck`: 0 errors
- `pnpm test`: 103 test files, 574 tests passed (including `wgsl-validate.test.ts`, `froxel.test.ts`, `build/wgsl-minify.test.ts`)
- `pnpm build`: 625 modules transformed, built cleanly
