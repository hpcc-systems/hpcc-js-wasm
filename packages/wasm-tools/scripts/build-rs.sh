#!/bin/bash

# Build the wasm-tools Rust crate into a WebAssembly component and transpile it to JS.
# Tools: cargo (Rust), wasm-tools (component model), jco (JS transpilation)
# Usage: build-rs.sh [--dev]

set -e

export PATH="$HOME/.cargo/bin:$PATH"
if command -v rustup >/dev/null 2>&1; then
    RUSTUP_TOOLCHAIN_BIN="$(dirname "$(rustup which rustc)")"
    export PATH="$RUSTUP_TOOLCHAIN_BIN:$PATH"
fi

PKG_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
RS_DIR="$PKG_DIR/src-rs"
OUT_DIR="$PKG_DIR/../../build/packages/wasm-tools"
mkdir -p "$OUT_DIR"
OUT_DIR="$(cd "$OUT_DIR" && pwd)"

CARGO_FLAGS="--release"
CARGO_PROFILE="release"
if [[ "$1" == "--dev" ]]; then
    CARGO_FLAGS=""
    CARGO_PROFILE="debug"
fi

cd "$RS_DIR"
cargo build --target wasm32-unknown-unknown $CARGO_FLAGS

CORE_WASM="$RS_DIR/target/wasm32-unknown-unknown/$CARGO_PROFILE/wasm_tools_wasm.wasm"
STRIPPED_WASM="$RS_DIR/target/wasm_tools_wasm.stripped.wasm"
EMBEDDED_WASM="$RS_DIR/target/wasm_tools_wasm.embedded.wasm"
COMPONENT_WASM="$RS_DIR/target/wasm_tools_wasm.component.wasm"

wasm-tools strip --delete '^name$' "$CORE_WASM" -o "$STRIPPED_WASM"
wasm-tools component embed wit/ "$STRIPPED_WASM" --world wasm-tools-wasm -o "$EMBEDDED_WASM"
wasm-tools component new "$EMBEDDED_WASM" -o "$COMPONENT_WASM"

# The package bundler wraps the core modules with the shared Zstd/Base91 loader.
rm -f "$OUT_DIR/wasm_tools_wasm.js" "$OUT_DIR/wasm_tools_wasm.d.ts"
npx jco transpile "$COMPONENT_WASM" -o "$OUT_DIR" --name wasm_tools_wasm --base64-cutoff 0 --quiet

echo "wasm-tools component: $OUT_DIR"
