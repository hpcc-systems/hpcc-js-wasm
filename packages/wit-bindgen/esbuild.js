import { neutralTpl } from "@hpcc-js/esbuild-plugins";
import { sfxWasm } from "@hpcc-js/esbuild-plugins/sfx-wrapper";
import { readFile, writeFile, chmod, mkdir, copyFile } from "node:fs/promises";
import { resolve } from "node:path";

//  config  ---
await neutralTpl("src/index.ts", "dist/index", {
    external: ["node:fs/promises", "node:path"],
    plugins: [{
        name: "bundle-core-modules",
        setup(build) {
            build.onResolve({ filter: /^\.\/tool-imports\.js$/ }, args => {
                if (args.importer.endsWith("/jco-transpile/dist/component.js")) {
                    return { path: resolve("src/jco-host.ts") };
                }
            });

            build.onLoad({ filter: /\/(?:jco-transpile\/dist\/component|wit-bindgen\/wit_bindgen_wasm)\.js$/ }, async args => {
                const source = await readFile(args.path, "utf8");
                const isJco = args.path.endsWith("/jco-transpile/dist/component.js");
                const pattern = isJco
                    ? /new URL\('(\.\.\/vendor\/[^']+\.wasm)', import\.meta\.url\)/g
                    : /fetchCompile\([\w$]+,\s*new URL\(["'](\.\/[^"']+\.wasm)["'],\s*import\.meta\.url\)\)/g;
                const matches = [...source.matchAll(pattern)];
                if (!matches.length) {
                    throw new Error(`Could not find core WASM modules to bundle in ${args.path}`);
                }
                let contents = source;
                const imports = [];
                for (const [index, match] of matches.entries()) {
                    const name = `__hpccCore${index}`;
                    imports.push(`import ${name} from ${JSON.stringify(match[1])};`);
                    contents = contents.replace(match[0], isJco ? name : `WebAssembly.compile(${name}())`);
                }
                return { contents: `${imports.join("\n")}\n${contents}`, loader: "js" };
            });
        }
    }, sfxWasm()]
});

await neutralTpl("src/cli.ts", "dist/cli", {
    external: ["node:fs/promises", "node:path"],
    plugins: [{
        name: "reuse-library-bundle",
        setup(build) {
            build.onResolve({ filter: /^\.\/wit-bindgen\.ts$/ }, () => ({ path: "./index.js", external: true }));
            build.onEnd(async result => {
                if (result.errors.length) return;
                const cli = await readFile("dist/cli.js", "utf8");
                await writeFile("dist/cli.js", `#!/usr/bin/env node\n${cli}`);
                await chmod("dist/cli.js", 0o755);
            });
        }
    }]
});
await mkdir("dist/notices", { recursive: true });
await copyFile("../../node_modules/@bytecodealliance/jco-transpile/LICENSE", "dist/notices/jco-LICENSE");
await copyFile("../../node_modules/@bytecodealliance/preview2-shim/LICENSE", "dist/notices/preview2-shim-LICENSE");
await copyFile("../../node_modules/fzstd/LICENSE", "dist/notices/fzstd-LICENSE");
