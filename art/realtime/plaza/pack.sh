#!/usr/bin/env bash
# Encode the Blender outputs in ./build for the web, in two tiers (desktop / phone):
#  - baked maps (stall atlas, lettering sheet, props atlas) and impostor cards: KTX2/Basis ETC1S
#    (desktop full size at the top quality level, phone at half size), plus WebP/AVIF fallbacks.
#    UASTC + zstd was tried for desktop: 3-8x bigger (3.5 MB for the props atlas alone);
#  - photographic layers (plate, ground, far views): AVIF and WebP;
#  - GLBs through gltfpack (quantised + meshopt; UVs kept as floats).
# Needs KTX-Software's `ktx` (art/realtime/tools, see the report) and cwebp, ffmpeg.
#   art/realtime/plaza/pack.sh
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
KTX="${KTX:-$HERE/../tools/bin/ktx}"
export DYLD_LIBRARY_PATH="$HERE/../tools/lib${DYLD_LIBRARY_PATH:+:$DYLD_LIBRARY_PATH}"
cd "$HERE/build"

webp() { cwebp -quiet -q "$3" -m 6 -sharp_yuv -alpha_q 90 ${4:+-resize $4 0} "$1" -o "$2"; }
avif() { # full-range BT.709 + sRGB transfer tags, so browsers decode the colours unchanged
  ffmpeg -loglevel error -y -i "$1" -vf "${4:+scale=$4:-2:flags=lanczos,}scale=out_color_matrix=bt709:out_range=full,format=yuv444p" \
    -c:v libaom-av1 -crf "$3" -cpu-used 4 -still-picture 1 \
    -colorspace bt709 -color_primaries bt709 -color_trc iec61966-2-1 -color_range pc "$2"
}
width() { ffprobe -v error -select_streams v:0 -show_entries stream=width -of csv=p=0 "$1"; }
ktx_desk() { "$KTX" create --assign-tf srgb --assign-primaries bt709 --format "$3" --encode basis-lz --clevel 4 --qlevel 255 --generate-mipmap "$1" "$2"; }
ktx_phone() { "$KTX" create --assign-tf srgb --assign-primaries bt709 --format "$3" --encode basis-lz --clevel 4 --qlevel 200 --scale 0.5 --generate-mipmap "$1" "$2"; }
half() { echo $(( $(width "$1") / 2 )); }

# photographic layers
for l in desktop mobile; do
  webp "plate.$l.png" "plate.$l.webp" 80
  avif "plate.$l.png" "plate.$l.avif" 30
done
for g in plaza ring; do
  avif "ground.$g.png" "ground.$g.desktop.avif" 30
  avif "ground.$g.png" "ground.$g.phone.avif" 32 "$(half "ground.$g.png")"
  webp "ground.$g.png" "ground.$g.desktop.webp" 80
  webp "ground.$g.png" "ground.$g.phone.webp" 80 "$(half "ground.$g.png")"
done
for f in far.?.png; do
  k="${f#far.}"; k="${k%.png}"
  avif "$f" "far.$k.desktop.avif" 32
  avif "$f" "far.$k.phone.avif" 34 "$(half "$f")"
  webp "$f" "far.$k.desktop.webp" 78
  webp "$f" "far.$k.phone.webp" 78 "$(half "$f")"
done
# baked maps: KTX2 + fallbacks
for m in atlas sheet props ring pond; do
  src="$(eza -1 $m.*.png 2>/dev/null | rg "^$m\.[0-9]+\.png$" | tail -1 || true)"
  [ -n "$src" ] || continue
  ktx_desk "$src" "$m.desktop.ktx2" R8G8B8_SRGB
  ktx_phone "$src" "$m.phone.ktx2" R8G8B8_SRGB
  webp "$src" "$m.desktop.webp" 82
  webp "$src" "$m.phone.webp" 80 "$(half "$src")"
  avif "$src" "$m.desktop.avif" 28
  avif "$src" "$m.phone.avif" 30 "$(half "$src")"
done
# impostor cards (RGBA): KTX2 ETC1S both tiers, WebP fallback (alpha)
for f in imp.?.png imp.??.png; do
  [ -e "$f" ] || continue
  k="${f#imp.}"; k="${k%.png}"
  "$KTX" create --assign-tf srgb --assign-primaries bt709 --format R8G8B8A8_SRGB --encode basis-lz --clevel 4 --qlevel 192 --generate-mipmap "$f" "imp.$k.desktop.ktx2"
  "$KTX" create --assign-tf srgb --assign-primaries bt709 --format R8G8B8A8_SRGB --encode basis-lz --clevel 4 --qlevel 192 --scale 0.5 --generate-mipmap "$f" "imp.$k.phone.ktx2"
  webp "$f" "imp.$k.desktop.webp" 82
  webp "$f" "imp.$k.phone.webp" 80 "$(half "$f")"
done
# the far views' depth grids at half density for the phone (outer samples stay on the edges)
python3 - <<'PY'
import array, json
meta = json.load(open("camera.json"))
for v in meta["far"]["views"]:
    nx, ny = v["grid"]
    a = array.array("H"); a.frombytes(open(f"far.{v['k']}.bin", "rb").read())
    out = array.array("H", (a[j * nx + i] for j in range(0, ny, 2) for i in range(0, nx, 2)))
    open(f"far.{v['k']}.phone.bin", "wb").write(out.tobytes())
PY
npx --yes gltfpack -i stalls.raw.glb -o stalls.glb -cc -kn -ke -kv -vtf >/dev/null   # noren stay apart (sway)
npx --yes gltfpack -i props.raw.glb -o props.glb -cc -kv -vtf -si 0.3 >/dev/null   # one merged mesh; the scanned rocks simplified (-si)
[ -e ring.raw.glb ] && npx --yes gltfpack -i ring.raw.glb -o ring.glb -cc -kv -vtf >/dev/null
[ -e pond.raw.glb ] && npx --yes gltfpack -i pond.raw.glb -o pond.glb -cc -kv -vtf >/dev/null
if [ -e pondenv.png ]; then   # the pond's reflection cube (3 x 2 atlas): photographic, AVIF/WebP
  avif pondenv.png pondenv.desktop.avif 30; avif pondenv.png pondenv.phone.avif 32
  webp pondenv.png pondenv.desktop.webp 82; webp pondenv.png pondenv.phone.webp 80
fi
eza -l --no-user --no-time --sort=name -- *.ktx2 *.avif *.webp *.bin *.glb | rg -v "raw"
