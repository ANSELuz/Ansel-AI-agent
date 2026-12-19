#!/usr/bin/env bash
# Grafika aktivlarini yuklab olish (CC0 — Poly Haven; Xbot — three.js namunalari).
# Teksturalar 512px ga kichraytiriladi (APK hajmi va WebGL xotirasi uchun). Kerak: ImageMagick (convert).
# Ishlatish: bash tools/fetch-assets.sh
set -euo pipefail
DIR="$(cd "$(dirname "$0")/.." && pwd)/src/assets"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
mkdir -p "$DIR"
PH_TEX="https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k"
UA="Mozilla/5.0"
for id in asphalt_02 beige_wall_001 red_brick corrugated_iron rusty_metal_02 sand_01 rock_08 concrete_wall_008; do
  for kind in diff_1k:diff nor_gl_1k:nor rough_1k:rough; do
    src="${kind%%:*}"; dst="${kind##*:}"
    curl -fsSL -A "$UA" "$PH_TEX/$id/${id}_${src}.jpg" -o "$TMP/${id}_${dst}.jpg"
    convert "$TMP/${id}_${dst}.jpg" -resize 512x512 -strip -sampling-factor 4:2:0 -quality 82 "$DIR/${id}_${dst}.jpg"
  done
done
curl -fsSL "https://raw.githubusercontent.com/mrdoob/three.js/r187/examples/models/gltf/Xbot.glb" -o "$DIR/Xbot.glb"
echo "OK: $(ls "$DIR" | wc -l) files, $(du -sh "$DIR" | cut -f1)"
