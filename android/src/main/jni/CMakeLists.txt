cmake_minimum_required(VERSION 3.13)
set(CMAKE_VERBOSE_MAKEFILE on)

# The code that React Native generates for this library, built as it builds
# it, plus one header of the library: the shadow node of the layer, which the
# generated code cannot describe.

set(LIB_ANDROID_DIR ${CMAKE_CURRENT_SOURCE_DIR}/../../..)
set(LIB_GENERATED_DIR ${LIB_ANDROID_DIR}/build/generated/source/codegen/jni)
set(LIB_GENERATED_COMPONENTS_DIR ${LIB_GENERATED_DIR}/react/renderer/components/SbaiahmedModalSpec)
set(LIB_CPP_DIR ${LIB_ANDROID_DIR}/../cpp)

file(GLOB react_codegen_SRCS CONFIGURE_DEPENDS
  ${LIB_GENERATED_DIR}/*.cpp
  ${LIB_GENERATED_COMPONENTS_DIR}/*.cpp
)

add_library(
  react_codegen_SbaiahmedModalSpec
  OBJECT
  ${react_codegen_SRCS}
)

# This folder comes first: its SbaiahmedModalSpec.h stands in for the
# generated one, and adds the header of the library to it.
target_include_directories(
  react_codegen_SbaiahmedModalSpec
  PUBLIC
  ${CMAKE_CURRENT_SOURCE_DIR}
  ${LIB_CPP_DIR}
  ${LIB_GENERATED_DIR}
  ${LIB_GENERATED_COMPONENTS_DIR}
)

target_link_libraries(
  react_codegen_SbaiahmedModalSpec
  fbjni
  jsi
  reactnative
)

target_compile_reactnative_options(react_codegen_SbaiahmedModalSpec PRIVATE)
