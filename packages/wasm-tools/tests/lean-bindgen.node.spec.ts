import { describe, expect, it } from "vitest";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

// The wasm-tools invocations lean-bindgen relies on, run through the CLI exactly as it spells them.
const cli = fileURLToPath(new URL("../dist/cli.js", import.meta.url));
const run = (args: string[], cwd: string) => spawnSync(process.execPath, [cli, ...args], { encoding: "utf8", cwd });

const adapter = `(module (func (export "fd_write") (param i32 i32 i32 i32) (result i32) i32.const 0))`;
const program = `(module
  (import "wasi_snapshot_preview1" "fd_write" (func (param i32 i32 i32 i32) (result i32)))
  (memory (export "memory") 1)
  (func (export "f") (result i32) i32.const 1)
  (func (export "cabi_realloc") (param i32 i32 i32 i32) (result i32) i32.const 0))`;
const lib = `(component
  (core module $m (func (export "f") (result i32) i32.const 7))
  (core instance $i (instantiate $m))
  (func $f (result u32) (canon lift (core func $i "f")))
  (instance $inst (export "f" (func $f)))
  (export "my:pkg/api" (instance $inst)))`;
const root = `(component
  (import "my:pkg/api" (instance $api (export "f" (func (result u32)))))
  (core func $f (canon lower (func $api "f")))
  (core module $m (import "a" "f" (func (result i32))) (func (export "g") (result i32) call 0))
  (core instance $i (instantiate $m (with "a" (instance (export "f" (func $f))))))
  (func $g (result u32) (canon lift (core func $i "g")))
  (export "g" (func $g)))`;

describe("lean-bindgen wasm-tools usage", () => {
    it("handles the build pipeline", async () => {
        const dir = await mkdtemp(join(tmpdir(), "hpcc-lean-"));
        const ok = (args: string[]) => {
            const result = run(args, dir);
            expect(result.stderr).toBe("");
            expect(result.status).toBe(0);
            return result.stdout;
        };
        try {
            await writeFile(join(dir, "w.wit"), "package t:e@0.1.0;\nworld w { export f: func() -> u32; }");
            for (const [name, text] of Object.entries({ "ad": adapter, "program": program, "lib": lib, "root": root })) {
                await writeFile(join(dir, `${name}.wat`), text);
                ok(["parse", `${name}.wat`, "-o", `${name}.wasm`]);
            }
            // The adapter name is the file name up to the first '.'
            for (const kind of ["command", "reactor"]) {
                ok(["parse", "ad.wat", "-o", `wasi_snapshot_preview1.${kind}.wasm`]);
            }

            ok(["component", "embed", "w.wit", "program.wasm", "--world", "w", "-o", "embedded.wasm"]);
            for (const kind of ["command", "reactor"]) {
                ok(["component", "new", "embedded.wasm", "--adapt", `wasi_snapshot_preview1.${kind}.wasm`, "-o", `${kind}.wasm`]);
                ok(["validate", `${kind}.wasm`]);
                expect(ok(["component", "wit", `${kind}.wasm`])).toContain("f: func() -> u32");
            }
            ok(["component", "new", "embedded.wasm", "--adapt", `wasi_snapshot_preview1=ad.wasm`, "-o", "named.wasm"]);

            ok(["component", "wit", "w.wit", "--wasm", "-o", "/dev/null"]);

            ok(["compose", "root.wasm", "--definitions", "lib.wasm", "-o", "composed.wasm"]);
            ok(["validate", "composed.wasm"]);
            expect(ok(["component", "wit", "composed.wasm"])).not.toContain("my:pkg/api");
            expect((await readFile(join(dir, "composed.wasm"))).length).toBeGreaterThan(0);
        } finally {
            await rm(dir, { recursive: true, force: true });
        }
    });

    it("fails the way lean-bindgen expects", async () => {
        const dir = await mkdtemp(join(tmpdir(), "hpcc-lean-"));
        try {
            await writeFile(join(dir, "simd.wat"), "(module (func (result v128) v128.const i64x2 0 0))");
            await writeFile(join(dir, "eh.wat"), "(module (tag $t) (func try_table (catch_all 0) end))");
            await writeFile(join(dir, "bad.wit"), "package t:e; world w { export f: func(x: nope); }");
            expect(run(["parse", "simd.wat", "-o", "simd.wasm"], dir).status).toBe(0);
            expect(run(["parse", "eh.wat", "-o", "eh.wasm"], dir).status).toBe(0);

            expect(run(["validate", "simd.wasm"], dir).status).toBe(0);
            const simd = run(["validate", "--features=-simd", "simd.wasm"], dir);
            expect(simd.status).not.toBe(0);
            expect(simd.stderr).toContain("SIMD support is not enabled");

            expect(run(["validate", "eh.wasm"], dir).status).toBe(0);
            const eh = run(["validate", "--features=-exceptions,-legacy-exceptions", "eh.wasm"], dir);
            expect(eh.status).not.toBe(0);
            expect(eh.stderr).toContain("exceptions proposal not enabled");

            const bad = run(["component", "wit", "bad.wit", "--wasm", "-o", "/dev/null"], dir);
            expect(bad.status).not.toBe(0);
            expect(bad.stderr).toContain("nope");
        } finally {
            await rm(dir, { recursive: true, force: true });
        }
    });

    it("pre-initializes with the wizer flags Wasm.cmake uses", async () => {
        const dir = await mkdtemp(join(tmpdir(), "hpcc-lean-wizer-"));
        try {
            await writeFile(join(dir, "in.wat"), `(module
              (memory (export "memory") 1)
              (func (export "wizer.initialize") (i32.store (i32.const 16) (i32.const 5)))
              (func (export "lean_wizer_resume")))`);
            expect(run(["parse", "in.wat", "-o", "in.wasm"], dir).status).toBe(0);
            const result = run(["wizer", "in.wasm", "-o", "in.wasm.wizened", "--allow-wasi", "--inherit-env=false", "--rename-func=_initialize=lean_wizer_resume"], dir);
            expect(result.stderr).toBe("");
            expect(result.status).toBe(0);
            const { exports } = (await WebAssembly.instantiate(await readFile(join(dir, "in.wasm.wizened")))).instance;
            expect(new Uint8Array((exports.memory as WebAssembly.Memory).buffer)[16]).toBe(5);
            expect(exports["wizer.initialize"]).toBeUndefined();
            expect(exports["_initialize"]).toBeInstanceOf(Function);
        } finally {
            await rm(dir, { recursive: true, force: true });
        }
    });
});
