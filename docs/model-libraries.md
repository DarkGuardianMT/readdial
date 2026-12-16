# The model libraries

A local model has two parts:

- **The weights** (1 to 2.4 GB): what the model has learned. The reader's
  browser downloads them from Hugging Face.
- **The model library** (about 7 MB, a `.wasm` file): the program that runs the
  weights on the graphics card. The Chrome Web Store does not allow programs to
  be loaded from the network, so it ships inside the extension.

## Why we compile them ourselves

The WebLLM team publishes ready-made libraries in
[binary-mlc-llm-libs](https://github.com/mlc-ai/binary-mlc-llm-libs), but that
repository states no license, so it is not clear that others may redistribute
them ([question, open since September 2026](https://github.com/mlc-ai/binary-mlc-llm-libs/issues/166)).
The code they are compiled from is open source: Apache TVM and MLC LLM, both
Apache 2.0. We compile that code without changes.

The licenses of everything that ends up in the files are in
[`public/MODEL_LIBRARY_NOTICES.txt`](../public/MODEL_LIBRARY_NOTICES.txt), which
ships with the extension.

## How to build them

On Linux, or on Windows in WSL:

```sh
bash scripts/model-libs/build.sh
```

It needs no root rights, about 10 GB of disk space and most of an hour; nearly
all of that is compiling TVM once. Everything goes into
`~/readdial-model-libs`, the result into `out/` there. At the end it prints
the SHA-256 of each file. They should be the ones in `src/lib/local/models.ts`:
a second build in an empty folder gave exactly the same files.

The source revisions, tool versions and options are the ones the WebLLM team
wrote down for its own files:
[pull request 168](https://github.com/mlc-ai/binary-mlc-llm-libs/pull/168) and
[build-manifest.json](https://github.com/mlc-ai/binary-mlc-llm-libs/blob/146ed9cd4b4062e967b017fd2291f7106b50599f/web-llm-models/v0_2_86/build-manifest.json).

## Compared with the ready-made files

- All GPU programs are identical (154 for Qwen3.5 2B, 156 for 4B), and so are
  the model settings and the functions the files import and export.
- Built under the same folder name, the files differ in about 100 of their 2,600
  functions, by about 90 bytes in total. We do not know why; the WebLLM team
  built theirs on a Mac.
- One run of the evaluation with Qwen3.5 4B (2026-12-16) showed no sign that
  ours is worse: 7 of 23 paragraphs with a serious change of meaning against 8,
  and 23 tokens per second against 23 to 26 in five earlier runs. Qwen3.5 2B was
  only tried by hand.

## Changing them

With a new WebLLM version, look up which library version it loads and the
source revisions of that version. Then:

1. Update the revisions in `build.sh` and raise `LIB_BUILD`, so the files get new
   names. WebLLM caches a library by its address: with the same name, readers
   would keep the old one.
2. Run `build.sh`, and copy `MODEL_LIBRARY_NOTICES.txt` to `public/`. If other
   code is linked in, update `notices.sh` first.
3. Put the new names and SHA-256 in `src/lib/local/models.ts`, and the new
   release tag in `scripts/fetch-model-libs.ts`.
4. Copy the `.wasm` files to `public/model-libs/`, try both models in Chrome and
   run the evaluation.
5. Update the licenses of the other code (below).
6. Publish a GitHub release with that tag and attach the `.wasm` files, **before**
   pushing the code: `npm run build` downloads them from there.

## The licenses of the other code

[`public/THIRD_PARTY_NOTICES.txt`](../public/THIRD_PARTY_NOTICES.txt) has the
licenses of the npm packages in the extension, and of two programs that are
embedded in WebLLM: a tokenizer and XGrammar. A test fails when a package that
ships has another version than the file says. Then run, on Linux or in WSL:

```sh
bash scripts/third-party-notices/build.sh
```

A package that is new in the extension also has to be added to `NPM` in
`compose.py`.

The authors of the tokenizer did not publish which Rust packages are in it
([question](https://github.com/mlc-ai/web-llm/issues/869)). The program itself
names 23 of them with their versions, and its compiler. The rest of the list
follows from the source code and those versions. So the list of packages should
be complete, but the versions of the others are not known; the file leaves them
out. `compose.py` stops when the program names a package that is not in the list.
