vcpkg_from_github(
    OUT_SOURCE_PATH SOURCE_PATH
    REPO sdatkinson/NeuralAmpModelerCore
    REF v${VERSION}
    SHA512 27e79a9cbbaf5612e818f2b4f8f2cdeebc18b92ca26befb52825740b5495f088a650f096c92db4e5f3fab5256422a565f0c0f425d26bdf74630ac197d1dd4c6e
    HEAD_REF main
)

file(COPY
    "${CMAKE_CURRENT_LIST_DIR}/CMakeLists.txt"
    "${CMAKE_CURRENT_LIST_DIR}/cmake"
    DESTINATION "${SOURCE_PATH}"
)

file(WRITE "${SOURCE_PATH}/json.hpp" "#pragma once\n#include <nlohmann/json.hpp>\n")

vcpkg_cmake_configure(
    SOURCE_PATH "${SOURCE_PATH}"
)

vcpkg_cmake_install()
vcpkg_cmake_config_fixup(PACKAGE_NAME NeuralAmpModelerCore CONFIG_PATH share/NeuralAmpModelerCore)
vcpkg_copy_pdbs()

file(REMOVE_RECURSE
    "${CURRENT_PACKAGES_DIR}/debug/include"
    "${CURRENT_PACKAGES_DIR}/debug/share"
)

file(INSTALL "${SOURCE_PATH}/LICENSE" DESTINATION "${CURRENT_PACKAGES_DIR}/share/${PORT}" RENAME copyright)