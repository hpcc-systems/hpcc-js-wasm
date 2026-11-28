import { describe, expect, it } from "vitest";
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile, symlink } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { WitBindgen } from "@hpcc-js/wasm-wit-bindgen";
import { writeGeneratedFiles } from "../src/node-io.ts";

const cli = fileURLToPath(new URL("../dist/cli.js", import.meta.url));
const run = (args: string[]) => spawnSync(process.execPath, [cli, ...args], { encoding: "utf8" });
const wit = "package lean-bindgen:program@0.1.0; interface functions { echo: func(value: option<s64>) -> option<s64>; } world component { export functions; }";

describe("wasm-wit-bindgen CLI", () => {
    it("packages compressed, unnamed WASM without runtime dependencies or downloads", async () => {
        const directory = await mkdtemp(join(tmpdir(), "hpcc-wit-package-"));
        try {
            const bundle = join(directory, "index.mjs");
            await writeFile(bundle, await readFile(new URL("../dist/index.js", import.meta.url)));
            const result = spawnSync(process.execPath, ["--input-type=module", "--eval", `
                import assert from "node:assert/strict";
                import { statSync } from "node:fs";
                import { pathToFileURL } from "node:url";
                const modules = [];
                const compile = WebAssembly.compile;
                WebAssembly.compile = async bytes => {
                    const module = await compile(bytes);
                    modules.push({ module, bytes: bytes.byteLength });
                    return module;
                };
                globalThis.fetch = () => { throw new Error("Unexpected WASM download"); };
                const { WitBindgen } = await import(pathToFileURL(process.argv[1]).href);
                const generator = await WitBindgen.load();
                for (const target of ["c", "typescript"]) {
                    const files = generator.generateBindings(${JSON.stringify(wit)}, target);
                    assert(Object.values(files).some(bytes => new TextDecoder().decode(bytes).includes("echo")));
                }
                assert(modules.length > 0, "Must observe the packaged core modules");
                for (const { module } of modules) {
                    assert.equal(WebAssembly.Module.customSections(module, "name").length, 0,
                        "Packaged WASM must not retain function-name metadata");
                }
                assert(statSync(process.argv[1]).size < modules.reduce((sum, entry) => sum + entry.bytes, 0),
                    "Compressed bundle must be smaller than its uncompressed WASM payloads");
            `, bundle], { encoding: "utf8", cwd: directory });
            expect(result.status, result.stderr).toBe(0);
        } finally {
            await rm(directory, { recursive: true, force: true });
        }
    });

    it("provides version, target help and explicit failures", async () => {
        expect(run(["--version"]).stdout).toContain((await WitBindgen.load()).version());
        expect(run(["c", "--help"]).stdout).toContain("--no-sig-flattening");
        const invalid = run(["c", "--format", "missing.wit"]);
        expect(invalid.status).not.toBe(0);
        expect(invalid.stderr).toContain("Unsupported c option");
        expect(run(["c"]).status).not.toBe(0);
    });

    it("matches both normal and JNI C argument patterns", async () => {
        const directory = await mkdtemp(join(tmpdir(), "hpcc-wit-cli-"));
        try {
            const input = join(directory, "wit");
            await mkdir(input);
            await writeFile(join(input, "world.wit"), wit);
            const output = join(directory, "regular");
            const regular = run(["c", input, "--world", "component", "--out-dir", output]);
            expect(regular.status, regular.stderr).toBe(0);
            const expected = await (await WitBindgen.load()).generateBindingsFromPath(input, "c", { worldName: "component" });
            for (const [name, bytes] of Object.entries(expected)) {
                expect(new Uint8Array(await readFile(join(output, name)))).toEqual(bytes);
            }
            const jni = join(directory, "jni");
            const result = run(["c", input, "--world", "component", "--no-sig-flattening", "--no-object-file", "--out-dir", jni]);
            expect(result.status, result.stderr).toBe(0);
            expect((await readdir(jni)).sort()).toEqual(["component.c", "component.h"]);
            expect(await readFile(join(jni, "component.h"), "utf8")).toContain("void exports_lean_bindgen_program_functions_echo");
        } finally {
            await rm(directory, { recursive: true, force: true });
        }
    });

    it("preserves commas inside Rust type and member attributes", async () => {
        const directory = await mkdtemp(join(tmpdir(), "hpcc-wit-cli-"));
        try {
            const input = join(directory, "world.wit");
            await writeFile(input, "package example:test; interface types { record point { x: u32 } measure: func(p: point); } world component { export types; }");
            const output = join(directory, "out");
            const result = run(["rust", input, "--generate-all", "--additional-type-attributes",
                "example:test/types/point=#[allow(dead_code, unused)]", "--additional-member-attributes",
                "example:test/types/point.x=#[allow(unused, non_snake_case)]", "--out-dir", output]);
            expect(result.status, result.stderr).toBe(0);
            const rust = (await Promise.all((await readdir(output)).map(name => readFile(join(output, name), "utf8")))).join("\n");
            expect(rust).toContain("#[allow(dead_code, unused)]");
            expect(rust).toContain("#[allow(unused, non_snake_case)]");
        } finally {
            await rm(directory, { recursive: true, force: true });
        }
    });

    it("loads multiple root packages and writes a qualified world", async () => {
        const directory = await mkdtemp(join(tmpdir(), "hpcc-wit-cli-"));
        try {
            const library = join(directory, "library.wit");
            const client = join(directory, "client");
            await mkdir(client);
            await writeFile(library, "package lean-bindgen:program@0.1.0; interface functions { run: func(); } world component { export functions; }");
            await writeFile(join(client, "world.wit"), "package lean-bindgen:spin-client@0.1.0; world spin3-http { import lean-bindgen:program/functions@0.1.0; }");
            const output = join(directory, "out");
            const result = run(["c", "--world", "lean-bindgen:spin-client/spin3-http", "--autodrop-borrows", "yes", "--out-dir", output, library, client]);
            expect(result.status, result.stderr).toBe(0);
            expect((await readdir(output)).sort()).toEqual(["spin3_http.c", "spin3_http.h", "spin3_http_component_type.o"]);
            const standaloneClient = join(directory, "client.wit");
            await writeFile(standaloneClient, await readFile(join(client, "world.wit")));
            const multipleFiles = run(["c", library, standaloneClient, "--world", "lean-bindgen:spin-client/spin3-http", "--out-dir", output]);
            expect(multipleFiles.status, multipleFiles.stderr).toBe(0);
            await expect(writeGeneratedFiles({ "../escape": new Uint8Array() }, output)).rejects.toThrow("escapes");
            const outside = join(directory, "outside");
            await mkdir(outside);
            await symlink(outside, join(output, "link"), process.platform === "win32" ? "junction" : "dir");
            await expect(writeGeneratedFiles({ "link/nested/file": new Uint8Array() }, output)).rejects.toThrow("escapes");
            expect(await readdir(outside)).toEqual([]);
            await writeFile(join(directory, "invalid.wit"), "not wit");
            expect(run(["c", join(directory, "invalid.wit"), "--out-dir", output]).status).not.toBe(0);
        } finally {
            await rm(directory, { recursive: true, force: true });
        }
    });
});
