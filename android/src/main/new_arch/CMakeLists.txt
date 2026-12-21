cmake_minimum_required(VERSION 3.13)
set(CMAKE_VERBOSE_MAKEFILE on)

set(LIB_LITERAL ReactNativeEnrichedSpec)
set(LIB_TARGET_NAME react_codegen_${LIB_LITERAL})

set(LIB_ANDROID_DIR ${CMAKE_CURRENT_SOURCE_DIR}/../../..)
set(LIB_ANDROID_GENERATED_JNI_DIR ${LIB_ANDROID_DIR}/build/generated/source/codegen/jni)
set(LIB_ANDROID_GENERATED_COMPONENTS_DIR ${LIB_ANDROID_GENERATED_JNI_DIR}/react/renderer/components/${LIB_LITERAL})

set(LIB_CPP_DIR ${CMAKE_CURRENT_SOURCE_DIR}/../../../../cpp)

file(GLOB LIB_MODULE_SRCS CONFIGURE_DEPENDS *.cpp react/renderer/components/${LIB_LITERAL}/*.cpp)
file(GLOB LIB_CODEGEN_SRCS CONFIGURE_DEPENDS ${LIB_ANDROID_GENERATED_COMPONENTS_DIR}/*.cpp)

# The HTML normalizer doesn't depend on React Native, so it's built as its own
# library instead of being part of the codegen target.
set(LIB_NORMALIZER_TARGET_NAME ${LIB_TARGET_NAME}_normalizer)

add_library(
        ${LIB_NORMALIZER_TARGET_NAME}
        STATIC
        ${LIB_CPP_DIR}/parser/GumboParser.cpp
        ${LIB_CPP_DIR}/parser/GumboNormalizer.c
)

target_include_directories(
        ${LIB_NORMALIZER_TARGET_NAME}
        PUBLIC
        ${LIB_CPP_DIR}/parser
        ${LIB_CPP_DIR}/GumboParser
)

set_target_properties(
        ${LIB_NORMALIZER_TARGET_NAME}
        PROPERTIES
        C_STANDARD 99
        C_EXTENSIONS OFF
        CXX_STANDARD 20
        POSITION_INDEPENDENT_CODE ON
)

if(NOT DEFINED REACT_NATIVE_MINOR_VERSION)
  set(REACT_NATIVE_MINOR_VERSION ${ReactAndroid_VERSION_MINOR})
endif()

set(CMAKE_CXX_FLAGS "${CMAKE_CXX_FLAGS} -DREACT_NATIVE_MINOR_VERSION=${REACT_NATIVE_MINOR_VERSION}")

add_library(
        ${LIB_TARGET_NAME}
        SHARED
        ${LIB_MODULE_SRCS}
        ${LIB_CUSTOM_SRCS}
        ${LIB_CODEGEN_SRCS}
)

target_include_directories(
        ${LIB_TARGET_NAME}
        PUBLIC
        .
        ./react/renderer/components/${LIB_LITERAL}
        ${LIB_ANDROID_GENERATED_JNI_DIR}
        ${LIB_ANDROID_GENERATED_COMPONENTS_DIR}
)

find_package(fbjni REQUIRED CONFIG)
find_package(ReactAndroid REQUIRED CONFIG)

target_link_libraries(
        ${LIB_TARGET_NAME}
        fbjni::fbjni
        ReactAndroid::jsi
        ReactAndroid::reactnative
        ${LIB_NORMALIZER_TARGET_NAME}
)

target_compile_reactnative_options(${LIB_TARGET_NAME} PRIVATE)

target_include_directories(
        ${CMAKE_PROJECT_NAME}
        PUBLIC
        ${CMAKE_CURRENT_SOURCE_DIR}
)
