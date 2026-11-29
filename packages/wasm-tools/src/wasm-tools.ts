import * as component from "../../../build/packages/wasm-tools/wasm_tools_wasm.js";
import type * as Tools from "../../../build/packages/wasm-tools/interfaces/wasm-tools-wasm-tools.js";

const tools: typeof Tools = component.tools;
const encoder = new TextEncoder();

/** WebAssembly binary, or WebAssembly text (WAT) which is assembled first, like the wasm-tools CLI. */
export type WasmInput = Uint8Array | string;

/** Textual WIT files keyed by (virtual) path.  Files in `main` form the main package, other directories (e.g. `deps/foo`) are dependencies. */
export interface WitSources {
    files: Record<string, string>;
    /** Directory of the main package, defaults to the root. */
    main?: string;
    features?: string[];
    allFeatures?: boolean;
}

export interface PrintOptions {
    skeleton?: boolean;
    nameUnnamed?: boolean;
    foldInstructions?: boolean;
    printOffsets?: boolean;
    printOperandStack?: boolean;
    /** Same syntax as `--features`, applied on top of "all". */
    features?: string;
    indentText?: string;
}

export interface ValidateOptions {
    /** Same syntax as `wasm-tools validate --features`, e.g. "-simd,-exceptions". */
    features?: string;
    /** Also validate custom sections (e.g. `name`, `component-type`). */
    validateCustomSections?: boolean;
}

export interface StripOptions {
    /** Remove every custom section. */
    all?: boolean;
    /** Remove custom sections whose name matches one of these regular expressions. */
    delete?: string[];
}

export interface WizerOptions {
    /** Export run for initialization (default `wizer.initialize`). It must have type `[] -> []`. */
    initFunc?: string;
    /** Export renames, each `dst=src` (see wizer `--rename-func`). */
    renames?: string[];
    /** Allow WASI preview1 imports during initialization (default false). Time and randomness are deterministic. */
    allowWasi?: boolean;
    /** Forward guest stdout/stderr (default true). */
    inheritStdio?: boolean;
    /** Accepted for compatibility, the guest never sees host environment variables. */
    inheritEnv?: boolean;
    /** Keep the init function export (default false). */
    keepInitFunc?: boolean;
    /** Wasm feature toggles, all default to true. */
    wasmMultiMemory?: boolean;
    wasmMultiValue?: boolean;
    wasmBulkMemory?: boolean;
    wasmSimd?: boolean;
    wasmReferenceTypes?: boolean;
}

export interface ComponentNewOptions {
    /** Adapter modules, keyed by the import module name they satisfy (e.g. `wasi_snapshot_preview1`). */
    adapters?: Record<string, Uint8Array>;
    /** `--import-name` replacements, OLD to NEW. */
    importNames?: Record<string, string>;
    validate?: boolean;
    reallocViaMemoryGrow?: boolean;
    mergeImportsBasedOnSemver?: boolean;
    emitCanonicalNames?: boolean;
    rejectLegacyNames?: boolean;
    debugNames?: boolean;
    returnCallRef?: boolean;
}

export interface ComponentEmbedOptions {
    /** WIT world to embed. */
    world?: string;
    encoding?: "utf8" | "utf16" | "compact-utf16";
    emitCanonicalNames?: boolean;
    /** Generate a placeholder core module instead of reading one. */
    dummy?: { mangling?: "standard32" | "legacy"; abi?: "sync" | "async-callback" | "async-stackful" };
    /** Return only the `component-type` custom section. */
    onlyCustom?: boolean;
}

export type WitTransform =
    | { importize: { world?: string } }
    | { exportize: { world?: string; interfaces?: string[] } }
    | { mergeWorldImportsBasedOnSemver: string }
    | { generateNominalTypeIds: string };

export interface ComponentWitOptions {
    noDocs?: boolean;
    emitCanonicalNames?: boolean;
    validate?: boolean;
    transform?: WitTransform;
}

export interface ComposeOptions {
    /** Components (by name) whose instance exports satisfy the root component's instance imports. */
    definitions: Record<string, Uint8Array>;
    skipValidation?: boolean;
    disallowImports?: boolean;
    importComponents?: boolean;
}

function unwrap(error: unknown): Error {
    if (error instanceof Error && "payload" in error && typeof error.payload === "string") {
        return new Error(error.payload, { cause: error });
    }
    return error instanceof Error ? error : new Error(String(error));
}

function call<T>(fn: () => T): T {
    try {
        return fn();
    } catch (error) {
        throw unwrap(error);
    }
}

function bytes(input: WasmInput): Uint8Array {
    return typeof input === "string" ? encoder.encode(input) : input;
}

function sources(wit?: WitSources): Tools.WitSources | undefined {
    return wit && {
        files: Object.entries(wit.files),
        main: wit.main,
        features: wit.features ?? [],
        allFeatures: wit.allFeatures ?? false
    };
}

function witOptions(options: ComponentWitOptions): Tools.WitOptions {
    const t = options.transform;
    let transform: Tools.WitTransform | undefined;
    if (t && "importize" in t) {
        transform = t.importize.world === undefined ? { tag: "importize", val: undefined } : { tag: "importize-world", val: [t.importize.world, undefined] };
    } else if (t && "exportize" in t) {
        transform = t.exportize.world === undefined
            ? { tag: "exportize", val: [undefined, t.exportize.interfaces ?? []] }
            : { tag: "exportize-world", val: [t.exportize.world, undefined, t.exportize.interfaces ?? []] };
    } else if (t && "mergeWorldImportsBasedOnSemver" in t) {
        transform = { tag: "merge-world-imports-based-on-semver", val: t.mergeWorldImportsBasedOnSemver };
    } else if (t) {
        transform = { tag: "generate-nominal-type-ids", val: t.generateNominalTypeIds };
    }
    return {
        noDocs: options.noDocs ?? false,
        emitCanonicalNames: options.emitCanonicalNames ?? false,
        validate: options.validate ?? true,
        transform
    };
}

let g_wasmTools: Promise<WasmTools> | undefined;

/**
 * The wasm-tools WASM library: a port of the most used
 * [wasm-tools](https://github.com/bytecodealliance/wasm-tools) commands.
 *
 * ```ts
 * import { WasmTools } from "@hpcc-js/wasm-wasm-tools";
 *
 * const wasmTools = await WasmTools.load();
 * const wasm = wasmTools.parse("(module)");
 * wasmTools.validate(wasm);
 * ```
 */
export class WasmTools {

    private constructor() {
    }

    /**
     * Compiles and instantiates the WASM library.
     *
     * ::: tip
     * `load()` returns a process-wide singleton, calling it multiple times is safe.
     * :::
     */
    static load(): Promise<WasmTools> {
        g_wasmTools ??= Promise.resolve(new WasmTools());
        return g_wasmTools;
    }

    /**
     * Unloading is a no-op, the component is self-contained and shared.  Provided for API symmetry with other packages.
     */
    static unload() {
        g_wasmTools = undefined;
    }

    /** @returns The wasm-tools version the WASM was built with (e.g. "1.263.0"). */
    version(): string {
        return tools.version();
    }

    /** `wasm-tools parse`: WebAssembly text to binary. */
    parse(text: string, path?: string): Uint8Array {
        return call(() => tools.parse(text, path));
    }

    /** `wasm-tools print`: WebAssembly binary (or text) to text. */
    print(wasm: WasmInput, options: PrintOptions = {}): string {
        return call(() => tools.print(bytes(wasm), {
            skeleton: options.skeleton ?? false,
            nameUnnamed: options.nameUnnamed ?? false,
            foldInstructions: options.foldInstructions ?? false,
            printOffsets: options.printOffsets ?? false,
            printOperandStack: options.printOperandStack ?? false,
            features: options.features,
            indentText: options.indentText
        }));
    }

    /**
     * `wasm-tools validate`.
     *
     * @throws if the module or component is invalid, the message is the validator's error.
     */
    validate(wasm: WasmInput, options: ValidateOptions = {}): void {
        call(() => tools.validate(bytes(wasm), options.features, options.validateCustomSections ?? false));
    }

    /**
     * `wizer`: run the module's initialization function and snapshot the resulting
     * memories and globals into a new, pre-initialized module.
     */
    wizer(wasm: WasmInput, options: WizerOptions = {}): Uint8Array {
        return call(() => tools.wizer(bytes(wasm), {
            initFunc: options.initFunc,
            renames: options.renames ?? [],
            allowWasi: options.allowWasi ?? false,
            inheritStdio: options.inheritStdio ?? true,
            inheritEnv: options.inheritEnv ?? false,
            keepInitFunc: options.keepInitFunc ?? false,
            wasmMultiMemory: options.wasmMultiMemory ?? true,
            wasmMultiValue: options.wasmMultiValue ?? true,
            wasmBulkMemory: options.wasmBulkMemory ?? true,
            wasmSimd: options.wasmSimd ?? true,
            wasmReferenceTypes: options.wasmReferenceTypes ?? true
        }));
    }

    /** `wasm-tools strip`. */
    strip(wasm: WasmInput, options: StripOptions = {}): Uint8Array {
        return call(() => tools.strip(bytes(wasm), options.all ?? false, options.delete ?? []));
    }

    /** `wasm-tools component new`: wrap a core module (with embedded component type) as a component. */
    componentNew(wasm: WasmInput, options: ComponentNewOptions = {}): Uint8Array {
        return call(() => tools.componentNew(bytes(wasm), {
            adapters: Object.entries(options.adapters ?? {}).map(([name, wasm]) => ({ name, wasm })),
            importNames: Object.entries(options.importNames ?? {}),
            validate: options.validate ?? true,
            reallocViaMemoryGrow: options.reallocViaMemoryGrow ?? false,
            mergeImportsBasedOnSemver: options.mergeImportsBasedOnSemver ?? true,
            emitCanonicalNames: options.emitCanonicalNames ?? false,
            rejectLegacyNames: options.rejectLegacyNames ?? false,
            debugNames: options.debugNames ?? true,
            returnCallRef: options.returnCallRef ?? false
        }));
    }

    /** `wasm-tools component embed`: embed WIT type information into a core module. */
    componentEmbed(wit: WitSources, wasm?: WasmInput, options: ComponentEmbedOptions = {}): Uint8Array {
        return call(() => tools.componentEmbed(sources(wit)!, wasm === undefined ? undefined : bytes(wasm), {
            world: options.world,
            encoding: options.encoding,
            emitCanonicalNames: options.emitCanonicalNames ?? false,
            dummy: options.dummy && { mangling: options.dummy.mangling ?? "standard32", abi: options.dummy.abi ?? "sync" },
            onlyCustom: options.onlyCustom ?? false
        }));
    }

    /**
     * `wasm-tools component wit`: print WIT text for WIT sources, or for the world of a component
     * (or core module with embedded component type).
     */
    componentWit(input: WitSources | WasmInput, options: ComponentWitOptions = {}): string {
        const [wit, wasm] = this.#input(input);
        return call(() => tools.componentWit(wit, wasm, witOptions(options)));
    }

    /** `wasm-tools component wit --wasm`: encode WIT (or a component's world) as a binary WIT package. */
    componentWitEncode(input: WitSources | WasmInput, options: ComponentWitOptions = {}): Uint8Array {
        const [wit, wasm] = this.#input(input);
        return call(() => tools.componentWitEncode(wit, wasm, witOptions(options)));
    }

    /** `wasm-tools compose --definitions`. */
    compose(root: Uint8Array, options: ComposeOptions): Uint8Array {
        return call(() => tools.compose(root, Object.entries(options.definitions).map(([name, wasm]) => ({ name, wasm })), {
            skipValidation: options.skipValidation ?? false,
            disallowImports: options.disallowImports ?? false,
            importComponents: options.importComponents ?? false
        }));
    }

    #input(input: WitSources | WasmInput): [Tools.WitSources | undefined, Uint8Array | undefined] {
        return typeof input === "string" || input instanceof Uint8Array ? [undefined, bytes(input)] : [sources(input), undefined];
    }
}
