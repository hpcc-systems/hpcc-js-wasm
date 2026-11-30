export type BindingsLanguage = "rust" | "c" | "cpp" | "csharp" | "go" | "moonbit" | "markdown" | "typescript";
export type BindingsTarget = BindingsLanguage | "c++" | "c#" | "md";
export type TypeScriptMode = "guest" | "host";
export type StringEncoding = "utf8" | "utf16" | "compact-utf16";
export type InstantiationMode = "async" | "sync";

export interface WitSource {
    sourcePath?: string;
    sourceFiles?: Record<string, string>;
    features?: string[];
    allFeatures?: boolean;
}

export interface CommonBindingsOptions extends WitSource {
    worldName?: string;
}

export interface CBindingsOptions {
    noHelpers?: boolean;
    stringEncoding?: StringEncoding;
    noSigFlattening?: boolean;
    noObjectFile?: boolean;
    rename?: Record<string, string>;
    renameWorld?: string;
    typeSectionSuffix?: string;
    autodropBorrows?: boolean;
    sync?: string[];
    generateAsyncHelpers?: boolean;
    generateThreadingHelpers?: boolean;
}

export interface RustBindingsOptions {
    stdFeature?: boolean;
    rawStrings?: boolean;
    skip?: string[];
    stubs?: boolean;
    exportPrefix?: string;
    ownership?: "owning" | "borrowing" | "borrowing-duplicate-if-necessary";
    runtimePath?: string;
    mapType?: string;
    bitflagsPath?: string;
    additionalDeriveAttributes?: string[];
    additionalDeriveIgnore?: string[];
    additionalTypeAttributes?: Record<string, string>;
    additionalMemberAttributes?: Record<string, string>;
    with?: Record<string, string>;
    generateAll?: boolean;
    typeSectionSuffix?: string;
    disableRunCtorsOnceWorkaround?: boolean;
    defaultBindingsModule?: string;
    exportMacroName?: string;
    pubExportMacro?: boolean;
    generateUnusedTypes?: boolean;
    disableCustomSectionLinkHelpers?: boolean;
    sync?: string[];
    mergeStructurallyEqualTypes?: boolean;
    chainableMethods?: string[];
}

export interface CppBindingsOptions {
    splitInterfaces?: boolean;
    exportPrefix?: string;
    internalPrefix?: string;
    apiStyle?: "asymmetric" | "symmetric";
    ownership?: "owning" | "coarse-borrowing" | "fine-borrowing";
    with?: Record<string, string>;
}

export interface CSharpBindingsOptions {
    stringEncoding?: StringEncoding;
    generateStub?: boolean;
    runtime?: "native-aot" | "mono";
    internal?: boolean;
    skipSupportFiles?: boolean;
    withWitResults?: boolean;
}

export interface GoBindingsOptions {
    generateStubs?: boolean;
    pkgName?: string;
    printRemotePkgVersion?: boolean;
    includeVersions?: boolean;
    quiet?: boolean;
    sync?: string[];
}

export interface MoonBitBindingsOptions {
    deriveDebug?: boolean;
    deriveShow?: boolean;
    deriveEq?: boolean;
    deriveError?: boolean;
    ignoreStub?: boolean;
    ignoreModuleFile?: boolean;
    genDir?: string;
    projectName?: string;
    sync?: string[];
}

export interface DeclarationOptions {
    map?: Record<string, string>;
    instantiation?: InstantiationMode;
    asyncMode?: "sync" | "jspi";
    asyncImports?: string[];
    asyncExports?: string[];
    strict?: boolean;
    callTracking?: boolean;
    tlaCompat?: boolean;
    flagsAsBigInt?: boolean;
    variantsInlineCases?: boolean;
    useNamespaceObjects?: boolean;
    enumValuesScreamingSnakeCase?: boolean;
    optionalResultPayloads?: boolean;
    nominalResources?: boolean;
    asyncImportsMayReturnSync?: boolean;
    typedErrorClasses?: boolean;
    separateInterfaceTypes?: boolean;
}

export interface TypeScriptBindingsOptions extends DeclarationOptions {
    name?: string;
    mode?: TypeScriptMode;
}

interface BindingsOptionsMap {
    c: CBindingsOptions;
    rust: RustBindingsOptions;
    cpp: CppBindingsOptions;
    "c++": CppBindingsOptions;
    csharp: CSharpBindingsOptions;
    "c#": CSharpBindingsOptions;
    go: GoBindingsOptions;
    moonbit: MoonBitBindingsOptions;
    markdown: object;
    md: object;
    typescript: TypeScriptBindingsOptions;
}

export type GenerateBindingsOptions<L extends BindingsTarget = BindingsTarget> = CommonBindingsOptions & BindingsOptionsMap[L];
export type GenerateTypeScriptOptions = GenerateBindingsOptions<"typescript">;

export interface TranspileOptions extends DeclarationOptions {
    name?: string;
    emitTypescriptDeclarations?: boolean;
    nodejsCompat?: boolean;
    namespacedExports?: boolean;
    importBindings?: "js" | "hybrid" | "optimized" | "direct-optimized";
    base64Cutoff?: number;
    wasiShim?: boolean;
    validLiftingOptimization?: boolean;
    tracing?: boolean;
    noComponentErrorWrapping?: boolean;
    bindgenEnableWasmExnref?: boolean;
    multiMemory?: boolean;
    emitConditionalSuspendingWasm?: boolean;
}

export interface OptionSpec {
    kind: "boolean" | "string" | "list" | "map" | "number";
    values?: readonly string[];
    flag?: string;
    commaSeparated?: boolean;
}
const boolean: OptionSpec = { kind: "boolean" };
const string: OptionSpec = { kind: "string" };
const list: OptionSpec = { kind: "list" };
const map: OptionSpec = { kind: "map" };
const attributeMap: OptionSpec = { kind: "map", commaSeparated: false };
const choice = (...values: string[]): OptionSpec => ({ kind: "string", values });
const encoding = choice("utf8", "utf16", "compact-utf16");

export const commonSpecs: Record<string, OptionSpec> = {
    worldName: { kind: "string", flag: "world" }, sourcePath: string, sourceFiles: map,
    features: list, allFeatures: boolean
};
const declarations: Record<string, OptionSpec> = {
    map, instantiation: choice("async", "sync"), asyncMode: choice("sync", "jspi"),
    asyncImports: list, asyncExports: list, strict: boolean, callTracking: boolean,
    tlaCompat: boolean, flagsAsBigInt: { kind: "boolean", flag: "flags-as-bigint" }, variantsInlineCases: boolean,
    useNamespaceObjects: boolean, enumValuesScreamingSnakeCase: boolean,
    optionalResultPayloads: boolean, nominalResources: boolean,
    asyncImportsMayReturnSync: boolean, typedErrorClasses: boolean, separateInterfaceTypes: boolean
};
export const targetSpecs: Record<BindingsLanguage | "transpile", Record<string, OptionSpec>> = {
    c: {
        noHelpers: boolean, stringEncoding: encoding, noSigFlattening: boolean, noObjectFile: boolean,
        rename: map, renameWorld: string, typeSectionSuffix: string,
        autodropBorrows: { kind: "boolean", values: ["yes", "no"] }, sync: list,
        generateAsyncHelpers: boolean, generateThreadingHelpers: boolean
    },
    rust: {
        stdFeature: boolean, rawStrings: boolean, skip: list, stubs: boolean, exportPrefix: string,
        ownership: choice("owning", "borrowing", "borrowing-duplicate-if-necessary"),
        runtimePath: string, mapType: string, bitflagsPath: string,
        additionalDeriveAttributes: list, additionalDeriveIgnore: list,
        additionalTypeAttributes: attributeMap, additionalMemberAttributes: attributeMap, with: map, generateAll: boolean,
        typeSectionSuffix: string, disableRunCtorsOnceWorkaround: boolean, defaultBindingsModule: string,
        exportMacroName: string, pubExportMacro: boolean, generateUnusedTypes: boolean,
        disableCustomSectionLinkHelpers: boolean, sync: list, mergeStructurallyEqualTypes: boolean,
        chainableMethods: list
    },
    cpp: {
        splitInterfaces: boolean, exportPrefix: string, internalPrefix: string,
        apiStyle: choice("asymmetric", "symmetric"),
        ownership: choice("owning", "coarse-borrowing", "fine-borrowing"), with: map
    },
    csharp: {
        stringEncoding: encoding, generateStub: boolean, runtime: choice("native-aot", "mono"),
        internal: boolean, skipSupportFiles: boolean, withWitResults: boolean
    },
    go: { generateStubs: boolean, pkgName: string, printRemotePkgVersion: boolean, includeVersions: boolean, quiet: boolean, sync: list },
    moonbit: { deriveDebug: boolean, deriveShow: boolean, deriveEq: boolean, deriveError: boolean, ignoreStub: boolean, ignoreModuleFile: boolean, genDir: string, projectName: string, sync: list },
    markdown: {},
    typescript: { ...declarations, name: string, mode: choice("guest", "host") },
    transpile: {
        ...declarations, name: string, emitTypescriptDeclarations: boolean, nodejsCompat: boolean,
        namespacedExports: boolean, importBindings: choice("js", "hybrid", "optimized", "direct-optimized"),
        base64Cutoff: { kind: "number" }, wasiShim: boolean, validLiftingOptimization: boolean,
        tracing: boolean, noComponentErrorWrapping: boolean, bindgenEnableWasmExnref: boolean,
        multiMemory: boolean, emitConditionalSuspendingWasm: boolean
    }
};

export function canonicalTarget(target: string): BindingsLanguage {
    const name = target.toLowerCase();
    if (name === "c++") return "cpp";
    if (name === "c#") return "csharp";
    if (name === "md") return "markdown";
    if (name !== "transpile" && Object.hasOwn(targetSpecs, name)) return name as BindingsLanguage;
    throw new Error(`Unsupported language: ${target}`);
}

export function validateOptions(target: BindingsLanguage | "transpile", options: object): void {
    if (!options || Array.isArray(options) || typeof options !== "object") {
        throw new Error("Options must be an object");
    }
    const specs = target === "transpile" ? targetSpecs.transpile : { ...commonSpecs, ...targetSpecs[target] };
    for (const [key, value] of Object.entries(options)) {
        const spec = specs[key];
        if (!spec) throw new Error(`Unsupported ${target} option: ${key}`);
        if (value === undefined) continue;
        const valid = spec.kind === "list" ? Array.isArray(value) && value.every(item => typeof item === "string")
            : spec.kind === "map" ? value !== null && typeof value === "object" && !Array.isArray(value) && Object.values(value).every(item => typeof item === "string")
                : spec.kind === "number" ? typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 0xffffffff
                    : typeof value === spec.kind && (!spec.values || spec.kind === "boolean" || spec.values.includes(value));
        if (!valid) throw new Error(`Invalid ${target} option: ${key}`);
    }
}
