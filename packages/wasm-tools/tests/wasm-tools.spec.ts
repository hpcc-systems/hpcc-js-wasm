import { describe, expect, it } from "vitest";
import { WasmTools } from "@hpcc-js/wasm-wasm-tools";

const wit = `package test:example@0.1.0;
interface functions { echo: func(value: string) -> string; }
world component { export functions; }`;
const sources = { files: { "/wit/world.wit": wit }, main: "/wit" };

describe("wasm-tools", () => {
    it("reports its version", async () => {
        expect((await WasmTools.load()).version()).toMatch(/^1\.\d+\.\d+$/);
    });

    it("round trips text and binary", async () => {
        const wasmTools = await WasmTools.load();
        const wasm = wasmTools.parse("(module (func (export \"f\")))");
        expect([...wasm.slice(0, 4)]).toEqual([0, 0x61, 0x73, 0x6d]);
        wasmTools.validate(wasm);
        expect(wasmTools.print(wasm)).toContain("(export \"f\"");
    });

    it("honours validation features", async () => {
        const wasmTools = await WasmTools.load();
        const simd = wasmTools.parse("(module (func (result v128) v128.const i64x2 0 0))");
        wasmTools.validate(simd);
        expect(() => wasmTools.validate(simd, { features: "-simd" })).toThrow("SIMD support is not enabled");
        expect(() => wasmTools.validate(new Uint8Array([1, 2, 3]))).toThrow();
    });

    it("validates custom sections and rejects invalid text", async () => {
        const wasmTools = await WasmTools.load();
        const wasm = wasmTools.parse("(module (func $named))");
        wasmTools.validate(wasm, { validateCustomSections: true });
        wasmTools.validate("(module)");
        expect(() => wasmTools.parse("(module (bogus))")).toThrow();
    });

    it("honours component new options", async () => {
        const wasmTools = await WasmTools.load();
        const embedded = wasmTools.componentEmbed(sources, undefined, { world: "component", dummy: {} });
        const withNames = wasmTools.componentNew(embedded, { debugNames: true });
        const withoutNames = wasmTools.componentNew(embedded, { debugNames: false, validate: false });
        wasmTools.validate(withNames);
        wasmTools.validate(withoutNames);
        expect(withoutNames.length).toBeLessThan(withNames.length);
        expect(() => wasmTools.componentNew(wasmTools.parse("(module)"), { importNames: { a: "b" } })).not.toThrow();
        expect(() => wasmTools.componentNew(new Uint8Array([1, 2, 3]))).toThrow();
    });

    it("strips custom sections", async () => {
        const wasmTools = await WasmTools.load();
        const wasm = wasmTools.parse("(module (func $named))");
        expect(wasmTools.strip(wasm, { all: true }).length).toBeLessThan(wasm.length);
    });

    it("embeds, wraps and prints a component", async () => {
        const wasmTools = await WasmTools.load();
        const embedded = wasmTools.componentEmbed(sources, undefined, { world: "component", dummy: {} });
        const component = wasmTools.componentNew(embedded);
        wasmTools.validate(component);
        const printed = wasmTools.componentWit(component);
        expect(printed).toContain("export test:example/functions@0.1.0");
        expect(printed).toContain("echo: func(value: string) -> string");
        expect(wasmTools.componentWit(sources, { transform: { importize: {} } })).toContain("import functions");
        expect(wasmTools.componentWitEncode(sources).length).toBeGreaterThan(0);
    });

    it("reports WIT errors", async () => {
        const wasmTools = await WasmTools.load();
        expect(() => wasmTools.componentWit({ files: { "/wit/a.wit": "package a:b; interface i { f: func(x: nope); }" }, main: "/wit" })).toThrow(/nope/);
    });

    it("composes definitions", async () => {
        const wasmTools = await WasmTools.load();
        const lib = wasmTools.parse(`(component
            (core module $m (func (export "f") (result i32) i32.const 7))
            (core instance $i (instantiate $m))
            (func $f (result u32) (canon lift (core func $i "f")))
            (instance $inst (export "f" (func $f)))
            (export "my:pkg/api" (instance $inst)))`);
        const root = wasmTools.parse(`(component
            (import "my:pkg/api" (instance $api (export "f" (func (result u32)))))
            (core func $f (canon lower (func $api "f")))
            (core module $m (import "a" "f" (func (result i32))) (func (export "g") (result i32) call 0))
            (core instance $i (instantiate $m (with "a" (instance (export "f" (func $f))))))
            (func $g (result u32) (canon lift (core func $i "g")))
            (export "g" (func $g)))`);
        const composed = wasmTools.compose(root, { definitions: { lib } });
        wasmTools.validate(composed);
        expect(wasmTools.componentWit(composed)).not.toContain("import my:pkg/api");
        expect(() => wasmTools.compose(root, { definitions: {} })).toThrow(/no dependencies/);
    });
});
