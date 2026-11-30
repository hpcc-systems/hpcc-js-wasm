import { generate, generateTypes, type TypeGenerationOptions } from "@bytecodealliance/jco-transpile/component";
import type { DeclarationOptions, GenerateTypeScriptOptions, TranspileOptions } from "./options.ts";
import { validateOptions } from "./options.ts";
import { prepareSources, jcoSourceFiles } from "./sources.ts";
import { setSourceFiles } from "./jco-host.ts";

export interface TranspileResult {
    files: Record<string, Uint8Array>;
    imports: string[];
    exports: [string, "function" | "instance"][];
}

function declarations(options: DeclarationOptions, componentDefaults = false): Omit<TypeGenerationOptions, "wit"> {
    return {
        map: options.map && Object.entries(options.map),
        instantiation: options.instantiation && { tag: options.instantiation },
        asyncMode: options.asyncMode === "jspi"
            ? { tag: "jspi", val: { imports: options.asyncImports ?? [], exports: options.asyncExports ?? [] } }
            : { tag: "sync" },
        strict: options.strict, callTracking: options.callTracking, tlaCompat: options.tlaCompat,
        flagsAsBigint: options.flagsAsBigInt, variantsInlineCases: options.variantsInlineCases,
        useNamespaceObjects: options.useNamespaceObjects, enumValuesScreamingSnakeCase: options.enumValuesScreamingSnakeCase,
        optionalResultPayloads: options.optionalResultPayloads ?? false, nominalResources: options.nominalResources ?? componentDefaults,
        asyncImportsMayReturnSync: options.asyncImportsMayReturnSync ?? componentDefaults, typedErrorClasses: options.typedErrorClasses ?? componentDefaults,
        separateInterfaceTypes: options.separateInterfaceTypes ?? componentDefaults
    };
}

export function typeScriptFiles(content: string, options: GenerateTypeScriptOptions): Record<string, Uint8Array> {
    validateOptions("typescript", options);
    const source = prepareSources(content, options);
    try {
        setSourceFiles(jcoSourceFiles(source.path, source.files));
        return Object.fromEntries(generateTypes(options.name ?? options.worldName?.split(/[/:]/).pop() ?? "input", {
            ...declarations(options),
            wit: { tag: "path", val: "/wit" },
            world: options.worldName,
            guest: options.mode !== "host",
            features: options.allFeatures ? { tag: "all" } : { tag: "list", val: options.features ?? [] }
        }));
    } finally {
        setSourceFiles({});
    }
}

export function transpile(component: Uint8Array, options: TranspileOptions): TranspileResult {
    validateOptions("transpile", options);
    if (!(component instanceof Uint8Array)) throw new Error("Component must be a Uint8Array");
    let mappings = options.map ?? {};
    if (!options.instantiation && options.wasiShim !== false) {
        const shims = Object.fromEntries(["cli", "clocks", "filesystem", "http", "io", "random", "sockets"].map(name => [
            `wasi:${name}/*`, `@bytecodealliance/preview2-shim/${name}#*`
        ]));
        for (const version of ["0.3.0-rc-2026-03-15", "0.3.0"]) {
            for (const name of ["cli", "clocks", "filesystem", "http", "random", "sockets"]) {
                shims[`wasi:${name}/*@${version}`] = `@bytecodealliance/preview3-shim/${name}#*`;
            }
        }
        mappings = { ...shims, ...mappings };
    }
    const result = generate(component, {
        ...declarations(options, true),
        name: options.name ?? "component",
        map: Object.entries(mappings),
        noTypescript: options.emitTypescriptDeclarations === false,
        noNodejsCompat: options.nodejsCompat === false,
        noNamespacedExports: options.namespacedExports === false,
        noComponentErrorWrapping: options.noComponentErrorWrapping ?? true,
        base64Cutoff: options.base64Cutoff ?? 5000,
        importBindings: options.importBindings && { tag: options.importBindings },
        validLiftingOptimization: options.validLiftingOptimization ?? false,
        tracing: options.tracing,
        bindgenEnableWasmExnref: options.bindgenEnableWasmExnref,
        multiMemory: options.multiMemory,
        emitConditionalSuspendingWasm: options.emitConditionalSuspendingWasm ?? (options.instantiation !== undefined)
    });
    return { files: Object.fromEntries(result.files), imports: result.imports, exports: result.exports };
}
