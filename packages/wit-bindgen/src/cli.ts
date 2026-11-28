import { WitBindgen } from "./wit-bindgen.ts";
import { canonicalTarget, commonSpecs, targetSpecs, validateOptions, type BindingsLanguage, type GenerateBindingsOptions, type OptionSpec, type TranspileOptions } from "./options.ts";
import { writeGeneratedFiles } from "./node-io.ts";

function flagName(key: string, spec: OptionSpec): string {
    return spec.flag ?? key.replace(/[A-Z]/g, letter => "-" + letter.toLowerCase());
}

function help(target?: BindingsLanguage | "transpile"): string {
    const lines = [
        "Usage: wasm-wit-bindgen <target> [options] <WIT files/directories...>",
        "       wasm-wit-bindgen transpile [options] <component.wasm>",
        "Targets: rust, c, cpp, csharp, go, moonbit, markdown, typescript",
        "  --help, -h           Show help",
        "  --version, -V        Show the native generator version",
        "  --out-dir, -o DIR    Write generated files (default: current directory)"
    ];
    if (target) {
        const specs = target === "transpile" ? targetSpecs.transpile : { ...commonSpecs, ...targetSpecs[target] };
        for (const [key, spec] of Object.entries(specs)) {
            if (key === "sourcePath" || key === "sourceFiles") continue;
            const value = spec.values ? ` ${spec.values.join("|")}` : spec.kind === "boolean" ? "" : " VALUE";
            lines.push(`  --${flagName(key, spec)}${value}${spec.kind === "list" || spec.kind === "map" ? " (repeatable)" : ""}`);
        }
    }
    lines.push("External formatters, optimization/minification, asm.js and binary WIT inputs are not supported.");
    return lines.join("\n");
}

export async function main(args = process.argv.slice(2)): Promise<void> {
    if (!args.length || args[0] === "--help" || args[0] === "-h") {
        console.log(help());
        return;
    }
    if (args[0] === "--version" || args[0] === "-V") {
        console.log(`wasm-wit-bindgen ${(await WitBindgen.load()).version()}`);
        return;
    }
    const target = args[0] === "transpile" ? "transpile" : canonicalTarget(args[0]);
    if (args.slice(1).includes("--help") || args.slice(1).includes("-h")) {
        console.log(help(target));
        return;
    }
    const specs = target === "transpile" ? targetSpecs.transpile : { ...commonSpecs, ...targetSpecs[target] };
    const flags = Object.fromEntries(Object.entries(specs)
        .filter(([key]) => key !== "sourcePath" && key !== "sourceFiles")
        .map(([key, spec]) => [flagName(key, spec), { key, spec }]));
    const options: Record<string, unknown> = {};
    const inputs: string[] = [];
    let output = ".";
    let positional = false;
    for (let i = 1; i < args.length; ++i) {
        const argument = args[i];
        if (argument === "--") {
            positional = true;
            continue;
        }
        if (positional || !argument.startsWith("-")) {
            inputs.push(argument);
            continue;
        }
        const short = { "-w": "--world", "-o": "--out-dir", "-d": "--additional-derive-attributes" };
        const expanded = Object.hasOwn(short, argument) ? short[argument as keyof typeof short] : argument;
        const separator = expanded.indexOf("=");
        let name = expanded.slice(2, separator < 0 ? undefined : separator);
        let value = separator < 0 ? undefined : expanded.slice(separator + 1);
        if (!expanded.startsWith("--")) throw new Error(`Unsupported option: ${argument}`);
        if (name === "out-dir") {
            value ??= args[++i];
            if (!value || value.startsWith("--")) throw new Error("--out-dir requires a directory");
            output = value;
            continue;
        }
        let negative = false;
        if (name === "no-typescript" && target === "transpile") {
            name = "emit-typescript-declarations";
            negative = true;
        } else if (!Object.hasOwn(flags, name) && name.startsWith("no-") && Object.hasOwn(flags, name.slice(3))) {
            name = name.slice(3);
            negative = true;
        }
        const definition = flags[name];
        if (!definition) throw new Error(`Unsupported ${target} option: ${argument}`);
        const { key, spec } = definition;
        if (spec.kind === "boolean") {
            if (spec.values) value ??= args[++i];
            if (value !== undefined && !["true", "false", "yes", "no"].includes(value)) throw new Error(`Invalid value for --${name}: ${value}`);
            options[key] = value === undefined ? !negative : negative ? !["true", "yes"].includes(value) : ["true", "yes"].includes(value);
        } else {
            if (negative) throw new Error(`Cannot negate --${name}`);
            value ??= args[++i];
            if (value === undefined || value.startsWith("--")) throw new Error(`--${name} requires a value`);
            if (spec.kind === "map") {
                const pairs = (spec.commaSeparated === false ? [value] : value.split(",")).map(entry => {
                    const equals = entry.indexOf("=");
                    if (equals <= 0 || equals === entry.length - 1) throw new Error(`--${name} requires KEY=VALUE`);
                    return [entry.slice(0, equals), entry.slice(equals + 1)];
                });
                options[key] = { ...(options[key] as Record<string, string> | undefined), ...Object.fromEntries(pairs) };
            } else if (spec.kind === "list") {
                options[key] = [...(options[key] as string[] | undefined ?? []), ...value.split(",")];
            } else {
                options[key] = spec.kind === "number" ? Number(value) : value;
            }
        }
    }
    validateOptions(target, options);
    if (!inputs.length) throw new Error("At least one input is required");
    const generator = await WitBindgen.load();
    let files: Record<string, Uint8Array>;
    if (target === "transpile") {
        if (inputs.length !== 1) throw new Error("transpile requires exactly one component input");
        const { readFile } = await import("node:fs/promises");
        files = generator.transpile(await readFile(inputs[0]), options as TranspileOptions).files;
    } else {
        files = await generator.generateBindingsFromPath(inputs, target, options as GenerateBindingsOptions);
    }
    await writeGeneratedFiles(files, output);
}

try {
    await main();
} catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
}
