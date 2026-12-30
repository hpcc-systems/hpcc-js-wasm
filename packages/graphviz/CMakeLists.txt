project(graphvizlib)

# find and link libraries
find_path(Graphviz_INCLUDE_DIRS NAMES graphviz/gvc.h HINTS "${VCPKG_INSTALLED_DIR}" REQUIRED)

# display directories where Graphviz libraries and headers are found
message("Graphviz libraries: ${graphviz_LIBRARIES}")
message("Graphviz include directories: ${Graphviz_INCLUDE_DIRS}")

find_package(expat CONFIG REQUIRED)
find_package(PkgConfig REQUIRED)
pkg_check_modules(GTS REQUIRED IMPORTED_TARGET gts)
get_target_property(GTS_LINK_OPTIONS PkgConfig::GTS INTERFACE_LINK_OPTIONS)
list(FILTER GTS_LINK_OPTIONS EXCLUDE REGEX "^-sPTHREAD_POOL_SIZE=")
set_property(TARGET PkgConfig::GTS PROPERTY INTERFACE_LINK_OPTIONS "${GTS_LINK_OPTIONS}")

# See:  https://github.com/emscripten-core/emscripten/blob/main/src/settings.js
set(EM_CPP_FLAGS 
    ${EM_CPP_FLAGS}
    "-fwasm-exceptions"
)
string(REPLACE ";" " " CPP_FLAGS "${EM_CPP_FLAGS}")

set(EM_LINK_FLAGS 
    ${EM_LINK_FLAGS}
    "-sEXPORT_NAME='${CMAKE_PROJECT_NAME}'"
    "-sFILESYSTEM=1"
    "-sSTACK_SIZE=1MB"
    "-sPTHREAD_POOL_SIZE=0"
    "-sEMULATE_FUNCTION_POINTER_CASTS=1"

    "-fwasm-exceptions"
    "-sEXCEPTION_STACK_TRACES=1"
    "--emit-tsd ${CMAKE_CURRENT_BINARY_DIR}/graphvizlib.d.ts"
)
string(REPLACE ";" " " LINK_FLAGS "${EM_LINK_FLAGS}")

set(SRCS
    src-cpp/main.cpp
    src-cpp/textMeasurementCache.hpp
    src-cpp/util.hpp
    src-cpp/util.cpp 
    # src-cpp/stubs.c
    src-cpp/emscripten-posix-stubs.c
)

include_directories(
    ${Graphviz_INCLUDE_DIRS}/graphviz
)

add_executable(graphvizlib
    ${SRCS}
)

set_target_properties(graphvizlib PROPERTIES COMPILE_FLAGS "${CPP_FLAGS}")
set_target_properties(graphvizlib PROPERTIES LINK_FLAGS "${LINK_FLAGS}")

add_executable(graphviz-cache-tests tests/textMeasurementCache.cpp)
set_target_properties(graphviz-cache-tests PROPERTIES
    SUFFIX ".cjs"
    COMPILE_FLAGS "-UNDEBUG"
    LINK_FLAGS "-sENVIRONMENT=node -sEXIT_RUNTIME=1"
)
add_test(NAME graphviz-cache-tests COMMAND node "$<TARGET_FILE:graphviz-cache-tests>")

# link libraries
function(add_graphviz_library library)
    find_library(GRAPHVIZ_${library} NAMES ${library})
    if(GRAPHVIZ_${library})
        target_link_libraries(graphvizlib PRIVATE ${GRAPHVIZ_${library}})
    else()
        message(FATAL_ERROR "Could not find library ${library}!")
    endif()
endfunction()

# common gvplugin_core gvplugin_dot_layout gvplugin_neato_layout ortho gvc cdt cgraph dotgen neatogen fdpgen sfdpgen twopigen circogen label osage patchwork pack sparse pathplan xdot
add_graphviz_library(common)
add_graphviz_library(gvc)
add_graphviz_library(gvplugin_core)
add_graphviz_library(gvplugin_dot_layout)
add_graphviz_library(gvplugin_neato_layout)
add_graphviz_library(ortho)
add_graphviz_library(cdt)
add_graphviz_library(cgraph)
add_graphviz_library(dotgen)
add_graphviz_library(neatogen)
add_graphviz_library(rbtree)
add_graphviz_library(fdpgen)
add_graphviz_library(sfdpgen)
add_graphviz_library(twopigen)
add_graphviz_library(circogen)
add_graphviz_library(label)
add_graphviz_library(osage)
add_graphviz_library(patchwork)
add_graphviz_library(pack)
add_graphviz_library(sparse)
add_graphviz_library(pathplan)
add_graphviz_library(xdot)
add_graphviz_library(util)
add_graphviz_library(vpsc)

target_link_libraries(graphvizlib PRIVATE
    ${EXPAT_LIBRARIES}
    PkgConfig::GTS
)

# Copy generated files to source directories
add_custom_command(TARGET graphvizlib POST_BUILD
    COMMAND ${CMAKE_COMMAND} -E copy
        ${CMAKE_CURRENT_BINARY_DIR}/graphvizlib.d.ts
        ${CMAKE_CURRENT_SOURCE_DIR}/types/graphvizlib.d.ts
    COMMENT "Copying generated graphvizlib files to source directories"
)

# add_executable(graphvizlib-web
#     ${SRCS}
# )

# set_target_properties(graphvizlib-web PROPERTIES LINK_FLAGS "${LINK_FLAGS} -s ENVIRONMENT=web")

# target_link_libraries(graphvizlib-web PRIVATE
#     gvplugin_core
#     gvplugin_dot_layout
#     gvplugin_neato_layout
#     ortho
# )

# add_executable(graphvizlib-worker
#     ${SRCS}
# )

# set_target_properties(graphvizlib-worker PROPERTIES LINK_FLAGS "${LINK_FLAGS} -s ENVIRONMENT=worker")

# target_link_libraries(graphvizlib-worker PRIVATE
#     gvplugin_core
#     gvplugin_dot_layout
#     gvplugin_neato_layout
#     ortho
# )

# add_executable(graphvizlib-node
#     ${SRCS}
# )

# set_target_properties(graphvizlib-node PROPERTIES LINK_FLAGS "${LINK_FLAGS} -s ENVIRONMENT=node")

# target_link_libraries(graphvizlib-node PRIVATE
#     gvplugin_core
#     gvplugin_dot_layout
#     gvplugin_neato_layout
#     ortho
# )
