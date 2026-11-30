import { describe, expect, it } from "vitest";
import { WitBindgen } from "@hpcc-js/wasm-wit-bindgen";

// Component containing an i32 addition module, canonically lifted as add(u32, u32) -> u32.
export const component = Uint8Array.from(atob("AGFzbQ0AAQABNABhc20BAAAAAQcBYAJ/fwF/AwIBAAcHAQNhZGQAAAoJAQcAIAAgAWoLAAkEbmFtZQACAW0CBAEAAAAHCwFAAgFheQFieQB5BgkBAAABAANhZGQIBgEAAAAAAAsJAQADYWRkAQAAACgOY29tcG9uZW50LW5hbWUBBgARAQABbQEGABIBAAFpAQcBAQADYWRk"), char => char.charCodeAt(0));

describe("component transpilation", () => {
    it("produces executable bindings, declarations and metadata", async () => {
        const generator = await WitBindgen.load();
        const result = generator.transpile(component, {
            name: "math", instantiation: "async", nodejsCompat: false,
            namespacedExports: false, bindgenEnableWasmExnref: true, emitTypescriptDeclarations: true
        });
        expect(result.imports).toEqual([]);
        expect(result.exports).toEqual([["add", "function"]]);
        expect(result.files["math.core.wasm"]).toBeInstanceOf(Uint8Array);
        expect(new TextDecoder().decode(result.files["math.d.ts"])).toContain("add");
        const source = new TextDecoder().decode(result.files["math.js"]);
        const module: {
            instantiate(load: (name: string) => Promise<WebAssembly.Module>, imports: object): Promise<{ add(a: number, b: number): number }>;
        } = await import(/* @vite-ignore */ `data:text/javascript;base64,${btoa(source)}`);
        const instance = await module.instantiate(name => WebAssembly.compile(result.files[name]), {});
        expect(instance.add(20, 22)).toBe(42);
    });

    it("supports declaration suppression and rejects invalid input/options", async () => {
        const generator = await WitBindgen.load();
        const result = generator.transpile(component, { instantiation: "sync", emitTypescriptDeclarations: false });
        expect(Object.keys(result.files).some(name => name.endsWith(".d.ts"))).toBe(false);
        expect(() => generator.transpile(component, { optimize: true } as never)).toThrow("Unsupported transpile option");
        expect(() => generator.transpile(new Uint8Array([0, 1, 2]))).toThrow();
    });

    it("exposes declaration controls through the ordinary TypeScript target", async () => {
        const generator = await WitBindgen.load();
        const wit = "package local:demo; world app { export echo: func(value: string) -> string; }";
        const files = generator.generateBindings(wit, "typescript", { name: "custom", mode: "host", instantiation: "async" });
        expect(Object.keys(files)).toContain("custom.d.ts");
        expect(new TextDecoder().decode(files["custom.d.ts"])).toContain("instantiate");
    });
});
