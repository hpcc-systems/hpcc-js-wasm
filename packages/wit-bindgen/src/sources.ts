import type { WitSource } from "./options.ts";

function normalizePath(path: string): string {
    const parts: string[] = [];
    for (const part of path.replace(/\\/g, "/").split("/")) {
        if (!part || part === ".") continue;
        if (part === "..") {
            if (!parts.length) throw new Error(`WIT path escapes its root: ${path}`);
            parts.pop();
        } else {
            parts.push(part);
        }
    }
    if (!parts.length) throw new Error(`Invalid WIT file path: ${path}`);
    return "/" + parts.join("/");
}

export function prepareSources(content: string, source: WitSource): { path: string; files: Record<string, string> } {
    if (typeof content !== "string") throw new Error("WIT content must be a string");
    const entries = Object.entries(source.sourceFiles ?? {});
    const matches = entries.filter(([, text]) => text === content);
    const primary = source.sourcePath ?? (entries.length ? (matches.length === 1 ? matches[0][0] : undefined) : "/input.wit");
    if (!primary) throw new Error("Specify sourcePath to identify the primary WIT file");
    const files: Record<string, string> = {};
    for (const [name, text] of entries) {
        const path = normalizePath(name);
        if (Object.hasOwn(files, path)) throw new Error(`Duplicate WIT source path: ${name}`);
        files[path] = text;
    }
    const path = normalizePath(primary);
    files[path] = content;
    return { path, files };
}

/** Mount separately supplied packages in jco's conventional deps/ layout. */
export function jcoSourceFiles(path: string, files: Record<string, string>): Record<string, string> {
    const primaryDirectory = path.slice(0, path.lastIndexOf("/"));
    const directories = [...new Set(Object.keys(files).map(name => name.slice(0, name.lastIndexOf("/"))))].sort();
    return Object.fromEntries(Object.entries(files).map(([name, content]) => {
        const directory = name.slice(0, name.lastIndexOf("/"));
        const filename = name.slice(name.lastIndexOf("/") + 1);
        return [directory === primaryDirectory ? `/wit/${filename}` : `/wit/deps/package-${directories.indexOf(directory)}/${filename}`, content];
    }));
}
