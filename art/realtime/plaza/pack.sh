#!/usr/bin/env bash
# Encode the Blender outputs in ./build for the web: plates and the stall atlas as WebP and AVIF
# (desktop / phone tiers), the GLB through gltfpack (quantised + meshopt). Then print the sizes.
#   art/realtime/plaza/pack.sh [atlas-png]   (default: the largest build/atlas.*.png)
set -euo pipefail
cd "$(dirname "$0")/build"
ATLAS="${1:-$(eza -1 atlas.*.png | sort -t. -k2 -n | tail -1)}"
SIZE=$(echo "$ATLAS" | rg -o '[0-9]+')

webp() { cwebp -quiet -q "$3" -m 6 -sharp_yuv ${4:+-resize $4 $4} "$1" -o "$2"; }
avif() { # full-range BT.709 + sRGB transfer tags, so browsers decode the colours unchanged
  ffmpeg -loglevel error -y -i "$1" -vf "${4:+scale=$4:$4:flags=lanczos,}scale=out_color_matrix=bt709:out_range=full,format=yuv444p" \
    -c:v libaom-av1 -crf "$3" -cpu-used 4 -still-picture 1 \
    -colorspace bt709 -color_primaries bt709 -color_trc iec61966-2-1 -color_range pc "$2"
}

for l in desktop mobile; do
  webp "plate.$l.png" "plate.$l.webp" 80
  avif "plate.$l.png" "plate.$l.avif" 30
done
DESK=$(( SIZE > 4096 ? 4096 : SIZE ))
PHONE=$(( SIZE / 2 > 2048 ? 2048 : SIZE / 2 ))
webp "$ATLAS" atlas.desktop.webp 82 $([ "$DESK" != "$SIZE" ] && echo "$DESK")
webp "$ATLAS" atlas.phone.webp 80 "$PHONE"
avif "$ATLAS" atlas.desktop.avif 28 $([ "$DESK" != "$SIZE" ] && echo "$DESK")
avif "$ATLAS" atlas.phone.avif 30 "$PHONE"
SHEET="$(eza -1 sheet.*.png | tail -1)"
SW=$(echo "$SHEET" | rg -o '[0-9]+')
webp "$SHEET" sheet.desktop.webp 85
cwebp -quiet -q 82 -m 6 -sharp_yuv -resize $((SW / 2)) 0 "$SHEET" -o sheet.phone.webp
avif "$SHEET" sheet.desktop.avif 26
ffmpeg -loglevel error -y -i "$SHEET" -vf "scale=iw/2:ih/2:flags=lanczos,scale=out_color_matrix=bt709:out_range=full,format=yuv444p" \
  -c:v libaom-av1 -crf 28 -cpu-used 4 -still-picture 1 -colorspace bt709 -color_primaries bt709 \
  -color_trc iec61966-2-1 -color_range pc sheet.phone.avif
npx --yes gltfpack -i stalls.raw.glb -o stalls.glb -cc -kn -ke -kv -vtf >/dev/null
eza -l --no-user --no-time plate.* atlas.* sheet.* depth.* stalls*.glb
