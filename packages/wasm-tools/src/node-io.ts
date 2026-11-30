import type { WitSources } from "./wasm-tools.ts";

/** Read a WIT file, or a directory of WIT files with its `deps/` packages, into virtual sources. */
export async function loadWit(path: string): Promise<WitSources> {
    const { readFile, readdir, stat } = await import("node:fs/promises");
    const { resolve, join, dirname, basename } = await import("node:path");
    const root = resolve(path);
    const files: Record<string, string> = {};

    async function witFiles(directory: string, virtualDirectory: string): Promise<void> {
        for (const entry of await readdir(directory, { withFileTypes: true })) {
            if (entry.isFile() || entry.isSymbolicLink()) {
                if (entry.name.endsWith(".wit")) {
                    files[join(virtualDirectory, entry.name)] = await readFile(join(directory, entry.name), "utf8");
                } else if (entry.name.endsWith(".wasm")) {
                    throw new Error(`Binary WIT inputs are not supported: ${join(directory, entry.name)}`);
                }
            }
        }
    }

    if (!(await stat(root)).isDirectory()) {
        files[root] = await readFile(root, "utf8");
        return { files, main: dirname(root) };
    }
    await witFiles(root, root);
    const deps = join(root, "deps");
    try {
        for (const entry of await readdir(deps, { withFileTypes: true })) {
            const path = join(deps, entry.name);
            if ((await stat(path)).isDirectory()) {
                await witFiles(path, path);
            } else if (entry.name.endsWith(".wit")) {
                const name = basename(entry.name, ".wit");
                files[join(deps, name, entry.name)] = await readFile(path, "utf8");
            }
        }
    } catch (error) {
        if (!(error instanceof Error) || !("code" in error) || error.code !== "ENOENT") throw error;
    }
    return { files, main: root };
}

export async function readInput(path: string): Promise<Uint8Array> {
    const { readFile } = await import("node:fs/promises");
    if (path === "-") {
        const chunks: Buffer[] = [];
        for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
        return Buffer.concat(chunks);
    }
    return readFile(path);
}

export async function writeOutput(path: string | undefined, content: Uint8Array | string): Promise<void> {
    const { writeFile } = await import("node:fs/promises");
    if (path) {
        await writeFile(path, content);
    } else {
        await new Promise<void>((resolve, reject) => process.stdout.write(content, error => error ? reject(error) : resolve()));
    }
}
