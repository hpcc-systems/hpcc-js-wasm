import { readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const nativePortsByPackage = {
    "@hpcc-js/wasm-base91": ["base91"],
    "@hpcc-js/wasm-duckdb": ["duckdb", "nlohmann-json"],
    "@hpcc-js/wasm-expat": ["expat"],
    "@hpcc-js/wasm-graphviz": ["graphviz"],
    "@hpcc-js/wasm-llama": ["llama-cpp"],
    "@hpcc-js/wasm-nam-core": ["nam-core"],
    "@hpcc-js/wasm-zstd": ["zstd"],
    "@hpcc-js/wasm": ["base91", "duckdb", "nlohmann-json", "expat", "graphviz", "zstd"],
    "@hpcc-js/wasm-graphviz-cli": [],
    "@hpcc-js/wasm-llama-cli": []
};

const emscriptenLicenseFiles = {
    Emscripten: "LICENSE",
    "compiler-rt": "system/lib/compiler-rt/LICENSE.TXT",
    "libc++": "system/lib/libcxx/LICENSE.TXT",
    "libc++abi": "system/lib/libcxxabi/LICENSE.TXT",
    libunwind: "system/lib/libunwind/LICENSE.TXT",
    "musl libc": "system/lib/libc/musl/COPYRIGHT"
};

export function parseVcpkgStatus(status) {
    return status.split(/\r?\n\r?\n/).flatMap(block => {
        const fields = {};
        for (const line of block.split(/\r?\n/)) {
            const separator = line.indexOf(":");
            if (separator > 0) {
                fields[line.slice(0, separator)] = line.slice(separator + 1).trim();
            }
        }
        return fields.Package ? [fields] : [];
    });
}

export function collectTargetPorts(roots, records, triplet) {
    const installedPorts = new Set(
        records.filter(record => record.Architecture === triplet).map(record => record.Package)
    );
    const selectedPorts = new Set();
    const pending = [...roots];

    while (pending.length) {
        const port = pending.pop();
        if (selectedPorts.has(port)) {
            continue;
        }
        if (!installedPorts.has(port)) {
            throw new Error(`Required vcpkg port "${port}" is not installed for ${triplet}`);
        }
        selectedPorts.add(port);

        for (const record of records) {
            if (record.Package !== port || record.Architecture !== triplet || !record.Depends) {
                continue;
            }
            for (const dependency of record.Depends.split(",")) {
                const match = dependency.trim().match(/^([^\s:]+)(?::([^\s]+))?/);
                if (!match) {
                    throw new Error(`Could not parse vcpkg dependency "${dependency}" for "${port}"`);
                }
                const dependencyArchitecture = match[2] ?? triplet;
                if (dependencyArchitecture === triplet) {
                    pending.push(match[1]);
                }
            }
        }
    }

    return [...selectedPorts].sort();
}

export function licenseOnlyCopyright(port, copyright) {
    if (port === "expat") {
        const sourceFileStart = copyright.indexOf("siphash.h:");
        if (sourceFileStart < 0) {
            throw new Error("Expat copyright file is missing the SipHash license section");
        }
        const sourceHeaderStart = copyright.indexOf("\n", sourceFileStart) + 1;
        const sourceHeader = copyright.slice(sourceHeaderStart);
        const historyStart = sourceHeader.indexOf("* HISTORY:");
        if (historyStart < 0) {
            throw new Error("Expat SipHash license section format has changed");
        }

        const attribution = sourceHeader.slice(0, historyStart)
            .split(/\r?\n/)
            .map(line => line.replace(/^\s*\/\*\s?/, "").replace(/^\s*\*\s?/, "").trimEnd())
            .filter(line => line && !/^[-=]{3,}$/.test(line))
            .join("\n");
        if (!attribution.includes("SPDX-License-Identifier: CC0-1.0")) {
            throw new Error("Expat SipHash license section is missing its CC0-1.0 identifier");
        }

        return [
            copyright.slice(0, sourceFileStart).trimEnd(),
            "SipHash-2-4 attribution and license:",
            attribution
        ].join("\n\n");
    }

    if (port === "llama-cpp") {
        const sourceFileStart = copyright.indexOf("subprocess.h:");
        if (sourceFileStart < 0) {
            throw new Error("llama.cpp copyright file is missing the subprocess.h license section");
        }
        const sourceHeaderStart = copyright.indexOf("\n", sourceFileStart) + 1;
        const sourceHeader = copyright.slice(sourceHeaderStart);
        const licenseMarker = "This is free and unencumbered software released into the public domain.";
        const licenseStart = sourceHeader.indexOf(licenseMarker);
        if (licenseStart < 0) {
            throw new Error("llama.cpp subprocess.h section is missing its Unlicense text");
        }
        const commentStart = sourceHeader.lastIndexOf("/*", licenseStart);
        const commentEnd = sourceHeader.indexOf("*/", licenseStart);
        if (commentStart < 0 || commentEnd < 0) {
            throw new Error("llama.cpp subprocess.h Unlicense section format has changed");
        }

        const unlicense = sourceHeader.slice(commentStart + 2, commentEnd)
            .split(/\r?\n/)
            .map(line => line.replace(/^\s*\*\s?/, "").trimEnd())
            .join("\n")
            .trim();
        if (!unlicense.includes("http://unlicense.org/")) {
            throw new Error("llama.cpp subprocess.h section is missing its Unlicense reference");
        }

        return [
            copyright.slice(0, sourceFileStart).trimEnd(),
            "sheredom/subprocess.h Unlicense notice:",
            unlicense
        ].join("\n\n");
    }

    return copyright;
}

export function formatEmscriptenRuntimeNotice(version, licenses) {
    return [
        `Component: Emscripten ${version} runtime and C/C++ sysroot`,
        "License: Multiple; see the component license texts below",
        "Source: https://github.com/emscripten-core/emscripten",
        "",
        "Emscripten (MIT and University of Illinois/NCSA):",
        licenses.Emscripten,
        "",
        "compiler-rt (LLVM Project):",
        licenses["compiler-rt"],
        "",
        "libc++ (LLVM Project):",
        licenses["libc++"],
        "",
        "libc++abi (LLVM Project):",
        licenses["libc++abi"],
        "",
        "libunwind (LLVM Project):",
        licenses.libunwind,
        "",
        "musl libc:",
        licenses["musl libc"]
    ].join("\n");
}

async function emscriptenRuntimeNotice() {
    const emscriptenRoot = join(repoRoot, "emsdk", "upstream", "emscripten");
    const version = (await readFile(join(emscriptenRoot, "emscripten-version.txt"), "utf8"))
        .trim()
        .replace(/^"(.*)"$/, "$1");
    if (!version) {
        throw new Error("Could not determine the installed Emscripten version");
    }

    const licenses = Object.fromEntries(await Promise.all(
        Object.entries(emscriptenLicenseFiles).map(async ([name, relativePath]) => {
            const text = await readFile(join(emscriptenRoot, relativePath), "utf8");
            if (!text.trim()) {
                throw new Error(`Emscripten license file is empty: ${relativePath}`);
            }
            return [name, text.trim()];
        })
    ));
    return formatEmscriptenRuntimeNotice(version, licenses);
}

function isDeclaredLicense(value) {
    return value && !["NOASSERTION", "NONE", "LicenseRef-vcpkg-null"].includes(value);
}

async function componentNotice(port, triplet, records) {
    const sharePath = join(repoRoot, "build", "vcpkg_installed", triplet, "share", port);
    const rawCopyright = await readFile(join(sharePath, "copyright"), "utf8");
    if (!rawCopyright.trim()) {
        throw new Error(`vcpkg copyright file is empty for "${port}"`);
    }
    const copyright = licenseOnlyCopyright(port, rawCopyright);
    if (/^\s*(?:#\s*(?:include|define|if|ifdef|ifndef|elif|else|endif|pragma)\b|(?:struct|enum|class|typedef)\s+[A-Za-z_]\w*)/m.test(copyright)) {
        throw new Error(`vcpkg copyright text for "${port}" still appears to contain source code`);
    }

    const spdx = JSON.parse(await readFile(join(sharePath, "vcpkg.spdx.json"), "utf8"));
    const spdxPackage = spdx.packages.find(item => item.name === port && item.SPDXID === "SPDXRef-port");
    const installed = records.find(record => record.Package === port && record.Architecture === triplet && !record.Feature);
    if (!installed) {
        throw new Error(`Could not find installed vcpkg metadata for "${port}"`);
    }

    let manifest;
    for (const manifestPath of [
        join(repoRoot, "vcpkg-overlays", port, "vcpkg.json"),
        join(repoRoot, "vcpkg", "ports", port, "vcpkg.json")
    ]) {
        try {
            manifest = JSON.parse(await readFile(manifestPath, "utf8"));
            break;
        } catch (error) {
            if (error.code !== "ENOENT") {
                throw error;
            }
        }
    }

    const license = [
        spdxPackage?.licenseDeclared,
        spdxPackage?.licenseConcluded,
        manifest?.license
    ].find(isDeclaredLicense);
    const version = installed["Port-Version"]
        ? `${installed.Version}#${installed["Port-Version"]}`
        : installed.Version;
    const homepage = spdxPackage?.homepage ?? manifest?.homepage;
    const heading = [
        `Component: ${port}${version ? ` ${version}` : ""}`,
        `License: ${license ?? "See reproduced license text below; no single SPDX expression is declared"}`,
        homepage && `Source: ${homepage}`
    ].filter(Boolean).join("\n");

    return `${heading}\n\n${copyright.trim()}`;
}

async function main() {
    const packageDir = process.cwd();
    const packageJson = JSON.parse(await readFile(join(packageDir, "package.json"), "utf8"));
    const nativePorts = nativePortsByPackage[packageJson.name];
    if (!nativePorts) {
        throw new Error(`No package license configuration exists for "${packageJson.name}"`);
    }
    if (packageJson.license !== "Apache-2.0") {
        throw new Error(`Expected "${packageJson.name}" to declare the Apache-2.0 license`);
    }

    const license = await readFile(join(repoRoot, "LICENSE"), "utf8");
    await writeFile(join(packageDir, "LICENSE"), license);

    let components = [];
    if (nativePorts.length) {
        const cache = await readFile(join(repoRoot, "build", "CMakeCache.txt"), "utf8");
        const triplet = cache.match(/^VCPKG_TARGET_TRIPLET:STRING=(.+)$/m)?.[1];
        if (!triplet) {
            throw new Error("Could not determine VCPKG_TARGET_TRIPLET from build/CMakeCache.txt");
        }

        const statusPath = join(repoRoot, "build", "vcpkg_installed", "vcpkg", "status");
        const records = parseVcpkgStatus(await readFile(statusPath, "utf8"));
        const ports = collectTargetPorts(nativePorts, records, triplet);
        components = await Promise.all(ports.map(port => componentNotice(port, triplet, records)));
        components.push(await emscriptenRuntimeNotice());
    }

    const notices = [
        `Third-party notices for ${packageJson.name}`,
        "",
        components.length
            ? "The following native components and their target-platform dependencies are linked into bundled WebAssembly."
            : "This package does not bundle native third-party libraries.",
        "JavaScript dependencies are installed as separate npm packages; consult their package metadata and included license files.",
        "",
        ...components.flatMap((component, index) => [
            `===== ${index + 1} =====`,
            "",
            component,
            ""
        ])
    ].join("\n");
    await writeFile(join(packageDir, "THIRD-PARTY-NOTICES.txt"), notices);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    await main();
}
