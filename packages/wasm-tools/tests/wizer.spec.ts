import { describe, expect, it } from "vitest";
import { WasmTools } from "@hpcc-js/wasm-wasm-tools";

// A reactor shaped like lean-bindgen's: `_initialize` plus `wizer.initialize`, using WASI while initializing.
const module = `(module
  (import "wasi_snapshot_preview1" "fd_write" (func $fdw (param i32 i32 i32 i32) (result i32)))
  (import "wasi_snapshot_preview1" "random_get" (func $rand (param i32 i32) (result i32)))
  (memory (export "memory") 2)
  (global $g (mut i32) (i32.const 1))
  (global $h (mut i64) (i64.const 0))
  (data (i32.const 8) "hello")
  (func (export "_initialize") (global.set $h (i64.const 77)))
  (func (export "lean_wizer_resume") (global.set $h (i64.const 78)))
  (func (export "wizer.initialize")
    (i32.store (i32.const 100) (i32.const 0x2a2a2a2a))
    (global.set $g (i32.add (global.get $g) (i32.const 41)))
    (drop (call $rand (i32.const 200) (i32.const 8)))
    (i32.store8 (i32.const 70000) (i32.const 9))
    (i32.store (i32.const 1000) (i32.const 8))
    (i32.store (i32.const 1004) (i32.const 5))
    (drop (call $fdw (i32.const 1) (i32.const 1000) (i32.const 1) (i32.const 1100))))
  (func (export "get") (result i32) (global.get $g)))`;

const imports = { wasi_snapshot_preview1: { fd_write: () => 0, random_get: () => 0 } };

describe("wizer", () => {
    it("snapshots memory and globals after initialization", async () => {
        const wasmTools = await WasmTools.load();
        const out = wasmTools.wizer(wasmTools.parse(module), { allowWasi: true, renames: ["_initialize=lean_wizer_resume"], inheritStdio: false });
        wasmTools.validate(out);
        const { exports } = (await WebAssembly.instantiate(out, imports)).instance;
        const memory = new Uint8Array((exports.memory as WebAssembly.Memory).buffer);
        expect(exports.get).toBeInstanceOf(Function);
        expect((exports.get as () => number)()).toBe(42);
        expect([...memory.slice(100, 104)]).toEqual([0x2a, 0x2a, 0x2a, 0x2a]);
        expect(memory[70000]).toBe(9);
        expect(exports["wizer.initialize"]).toBeUndefined();
        // `--rename-func=_initialize=lean_wizer_resume` publishes the resume function as `_initialize`.
        expect(exports["lean_wizer_resume"]).toBeUndefined();
        expect(exports["_initialize"]).toBeInstanceOf(Function);
    });

    it("keeps the init function on request and honours --init-func", async () => {
        const wasmTools = await WasmTools.load();
        const wasm = wasmTools.parse(`(module (memory (export "memory") 1) (func (export "setup") (i32.store (i32.const 0) (i32.const 7))))`);
        const out = wasmTools.wizer(wasm, { initFunc: "setup", keepInitFunc: true });
        const { exports } = (await WebAssembly.instantiate(out)).instance;
        expect(new Uint8Array((exports.memory as WebAssembly.Memory).buffer)[0]).toBe(7);
        expect(exports.setup).toBeInstanceOf(Function);
    });

    it("runs a heavy, call-intensive init without exhausting the host stack", async () => {
        const wasmTools = await WasmTools.load();
        // Regression: wasmi's default recursive dispatch overflowed the native stack on real (Lean) modules.
        const wasm = wasmTools.parse(`(module
          (memory (export "memory") 1)
          (func $fib (param i32) (result i32)
            (if (result i32) (i32.lt_u (local.get 0) (i32.const 2))
              (then (local.get 0))
              (else (i32.add
                (call $fib (i32.sub (local.get 0) (i32.const 1)))
                (call $fib (i32.sub (local.get 0) (i32.const 2)))))))
          (func (export "wizer.initialize") (i32.store (i32.const 0) (call $fib (i32.const 27)))))`);
        const out = wasmTools.wizer(wasm);
        const { exports } = (await WebAssembly.instantiate(out)).instance;
        expect(new DataView((exports.memory as WebAssembly.Memory).buffer).getInt32(0, true)).toBe(196418);
    });

    it("rejects WASI imports unless allowed", () => {
        return WasmTools.load().then(wasmTools => {
            const wasm = wasmTools.parse(module);
            expect(() => wasmTools.wizer(wasm)).toThrow(/attempted to call an unknown imported function/);
        });
    });

    it("reports a missing or mistyped init function", async () => {
        const wasmTools = await WasmTools.load();
        expect(() => wasmTools.wizer(wasmTools.parse(`(module (func (export "f")))`))).toThrow("does not have a `wizer.initialize` export");
        expect(() => wasmTools.wizer(wasmTools.parse(`(module (func (export "wizer.initialize") (param i32)))`))).toThrow("does not have type `[] -> []`");
    });
});
