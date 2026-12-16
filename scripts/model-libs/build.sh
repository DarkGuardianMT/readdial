#!/bin/bash
# Compiles the WebAssembly libraries that run the local models, from the
# open-source code of Apache TVM and MLC-LLM. See docs/model-libraries.md.
#
#   bash scripts/model-libs/build.sh
#
# Needs Linux (WSL works), git, curl, python3, about 10 GB of disk space and
# most of an hour. Needs no root rights: everything goes into one folder,
# which can be deleted afterwards. Steps that are done are skipped next time.

set -euo pipefail

HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
WORK=${MODEL_LIBS_DIR:-$HOME/readdial-model-libs}
JOBS=${JOBS:-6} # TVM needs up to 1 GB of memory per job.
OUT=$WORK/out

# The revisions MLC used for its own v0_2_87 libraries, which WebLLM 0.2.89
# loads: https://github.com/mlc-ai/binary-mlc-llm-libs/pull/168
TVM_COMMIT=e345029cedf0be76a087fcad9c89a97bed4f7204
MLC_COMMIT=44fd06d04f22c87820e205b0f2b2e5e6a1f6ca85
# Tool versions and compile options: build-manifest.json of v0_2_86 in that repository.
EMSDK_VERSION=3.1.56
MICROMAMBA=https://github.com/mamba-org/micromamba-releases/releases/download/2.10.0-0/micromamba-linux-64
MICROMAMBA_SHA256=701f39c06f8e6a670a0e186c8479b9e5c0502a2f0cda6cef65d83bdd2875e8bd

# Goes at the end of the file names. Raise it when a library changes: WebLLM
# caches a library by its address, so the same name would keep the old one.
# (Not called BUILD: the compiler package sets that.)
LIB_BUILD=readdial1

# Name, revision of the weights on Hugging Face (as in src/lib/local/models.ts),
# SHA-256 of their mlc-chat-config.json.
MODELS=(
  "Qwen3.5-4B 44b42469f9e192814bfd90440e3b377d89ba7a13 b94d53bfde5b496d8d96239bf4684e24b5394209e5aef9127866efa454395651"
  "Qwen3.5-2B dd74e9c8a20c4546df85c844103bff87b6dcacad 43577b6de9a4c62cf0fe9c5ee57bc52ebb2fc487c64a21bf78d62431186b4b01"
)

step() { printf '\n== %s\n' "$*"; }

# download <address> <file> <sha256>
download() {
  curl -sfL "$1" -o "$2"
  echo "$3  $2" | sha256sum --check --quiet
}

# checkout <repository> <commit> <folder>
checkout() {
  [ -d "$3/.git" ] || git init -q "$3"
  if [ "$(git -C "$3" rev-parse -q --verify HEAD || true)" != "$2" ]; then
    git -C "$3" fetch -q --depth 1 "$1" "$2"
    git -C "$3" checkout -q FETCH_HEAD
  fi
}

mkdir -p "$WORK" "$OUT"
cd "$WORK"

step "Build tools"
export MAMBA_ROOT_PREFIX=$WORK/mamba
if [ ! -x micromamba ]; then
  download "$MICROMAMBA" micromamba.tmp "$MICROMAMBA_SHA256"
  chmod +x micromamba.tmp
  mv micromamba.tmp micromamba
fi
[ -d mamba/envs/build ] || ./micromamba create -y -q -n build --file "$HERE/conda.lock"
set +u
eval "$(./micromamba shell hook -s bash)"
micromamba activate build
set -u

[ -d emsdk ] || git clone -q --depth 1 --branch "$EMSDK_VERSION" https://github.com/emscripten-core/emsdk.git
[ -f emsdk/.emscripten ] || (cd emsdk && ./emsdk install "$EMSDK_VERSION" && ./emsdk activate "$EMSDK_VERSION")
# Only emcc: emsdk's own Node and Python must not hide the ones above.
export EM_CONFIG=$WORK/emsdk/.emscripten
export PATH=$PATH:$WORK/emsdk/upstream/emscripten

step "Source code"
TVM=$WORK/tvm MLC=$WORK/mlc-llm
TIRX=$TVM/3rdparty/tvm-tirx FFI=$TVM/3rdparty/tvm-tirx/3rdparty/tvm-ffi
checkout https://github.com/apache/tvm "$TVM_COMMIT" "$TVM"
git -C "$TVM" submodule update -q --init --recursive --depth 1
checkout https://github.com/mlc-ai/mlc-llm "$MLC_COMMIT" "$MLC"
git -C "$MLC" submodule update -q --init --depth 1 3rdparty/tokenizers-cpp 3rdparty/xgrammar

step "Python packages"
export PYTHONNOUSERSITE=1
if [ ! -f python.done ]; then
  pip install -q --no-deps -r "$HERE/requirements.txt"
  pip install -q --no-deps "$FFI"
  touch python.done
fi

step "Runtime for the browser"
# Error messages in the libraries contain source file names. Without this they
# would show the folder names of the computer that built them.
EMCC="emcc -ffile-prefix-map=$TVM=/tvm -ffile-prefix-map=$MLC=/mlc-llm"
make -s -C "$MLC/web" EMCC="$EMCC" dist/wasm/mlc_wasm_runtime.bc
make -s -C "$TVM/web" EMCC="$EMCC" dist/wasm/wasm_runtime.bc dist/wasm/tvmjs_support.bc dist/wasm/webgpu_runtime.bc

step "Compiler (the long step)"
[ -f "$TVM/build/build.ninja" ] || cmake -S "$TVM" -B "$TVM/build" -G Ninja -DCMAKE_BUILD_TYPE=Release \
  -DTVM_TIRX_USE_LLVM="llvm-config --ignore-libllvm --link-static" -DTVM_HIDE_PRIVATE_SYMBOLS=ON \
  -DTVM_USE_GTEST=OFF > "$OUT/cmake.log" 2>&1
ninja -C "$TVM/build" -j "$JOBS" > "$OUT/ninja.log" 2>&1 || { tail -30 "$OUT/ninja.log"; exit 1; }

export TVM_HOME=$TVM MLC_LLM_SOURCE_DIR=$MLC
export TVM_LIBRARY_PATH=$TVM/build/lib TVM_TIRX_LIBRARY_PATH=$TVM/build/lib
export PYTHONPATH=$TIRX/python:$TVM/python:$MLC/python
export SKIP_LOADING_MLCLLM_SO=1 TVM_NUM_THREADS=4 BINARYEN_CORES=2

# TVM prints an error about "neoverse" here, which is about ARM computers and
# does no harm.
#
# Without a working JIT, TVM does not fold constants. It says nothing about it,
# and the library gets an extra GPU program.
python - << 'PY'
from tvm import relax

builder = relax.BlockBuilder()
with builder.function("main", []):
    with builder.dataflow():
        out = builder.emit_output(builder.emit(relax.op.zeros((), "float16")))
    builder.emit_func_output(out)
folded = str(relax.transform.FoldConstant()(builder.finalize()))
assert "zeros" not in folded, "TVM does not fold constants: is apache-tvm-ffi-orcjit installed?"
PY

for entry in "${MODELS[@]}"; do
  read -r name revision config_sha256 <<< "$entry"
  step "$name"
  download "https://huggingface.co/mlc-ai/$name-q4f16_1-MLC/resolve/$revision/mlc-chat-config.json" "$OUT/$name.json" "$config_sha256"
  file=$OUT/$name-q4f16_1_cs1k-webgpu-$LIB_BUILD.wasm
  python "$HERE/compile.py" "$OUT/$name.json" --quantization q4f16_1 --device webgpu \
    --overrides prefill_chunk_size=1024 --output "$file" > "$OUT/$name.log" 2>&1 || { tail -30 "$OUT/$name.log"; exit 1; }
  if grep -qF "$WORK" "$file"; then
    echo "$file contains the name of a folder on this computer" >&2
    exit 1
  fi
done

step "Licenses"
bash "$HERE/notices.sh" "$TVM" "$MLC" "$WORK/emsdk/upstream/emscripten" > "$OUT/MODEL_LIBRARY_NOTICES.txt"

step "Done"
cd "$OUT"
sha256sum -- *-"$LIB_BUILD".wasm MODEL_LIBRARY_NOTICES.txt
