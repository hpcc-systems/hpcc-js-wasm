import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
    collectTargetPorts,
    formatEmscriptenRuntimeNotice,
    licenseOnlyCopyright,
    parseVcpkgStatus
} from "../prepare-package-licenses.mjs";

test("collects target dependencies and selected feature dependencies but excludes host tools", () => {
    const records = parseVcpkgStatus(`
Package: library
Version: 1.0
Depends: helper:arm64-osx, target-dependency
Architecture: wasm32-emscripten
Status: install ok installed

Package: library
Feature: extra
Depends: feature-dependency
Architecture: wasm32-emscripten
Status: install ok installed

Package: helper
Architecture: arm64-osx
Status: install ok installed

Package: target-dependency
Architecture: wasm32-emscripten
Status: install ok installed

Package: feature-dependency
Architecture: wasm32-emscripten
Status: install ok installed
`);

    assert.deepEqual(
        collectTargetPorts(["library"], records, "wasm32-emscripten"),
        ["feature-dependency", "library", "target-dependency"]
    );
});

test("fails when a required target dependency is missing", () => {
    const records = parseVcpkgStatus(`
Package: library
Architecture: wasm32-emscripten
Depends: missing-dependency
Status: install ok installed
`);

    assert.throws(
        () => collectTargetPorts(["library"], records, "wasm32-emscripten"),
        /Required vcpkg port "missing-dependency" is not installed/
    );
});

test("keeps Expat's SipHash license attribution without copying its source", () => {
    const copyright = [
        "COPYING:",
        "Expat MIT license text",
        "",
        "siphash.h:",
        "/*",
        " * Derived by William Ahern from the reference implementation.",
        " * Licensed under the CC0 Public Domain Dedication license.",
        " * SPDX-License-Identifier: CC0-1.0",
        " * HISTORY:",
        " */",
        "#ifndef SIPHASH_H",
        "#include <stddef.h> /* size_t */",
        "#define SIP_KEYLEN 16",
        "struct sipkey { unsigned long key[2]; };"
    ].join("\n");

    const notices = licenseOnlyCopyright("expat", copyright);

    assert.match(notices, /Expat MIT license text/);
    assert.match(notices, /Derived by William Ahern/);
    assert.match(notices, /SPDX-License-Identifier: CC0-1.0/);
    assert.doesNotMatch(notices, /^#ifndef SIPHASH_H$/m);
    assert.doesNotMatch(notices, /^#include /m);
    assert.doesNotMatch(notices, /^struct sipkey/m);
});

test("keeps the subprocess Unlicense text without copying its source", () => {
    const copyright = [
        "LICENSE:",
        "llama.cpp MIT license text",
        "",
        "subprocess.h:",
        "/* source: https://github.com/sheredom/subprocess.h */",
        "/*",
        "   This is free and unencumbered software released into the public domain.",
        "   Anyone is free to copy, modify, publish, use, compile, sell, or distribute.",
        "   THE SOFTWARE IS PROVIDED AS IS, WITHOUT WARRANTY OF ANY KIND.",
        "   For more information, please refer to <http://unlicense.org/>",
        "*/",
        "#ifndef SHEREDOM_SUBPROCESS_H_INCLUDED",
        "#include <stdio.h>",
        "struct subprocess_s { int value; };",
        "#endif"
    ].join("\n");

    const notices = licenseOnlyCopyright("llama-cpp", copyright);

    assert.match(notices, /llama\.cpp MIT license text/);
    assert.match(notices, /free and unencumbered software released into the public domain/);
    assert.match(notices, /http:\/\/unlicense\.org/);
    assert.doesNotMatch(notices, /^#ifndef SHEREDOM_SUBPROCESS_H_INCLUDED$/m);
    assert.doesNotMatch(notices, /^#include /m);
    assert.doesNotMatch(notices, /^struct subprocess_s/m);
});

test("includes Emscripten runtime and sysroot license texts", () => {
    const licenses = {
        Emscripten: "Emscripten MIT and NCSA license text",
        "compiler-rt": "compiler-rt license text",
        "libc++": "libc++ license text",
        "libc++abi": "libc++abi license text",
        libunwind: "libunwind license text",
        "musl libc": "musl license text"
    };

    const notice = formatEmscriptenRuntimeNotice("test-version", licenses);

    assert.match(notice, /Emscripten test-version runtime and C\/C\+\+ sysroot/);
    assert.match(notice, /compiler-rt \(LLVM Project\):/);
    assert.match(notice, /libc\+\+ \(LLVM Project\):/);
    assert.match(notice, /libc\+\+abi \(LLVM Project\):/);
    assert.match(notice, /libunwind \(LLVM Project\):/);
    for (const license of Object.values(licenses)) {
        assert.ok(notice.includes(license));
    }
});

test("clean scripts remove generated license assets from every prepack package", async () => {
    const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
    const packageRoot = resolve(repoRoot, "packages");
    const entries = await readdir(packageRoot, { withFileTypes: true });

    for (const entry of entries.filter(entry => entry.isDirectory())) {
        const packageJson = JSON.parse(await readFile(resolve(packageRoot, entry.name, "package.json"), "utf8"));
        if (packageJson.scripts?.prepack !== "node ../../scripts/prepare-package-licenses.mjs") {
            continue;
        }
        assert.match(packageJson.scripts.clean, /\bLICENSE\b/, `${packageJson.name} clean omits LICENSE`);
        assert.match(packageJson.scripts.clean, /\bTHIRD-PARTY-NOTICES\.txt\b/, `${packageJson.name} clean omits notices`);
    }
});
