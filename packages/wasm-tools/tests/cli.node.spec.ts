import { describe, expect, it } from "vitest";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const cli = fileURLToPath(new URL("../dist/cli.js", import.meta.url));
const run = (args: string[]) => spawnSync(process.execPath, [cli, ...args], { encoding: "utf8" });

describe("wasm-wasm-tools CLI", () => {
    it("runs the wasm-tools command line workflow", async () => {
        const directory = await mkdtemp(join(tmpdir(), "wasm-wasm-tools-"));
        try {
            await mkdir(join(directory, "wit", "deps", "dep"), { recursive: true });
            await writeFile(join(directory, "wit", "world.wit"), "package test:example@0.1.0;\ninterface functions { echo: func(value: string) -> string; }\nworld component { use test:dep/types@0.1.0.{id}; export functions; export get: func() -> id; }");
            await writeFile(join(directory, "wit", "deps", "dep", "types.wit"), "package test:dep@0.1.0;\ninterface types { type id = u32; }");
            const wit = join(directory, "wit");
            const embedded = join(directory, "embedded.wasm");
            const component = join(directory, "component.wasm");

            expect(run(["--version"]).stdout).toMatch(/^wasm-tools 1\.\d+\.\d+/);
            expect(run(["component", "embed", wit, "--dummy", "--world", "component", "-o", embedded]).status).toBe(0);
            const created = run(["component", "new", embedded, "-o", component]);
            expect(created.stderr).toBe("");
            expect(created.status).toBe(0);
            expect(run(["validate", component]).status).toBe(0);
            const printed = run(["component", "wit", component]);
            expect(printed.stdout).toContain("export test:example/functions@0.1.0");
            expect(printed.stdout).toContain("echo: func(value: string) -> string");
            expect(run(["component", "wit", wit, "--wasm", "-o", "/dev/null"]).status).toBe(0);
            expect((await readFile(component)).length).toBeGreaterThan(0);
        } finally {
            await rm(directory, { recursive: true, force: true });
        }
    });

    it("reports errors like wasm-tools", async () => {
        const directory = await mkdtemp(join(tmpdir(), "wasm-wasm-tools-"));
        try {
            const wat = join(directory, "simd.wat");
            const wasm = join(directory, "simd.wasm");
            await writeFile(wat, "(module (func (result v128) v128.const i64x2 0 0))");
            expect(run(["parse", wat, "-o", wasm]).status).toBe(0);
            expect(run(["validate", wasm]).status).toBe(0);
            const failed = run(["validate", "--features=-simd", wasm]);
            expect(failed.status).toBe(1);
            expect(failed.stderr).toContain("SIMD support is not enabled");
            expect(run(["validate", "--features=bogus", wasm]).stderr).toContain("unknown feature `bogus`");
            expect(run(["nope"]).status).toBe(1);
        } finally {
            await rm(directory, { recursive: true, force: true });
        }
    });

    it("runs component new options and compose", async () => {
        const directory = await mkdtemp(join(tmpdir(), "wasm-wasm-tools-"));
        try {
            const file = (name: string) => join(directory, name);
            await writeFile(file("lib.wat"), `(component
                (core module $m (func (export "f") (result i32) i32.const 7))
                (core instance $i (instantiate $m))
                (func $f (result u32) (canon lift (core func $i "f")))
                (instance $inst (export "f" (func $f)))
                (export "my:pkg/api" (instance $inst)))`);
            await writeFile(file("root.wat"), `(component
                (import "my:pkg/api" (instance $api (export "f" (func (result u32)))))
                (core func $f (canon lower (func $api "f")))
                (core module $m (import "a" "f" (func (result i32))) (func (export "g") (result i32) call 0))
                (core instance $i (instantiate $m (with "a" (instance (export "f" (func $f))))))
                (func $g (result u32) (canon lift (core func $i "g")))
                (export "g" (func $g)))`);
            await mkdir(file("wit"));
            await writeFile(file("wit/world.wit"), "package test:example@0.1.0;\ninterface functions { echo: func(value: string) -> string; }\nworld component { export functions; }");

            expect(run(["parse", file("lib.wat"), "-o", file("lib.wasm")]).status).toBe(0);
            expect(run(["parse", file("root.wat"), "-o", file("root.wasm")]).status).toBe(0);
            expect(run(["validate", file("lib.wasm")]).status).toBe(0);

            const composed = run(["compose", file("root.wasm"), "-d", file("lib.wasm"), "-o", file("out.wasm")]);
            expect(composed.stderr).toBe("");
            expect(composed.status).toBe(0);
            expect(run(["validate", file("out.wasm")]).status).toBe(0);
            expect(run(["compose", file("root.wasm"), "-o", file("none.wasm")]).status).toBe(1);

            expect(run(["component", "embed", file("wit"), "--dummy", "--world", "component", "-o", file("e.wasm")]).status).toBe(0);
            expect(run(["component", "new", file("e.wasm"), "--debug-names=false", "--validate=false", "-o", file("n.wasm")]).status).toBe(0);
            expect(run(["validate", file("n.wasm")]).status).toBe(0);
            expect(run(["component", "new", file("e.wasm"), "--import-name", "bad"]).stderr).toContain("invalid --import-name");
        } finally {
            await rm(directory, { recursive: true, force: true });
        }
    });
});
