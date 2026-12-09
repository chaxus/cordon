# 2026-12-09 — Adopt `ranlexer@0.1.0` (`ranlexer/wgsl`) for AST WGSL Linting, Struct Reflection, and `wesl-plugin` `?reflect`

## 1. Context

Following `changelogs/2026-12-08-wgslender-wesl-static-validation.md`, Cordon had WESL modular linking (`wesl` + `wesl-plugin`) and semantic compilation (`wgslender.validate()`), while `src/engine/gpu/wgsl-smoothstep.test.ts` still used hand-rolled line-by-line regexes to catch reverse `smoothstep(low, high, x)` edges and TypeScript uniform packing (`FROXEL_U_FLOATS = 240`) had no automated WGSL struct byte-size reflection check. Meanwhile, `ranlexer@0.1.0` was published to npm with `ranlexer/wgsl` (WGSL/WESL parser, W3C Table 15.4.1 struct layout reflector, AST linter, and `ranlexerReflectExtension()` adapter for `wesl-plugin`).

## 2. Thinking and Evaluation

| Option                                                                                                                                                                             | Decision     | Reason                                                                                                                                                                                                                                                     |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Keep hand-rolled regex `wgsl-smoothstep.test.ts` alongside `wgslender`                                                                                                             | **Rejected** | Line-regex scanning cannot parse nested expressions, block comments, or struct/binding declarations; misses `no-struct-shadowing` and `no-duplicate-binding`                                                                                               |
| Replace `wesl-plugin` completely with `ranlexer/vite-wgsl` right now                                                                                                               | **Deferred** | `wesl-plugin` + `staticBuildExtension` is already green and spec-tracked; composing `ranlexerReflectExtension()` inside `viteWesl({ extensions: [...] })` gives `?reflect` struct/binding metadata with zero disruption to existing `.wesl?static` imports |
| Install `ranlexer@^0.1.0` as `devDependency`, wire `ranlexerReflectExtension()`, replace regex guard with `ranlexer/wgsl` AST lint, and add `FroxelU` layout reflection assertions | **Chosen**   | Zero runtime bundle overhead; upgrades `pnpm check:wgsl` to AST-level linting (`no-reverse-smoothstep`, `no-struct-shadowing`, `no-duplicate-binding`) and W3C struct byte-size verification                                                               |

## 3. Approach

- **`package.json` / `pnpm-lock.yaml` / `pnpm-workspace.yaml`**:
  - Added `ranlexer@^0.1.0` to `devDependencies` (build-time and test-time only; zero client bundle impact).
- **`vite.config.ts` & `src/wesl-env.d.ts`**:
  - Registered `ranlexerReflectExtension()` from `ranlexer/wgsl` in `viteWesl({ extensions: [staticBuildExtension, ranlexerReflectExtension()] })`.
  - Added TypeScript module declaration for `*.wesl?reflect` exporting `code`, `structs`, `bindings`, and `entryPoints`.
- **`src/engine/gpu/wgsl-smoothstep.test.ts`**:
  - Replaced the hand-rolled regex scanner with `parseWgsl` + `lintWgsl` from `ranlexer/wgsl`, checking both every raw `.wgsl`/`.wesl` file under `src/engine/gpu/wgsl/` and every assembled f32/f16 shader in `allShaderSources()`.
- **`src/engine/gpu/wgsl-validate.test.ts`**:
  - Added a reflection guard using `reflectWgsl(parseWgsl(FROXEL_INJECT_SHADER))` and an end-to-end `./wgsl/post/froxel-inject.wesl?reflect` import assertion verifying `FroxelU.size === FROXEL_U_FLOATS * 4` (960 bytes), `cs_inject` entry point, bindings, and `wgslender.validate()` parity.
- **`AGENTS.md`**:
  - Updated shader rules and `pnpm check:wgsl` description to document `ranlexer/wgsl` and `.wesl?reflect`.

## 4. Problems and Fixes

- **npm async publish propagation delay**: Immediately after publishing `ranlexer@0.1.0`, `pnpm add -D ranlexer@^0.1.0` briefly saw `0.0.9` until npm's registry finished indexing `0.1.0` (~30s later). Re-running `pnpm add -D ranlexer@^0.1.0` resolved cleanly and pnpm recorded `ranlexer@0.1.0` in `minimumReleaseAgeExclude` in `pnpm-workspace.yaml`.

## 5. Verification

- `pnpm check:wgsl`: `wgsl-smoothstep.test.ts` (2/2) + `wgsl-validate.test.ts` (4/4) passed in ~580 ms.
- `pnpm check` (`fmt:check` + `lint` + `typecheck` + `test`): all tests, oxlint, oxfmt, and TypeScript checks passed with zero warnings/errors.
- `pnpm build`: clean production build with `viteWesl` + `ranlexerReflectExtension()`.
- Not run locally: Playwright `pnpm test:e2e` (covered by GitHub Actions CI on the PR).

## 6. Leftovers

- Gradually adopt `*.wesl?reflect` for additional uniform structs (e.g. scene/post/sky uniforms) so TS `Float32Array` packing offsets can be asserted directly against reflected WGSL field offsets in unit tests.
