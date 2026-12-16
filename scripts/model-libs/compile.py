"""Runs `mlc_llm compile` without MLC-LLM's native serving library.

Compiling does not use that library, but importing `mlc_llm` registers Python
classes for it. TVM FFI has a switch that skips classes it does not know.
"""

import runpy
import sys

import tvm  # noqa: F401  (loads the compiler before the switch is set)
import tvm_ffi.registry

tvm_ffi.registry._SKIP_UNKNOWN_OBJECTS = True
sys.argv = ["mlc_llm", "compile", *sys.argv[1:]]
runpy.run_module("mlc_llm", run_name="__main__")
