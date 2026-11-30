---
title: WIT Bindgen
description: WebAssembly-powered WIT validation and language binding generation
outline: deep
---

# @hpcc-js/wasm-wit-bindgen

This package can validate [WIT](https://component-model.bytecodealliance.org/design/wit.html) (WebAssembly Interface Type) documents, inspect them, and generate language bindings (Rust, TypeScript, C, C++, C#, Go, MoonBit and Markdown) in browsers and Node.js.  All generators are bundled; no additional runtime dependencies or WASM downloads are needed.

Rust WASM function names are stripped while preserving WIT component metadata. Both Rust and jco core modules use the shared Zstd/Base91 packaging used by the other WASM packages, with decompression bundled into the library. Small modules skip compression when its overhead would outweigh the savings.

## Installation

::: code-group

```sh [npm]
npm install @hpcc-js/wasm-wit-bindgen
```

```sh [yarn]
yarn add @hpcc-js/wasm-wit-bindgen
```

```sh [pnpm]
pnpm add @hpcc-js/wasm-wit-bindgen
```

:::

## Validation

```typescript
import { WitBindgen } from "@hpcc-js/wasm-wit-bindgen";

const witBindgen = await WitBindgen.load();

const wit = `package example:test;

world test-world {
    export greet: func(name: string) -> string;
}`;

witBindgen.validate(wit);          // true
witBindgen.validateDetailed(wit);  // { valid: true }
witBindgen.extractInterfaces(wit); // []
```

WIT that references other files can be validated by supplying the files:

```typescript
witBindgen.validate(main, { sourcePath: "/a.wit", sourceFiles: { "/a.wit": main, "/b.wit": other } });
```

## Generating bindings

Choose a target with `generateBindings(wit, target, options)`.  All targets use the same synchronous API and return a map of generated file names to `Uint8Array` contents.

::: code-group

```typescript [Rust]
const files = witBindgen.generateBindings(wit, "rust");
```

```typescript [TypeScript]
const files = witBindgen.generateBindings(wit, "typescript");
```

:::

Read the generated files the same way for every target:

```typescript
for (const [name, content] of Object.entries(files)) {
    // content is a Uint8Array, safe for both text and binary outputs
    console.log(name, new TextDecoder().decode(content));
}
```

Supported targets: `rust`, `typescript` (`.d.ts` declarations), `c`, `cpp` (`c++`), `csharp` (`c#`), `go`, `moonbit` and `markdown` (`md`).

### Options

| Option | Targets | Description |
| --- | --- | --- |
| `worldName` | All | Select the world to generate bindings for. Defaults to the package's only/default world. |
| `sourcePath` | All | Path of the WIT content being processed. |
| `sourceFiles` | All | Map of WIT file paths to contents for resolving references between files. |
| `features` | All | WIT feature names to enable, as a string array. |
| `allFeatures` | All | Enable every WIT feature. Defaults to `false`. |
| `mode` | TypeScript | `"guest"` (default) generates types for implementing a world; `"host"` generates types for consuming a component built from it. |

```typescript
// Select a world and resolve additional WIT files
const rust = witBindgen.generateBindings(main, "rust", {
    worldName: "test-world",
    sourcePath: "/wit/main.wit",
    sourceFiles: { "/wit/main.wit": main, "/wit/other.wit": other }
});

// Use a target-specific option
const host = witBindgen.generateBindings(wit, "typescript", {
    worldName: "test-world",
    mode: "host"
});
```

Each target has typed, flat camelCase options. Unsupported options and invalid values throw rather than being silently ignored.

| Target | Additional options |
| --- | --- |
| C | `noHelpers`, `stringEncoding`, `noSigFlattening`, `noObjectFile`, `rename`, `renameWorld`, `typeSectionSuffix`, `autodropBorrows`, `sync`, `generateAsyncHelpers`, `generateThreadingHelpers` |
| Rust | `stdFeature`, `rawStrings`, `skip`, `stubs`, `exportPrefix`, `ownership`, `runtimePath`, `mapType`, `bitflagsPath`, `additionalDeriveAttributes`, `additionalDeriveIgnore`, `additionalTypeAttributes`, `additionalMemberAttributes`, `with`, `generateAll`, `typeSectionSuffix`, `disableRunCtorsOnceWorkaround`, `defaultBindingsModule`, `exportMacroName`, `pubExportMacro`, `generateUnusedTypes`, `disableCustomSectionLinkHelpers`, `sync`, `mergeStructurallyEqualTypes`, `chainableMethods` |
| C++ | `splitInterfaces`, `exportPrefix`, `internalPrefix`, `apiStyle`, `ownership`, `with` |
| C# | `stringEncoding`, `generateStub`, `runtime`, `internal`, `skipSupportFiles`, `withWitResults` |
| Go | `generateStubs`, `pkgName`, `printRemotePkgVersion`, `includeVersions`, `quiet`, `sync` |
| MoonBit | `deriveDebug`, `deriveShow`, `deriveEq`, `deriveError`, `ignoreStub`, `ignoreModuleFile`, `genDir`, `projectName`, `sync` |
| TypeScript | `name`, `map`, `instantiation`, `asyncMode`, `asyncImports`, `asyncExports`, `strict`, `callTracking`, `tlaCompat`, `flagsAsBigInt`, `variantsInlineCases`, `useNamespaceObjects`, `enumValuesScreamingSnakeCase`, `optionalResultPayloads`, `nominalResources`, `asyncImportsMayReturnSync`, `typedErrorClasses`, `separateInterfaceTypes` |

`stringEncoding` accepts `"utf8"`, `"utf16"` or `"compact-utf16"`. List options accept string arrays, map options accept string-to-string records, and `sync` / `chainableMethods` use the upstream generator's function filters. Rust's `with` maps an interface to `"generate"` or a Rust module path. See the exported option types for each target's enum values.

For example, JNI consumers can retain aggregate signatures and omit the component-type object:

```typescript
const files = witBindgen.generateBindings(wit, "c", {
    worldName: "component",
    noSigFlattening: true,
    noObjectFile: true
});
```

### Multiple WIT packages

Files in the same directory form one WIT package. Dependencies can live in `deps/` or separate directories; their resolution does not depend on the order of the map entries. Supply the primary file explicitly and select a qualified world when needed:

```typescript
const files = witBindgen.generateBindings(clientWit, "c", {
    sourcePath: "/client/world.wit",
    sourceFiles: {
        "/client/world.wit": clientWit,
        "/library/library.wit": libraryWit,
        "/definitions/types.wit": definitionsWit
    },
    worldName: "lean-bindgen:spin-client/spin3-http",
    autodropBorrows: true
});
```

The primary `wit` argument overrides its entry in `sourceFiles`. Omit `sourcePath` only when the primary file can be identified unambiguously. Paths are normalized; duplicate normalized paths, unresolved packages and dependency cycles are errors. `features` and `allFeatures` also work with `validate` and `validateDetailed`.

In Node.js, the asynchronous path helper reads one or more textual WIT files/directories, including directory `deps/` trees. It works for every target:

```typescript
const files = await witBindgen.generateBindingsFromPath(
    ["definitions/wit", "library.wit", "service/wit"],
    "c",
    { worldName: "lean-bindgen:spin-client/spin3-http", autodropBorrows: true }
);
```

Path helpers determine `sourcePath` and `sourceFiles` from their inputs; pass inline sources to `generateBindings` if you need to control that map yourself. Dependency trees are discovered for directory inputs, not single-file inputs: for a file that imports packages under `deps/`, pass its containing directory or provide the other packages explicitly. The existing asynchronous `generateTypeScript` and `generateTypeScriptFromPath` methods remain convenience aliases, not a separate generation mechanism.

## Component transpilation

Generating TypeScript declarations from WIT and transpiling an existing component are distinct operations. The latter produces executable JavaScript, core WASM files and, by default, TypeScript declarations, using the same loaded library:

```typescript
const { files, imports, exports } = witBindgen.transpile(componentBytes, {
    name: "component",
    instantiation: "async",
    nodejsCompat: false,
    namespacedExports: false,
    bindgenEnableWasmExnref: true,
    emitTypescriptDeclarations: true
});
```

`componentBytes` is a `Uint8Array`. `files` has the same binary-safe shape as binding generation; `imports` lists import specifiers and `exports` contains `[name, "function" | "instance"]` pairs. `instantiation: "async"` or `"sync"` emits an explicit `instantiate` function for a caller-provided module loader and import object; omitting it uses automatic instantiation.

Transpilation accepts the TypeScript declaration options above (except WIT-only `mode`, source and world options), plus `emitTypescriptDeclarations`, `nodejsCompat`, `namespacedExports`, `importBindings`, `base64Cutoff`, `wasiShim`, `validLiftingOptimization`, `tracing`, `noComponentErrorWrapping`, `bindgenEnableWasmExnref`, `multiMemory` and `emitConditionalSuspendingWasm`. `asyncMode: "jspi"` uses `asyncImports` / `asyncExports` filters and requires a JSPI-capable runtime.

The **generator** is self-contained, but the **generated program** still needs its component imports. Automatic instantiation maps WASI imports to the appropriate `@bytecodealliance/preview2-shim` or preview3 shim unless `wasiShim: false`; explicit instantiation leaves these imports to the caller. Install runtime shims separately if your generated program needs them. Some jco output contains a conditional `node:fs/promises` import even with `nodejsCompat: false`; browser bundlers may need to mark that built-in external. It is not used by the browser's sandboxed WASI runtime.

Transpilation defaults follow standalone `@bytecodealliance/jco-transpile`. To preserve the legacy `@bytecodealliance/jco` API's output conventions, explicitly set `nominalResources`, `asyncImportsMayReturnSync`, `typedErrorClasses`, `separateInterfaceTypes` and `noComponentErrorWrapping` to `false`.

## Node CLI

Installing this package also installs `wasm-wit-bindgen`; it does not require a native wit-bindgen or jco executable:

```sh
wasm-wit-bindgen c wit --world component --out-dir generated
wasm-wit-bindgen c wit --world component --no-sig-flattening --no-object-file --out-dir jni
wasm-wit-bindgen c definitions/wit library.wit service/wit \
  --world lean-bindgen:spin-client/spin3-http --autodrop-borrows yes --out-dir spin
wasm-wit-bindgen typescript wit --mode host --out-dir types
wasm-wit-bindgen transpile component.wasm --instantiation async --out-dir javascript
wasm-wit-bindgen c --help
wasm-wit-bindgen --version
```

Target options use native-style kebab-case flags (`noSigFlattening` becomes `--no-sig-flattening`). `worldName` is `--world` / `-w`, and the output directory is `--out-dir` / `-o`, defaulting to the current directory. List/map flags are repeatable and accept comma-separated values; map entries use `KEY=VALUE`. Rust's `--additional-type-attributes` and `--additional-member-attributes` instead take one `SELECTOR=ATTR` per occurrence, preserving commas inside attributes. Booleans may use `--flag=false`; positive booleans also support `--no-flag`. C's `--autodrop-borrows` takes `yes` or `no`. `transpile` accepts jco-style `--no-typescript`, `--no-nodejs-compat` and `--no-namespaced-exports`.

Errors print diagnostics to stderr and exit nonzero. Generated binary outputs, including C's `.o`, are written unchanged. External formatters, optimization/minification, asm.js, component construction/composition and binary WIT dependency inputs are intentionally outside this wrapper's scope.

## Compatibility changes

- Generation failures now throw instead of returning a generated `error.txt`; validation still returns `false` or a detailed invalid result. Parser and resolution diagnostics retain source paths, line/column locations and snippets for editor integration.
- Native-target library and CLI defaults follow the bundled native wit-bindgen version. In particular, Rust no longer forces `generateAll: true`; enable it explicitly when needed. External formatting is not run.
- `version()` and `--version` report the exact native generator version, including its patch version.
- TypeScript declaration generation retains its guest-mode defaults. Component transpilation follows jco's defaults instead.

## Building from source

The generators are backed by the Rust [wit-bindgen](https://github.com/bytecodealliance/wit-bindgen) libraries and [jco](https://github.com/bytecodealliance/jco).  The Rust component (`src-rs/`) is compiled to a WebAssembly component with [wasm-tools](https://github.com/bytecodealliance/wasm-tools) and transpiled to JavaScript with jco.  It requires `cargo`, the `wasm32-unknown-unknown` target and `wasm-tools` (installed by `npm run install-build-deps`):

```sh
npm run build-rs   # from the repository root, or from packages/wit-bindgen
npm run build
npm test           # vitest (node and browser)
```

The JavaScript bundle embeds jco's core WASM modules alongside the Rust component. Declaration generation uses an isolated in-memory WASI filesystem, so inline WIT sources never need to be written to disk. The CLI reuses the library bundle rather than embedding a second copy. Published `dist/notices/` includes the jco and preview2-shim licenses.

`npm run update` (and `update-major`) bumps both the npm dependencies and the Rust crates (`update-rs` / `update-rs-major`), then syncs the matching `wasm-tools` version in `scripts/rs-install.sh` and the versions listed in the root README.

<!--@include: ../../docs/wit-bindgen/src/wit-bindgen/README.md-->

## Reference

- [API Documentation](https://hpcc-systems.github.io/hpcc-js-wasm/docs/wit-bindgen/src/wit-bindgen/classes/WitBindgen.html)
