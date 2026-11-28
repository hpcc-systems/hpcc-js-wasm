import { witValidator } from "../../../build/packages/wit-bindgen/wit_bindgen_wasm.js";
import type * as Validator from "../../../build/packages/wit-bindgen/interfaces/wit-bindgen-wasm-wit-validator.js";
import { $init } from "@bytecodealliance/jco-transpile/component";
import type { BindingsTarget, GenerateBindingsOptions, GenerateTypeScriptOptions, TranspileOptions, WitSource } from "./options.ts";
import { canonicalTarget, commonSpecs, validateOptions } from "./options.ts";
import { prepareSources } from "./sources.ts";
import { typeScriptFiles, transpile, type TranspileResult } from "./jco.ts";

type WitValidator = typeof Validator;

const validator: WitValidator = witValidator;

export interface WitValidationResult {
    valid: boolean;
    error?: string;
    errorType?: "validation" | "dependency" | "parsing";
}

//  The component returns file contents as Latin1 strings so binary data survives the string boundary.
function latin1ToBytes(content: string): Uint8Array {
    const bytes = new Uint8Array(content.length);
    for (let i = 0; i < content.length; ++i) {
        bytes[i] = content.charCodeAt(i) & 0xff;
    }
    return bytes;
}

function decodeFileMap(json: string): Record<string, Uint8Array> {
    const files: Record<string, string> = JSON.parse(json);
    const retVal: Record<string, Uint8Array> = {};
    for (const [name, content] of Object.entries(files)) {
        retVal[name] = latin1ToBytes(content);
    }
    return retVal;
}

function generationError(error: unknown): Error {
    if (error instanceof Error && "payload" in error && typeof error.payload === "string") {
        return new Error(error.payload, { cause: error });
    }
    return error instanceof Error ? error : new Error(String(error));
}

let g_witBindgen: Promise<WitBindgen> | undefined;

/**
 * The wit-bindgen WASM library, provides WIT validation and language binding generation
 * by wrapping the Rust [wit-bindgen](https://github.com/bytecodealliance/wit-bindgen) generators
 * and the bundled jco TypeScript generator.
 *
 * ```ts
 * import { WitBindgen } from "@hpcc-js/wasm-wit-bindgen";
 *
 * const witBindgen = await WitBindgen.load();
 *
 * const wit = `package example:test;
 * world test-world {
 *     export greet: func(name: string) -> string;
 * }`;
 *
 * console.log(witBindgen.validate(wit));
 * const files = witBindgen.generateBindings(wit, "rust");
 * ```
 */
export class WitBindgen {

    private constructor() {
    }

    /**
     * Compiles and instantiates the WASM library.
     *
     * ::: tip
     * `load()` returns a process-wide singleton, calling it multiple times is safe.
     * :::
     *
     * @returns A promise to an instance of the WitBindgen class.
     */
    static load(): Promise<WitBindgen> {
        if (!g_witBindgen) {
            g_witBindgen = $init.then(() => new WitBindgen());
        }
        return g_witBindgen;
    }

    /**
     * Unloading is a no-op, the component is self-contained and shared.  Provided for API symmetry with other packages.
     */
    static unload() {
        g_witBindgen = undefined;
    }

    /**
     * @returns The exact version of the wit-bindgen libraries the WASM was built with (e.g. "0.63.0").
     */
    version(): string {
        return validator.getWitBindgenVersion();
    }

    /**
     * @param content WIT source
     * @param source optional multi-file context
     * @returns true if the WIT parses and resolves
     */
    validate(content: string, source?: WitSource): boolean {
        return this.validateDetailed(content, source).valid;
    }

    /**
     * @param content WIT source
     * @param source optional multi-file context
     * @returns validity plus error details when invalid
     */
    validateDetailed(content: string, source?: WitSource): WitValidationResult {
        try {
            validateOptions("markdown", source ?? {});
            const prepared = prepareSources(content, source ?? {});
            return JSON.parse(validator.validateWitSyntaxDetailed(content, prepared.path, JSON.stringify(prepared.files), source?.features ?? [], source?.allFeatures ?? false));
        } catch (error) {
            return { valid: false, error: generationError(error).message, errorType: "validation" };
        }
    }

    /**
     * @param content WIT source
     * @returns The names of the interfaces declared in the package
     */
    extractInterfaces(content: string): string[] {
        const retVal = validator.extractInterfaces(content);
        return retVal ? retVal.split(",").map(name => name.trim()) : [];
    }

    /**
     * @param content WIT source
     * @returns true if the package declares at least one world
     */
    hasWorldDefinition(content: string): boolean {
        return validator.hasWorldDefinition(content);
    }

    /**
     * @param filename name to test
     * @returns true if the filename has a `.wit` extension
     */
    isWitFileExtension(filename: string): boolean {
        return validator.isWitFileExtension(filename);
    }

    /**
     * Generate language bindings from WIT content.
     *
     * @param content WIT source
     * @param language target language
     * @param options target-specific generation settings, world selection and multi-file context
     * @throws If sources, options or generation are invalid.
     * @returns map of generated file name to file content
     */
    generateBindings<L extends BindingsTarget>(content: string, language: L, options: GenerateBindingsOptions<NoInfer<L>> = {}): Record<string, Uint8Array> {
        try {
            const target = canonicalTarget(language);
            validateOptions(target, options);
            if (target === "typescript") return typeScriptFiles(content, options);
            const prepared = prepareSources(content, options);
            const nativeOptions = Object.fromEntries(Object.entries(options).filter(([key]) => !Object.hasOwn(commonSpecs, key)));
            return decodeFileMap(validator.generateBindings(
                content, target, options.worldName, prepared.path, JSON.stringify(prepared.files),
                options.features ?? [], options.allFeatures ?? false, JSON.stringify(nativeOptions)
            ));
        } catch (error) {
            throw generationError(error);
        }
    }

    /** Generate bindings from textual WIT files/directories, including multiple root packages (Node.js only). */
    async generateBindingsFromPath<L extends BindingsTarget>(paths: string | string[], language: L, options: GenerateBindingsOptions<NoInfer<L>> = {}): Promise<Record<string, Uint8Array>> {
        const { loadWit } = await import("./node-io.ts");
        const { content, source } = await loadWit(paths);
        return this.generateBindings(content, language, { ...options, ...source });
    }

    /** Transpile a WebAssembly component to JavaScript, declarations and core WASM assets. */
    transpile(component: Uint8Array, options: TranspileOptions = {}): TranspileResult {
        try {
            return transpile(component, options);
        } catch (error) {
            throw generationError(error);
        }
    }

    /**
     * @param bytes a WebAssembly component binary
     * @returns the WIT text describing the component, or an empty string if it could not be extracted
     */
    extractWitFromComponent(bytes: Uint8Array): string {
        return validator.extractWitFromComponent(bytes);
    }

    /**
     * @param bytes a WebAssembly component binary
     * @returns map of file name to the core modules embedded in the component (empty if none)
     */
    extractCoreWasmFromComponent(bytes: Uint8Array): Record<string, Uint8Array> {
        return decodeFileMap(validator.extractCoreWasmFromComponent(bytes));
    }

    /**
     * Generate TypeScript declaration files (.d.ts) from WIT content.
     *
     * Convenience wrapper for `generateBindings(content, "typescript", options)`.
     * The jco WASM generator is bundled and works in browsers and Node.js.
     *
     * @param content WIT source
     * @param options mode ("guest" | "host") and optional world name
     * @returns map of generated file name to file content
     */
    async generateTypeScript(content: string, options: GenerateTypeScriptOptions = {}): Promise<Record<string, Uint8Array>> {
        return this.generateBindings(content, "typescript", options);
    }

    /**
     * Generate TypeScript declaration files (.d.ts) from a WIT file or directory on disk (Node.js only).
     * Pass a directory to resolve its `deps/` tree.
     *
     * @param witPath path to a `.wit` file or a directory of WIT files
     * @param options mode ("guest" | "host") and optional world name
     * @returns map of generated file name to file content
     */
    async generateTypeScriptFromPath(witPath: string, options: GenerateTypeScriptOptions = {}): Promise<Record<string, Uint8Array>> {
        const { basename, extname } = await import("node:path");
        return this.generateBindingsFromPath(witPath, "typescript", { ...options, name: options.name ?? basename(witPath, extname(witPath)) });
    }
}
