---
title: Wasm Tools
description: WebAssembly-powered port of the wasm-tools and wizer command lines
outline: deep
---

# @hpcc-js/wasm-wasm-tools

A WebAssembly build of the most used [wasm-tools](https://github.com/bytecodealliance/wasm-tools) commands (`parse`, `print`, `validate`, `strip`, `component new|embed|wit` and `compose`) plus [Wizer](https://github.com/bytecodealliance/wizer) pre-initialization for browsers and Node.js, with a drop-in command line.  No native binary, download or additional runtime dependency is needed.

The component is built from the same wasm-tools crates as the native CLI, output is byte-identical for the supported commands, and error messages use the same text.  Function names are stripped and the core module uses the shared Zstd/Base91 packaging used by the other WASM packages.

## Installation

::: code-group

```sh [npm]
npm install @hpcc-js/wasm-wasm-tools
```

```sh [yarn]
yarn add @hpcc-js/wasm-wasm-tools
```

```sh [pnpm]
pnpm add @hpcc-js/wasm-wasm-tools
```

:::

## Usage

```typescript
import { WasmTools } from "@hpcc-js/wasm-wasm-tools";

const wasmTools = await WasmTools.load();

const wasm = wasmTools.parse("(module (func (export \"f\")))"); // wasm-tools parse
wasmTools.validate(wasm, { features: "-simd" });               // wasm-tools validate --features=-simd
wasmTools.print(wasm);                                         // wasm-tools print
wasmTools.strip(wasm, { delete: ["^name$"] });                 // wasm-tools strip --delete '^name$'
```

Binary inputs also accept WebAssembly text, like the CLI.  Failures throw an `Error` carrying the same message wasm-tools prints.

### Components

```typescript
const wit = { files: { "/wit/world.wit": witText }, main: "/wit" };   // deps live in other directories, e.g. /wit/deps/foo/*.wit

const embedded = wasmTools.componentEmbed(wit, coreModule, { world: "my-world" }); // component embed
const component = wasmTools.componentNew(embedded, {                              // component new
    adapters: { wasi_snapshot_preview1: adapterBytes }                            // --adapt
});
wasmTools.componentWit(component);                                                // component wit
wasmTools.componentWit(wit, { transform: { importize: {} } });                    // component wit --importize
wasmTools.componentWitEncode(wit);                                                // component wit --wasm

wasmTools.wizer(wasm, { allowWasi: true, renames: ["_initialize=lean_wizer_resume"] });  // wizer

wasmTools.compose(root, { definitions: { lib: libBytes } });                      // compose --definitions
```

## Command line

```sh
npx wasm-wasm-tools component new module.wasm --adapt wasi_snapshot_preview1.command.wasm -o component.wasm
npx wasm-wasm-tools component wit component.wasm
npx wasm-wasm-tools validate --features=-simd module.wasm
npx wasm-wasm-tools parse module.wat -o module.wasm
npx wasm-wasm-tools compose root.wasm --definitions lib.wasm -o composed.wasm
npx wasm-wasm-tools wizer module.wasm -o module.wizened.wasm --allow-wasi --rename-func=_initialize=lean_wizer_resume
```

Flags follow wasm-tools, including `-o`, stdin via `-`, `--adapt [NAME=]MODULE` (the name defaults to the file name up to the first `.`) and `-o /dev/null`.

### Options

| Command | Library option (CLI flag) |
| --- | --- |
| `parse` | Accepts WebAssembly text; output is the binary (`-o`). |
| `validate` | `features` (`--features=-simd,-exceptions`), `validateCustomSections`. |
| `component new` | `adapters` (`--adapt [NAME=]MODULE`), `importNames` (`--import-name OLD=NEW`), `validate`, `debugNames`, `mergeImportsBasedOnSemver`, `reallocViaMemoryGrow`, `emitCanonicalNames`, `rejectLegacyNames`, `returnCallRef`.  `validate`, `debugNames` and `mergeImportsBasedOnSemver` default to on. |
| `compose` | `definitions` (`-d/--definitions`, each named after the file without its extension), `skipValidation`, `disallowImports`, `importComponents`. |

`compose` fails when the root component's imports cannot be satisfied by `definitions`.

## Wizer

[Wizer](https://github.com/bytecodealliance/wizer) pre-initializes a module: it runs an init function once at build time and snapshots the resulting memories and globals into the module, so instances start already initialized.  `wizer` is part of this package (same bundle, same `wasm-wasm-tools` CLI) and replaces the native `wizer` binary.

```ts
const wasmTools = await WasmTools.load();
const out = wasmTools.wizer(wasm, { allowWasi: true, renames: ["_initialize=lean_wizer_resume"] });
```

```sh
npx wasm-wasm-tools wizer in.wasm -o out.wasm --allow-wasi --inherit-env=false --rename-func=_initialize=lean_wizer_resume
```

### How it works

1. The module is validated.  Instructions Wizer cannot snapshot (`table.*`, `elem.drop`, `data.drop`, `ref.*`, typed `select`) are rejected.
2. The module is instrumented to export every defined memory and global.
3. It is instantiated and run: `_initialize` first if exported (reactors), then the init function, which must be an exported `[] -> []` function.
4. Memories and globals are snapshotted and the original module is rewritten with the new memory sizes, global initializers and merged non-zero data segments.  The init export (and `_initialize` if it ran) and the start section are removed.

### Options

| Library option | CLI flag | Description |
| --- | --- | --- |
| `initFunc` | `-f/--init-func` | Export to run, default `wizer.initialize`. |
| `renames` | `-r/--rename-func DST=SRC` | Rename export `SRC` to `DST` (repeatable). |
| `allowWasi` | `--allow-wasi` | Allow WASI preview1 imports during initialization.  Other imports trap if called. |
| `inheritStdio` | `--inherit-stdio[=bool]` | Forward guest stdout/stderr, default true. |
| `inheritEnv` | `--inherit-env[=bool]` | Accepted for compatibility; the guest never sees host environment variables. |
| `keepInitFunc` | `--keep-init-func[=bool]` | Keep the init export, default false. |
| `wasmBulkMemory`, `wasmMultiMemory`, `wasmMultiValue`, `wasmReferenceTypes`, `wasmSimd` | `--wasm-*[=bool]` | Feature toggles, all default true. |

The CLI reads stdin when no input file is given.  `--dir`, `--mapdir` and `--preload` are rejected.

### Differences from native wizer

- **Implementation:** Wizer 10.0.0's parse, instrument, snapshot and rewrite passes are forked into this package (Apache-2.0 WITH LLVM-exception, see `src-rs/src/wizer/LICENSE`).  Wasmtime cannot run inside WebAssembly, so initialization executes on the [wasmi](https://github.com/wasmi-labs/wasmi) interpreter.  Output was byte-identical to native wizer in the cases tested.
- **Speed:** only the build-time wizer step is slower than native (interpreter versus JIT).  The produced module contains no interpreter and runs at full speed on any engine.
- **WASI:** the built-in host has no files, arguments or environment, reads EOF on stdin, and uses a virtual monotonic clock and a fixed-seed random generator, so results are deterministic.  Guest `proc_exit` fails the run.

## Not supported

`component link|targets|semver-check|unbundle`, `--json` output, DWARF generation, `compose` configuration files and search paths (only `--definitions`), binary WIT package inputs for `component embed`, and the development tools (`smith`, `fuzz`, `mutate`, `shrink`, `dump`, `objdump`, `addr2line`, ...).
