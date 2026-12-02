"""Encode the journey frames (PNG from the tower) to the frame contract and write the manifest.

    python3 art/blender/pack_journey.py <png-root> <public-dir> [--q 60] [--speed 6]

<png-root>/{phone,desktop}/NNNN.png and <png-root>/cameras.{phone,desktop}.json  ->
<public-dir>/{phone,desktop}/NNNN.avif, <public-dir>/manifest.json and the cameras files.
The frame contract (Task 4c brief): manifest.json =
  {"version":1, "phone": {"width","height","count","poster","keyStride"}, "desktop": {...},
   "handoff": {"phone": {"position","quaternion","fov"}, "desktop": {...}}}
The hand-off cameras are the last frame of each cameras file (exactly the real-time camera.json).
Encoding is plain CPU work with avifenc (libavif): run it when no Playwright suite is running.
"""
import json
import os
import shutil
import struct
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor

src, dst = sys.argv[1], sys.argv[2]
args = sys.argv[3:]
opt = {args[i].lstrip("-"): args[i + 1] for i in range(0, len(args) - 1, 2)}
Q = int(opt.get("q", "60"))
SPEED = int(opt.get("speed", "6"))
POSTER_MAX = 60 * 1024


def png_size(path):
    with open(path, "rb") as f:
        head = f.read(24)
    return struct.unpack(">II", head[16:24])


def encode(png, avif, q):
    subprocess.run(["avifenc", "-q", str(q), "-s", str(SPEED), "-y", "420", "-j", "2",
                    "--cicp", "1/13/1", "--range", "full", png, avif],
                   check=True, capture_output=True)
    return os.path.getsize(avif)


manifest = {"version": 1, "handoff": {}}
report = {}
for fmt in ("phone", "desktop"):
    sdir = os.path.join(src, fmt)
    if not os.path.isdir(sdir):
        continue
    frames = sorted(f for f in os.listdir(sdir) if f.endswith(".png"))
    ddir = os.path.join(dst, fmt)
    os.makedirs(ddir, exist_ok=True)
    jobs = [(os.path.join(sdir, f), os.path.join(ddir, f.replace(".png", ".avif"))) for f in frames]
    with ThreadPoolExecutor(max_workers=4) as ex:
        sizes = list(ex.map(lambda j: encode(j[0], j[1], Q), jobs))
    # the poster is the LCP: lower its quality until it fits the budget
    pq = Q
    while sizes[0] > POSTER_MAX and pq > 20:
        pq -= 5
        sizes[0] = encode(jobs[0][0], jobs[0][1], pq)
    w, h = png_size(jobs[0][0])
    manifest[fmt] = {"width": w, "height": h, "count": len(frames), "poster": f"{fmt}/0000.avif", "keyStride": 8}
    cams = json.load(open(os.path.join(src, f"cameras.{fmt}.json")))
    if cams["count"] != len(frames):
        raise SystemExit(f"{fmt}: {len(frames)} frames but {cams['count']} cameras")
    manifest["handoff"][fmt] = cams["frames"][-1]
    shutil.copy(os.path.join(src, f"cameras.{fmt}.json"), os.path.join(dst, f"cameras.{fmt}.json"))
    report[fmt] = dict(frames=len(frames), size=f"{w}x{h}", total_kb=round(sum(sizes) / 1024),
                       mean_kb=round(sum(sizes) / len(sizes) / 1024, 1), max_kb=round(max(sizes) / 1024, 1),
                       poster_kb=round(sizes[0] / 1024, 1), poster_q=pq, q=Q)
json.dump(manifest, open(os.path.join(dst, "manifest.json"), "w"), indent=1)
print(json.dumps(report, indent=1))
