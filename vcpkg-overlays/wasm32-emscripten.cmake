set(VCPKG_ENV_PASSTHROUGH_UNTRACKED EMSCRIPTEN_ROOT EMSDK PATH)
set(VCPKG_ENV_PASSTHROUGH CI)

if("$ENV{CI}" STREQUAL "true")
   set(VCPKG_BUILD_TYPE release)
endif()

if(NOT DEFINED ENV{EMSCRIPTEN_ROOT})
   find_path(EMSCRIPTEN_ROOT "emcc")
else()
   set(EMSCRIPTEN_ROOT "$ENV{EMSCRIPTEN_ROOT}")
endif()

if(NOT EMSCRIPTEN_ROOT)
   if(NOT DEFINED ENV{EMSDK})
      message(FATAL_ERROR "The emcc compiler not found in PATH")
   endif()
   set(EMSCRIPTEN_ROOT "$ENV{EMSDK}/upstream/emscripten")
endif()

if(NOT EXISTS "${EMSCRIPTEN_ROOT}/cmake/Modules/Platform/Emscripten.cmake")
   message(FATAL_ERROR "Emscripten.cmake toolchain file not found")
endif()

# Invalidate binary-cache packages when the Emscripten SDK version changes.
set(VCPKG_HASH_ADDITIONAL_FILES "${EMSCRIPTEN_ROOT}/emscripten-version.txt")

set(VCPKG_TARGET_ARCHITECTURE wasm32)
set(VCPKG_CRT_LINKAGE dynamic)
set(VCPKG_LIBRARY_LINKAGE static)
set(VCPKG_CMAKE_SYSTEM_NAME Emscripten)
set(ENV{EMCC_CFLAGS} "$ENV{EMCC_CFLAGS} -pthread -fPIC -fwasm-exceptions")
set(ENV{EMCC_CXXFLAGS} "$ENV{EMCC_CXXFLAGS} -pthread -fPIC -fwasm-exceptions")
set(ENV{EMCC_LDFLAGS} "$ENV{EMCC_LDFLAGS} -pthread -fPIC -fwasm-exceptions")
set(VCPKG_CHAINLOAD_TOOLCHAIN_FILE "${VCPKG_ROOT_DIR}/scripts/toolchains/emscripten.cmake")
