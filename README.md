# @hpcc-js/wasm

[![Test PR](https://github.com/hpcc-systems/hpcc-js-wasm/actions/workflows/test-pr.yml/badge.svg?branch=release-please--branches--main)](https://github.com/hpcc-systems/hpcc-js-wasm/actions/workflows/test-pr.yml)
[![release-please](https://github.com/hpcc-systems/hpcc-js-wasm/actions/workflows/release-please.yml/badge.svg)](https://github.com/hpcc-systems/hpcc-js-wasm/actions/workflows/release-please.yml)
[![Coverage Status](https://coveralls.io/repos/github/hpcc-systems/hpcc-js-wasm/badge.svg?branch=release-please--branches--main)](https://coveralls.io/github/hpcc-systems/hpcc-js-wasm?branch=release-please--branches--main)

This repository contains a collection of useful c++ libraries compiled to WASM for (re)use in Node JS, Web Browsers and JavaScript Libraries:

- [base91](https://base91.sourceforge.net/) - v0.6.0
- [duckdb](https://github.com/duckdb/duckdb) - v2.0.1
- [expat](https://libexpat.github.io/) - v2.9.0
- [graphviz](https://www.graphviz.org/) - v16.1.2
- [llama.cpp](https://github.com/ggml-org/llama.cpp) - v1.0.0
- [NeuralAmpModelerCore](https://github.com/sdatkinson/NeuralAmpModelerCore) - v0.6.0
- [zstd](https://github.com/facebook/zstd) - v1.5.7
- ...more to follow...

Built with:

- [emsdk](https://github.com/emscripten-core/emsdk) - v7.0.1
- [vcpkg](https://github.com/microsoft/vcpkg) - 2026.10.16

## CI dependency caching

The build workflows use GitHub Actions to cache vcpkg binary archives in `build/vcpkg_binary_cache`, without NuGet or Mono. Cache keys include the runner OS/architecture, checked-out vcpkg commit, and a hash of `vcpkg.json`, `vcpkg-overlays/**`, and `scripts/cpp-install-emsdk.sh`.

Only exact keys are restored. Dependency or toolchain changes start a fresh cache rather than accumulating obsolete archives; GitHub evicts older snapshots according to its cache retention and storage limits. vcpkg restores the installed packages, including their license metadata, from matching ABI archives.

With `CI=true`, the WASM triplet builds only release dependency libraries. Local builds retain both Debug and Release libraries. The CI flag is tracked in vcpkg's ABI hash to keep these modes separate.

## Homepage and Documents

- [Homepage](https://hpcc-systems.github.io/hpcc-js-wasm/)
  - [Base91](https://hpcc-systems.github.io/hpcc-js-wasm/docs/base91/src/base91/classes/Base91.html)
  - [DuckDB](https://hpcc-systems.github.io/hpcc-js-wasm/docs/duckdb/src/duckdb/classes/DuckDB.html)
  - [Expat](https://hpcc-systems.github.io/hpcc-js-wasm/docs/expat/src/expat/classes/Expat.html)
  - [Graphviz](https://hpcc-systems.github.io/hpcc-js-wasm/docs/graphviz/src/graphviz/classes/Graphviz.html)
  - [Graphviz CLI](https://hpcc-systems.github.io/hpcc-js-wasm/docs/graphviz-cli.html)
  - [Llama](https://hpcc-systems.github.io/hpcc-js-wasm/docs/llama/src/llama/classes/Llama.html)
  - [Llama CLI](https://hpcc-systems.github.io/hpcc-js-wasm/docs/llama-cli.html)
  - [NeuralAmpModelerCore](https://hpcc-systems.github.io/hpcc-js-wasm/docs/nam-core/src/neuralAmpModelerCore/classes/NeuralAmpModelerCore.html)
  - [Zstd](https://hpcc-systems.github.io/hpcc-js-wasm/docs/zstd/src/zstd/classes/Zstd.html)

## AI Assistant / Copilot Instructions

This repository includes comprehensive instructions for AI assistants and GitHub Copilot:

- [Main Instructions](.github/instructions/main.md) - Repository overview and architecture
- [Development Workflow](.github/instructions/workflow.md) - Step-by-step development processes
- [Package Patterns](.github/instructions/patterns.md) - Common patterns and quick reference
- [Troubleshooting Guide](.github/instructions/troubleshooting.md) - Debugging and problem resolution
- Package-specific guides in `packages/*/` directories

## Packages

This repository is a monorepo with the following packages:

- @hpcc-js/wasm-base91
- @hpcc-js/wasm-duckdb
- @hpcc-js/wasm-expat
- @hpcc-js/wasm-graphviz
- @hpcc-js/wasm-graphviz-cli
- @hpcc-js/wasm-llama
- @hpcc-js/wasm-llama-cli
- @hpcc-js/wasm-nam-core
- @hpcc-js/wasm-zstd
- @hpcc-js/wasm (meta package for backward compatibility)

## Quick Start

```ts
import { Base91 } from "@hpcc-js/wasm-base91";
import { Graphviz } from "@hpcc-js/wasm-graphviz";
import { Zstd } from "@hpcc-js/wasm-zstd";

// Graphviz  ---
async function dot2svg() {
  const graphviz = await Graphviz.load();
  console.log("svg:  ", graphviz.dot("digraph G { Hello -> World }"));
}

dot2svg();

// Base91 + Zstd ---
const text =
  "Lorem ipsum dolor sit amet, consectetur adipiscing elit. Sed non risus. Suspendisse lectus tortor, dignissim sit amet, adipiscing nec, ultricies sed, dolor. Cras elementum ultrices diam. Maecenas ligula massa, varius a, semper congue, euismod non, mi.  Lorem ipsum dolor sit amet, consectetur adipiscing elit. Sed non risus. Suspendisse lectus tortor, dignissim sit amet, adipiscing nec, ultricies sed, dolor. Cras elementum ultrices diam. Maecenas ligula massa, varius a, semper congue, euismod non, mi.";
const data = new TextEncoder().encode(text);

async function compressDecompress() {
  const zstd = await Zstd.load();
  const compressed_data = zstd.compress(data);
  const base91 = await Base91.load();
  const base91Str = base91.encode(compressed_data);

  const compressed_data2 = base91.decode(base91Str);
  const data2 = zstd.decompress(compressed_data2);
  const text2 = new TextDecoder().decode(data2);

  console.log("Text Length:  ", text.length);
  console.log("Compressed Length:  ", compressed_data.length);
  console.log("Base91 Length:  ", base91Str.length);
  console.log("Passed:  ", text === text2);
}

compressDecompress();
```

### Resource management with `using`

Every loader (`Base91`, `DuckDB`, `Expat`, `Graphviz`, `Llama`, `NeuralAmpModelerCore` and `Zstd`) returns a disposable singleton. With TypeScript 5.2+ (and `"ESNext.Disposable"` in `lib`) you can use `using` declarations; leaving the scope is equivalent to calling `X.unload()`, and resources are disposed in reverse declaration order:

```ts
import { Base91 } from "@hpcc-js/wasm-base91";
import { Zstd } from "@hpcc-js/wasm-zstd";

async function compressEncode(data: Uint8Array): Promise<string> {
  using zstd = await Zstd.load();
  using base91 = await Base91.load();
  return base91.encode(zstd.compress(data));
} // Base91.unload(), then Zstd.unload()
```

Because each instance is a shared singleton, disposing it unloads the module for every caller in the current JavaScript context. Only use `using` at the scope that owns the module's lifetime. Disposing an instance that has already been unloaded does nothing.

## Quick Migration from v1

v1.x.x

```ts
import { graphviz, wasmFolder } from "@hpcc-js/wasm";

wasmFolder("https://cdn.jsdelivr.net/npm/@hpcc-js/wasm/dist");

const dot = "digraph G { Hello -> World }";

graphviz.dot(dot).then((svg) => {
  const div = document.getElementById("placeholder");
  div.innerHTML = svg;
});

graphvizVersion.then((version) => console.log(version));
```

v2.x.x

```ts
import { Graphviz } from "@hpcc-js/wasm";

const dot = "digraph G { Hello -> World }";

Graphviz.load().then((graphviz) => {
  const svg = graphviz.dot(dot);
  const div = document.getElementById("placeholder");
  div.innerHTML = svg;

  console.log(graphviz.version());
});
```

Notes:

- wasmFolder is no longer needed
- All wasm libraries have the same asynchronous load pattern
  - `const instance = await <Wasm>.load();`

v3.x.x

```ts
import { Graphviz } from "@hpcc-js/wasm-graphviz";

const dot = "digraph G { Hello -> World }";

Graphviz.load().then((graphviz) => {
  const svg = graphviz.dot(dot);
  const div = document.getElementById("placeholder");
  div.innerHTML = svg;

  console.log(graphviz.version());
});
```

## Build Instructions

The following instructions are for building the entire repository from scratch. In general the instructions assume you are running from within a bash terminal.

- Windows (With WSL2 and Git Bash installed)
- Linux (native or WSL2)
- MacOS
- Docker

## Pre-requisites

To get an idea of what pre-requisites are required, please see the following files:

- [Dockerfile](docker/ubuntu-dev.dockerfile)
- [GH Action Ubuntu](.github/workflows/test-pr.yml)
- Node.js (CI runs Node.js 22 and 24; docs deploy uses Node.js 20)

## Steps (Docker)

```bash
git clone https://github.com/hpcc-systems/hpcc-js-wasm.git
cd hpcc-js-wasm
npm ci
npm run build-docker
```

## Steps (Windows, Linux, MacOS)

```bash
git clone https://github.com/hpcc-systems/hpcc-js-wasm.git
cd hpcc-js-wasm
npm ci
npm run install-build-deps
npm run build
```

## Documentation build

After building the packages, run `npm run build-docs` to generate TypeDoc
Markdown and the VitePress site. PR CI checks this command on Ubuntu / Node.js 22
before release CI deploys the documentation.

TypeDoc currently requires minimatch 10's `matchOne` method. Its scoped
dependency override must remain separate from the minimatch 11 override used
by the other tools; forcing version 11 into TypeDoc crashes documentation
generation. This compatibility pin retains a moderate minimatch advisory in
the documentation tooling until TypeDoc supports the patched major version.
