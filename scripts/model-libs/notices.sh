#!/bin/bash
# Prints the license texts for the model libraries, taken from the source code
# they were built from. Called by build.sh.
#
# What is in a library: the headers and sources in the .d files that `make`
# writes next to the bitcode, and the system libraries in the linker's map
# (emcc -Wl,-Map=...).

set -euo pipefail

TVM=$1 MLC=$2 SYSTEM=$3/system/lib EMSCRIPTEN=$3
TIRX=$TVM/3rdparty/tvm-tirx
FFI=$TIRX/3rdparty/tvm-ffi

title() { printf '\n%s\n%s\n%s\n\n' "$(printf '=%.0s' {1..78})" "$1" "$(printf '=%.0s' {1..78})"; }

cat << 'TEXT'
Model libraries in ReadDial: third-party software
=================================================

The files model-libs/Qwen3.5-*-readdial*.wasm run the local models on the
graphics card. ReadDial compiled them from unmodified source code of the
projects below. How: docs/model-libraries.md in
https://github.com/DarkGuardianMT/readdial

  Apache License 2.0 (part 1)
    Apache TVM, Apache TVM TIRx, Apache TVM FFI, DLPack, MLC LLM
  Apache License 2.0 with LLVM Exceptions (part 2)
    compiler-rt (also builtin_fp16.h in Apache TVM TIRx), libc++, libc++abi
  MIT License and University of Illinois/NCSA License (part 3)
    Emscripten
  MIT License and others (part 4)
    musl libc
  Public domain (CC0 1.0)
    dlmalloc by Doug Lea

The model weights are not in this package. The reader's browser downloads them
from Hugging Face.
TEXT

title "Part 1: Apache TVM, Apache TVM TIRx, Apache TVM FFI, DLPack, MLC LLM"
for notice in "$TVM/NOTICE" "$TIRX/NOTICE" "$FFI/NOTICE" "$MLC/NOTICE"; do
  cat "$notice"
  printf '\n---\n\n'
done
# The license itself ends at line 201; TVM's file goes on with parts that are not used here.
head -201 "$TVM/LICENSE"

title "Part 2: compiler-rt"
cat "$SYSTEM/compiler-rt/LICENSE.TXT"
title "Part 2: libc++"
cat "$SYSTEM/libcxx/LICENSE.TXT"
title "Part 2: libc++abi"
cat "$SYSTEM/libcxxabi/LICENSE.TXT"
title "Part 3: Emscripten"
cat "$EMSCRIPTEN/LICENSE"
title "Part 4: musl libc"
cat "$SYSTEM/libc/musl/COPYRIGHT"
