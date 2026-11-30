import { describe, it, expect } from "vitest";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { WitBindgen } from "@hpcc-js/wasm-wit-bindgen";

const TEST_WIT = `package example:test;

world test-world {
    export greet: func(name: string) -> string;
}
`;

const decode = (files: Record<string, Uint8Array>) => Object.values(files).map(f => new TextDecoder().decode(f)).join("\n");

describe("wit-bindgen typescript", function () {
    it("guest", async function () {
        const witBindgen = await WitBindgen.load();
        const files = await witBindgen.generateTypeScript(TEST_WIT);
        expect(Object.keys(files).some(name => name.endsWith(".d.ts"))).toBe(true);
        expect(decode(files)).toContain("greet");
    });

    it("host", async function () {
        const witBindgen = await WitBindgen.load();
        const guest = await witBindgen.generateTypeScript(TEST_WIT, { mode: "guest", worldName: "test-world" });
        const host = await witBindgen.generateTypeScript(TEST_WIT, { mode: "host", worldName: "test-world" });
        expect(decode(host)).toContain("greet");
        expect(decode(host)).not.toEqual(decode(guest));
    });

    it("treats undefined declaration settings as omitted", async function () {
        const witBindgen = await WitBindgen.load();
        const defaults = witBindgen.generateBindings(TEST_WIT, "typescript");
        const files = witBindgen.generateBindings(TEST_WIT, "typescript", {
            nominalResources: undefined, asyncImportsMayReturnSync: undefined,
            typedErrorClasses: undefined, separateInterfaceTypes: undefined, optionalResultPayloads: undefined
        });
        expect(files).toEqual(defaults);
    });

    it("from path", async function () {
        const witBindgen = await WitBindgen.load();
        const dir = await mkdtemp(join(tmpdir(), "wit-bindgen-test-"));
        try {
            const witPath = join(dir, "test.wit");
            await writeFile(witPath, TEST_WIT, "utf8");
            const files = await witBindgen.generateTypeScriptFromPath(witPath, { name: undefined });
            expect(Object.keys(files)).toContain("test.d.ts");
            expect(decode(files)).toContain("greet");
        } finally {
            await rm(dir, { recursive: true, force: true });
        }
    });

    it("invalid WIT", async function () {
        const witBindgen = await WitBindgen.load();
        await expect(witBindgen.generateTypeScript("not wit")).rejects.toThrow();
    });

    it("from a directory with dependencies", async function () {
        const witBindgen = await WitBindgen.load();
        const dir = await mkdtemp(join(tmpdir(), "wit-bindgen-test-"));
        try {
            await mkdir(join(dir, "deps", "logging"), { recursive: true });
            await writeFile(join(dir, "main.wit"), `package local:demo;
world my-world {
    import example:logging/logger;
    export run: func();
}`);
            await writeFile(join(dir, "deps", "logging", "logging.wit"),
                "package example:logging; interface logger { log: func(message: string); }");
            const files = await witBindgen.generateTypeScriptFromPath(dir);
            expect(decode(files)).toContain("log");
            expect(decode(files)).toContain("run");
        } finally {
            await rm(dir, { recursive: true, force: true });
        }
    });
});
