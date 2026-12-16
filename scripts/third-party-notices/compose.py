"""Prints THIRD_PARTY_NOTICES.txt. Called by build.sh.

Usage: compose.py <node_modules> <work folder> <Rust's documentation folder>
"""

import base64
import html
import json
import re
import sys
from pathlib import Path

NODE, WORK, RUST_DOC = map(Path, sys.argv[1:4])
LINE = "=" * 78

# In the extension's JavaScript. Found by listing the modules of each bundle.
NPM = [
    "react",
    "react-dom",
    "scheduler",
    "@mozilla/readability",
    "@mlc-ai/web-llm",
    "@mlc-ai/web-runtime",
    "@mlc-ai/web-tokenizers",
    "@mlc-ai/web-xgrammar",
    "loglevel",
    "tslib",
    "@wxt-dev/browser",
    "@wxt-dev/storage",
    "superlock",
]
# The parts of Rust's standard library that are used on this platform.
STD_PARTS = ["cfg-if", "compiler_builtins", "gimli", "hashbrown", "libc", "rustc-demangle"]


def read(path: Path) -> str:
    text = path.read_text(encoding="utf-8-sig", errors="strict").replace("\r\n", "\n").replace("\f", "\n")
    return "\n".join(line.rstrip() for line in text.split("\n")).strip("\n")


def first(folder: Path, *names: str) -> Path:
    for name in names:
        if (folder / name).is_file():
            return folder / name
    raise SystemExit(f"No license file in {folder}")


def head(path: Path, end: str) -> str:
    """The comment at the top of a source file, without the comment marks."""
    text = read(path).split(end, 1)[0]
    return "\n".join(re.sub(r"^(/\*+| \*/?|//) ?", "", line) for line in text.split("\n")).strip("\n")


def check_embedded(crates: dict[str, str]) -> set[str]:
    """Compares the crates named in WebLLM's embedded tokenizer with our list."""
    source = (NODE / "@mlc-ai/web-llm/lib/index.js").read_text(encoding="utf-8")
    programs = [base64.b64decode(m) for m in re.findall(r"base64,(AGFzbQ[A-Za-z0-9+/=]{1000,})", source)]
    if len(programs) != 2:
        raise SystemExit(f"Expected 2 embedded programs in WebLLM, found {len(programs)}: look at what is new.")
    found = set()
    for program in programs:
        for name, version in re.findall(rb"registry/src/[^/]+/([A-Za-z0-9_-]+?)-(\d+\.\d+\.\d+)/", program):
            found.add((name.decode(), version.decode()))
    if not found:
        raise SystemExit("No crate names in the embedded tokenizer: check its contents by hand.")
    wrong = [f"{name} {version}" for name, version in sorted(found) if version not in crates.get(name, "").split()]
    if wrong:
        raise SystemExit(f"Not in tokenizers-Cargo.lock, or another version: {', '.join(wrong)}")
    return {name for name, _ in found}


groups: dict[str, list[str]] = {}  # license text -> what it is for


def add(name: str, text: str) -> None:
    groups.setdefault(text, []).append(name)


apache: list[str] = []
crates: dict[str, str] = {}
for line in read(WORK / "crates.txt").split("\n"):
    name, version = line.split()[:2]
    crates[name] = f"{crates.get(name, '')} {version.removeprefix('v')}".strip()
recorded = check_embedded(crates)

# --- npm packages
npm_lines = []
for name in NPM:
    folder = NODE / name
    package = json.loads((folder / "package.json").read_text(encoding="utf-8"))
    label = f"{name} {package['version']}"
    npm_lines.append(f"  {label} ({package['license']})")
    if package["license"] == "Apache-2.0":
        apache.append(label)
    else:
        add(label, read(first(folder, "LICENSE", "LICENSE.md", "LICENSE-MIT", "LICENSE.txt")))
# Helpers that the build tools add. No versions: they change with every update.
add("WXT", read(NODE / "@wxt-dev/browser/LICENSE"))  # the same repository
add("Rolldown", read(NODE / "rolldown/LICENSE"))
vite = read(NODE / "vite/LICENSE.md")
add("Vite", vite[vite.index("MIT License") : vite.index("# Licenses of bundled")].strip("\n"))

# --- the tokenizer's crates: MIT where there is a choice
crate_lines = []
for name, versions in crates.items():
    for version in versions.split():
        folder = WORK / "vendor" / f"{name}-{version}"
        label = f"{name} {version}" if name in recorded else name
        manifest = (folder / "Cargo.toml").read_text(encoding="utf-8")
        license_id = re.search(r'^license = "(.*)"', manifest, re.M).group(1)
        crate_lines.append(f"  {label} ({license_id})")
        if "MIT" in license_id:
            add(label, read(first(folder, "LICENSE-MIT", "LICENSE.md", "LICENSE")))
        elif "Apache-2.0" in license_id:
            apache.append(label)
        else:
            raise SystemExit(f"{label}: no rule for {license_id}")
add("Oniguruma (in onig_sys)", read(next((WORK / "vendor").glob("onig_sys-*/oniguruma/COPYING"))))

# --- Rust's standard library
page = (RUST_DOC / "COPYRIGHT-library.html").read_text(encoding="utf-8")


def plain(fragment: str) -> str:
    text = html.unescape(re.sub(r"<[^>]+>", "", fragment))
    return re.sub(r"\n{3,}", "\n\n", "\n".join(line.strip() for line in text.split("\n"))).strip("\n")


in_tree = page[page.index('<h2 id="in-tree-files">') : page.index('<h2 id="out-of-tree-dependencies">')]
std_text = [plain(in_tree.split("</h2>", 1)[1])]
for part in STD_PARTS:
    match = re.search(rf"<h3>[^<]*? {re.escape(part)}-\d[^<]*</h3>(.*?)(?=<h3>|</body>)", page, re.S)
    if not match:
        raise SystemExit(f"{part} is not in Rust's list")
    std_text.append(f"--- {part}\n\n{plain(match.group(1))}")
std_text.append("--- Unicode-3.0\n\n" + read(RUST_DOC / "licenses/Unicode-3.0.txt"))
std_text.append("--- MIT\n\n" + read(RUST_DOC / "licenses/MIT.txt"))

# --- C++ in the two programs
PIECE = WORK / "tokenizers-cpp/sentencepiece"
MSGPACK = WORK / "tokenizers-cpp/msgpack"
apache += ["tokenizers-cpp", "SentencePiece", "Abseil (in SentencePiece)", "XGrammar", "DLPack", "openai-node (types in WebLLM)"]
add("Darts-clone (in SentencePiece)", read(PIECE / "third_party/darts_clone/LICENSE"))
add("esaxx (in SentencePiece)", read(PIECE / "third_party/esaxx/LICENSE"))
add("Protocol Buffers (in SentencePiece)", read(PIECE / "third_party/protobuf-lite/LICENSE"))
add("PicoJSON (in XGrammar)", head(WORK / "xgrammar/3rdparty/picojson/picojson.h", "#pragma once"))
add("MessagePack for C++ and Boost", read(MSGPACK / "COPYING") + "\n\n" + read(MSGPACK / "LICENSE_1_0.txt"))

# --- the page
crate_list = "\n".join(sorted(crate_lines))
apache_license = read(WORK / "xgrammar/LICENSE")
print(f"""Third-party software in ReadDial
================================

ReadDial itself is under the MIT License: https://github.com/DarkGuardianMT/readdial
This file is about the software of others in its JavaScript. The files in
model-libs/ have their own: MODEL_LIBRARY_NOTICES.txt.

npm packages
------------

{chr(10).join(npm_lines)}
  and small helpers of the build tools WXT, Vite and Rolldown (MIT)

Programs embedded in WebLLM
---------------------------

XGrammar (Apache-2.0), with PicoJSON (BSD-2-Clause) and DLPack (Apache-2.0).

tokenizers-cpp (Apache-2.0), with SentencePiece (Apache-2.0), Abseil
(Apache-2.0), Darts-clone (BSD-3-Clause), esaxx (MIT), Protocol Buffers
(BSD-3-Clause), MessagePack for C++ and Boost (BSL-1.0), Oniguruma
(BSD-2-Clause), Rust's standard library (MIT OR Apache-2.0) and these Rust
packages. A version is given where the program itself names it; its authors did
not publish the full list.

{crate_list}

Both also have parts of Emscripten, musl libc, libc++, libc++abi, compiler-rt
and dlmalloc in them. Their licenses are in MODEL_LIBRARY_NOTICES.txt.

Where a package offers a choice that includes the MIT License, ReadDial uses it
under that license.""")


def section(names: list[str], text: str) -> None:
    print(f"\n{LINE}\n" + "\n".join(names) + f"\n{LINE}\n\n{text}")


notices = "\n\n---\n\n".join(
    [
        "Notice of XGrammar\n\n" + read(WORK / "xgrammar/NOTICE"),
        "Notice of @mlc-ai/web-runtime, which is part of Apache TVM\n\n"
        "Apache TVM\nCopyright 2019-2023 The Apache Software Foundation\n\n"
        "This product includes software developed at\n"
        "The Apache Software Foundation (http://www.apache.org/).",
        "openai-node: Copyright 2024 OpenAI",
    ]
)
section(["Apache License 2.0", ""] + [f"  {name}" for name in apache], notices + "\n\n---\n\n" + apache_license)
for text, names in groups.items():
    section(list(dict.fromkeys(names)), text)
section([f"Rust's standard library and what it uses"], "\n\n".join(std_text))
