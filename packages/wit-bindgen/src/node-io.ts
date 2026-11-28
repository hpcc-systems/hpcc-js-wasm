import type { WitSource } from "./options.ts";

export async function loadWit(paths: string | string[]): Promise<{ content: string; source: WitSource }> {
    const { readFile, readdir, stat, realpath } = await import("node:fs/promises");
    const { resolve, join, basename } = await import("node:path");
    const inputs = typeof paths === "string" ? [paths] : paths;
    if (!inputs.length) throw new Error("At least one WIT input is required");
    const files: Record<string, string> = {};
    const seen = new Set<string>();
    const roots: string[] = [];
    async function collect(path: string, primary: boolean, rootFilePath?: string): Promise<void> {
        const actual = await realpath(path);
        if (seen.has(actual)) return;
        seen.add(actual);
        if ((await stat(path)).isDirectory()) {
            for (const entry of (await readdir(path, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
                if (entry.name.endsWith(".wit")) await collect(join(path, entry.name), primary);
                else if (entry.name.endsWith(".wasm")) throw new Error(`Binary WIT inputs are not supported: ${join(path, entry.name)}`);
                else if (entry.isDirectory() && (entry.name === "deps" || !primary)) await collect(join(path, entry.name), false);
            }
        } else {
            if (!path.endsWith(".wit")) throw new Error(`Expected a textual .wit input: ${path}`);
            const name = rootFilePath ?? path;
            files[name] = await readFile(path, "utf8");
            if (primary) roots.push(name);
        }
    }
    for (const [index, path] of inputs.entries()) {
        await collect(resolve(path), true, `/input-files/${index}/${basename(path)}`);
    }
    const sourcePath = roots[0];
    if (!sourcePath) throw new Error("No WIT files found in the input paths");
    return { content: files[sourcePath], source: { sourcePath, sourceFiles: files } };
}

export async function writeGeneratedFiles(files: Record<string, Uint8Array>, directory: string): Promise<void> {
    const { mkdir, writeFile, realpath, lstat } = await import("node:fs/promises");
    const { resolve, relative, isAbsolute } = await import("node:path");
    await mkdir(directory, { recursive: true });
    const root = await realpath(directory);
    function contained(path: string): boolean {
        const name = relative(root, path);
        return name !== ".." && !name.startsWith("../") && !name.startsWith("..\\") && !isAbsolute(name);
    }
    for (const [name, content] of Object.entries(files)) {
        if (isAbsolute(name) || name.includes("\\") || !name || name.split("/").includes("..")) {
            throw new Error(`Generated file escapes the output directory: ${name}`);
        }
        const path = resolve(root, name);
        if (!contained(path) || path === root) throw new Error(`Invalid generated file path: ${name}`);
        let parent = root;
        for (const part of name.split("/").slice(0, -1)) {
            const next = resolve(parent, part);
            await mkdir(next, { recursive: true });
            parent = await realpath(next);
            if (!contained(parent)) throw new Error(`Generated directory escapes the output directory: ${name}`);
        }
        try {
            if ((await lstat(path)).isSymbolicLink()) throw new Error(`Refusing to overwrite a generated file symlink: ${name}`);
        } catch (error) {
            if (!(error instanceof Error) || !("code" in error) || error.code !== "ENOENT") throw error;
        }
        await writeFile(path, content);
    }
}
