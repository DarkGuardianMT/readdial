#!/bin/bash
# Writes public/THIRD_PARTY_NOTICES.txt: the licenses of the npm packages in the
# extension, and of the two programs embedded in WebLLM. Run it on Linux or WSL,
# after `npm ci` and scripts/model-libs/build.sh (it uses that script's
# micromamba). It downloads about 1 GB. When to run it: docs/model-libraries.md.

set -euo pipefail

HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
REPO=$(cd "$HERE/../.." && pwd)
WORK=${NOTICES_DIR:-$HOME/readdial-notices}
MICROMAMBA=${MODEL_LIBS_DIR:-$HOME/readdial-model-libs}/micromamba

# The sources of @mlc-ai/web-tokenizers 0.1.6 and @mlc-ai/web-xgrammar 0.1.27.
TOKENIZERS=db3f72cf0777ad019f8ca5c60a868fd1500c47f8
XGRAMMAR=ace2321a29471130f3f64fb1882741a5547c6f36
# The compiler that built the tokenizer: its commit is in the file.
RUST=1.86.0

mkdir -p "$WORK"
cd "$WORK"
export MAMBA_ROOT_PREFIX=$WORK/mamba CARGO_HOME=$WORK/cargo

checkout() { # repository, revision, folder
  [ -d "$3/.git" ] || git init -q "$3"
  git -C "$3" fetch -q --depth 1 "https://github.com/$1" "$2"
  git -C "$3" checkout -q FETCH_HEAD
  git -C "$3" submodule update -q --init --depth 1
}
checkout mlc-ai/tokenizers-cpp "$TOKENIZERS" tokenizers-cpp
checkout mlc-ai/xgrammar "$XGRAMMAR" xgrammar

RUST_ENV=$MAMBA_ROOT_PREFIX/envs/rust-$RUST
[ -d "$RUST_ENV" ] || "$MICROMAMBA" create -y -q -n "rust-$RUST" --override-channels -c conda-forge "rust=$RUST"
export PATH=$RUST_ENV/bin:$PATH

# MLC did not publish its Cargo.lock. This one has the versions whose names are
# in the file (compose.py checks that) and, for the rest, versions that fit.
cd tokenizers-cpp/rust
cp "$HERE/tokenizers-Cargo.lock" Cargo.lock
rm -rf "$WORK/vendor"
cargo vendor -q --locked --versioned-dirs "$WORK/vendor" > /dev/null
cargo tree --locked -e normal,no-proc-macro --target wasm32-unknown-emscripten --prefix none --format '{p}' |
  sed 's/ (\*)$//' | grep -v '^tokenizers-c ' | sort -u > "$WORK/crates.txt"

python3 -I "$HERE/compose.py" "$REPO/node_modules" "$WORK" "$RUST_ENV/share/doc/rust" > "$WORK/THIRD_PARTY_NOTICES.txt"
cp "$WORK/THIRD_PARTY_NOTICES.txt" "$REPO/public/THIRD_PARTY_NOTICES.txt"
