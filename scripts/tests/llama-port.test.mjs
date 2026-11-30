import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const portfile = readFileSync(join(repoRoot, "vcpkg-overlays/llama-cpp/portfile.cmake"), "utf8");
const installStart = portfile.indexOf("vcpkg_cmake_install()") + "vcpkg_cmake_install()".length;
const installEnd = portfile.indexOf("file(GLOB COMMON_HEADERS", installStart);
assert.ok(installStart >= "vcpkg_cmake_install()".length && installEnd > installStart);
const installCommonLibraries = portfile.slice(installStart, installEnd);

for (const releaseOnly of [true, false]) {
    test(`llama common library installation supports ${releaseOnly ? "release-only" : "release and debug"} builds`, () => {
        const temp = mkdtempSync(join(tmpdir(), "hpcc-llama-port-"));
        try {
            for (const config of releaseOnly ? ["rel"] : ["rel", "dbg"]) {
                const directory = join(temp, "buildtrees", `wasm32-emscripten-${config}`, "common");
                mkdirSync(directory, { recursive: true });
                writeFileSync(join(directory, "libllama-common-base.a"), config);
            }
            const script = join(temp, "install.cmake");
            writeFileSync(script, `set(TARGET_TRIPLET wasm32-emscripten)\n${installCommonLibraries}`);
            const args = [
                `-DCURRENT_BUILDTREES_DIR=${join(temp, "buildtrees")}`,
                `-DCURRENT_PACKAGES_DIR=${join(temp, "package")}`
            ];
            if (releaseOnly) {
                args.push("-DVCPKG_BUILD_TYPE=release");
            }
            execFileSync("cmake", [...args, "-P", script], { encoding: "utf8" });
            assert.equal(readFileSync(join(temp, "package/lib/libllama-common-base.a"), "utf8"), "rel");
            if (!releaseOnly) {
                assert.equal(readFileSync(join(temp, "package/debug/lib/libllama-common-base.a"), "utf8"), "dbg");
            }
        } finally {
            rmSync(temp, { recursive: true });
        }
    });
}
