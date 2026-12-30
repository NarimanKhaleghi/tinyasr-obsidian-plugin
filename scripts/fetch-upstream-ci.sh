#!/usr/bin/env bash
# Fetches ONLY the upstream files CI needs (≈ 80 MB) at the pinned commit into the given directory, as a real git
# checkout so the scripts' commit guard (git rev-parse HEAD) stays honest.
#   bash scripts/fetch-upstream-ci.sh <dir> [pack-id ...]
set -euo pipefail
dir="${1:?directory}"
shift || true
packs=("$@")
if [ ${#packs[@]} -eq 0 ]; then packs=(en-ru-uk); fi
script_dir="$(cd "$(dirname "$0")" && pwd)"
commit=$(node -p "require('${script_dir}/../src/data/pins.json').tinyAsrCommit")
mkdir -p "$dir"
cd "$dir"
[ -d .git ] || git init -q
git remote get-origin origin >/dev/null 2>&1 || git remote add origin https://github.com/dkaraush/tinyasr.git
git fetch --depth 1 --filter=blob:none -q origin "$commit"
git sparse-checkout init --no-cone >/dev/null 2>&1 || true
patterns=(/include/ /Cargo.toml /LICENSE /README.md "/web/*.wasm" /models/silero_vad.onnx.gz /models/tinylid.bin.gz /models/tinypar.tpar.gz)
for p in "${packs[@]}"; do patterns+=("/models/${p}.tzf.gz"); done
git sparse-checkout set --no-cone "${patterns[@]}" >/dev/null
git checkout -q FETCH_HEAD
echo "upstream $(git rev-parse HEAD) in $dir ($(du -sh . | cut -f1))"
