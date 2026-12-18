cmake_minimum_required(VERSION 3.24)
project(opt_bridge LANGUAGES C CXX)

set(CMAKE_C_STANDARD 17)
# Static HiGHS objects are linked into libopt.so, so every target needs PIC.
set(CMAKE_POSITION_INDEPENDENT_CODE ON)

include(FetchContent)

FetchContent_Declare(highs
  GIT_REPOSITORY https://github.com/ERGO-Code/HiGHS.git
  GIT_TAG        v1.16.1
  GIT_SHALLOW    TRUE
)

set(BUILD_SHARED_LIBS OFF CACHE BOOL "" FORCE)
set(BUILD_TESTING OFF CACHE BOOL "" FORCE)
set(BUILD_EXAMPLES OFF CACHE BOOL "" FORCE)
FetchContent_MakeAvailable(highs)

add_library(opt SHARED opt_bridge.c opt_solution.cpp)
target_link_libraries(opt PRIVATE highs)
