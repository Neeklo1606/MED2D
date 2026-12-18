#!/usr/bin/env bash
# Все базы assets/looks/base/{g}_{view}_{coat|nocoat}.jpg -> 6 цветов в assets/looks/raw, затем сборка WebP.
set -euo pipefail
cd "$(dirname "$0")/../.."
for f in assets/looks/base/*.jpg; do
  k=$(basename "$f" .jpg); prefix=${k%_*}; flag=$([[ $k == *_coat ]] && echo --coat || true)
  node tools/looks/recolor.mjs "$f" assets/looks/raw "$prefix" $flag
  # верх и брюки разных цветов (в git не хранятся: пересобираются из базы)
  node tools/looks/recolor.mjs "$f" assets/looks/raw "$prefix" $flag --mix
done
node tools/looks/build.mjs
