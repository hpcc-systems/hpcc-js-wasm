import { WasmTools, type ComponentWitOptions, type WitTransform } from "./wasm-tools.ts";
import { loadWit, readInput, writeOutput } from "./node-io.ts";

type Kind = "bool" | "optbool" | "value" | "list";
type Spec = Record<string, { kind: Kind; short?: string }>;

const common: Spec = { output: { kind: "value", short: "o" } };
const commands: Record<string, Spec> = {
    parse: { ...common },
    print: { ...common, skeleton: { kind: "bool" }, "name-unnamed": { kind: "bool" }, "fold-instructions": { kind: "bool", short: "f" }, "print-offsets": { kind: "bool" }, "print-operand-stack": { kind: "bool" }, features: { kind: "value" }, "indent-text": { kind: "value" } },
    validate: { features: { kind: "value" }, "validate-custom": { kind: "bool" }, verbose: { kind: "bool", short: "v" } },
    strip: { ...common, all: { kind: "bool", short: "a" }, delete: { kind: "list", short: "d" } },
    wizer: { ...common, "init-func": { kind: "value", short: "f" }, "rename-func": { kind: "list", short: "r" }, "allow-wasi": { kind: "bool" }, "inherit-stdio": { kind: "optbool" }, "inherit-env": { kind: "optbool" }, "keep-init-func": { kind: "optbool" }, "wasm-bulk-memory": { kind: "optbool" }, "wasm-multi-memory": { kind: "optbool" }, "wasm-multi-value": { kind: "optbool" }, "wasm-reference-types": { kind: "optbool" }, "wasm-simd": { kind: "optbool" }, dir: { kind: "list" }, mapdir: { kind: "list" }, preload: { kind: "list" } },
    "component new": { ...common, adapt: { kind: "list" }, validate: { kind: "optbool" }, "debug-names": { kind: "optbool" }, "merge-imports-based-on-semver": { kind: "optbool" }, "realloc-via-memory-grow": { kind: "bool" }, "emit-canonical-names": { kind: "bool" }, "reject-legacy-names": { kind: "bool" }, "return-call-ref": { kind: "bool" }, "import-name": { kind: "list" } },
    "component embed": { ...common, world: { kind: "value", short: "w" }, encoding: { kind: "value" }, dummy: { kind: "bool" }, "dummy-names": { kind: "value" }, "async": { kind: "value" }, "only-custom": { kind: "bool" }, "emit-canonical-names": { kind: "bool" }, features: { kind: "list" }, "all-features": { kind: "bool" } },
    "component wit": { ...common, wasm: { kind: "bool", short: "t" }, "no-docs": { kind: "bool" }, importize: { kind: "bool" }, "importize-world": { kind: "value" }, "importize-out-world-name": { kind: "value" }, exportize: { kind: "bool" }, "exportize-world": { kind: "value" }, "exportize-interface": { kind: "list" }, "merge-world-imports-based-on-semver": { kind: "value" }, "generate-nominal-type-ids": { kind: "value" }, "emit-canonical-names": { kind: "bool" }, "skip-validation": { kind: "bool" }, features: { kind: "list" }, "all-features": { kind: "bool" } },
    compose: { ...common, definitions: { kind: "list", short: "d" }, "skip-validation": { kind: "bool" }, "disallow-imports": { kind: "bool" }, "import-components": { kind: "bool" } }
};

const usage = `Usage: wasm-wasm-tools <command> [options] [input]
Commands:
  parse                 WebAssembly text to binary
  print                 WebAssembly binary to text
  validate              Validate a WebAssembly module or component
  strip                 Remove custom sections
  wizer                 Pre-initialize a module (wizer [-o OUT] [--allow-wasi] [--rename-func DST=SRC] [IN])
  component new         Create a component from a core module (--adapt [NAME=]MODULE)
  component embed       Embed WIT metadata into a core module
  component wit         Print or encode WIT for WIT sources or a component
  compose               Compose a component with --definitions
Common options: -o, --output FILE   (stdout when omitted; "-" reads stdin)
  --version, -V         Show the wasm-tools version
  --help, -h            Show help`;

interface Parsed {
    flags: Map<string, string[]>;
    positional: string[];
}

function parseArgs(spec: Spec, args: string[]): Parsed {
    const flags = new Map<string, string[]>();
    const positional: string[] = [];
    const bySpecShort = new Map(Object.entries(spec).filter(([, s]) => s.short).map(([name, s]) => [s.short!, name]));
    for (let i = 0; i < args.length; ++i) {
        const arg = args[i];
        if (arg === "--") {
            positional.push(...args.slice(i + 1));
            break;
        }
        if (arg === "-" || !arg.startsWith("-")) {
            positional.push(arg);
            continue;
        }
        let name: string | undefined;
        let value: string | undefined;
        if (arg.startsWith("--")) {
            const eq = arg.indexOf("=");
            name = eq < 0 ? arg.slice(2) : arg.slice(2, eq);
            value = eq < 0 ? undefined : arg.slice(eq + 1);
        } else {
            name = bySpecShort.get(arg.slice(1, 2));
            value = arg.length > 2 ? arg.slice(2).replace(/^=/, "") : undefined;
        }
        const entry = name && spec[name];
        if (!entry || !name) throw new Error(`unexpected argument '${arg}'`);
        if (entry.kind === "bool") {
            flags.set(name, ["true"]);
        } else if (entry.kind === "optbool") {
            flags.set(name, [value ?? "true"]);
        } else {
            if (value === undefined) {
                if (i + 1 >= args.length) throw new Error(`a value is required for '--${name}'`);
                value = args[++i];
            }
            flags.set(name, [...(entry.kind === "list" ? flags.get(name) ?? [] : []), value]);
        }
    }
    return { flags, positional };
}

const text = (parsed: Parsed, name: string) => parsed.flags.get(name)?.[0];
const flag = (parsed: Parsed, name: string, fallback = false) => {
    const value = text(parsed, name);
    if (value === undefined) return fallback;
    if (value !== "true" && value !== "false") throw new Error(`invalid value '${value}' for '--${name}': expected true or false`);
    return value === "true";
};
const list = (parsed: Parsed, name: string) => parsed.flags.get(name) ?? [];

function input(parsed: Parsed, count = 1): string {
    if (parsed.positional.length !== count) throw new Error(`expected ${count} input file(s), got ${parsed.positional.length}`);
    return parsed.positional[0];
}

function binaryOutput(parsed: Parsed): string | undefined {
    const output = text(parsed, "output");
    if (!output && process.stdout.isTTY) {
        throw new Error("not printing binary file to a terminal, use `-o` or redirect the output");
    }
    return output;
}

function witTransform(parsed: Parsed): WitTransform | undefined {
    const merge = text(parsed, "merge-world-imports-based-on-semver");
    const nominal = text(parsed, "generate-nominal-type-ids");
    const importWorld = text(parsed, "importize-world");
    const exportWorld = text(parsed, "exportize-world");
    if (importWorld !== undefined) return { importize: { world: importWorld } };
    if (flag(parsed, "importize")) return { importize: {} };
    if (exportWorld !== undefined) return { exportize: { world: exportWorld, interfaces: list(parsed, "exportize-interface") } };
    if (flag(parsed, "exportize")) return { exportize: { interfaces: list(parsed, "exportize-interface") } };
    if (merge !== undefined) return { mergeWorldImportsBasedOnSemver: merge };
    if (nominal !== undefined) return { generateNominalTypeIds: nominal };
}

async function witOrWasm(path: string, parsed: Parsed) {
    const { stat } = await import("node:fs/promises");
    const wasmOrText = path.endsWith(".wit") || (path !== "-" && (await stat(path)).isDirectory());
    if (wasmOrText) {
        return { ...(await loadWit(path)), features: list(parsed, "features").flatMap(f => f.split(",")), allFeatures: flag(parsed, "all-features") };
    }
    return readInput(path);
}

async function run(command: string, parsed: Parsed): Promise<void> {
    const wasmTools = await WasmTools.load();
    const output = text(parsed, "output");
    switch (command) {
        case "parse": {
            const path = input(parsed);
            const source = new TextDecoder().decode(await readInput(path));
            await writeOutput(binaryOutput(parsed), wasmTools.parse(source, path === "-" ? undefined : path));
            return;
        }
        case "print":
            await writeOutput(output, wasmTools.print(await readInput(input(parsed)), {
                skeleton: flag(parsed, "skeleton"),
                nameUnnamed: flag(parsed, "name-unnamed"),
                foldInstructions: flag(parsed, "fold-instructions"),
                printOffsets: flag(parsed, "print-offsets"),
                printOperandStack: flag(parsed, "print-operand-stack"),
                features: text(parsed, "features"),
                indentText: text(parsed, "indent-text")
            }));
            return;
        case "validate":
            if (!parsed.positional.length) throw new Error("at least one input file is required");
            for (const path of parsed.positional) {
                wasmTools.validate(await readInput(path), { features: text(parsed, "features"), validateCustomSections: flag(parsed, "validate-custom") });
            }
            return;
        case "wizer": {
            for (const unsupported of ["dir", "mapdir", "preload"]) {
                if (list(parsed, unsupported).length) throw new Error(`--${unsupported} is not supported`);
            }
            if (parsed.positional.length > 1) throw new Error("expected at most one input file");
            const wasm = wasmTools.wizer(await readInput(parsed.positional[0] ?? "-"), {
                initFunc: text(parsed, "init-func"),
                renames: list(parsed, "rename-func"),
                allowWasi: flag(parsed, "allow-wasi"),
                inheritStdio: flag(parsed, "inherit-stdio", true),
                inheritEnv: flag(parsed, "inherit-env"),
                keepInitFunc: flag(parsed, "keep-init-func"),
                wasmBulkMemory: flag(parsed, "wasm-bulk-memory", true),
                wasmMultiMemory: flag(parsed, "wasm-multi-memory", true),
                wasmMultiValue: flag(parsed, "wasm-multi-value", true),
                wasmReferenceTypes: flag(parsed, "wasm-reference-types", true),
                wasmSimd: flag(parsed, "wasm-simd", true)
            });
            await writeOutput(binaryOutput(parsed), wasm);
            return;
        }
        case "strip":
            await writeOutput(binaryOutput(parsed), wasmTools.strip(await readInput(input(parsed)), { all: flag(parsed, "all"), delete: list(parsed, "delete") }));
            return;
        case "component new": {
            const adapters: Record<string, Uint8Array> = {};
            for (const adapt of list(parsed, "adapt")) {
                const eq = adapt.indexOf("=");
                const path = eq < 0 ? adapt : adapt.slice(eq + 1);
                const { basename } = await import("node:path");
                // Without NAME= the name is the file name up to the first '.'
                const name = eq < 0 ? basename(path).split(".")[0] : adapt.slice(0, eq);
                adapters[name] = await readInput(path);
            }
            const importNames: Record<string, string> = {};
            for (const entry of list(parsed, "import-name")) {
                const eq = entry.indexOf("=");
                if (eq < 0) throw new Error(`invalid --import-name '${entry}', expected OLD=NEW`);
                importNames[entry.slice(0, eq)] = entry.slice(eq + 1);
            }
            const wasm = wasmTools.componentNew(await readInput(input(parsed)), {
                adapters,
                importNames,
                validate: flag(parsed, "validate", true),
                debugNames: flag(parsed, "debug-names", true),
                mergeImportsBasedOnSemver: flag(parsed, "merge-imports-based-on-semver", true),
                reallocViaMemoryGrow: flag(parsed, "realloc-via-memory-grow"),
                emitCanonicalNames: flag(parsed, "emit-canonical-names"),
                rejectLegacyNames: flag(parsed, "reject-legacy-names"),
                returnCallRef: flag(parsed, "return-call-ref")
            });
            await writeOutput(binaryOutput(parsed), wasm);
            return;
        }
        case "component embed": {
            if (parsed.positional.length < 1 || parsed.positional.length > 2) throw new Error("expected a WIT path and optionally a core module");
            const wit = { ...(await loadWit(parsed.positional[0])), features: list(parsed, "features").flatMap(f => f.split(",")), allFeatures: flag(parsed, "all-features") };
            const wasm = parsed.positional[1] ? await readInput(parsed.positional[1]) : undefined;
            const dummyAbi = text(parsed, "async");
            const mangling = text(parsed, "dummy-names");
            const embedded = wasmTools.componentEmbed(wit, wasm, {
                world: text(parsed, "world"),
                encoding: text(parsed, "encoding") as "utf8" | undefined,
                emitCanonicalNames: flag(parsed, "emit-canonical-names"),
                dummy: flag(parsed, "dummy") ? { mangling: mangling as "legacy" | undefined, abi: dummyAbi as "sync" | undefined } : undefined,
                onlyCustom: flag(parsed, "only-custom")
            });
            await writeOutput(binaryOutput(parsed), embedded);
            return;
        }
        case "component wit": {
            const options: ComponentWitOptions = {
                noDocs: flag(parsed, "no-docs"),
                emitCanonicalNames: flag(parsed, "emit-canonical-names"),
                validate: !flag(parsed, "skip-validation"),
                transform: witTransform(parsed)
            };
            const source = await witOrWasm(input(parsed), parsed);
            if (flag(parsed, "wasm")) {
                await writeOutput(binaryOutput(parsed), wasmTools.componentWitEncode(source, options));
            } else {
                await writeOutput(output, wasmTools.componentWit(source, options));
            }
            return;
        }
        case "compose": {
            const { basename } = await import("node:path");
            const definitions: Record<string, Uint8Array> = {};
            for (const path of list(parsed, "definitions")) {
                definitions[basename(path).replace(/\.[^.]*$/, "")] = await readInput(path);
            }
            const wasm = wasmTools.compose(await readInput(input(parsed)), {
                definitions,
                skipValidation: flag(parsed, "skip-validation"),
                disallowImports: flag(parsed, "disallow-imports"),
                importComponents: flag(parsed, "import-components")
            });
            await writeOutput(binaryOutput(parsed), wasm);
            return;
        }
    }
}

export async function main(args = process.argv.slice(2)): Promise<void> {
    try {
        if (!args.length || args[0] === "--help" || args[0] === "-h" || args[0] === "help") {
            console.log(usage);
            return;
        }
        if (args[0] === "--version" || args[0] === "-V") {
            console.log(`wasm-tools ${(await WasmTools.load()).version()}`);
            return;
        }
        const command = args[0] === "component" ? `component ${args[1]}` : args[0];
        const spec = commands[command];
        if (!spec) throw new Error(`unrecognized subcommand '${command}'`);
        const rest = args.slice(command.includes(" ") ? 2 : 1);
        if (rest.includes("--help") || rest.includes("-h")) {
            console.log(usage);
            return;
        }
        await run(command, parseArgs(spec, rest));
    } catch (error) {
        console.error(`error: ${error instanceof Error ? error.message : String(error)}`);
        process.exitCode = 1;
    }
}

main();
