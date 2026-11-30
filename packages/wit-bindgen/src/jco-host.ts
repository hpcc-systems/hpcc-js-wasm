import { WASIShim } from "@bytecodealliance/preview2-shim/instantiation";
import { InMemoryFilesystemAdapter, type FileData } from "@bytecodealliance/preview2-shim/filesystem";

function directory(): Record<string, FileData> {
    return Object.create(null);
}

// A private, in-memory filesystem keeps jco independent of Node and the application's WASI state.
const root: FileData = { dir: directory() };

export function setSourceFiles(files: Record<string, string | Uint8Array>): void {
    root.dir = directory();
    for (const [path, source] of Object.entries(files)) {
        const parts = path.replace(/\\/g, "/").split("/").filter(part => part && part !== ".");
        if (!parts.length || parts.includes("..")) {
            throw new Error(`Invalid WIT source path: ${path}`);
        }
        let entry = root;
        for (const part of parts.slice(0, -1)) {
            entry.dir ??= directory();
            entry = entry.dir[part] ??= { dir: directory() };
            if (entry.source !== undefined) {
                throw new Error(`Conflicting WIT source path: ${path}`);
            }
        }
        entry.dir ??= directory();
        const name = parts[parts.length - 1];
        if (entry.dir[name]?.dir) {
            throw new Error(`Conflicting WIT source path: ${path}`);
        }
        entry.dir[name] = { source };
    }
}

export function createToolImports() {
    return new WASIShim({
        browserFilesystem: { adapter: new InMemoryFilesystemAdapter(), preopens: { "/": root } },
        sandbox: { env: {}, args: [], enableNetwork: false }
    }).getImportObject();
}

export function compileCoreModule(wasmBinary: () => Uint8Array<ArrayBuffer>): Promise<WebAssembly.Module> {
    return WebAssembly.compile(wasmBinary());
}
