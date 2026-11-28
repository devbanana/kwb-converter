#!/usr/bin/env bash
# Build liblouis to a single-file ES module (WebAssembly + tables embedded)
# for use in both the browser and Node.
#
# Output: vendor/liblouis/liblouis.js  (committed, so the site needs no build)
# Needs: Docker. Run from anywhere:  scripts/build-liblouis.sh
# The emsdk image is x86-only; on Apple Silicon it runs under emulation and
# takes roughly 15-20 minutes.
#
# STACK_SIZE: liblouis keeps large buffers on the stack while compiling nested
# table includes; emscripten's 64 KB default overflows and crashes.
#
# Version 3.29.0 is pinned on purpose: the verified expected outputs were
# produced with it. Changing it can change back-translation results.
set -euo pipefail

LOUIS_VERSION=3.29.0
EMSDK_IMAGE=emscripten/emsdk:3.1.74

# Only the tables needed for EBAE and UEB grade 2 (their full include chain).
TABLES="en-us-g2.ctb en-ueb-g2.ctb en-us-g1.ctb en-ueb-g1.ctb en-ueb-math.ctb
en-chardefs.cti en-ueb-chardefs.uti en-us-compbrl.uti en-us-emphasis.uti
braille-patterns.cti latinLetterDef6Dots.uti latinUppercaseComp6.uti
litdigits6Dots.uti loweredDigits6Dots.uti spaces.uti text_nabcc.dis"

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

curl -sSL -o "$WORK/src.tgz" \
  "https://github.com/liblouis/liblouis/releases/download/v${LOUIS_VERSION}/liblouis-${LOUIS_VERSION}.tar.gz"
tar xzf "$WORK/src.tgz" -C "$WORK"
mkdir -p "$ROOT/vendor/liblouis"

EMBEDS=""
for t in $TABLES; do
  EMBEDS="$EMBEDS --embed-file tables/$t@/liblouis/tables/$t"
done

docker run --rm -v "$WORK/liblouis-${LOUIS_VERSION}:/src" -v "$ROOT/vendor/liblouis:/out" \
  -w /src "$EMSDK_IMAGE" bash -euc "
    emconfigure ./configure --disable-shared --enable-static >/dev/null
    emmake make -C gnulib >/dev/null
    emmake make -C liblouis >/dev/null
    emcc -O2 liblouis/.libs/liblouis.a -o /out/liblouis.js \
      -sMODULARIZE=1 -sEXPORT_ES6=1 -sEXPORT_NAME=createLiblouis \
      -sSINGLE_FILE=1 -sENVIRONMENT=web,node -sALLOW_MEMORY_GROWTH=1 \
      -sSTACK_SIZE=4MB \
      -sEXPORTED_FUNCTIONS=_lou_backTranslateString,_lou_setDataPath,_lou_version,_lou_free,_malloc,_free \
      -sEXPORTED_RUNTIME_METHODS=ccall,UTF8ToString,HEAPU16,HEAP32 \
      $EMBEDS
  "

cp "$WORK/liblouis-${LOUIS_VERSION}/COPYING.LESSER" "$ROOT/vendor/liblouis/COPYING.LESSER"
echo "Built liblouis ${LOUIS_VERSION} -> vendor/liblouis/liblouis.js ($(du -h "$ROOT/vendor/liblouis/liblouis.js" | cut -f1))"
