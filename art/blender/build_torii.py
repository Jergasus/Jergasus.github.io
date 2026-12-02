"""Look development for "Dentro del escaparate" §8g: the torii path by day, the
cloud layer and the plaza of stalls. Stills only (Task 4b, part 1).

Headless only (Blender 5.3):

    Blender -b --python art/blender/build_torii.py -- --mode fetch           # Poly Haven assets -> art/blender/assets/
    Blender -b --python art/blender/build_torii.py -- --mode build           # fetch if needed, build -> art/blender/out/torii/torii.blend
    Blender -b --python art/blender/build_torii.py -- --mode render [key=value ...]

Render options:
    shots=01,02,03,04   which stills (01-foot, 02-climb, 03-clouds, 04-plaza)
    sizes=390,1440      390 -> 390x844 portrait, 1440 -> 1440x900 landscape
    pct=100             resolution percentage (25 for a quick check)
    samples=0           0 = the per-shot default
    stills=<dir>        output folder (default <repo>/.playwright-mcp/torii-lookdev)
    sheet=1             write contact-sheet.png of every still found in the folder

Everything is modelled in code (path, stairs, torii, terrain, plaza, stalls,
noren, kawara roofs, lanterns, clouds, distant ranges). Only the materials'
scanned maps and the vegetation come from Poly Haven (CC0), fetched through its
public API into art/blender/assets/ (git-ignored; see MANIFEST.json there).

Axes: Blender metres, Z up. The path starts at the origin and climbs toward +Y;
the plaza sits at the top, on the path's end heading.
"""

import json
import math
import os
import random
import re
import subprocess
import sys
import time
from math import cos, pi, radians, sin

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils import noise as mnoise

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
MODE = argv[argv.index("--mode") + 1] if "--mode" in argv else "build"
A = dict(a.split("=", 1) for a in argv if "=" in a)

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))
ASSETS = os.path.join(HERE, "assets")
OUT = os.path.join(HERE, "out", "torii")
BLEND = os.path.join(OUT, "torii.blend")
MASKS = os.path.join(OUT, "masks")
STILLS = A.get("stills", os.path.join(REPO, ".playwright-mcp", "torii-lookdev"))

# ---------------------------------------------------------------- assets (Poly Haven, CC0)
API = "https://api.polyhaven.com"
UA = "jergasus-portfolio-lookdev"
TEXTURES = {
    "rock_surface": "2k",           # stair and lantern stone
    "grey_stone_path": "2k",        # plaza paving (irregular old stones)
    "japanese_stone_wall": "2k",    # plaza retaining wall
    "forest_leaves_04": "2k",       # forest floor
    "mossy_rock": "2k",             # moss layer
    "japanese_cedar_planks": "2k",  # stall boards
    "black_painted_planks": "2k",   # the dark stall
    "japanese_cedar_bark": "2k",    # hiwada (cedar bark) roofs
    "rough_linen": "2k",            # noren weave
}
MODELS = {"fir_tree_01": "1k", "tree_small_02": "1k", "island_tree_02": "1k", "fern_02": "1k",
          "rock_moss_set_01": "1k"}
FONTS = {  # SIL OFL 1.1
    "NotoSerifJP-Bold.otf": "https://github.com/notofonts/noto-cjk/raw/main/Serif/SubsetOTF/JP/NotoSerifJP-Bold.otf",
    "SchibstedGrotesk.ttf": "https://github.com/google/fonts/raw/main/ofl/schibstedgrotesk/SchibstedGrotesk%5Bwght%5D.ttf",
}
MAPS = {"diff": ["Diffuse"], "nor": ["nor_gl"], "rough": ["Rough", "rough"], "disp": ["Displacement"]}


def curl_json(url):
    out = subprocess.run(["curl", "-sfL", "-A", UA, url], capture_output=True, check=True).stdout
    return json.loads(out)


def curl_file(url, path, size=None):
    if os.path.exists(path) and (size is None or os.path.getsize(path) == size):
        return
    os.makedirs(os.path.dirname(path), exist_ok=True)
    subprocess.run(["curl", "-sfL", "-A", UA, "-o", path + ".part", url], check=True)
    os.replace(path + ".part", path)


def fetch():
    """Download every asset once (curl: Blender's Python may lack CA certificates)."""
    manifest = {}
    for aid, res in TEXTURES.items():
        files, info = curl_json(f"{API}/files/{aid}"), curl_json(f"{API}/info/{aid}")
        entry = dict(type="texture", res=res, authors=sorted(info.get("authors", {})),
                     dimensions_mm=info.get("dimensions"), maps={})
        for role, keys in MAPS.items():
            for k in keys:
                if k in files and res in files[k]:
                    fmt = next(f for f in ("jpg", "png", "exr") if f in files[k][res])
                    meta = files[k][res][fmt]
                    path = os.path.join(ASSETS, "textures", aid, os.path.basename(meta["url"]))
                    curl_file(meta["url"], path, meta["size"])
                    entry["maps"][role] = os.path.relpath(path, ASSETS)
                    break
        manifest[aid] = entry
        print("fetched", aid, sorted(entry["maps"]))
    for aid, res in MODELS.items():
        files, info = curl_json(f"{API}/files/{aid}"), curl_json(f"{API}/info/{aid}")
        blend = files["blend"][res]["blend"]
        base = os.path.join(ASSETS, "models", aid)
        path = os.path.join(base, os.path.basename(blend["url"]))
        curl_file(blend["url"], path, blend["size"])
        for rel, meta in blend.get("include", {}).items():
            curl_file(meta["url"], os.path.join(base, rel), meta["size"])
        manifest[aid] = dict(type="model", res=res, authors=sorted(info.get("authors", {})),
                             blend=os.path.relpath(path, ASSETS), polycount=info.get("polycount"))
        print("fetched", aid)
    for aid, e in manifest.items():
        e.update(source=f"https://polyhaven.com/a/{aid}", license="CC0 1.0 (Poly Haven)")
    for fname, url in FONTS.items():
        path = os.path.join(ASSETS, "fonts", fname)
        curl_file(url, path)
        manifest[fname] = dict(type="font", source=url, license="SIL Open Font License 1.1",
                               file=os.path.relpath(path, ASSETS))
        print("fetched", fname)
    os.makedirs(ASSETS, exist_ok=True)
    with open(os.path.join(ASSETS, "MANIFEST.json"), "w") as fh:
        json.dump(manifest, fh, indent=1)
    return manifest


def manifest():
    path = os.path.join(ASSETS, "MANIFEST.json")
    if not os.path.exists(path) or any(f not in json.load(open(path)) for f in FONTS) or \
            any(t not in json.load(open(path)) for t in TEXTURES):
        return fetch()
    with open(path) as fh:
        return json.load(fh)


# ---------------------------------------------------------------- the projects (real names only)
DYES = [  # tasteful noren dyes for clients without brand colours (indigo, kakishibu, moss, sumi-navy)
    ("#22324d", "#efe7d6"), ("#6a4529", "#f1e6d2"), ("#3c4634", "#ece4d0"), ("#2c2a33", "#e9e1d0"),
]


def read_projects():
    """name + dye (+ ink) per project from src/content/projects.ts; brand colours when it has a dressing."""
    src = open(os.path.join(REPO, "src", "content", "projects.ts")).read()
    out = []
    for i, block in enumerate(re.split(r"\n  \{\n", src)[1:]):
        name = re.search(r"\bname: '([^']+)'", block)
        if not name:
            continue
        aw = re.search(r"awning: \['(#[0-9a-fA-F]{6})', '(#[0-9a-fA-F]{6})'\]", block)
        facade = re.search(r"facade: '(#[0-9a-fA-F]{6})'", block)
        sign = re.search(r"sign: \{[^}]*?color: '(#[0-9a-fA-F]{6})'", block, re.S)
        if aw and facade and sign:
            # the brand's dark as the dye and its light as the ink, whichever way round they come
            pair = sorted([aw.group(1), facade.group(1), sign.group(1)], key=lum)
            dye, ink = pair[0], pair[-1]
        else:
            dye, ink = DYES[len(out) % len(DYES)]
        slug = re.search(r"\bslug: '([^']+)'", block)
        kind = re.search(r"\bkind: '([^']+)'", block)
        out.append(dict(name=name.group(1).upper(), dye=dye, ink=ink, slug=slug.group(1) if slug else None,
                        kind=kind.group(1) if kind else "business"))
    return out


def lum(h):
    r, g, b = (int(h[i:i + 2], 16) / 255 for i in (1, 3, 5))
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def srgb(h, mul=1.0):
    """'#rrggbb' -> linear RGBA."""
    def c(v):
        v /= 255.0
        return v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4
    return (c(int(h[1:3], 16)) * mul, c(int(h[3:5], 16)) * mul, c(int(h[5:7], 16)) * mul, 1.0)


# ---------------------------------------------------------------- the path (deterministic)
R_RISE, T_TREAD = 0.16, 0.38
WALK = 0.9        # half-width of the stair stones
PILLAR = 1.08     # half-spacing of the tunnel torii pillars
FORE = 14.0       # forecourt length before the first flight
GATE_S = 8.5      # the big first torii
PW, PD = 28.0, 26.0
NOREN_DROP = 0.95  # plaza width (across) and depth (along the arrival axis)
# the plaza layout (data): two wings of slots on an arc around the dark stall at the head.
# The CLIENT BUSINESSES (projects.ts kind 'business') fill the left wing, the OWN PRODUCTS (kind
# 'product') the right one, in projects.ts order from the head outward; a slot with no project
# is an empty, dressed plot (paving pad, a small lantern, a potted fern) ready for the next stall.
# Each slot is (degrees from the axis on the arc, roof). 36-40 degrees between neighbours leave
# ~2 m between roof edges and keep each roof out of the sight line to the next stall's noren; the 44-degree start leaves a wide gap at the head, where a low stone
# wall with a lantern divides each wing from the dark stall. Each stall turns to face ARC_FACE, a
# point on the axis toward the entrance, so its noren meets the arrival camera.
ARC_O, ARC_R, ARC_FACE = -1.3, 11.0, -13.0
WINGS = {
    "business": dict(side=-1, slots=[(44.0, "kawara"), (84.0, "kawara"), (124.0, "bark")]),
    "product": dict(side=1, slots=[(44.0, "bark"), (84.0, "kawara"), (124.0, "bark")]),   # 3 places a wing
}
DIVIDER_DEG = 22.0
# what stands at the plaza's heart: "dark" (the TU NEGOCIO stall at the head, the approved look) or
# "lantern" (owner mock-up 2026-12-02: a great toro on a round court at the centre, chochin strings
# from it to every stall, the sacred camphor closing the head on the axis). build centre=lantern
CENTRE = A.get("centre", "koi")       # owner, 2026-12-02: the koi pond is the plaza's heart
COURT_B, COURT_R = 1.8, 2.2          # the great lantern's court (plaza b, radius)
# centre=koi (owner mock-up 2026-12-02, supersedes the lantern): a koi pond at the plaza's centre
POND_B, POND_RA, POND_RB = 2.8, 4.5, 3.5   # centre on the axis (plaza b) and half-extents: ~9 x 7 m
POND_SURF, POND_FLOOR = -0.12, -0.75        # water surface and floor below the paving (m)


def pond_r(th):
    """The pond's organic outline: an ellipse wobbled by two harmonics (polar, from its centre)."""
    e = 1.0 / math.sqrt((cos(th) / POND_RA) ** 2 + (sin(th) / POND_RB) ** 2)
    return e * (1.0 + 0.09 * sin(2 * th + 1.1) + 0.06 * sin(3 * th + 2.4) + 0.03 * sin(5 * th + 0.3))


def in_pond(a, b, margin=0.0):
    th = math.atan2(b - POND_B, a)
    return math.hypot(a, b - POND_B) < pond_r(th) + margin
DARK_B = ARC_O + ARC_R
# the cosy lights (golden hour stays): lantern paper (W/m2), chochin paper (W/m2), stall area light (W)
STALL_GLOW = dict(lantern=float(A.get("glow_lantern", "26")), chochin=float(A.get("glow_chochin", "3.5")),
                  stall=float(A.get("glow_stall", "240")))
STALL_OVER = 0.34  # client stalls: a short eave so the 26-degree plaza camera sees the whole noren
NOREN_ROD = 2.24   # and the noren hang a little lower


def smooth(x, a, b):
    t = np.clip((np.asarray(x, dtype=float) - a) / (b - a), 0.0, 1.0)
    return t * t * (3 - 2 * t)


class Path:
    def __init__(self):
        rng = random.Random(11)
        segs = [("flat", FORE)]
        for _ in range(13):
            segs += [("stairs", rng.randint(8, 17)), ("flat", rng.uniform(2.6, 5.4))]
        segs[-1] = ("flat", 7.0)
        s = z = 0.0
        S, Z = [0.0], [0.0]
        self.flights, self.landings = [], []
        for kind, v in segs:
            if kind == "flat":
                self.landings.append((s, s + v, z))
                s += v
            else:
                self.flights.append((s, v, z))
                s += v * T_TREAD
                z += v * R_RISE
            S.append(s)
            Z.append(z)
        self.L, self.TOP = s, z
        self.S_bp, self.Z_bp = np.array(S), np.array(Z)
        ds = 0.05
        ss = np.arange(0.0, self.L + ds, ds)
        th = 0.26 * smooth(ss, 18, 45) - 0.42 * smooth(ss, 58, 95) + 0.18 * smooth(ss, 104, 124)
        self.ss, self.th = ss, th
        self.x = np.concatenate([[0.0], np.cumsum(np.sin(th[:-1]) * ds)])
        self.y = np.concatenate([[0.0], np.cumsum(np.cos(th[:-1]) * ds)])
        # the plaza frame: centred on the end heading, its near edge 2 m past the path's end
        ex, ey, et = self.at(self.L)
        self.fwd = Vector((sin(et), cos(et), 0.0))
        self.right = Vector((cos(et), -sin(et), 0.0))
        self.C = Vector((ex, ey, self.TOP)) + self.fwd * (PD / 2 + 2.0)
        self.end_theta = et

    def zr(self, s):
        return np.interp(s, self.S_bp, self.Z_bp)

    def at(self, s):
        return (float(np.interp(s, self.ss, self.x)), float(np.interp(s, self.ss, self.y)),
                float(np.interp(s, self.ss, self.th)))

    def frame(self, s, z, lat=0.0, yaw=0.0):
        x, y, th = self.at(s)
        return Matrix.Translation((x + cos(th) * lat, y - sin(th) * lat, z)) @ Matrix.Rotation(-th + yaw, 4, "Z")

    def point(self, s, z, lat=0.0):
        return self.frame(s, z, lat).translation.copy()

    def plaza(self, a, b, z=None):
        """Plaza-local (a across, b along, z) -> world."""
        p = self.C + self.right * a + self.fwd * b
        p.z = self.TOP if z is None else z
        return p

    def plaza_frame(self, a, b, yaw_deg=0.0, z=None):
        return Matrix.Translation(self.plaza(a, b, z)) @ Matrix.Rotation(-self.end_theta + radians(yaw_deg), 4, "Z")


P = Path()


def ground(X, Y, far=False):
    """Terrain height at world (X, Y) arrays: the hill the path climbs, flattened to its walk
    and to the plaza. `far` saturates the side slopes for the outer terrain."""
    X = np.asarray(X, dtype=float)
    Y = np.asarray(Y, dtype=float)
    PX, PY, PS, PT = P.x[::5], P.y[::5], P.ss[::5], P.th[::5]
    Z = np.empty_like(X)
    for c0 in range(0, len(X), 3000):
        x, y = X[c0:c0 + 3000], Y[c0:c0 + 3000]
        dx = x[:, None] - PX[None]
        dy = y[:, None] - PY[None]
        k = (dx * dx + dy * dy).argmin(1)
        r = np.arange(len(x))
        th = PT[k]
        d = dx[r, k] * np.cos(th) - dy[r, k] * np.sin(th)       # signed lateral (+ = right/east)
        s = PS[k]
        zr = P.zr(s)
        u = np.abs(d)
        t = np.maximum(u - 1.5, 0.0)
        prof = t * t / (t + 2.5)
        prof = 45.0 * np.tanh(prof / 45.0)
        up = 0.50 * (1 - smooth(s, P.L - 40, P.L - 6))
        side = np.where(d > 0, up, -0.30)  # uphill east: the low WSW sun reaches the walk
        zp = zr - 0.04 + side * prof
        # the plaza: a level square at the summit with a retaining wall, the ground falling away
        ox, oy = x - P.C.x, y - P.C.y
        la = ox * P.right.x + oy * P.right.y
        lb = ox * P.fwd.x + oy * P.fwd.y
        dr = np.hypot(np.maximum(np.abs(la) - PW / 2, 0), np.maximum(np.abs(lb) - PD / 2, 0))
        zpl = P.TOP - 0.06 - 1.5 * smooth(dr, 0.25, 1.4) - 30.0 * np.tanh(0.34 * np.maximum(dr - 1.4, 0) / 30.0)
        ex, ey, _ = P.at(P.L)
        along = (x - ex) * P.fwd.x + (y - ey) * P.fwd.y
        w = smooth(along, -4.0, 3.0)
        zz = zp * (1 - w) + np.minimum(zpl, zp) * w
        zz = np.where(dr <= 0.25, P.TOP - 0.06, zz)
        Z[c0:c0 + 3000] = zz
    # rolling ground noise (masked off the walk and the plaza by the caller)
    n = np.array([mnoise.fractal(Vector((a * 0.045, b * 0.045, 0.3)), 0.6, 2.0, 4) for a, b in zip(X, Y)])
    return Z, n


def ground_height(X, Y):
    Z, n = ground(X, Y)
    return Z + n * near_mask(X, Y) * 1.6


def near_mask(X, Y):
    """0 on the walk, the forecourt and the plaza; 1 in the woods."""
    X = np.asarray(X, dtype=float)
    Y = np.asarray(Y, dtype=float)
    PX, PY = P.x[::5], P.y[::5]
    m = np.empty_like(X)
    for c0 in range(0, len(X), 3000):
        x, y = X[c0:c0 + 3000], Y[c0:c0 + 3000]
        dd = np.sqrt(((x[:, None] - PX[None]) ** 2 + (y[:, None] - PY[None]) ** 2).min(1))
        ox, oy = x - P.C.x, y - P.C.y
        la = ox * P.right.x + oy * P.right.y
        lb = ox * P.fwd.x + oy * P.fwd.y
        dr = np.hypot(np.maximum(np.abs(la) - PW / 2, 0), np.maximum(np.abs(lb) - PD / 2, 0))
        m[c0:c0 + 3000] = smooth(dd, 2.2, 9.0) * smooth(dr, 2.0, 10.0)
    return m


# ---------------------------------------------------------------- scene helpers
def fresh_scene(name):
    assert bpy.app.background, "build_torii.py must run headless (blender -b)"
    bpy.ops.wm.read_homefile(use_empty=True)
    old = bpy.context.scene
    sc = bpy.data.scenes.new(name)
    if bpy.context.window:
        bpy.context.window.scene = sc
    if old is not None and old != sc:
        bpy.data.scenes.remove(old)
    return sc


def collection(name, parent=None):
    c = bpy.data.collections.new(name)
    (parent or bpy.context.scene.collection).children.link(c)
    return c


def use_gpu(sc):
    """The best GPU backend get_devices() reports: OPTIX > CUDA > METAL (> HIP, ONEAPI), else CPU.
    On Metal, MetalRT stays OFF and OIDN runs on the CPU (both crashed the Apple GPU driver in
    headless runs). Prints the choice."""
    sc.render.engine = "CYCLES"
    try:
        prefs = bpy.context.preferences.addons["cycles"].preferences
        chosen = None
        for kind in ("OPTIX", "CUDA", "METAL", "HIP", "ONEAPI"):
            try:                                 # the enum is dynamic (empty in -b): just try each
                prefs.compute_device_type = kind
            except TypeError:
                continue
            prefs.get_devices()
            devs = [d for d in prefs.devices if d.type == kind]
            if devs:
                for d in prefs.devices:
                    d.use = d.type == kind
                chosen = (kind, [d.name for d in devs])
                break
        if chosen is None:
            prefs.compute_device_type = "NONE"
            sc.cycles.device = "CPU"
            print("DEVICE CPU (no GPU backend reported)")
            return
        sc.cycles.device = "GPU"
        if chosen[0] == "METAL":
            # MetalRT crashed the Apple GPU driver (SIGTRAP in AGX UserIntersectionFunctionTable /
            # BVHMetal::build_TLAS); OIDN on Metal (MPSGraph) crashed beside kernel compiles
            if hasattr(prefs, "metalrt"):
                ids = [i.identifier for i in prefs.bl_rna.properties["metalrt"].enum_items]
                if "OFF" in ids:
                    prefs.metalrt = "OFF"
                print("METALRT", prefs.metalrt, "of", ids)
            sc.cycles.denoising_use_gpu = False
        else:
            sc.cycles.denoising_use_gpu = True
        print("DEVICE", chosen[0], chosen[1], "denoise_gpu", sc.cycles.denoising_use_gpu)
    except Exception as ex:
        sc.cycles.device = "CPU"
        print("GPU unavailable, rendering on CPU:", ex)


class MB:
    """Accumulates many small parts into ONE mesh: verts, faces, per-face UVs (metres),
    material index, a per-part random (face attribute `rnd`) and smooth flags."""

    def __init__(self):
        self.V, self.F, self.UV, self.M, self.R, self.S = [], [], [], [], [], []

    def add_bm(self, bm, matrix, mat, rnd=None, smooth=None):
        bm.verts.index_update()
        bm.normal_update()
        uvl = bm.loops.layers.uv.active
        base = len(self.V)
        self.V.extend(matrix @ v.co for v in bm.verts)
        rnd = random.random() if rnd is None else rnd
        for f in bm.faces:
            self.F.append([base + v.index for v in f.verts])
            self.UV.append([tuple(l[uvl].uv) for l in f.loops] if uvl else [(0.0, 0.0)] * len(f.verts))
            self.M.append(mat)
            self.R.append(rnd)
            self.S.append(f.smooth if smooth is None else smooth)
        bm.free()

    def add_raw(self, verts, faces, uvs, mat, rnd=0.5, smooth=False, matrix=None):
        base = len(self.V)
        self.V.extend((matrix @ Vector(v)) if matrix is not None else Vector(v) for v in verts)
        for f, fuv in zip(faces, uvs):
            self.F.append([base + i for i in f])
            self.UV.append(fuv)
            self.M.append(mat)
            self.R.append(rnd)
            self.S.append(smooth)

    def build(self, name, mats, coll):
        me = bpy.data.meshes.new(name)
        me.from_pydata([tuple(v) for v in self.V], [], self.F)
        uv = me.uv_layers.new(name="UVMap")
        uv.data.foreach_set("uv", [c for f in self.UV for p in f for c in p])
        me.polygons.foreach_set("material_index", self.M)
        me.polygons.foreach_set("use_smooth", self.S)
        at = me.attributes.new("rnd", "FLOAT", "FACE")
        at.data.foreach_set("value", self.R)
        for m in mats:
            me.materials.append(m)
        me.update()
        ob = bpy.data.objects.new(name, me)
        coll.objects.link(ob)
        return ob


def uv_box(bm, dims, off=(0.0, 0.0)):
    """Per-face planar UVs in metres; on side faces u runs along the part's long axis (grain)."""
    uvl = bm.loops.layers.uv.verify()
    bm.normal_update()
    long = max(range(3), key=lambda i: dims[i])
    for f in bm.faces:
        n = f.normal
        ax = max(range(3), key=lambda i: abs(n[i]))
        others = [i for i in range(3) if i != ax]
        if long in others:
            ua, va = long, [i for i in others if i != long][0]
        else:
            ua, va = others
        for l in f.loops:
            l[uvl].uv = (l.vert.co[ua] + off[0], l.vert.co[va] + off[1])


def box_bm(sx, sy, sz, bevel=0.0, seg=2, rng=random):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co = Vector((v.co.x * sx, v.co.y * sy, v.co.z * sz))
    if bevel > 0:
        bmesh.ops.bevel(bm, geom=list(bm.verts) + list(bm.edges), offset=min(bevel, 0.45 * min(sx, sy, sz)),
                        segments=seg, profile=0.5, affect="EDGES", clamp_overlap=True)
    for f in bm.faces:
        f.smooth = False
    uv_box(bm, (sx, sy, sz), (rng.uniform(0, 20), rng.uniform(0, 20)))
    return bm


def cyl_bm(r1, r2, h, seg=24, rng=random, caps=True):
    """Cylinder along Z (centred), UV u = along the axis, v = around (metres)."""
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=caps, cap_tris=False, segments=seg, radius1=r1, radius2=r2, depth=h)
    uvl = bm.loops.layers.uv.verify()
    bm.normal_update()
    o = (rng.uniform(0, 20), rng.uniform(0, 20))
    for f in bm.faces:
        side = abs(f.normal.z) < 0.7
        f.smooth = side
        if side:
            angs = [math.atan2(l.vert.co.y, l.vert.co.x) for l in f.loops]
            if max(angs) - min(angs) > pi:
                angs = [a + 2 * pi if a < 0 else a for a in angs]
            for l, a in zip(f.loops, angs):
                l[uvl].uv = (l.vert.co.z + o[0], a * r1 + o[1])
        else:
            for l in f.loops:
                l[uvl].uv = (l.vert.co.x + o[0], l.vert.co.y + o[1])
    return bm


def tm(x=0.0, y=0.0, z=0.0, rx=0.0, ry=0.0, rz=0.0):
    return (Matrix.Translation((x, y, z)) @ Matrix.Rotation(rz, 4, "Z") @ Matrix.Rotation(ry, 4, "Y")
            @ Matrix.Rotation(rx, 4, "X"))


# ---------------------------------------------------------------- node helpers
class G:
    def __init__(self, mat_or_tree, clear=True):
        self.nt = getattr(mat_or_tree, "node_tree", None) or mat_or_tree
        if clear:
            self.nt.nodes.clear()

    def n(self, kind, inputs=None, **props):
        node = self.nt.nodes.new(kind)
        for k, v in props.items():
            setattr(node, k, v)
        for k, v in (inputs or {}).items():
            self.set(node.inputs[k], v)
        return node

    def set(self, sock, v):
        if isinstance(v, bpy.types.NodeSocket):
            self.nt.links.new(v, sock)
        elif isinstance(v, (tuple, list)) and len(v) == 3 and sock.type == "RGBA":
            sock.default_value = (*v, 1.0)
        else:
            sock.default_value = v

    def link(self, a, b):
        self.nt.links.new(a, b)

    def math(self, op, a, b=0.0, c=None, clamp=False):
        node = self.nt.nodes.new("ShaderNodeMath")
        node.operation = op
        node.use_clamp = clamp
        self.set(node.inputs[0], a)
        self.set(node.inputs[1], b)
        if c is not None:
            self.set(node.inputs[2], c)
        return node.outputs[0]

    def mix(self, fac, a, b, blend="MIX", clamp=True):
        node = self.nt.nodes.new("ShaderNodeMix")
        node.data_type = "RGBA"
        node.blend_type = blend
        node.clamp_result = clamp
        self.set(node.inputs[0], fac)
        self.set(node.inputs[6], a)
        self.set(node.inputs[7], b)
        return node.outputs[2]

    def mixf(self, fac, a, b):
        node = self.nt.nodes.new("ShaderNodeMix")
        node.data_type = "FLOAT"
        self.set(node.inputs[0], fac)
        self.set(node.inputs[2], a)
        self.set(node.inputs[3], b)
        return node.outputs[0]

    def mapr(self, v, a, b, c=0.0, d=1.0, interp="LINEAR"):
        node = self.n("ShaderNodeMapRange", interpolation_type=interp)
        self.set(node.inputs["Value"], v)
        for k, v in (("From Min", a), ("From Max", b), ("To Min", c), ("To Max", d)):
            self.set(node.inputs[k], v)
        return node.outputs["Result"]

    def noise(self, vec, scale, detail=2.0, rough=0.5, dist=0.0, color=False):
        node = self.n("ShaderNodeTexNoise", {"Scale": scale, "Detail": detail, "Roughness": rough,
                                             "Distortion": dist})
        if vec is not None:
            self.link(vec, node.inputs["Vector"])
        return node.outputs["Color" if color else "Fac"]

    def vmath(self, op, a, b=None, scale=None):
        node = self.nt.nodes.new("ShaderNodeVectorMath")
        node.operation = op
        self.set(node.inputs[0], a)
        if b is not None:
            self.set(node.inputs[1], b)
        if scale is not None:
            node.inputs[3].default_value = scale
        return node.outputs[1 if op in ("DOT_PRODUCT", "LENGTH", "DISTANCE") else 0]

    def xyz(self, vec):
        node = self.n("ShaderNodeSeparateXYZ")
        self.link(vec, node.inputs[0])
        return node.outputs

    def comb(self, x, y, z):
        node = self.n("ShaderNodeCombineXYZ")
        for i, v in enumerate((x, y, z)):
            self.set(node.inputs[i], v)
        return node.outputs[0]

    def img(self, image, vec, proj="FLAT"):
        node = self.n("ShaderNodeTexImage", image=image, projection=proj)
        if proj == "BOX":
            node.projection_blend = 0.25
        self.link(vec, node.inputs["Vector"])
        return node.outputs["Color"]

    def attr(self, name, kind="GEOMETRY"):
        return self.n("ShaderNodeAttribute", attribute_name=name, attribute_type=kind).outputs["Fac"]

    def coords(self):
        return self.n("ShaderNodeTexCoord").outputs

    def ramp(self, v, stops):
        node = self.n("ShaderNodeValToRGB")
        els = node.color_ramp.elements
        while len(els) > 1:
            els.remove(els[-1])
        for i, (pos, col) in enumerate(stops):
            e = els[0] if i == 0 else els.new(pos)
            e.position = pos
            e.color = col if len(col) == 4 else (*col, 1.0)
        self.set(node.inputs[0], v)
        return node.outputs[0]

    def bump(self, height, strength, dist=0.01, normal=None):
        node = self.n("ShaderNodeBump", {"Strength": strength, "Distance": dist})
        self.set(node.inputs["Height"], height)
        if normal is not None:
            self.link(normal, node.inputs["Normal"])
        return node.outputs["Normal"]

    def normal_map(self, color, strength=1.0):
        node = self.n("ShaderNodeNormalMap", {"Strength": strength}, uv_map="UVMap")
        self.link(color, node.inputs["Color"])
        return node.outputs["Normal"]

    def bsdf(self, **inputs):
        names = {"color": "Base Color", "rough": "Roughness", "normal": "Normal", "metal": "Metallic",
                 "coat": "Coat Weight", "coat_rough": "Coat Roughness", "sheen": "Sheen Weight",
                 "sheen_rough": "Sheen Roughness", "sheen_tint": "Sheen Tint", "spec": "Specular IOR Level",
                 "alpha": "Alpha", "coat_normal": "Coat Normal", "sss": "Subsurface Weight",
                 "sss_radius": "Subsurface Radius", "trans": "Transmission Weight"}
        node = self.n("ShaderNodeBsdfPrincipled")
        for k, v in inputs.items():
            self.set(node.inputs[names[k]], v)
        return node.outputs[0]

    def out(self, surface=None, volume=None):
        node = self.n("ShaderNodeOutputMaterial", target="ALL")
        if surface is not None:
            self.link(surface, node.inputs["Surface"])
        if volume is not None:
            self.link(volume, node.inputs["Volume"])
        return node


def ao(g, dist):
    """Cavity term. The AO shader node costs extra rays at every shading point (too slow on the
    M4's 8-core GPU), so by default a soft noise stands in; ao=1 brings the real node back."""
    if A.get("ao", "0") == "1":
        return g.n("ShaderNodeAmbientOcclusion", {"Distance": dist}, samples=4).outputs["AO"]
    return g.mapr(g.noise(g.coords()["Object"], 1.5 / dist, 3, 0.6), 0.3, 0.7, 0.72, 1.0)


def new_mat(name):
    return bpy.data.materials.get(name) or bpy.data.materials.new(name)  # 5.x: always node-based


# ---------------------------------------------------------------- texture sets
_TEX = {}


def texset(aid):
    """Images (diff sRGB, the rest Non-Color) and the tile's real size in metres."""
    if aid in _TEX:
        return _TEX[aid]
    e = MAN[aid]
    t = {}
    for role, rel in e["maps"].items():
        im = bpy.data.images.load(os.path.join(ASSETS, rel), check_existing=True)
        if role != "diff":
            im.colorspace_settings.name = "Non-Color"
        t[role] = im
    dims = e.get("dimensions_mm") or [2000, 2000]
    t["size"] = (dims[0] / 1000.0, dims[1] / 1000.0)
    _TEX[aid] = t
    return t


def scaled_uv(g, aid, scale=1.0, rot=0.0, vec=None):
    t = texset(aid)
    if vec is None:
        vec = g.coords()["UV"]
    node = g.n("ShaderNodeMapping")
    g.link(vec, node.inputs["Vector"])
    node.inputs["Scale"].default_value = (1.0 / (t["size"][0] * scale), 1.0 / (t["size"][1] * scale), 1.0)
    node.inputs["Rotation"].default_value = (0.0, 0.0, rot)
    return node.outputs[0]


def pbr(g, aid, vec, nor=1.0):
    """color, roughness, normal, height sockets of a Poly Haven set at `vec` (already in tile units)."""
    t = texset(aid)
    col = g.img(t["diff"], vec)
    rough = g.xyz(g.img(t["rough"], vec))[0] if "rough" in t else 0.6
    normal = g.normal_map(g.img(t["nor"], vec), nor) if "nor" in t else None
    disp = g.xyz(g.img(t["disp"], vec))[0] if "disp" in t else None
    return col, rough, normal, disp


def haze(g, shader, far=1800.0, color=(0.62, 0.70, 0.80), strength=1.0):
    """Cheap aerial perspective: camera rays fade toward the horizon colour with distance."""
    lp = g.n("ShaderNodeLightPath").outputs
    f = g.math("MULTIPLY", g.math("SUBTRACT", 1.0, g.math("EXPONENT", g.math("DIVIDE", lp["Ray Length"],
                                                                                 -far))), lp["Is Camera Ray"])
    em = g.n("ShaderNodeEmission", {"Color": color, "Strength": strength}).outputs[0]
    mix = g.n("ShaderNodeMixShader")
    g.link(f, mix.inputs[0])
    g.link(shader, mix.inputs[1])
    g.link(em, mix.inputs[2])
    return mix.outputs[0]


# ---------------------------------------------------------------- materials
HAZE = dict(far=2600.0, color=(0.62, 0.62, 0.66), strength=float(A.get("haze", "0.9")))


def moss_layer(g, base_col, base_rough, normal, mask, scale=1.0):
    """Blend a moss film (mossy_rock's green read through a hue shift) over a surface by `mask`."""
    o = g.coords()["Object"]
    tone = g.noise(o, 2.5 / scale, 4, 0.6)
    fine = g.noise(o, 60.0 / scale, 3, 0.6)
    moss = g.mix(g.mapr(tone, 0.3, 0.7), (0.035, 0.065, 0.012), (0.10, 0.15, 0.025))
    moss = g.mix(g.mapr(fine, 0.3, 0.7, 0.0, 0.35), moss, (0.02, 0.035, 0.008))
    col = g.mix(mask, base_col, moss)
    rough = g.mixf(mask, base_rough, 0.9)
    return col, rough, normal


def mat_stone(name, aid="rock_surface", tint=(1.0, 1.0, 1.0), moss=0.5, value=1.0, scale=1.0, worn=False):
    m = new_mat(name)
    g = G(m)
    vec = scaled_uv(g, aid, scale)
    col, rough, nor, disp = pbr(g, aid, vec, 1.0)
    walk = None
    if worn:
        # plaza-local object space (a across, b along): the axis, the lane before the platform
        # and the lanes to the side stalls are walked darker, polished and free of moss
        oc = g.xyz(g.coords()["Object"])

        def lane(v, c, w):
            d = g.math("DIVIDE", g.math("SUBTRACT", v, c), w)
            return g.math("EXPONENT", g.math("MULTIPLY", g.math("MULTIPLY", d, d), -1.0))
        walk = g.math("MAXIMUM", lane(oc[0], 0.0, 1.5), lane(oc[1], 1.4, 1.1))
        walk = g.math("MAXIMUM", walk, lane(g.math("ABSOLUTE", oc[0]), 4.3, 0.9))
        walk = g.math("MULTIPLY", walk, g.mapr(g.noise(g.coords()["Object"], 0.8, 3, 0.6), 0.3, 0.7, 0.6, 1.0))
    rnd = g.attr("rnd")
    obr = g.n("ShaderNodeObjectInfo").outputs["Random"]
    r = g.math("FRACT", g.math("ADD", rnd, obr))
    hs = g.n("ShaderNodeHueSaturation", {"Hue": g.mapr(r, 0, 1, 0.48, 0.53), "Saturation": 0.75,
                                         "Value": g.mapr(r, 0, 1, 0.82 * value, 1.12 * value)})
    g.link(col, hs.inputs["Color"])
    col = g.mix(1.0, hs.outputs[0], tint, "MULTIPLY")
    if moss > 0:
        aon = ao(g, 0.25)
        cav = g.math("SUBTRACT", 1.0, aon)
        up = g.mapr(g.xyz(g.n("ShaderNodeNewGeometry").outputs["Normal"])[2], 0.2, 0.9)
        nz = g.noise(g.coords()["Object"], 1.6, 6, 0.65)
        mask = g.math("ADD", g.math("MULTIPLY", cav, 2.2), g.math("MULTIPLY", g.mapr(nz, 0.5, 0.72), up))
        mask = g.math("MULTIPLY", g.mapr(mask, 0.25, 0.9), moss, clamp=True)
        if disp is not None:
            mask = g.math("MULTIPLY", mask, g.mapr(disp, 0.65, 0.3), clamp=True)
        col, rough, nor = moss_layer(g, col, rough, nor, mask)
    if walk is not None:
        col = g.mix(g.math("MULTIPLY", walk, 0.55), col, g.mix(1.0, col, (0.42, 0.38, 0.33), "MULTIPLY"))
        rough = g.mixf(g.math("MULTIPLY", walk, 0.7), rough, 0.42)
    nor = g.bump(disp, 0.25, 0.02, nor) if disp is not None else nor
    g.out(g.bsdf(color=col, rough=rough, normal=nor))
    return m


def mat_ground(name):
    m = new_mat(name)
    g = G(m)
    vec = scaled_uv(g, "forest_leaves_04", 1.0)
    col, rough, nor, disp = pbr(g, "forest_leaves_04", vec, 1.0)
    o = g.coords()["Object"]
    patches = g.noise(o, 0.12, 4, 0.6)
    mask = g.mapr(patches, 0.36, 0.56)
    col, rough, nor = moss_layer(g, col, rough, nor, g.math("MULTIPLY", mask, 0.95), 1.3)
    dark = g.noise(o, 0.03, 2, 0.5)
    col = g.mix(g.mapr(dark, 0.3, 0.7, 0.35, 0.7), col, (0.05, 0.04, 0.025), "MULTIPLY")
    col = g.mix(1.0, col, (0.62, 0.58, 0.5), "MULTIPLY")
    nor = g.bump(disp, 0.35, 0.03, nor)
    sh = g.bsdf(color=col, rough=rough, normal=nor)
    g.out(haze(g, sh, **HAZE))
    return m


VERMILION = srgb("#e8462b")  # lacquer vermilion (#E6402A-#F0502E)


def mat_torii_red(name):
    """Weathered vermilion paint: per-gate hue/value/age (Object Info random), soil creeping up
    from the base, rain streaks, chips back to grey wood, orange-peel relief and a thin coat."""
    m = new_mat(name)
    g = G(m)
    oi = g.n("ShaderNodeObjectInfo").outputs
    rnd = oi["Random"]
    age = g.math("FRACT", g.math("MULTIPLY", rnd, 7.31))
    o = g.vmath("ADD", g.coords()["Object"], g.comb(g.math("MULTIPLY", rnd, 97.0), g.math("MULTIPLY", rnd, 41.0), 0.0))
    z = g.xyz(g.coords()["Object"])[2]
    hs = g.n("ShaderNodeHueSaturation", {"Hue": g.mapr(rnd, 0, 1, 0.485, 0.52),
                                         "Saturation": g.mapr(age, 0, 1, 1.05, 0.82),
                                         "Value": g.mapr(age, 0, 1, 1.08, 0.8), "Color": VERMILION})
    col = hs.outputs[0]
    # broad blotches of fade
    blot = g.noise(o, 0.9, 3, 0.55)
    col = g.mix(g.mapr(blot, 0.35, 0.75, 0.0, 0.28), col, srgb("#f07a4a"))
    # soil and green algae near the ground
    dirt = g.math("MULTIPLY", g.mapr(z, 1.3, 0.25), g.mapr(g.noise(o, 3.0, 6, 0.6), 0.25, 0.75, 0.35, 1.0))
    col = g.mix(g.math("MULTIPLY", dirt, 0.8), col, (0.06, 0.045, 0.03))
    sx = g.xyz(o)
    streak_v = g.comb(g.math("MULTIPLY", sx[0], 26.0), g.math("MULTIPLY", sx[1], 26.0),
                      g.math("MULTIPLY", sx[2], 0.7))
    streak = g.mapr(g.noise(streak_v, 1.0, 4, 0.6), 0.45, 0.8, 0.0, 0.4)
    col = g.mix(streak, col, (0.12, 0.05, 0.03), "MULTIPLY")
    # paint chips (more on older gates)
    chipn = g.noise(o, 9.0, 8, 0.7)
    chip = g.mapr(chipn, g.mapr(age, 0, 1, 0.78, 0.64), g.mapr(age, 0, 1, 0.81, 0.67))
    wood = g.mix(g.noise(streak_v, 4.0, 3, 0.5), (0.20, 0.17, 0.14), (0.11, 0.09, 0.075))
    col = g.mix(chip, col, wood)
    rough = g.math("ADD", g.mapr(blot, 0, 1, 0.34, 0.52), g.math("MULTIPLY", g.math("ADD", dirt, chip), 0.35))
    peel = g.noise(o, 380.0, 2, 0.5)
    height = g.math("ADD", g.math("MULTIPLY", peel, 0.25), g.math("MULTIPLY", chip, -1.0))
    nor = g.bump(height, 0.12, 0.004)
    # 奉納 ("dedicated") painted in sumi on the downhill face of each tunnel pillar, its height
    # and wear varying per gate; the big gate (other pillar spacing) falls outside the mask
    if INSCRIPTION:
        oc = g.xyz(g.coords()["Object"])
        px = g.math("SUBTRACT", oc[0], g.math("MULTIPLY", g.math("SIGN", oc[0]), PILLAR))
        theta = g.math("ARCTAN2", px, g.math("MULTIPLY", oc[1], -1.0))
        r2 = g.math("FRACT", g.math("MULTIPLY", rnd, 13.7))
        r3 = g.math("FRACT", g.math("MULTIPLY", rnd, 29.3))
        U = g.math("ADD", g.math("DIVIDE", g.math("MULTIPLY", theta, 0.112), INS_W), 0.5)
        z0 = g.mapr(r2, 0, 1, 0.85, 1.2)
        V = g.math("DIVIDE", g.math("SUBTRACT", oc[2], z0), INS_H)
        node = g.n("ShaderNodeTexImage", image=bpy.data.images.load(INSCRIPTION, check_existing=True),
                   extension="CLIP")
        node.image.colorspace_settings.name = "Non-Color"
        g.link(g.comb(U, V, 0.0), node.inputs["Vector"])
        ink = g.xyz(node.outputs["Color"])[0]
        near = g.math("LESS_THAN", g.math("ABSOLUTE", px), 0.2)
        on = g.math("LESS_THAN", r3, 0.88)
        wear = g.mapr(g.noise(o, 38.0, 4, 0.6), 0.22, 0.45)
        ink = g.math("MULTIPLY", g.math("MULTIPLY", ink, wear), g.math("MULTIPLY", near, on))
        ink = g.math("MULTIPLY", ink, g.math("SUBTRACT", 1.0, chip))
        col = g.mix(g.math("MULTIPLY", ink, 0.93), col, (0.012, 0.010, 0.009))
        rough = g.mixf(ink, rough, 0.6)
    sh = g.bsdf(color=col, rough=rough, normal=nor, coat=g.mapr(age, 0, 1, 0.55, 0.12), coat_rough=0.16)
    g.out(sh)
    return m


INSCRIPTION = None   # set by build() to the 奉納 mask
INS_W, INS_H = 0.16, 0.40


def mat_torii_black(name):
    m = new_mat(name)
    g = G(m)
    rnd = g.n("ShaderNodeObjectInfo").outputs["Random"]
    o = g.vmath("ADD", g.coords()["Object"], g.comb(g.math("MULTIPLY", rnd, 53.0), 0.0, 0.0))
    nz = g.n("ShaderNodeNewGeometry").outputs["Normal"]
    up = g.mapr(g.xyz(nz)[2], 0.5, 0.95)
    dust = g.math("MULTIPLY", up, g.mapr(g.noise(o, 6.0, 5, 0.6), 0.4, 0.7, 0.25, 0.85))
    col = g.mix(dust, (0.016, 0.015, 0.014), (0.11, 0.10, 0.09))
    z = g.xyz(g.coords()["Object"])[2]
    mud = g.math("MULTIPLY", g.mapr(z, 0.22, 0.02), g.noise(o, 8.0, 4, 0.6))
    col = g.mix(mud, col, (0.08, 0.06, 0.04))
    rough = g.math("ADD", g.mapr(g.noise(o, 2.0, 3, 0.5), 0, 1, 0.32, 0.55), g.math("MULTIPLY", dust, 0.4))
    nor = g.bump(g.noise(o, 300.0, 2, 0.5), 0.06, 0.003)
    g.out(g.bsdf(color=col, rough=rough, normal=nor, coat=0.2, coat_rough=0.3))
    return m


def mat_wood(name, pale, dark, rough=0.55, grime=0.0, charred=False):
    """Procedural sawn timber (3d-wood-material in Cycles): grain runs along UV u, the member's
    long axis; wandering latewood bands, fibres and pores feed colour, roughness and relief."""
    m = new_mat(name)
    g = G(m)
    uv = g.xyz(g.coords()["UV"])
    rnd = g.attr("rnd")
    w = g.math("MULTIPLY", rnd, 37.0)
    grain = g.comb(g.math("MULTIPLY", uv[0], 0.11), uv[1], w)
    wave = g.n("ShaderNodeTexWave", {"Scale": 7.5, "Distortion": 5.5, "Detail": 3.0, "Detail Scale": 1.4,
                                     "Detail Roughness": 0.6}, wave_type="BANDS", bands_direction="Y",
               wave_profile="SAW")
    g.link(grain, wave.inputs["Vector"])
    late = g.mapr(wave.outputs["Fac"], 0.62, 0.95)
    fib = g.noise(g.comb(g.math("MULTIPLY", uv[0], 2.0), g.math("MULTIPLY", uv[1], 70.0), w), 1.0, 3, 0.6)
    pores = g.mapr(g.noise(g.comb(g.math("MULTIPLY", uv[0], 9.0), g.math("MULTIPLY", uv[1], 240.0), w),
                           1.0, 1, 0.5), 0.6, 0.75)
    broad = g.noise(g.comb(g.math("MULTIPLY", uv[0], 0.6), g.math("MULTIPLY", uv[1], 3.0), w), 1.0, 2, 0.5)
    tone = g.math("ADD", g.math("MULTIPLY", late, 0.55), g.math("MULTIPLY", g.math("SUBTRACT", fib, 0.5), 0.35))
    tone = g.math("ADD", tone, g.math("ADD", g.math("MULTIPLY", pores, 0.18),
                                      g.math("MULTIPLY", g.math("SUBTRACT", broad, 0.5), 0.4)))
    col = g.mix(g.math("ADD", tone, 0.15, clamp=True), srgb(pale), srgb(dark))
    rgh = g.math("ADD", rough, g.math("ADD", g.math("MULTIPLY", late, 0.08), g.math("MULTIPLY", pores, 0.15)))
    if grime:
        aon = ao(g, 0.2)
        col = g.mix(g.math("MULTIPLY", g.math("SUBTRACT", 1.0, aon), grime), col,
                    (0.03, 0.025, 0.02))
    height = g.math("ADD", g.math("MULTIPLY", late, 0.4), g.math("ADD", g.math("MULTIPLY", fib, 0.5),
                                                                 g.math("MULTIPLY", pores, -0.4)))
    nor = g.bump(height, 0.18, 0.002)
    if charred:
        vor = g.n("ShaderNodeTexVoronoi", feature="DISTANCE_TO_EDGE")
        g.link(g.comb(g.math("MULTIPLY", uv[0], 3.0), g.math("MULTIPLY", uv[1], 9.0), w), vor.inputs["Vector"])
        vor.inputs["Scale"].default_value = 2.2
        crack = g.mapr(vor.outputs["Distance"], 0.0, 0.06, 0.0, 1.0)
        col = g.mix(1.0, col, g.mix(crack, (0.004, 0.004, 0.004), (0.03, 0.028, 0.026)), "MIX")
        rgh = g.mapr(crack, 0, 1, 0.95, 0.62)
        nor = g.bump(crack, 0.6, 0.01, nor)
    g.out(g.bsdf(color=col, rough=rgh, normal=nor))
    return m


def mat_planks(name, aid, tint=(1.0, 1.0, 1.0), rot=0.0, value=1.0, scale=1.0):
    m = new_mat(name)
    g = G(m)
    vec = scaled_uv(g, aid, scale, rot)
    col, rough, nor, disp = pbr(g, aid, vec, 1.0)
    hs = g.n("ShaderNodeHueSaturation", {"Value": value, "Saturation": 0.85})
    g.link(col, hs.inputs["Color"])
    col = g.mix(1.0, hs.outputs[0], tint, "MULTIPLY")
    aon = ao(g, 0.25)
    col = g.mix(g.math("MULTIPLY", g.math("SUBTRACT", 1.0, aon), 0.7), col, (0.02, 0.018, 0.015))
    nor = g.bump(disp, 0.2, 0.01, nor) if disp is not None else nor
    g.out(g.bsdf(color=col, rough=rough, normal=nor))
    return m


def mat_lacquer(name, base="#3a0d08", over="#120504"):
    """Tame-nuri urushi: translucent red-brown over black, glassy coat with faint brush ripple,
    rubbed back to red on the arrises."""
    m = new_mat(name)
    g = G(m)
    o = g.coords()["Object"]
    tone = g.noise(o, 3.0, 3, 0.5)
    col = g.mix(g.mapr(tone, 0.3, 0.7, 0.0, 0.6), srgb(over), srgb(base))
    ripple = g.noise(g.comb(g.math("MULTIPLY", g.xyz(o)[0], 3.0), g.math("MULTIPLY", g.xyz(o)[1], 40.0), 0.0),
                     1.0, 2, 0.5)
    cn = g.bump(ripple, 0.03, 0.002)
    g.out(g.bsdf(color=col, rough=0.35, coat=1.0, coat_rough=g.mapr(tone, 0, 1, 0.04, 0.12), coat_normal=cn))
    return m


def mat_kawara(name, value=1.0):
    """Ibushi kawara: smoked silver-grey clay, per-tile tone, lichen and soot in the valleys."""
    m = new_mat(name)
    g = G(m)
    rnd = g.attr("rnd")
    o = g.coords()["Object"]
    base = g.mix(rnd, (0.040 * value, 0.043 * value, 0.047 * value), (0.075 * value, 0.077 * value, 0.08 * value))
    aon = ao(g, 0.12)
    cav = g.math("SUBTRACT", 1.0, aon)
    lich = g.math("MULTIPLY", g.mapr(g.noise(o, 5.0, 5, 0.6), 0.55, 0.7), g.mapr(cav, 0.1, 0.5))
    col = g.mix(lich, base, (0.20, 0.19, 0.13))
    rough = g.math("ADD", g.mapr(rnd, 0, 1, 0.30, 0.48), g.math("MULTIPLY", lich, 0.4))
    nor = g.bump(g.noise(o, 60.0, 4, 0.6), 0.08, 0.002)
    g.out(g.bsdf(color=col, rough=rough, normal=nor, metal=0.08, spec=0.55))
    return m


def mat_bark_roof(name):
    m = new_mat(name)
    g = G(m)
    vec = scaled_uv(g, "japanese_cedar_bark", 0.7)
    col, rough, nor, disp = pbr(g, "japanese_cedar_bark", vec, 1.2)
    hs = g.n("ShaderNodeHueSaturation", {"Value": 0.9, "Saturation": 0.9})
    g.link(col, hs.inputs["Color"])
    nor = g.bump(disp, 0.3, 0.02, nor)
    g.out(g.bsdf(color=hs.outputs[0], rough=rough, normal=nor))
    return m


def mat_fabric(name, dye, ink, mask_path, width, drop):
    """Cotton noren: dyed ground, undyed lettering from the mask (with a little bleed), linen weave
    at real scale, sheen, faded hem, light through the cloth."""
    m = new_mat(name)
    g = G(m)
    uv = g.coords()["UV"]
    t = texset("rough_linen")
    sep = g.xyz(uv)
    wv = g.comb(g.math("DIVIDE", g.math("MULTIPLY", sep[0], width), t["size"][0] * 0.35),
                g.math("DIVIDE", g.math("MULTIPLY", sep[1], drop), t["size"][1] * 0.35), 0.0)
    lcol, lrough, lnor, ldisp = pbr(g, "rough_linen", wv, 1.4)
    lum_ = g.xyz(lcol)[1]
    mimg = bpy.data.images.load(mask_path, check_existing=True)
    mimg.colorspace_settings.name = "Non-Color"
    mk = g.xyz(g.img(mimg, uv))[0]
    bleed = g.noise(g.vmath("MULTIPLY", uv, (width * 40.0, drop * 40.0, 1.0)), 1.0, 3, 0.6)
    mk = g.mapr(g.math("ADD", mk, g.math("MULTIPLY", g.math("SUBTRACT", bleed, 0.5), 0.35)), 0.35, 0.65)
    dyec = g.mix(g.mapr(lum_, 0.2, 0.8, 0.0, 1.0), srgb(dye, 0.82), srgb(dye, 1.12))
    blot = g.noise(g.vmath("MULTIPLY", uv, (width * 2.0, drop * 2.0, 1.0)), 1.0, 3, 0.5)
    dyec = g.mix(g.mapr(blot, 0.3, 0.7, 0.0, 0.25), dyec, srgb(dye, 1.35))
    fade = g.mapr(sep[1], 0.12, 0.0, 0.0, 0.3)
    dyec = g.mix(fade, dyec, srgb(ink, 0.6))
    col = g.mix(mk, dyec, g.mix(0.5, srgb(ink), lcol, "MULTIPLY"))
    sh = g.bsdf(color=col, rough=0.88, normal=lnor, sheen=0.7, sheen_rough=0.45,
                sheen_tint=g.mix(0.5, srgb(dye, 1.6), (0.62, 0.62, 0.62)))
    tr = g.n("ShaderNodeBsdfTranslucent", {"Color": g.mix(0.4, col, (0.0, 0.0, 0.0))}).outputs[0]
    mix = g.n("ShaderNodeMixShader", {0: 0.18})
    g.link(sh, mix.inputs[1])
    g.link(tr, mix.inputs[2])
    g.out(mix.outputs[0])
    return m


def mat_sign(name, mask_path):
    """The dark stall's board: charred cedar with its name cut in and filled with dull gofun white."""
    m = new_mat(name)
    g = G(m)
    uv = g.coords()["UV"]
    mimg = bpy.data.images.load(mask_path, check_existing=True)
    mimg.colorspace_settings.name = "Non-Color"
    mk = g.xyz(g.img(mimg, uv))[0]
    grain = g.noise(g.comb(g.math("MULTIPLY", g.xyz(uv)[0], 2.0), g.math("MULTIPLY", g.xyz(uv)[1], 60.0), 0.0),
                    1.0, 4, 0.6)
    wood = g.mix(grain, (0.018, 0.016, 0.014), (0.045, 0.04, 0.034))
    col = g.mix(mk, wood, (0.30, 0.27, 0.22))
    nor = g.bump(g.math("ADD", g.math("MULTIPLY", mk, -1.0), g.math("MULTIPLY", grain, 0.3)), 0.4, 0.004)
    g.out(g.bsdf(color=col, rough=g.mapr(mk, 0, 1, 0.7, 0.85), normal=nor))
    return m


def mat_plain(name, color, rough=0.5, metal=0.0, coat=0.0, noise_scale=0.0):
    m = new_mat(name)
    g = G(m)
    col = color
    if noise_scale:
        col = g.mix(g.mapr(g.noise(g.coords()["Object"], noise_scale, 4, 0.6), 0.3, 0.7, 0.0, 0.3), color,
                    tuple(c * 0.6 for c in color[:3]))
    g.out(g.bsdf(color=col, rough=rough, metal=metal, coat=coat, coat_rough=0.1))
    return m


def mat_far(name):
    """Distant forested ranges: canopy clumps, rock on the steep faces, aerial perspective."""
    m = new_mat(name)
    g = G(m)
    o = g.coords()["Object"]
    nz = g.xyz(g.n("ShaderNodeNewGeometry").outputs["Normal"])[2]
    vor = g.n("ShaderNodeTexVoronoi", {"Scale": 0.09})
    g.link(o, vor.inputs["Vector"])
    clump = vor.outputs["Distance"]
    canopy = g.mix(g.mapr(g.noise(o, 0.004, 4, 0.6), 0.3, 0.7), (0.020, 0.040, 0.016), (0.040, 0.055, 0.022))
    canopy = g.mix(g.mapr(clump, 0.0, 0.8, 0.0, 0.6), canopy, (0.006, 0.012, 0.005))
    rock = g.mix(g.noise(o, 0.02, 3, 0.5), (0.10, 0.095, 0.085), (0.16, 0.15, 0.13))
    col = g.mix(g.mapr(nz, 0.72, 0.55), canopy, rock)
    nor = g.bump(clump, 1.0, 4.0)
    sh = g.bsdf(color=col, rough=0.85, normal=nor)
    g.out(haze(g, sh, **HAZE))
    return m


def mat_clouds(name, base, top):
    """A sea of cumulus: two-scale fbm coverage, flat-ish bases, billowed tops thinning with height."""
    m = new_mat(name)
    g = G(m)
    pos = g.n("ShaderNodeNewGeometry").outputs["Position"]
    p = g.xyz(pos)
    h = g.mapr(p[2], base, top)
    warp = g.noise(pos, 1.0 / 900.0, 2, 0.5, color=True)
    pw = g.vmath("ADD", pos, g.vmath("SCALE", g.vmath("SUBTRACT", warp, (0.5, 0.5, 0.5)), scale=260.0))
    big = g.noise(pw, 1.0 / 520.0, 4, 0.55)
    mid = g.noise(pw, 1.0 / 120.0, 6, 0.6)
    d = g.math("ADD", g.math("MULTIPLY", big, 0.85), g.math("MULTIPLY", mid, 0.42))
    tower = g.mapr(g.noise(pw, 1.0 / 340.0, 3, 0.5), 0.6, 0.78, 0.0, 0.22)
    thr = g.math("SUBTRACT", g.math("ADD", 0.6, g.math("MULTIPLY", g.math("POWER", h, 1.6), 0.36)), tower)
    base_fade = g.mapr(h, 0.0, 0.12)
    inside = g.mapr(h, 1.0, 0.98)
    dens = g.math("MULTIPLY", g.mapr(g.math("SUBTRACT", d, thr), 0.0, 0.10), g.math("MULTIPLY", base_fade, inside))
    dens = g.math("MULTIPLY", dens, float(A.get("cloud_density", "0.34")))
    # a thin haze over the sea: catches the god rays from the towers, softens the horizon
    dens = g.math("ADD", dens, g.math("MULTIPLY", g.mapr(p[2], top + 220.0, base), float(A.get("cloud_haze", "0.00004"))))
    dens = g.math("MULTIPLY", dens, 1.0)
    dens.node.name = "fade"                    # the journey fades the sea in and out (1 = the stills)
    vol = g.n("ShaderNodeVolumePrincipled", {"Color": (0.93, 0.92, 0.9), "Anisotropy": 0.72})
    g.link(dens, vol.inputs["Density"])
    g.out(volume=vol.outputs[0])
    return m


# ---------------------------------------------------------------- text masks (noren, sign)
FONT_NOREN = os.path.join(ASSETS, "fonts", "SchibstedGrotesk.ttf")  # the site's display face (OFL)
FONT_JP = os.path.join(ASSETS, "fonts", "NotoSerifJP-Bold.otf")       # 奉納 (OFL)


def render_masks(items):
    """White lettering on black, one PNG per item, rendered from a text object in its own scene
    (the build then starts a fresh scene). items: (key, text, width_m, height_m, cap_m, v_centre)."""
    sc = fresh_scene("masks")
    sc.render.engine = "CYCLES"
    sc.cycles.samples = 16
    sc.cycles.use_denoising = False
    sc.view_settings.view_transform = "Standard"
    sc.render.image_settings.file_format = "PNG"
    sc.render.image_settings.color_mode = "BW"
    w = bpy.data.worlds.new("black")
    sc.world = w
    bg = next(n for n in w.node_tree.nodes if n.type == "BACKGROUND")
    bg.inputs["Color"].default_value = (0, 0, 0, 1)
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    sc.collection.objects.link(cam)
    sc.camera = cam
    cam.data.type = "ORTHO"
    cam.data.sensor_fit = "HORIZONTAL"
    cu = bpy.data.curves.new("txt", "FONT")
    cu.align_x = "CENTER"
    cu.align_y = "CENTER"
    cu.space_character = 1.12
    txt = bpy.data.objects.new("txt", cu)
    sc.collection.objects.link(txt)
    em = new_mat("mask_white")
    g = G(em)
    g.out(g.n("ShaderNodeEmission", {"Color": (1, 1, 1), "Strength": 1.0}).outputs[0])
    cu.materials.append(em)
    os.makedirs(MASKS, exist_ok=True)
    paths = {}
    for key, text, wm, hm, cap, vc, font, bold in items:
        cu.font = bpy.data.fonts.load(font, check_existing=True)
        cu.body = text
        cu.size = cap / 0.72
        cu.space_line = 0.62 if "\n" in text else 1.0
        cu.offset = bold * cu.size
        bpy.context.view_layer.update()
        dim = txt.dimensions.x
        if dim > wm * 0.84:
            cu.size *= wm * 0.84 / dim
            cu.offset = bold * cu.size
            bpy.context.view_layer.update()
        if txt.dimensions.y > hm * 0.9:
            cu.size *= hm * 0.9 / txt.dimensions.y
            cu.offset = bold * cu.size
        txt.location = (0.0, (vc - 0.5) * hm, 0.0)
        cam.location = (0.0, 0.0, 5.0)
        cam.data.ortho_scale = wm
        sc.render.resolution_x = 2048
        sc.render.resolution_y = max(64, int(round(2048 * hm / wm)))
        sc.render.resolution_percentage = 100
        p = os.path.join(MASKS, f"{key}.png")
        sc.render.filepath = p
        bpy.ops.render.render(write_still=True)
        paths[key] = p
    return paths


# ---------------------------------------------------------------- geometry: path, stairs, terrain
def build_stairs(coll, m_step, m_flag):
    """One stone per tread (some split in two), flagstone rows on every landing."""
    rng = random.Random(5)
    mb = MB()
    for (s0, n, z0) in P.flights:
        for i in range(n):
            sf = s0 + i * T_TREAD
            top = z0 + (i + 1) * R_RISE + rng.uniform(-0.006, 0.006)
            h = R_RISE + 0.5
            depth = T_TREAD + 0.14
            fr = P.frame(sf, top - h / 2, yaw=radians(rng.uniform(-0.5, 0.5)))
            if rng.random() < 0.35:
                cut = rng.uniform(-0.35, 0.35)
                parts = [(-WALK, cut - 0.006), (cut + 0.006, WALK)]
            else:
                parts = [(-WALK, WALK)]
            for a, b in parts:
                bm = box_bm(b - a, depth, h, 0.022, 2, rng)
                mb.add_bm(bm, fr @ tm((a + b) / 2, depth / 2 - 0.01, 0), 0, rng.random())
    for (sa, sb, z) in P.landings:
        half = 1.45 if sa == 0.0 else WALK
        s = sa
        while s < sb - 0.05:
            dep = min(rng.uniform(0.42, 0.66), sb - s)
            k = rng.choice((2, 2, 3))
            cuts = sorted(rng.uniform(-half + 0.3, half - 0.3) for _ in range(k - 1))
            edges = [-half] + cuts + [half]
            for a, b in zip(edges[:-1], edges[1:]):
                hgt = 0.2
                top = z + rng.uniform(-0.005, 0.004)
                fr = P.frame(s + dep / 2, top - hgt / 2, yaw=radians(rng.uniform(-0.6, 0.6)))
                bm = box_bm(b - a - 0.014, dep - 0.014, hgt, 0.018, 2, rng)
                mb.add_bm(bm, fr @ tm((a + b) / 2, 0, 0), 1, rng.random())
            s += dep
    return mb.build("stairs", [m_step, m_flag], coll)


def build_terrain(coll, mat):
    xs = np.concatenate([P.x, [P.C.x - PW, P.C.x + PW]])
    ys = np.concatenate([P.y, [P.C.y - PD, P.C.y + PD]])
    x0, x1 = xs.min() - 80, xs.max() + 80
    y0, y1 = -50.0, ys.max() + 70
    res = 0.6
    nx, ny = int((x1 - x0) / res) + 1, int((y1 - y0) / res) + 1
    gx, gy = np.meshgrid(np.linspace(x0, x1, nx), np.linspace(y0, y1, ny))
    X, Y = gx.ravel(), gy.ravel()
    Z = ground_height(X, Y)
    verts = np.stack([X, Y, Z], 1)
    idx = np.arange(nx * ny).reshape(ny, nx)
    faces = np.stack([idx[:-1, :-1].ravel(), idx[:-1, 1:].ravel(), idx[1:, 1:].ravel(), idx[1:, :-1].ravel()], 1)
    me = bpy.data.meshes.new("terrain")
    me.from_pydata(verts.tolist(), [], faces.tolist())
    me.update()
    uv = me.uv_layers.new(name="UVMap")
    lv = faces.ravel()
    uv.data.foreach_set("uv", np.stack([X[lv], Y[lv]], 1).astype(np.float32).ravel())
    me.polygons.foreach_set("use_smooth", [True] * len(faces))
    me.materials.append(mat)
    ob = bpy.data.objects.new("terrain", me)
    coll.objects.link(ob)
    print(f"terrain {nx}x{ny}")
    return ob, (x0, x1, y0, y1)


def grid_mesh(name, X, Y, Z, nx, ny, mat, coll):
    verts = np.stack([X, Y, Z], 1)
    idx = np.arange(nx * ny).reshape(ny, nx)
    faces = np.stack([idx[:-1, :-1].ravel(), idx[:-1, 1:].ravel(), idx[1:, 1:].ravel(), idx[1:, :-1].ravel()], 1)
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts.tolist(), [], faces.tolist())
    me.update()
    me.polygons.foreach_set("use_smooth", [True] * len(faces))
    me.materials.append(mat)
    ob = bpy.data.objects.new(name, me)
    coll.objects.link(ob)
    return ob


def build_far(coll, mat, local_box):
    """The outer hills (continuing the hill's slopes, under the local terrain) and a ring of
    distant ranges whose peaks clear the cloud sea."""
    cx, cy = float(P.x.mean()), float(P.y.mean() + 40)
    n = 220
    gx, gy = np.meshgrid(np.linspace(cx - 1500, cx + 1500, n), np.linspace(cy - 1500, cy + 1500, n))
    X, Y = gx.ravel(), gy.ravel()
    Z, nz = ground(X, Y)
    big = np.array([mnoise.fractal(Vector((a * 0.004, b * 0.004, 1.7)), 0.5, 2.0, 5) for a, b in zip(X, Y)])
    r = np.hypot(X - cx, Y - cy)
    Z = Z + big * 45 * smooth(r, 150, 500) - 25 * smooth(r, 200, 900)
    x0, x1, y0, y1 = local_box
    inside = (X > x0 + 2) & (X < x1 - 2) & (Y > y0 + 2) & (Y < y1 - 2)
    Z = np.where(inside, Z - 6.0, Z)
    hills = grid_mesh("outer_hills", X, Y, Z, n, n, mat, coll)
    hills.visible_shadow = False  # the low golden-hour sun must clear the far terrain
    # the ring
    nr, na = 90, 420
    rr, aa = np.meshgrid(np.geomspace(1300, 9000, nr), np.linspace(0, 2 * pi, na))
    X = cx + rr.ravel() * np.cos(aa.ravel())
    Y = cy + rr.ravel() * np.sin(aa.ravel())
    R = rr.ravel()
    ridge = np.array([mnoise.ridged_multi_fractal(Vector((a * 0.00042, b * 0.00042, 0.0)), 0.9, 2.1, 6, 1.0, 2.0)
                      for a, b in zip(X, Y)])
    env = smooth(R, 1300, 2600) * (0.55 + 0.45 * smooth(R, 2600, 6000))
    Z = -40 + env * (ridge * 260.0)
    grid_mesh("ranges", X, Y, Z, nr, na, mat, coll).visible_shadow = False
    return hills


# ---------------------------------------------------------------- torii
def torii_mesh(name, m_red, m_black, Hp=2.75, half=PILLAR, r=0.12, ext=0.5, sori=0.10, seed=0):
    """Myojin-style Inari gate in local space (path frame: x across, y along, z up), origin at the
    ground on the path's centre line. Black kasagi and black nemaki, vermilion everything else."""
    rng = random.Random(seed)
    mb = MB()
    lean = radians(1.2)
    for sgn in (-1, 1):
        # hashira (slight batter: leaning in)
        bm = cyl_bm(r, r * 0.88, Hp + 0.3, 28, rng)
        mb.add_bm(bm, tm(sgn * half, 0, (Hp + 0.3) / 2 - 0.3, ry=-sgn * lean), 0)
        # nemaki: the black base
        bm = cyl_bm(r * 1.13, r * 1.13, 0.75, 28, rng)
        mb.add_bm(bm, tm(sgn * half, 0, 0.45 / 2 - 0.15, ry=-sgn * lean), 1)
        # daiwa ring under the shimaki
        bm = cyl_bm(r * 1.16, r * 1.16, 0.07, 28, rng)
        mb.add_bm(bm, tm(sgn * (half - sin(lean) * (Hp - 0.06)), 0, Hp - 0.06, ry=-sgn * lean), 0)
    # nuki: the tie beam through the pillars
    zn = Hp * 0.77
    bm = box_bm(2 * half + 0.42, 0.10, 0.16, 0.012, 2, rng)
    mb.add_bm(bm, tm(0, 0, zn), 0)
    # gakuzuka: the strut between nuki and shimaki
    bm = box_bm(0.13, 0.085, Hp - zn - 0.08, 0.008, 1, rng)
    mb.add_bm(bm, tm(0, 0, (zn + 0.08 + Hp) / 2), 0)

    def beam(x_half, z0, hgt, dep, mat, slant):
        nseg = 16
        bm = bmesh.new()
        rows = []
        for i in range(nseg + 1):
            x = -x_half + 2 * x_half * i / nseg
            t = max(0.0, (abs(x) - 0.25 * x_half) / (0.75 * x_half))
            lift = sori * t ** 2.2
            ring = []
            for (yy, zz) in ((-dep / 2, 0.0), (dep / 2, 0.0), (dep / 2, hgt), (-dep / 2, hgt)):
                xo = x + (slant * zz / hgt * (1 if x > 0 else -1) if i in (0, nseg) else 0.0)
                ring.append(bm.verts.new((xo, yy, z0 + zz + lift)))
            rows.append(ring)
        for a, b in zip(rows[:-1], rows[1:]):
            for k in range(4):
                bm.faces.new((a[k], a[(k + 1) % 4], b[(k + 1) % 4], b[k]))
        bm.faces.new(list(reversed(rows[0])))
        bm.faces.new(rows[-1])
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
        bmesh.ops.bevel(bm, geom=[e for e in bm.edges if len(e.link_faces) == 2 and
                                  e.calc_face_angle(0) > radians(40)], offset=0.012, segments=2,
                        profile=0.5, affect="EDGES", clamp_overlap=True)
        for f in bm.faces:
            f.smooth = False
        uv_box(bm, (2 * x_half, dep, hgt), (rng.uniform(0, 9), rng.uniform(0, 9)))
        mb.add_bm(bm, Matrix.Identity(4), mat)

    beam(half + ext * 0.62, Hp, 0.15, 0.16, 0, 0.0)          # shimaki
    beam(half + ext, Hp + 0.15, 0.17, 0.21, 1, 0.07)         # kasagi
    return mb.build(name, [m_red, m_black], bpy.context.scene.collection)


def place_torii(coll, variants):
    rng = random.Random(23)
    s = 12.6
    placed = 0
    while s < P.L - 2.0:
        if rng.random() < 0.025:
            s += rng.uniform(1.2, 2.4)          # a gap now and then, where the light pours in
            continue
        src = rng.choice(variants)
        ob = bpy.data.objects.new("torii", src.data)
        coll.objects.link(ob)
        sc = rng.uniform(0.97, 1.05)
        ob.matrix_world = P.frame(s, float(P.zr(s)) - 0.02, yaw=radians(rng.uniform(-0.7, 0.7))) @ \
            Matrix.Diagonal((1.0, 1.0, sc, 1.0))
        placed += 1
        s += 0.52 + rng.uniform(-0.02, 0.04)
    print("torii placed:", placed)


# ---------------------------------------------------------------- stone lantern (kasuga-doro)
GLOWS = []   # world centres of the lit fireboxes (exported for the real-time glow term)


def lantern(mb, m, matrix, h=2.1, rng=random, glow=None):
    """A kasuga-doro. With `glow` (an MB), the firebox opens: six stone posts around a warm paper
    core that goes into `glow` (an emissive mesh, so Cycles lights the paving with it)."""
    k = h / 2.1

    def hexa(r1, r2, hh, z):
        bm = cyl_bm(r1 * k, r2 * k, hh * k, 6, rng)
        for f in bm.faces:
            f.smooth = False
        mb.add_bm(bm, matrix @ tm(0, 0, (z + hh / 2) * k), 0)

    hexa(0.42, 0.40, 0.18, 0.0)          # kiso
    hexa(0.30, 0.34, 0.08, 0.18)
    bm = cyl_bm(0.13 * k, 0.15 * k, 0.78 * k, 20, rng)
    mb.add_bm(bm, matrix @ tm(0, 0, (0.26 + 0.39) * k), 0)  # sao
    hexa(0.24, 0.32, 0.16, 1.04)         # chudai
    if glow is None:
        hexa(0.24, 0.24, 0.34, 1.20)     # hibukuro
    else:
        for i in range(6):               # its posts, the paper core between them
            a = 2 * pi * (i + 0.5) / 6
            mb.add_bm(box_bm(0.07 * k, 0.07 * k, 0.34 * k, 0.006, 1, rng),
                      matrix @ tm(0.21 * k * cos(a), 0.21 * k * sin(a), 1.37 * k, rz=a), 0)
        bm = cyl_bm(0.19 * k, 0.19 * k, 0.32 * k, 6, rng)
        for f in bm.faces:
            f.smooth = False
        glow.add_bm(bm, matrix @ tm(0, 0, 1.37 * k), 0)
        GLOWS.append(tuple(matrix @ Vector((0, 0, 1.37 * k))))
    hexa(0.50, 0.12, 0.30, 1.54)         # kasa
    bm = cyl_bm(0.13 * k, 0.03 * k, 0.16 * k, 16, rng)
    mb.add_bm(bm, matrix @ tm(0, 0, 1.92 * k), 0)  # hoju


# ---------------------------------------------------------------- vegetation (Poly Haven)
def load_models():
    """Append the meshes we need; fix their texture paths to the downloaded copies."""
    want = {
        "fir_tree_01": ["fir_tree_01_a_LOD1", "fir_tree_01_b_LOD1", "fir_tree_01_c_LOD1",
                        "fir_tree_01_a_LOD0", "fir_tree_01_b_LOD0", "fir_tree_01_c_LOD0"],
        "tree_small_02": ["tree_small_02_LOD1"],
        "island_tree_02": ["island_tree_02_LOD0"],
        "fern_02": ["fern_02_a", "fern_02_b", "fern_02_c", "fern_02_d"],
        "rock_moss_set_01": [f"rock_moss_set_01_rock0{i}" for i in range(1, 7)],
    }
    meshes = {}
    for aid, names in want.items():
        path = os.path.join(ASSETS, MAN[aid]["blend"])
        with bpy.data.libraries.load(path, link=False) as (src, dst):
            dst.objects = [n for n in names if n in src.objects]
        for o in dst.objects:
            if o is not None and o.type == "MESH":
                me = o.data
                me.transform(Matrix.Diagonal((*o.scale, 1.0)))
                meshes[o.name] = me
                bpy.data.objects.remove(o)
        tex_dir = os.path.join(os.path.dirname(path), "textures")
        for im in bpy.data.images:
            if im.source == "FILE" and im.filepath and not os.path.exists(bpy.path.abspath(im.filepath)):
                cand = os.path.join(tex_dir, os.path.basename(im.filepath))
                if os.path.exists(cand):
                    im.filepath = cand
    for im in bpy.data.images:
        if im.source == "FILE" and im.filepath and not os.path.exists(bpy.path.abspath(im.filepath)):
            print("WARN missing image", im.name, im.filepath)
    print("models:", sorted(meshes))
    return meshes


def inst(coll, me, loc, rz=0.0, s=1.0, name="inst"):
    ob = bpy.data.objects.new(name, me)
    coll.objects.link(ob)
    ob.location = loc
    ob.rotation_euler = (0.0, 0.0, rz)
    ob.scale = (s, s, s)
    return ob


def sun_dir_h():
    return Vector((sin(radians(SUN_AZ)), cos(radians(SUN_AZ)), 0.0))


CAM04_LENS = (float(A.get("lens_l", "26.0")), float(A.get("lens_p", "23.0")))  # landscape h-fit, portrait v-fit
# the hand-off camera per orientation: aim point (across, along the axis, 1.5 m up) and distance back
# along the axis, always ~26 deg down. The phone frame is narrow: it aims between the dark stall and
# LE TIGRE CAKES (the clients' wing, left) so both stand whole in it; the pan carries it to the rest.
CAM04_VIEW = {"land": (float(A.get("aim_la", "0.0")), float(A.get("aim_lb", "1.6")), float(A.get("back_l", "24.5"))),
              "port": (float(A.get("aim_pa", "-1.8")), float(A.get("aim_pb", "3.6")), float(A.get("back_p", "29.0")))}


def cam04(kind="land"):
    a, b, back = CAM04_VIEW[kind]
    return (P.plaza(a, b - back, P.TOP + 1.5 + back * math.tan(radians(26.0))), P.plaza(a, b, P.TOP + 1.5))


CAM04_LOC = cam04("land")[0]
CAM04 = Vector((CAM04_LOC.x, CAM04_LOC.y, 0.0))


def corridors():
    """Gaps in the tall canopy toward the low sun, so it reaches the first gate, a stretch of
    the tunnel and the plaza (anchor, half-width, length). Low understorey stays: dapple."""
    s0, n, z0 = P.flights[5]
    return [(P.point(GATE_S, 0), 7.0, 150.0), (P.point(s0 + 2.0, 0), 4.5, 110.0),
            (P.point(s0 + 9.0, 0), 3.0, 110.0), (P.C.copy(), PW * 0.75, 170.0)]


def in_corridor(x, y, cors):
    d = sun_dir_h()
    for a, hw, ln in cors:
        v = Vector((x - a.x, y - a.y, 0.0))
        u = v.dot(d)
        if 0 < u < ln and abs(v.x * d.y - v.y * d.x) < hw + u * 0.04:
            return True
    return False


def ground_cover(coll, meshes):
    """Ferns over every visible patch of floor: the slopes along the walk and the ring of woods
    around the plaza, so no bare ground shows."""
    rng = random.Random(53)
    ferns = [meshes[f"fern_02_{v}"] for v in "abcd"]
    pts = []
    xs = np.concatenate([P.x, [P.C.x - 45, P.C.x + 45]])
    ys = np.concatenate([P.y, [P.C.y - 45, P.C.y + 45]])
    step = 0.85
    for y in np.arange(ys.min() - 25, ys.max() + 1, step):
        for x in np.arange(xs.min() - 30, xs.max() + 30, step):
            pts.append((x + rng.uniform(-0.4, 0.4), y + rng.uniform(-0.4, 0.4)))
    X = np.array([q[0] for q in pts])
    Y = np.array([q[1] for q in pts])
    PX, PY = P.x[::10], P.y[::10]
    dpath = np.empty_like(X)
    for c0 in range(0, len(X), 4000):
        dpath[c0:c0 + 4000] = np.sqrt(((X[c0:c0 + 4000, None] - PX[None]) ** 2 +
                                       (Y[c0:c0 + 4000, None] - PY[None]) ** 2).min(1))
    ox, oy = X - P.C.x, Y - P.C.y
    la = ox * P.right.x + oy * P.right.y
    lb = ox * P.fwd.x + oy * P.fwd.y
    dr = np.hypot(np.maximum(np.abs(la) - PW / 2, 0), np.maximum(np.abs(lb) - PD / 2, 0))
    keep = (((dpath > 1.7) & (dpath < 26)) | ((dr > 1.0) & (dr < 34))) & (dr > 0.9) & (dpath > 1.7)
    X, Y = X[keep], Y[keep]
    Z = ground_height(X, Y)
    for x, y, z in zip(X, Y, Z):
        inst(coll, rng.choice(ferns), (x, y, z - 0.04), rng.uniform(0, 6.3), rng.uniform(1.7, 3.4), "cover")
    print("ground cover:", len(X))


def scatter_forest(coll, meshes, box):
    rng = random.Random(31)
    cors = corridors()
    x0, x1, y0, y1 = box
    firs_far = [meshes[f"fir_tree_01_{v}_LOD1"] for v in "abc"]
    firs_near = [meshes[f"fir_tree_01_{v}_LOD0"] for v in "abc"]
    pts = []
    step = 6.2
    y = y0
    while y < y1:
        x = x0
        while x < x1:
            pts.append((x + rng.uniform(-2.6, 2.6), y + rng.uniform(-2.6, 2.6)))
            x += step
        y += step
    X = np.array([p[0] for p in pts])
    Y = np.array([p[1] for p in pts])
    nm = near_mask(X, Y)
    Z = ground_height(X, Y)
    PX, PY = P.x[::10], P.y[::10]
    dpath = np.sqrt(((X[:, None] - PX[None]) ** 2 + (Y[:, None] - PY[None]) ** 2).min(1))
    n = 0
    for x, y, z, m, dp in zip(X, Y, Z, nm, dpath):
        if m < 0.35 and dp < 3.2:
            continue
        if m < 0.05:
            continue
        if (Vector((x, y, 0)) - CAM04).length < 11.0:   # keep the plaza camera's sight-line clear
            continue
        if in_corridor(x, y, cors):
            if rng.random() < 0.35:   # only low understorey in the sun's way: dapple, not shade
                inst(coll, meshes["tree_small_02_LOD1"], (x, y, z - 0.2), rng.uniform(0, 2 * pi),
                     rng.uniform(1.0, 1.5), "dapple")
            continue
        near = dp < 16
        if (dp < 22 or m < 0.9) and rng.random() < 0.55:
            # evergreen broadleaf canopy close to the walk and around the plaza: low, full crowns
            inst(coll, meshes["tree_small_02_LOD1"], (x, y, z - 0.2), rng.uniform(0, 2 * pi),
                 rng.uniform(2.3, 3.3), "broadleaf")
            n += 1
            continue
        me = rng.choice(firs_near if near else firs_far)
        inst(coll, me, (x, y, z - 0.25), rng.uniform(0, 2 * pi), rng.uniform(0.85, 1.3), "fir")
        n += 1
    # broadleaf understorey close to the walk, a fern skirt and mossy rocks
    small = meshes["tree_small_02_LOD1"]
    ferns = [meshes[f"fern_02_{v}"] for v in "abcd"]
    rocks = [meshes[f"rock_moss_set_01_rock0{i}"] for i in range(1, 7)]
    s = 4.0
    while s < P.L:
        for side in (-1, 1):
            if rng.random() < 0.8:
                lat = side * rng.uniform(2.8, 9.0)
                p = P.point(s, 0, lat)
                if in_corridor(p.x, p.y, cors[:1]) or (side < 0 and rng.random() < 0.5) or \
                        (Vector((p.x, p.y, 0)) - CAM04).length < 11.0:
                    continue
                z = float(ground_height([p.x], [p.y])[0])
                inst(coll, small, (p.x, p.y, z - 0.1), rng.uniform(0, 6.3), rng.uniform(1.3, 2.0), "understorey")
        s += rng.uniform(2.6, 4.6)
    s = 2.0
    while s < P.L:
        side = rng.choice((-1, 1))
        lat = side * rng.uniform(1.45, 4.2)
        p = P.point(s, 0, lat)
        z = float(ground_height([p.x], [p.y])[0])
        if rng.random() < 0.12:
            inst(coll, rng.choice(rocks), (p.x, p.y, z - 0.25), rng.uniform(0, 6.3), rng.uniform(0.35, 0.8), "rock")
        else:
            inst(coll, rng.choice(ferns), (p.x, p.y, z - 0.02), rng.uniform(0, 6.3), rng.uniform(1.8, 3.2), "fern")
        s += rng.uniform(0.18, 0.45)
    s = 1.0
    while s < P.L:
        lat = rng.choice((-1, 1)) * rng.uniform(4.0, 22.0)
        p = P.point(s, 0, lat)
        z = float(ground_height([p.x], [p.y])[0])
        inst(coll, rng.choice(ferns), (p.x, p.y, z - 0.03), rng.uniform(0, 6.3), rng.uniform(1.8, 3.4), "fern_slope")
        s += rng.uniform(0.05, 0.16)
    print("trees:", n)


def scatter_outer(coll, meshes, local_box, outer):
    """Firs on the outer hills near the hill (LOD1), so no bare ground shows from the plaza."""
    rng = random.Random(41)
    x0, x1, y0, y1 = local_box
    firs = [meshes[f"fir_tree_01_{v}_LOD1"] for v in "abc"]
    cx, cy = float(P.x.mean()), float(P.y.mean() + 40)
    me_o = outer.data
    co = np.empty(len(me_o.vertices) * 3, dtype=np.float32)
    me_o.vertices.foreach_get("co", co)
    co = co.reshape(-1, 3)
    n = 0
    cors = corridors()
    for v in co:
        x, y, z = map(float, v)
        if x0 + 4 < x < x1 - 4 and y0 + 4 < y < y1 - 4:
            continue
        if in_corridor(x, y, cors):
            continue
        if math.hypot(x - cx, y - cy) > 520:
            continue
        for _ in range(3):
            jx, jy = x + rng.uniform(-7, 7), y + rng.uniform(-7, 7)
            inst(coll, rng.choice(firs), (jx, jy, z - 1.0), rng.uniform(0, 6.3), rng.uniform(1.1, 1.6),
                 "fir_o").visible_shadow = False
            n += 1
    print("outer trees:", n)


# ---------------------------------------------------------------- stalls
def halfcyl(r, length, n=8):
    """Half cylinder along +Y (0..length), arching up (+Z); UV u along, v around (metres)."""
    verts, faces, uvs = [], [], []
    for j in range(2):
        for i in range(n + 1):
            a = pi * i / n
            verts.append((r * cos(a), j * length, r * sin(a)))
    for i in range(n):
        a, b, c, d = i, i + 1, n + 1 + i + 1, n + 1 + i
        faces.append((a, d, c, b))
        uvs.append([(0, r * pi * i / n), (length, r * pi * i / n), (length, r * pi * (i + 1) / n),
                    (0, r * pi * (i + 1) / n)])
    for j in range(2):
        ring = list(range(j * (n + 1), j * (n + 1) + n + 1))
        faces.append(ring if j else list(reversed(ring)))
        uvs.append([(verts[k][0], verts[k][2]) for k in (ring if j else list(reversed(ring)))])
    return verts, faces, uvs


def kawara_roof(mb, frame, wr, ls, mat, rng):
    """Tiles on one slope. `frame`: slope space (x across, y up-slope from the eave, z out)."""
    pitch = 0.255
    cols = int(wr / pitch)
    x0 = -cols * pitch / 2
    course = 0.27
    rows = int(ls / course) + 1
    for rI in range(rows):
        y = rI * course
        bm = box_bm(cols * pitch + 0.05, course + 0.06, 0.018, 0.004, 1, rng)
        mb.add_bm(bm, frame @ tm(0, y + course / 2, 0.012, rx=radians(-3.0)), mat, rng.random())
        for c in range(cols + 1):
            v, f, u = halfcyl(0.052, course + 0.035, 8)
            mb.add_raw(v, f, u, mat, rng.random(), True,
                       frame @ tm(x0 + c * pitch, y - 0.01, 0.022, rx=radians(-2.5)))
    for c in range(cols + 1):   # eave discs (nokigawara)
        bm = cyl_bm(0.066, 0.066, 0.03, 16, rng)
        for f in bm.faces:
            f.smooth = False
        mb.add_bm(bm, frame @ tm(x0 + c * pitch, -0.02, 0.03, rx=radians(90)), mat, rng.random())
    bm = box_bm(cols * pitch + 0.06, 0.03, 0.05, 0.006, 1, rng)
    mb.add_bm(bm, frame @ tm(0, -0.025, 0.0), mat, rng.random())


def bark_roof(mb, frame, wr, ls, mat, rng):
    for k, (th, back) in enumerate(((0.06, 0.0), (0.05, 0.05), (0.045, 0.10))):
        bm = box_bm(wr - 0.02 * k, ls + 0.02 - back, th, 0.012, 2, rng)
        mb.add_bm(bm, frame @ tm(0, (ls - back) / 2 + back, 0.03 + k * 0.05), mat, rng.random())


def build_stall(coll, name, W, D, mats, roof="kawara", dark=False, rng=None, noren=None, sign=None,
                over=0.55, rod_z=2.42):
    """A wooden stall in local space: front faces -Y, floor at z = 0 (the plaza). mats: dict.
    `over`: eave overhang past the posts; `rod_z`: height of the noren rod."""
    rng = rng or random.Random(hash(name) & 0xffff)
    mb = MB()
    MS = ["struct", "boards", "lacquer", "roof", "stone", "rod", "ceramic", "ceramic2"]
    I = {k: i for i, k in enumerate(MS)}
    z0 = 0.14
    # plinth
    mb.add_bm(box_bm(W + 0.4, D + 0.4, z0 + 0.06, 0.02, 2, rng), tm(0, 0, (z0 - 0.06) / 2), I["stone"])
    zb = 2.52
    px, py = W / 2 - 0.08, D / 2 - 0.08
    for sx in (-1, 1):
        for sy in (-1, 1):
            mb.add_bm(box_bm(0.14, 0.14, zb - z0, 0.012, 2, rng), tm(sx * px, sy * py, (z0 + zb) / 2), I["struct"])
    for sy in (-1, 1):   # keta
        mb.add_bm(box_bm(W + 0.62, 0.14, 0.19, 0.012, 2, rng), tm(0, sy * py, zb + 0.095), I["struct"])
    for sx in (-1, 1):   # hari
        mb.add_bm(box_bm(0.13, D + 0.18, 0.17, 0.012, 2, rng), tm(sx * px, 0, zb + 0.085), I["struct"])
    # gable posts, ridge beam
    rise = 0.82 + 0.1 * D / 2.4
    zr = zb + 0.19 + rise
    for sx in (-1, 1):
        mb.add_bm(box_bm(0.10, 0.10, rise - 0.1, 0.008, 1, rng), tm(sx * px, 0, zb + 0.19 + (rise - 0.1) / 2),
                  I["struct"])
    mb.add_bm(box_bm(W + 0.62, 0.12, 0.14, 0.01, 2, rng), tm(0, 0, zr - 0.13), I["struct"])
    # gable boards (triangles)
    for sx in (-1, 1):
        x = sx * (px + 0.02)
        e = D / 2 + 0.02
        v = [(x, -e, zb + 0.19), (x, e, zb + 0.19), (x, 0, zr - 0.06)]
        mb.add_raw(v, [(0, 1, 2) if sx > 0 else (2, 1, 0)], [[(-e, 0), (e, 0), (0, rise)] if sx > 0
                                                            else [(0, rise), (e, 0), (-e, 0)]], I["boards"],
                   rng.random())
    # roof slopes
    ye = D / 2 + over
    ze = zb + 0.19 - over * rise / (D / 2)
    wr = W + 0.95
    for sy in (-1, 1):
        a = Vector((0, -sy * ye, ze))
        b = Vector((0, 0, zr))
        t = (b - a).normalized()
        xax = Vector((1, 0, 0))
        nrm = xax.cross(t)
        if nrm.z < 0:
            nrm = -nrm
            xax = -xax
        ls = (b - a).length
        fr = Matrix.Identity(4)
        for i in range(3):
            fr[i][0], fr[i][1], fr[i][2], fr[i][3] = xax[i], t[i], nrm[i], a[i]
        # rafters and roof board
        nraf = int(wr / 0.32)
        for k in range(nraf + 1):
            xk = -wr / 2 + 0.1 + k * (wr - 0.2) / nraf
            mb.add_bm(box_bm(0.05, ls, 0.06, 0.006, 1, rng), fr @ tm(xk, ls / 2, -0.07), I["struct"])
        mb.add_bm(box_bm(wr, ls + 0.04, 0.03, 0.006, 1, rng), fr @ tm(0, ls / 2, -0.025), I["boards"])
        if roof == "kawara":
            kawara_roof(mb, fr, wr, ls, I["roof"], rng)
        else:
            bark_roof(mb, fr, wr, ls, I["roof"], rng)
    # ridge
    if roof == "kawara":
        for k in range(3):
            mb.add_bm(box_bm(wr + 0.04, 0.26 - 0.03 * k, 0.045, 0.006, 1, rng), tm(0, 0, zr + 0.05 + 0.045 * k),
                      I["roof"])
        v, f, u = halfcyl(0.085, wr + 0.06, 10)
        mb.add_raw(v, f, u, I["roof"], 0.5, True, tm(-(wr + 0.06) / 2, 0, zr + 0.17, rz=radians(-90)))
        for sx in (-1, 1):
            mb.add_bm(box_bm(0.10, 0.30, 0.40, 0.03, 3, rng), tm(sx * (wr / 2 + 0.04), 0, zr + 0.2), I["roof"])
    else:
        mb.add_bm(box_bm(wr + 0.04, 0.34, 0.12, 0.03, 3, rng), tm(0, 0, zr + 0.1), I["roof"])
        mb.add_bm(box_bm(wr + 0.08, 0.16, 0.06, 0.01, 2, rng), tm(0, 0, zr + 0.19), I["struct"])
    # back wall, side walls, lattice
    mb.add_bm(box_bm(W - 0.14, 0.05, zb - z0, 0.006, 1, rng), tm(0, py, (z0 + zb) / 2), I["boards"])
    for sx in (-1, 1):
        mb.add_bm(box_bm(0.05, D - 0.16, 0.95, 0.006, 1, rng), tm(sx * px, 0, z0 + 0.475), I["boards"])
        for zz in (z0 + 0.95, zb - 0.06):
            mb.add_bm(box_bm(0.06, D - 0.16, 0.05, 0.006, 1, rng), tm(sx * px, 0, zz), I["struct"])
        nb = int((D - 0.2) / 0.1)
        for k in range(nb):
            yk = -D / 2 + 0.16 + k * (D - 0.32) / (nb - 1)
            mb.add_bm(box_bm(0.03, 0.035, zb - z0 - 1.0, 0.004, 1, rng), tm(sx * px, yk, (z0 + 0.98 + zb) / 2),
                      I["struct"])
    yf = -py
    if not dark:
        # counter: boarded front, lacquered top
        mb.add_bm(box_bm(W - 0.3, 0.52, 0.88, 0.008, 1, rng), tm(0, yf + 0.3, z0 + 0.44), I["boards"])
        mb.add_bm(box_bm(W - 0.14, 0.66, 0.05, 0.012, 2, rng), tm(0, yf + 0.27, z0 + 0.905), I["lacquer"])
        # shelves and wares (anonymous: boxes and ceramic jars)
        for zz in (1.38, 1.86):
            mb.add_bm(box_bm(W - 0.5, 0.3, 0.035, 0.005, 1, rng), tm(0, py - 0.2, zz), I["struct"])
            x = -W / 2 + 0.45
            while x < W / 2 - 0.45:
                kind = rng.random()
                if kind < 0.45:
                    h = rng.uniform(0.14, 0.3)
                    bm = cyl_bm(rng.uniform(0.06, 0.1), rng.uniform(0.05, 0.09), h, 20, rng)
                    mb.add_bm(bm, tm(x, py - 0.2, zz + 0.0175 + h / 2), I["ceramic" if rng.random() < 0.6
                                                                          else "ceramic2"])
                    x += 0.25
                else:
                    w = rng.uniform(0.16, 0.32)
                    h = rng.uniform(0.1, 0.22)
                    mb.add_bm(box_bm(w, 0.22, h, 0.006, 1, rng), tm(x + w / 2 - 0.08, py - 0.2, zz + 0.0175 + h / 2),
                              I["boards"])
                    x += w + 0.1
        # noren rod and brackets
        bm = cyl_bm(0.018, 0.018, W - 0.06, 16, rng)
        mb.add_bm(bm, tm(0, yf - 0.1, rod_z, ry=radians(90)), I["rod"])
        for sx in (-1, 1):
            mb.add_bm(box_bm(0.04, 0.12, 0.04, 0.004, 1, rng), tm(sx * (px - 0.1), yf - 0.05, rod_z), I["struct"])
    else:
        # amado: board shutters across the front, a kanban above
        nb = int((2 * px - 0.14) / 0.18)
        for k in range(nb):
            xk = -px + 0.07 + (k + 0.5) * (2 * px - 0.14) / nb
            mb.add_bm(box_bm((2 * px - 0.14) / nb - 0.008, 0.035, zb - z0 - 0.04, 0.004, 1, rng),
                      tm(xk, yf - 0.02, (z0 + zb) / 2), I["boards"])
        for zz in (z0 + 0.25, 1.3, zb - 0.25):
            mb.add_bm(box_bm(2 * px - 0.1, 0.03, 0.07, 0.004, 1, rng), tm(0, yf - 0.06, zz), I["struct"])
    ob = mb.build(name, [mats[k] for k in MS], coll)
    extra = []
    if noren is not None:
        extra.append(build_noren(coll, name + "_noren", W - 0.16, NOREN_DROP, rod_z, yf - 0.1, noren, rng))
    if sign is not None:
        sw, sh = 2.4, 0.46
        mb2 = MB()
        bm = box_bm(sw, 0.06, sh, 0.012, 2, rng)
        # UV 0..1 on the front face for the lettering
        uvl = bm.loops.layers.uv.active
        for f in bm.faces:
            for l in f.loops:
                l[uvl].uv = ((l.vert.co.x + sw / 2) / sw, (l.vert.co.z + sh / 2) / sh)
        mb2.add_bm(bm, tm(0, yf - 0.1, 1.98), 0)
        so = mb2.build(name + "_sign", [sign], coll)
        extra.append(so)
    return ob, extra


def build_noren(coll, name, Wn, drop, ztop, y, mat, rng, panels=4):
    """Split curtain (4 panels): each row integrates a fold angle so the cloth never stretches
    (3d-cloth-material rule 1); folds deepen toward the hem, a slight sway per panel."""
    gap = 0.03
    pw = (Wn - gap * (panels - 1)) / panels
    nx, nz = 30, 34
    verts, faces, uvs = [], [], []
    for p in range(panels):
        cx = -Wn / 2 + p * (pw + gap) + pw / 2
        ph = rng.uniform(0, 2 * pi)
        lam = rng.uniform(0.2, 0.26)
        sway = rng.uniform(-0.07, 0.07)
        base = len(verts)
        for j in range(nz + 1):
            v = 1.0 - j / nz
            env = 0.3 + 0.7 * (1 - v) ** 0.8
            a = 0.5 * env
            xs, ys = [0.0], [0.0]
            ds = pw / nx
            for i in range(nx):
                s = (i + 0.5) * ds
                al = a * (sin(2 * pi * s / lam + ph) + 0.16 * sin(4 * pi * s / lam + 0.8 + ph))
                xs.append(xs[-1] + ds * cos(al))
                ys.append(ys[-1] + ds * sin(al))
            span = xs[-1]
            ym = sum(ys) / len(ys)
            for i in range(nx + 1):
                verts.append((cx - span / 2 + xs[i], y + (ys[i] - ym) * 0.8 + sway * (1 - v) ** 1.6,
                              ztop - (1 - v) * drop))
        for j in range(nz):
            for i in range(nx):
                a0 = base + j * (nx + 1) + i
                b0 = a0 + nx + 1
                faces.append((a0, a0 + 1, b0 + 1, b0))
                uu = [(cx - pw / 2 + ii * pw / nx + Wn / 2) / Wn for ii in (i, i + 1, i + 1, i)]
                vv = [1 - jj / nz for jj in (j, j, j + 1, j + 1)]
                uvs.append(list(zip(uu, vv)))
    mb = MB()
    mb.add_raw(verts, faces, uvs, 0, 0.5, True)
    ob = mb.build(name, [mat], coll)
    so = ob.modifiers.new("thickness", "SOLIDIFY")
    so.thickness = 0.004
    so.offset = 0.0
    return ob


# ---------------------------------------------------------------- the build
def build():
    t0 = time.time()
    global MAN
    MAN = manifest()
    projects = read_projects()
    print("projects:", [p["name"] for p in projects])
    NW, ND = 3.6 - 0.16, NOREN_DROP
    items = [(f"noren_{i}", p["name"], NW, ND, 0.30, 0.45, FONT_NOREN, 0.0) for i, p in enumerate(projects)]  # long names fit to width
    items.append(("sign_tu_negocio", "TU NEGOCIO", 2.4, 0.46, 0.28, 0.5, FONT_NOREN, 0.0))
    items.append(("hono", "奉\n納", INS_W, INS_H, 0.15, 0.5, FONT_JP, 0.0))
    items.append(("blank", " ", 0.4, 0.3, 0.1, 0.5, FONT_NOREN, 0.0))
    masks = render_masks(items)
    global INSCRIPTION
    INSCRIPTION = masks["hono"]

    sc = fresh_scene("torii")
    use_gpu(sc)
    root = sc.collection
    c_path = collection("path")
    c_torii = collection("torii")
    c_forest = collection("forest")
    c_plaza = collection("plaza")
    c_far = collection("far")
    c_sky = collection("sky")

    m_step = mat_stone("stair_stone", "rock_surface", (1.0, 0.97, 0.93), moss=0.8, value=0.95)
    m_flag = mat_stone("flagstone", "rock_surface", (0.95, 0.95, 0.95), moss=0.6, value=0.85, scale=1.4)
    m_ground = mat_ground("forest_floor")
    m_red = mat_torii_red("torii_vermilion")
    m_black = mat_torii_black("torii_black")
    m_far = mat_far("far_forest")
    m_pave = mat_stone("plaza_paving", "grey_stone_path", (1.0, 0.94, 0.86), moss=1.0, value=0.72, scale=0.9, worn=True)
    m_wall = mat_stone("retaining_wall", "japanese_stone_wall", (1, 1, 1), moss=0.7, value=0.95)
    m_granite = mat_stone("granite", "rock_surface", (0.95, 0.94, 0.92), moss=0.5, value=1.5, scale=0.6)
    m_sando = mat_stone("sando_slab", "rock_surface", (0.98, 0.97, 0.95), moss=0.3, value=1.25, scale=1.2)
    m_cedar = mat_wood("cedar_struct", "#c49a6c", "#8d6440", 0.52, grime=0.6)
    m_cedar_dark = mat_wood("charred_struct", "#1a1511", "#0e0b08", 0.9, charred=True)
    m_boards = mat_planks("cedar_boards", "japanese_cedar_planks", (0.92, 0.86, 0.78), rot=radians(90), value=0.85)
    m_boards_dark = mat_planks("charred_boards", "black_painted_planks", (1, 1, 1), rot=radians(90), value=0.55)
    m_lacq = mat_lacquer("urushi")
    m_kawara = mat_kawara("kawara")
    m_kawara_dark = mat_kawara("kawara_dark", 0.6)
    m_bark = mat_bark_roof("hiwada")
    m_rod = mat_wood("bamboo_rod", "#b39a62", "#8a7343", 0.42)
    m_cer1 = mat_plain("glaze_ame", (0.09, 0.035, 0.012), rough=0.18, coat=0.6, noise_scale=6)
    m_cer2 = mat_plain("glaze_white", (0.62, 0.60, 0.55), rough=0.25, coat=0.4, noise_scale=8)

    # path, terrain, torii
    build_stairs(c_path, m_step, m_flag)
    terrain, box = build_terrain(c_path, m_ground)
    outer = build_far(c_far, m_far, box)
    v1 = torii_mesh("torii_a", m_red, m_black, seed=1)
    v2 = torii_mesh("torii_b", m_red, m_black, Hp=2.9, seed=2)
    v3 = torii_mesh("torii_c", m_red, m_black, Hp=2.65, ext=0.45, seed=3)
    gate = torii_mesh("torii_gate", m_red, m_black, Hp=4.3, half=1.72, r=0.19, ext=0.85, sori=0.16, seed=4)
    for o in (v1, v2, v3, gate):
        sc.collection.objects.unlink(o)
        c_torii.objects.link(o)
    v1.matrix_world = P.frame(12.6 - 0.62, -0.02)  # the variant objects stand at the tunnel mouth too
    v2.location = (0, 0, -500)
    v3.location = (0, 0, -500)
    v2.hide_render = v3.hide_render = True
    gate.matrix_world = P.frame(GATE_S, -0.02)
    place_torii(c_torii, [v1, v2, v3])

    # stone lanterns: forecourt and plaza entrance
    mb = MB()
    lrng = random.Random(9)
    for side in (-1, 1):
        lantern(mb, m_granite, P.frame(3.2, -0.04, side * 2.35), 2.2, lrng)
    mb.build("lanterns", [m_granite], c_plaza)

    # vegetation
    meshes = load_models()
    scatter_forest(c_forest, meshes, box)
    scatter_outer(c_forest, meshes, box, outer)
    ground_cover(c_forest, meshes)

    # the plaza
    build_plaza(c_plaza, meshes, projects, masks, dict(
        pave=m_pave, wall=m_wall, granite=m_granite, sando=m_sando, cedar=m_cedar, cedar_dark=m_cedar_dark,
        boards=m_boards, boards_dark=m_boards_dark, lacq=m_lacq, kawara=m_kawara, kawara_dark=m_kawara_dark,
        bark=m_bark, rod=m_rod, cer1=m_cer1, cer2=m_cer2))

    # clouds
    cb, ct = P.TOP + 95.0, P.TOP + 175.0
    bpy.ops.mesh.primitive_cube_add(size=2.0, location=(float(P.x.mean()), float(P.y.mean()), (cb + ct) / 2))
    cl = bpy.context.active_object
    cl.name = "cloud_sea"
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=False)
    cl.location.z = (cb + ct + 240.0) / 2
    cl.scale = (6000.0, 6000.0, (ct + 240.0 - cb) / 2)
    for c in cl.users_collection:
        c.objects.unlink(cl)
    c_sky.objects.link(cl)
    cl.data.materials.append(mat_clouds("cloud_sea", cb, ct))
    cl["cloud_base"], cl["cloud_top"] = cb, ct

    # air: shafts along the lower path and over the plaza (each visible only in its shots)
    s5 = P.flights[5][0] + 12.0
    xs = [P.at(t)[0] for t in np.linspace(-2, s5, 30)]
    ys = [P.at(t)[1] for t in np.linspace(-2, s5, 30)]
    air_box(c_sky, "air_path", Vector((min(xs) - 22, min(ys) - 14, -3.0)),
            Vector((max(xs) + 22, max(ys) + 6, float(P.zr(s5)) + 22.0)), float(A.get("air", "0.0022")))
    air_box(c_sky, "air_plaza", P.C + Vector((-24, -24, -4.0)), P.C + Vector((24, 24, 16.0)),
            float(A.get("air_plaza", "0.0014")))
    back0 = P.C + P.fwd * (PD / 2 + 1.0)
    air_box(c_sky, "air_back", back0 + Vector((-40, 0, -12.0)),
            P.C + P.fwd * (PD / 2 + 40.0) + Vector((40, 0, 22.0)), float(A.get("air_back", "0.0045")),
            depth=(back0, P.fwd, 32.0, P.TOP), aniso=float(A.get("air_back_g", "0.35")))
    setup_world(sc)
    sc["path_L"], sc["path_top"] = P.L, P.TOP
    os.makedirs(OUT, exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=BLEND, compress=False)
    print(f"built {BLEND} in {time.time() - t0:.0f}s")


def plaza_slots(projects):
    """Every slot of both wings: wing, index in the wing, arc angle, plaza (a, b), yaw, roof and the
    project index in `projects` standing there (None = an empty, dressed plot)."""
    out = []
    for wing, spec in WINGS.items():
        members = [i for i, p in enumerate(projects) if p["kind"] == wing]
        if len(members) > len(spec["slots"]):
            raise SystemExit(f"wing {wing}: {len(members)} projects, {len(spec['slots'])} slots; add a slot to WINGS")
        for k, (deg, roof) in enumerate(spec["slots"]):
            th = radians(deg * spec["side"])
            a, b = ARC_R * sin(th), ARC_O + ARC_R * cos(th)
            yaw = math.degrees(math.atan2(-a, b - ARC_FACE))   # front (sin yaw, -cos yaw) toward ARC_FACE
            out.append(dict(wing=wing, k=k, deg=deg * spec["side"], a=a, b=b, yaw=yaw, roof=roof,
                            project=members[k] if k < len(members) else None))
    return out


def build_plaza(coll, meshes, projects, masks, M):
    """A tight, enclosed square (17 x 15 m): the dark stall at the head on the arrival axis with
    the sacred camphor beside it, the stalls close around, old irregular paving with mossy
    joints, raked gravel, lanterns, a water basin, pots, benches and unlit paper lanterns."""
    rng = random.Random(77)
    T = P.TOP
    mb = MB()
    bm = box_bm(PW, PD, 0.3, 0.02, 2, rng)
    uvl = bm.loops.layers.uv.active
    for f in bm.faces:
        for l in f.loops:
            l[uvl].uv = (l.vert.co.x, l.vert.co.y)
    mb.add_bm(bm, Matrix.Identity(4), 0)
    mb.build("plaza_paving", [M["pave"]], coll).matrix_world = P.plaza_frame(0, 0, 0, T - 0.15)
    mb = MB()
    for (a, b, w, d) in ((0, -PD / 2 - 0.3, PW + 1.2, 0.6), (0, PD / 2 + 0.3, PW + 1.2, 0.6),
                         (-PW / 2 - 0.3, 0, 0.6, PD), (PW / 2 + 0.3, 0, 0.6, PD)):
        mb.add_bm(box_bm(w, d, 2.4, 0.03, 2, rng), P.plaza_frame(a, b, 0, T - 1.15), 0, rng.random())
    walls = mb.build("plaza_wall", [M["wall"]], coll)
    cut = bpy.data.objects.new("wall_cut", bpy.data.meshes.new("wall_cut"))
    bmc = box_bm(3.4, 3.0, 4.0)
    bmc.to_mesh(cut.data)
    bmc.free()
    coll.objects.link(cut)
    cut.matrix_world = P.plaza_frame(0, -PD / 2 - 0.3, 0, T)
    cut.hide_render = cut.hide_viewport = True
    mod = walls.modifiers.new("gap", "BOOLEAN")
    mod.object = cut
    mod.operation = "DIFFERENCE"
    mod.solver = "EXACT"
    # sando to the dark stall's platform
    mb = MB()
    b = -PD / 2 + 0.05
    row = 0
    end = {"lantern": COURT_B - COURT_R - 0.05, "koi": POND_B - pond_r(-pi / 2) - 0.5}.get(CENTRE, DARK_B - 2.6)
    while b < end:
        dep = 0.62
        if row % 2 == 0:
            parts = [(-0.8, 0.8)]
        else:
            c = rng.uniform(-0.3, 0.3)
            parts = [(-0.8, c - 0.006), (c + 0.006, 0.8)]
        for a0, a1 in parts:
            bm = box_bm(a1 - a0 - 0.012, dep - 0.012, 0.12, 0.012, 2, rng)
            mb.add_bm(bm, P.plaza_frame((a0 + a1) / 2, b + dep / 2, rng.uniform(-0.5, 0.5), T - 0.04), 0,
                      rng.random())
        b += dep
        row += 1
    mb.build("sando", [M["sando"]], coll)
    # moss beds flanking the sando: no kerb. Each bed is a height field (a noise-warped mound) that
    # sinks under the paving where it falls below zero, so the paving cuts an irregular edge and
    # the fine noise leaves moss islands in the joints around it: the moss bleeds into the stone.
    bed = MB()
    moss_m = mat_moss("moss_mound")
    rocks = [meshes[f"rock_moss_set_01_rock0{i}"] for i in range(1, 7)]
    ferns = [meshes[f"fern_02_{v}"] for v in "abcd"]
    for sx in (-1, 1):
        cx, cy = sx * 2.35, (-3.6 if CENTRE == "koi" else -2.2)
        moss_field(bed, P.plaza_frame(cx, cy, 0, T), 2.9, 4.2, 0.82, 1.36, sx * 7.0)
        for (ra, rb, rs) in ((cx - sx * 0.35, cy + 0.6, 0.32), (cx + sx * 0.3, cy - 0.7, 0.22)):
            q = P.plaza(ra, rb)
            inst(coll, rng.choice(rocks), (q.x, q.y, T - 0.02), rng.uniform(0, 6.3), rs, "bed_rock")
        for _ in range(7):
            q = P.plaza(cx + rng.uniform(-0.6, 0.6), cy + rng.uniform(-1.1, 1.1))
            inst(coll, rng.choice(ferns), (q.x, q.y, T + 0.04), rng.uniform(0, 6.3), rng.uniform(0.9, 1.4), "bed_fern")
    bed.build("moss_beds", [moss_m], coll)

    mats = dict(struct=M["cedar"], boards=M["boards"], lacquer=M["lacq"], roof=M["kawara"], stone=M["granite"],
                rod=M["rod"], ceramic=M["cer1"], ceramic2=M["cer2"])
    mats_bark = dict(mats, roof=M["bark"])
    dmats = dict(struct=M["cedar_dark"], boards=M["boards_dark"], lacquer=M["lacq"], roof=M["kawara_dark"],
                 stone=M["granite"], rod=M["rod"], ceramic=M["cer1"], ceramic2=M["cer2"])
    # the dark stall at the head, on the arrival axis, on a two-step platform
    global MASK_BLANK
    MASK_BLANK = masks["blank"]
    if CENTRE == "dark":
        mb = MB()
        for (w, d, h) in ((6.2, 4.9, 0.18), (5.6, 4.3, 0.36)):
            mb.add_bm(box_bm(w, d, h, 0.03, 2, rng), P.plaza_frame(0, DARK_B - 0.15, 0, T - 0.02 + h / 2), 0,
                      rng.random())
        mb.build("dark_platform", [M["granite"]], coll)
        sign = mat_sign("tu_negocio_sign", masks["sign_tu_negocio"])
        ob, extra = build_stall(coll, "stall_tu_negocio", 4.4, 2.8, dmats, "kawara", dark=True,
                                rng=random.Random(5), sign=sign)
        for o in [ob] + extra:
            o.matrix_world = P.plaza_frame(0, DARK_B, 0, T + 0.34)
    eaves = []                                   # each stall's front eave centre (for the chochin strings)
    # the wings: a stall on every slot that has a project, an empty dressed plot on the rest
    gmb = MB()                                   # every lit lantern's paper core, one emissive mesh
    gmoss, gbench = MB(), MB()                   # the spare slots' gardens
    GLOWS.clear()
    paper = mat_paper("chochin_paper", glow=STALL_GLOW["chochin"])
    lmb = MB()
    dmb, bmb, smb, pad, emb = MB(), MB(), MB(), MB(), MB()
    for sl in plaza_slots(projects):
        fr = P.plaza_frame(sl["a"], sl["b"], sl["yaw"], T)
        slot_pad(pad, fr, rng, small=sl["project"] is None)
        marker = bpy.data.objects.new(f"slot_{sl['wing']}_{sl['k']}", None)   # the slot, for later stalls
        coll.objects.link(marker)
        marker.matrix_world = fr
        for key in ("wing", "k", "deg", "roof"):
            marker[key] = sl[key]
        if sl["project"] is None:                    # a spare slot: a small garden, ready for a stall
            garden_plot(coll, meshes, fr, rng, gmoss, gbench, emb, gmb)
            continue
        i = sl["project"]
        pj = projects[i]
        a, b, yaw, roof = sl["a"], sl["b"], sl["yaw"], sl["roof"]
        marker["project"] = pj["slug"] or pj["name"]
        fab = mat_fabric(f"noren_{i}", pj["dye"], pj["ink"], masks[f"noren_{i}"], 3.6 - 0.16, NOREN_DROP)
        ob, extra = build_stall(coll, f"stall_{i}", 3.6, 2.4, mats_bark if roof == "bark" else mats, roof,
                                rng=random.Random(100 + i), noren=fab, over=STALL_OVER, rod_z=NOREN_ROD)
        fr = P.plaza_frame(a, b, yaw, T)
        for o in [ob] + extra:
            o.matrix_world = fr
        ob["project"] = pj["name"]
        ob["slug"], ob["wing"] = pj["slug"] or "", sl["wing"]
        eaves.append(fr @ Vector((0.0, -1.5, 2.62)))    # the eave's edge, above the noren rod
        # a soft warm light under the eave, over the counter (one small area light per stall)
        ld = bpy.data.lights.new(f"stall_lamp_{i}", "AREA")
        ld.shape, ld.size, ld.size_y = "RECTANGLE", 2.9, 0.5
        ld.energy, ld.color = STALL_GLOW["stall"], LAMP_COLOR
        lo = bpy.data.objects.new(f"stall_lamp_{i}", ld)
        coll.objects.link(lo)
        lo.matrix_world = fr @ tm(0, -0.75, 2.12)        # faces down (-Z): the counter and the shelves
        lo.visible_camera = False
        # one unlit paper lantern under the eave, a pot by the counter
        side = -1 if i % 2 else 1
        for sx in (-1, 1):                       # paper lanterns along the eave, unlit by day
            chochin(lmb, fr @ tm(sx * 1.98, -1.32, 2.02), rng)
        pot(coll, meshes, fr @ tm(-side * 1.3, -1.85, 0.0), M, rng)
        # one cluster at a front corner: crates, the basket against them, the sign standing out
        S = Matrix.Scale(PROP_SCALE, 4)
        crates(dmb, fr @ tm(side * 1.55, -1.95, 0.0, rz=radians(side * 6)) @ S, rng)
        basket(bmb, fr @ tm(side * 0.88, -2.0, 0.0) @ S, rng)
        stand_sign(smb, fr @ tm(side * 1.25, -2.75, 0.0, rz=radians(side * 22)) @ S, rng)
    if CENTRE == "lantern":
        great_lantern(coll, M, eaves, lmb, gmb, rng)
    elif CENTRE == "koi":
        koi_pond(coll, meshes, M, random.Random(53))
    lmb.build("chochin", [paper, M["cer1"]], coll)
    dmb.build("crates", [M["cedar"]], coll)
    bmb.build("baskets", [mat_weave("bamboo_weave")], coll)
    smb.build("stand_signs", [M["cedar"], M["lacq"]], coll)
    pad.build("slot_pads", [M["granite"], M["pave"]], coll)
    emb.build("slot_lanterns", [M["granite"]], coll)
    gmoss.build("garden_moss", [moss_m], coll)
    gbench.build("garden_benches", [M["cedar"]], coll)
    # the dividers: a low stone wall with a lantern between the head and each wing
    wmb, wl = MB(), MB()
    for sx in ((-1, 1) if CENTRE != "koi" else ()):
        th = radians(sx * DIVIDER_DEG)
        d = Vector((sin(th), cos(th), 0.0))
        for r0, r1 in ((6.2, 9.6),):
            rm = (r0 + r1) / 2
            fr = P.plaza_frame(rm * d.x, ARC_O + rm * d.y, -math.degrees(th), T)
            wmb.add_bm(box_bm(0.42, r1 - r0, 0.62, 0.04, 2, rng), fr @ tm(0, 0, 0.31), 0, rng.random())
            wmb.add_bm(box_bm(0.52, r1 - r0 + 0.1, 0.08, 0.02, 2, rng), fr @ tm(0, 0, 0.66), 0, rng.random())
        lantern(wl, M["granite"], P.plaza_frame(5.6 * d.x, ARC_O + 5.6 * d.y, 0, T - 0.02), 1.9, rng, glow=gmb)
    wmb.build("wing_walls", [M["wall"]], coll)
    wl.build("wing_lanterns", [M["granite"]], coll)
    leaves(coll, rng)
    # the sacred camphor beside the head, with its shimenawa
    island = meshes["island_tree_02_LOD0"]
    tp = P.plaza(0.0, 10.4) if CENTRE in ("lantern", "koi") else P.plaza(-5.6, 11.2)   # closes the head on the axis
    ts = 3.3
    inst(coll, island, (tp.x, tp.y, T - 0.02), 2.4, ts, "camphor")
    rr = trunk_radius(island, 0.36) * ts
    shimenawa(coll, Vector((tp.x, tp.y, T + 0.36 * ts)), rr, rng)
    ring = MB()
    for k in range(22):
        ang = 2 * pi * k / 22
        ring.add_bm(box_bm(0.42, 0.2, 0.22, 0.04, 2, rng),
                    Matrix.Translation((tp.x + 1.55 * cos(ang), tp.y + 1.55 * sin(ang), T + 0.07)) @
                    Matrix.Rotation(ang + pi / 2, 4, "Z"), 0, rng.random())
    ring.build("camphor_kerb", [M["granite"]], coll)
    bed = MB()
    bed.add_bm(cyl_bm(1.5, 1.5, 0.16, 40, rng), Matrix.Translation((tp.x, tp.y, T + 0.03)), 0)
    bed.build("camphor_moss", [mat_moss("moss_bed")], coll)
    # stone lanterns: the entrance pair and a pair before the dark stall
    mb = MB()
    for sx in (-1, 1):
        lantern(mb, M["granite"], P.plaza_frame(sx * 1.75, -PD / 2 - 0.7, 0, T - 0.02), 2.2, rng, glow=gmb)
        hb = 7.6 if CENTRE == "koi" else DARK_B - 3.4          # koi: they flank the camphor, clear of the pond
        lantern(mb, M["granite"], P.plaza_frame(sx * 2.4 if CENTRE == "koi" else sx * 2.2, hb, 0, T - 0.02), 1.9, rng,
                glow=gmb)
    mb.build("plaza_lanterns", [M["granite"]], coll)
    gmb.build("lantern_glow", [mat_lamp("lantern_lamp", STALL_GLOW["lantern"])], coll)
    bpy.context.scene["lantern_glows"] = [c for p in GLOWS for c in p]
    # chozubachi: a stone water basin by the entrance, bamboo spout and ladles
    chozuya(coll, P.plaza_frame(-3.8, -PD / 2 + 1.8, 25.0, T), M, rng)
    # benches facing the gravel
    mb = MB()
    for (a, b, yaw) in BENCHES:
        fr = P.plaza_frame(a, b, yaw, T)
        mb.add_bm(box_bm(1.6, 0.4, 0.07, 0.012, 2, rng), fr @ tm(0, 0, 0.44), 0, rng.random())
        for sx in (-1, 1):
            mb.add_bm(box_bm(0.09, 0.34, 0.40, 0.008, 1, rng), fr @ tm(sx * 0.62, 0, 0.2), 0, rng.random())
    mb.build("benches", [M["cedar"]], coll)
    # pruned shrubs and ferns at the edges, small trees in the corners
    shrub = tamamono_mesh(mat_shrub("pruned_shrub"))
    ferns = [meshes[f"fern_02_{v}"] for v in "abcd"]
    small = meshes["tree_small_02_LOD1"]
    for (a, b) in ((2.95, PD / 2 - 0.7), (-PW / 2 + 0.8, -PD / 2 + 0.8), (PW / 2 - 0.8, -PD / 2 + 0.8),
                   (PW / 2 - 0.7, -1.95), (-PW / 2 + 0.9, -4.4), (1.4, -PD / 2 + 0.7)):
        q = P.plaza(a, b)
        inst(coll, shrub, (q.x, q.y, T - 0.05), rng.uniform(0, 6.3), rng.uniform(0.85, 1.2), "tamamono")
        for _ in range(3):
            q = P.plaza(a + rng.uniform(-0.6, 0.6), b + rng.uniform(-0.4, 0.4))
            inst(coll, rng.choice(ferns), (q.x, q.y, T - 0.02), rng.uniform(0, 6.3), rng.uniform(1.0, 1.6), "fern")
    for (a, b) in ((PW / 2 - 0.9, PD / 2 - 0.6),):
        q = P.plaza(a, b)
        inst(coll, small, (q.x, q.y, T - 0.02), rng.uniform(0, 6.3), 1.9, "plaza_small_tree")
    # a folded cloth left on a bench
    cb = MB()
    fr = P.plaza_frame(*BENCHES[0], T)
    cb.add_bm(box_bm(0.42, 0.3, 0.05, 0.02, 3, rng), fr @ tm(0.35, 0.0, 0.5, rz=radians(8)), 0)
    cb.build("bench_cloth", [mat_fabric("furoshiki", "#2b3a5c", "#e9e1d0", MASK_BLANK, 0.42, 0.3)], coll)
    enclosure(coll, meshes, M, random.Random(31))


def pond_ring(n=96, grow=0.0):
    return [(cos(2 * pi * k / n) * (pond_r(2 * pi * k / n) + grow),
             POND_B + sin(2 * pi * k / n) * (pond_r(2 * pi * k / n) + grow)) for k in range(n)]


def koi_pond(coll, meshes, M, rng):
    """The plaza's heart (mock-up): an organic koi pond on the axis. The paving and the terrain are
    cut, a basin falls to a pebble floor with faked caustics, a glass-and-absorption water body
    (transparent to shadow rays so the sun reaches the floor), a natural stone edge, koi, lily
    pads and two stepping stones."""
    T = P.TOP
    # cut the paving (boolean) and drop the terrain under the pond
    cut = MB()
    ring = pond_ring(96, 0.06)
    cut.add_raw([(a, b, -1.5) for a, b in ring] + [(a, b, 1.0) for a, b in ring],
                [list(range(95, -1, -1)), list(range(96, 192))] +
                [(k, (k + 1) % 96, 96 + (k + 1) % 96, 96 + k) for k in range(96)],
                [[(0, 0)] * 96, [(0, 0)] * 96] + [[(0, 0)] * 4] * 96, 0, 0.5, False, P.plaza_frame(0, 0, 0, T))
    co = cut.build("pond_cut", [M["pave"]], coll)
    co.hide_render = co.hide_viewport = True
    pave = bpy.data.objects["plaza_paving"]
    mod = pave.modifiers.new("pond", "BOOLEAN")
    mod.object, mod.operation, mod.solver = co, "DIFFERENCE", "EXACT"
    ter = bpy.data.objects.get("terrain")
    if ter is not None:
        n = len(ter.data.vertices)
        v = np.empty(n * 3, dtype=np.float64)
        ter.data.vertices.foreach_get("co", v)
        v = v.reshape(-1, 3)
        d = v[:, :2] - np.array([P.C.x, P.C.y])
        a = d @ np.array([P.right.x, P.right.y])
        b = d @ np.array([P.fwd.x, P.fwd.y])
        near = (np.abs(a) < POND_RA + 2) & (np.abs(b - POND_B) < POND_RB + 2)
        idx = np.where(near)[0]
        drop = [i for i in idx if in_pond(a[i], b[i], 0.9)]
        v[drop, 2] = np.minimum(v[drop, 2], T + POND_FLOOR - 1.0)
        ter.data.vertices.foreach_set("co", v.ravel())
        ter.data.update()
    # basin: polar rings from the rim (just outside the cut) to the centre
    nr, nt = 14, 96
    verts, faces, uvs = [], [], []
    for j in range(nr + 1):
        f = j / nr                                       # 0 rim .. 1 centre
        for k in range(nt):
            th = 2 * pi * k / nt
            r = (pond_r(th) + 0.1) * (1 - f) ** 0.9
            # the rim drops to a shallow pebble shelf (~8 cm of water), then shelves down to the deep middle
            z = float(np.interp(f, (0.0, 0.04, 0.1, 0.3, 1.0), (0.01, -0.2, -0.26, POND_FLOOR, POND_FLOOR)))  # a narrow shelf
            z += 0.04 * mnoise.noise(Vector((cos(th) * 2, sin(th) * 2, f * 3)))
            verts.append((cos(th) * r, POND_B + sin(th) * r, z))
    verts.append((0.0, POND_B, POND_FLOOR))
    for j in range(nr):
        for k in range(nt):
            q = (j * nt + k, j * nt + (k + 1) % nt, (j + 1) * nt + (k + 1) % nt, (j + 1) * nt + k)
            faces.append(q)
            uvs.append([(verts[c][0], verts[c][1]) for c in q])
    bas = MB()
    bas.add_raw(verts[:-1], faces, uvs, 0, 0.5, True, P.plaza_frame(0, 0, 0, T))
    bas.build("pond_basin", [mat_pond_floor("pond_floor")], coll)
    # water: a closed body from just below the floor to the surface
    wr = pond_ring(96, -0.04)                     # inside the basin wall at the surface
    wb = MB()
    wb.add_raw([(a, b, POND_FLOOR - 0.08) for a, b in wr] + [(a, b, POND_SURF) for a, b in wr],
               [list(range(95, -1, -1)), list(range(96, 192))] +
               [(k, (k + 1) % 96, 96 + (k + 1) % 96, 96 + k) for k in range(96)],
               [[(a, b) for a, b in wr][::-1], [(a, b) for a, b in wr]] + [[(0, 0)] * 4] * 96, 0, 0.5, False,
               P.plaza_frame(0, 0, 0, T))
    wb.build("pond_water", [mat_pond_water("pond_water")], coll)
    # the natural stone edge: flat edge stones straddling the rim, a few mossy boulders, ferns
    rocks = [meshes[f"rock_moss_set_01_rock0{i}"] for i in range(1, 7)]
    ferns = [meshes[f"fern_02_{v}"] for v in "abcd"]
    eb = MB()
    th = 0.0
    while th < 2 * pi - 0.05:                             # irregular, rounded stones of mixed sizes
        w = rng.uniform(0.32, 0.85)
        r = pond_r(th) + rng.uniform(-0.02, 0.1)
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=2, radius=0.5)
        for v in bm.verts:
            n = mnoise.fractal(v.co * 2.5 + Vector((th * 3, 0, 0)), 0.6, 2.0, 3)
            v.co = v.co + v.co.normalized() * n * 0.12
        uv_box(bm, (1, 1, 1))
        fr = P.plaza_frame(cos(th) * r, POND_B + sin(th) * r, math.degrees(th) + 90 + rng.uniform(-30, 30), T - 0.06)
        eb.add_bm(bm, fr @ Matrix.Diagonal((w, w * rng.uniform(0.55, 0.8), rng.uniform(0.22, 0.38), 1.0)), 0, rng.random())
        th += (w * 0.82) / max(pond_r(th), 0.5)
    stone = mat_stone("pond_stone", "rock_surface", (0.92, 0.9, 0.84), moss=1.0, value=0.62, scale=0.8)
    eb.build("pond_edge", [stone], coll)
    for th, s_ in ((2.2, 0.8), (2.9, 0.55), (0.35, 0.7), (4.2, 0.5), (5.6, 0.6), (1.2, 0.45), (3.6, 0.5)):
        r = pond_r(th) + 0.25
        q = P.plaza(cos(th) * r, POND_B + sin(th) * r)
        inst(coll, rng.choice(rocks), (q.x, q.y, T - 0.05), rng.uniform(0, 6.3), s_, "pond_rock")
        for _ in range(2):
            q2 = P.plaza(cos(th) * (r + 0.35) + rng.uniform(-0.3, 0.3), POND_B + sin(th) * (r + 0.35) + rng.uniform(-0.3, 0.3))
            inst(coll, rng.choice(ferns), (q2.x, q2.y, T), rng.uniform(0, 6.3), rng.uniform(0.8, 1.1), "pond_fern")
    # stepping stones from the path's end into the pond
    sb = MB()
    nb = POND_B - pond_r(-pi / 2)
    for (a, b, r_) in ((0.15, nb + 0.75, 0.3), (-0.35, nb + 1.5, 0.27)):
        bm = cyl_bm(r_, r_ * 1.08, 0.02 - POND_FLOOR, 11, rng)
        for vv in bm.verts:
            vv.co.x *= 1 + 0.12 * mnoise.noise(vv.co * 5)
            vv.co.y *= 1 + 0.12 * mnoise.noise(vv.co * 5 + Vector((3, 1, 0)))
        sb.add_bm(bm, P.plaza_frame(a, b, rng.uniform(0, 90), T + (0.02 + POND_FLOOR) / 2), 0, rng.random())
    sb.build("stepping_stones", [stone], coll)
    # lily pads (and one bud)
    lb = MB()
    for (a, b, r_) in ((2.9, POND_B + 1.4, 0.26), (3.3, POND_B + 0.6, 0.2), (2.4, POND_B + 2.0, 0.17),
                       (-3.0, POND_B - 0.8, 0.24), (-3.4, POND_B - 0.1, 0.18), (-0.9, POND_B + 2.5, 0.21)):
        bm = cyl_bm(r_, r_, 0.006, 28, rng)
        notch = [vv for vv in bm.verts if math.atan2(vv.co.y, vv.co.x) > -0.2 and math.atan2(vv.co.y, vv.co.x) < 0.2
                 and math.hypot(vv.co.x, vv.co.y) > 0.5 * r_]
        for vv in notch:                                 # the pad's slit, pulled to the centre
            vv.co.x *= 0.05
            vv.co.y *= 0.05
        lb.add_bm(bm, P.plaza_frame(a, b, rng.uniform(0, 360), T + POND_SURF + 0.004), 0, rng.random())
    lb.add_bm(cyl_bm(0.05, 0.015, 0.09, 10, rng), P.plaza_frame(2.95, POND_B + 1.35, 0, T + POND_SURF + 0.05), 1)
    lb.build("lily_pads", [mat_lily("lily_pad"), mat_plain("lily_bud", (0.85, 0.42, 0.55), rough=0.5)], coll)
    # koi: kohaku, sanke and ogon, swimming at a few depths
    kb = MB()
    kinds = ["kohaku", "sanke", "ogon", "kohaku", "sanke", "kohaku", "ogon", "sanke", "kohaku"]
    placed = []
    for i, kind in enumerate(kinds):
        for _ in range(60):
            th = rng.uniform(0, 2 * pi)
            r = pond_r(th) * rng.uniform(0.1, 0.55)       # over the deep middle
            a, b = cos(th) * r, POND_B + sin(th) * r
            if all(math.hypot(a - pa, b - pb) > 0.8 for pa, pb in placed):
                break
        placed.append((a, b))
        L = rng.uniform(0.75, 1.0)                       # big koi, readable from the hand-off height
        z = T + rng.uniform(-0.26, -0.2)
        koi(kb, P.plaza_frame(a, b, rng.uniform(0, 360), z), L, rng.uniform(-0.5, 0.5), ("kohaku", "sanke", "ogon").index(kind), rng)
    kb.build("koi", [mat_koi("koi_kohaku", 0), mat_koi("koi_sanke", 1), mat_koi("koi_ogon", 2), mat_koi_fin("koi_fin")], coll)
    print(f"koi pond: {len(kinds)} koi, 6 lily pads, 2 stepping stones")


def koi(mb, fr, L, bend, kind, rng):
    """A low-poly koi (original): a tapered, slightly bent body along +X (head), a forked tail and
    two pectoral fins. `kind` 0 kohaku, 1 sanke, 2 ogon (material index); fins use index 3."""
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=14, v_segments=8, radius=0.5)
    for v in bm.verts:
        t = v.co.x + 0.5                                 # 0 tail .. 1 head
        f = 0.32 + 0.68 * float(smooth(t, 0.0, 0.55))
        x = v.co.x * L
        v.co = Vector((x, v.co.y * 0.22 * L * f, v.co.z * 0.18 * L * f))   # half-width 0.11 L, half-height 0.09 L
        v.co.y += bend * (x / L) ** 2 * L * 0.6
    for f_ in bm.faces:
        f_.smooth = True
    uv_box(bm, (L, 0.2, 0.2))
    mb.add_bm(bm, fr, kind, rng.random())
    tx, ty = -L / 2, bend * 0.25 * L * 0.6
    tail = [(tx + 0.01, ty, 0.0), (tx - 0.16 * L / 0.5, ty + 0.11 * L / 0.5 + bend * 0.04, 0.012),
            (tx - 0.09 * L / 0.5, ty, 0.0), (tx - 0.16 * L / 0.5, ty - 0.11 * L / 0.5 + bend * 0.04, -0.012)]
    mb.add_raw(tail, [(0, 1, 2, 3)], [[(0, 0), (1, 0), (1, 1), (0, 1)]], 3, 0.5, False, fr)
    for sy in (-1, 1):
        px, py = 0.16 * L, sy * 0.06 * L
        fin = [(px, py, -0.01), (px - 0.07 * L, py + sy * 0.12 * L, -0.03), (px - 0.12 * L, py + sy * 0.03 * L, -0.02)]
        mb.add_raw(fin, [(0, 1, 2) if sy > 0 else (2, 1, 0)], [[(0, 0), (1, 0), (1, 1)]], 3, 0.5, False, fr)


def mat_koi(name, kind):
    """Koi skin: kohaku (white, red patches), sanke (kohaku + small black spots), ogon (gold, metallic)."""
    m = new_mat(name)
    g = G(m)
    o = g.coords()["Object"]
    if kind == 2:
        sheen = g.mapr(g.noise(o, 30.0, 3, 0.5), 0.3, 0.7, 0.0, 1.0)
        col = g.mix(sheen, (0.62, 0.36, 0.06), (0.85, 0.6, 0.16))
        g.out(g.bsdf(color=col, metal=0.75, rough=0.28, coat=0.6, coat_rough=0.08))
        return m
    white, red, black = (0.82, 0.8, 0.74), (0.62, 0.07, 0.02), (0.02, 0.018, 0.016)
    patch = g.mapr(g.noise(o, 5.5, 2, 0.5, dist=0.4), 0.5, 0.56)
    col = g.mix(patch, white, red)
    if kind == 1:
        spot = g.mapr(g.noise(o, 14.0, 2, 0.5, dist=0.3), 0.64, 0.68)
        col = g.mix(spot, col, black)
    scale = g.mapr(g.n("ShaderNodeTexVoronoi", {"Scale": 140.0}).outputs["Distance"], 0.0, 0.6, 0.0, 1.0)
    g.out(g.bsdf(color=col, rough=0.35, coat=0.7, coat_rough=0.05, sss=0.1, sss_radius=(0.1, 0.05, 0.03),
                 normal=g.bump(scale, 0.15, 0.002)))
    return m


def mat_koi_fin(name):
    m = new_mat(name)
    g = G(m)
    g.out(g.bsdf(color=(0.85, 0.8, 0.72), rough=0.4, trans=0.5, alpha=0.75))
    return m


def mat_lily(name):
    m = new_mat(name)
    g = G(m)
    o = g.coords()["Object"]
    vein = g.n("ShaderNodeTexWave", {"Scale": 30.0, "Distortion": 2.0}, wave_type="RINGS")
    g.link(o, vein.inputs["Vector"])
    col = g.mix(g.mapr(g.noise(o, 8.0, 3, 0.5), 0.3, 0.7), (0.05, 0.13, 0.03), (0.12, 0.22, 0.05))
    g.out(g.bsdf(color=col, rough=0.3, coat=0.5, normal=g.bump(vein.outputs["Fac"], 0.1, 0.002)))
    return m


def mat_pond_floor(name):
    """Dark pebbled floor, mossy toward the walls, with a faked caustic net (two voronoi edge layers
    drifting against each other) brightening it where the sun reaches through the water."""
    m = new_mat(name)
    g = G(m)
    o = g.coords()["Object"]
    vec = g.vmath("SCALE", o, scale=0.9)
    col, rough, nor, _ = pbr(g, "rock_surface", vec, 1.2)
    shallow = g.mapr(g.xyz(o)[2], P.TOP + POND_FLOOR + 0.05, P.TOP - 0.18, 0.0, 1.0)
    col = g.mix(shallow, g.mix(0.5, col, (0.07, 0.075, 0.065), "MULTIPLY"), g.mix(0.3, col, (0.4, 0.4, 0.38), "MULTIPLY"))
    col = g.mix(g.mapr(g.noise(o, 1.2, 3, 0.6), 0.4, 0.7, 0.0, 0.7), col, (0.02, 0.05, 0.012))
    cs = []
    for sc, off in ((3.2, (0.0, 0.0, 0.0)), (4.1, (1.7, 0.6, 0.3))):
        v = g.n("ShaderNodeTexVoronoi", {"Scale": sc}, feature="DISTANCE_TO_EDGE")
        g.link(g.vmath("ADD", o, off), v.inputs["Vector"])
        cs.append(g.mapr(v.outputs["Distance"], 0.0, 0.06, 1.0, 0.0))
    caustic = g.math("MULTIPLY", g.math("ADD", cs[0], cs[1]), float(A.get("caustic", "2.2")))
    col = g.mix(g.math("MINIMUM", caustic, 1.0), col, g.mix(0.5, col, (1.0, 0.9, 0.7), "MULTIPLY"), "ADD")
    g.out(g.bsdf(color=col, rough=0.8, normal=nor))
    return m


def mat_pond_water(name):
    """Still water: a glass surface (IOR 1.333, fine ripples) that reflects the sky and the stalls,
    transparent to shadow rays (no caustic paths needed: the floor fakes them), and a green-brown
    absorption volume for depth."""
    m = new_mat(name)
    g = G(m)
    o = g.coords()["Object"]
    rip = g.noise(g.vmath("MULTIPLY", o, (1.0, 1.0, 0.0)), 9.0, 3, 0.55)
    glass = g.bsdf(color=(1.0, 1.0, 1.0), rough=0.0, trans=1.0, spec=1.0, normal=g.bump(rip, 0.025, 0.004))
    nt = m.node_tree
    nt.nodes[-1].inputs["IOR"].default_value = 1.333
    lp = g.n("ShaderNodeLightPath")
    tr = g.n("ShaderNodeBsdfTransparent").outputs[0]
    mix = g.n("ShaderNodeMixShader")
    g.link(lp.outputs["Is Shadow Ray"], mix.inputs[0])
    g.link(glass, mix.inputs[1])
    g.link(tr, mix.inputs[2])
    # clear, deep pond water: teal-green absorption that deepens toward the middle, and a faint
    # teal in-scatter so the body of water has its own colour instead of the floor's
    ab = g.n("ShaderNodeVolumeAbsorption", {"Color": (0.3, 0.62, 0.55), "Density": float(A.get("pond_density", "2.0"))})
    sc_ = g.n("ShaderNodeVolumeScatter", {"Color": (0.16, 0.45, 0.4), "Density": float(A.get("pond_scatter", "0.12")),
                                         "Anisotropy": 0.3})
    vol = g.n("ShaderNodeAddShader")
    g.link(ab.outputs[0], vol.inputs[0])
    g.link(sc_.outputs[0], vol.inputs[1])
    g.out(mix.outputs[0], vol.outputs[0])
    return m


def great_lantern(coll, M, eaves, lmb, gmb, rng):
    """The plaza's heart (mock-up): a great kasuga-doro on a round stone court at the centre of the
    axis, its firebox lit, and from short bamboo poles around it one sagging string of small paper
    chochin to each stall's front eave, so every project hangs from the centre."""
    T = P.TOP
    c = P.plaza(0.0, COURT_B)
    court = MB()
    court.add_bm(cyl_bm(COURT_R, COURT_R, 0.07, 64, rng), Matrix.Translation((c.x, c.y, T + 0.0)), 0)
    for k in range(36):                                              # its granite kerb
        ang = 2 * pi * k / 36
        court.add_bm(box_bm(0.42, 0.22, 0.12, 0.03, 2, rng),
                     Matrix.Translation((c.x + COURT_R * cos(ang), c.y + COURT_R * sin(ang), T + 0.05)) @
                     Matrix.Rotation(ang + pi / 2, 4, "Z"), 1, rng.random())
    court.build("lantern_court", [M["sando"], M["granite"]], coll)
    mb = MB()
    for (w, h, z) in ((1.9, 0.18, 0.0), (1.4, 0.18, 0.18)):          # a two-step stone plinth
        mb.add_bm(box_bm(w, w, h, 0.03, 2, rng), P.plaza_frame(0.0, COURT_B, 0, T + z + h / 2), 0, rng.random())
    lantern(mb, M["granite"], P.plaza_frame(0.0, COURT_B, 0, T + 0.36), GREAT_H, rng, glow=gmb)
    mb.build("great_lantern", [M["granite"]], coll)
    poles, cords = MB(), MB()
    n_lamps = 0
    for e in eaves:
        d = Vector((e.x - c.x, e.y - c.y, 0.0)).normalized()
        base = c + d * (COURT_R - 0.35)
        top = Vector((base.x, base.y, T + POLE_H))
        poles.add_bm(cyl_bm(0.035, 0.03, POLE_H, 10, rng), Matrix.Translation((base.x, base.y, T + POLE_H / 2)), 0)
        # catenary-ish: a parabola sagging SAG below the chord
        n = 28
        pts = []
        for k in range(n + 1):
            t = k / n
            p = top.lerp(e, t)
            p.z -= 4 * STRING_SAG * t * (1 - t)
            pts.append(p)
        for p0, p1 in zip(pts, pts[1:]):
            seg = p1 - p0
            m = Matrix.Translation((p0 + p1) / 2) @ Vector((0, 0, 1)).rotation_difference(seg.normalized()).to_matrix().to_4x4()
            cords.add_bm(cyl_bm(0.008, 0.008, seg.length, 5, rng), m, 0)
        L = sum((p1 - p0).length for p0, p1 in zip(pts, pts[1:]))
        k = 0.45
        while k < L - 1.6:                         # none over the last 1.6 m: the noren stay clear
            acc, q = 0.0, pts[-1]
            for p0, p1 in zip(pts, pts[1:]):
                sl = (p1 - p0).length
                if acc + sl >= k:
                    q = p0.lerp(p1, (k - acc) / sl)
                    break
                acc += sl
            chochin(lmb, Matrix.Translation(q - Vector((0, 0, 0.17))) @ Matrix.Scale(0.5, 4), rng)
            n_lamps += 1
            k += 0.85
    poles.build("string_poles", [M["rod"]], coll)
    cords.build("strings", [M["lacq"]], coll)
    print(f"great lantern: {len(eaves)} strings, {n_lamps} chochin")


GREAT_H = float(A.get("great_h", "3.0"))   # the great toro's height (m)
POLE_H = float(A.get("pole_h", "3.5"))     # the string poles around its court
STRING_SAG = float(A.get("sag", "0.45"))


# ---------------------------------------------------------------- the enclosure
FENCE_H = 1.05        # tamagaki height above the wall top
ENTRANCE_HALF = 1.9   # the gap on the arrival axis (the wall's own cut is 3.4 m)


def perimeter(step, out=0.0, skip_entrance=True):
    """Points along the plaza's edge (a, b, outward normal (na, nb), side index), `out` metres past
    the wall's centre line, every `step` metres; the entrance gap is left open."""
    hw, hd = PW / 2 + 0.3 + out, PD / 2 + 0.3 + out
    sides = (((-hw, -hd), (hw, -hd), (0, -1)), ((hw, -hd), (hw, hd), (1, 0)),
             ((hw, hd), (-hw, hd), (0, 1)), ((-hw, hd), (-hw, -hd), (-1, 0)))
    pts = []
    for si, ((a0, b0), (a1, b1), nrm) in enumerate(sides):
        L = math.hypot(a1 - a0, b1 - b0)
        n = max(1, int(round(L / step)))
        for k in range(n):
            t = (k + 0.5) / n
            a, b = a0 + (a1 - a0) * t, b0 + (b1 - b0) * t
            if skip_entrance and si == 0 and abs(a) < ENTRANCE_HALF + 0.4:
                continue
            pts.append((a, b, nrm, si))
    return pts


def enclosure(coll, meshes, M, rng):
    """A low tamagaki on the retaining wall all round (open at the entrance), and a dense ring of
    clipped shrubs and small trees on the slope just outside it, so the hill's fall never shows
    from the plaza camera at any pan. On the sun side (the golden-hour sun rakes in from the SW)
    the ring stays low: its tops stop ~1.3 m above the paving, so no long new shadow crosses the
    square; on the other sides small trees rise behind the shrubs."""
    T = P.TOP
    top = T + 0.05                                       # the wall's top
    fb = MB()
    hw, hd = PW / 2 + 0.3, PD / 2 + 0.3
    sides = (((-hw, -hd), (hw, -hd)), ((hw, -hd), (hw, hd)), ((hw, hd), (-hw, hd)), ((-hw, hd), (-hw, -hd)))
    for si, ((a0, b0), (a1, b1)) in enumerate(sides):
        L = math.hypot(a1 - a0, b1 - b0)
        yaw = math.degrees(math.atan2(b1 - b0, a1 - a0))
        runs = [(0.0, L)]
        if si == 0:                                      # the entrance: two runs either side of the gap
            runs = [(0.0, L / 2 - ENTRANCE_HALF), (L / 2 + ENTRANCE_HALF, L)]
        for (s0, s1) in runs:
            n_bays = max(1, int(round((s1 - s0) / 1.8)))
            bay = (s1 - s0) / n_bays
            for k in range(n_bays + 1):                  # posts (hashira), slightly proud of the rails
                t = (s0 + k * bay) / L
                fr = P.plaza_frame(a0 + (a1 - a0) * t, b0 + (b1 - b0) * t, yaw, top)
                fb.add_bm(box_bm(0.1, 0.1, FENCE_H + 0.06, 0.008, 1, rng), fr @ tm(0, 0, (FENCE_H + 0.06) / 2), 0,
                          rng.random())
            ln = s1 - s0
            tm_ = (s0 + ln / 2) / L
            fr = P.plaza_frame(a0 + (a1 - a0) * tm_, b0 + (b1 - b0) * tm_, yaw, top)
            fb.add_bm(box_bm(ln + 0.16, 0.13, 0.07, 0.01, 2, rng), fr @ tm(0, 0, FENCE_H + 0.02), 0, rng.random())  # kasagi
            fb.add_bm(box_bm(ln, 0.05, 0.06, 0.005, 1, rng), fr @ tm(0, 0, FENCE_H - 0.12), 0, rng.random())        # nuki
            fb.add_bm(box_bm(ln, 0.05, 0.06, 0.005, 1, rng), fr @ tm(0, 0, 0.16), 0, rng.random())
            n_sl = int(ln / 0.15)
            for k in range(n_sl):                        # the boards, a hand's gap between them
                x = -ln / 2 + (k + 0.5) * ln / n_sl
                if min(abs(x - (-ln / 2 + j * ln / max(1, int(round(ln / 1.8))))) for j in range(int(round(ln / 1.8)) + 1)) < 0.08:
                    continue                             # not through a post
                fb.add_bm(box_bm(0.075, 0.02, FENCE_H - 0.2, 0.003, 1, rng), fr @ tm(x, 0.0, 0.1 + (FENCE_H - 0.2) / 2),
                          0, rng.random())
    fb.build("fence", [M["cedar"]], coll)

    # the ring: rows of clipped shrubs on the slope, their tops near the paving's level
    sun = sun_dir_h()
    smb = MB()
    shrub_bm = _ring_shrub_bm()
    small = meshes["tree_small_02_LOD1"]
    n_shrub = n_tree = 0
    # rows outward from the wall: their tops a little above the paving near the fence and falling
    # away with the slope, so from above they read as one leafy canopy past the fence
    for row, (out, step, lift) in enumerate(((0.9, 1.25, 0.55), (2.3, 1.45, 0.45), (3.8, 1.6, 0.2), (5.4, 1.8, -0.15))):
        for (a, b, (na, nb), si) in perimeter(step, out):
            a += rng.uniform(-0.25, 0.25) * abs(nb)
            b += rng.uniform(-0.25, 0.25) * abs(na)
            a += na * rng.uniform(-0.2, 0.25)
            b += nb * rng.uniform(-0.2, 0.25)
            q = P.plaza(a, b)
            zg = float(ground_height(np.array([q.x]), np.array([q.y]))[0])
            nw = P.right * na + P.fwd * nb
            sunny = nw.dot(sun) > 0.25
            peak = T + (lift if sunny else lift + 0.35) + rng.uniform(-0.3, 0.3)
            w = rng.uniform(1.8, 2.6)
            cap = 0.55 * w                               # the visible crown: a flattened dome
            h = peak - zg
            if h < 0.5:
                continue
            # a stem mass from the ground up to the crown (hidden by the neighbours), the dome on top
            m = Matrix.Translation((q.x, q.y, zg - 0.1)) @ Matrix.Rotation(rng.uniform(0, 6.3), 4, "Z") @ \
                Matrix.Diagonal((w, w * rng.uniform(0.8, 1.1), h + 0.1, 1.0))
            if h > cap * 1.6:
                bm = shrub_bm.copy()
                smb.add_bm(bm, Matrix.Translation((q.x, q.y, zg - 0.1)) @ Matrix.Diagonal((w * 0.8, w * 0.8, h - cap + 0.1, 1.0)),
                           0, rng.random())
                m = Matrix.Translation((q.x, q.y, peak - cap)) @ Matrix.Rotation(rng.uniform(0, 6.3), 4, "Z") @ \
                    Matrix.Diagonal((w, w * rng.uniform(0.8, 1.1), cap, 1.0))
            bm = shrub_bm.copy()
            smb.add_bm(bm, m, 0, rng.random())
            n_shrub += 1
            # small trees rising from the ring, off the sun side
            if row >= 2 and not sunny and rng.random() < 0.3:
                p2 = P.plaza(a + na * rng.uniform(1.0, 2.5), b + nb * rng.uniform(1.0, 2.5))
                z2 = float(ground_height(np.array([p2.x]), np.array([p2.y]))[0])
                inst(coll, small, (p2.x, p2.y, z2 - 0.1), rng.uniform(0, 6.3), rng.uniform(1.4, 2.0), "ring_tree")
                n_tree += 1
    shrub_bm.free()
    smb.build("ring_shrubs", [mat_ring_shrub("ring_shrub")], coll)
    print(f"enclosure: fence, {n_shrub} ring shrubs, {n_tree} ring trees")


def mat_ring_shrub(name):
    """The ring's evergreen masses: the clipped-shrub recipe, darker and varied per mass (face
    attribute `rnd`: hue from deep green to olive, value), with bigger leaf cells."""
    m = new_mat(name)
    g = G(m)
    o = g.coords()["Object"]
    vor = g.n("ShaderNodeTexVoronoi", {"Scale": 22.0})
    g.link(o, vor.inputs["Vector"])
    cell = vor.outputs["Distance"]
    r = g.attr("rnd")
    tint = g.ramp(r, [(0.0, (0.022, 0.05, 0.012)), (0.35, (0.035, 0.07, 0.015)), (0.6, (0.05, 0.075, 0.018)),
                      (0.8, (0.03, 0.058, 0.02)), (1.0, (0.06, 0.07, 0.022))])
    base = g.mix(g.mapr(g.noise(o, 1.6, 3, 0.5), 0.3, 0.7, 0.0, 0.6), tint, (0.012, 0.025, 0.006))
    col = g.mix(0.4, base, vor.outputs["Color"], "OVERLAY")
    nor = g.bump(g.math("SUBTRACT", 1.0, cell), 1.0, 0.04)
    g.out(g.bsdf(color=col, rough=0.6, normal=nor, sss=0.12, sss_radius=(0.05, 0.1, 0.02)))
    return m


def _ring_shrub_bm():
    """A clipped-shrub mass, unit height (z 0..1) and ~1 m across: lumpy, low-poly (320 faces)."""
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=2, radius=0.5)
    for v in bm.verts:
        n = mnoise.fractal(v.co * 3.1, 0.6, 2.0, 3)
        c = v.co + v.co.normalized() * n * 0.07
        v.co = Vector((c.x, c.y, c.z + 0.5))
    for f in bm.faces:
        f.smooth = True
    uv_box(bm, (1.0, 1.0, 1.0))
    return bm


MASK_BLANK = None
PROP_SCALE = 1.3


def moss_field(mb, frame, gw, gd, rx, ry, seed):
    """A moss mound as a height field (gw x gd m grid, an ellipse rx x ry warped by noise) that
    sinks under the paving where it falls below zero: the paving cuts an irregular, bleeding edge."""
    nx, ny = int(gw * 16), int(gd * 16)
    hs = []
    for j in range(ny + 1):
        for i in range(nx + 1):
            x, y = (i / nx - 0.5) * gw, (j / ny - 0.5) * gd
            e = math.hypot(x / rx, y / ry)
            warp = (0.30 * mnoise.noise(Vector((x * 1.4 + seed, y * 1.4, 0.3)))
                    + 0.12 * mnoise.noise(Vector((x * 4.5, y * 4.5 + seed * 0.43, 1.7))))
            f = 1.0 - e + warp
            hi = 0.03 * mnoise.noise(Vector((x * 9.0, y * 9.0, 2.9)))
            h = 0.15 * float(smooth(f, 0.0, 0.7)) + hi - 0.022
            hs.append((x, y, max(h, -0.03), h))
    verts = [(x, y, z) for (x, y, z, _) in hs]
    faces, uvs = [], []
    for j in range(ny):
        for i in range(nx):
            k = j * (nx + 1) + i
            q = (k, k + 1, k + nx + 2, k + nx + 1)
            if max(hs[c][3] for c in q) > -0.005:          # only faces that reach the surface
                faces.append(q)
                uvs.append([(verts[c][0], verts[c][1]) for c in q])
    mb.add_raw(verts, faces, uvs, 0, 0.5, True, frame)


def garden_plot(coll, meshes, fr, rng, moss, bench, lamps, glow):
    """A spare slot, dressed as an intentional small garden: a moss mound with rocks and ferns, a
    pair of lit lanterns at its back corner and a bench facing the court. Swappable: when a project
    takes the slot, the stall replaces all of this (plaza_slots decides)."""
    moss_field(moss, fr @ tm(0.2, 0.0, 0.05), 3.8, 3.4, 1.45, 1.2, rng.uniform(0, 50))
    rocks = [meshes[f"rock_moss_set_01_rock0{i}"] for i in range(1, 7)]
    ferns = [meshes[f"fern_02_{v}"] for v in "abcd"]
    for (x, y, s) in ((-0.5, 0.7, 0.5), (0.9, 1.0, 0.36), (1.4, -0.5, 0.26), (-0.9, -0.6, 0.2)):
        p = fr @ Vector((x, y, 0.03))
        inst(coll, rng.choice(rocks), (p.x, p.y, p.z), rng.uniform(0, 6.3), s, "garden_rock")
    for _ in range(8):
        p = fr @ Vector((rng.uniform(-0.8, 1.2), rng.uniform(-0.8, 1.0), 0.06))
        inst(coll, rng.choice(ferns), (p.x, p.y, p.z), rng.uniform(0, 6.3), rng.uniform(0.9, 1.3), "garden_fern")
    lantern(lamps, None, fr @ tm(-1.45, 1.0, 0.04), 1.5, rng, glow=glow)
    lantern(lamps, None, fr @ tm(-0.9, 1.3, 0.04, rz=0.5), 1.05, rng, glow=glow)
    bf = fr @ tm(0.3, -1.55, 0.04)
    bench.add_bm(box_bm(1.6, 0.4, 0.07, 0.012, 2, rng), bf @ tm(0, 0, 0.44), 0, rng.random())
    for sx in (-1, 1):
        bench.add_bm(box_bm(0.09, 0.34, 0.40, 0.008, 1, rng), bf @ tm(sx * 0.62, 0, 0.2), 0, rng.random())


BENCHES = ((-5.0, -6.0, 90.0), (5.0, -6.4, -90.0))   # in the court, facing the sando


def slot_pad(mb, fr, rng, small=False):
    """A slot's plot: a granite kerb around a pad of the plaza's own stone, a hand's height up.
    `small`: a spare slot's garden plot, with clear air around it."""
    w, d, c = (4.2, 3.9, -0.15) if small else (5.2, 5.0, -0.6)   # a stall's: deep enough for the props
    for (x, y, sx, sy) in ((0, -d / 2, w + 0.22, 0.22), (0, d / 2, w + 0.22, 0.22), (-w / 2, 0, 0.22, d), (w / 2, 0, 0.22, d)):
        mb.add_bm(box_bm(sx, sy, 0.1, 0.02, 2, rng), fr @ tm(x, y + c, 0.03), 0, rng.random())
    mb.add_bm(box_bm(w - 0.1, d - 0.1, 0.06, 0.01, 1, rng), fr @ tm(0, c, 0.01), 1, rng.random())


def crates(mb, fr, rng):
    """One or two slatted wooden crates."""
    n = rng.choice((1, 2, 2))
    for k in range(n):
        w, d, h = 0.5, 0.38, 0.3
        z0 = k * h
        rz = radians(rng.uniform(-8, 8))
        f2 = fr @ tm(0, 0, 0, rz=rz)
        for zz in (z0 + 0.04, z0 + h / 2, z0 + h - 0.04):            # slats
            for sy in (-1, 1):
                mb.add_bm(box_bm(w, 0.015, 0.07, 0.003, 1, rng), f2 @ tm(0, sy * d / 2, zz), 0, rng.random())
            for sx in (-1, 1):
                mb.add_bm(box_bm(0.015, d, 0.07, 0.003, 1, rng), f2 @ tm(sx * w / 2, 0, zz), 0, rng.random())
        for sx in (-1, 1):                                             # corner posts
            for sy in (-1, 1):
                mb.add_bm(box_bm(0.03, 0.03, h, 0.003, 1, rng), f2 @ tm(sx * (w / 2 - 0.015), sy * (d / 2 - 0.015),
                                                                         z0 + h / 2), 0, rng.random())
        mb.add_bm(box_bm(w - 0.02, d - 0.02, 0.012, 0.002, 1, rng), f2 @ tm(0, 0, z0 + 0.01), 0, rng.random())


def basket(mb, fr, rng):
    bm = cyl_bm(0.2, 0.15, 0.2, 28, rng)
    mb.add_bm(bm, fr @ tm(0, 0, 0.1), 0, rng.random())
    bm = cyl_bm(0.21, 0.21, 0.025, 28, rng)
    mb.add_bm(bm, fr @ tm(0, 0, 0.2), 0, rng.random())


def stand_sign(mb, fr, rng):
    """A small A-frame standing board, blank (the noren carries the name)."""
    for sy, tilt in ((-1, 12), (1, -12)):
        f2 = fr @ tm(0, sy * 0.1, 0.42, rx=radians(tilt))
        mb.add_bm(box_bm(0.42, 0.025, 0.8, 0.006, 1, rng), f2, 0, rng.random())
        mb.add_bm(box_bm(0.34, 0.03, 0.56, 0.004, 1, rng), f2 @ tm(0, sy * 0.008, 0.06), 1, rng.random())


def leaves(coll, rng):
    """Fallen leaves on the paving, drifting toward the walls and the stalls."""
    mb = MB()
    n = 0
    while n < 1500:
        a, b = rng.uniform(-PW / 2 + 0.2, PW / 2 - 0.2), rng.uniform(-PD / 2 + 0.2, PD / 2 - 0.2)
        edge = min(PW / 2 - abs(a), PD / 2 - abs(b))
        if rng.random() > 0.25 + 0.75 * math.exp(-edge / 1.6):
            continue
        if CENTRE == "koi" and in_pond(a, b, 0.4):
            continue
        fr = P.plaza_frame(a, b, rng.uniform(0, 360), P.TOP + 0.012)
        L_, W_ = rng.uniform(0.04, 0.08), rng.uniform(0.025, 0.045)
        curl = rng.uniform(0.004, 0.014)
        v = [(-L_ / 2, 0, curl), (0, -W_ / 2, 0), (L_ / 2, 0, curl), (0, W_ / 2, 0)]
        mb.add_raw(v, [(0, 1, 2, 3)], [[(0, 0.5), (0.5, 0), (1, 0.5), (0.5, 1)]], 0, rng.random(), False, fr)
        n += 1
    m = new_mat("fallen_leaf")
    g = G(m)
    r = g.attr("rnd")
    col = g.ramp(r, [(0.0, (0.30, 0.12, 0.02)), (0.35, (0.45, 0.22, 0.03)), (0.6, (0.22, 0.2, 0.05)),
                     (0.85, (0.12, 0.1, 0.04)), (1.0, (0.5, 0.3, 0.06))])
    sh = g.bsdf(color=col, rough=0.6, sss=0.0)
    tr = g.n("ShaderNodeBsdfTranslucent", {"Color": col}).outputs[0]
    mix = g.n("ShaderNodeMixShader", {0: 0.25})
    g.link(sh, mix.inputs[1])
    g.link(tr, mix.inputs[2])
    g.out(mix.outputs[0])
    mb.build("leaves", [m], coll)


def mat_weave(name):
    m = new_mat(name)
    g = G(m)
    uv = g.coords()["UV"]
    w1 = g.n("ShaderNodeTexWave", {"Scale": 60.0}, wave_type="BANDS", bands_direction="X")
    g.link(uv, w1.inputs["Vector"])
    w2 = g.n("ShaderNodeTexWave", {"Scale": 60.0}, wave_type="BANDS", bands_direction="Y")
    g.link(uv, w2.inputs["Vector"])
    h = g.math("MULTIPLY", w1.outputs["Fac"], w2.outputs["Fac"])
    col = g.mix(h, (0.24, 0.16, 0.07), (0.5, 0.38, 0.18))
    g.out(g.bsdf(color=col, rough=0.65, normal=g.bump(h, 0.6, 0.004)))
    return m


def trunk_radius(me, z):
    """Median distance from the axis of the mesh's vertices near height z (the trunk)."""
    co = np.empty(len(me.vertices) * 3, dtype=np.float32)
    me.vertices.foreach_get("co", co)
    co = co.reshape(-1, 3)
    band = co[(np.abs(co[:, 2] - z) < 0.04) & (np.hypot(co[:, 0], co[:, 1]) < 0.6)]
    if len(band) < 8:
        return 0.16
    cx, cy = np.median(band[:, 0]), np.median(band[:, 1])
    return float(np.percentile(np.hypot(band[:, 0] - cx, band[:, 1] - cy), 80))


def shimenawa(coll, c, r, rng):
    """A twisted rice-straw rope around the trunk with four zigzag shide hanging from it."""
    R = r + 0.07
    nu, nv = 96, 10
    verts, faces, uvs = [], [], []
    for i in range(nu):
        a = 2 * pi * i / nu
        for j in range(nv):
            b = 2 * pi * j / nv
            rr = 0.075 * (1 + 0.18 * sin(3 * b + 14 * a))      # twisted strands
            verts.append((c.x + (R + rr * cos(b)) * cos(a), c.y + (R + rr * cos(b)) * sin(a),
                          c.z + rr * sin(b) - 0.04 * cos(a * 2)))
    for i in range(nu):
        for j in range(nv):
            a0 = i * nv + j
            a1 = i * nv + (j + 1) % nv
            b0 = ((i + 1) % nu) * nv + j
            b1 = ((i + 1) % nu) * nv + (j + 1) % nv
            faces.append((a0, b0, b1, a1))
            uvs.append([(i / nu * 2 * pi * R, j / nv), ((i + 1) / nu * 2 * pi * R, j / nv),
                        ((i + 1) / nu * 2 * pi * R, (j + 1) / nv), (i / nu * 2 * pi * R, (j + 1) / nv)])
    mb = MB()
    mb.add_raw(verts, faces, uvs, 0, 0.5, True)
    # shide: zigzag paper, four around the front
    for k in range(4):
        a = -pi / 2 + (k - 1.5) * 0.55
        x, y = c.x + (R + 0.07) * cos(a), c.y + (R + 0.07) * sin(a)
        t = Vector((-sin(a), cos(a), 0.0))
        w, step = 0.07, 0.085
        pts = [(0.0, 0.0), (w, -step), (0.0, -2 * step), (w, -3 * step), (0.0, -4 * step)]
        v, f, u = [], [], []
        for (dx, dz) in pts:
            for side in (0, 1):
                off = dx + side * 0.06
                v.append((x + t.x * off, y + t.y * off, c.z - 0.06 + dz))
        for q in range(len(pts) - 1):
            f.append((2 * q, 2 * q + 1, 2 * q + 3, 2 * q + 2))
            u.append([(0, 0), (1, 0), (1, 1), (0, 1)])
        mb.add_raw(v, f, u, 1, 0.5, False)
    mb.build("shimenawa", [mat_straw("straw"), mat_paper("shide_paper")], coll)


def chochin(mb, fr, rng):
    """A paper lantern (unlit by day): ribbed paper body, black lacquer caps, hanging cord."""
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=24, v_segments=16, radius=0.17)
    for v in bm.verts:
        ring = 1 + 0.025 * cos(v.co.z * 140)          # the bamboo ribs
        v.co = Vector((v.co.x * ring, v.co.y * ring, v.co.z * 1.45))
    for f in bm.faces:
        f.smooth = True
    uv_box(bm, (0.34, 0.34, 0.5))
    mb.add_bm(bm, fr, 0, rng.random())
    for dz in (0.235, -0.235):
        mb.add_bm(cyl_bm(0.1, 0.1, 0.035, 20, rng), fr @ tm(0, 0, dz), 1)
    mb.add_bm(cyl_bm(0.006, 0.006, 0.22, 6, rng), fr @ tm(0, 0, 0.36), 1)


def pot(coll, meshes, fr, M, rng):
    mb = MB()
    mb.add_bm(cyl_bm(0.2, 0.15, 0.36, 24, rng), fr @ tm(0, 0, 0.18), 0, rng.random())
    mb.add_bm(cyl_bm(0.215, 0.215, 0.04, 24, rng), fr @ tm(0, 0, 0.35), 0, rng.random())
    mb.build("pot", [M["cer1"] if rng.random() < 0.5 else M["cer2"]], coll)
    p = fr.translation
    inst(coll, meshes[f"fern_02_{rng.choice('abc')}"], (p.x, p.y, p.z + 0.34), rng.uniform(0, 6.3), 1.6, "pot_fern")


def chozuya(coll, fr, M, rng):
    mb = MB()
    mb.add_bm(box_bm(1.25, 0.7, 0.58, 0.05, 3, rng), fr @ tm(0, 0, 0.29), 0, rng.random())   # basin block
    mb.add_bm(box_bm(1.5, 0.95, 0.12, 0.03, 2, rng), fr @ tm(0, 0, 0.06), 0, rng.random())   # plinth
    mb.build("chozubachi", [M["granite"]], coll)
    wb = MB()
    wb.add_bm(box_bm(1.05, 0.5, 0.02, 0.0, 1, rng), fr @ tm(0, 0, 0.53), 0)
    wb.build("chozu_water", [mat_water("chozu_water")], coll)
    bb = MB()
    bb.add_bm(cyl_bm(0.03, 0.03, 0.9, 12, rng), fr @ tm(0.45, 0.48, 0.45), 0)                # spout post
    bb.add_bm(cyl_bm(0.025, 0.025, 0.55, 12, rng), fr @ tm(0.45, 0.25, 0.86, rx=radians(80)), 0)
    for k in range(3):                                                                          # ladles
        x = -0.3 + k * 0.22
        bb.add_bm(cyl_bm(0.012, 0.012, 0.5, 8, rng), fr @ tm(x, -0.05, 0.66, rx=radians(90)), 0)
        bb.add_bm(cyl_bm(0.045, 0.045, 0.07, 14, rng), fr @ tm(x, -0.32, 0.66), 0)
    bb.build("bamboo", [M["rod"]], coll)


def mat_gravel(name):
    """Raked granite gravel: pebble cells and the rake's parallel ridges."""
    m = new_mat(name)
    g = G(m)
    uv = g.coords()["UV"]
    vor = g.n("ShaderNodeTexVoronoi", {"Scale": 140.0})
    g.link(uv, vor.inputs["Vector"])
    peb = vor.outputs["Distance"]
    rake = g.n("ShaderNodeTexWave", {"Scale": 11.0, "Distortion": 1.2, "Detail": 2.0}, wave_type="BANDS",
               bands_direction="Y")
    g.link(uv, rake.inputs["Vector"])
    col = g.mix(vor.outputs["Color"], (0.20, 0.19, 0.17), (0.34, 0.32, 0.29))
    col = g.mix(g.mapr(g.noise(uv, 3.0, 3, 0.5), 0.3, 0.7, 0.0, 0.3), col, (0.14, 0.13, 0.12))
    h = g.math("ADD", g.math("MULTIPLY", rake.outputs["Fac"], 0.7), g.math("MULTIPLY", peb, -0.5))
    g.out(g.bsdf(color=col, rough=0.85, normal=g.bump(h, 0.55, 0.02)))
    return m


LAMP_COLOR = (1.0, 0.42, 0.12)  # ~1900 K, candle-warm (AgX desaturates bright warm light; start deep)


def mat_lamp(name, strength):
    """Lit washi in a lantern firebox: warm emission over the paper's own fibre."""
    m = new_mat(name)
    g = G(m)
    fib = g.noise(g.coords()["Object"], 60.0, 3, 0.6)
    em = g.n("ShaderNodeEmission", {"Color": LAMP_COLOR})
    g.link(g.mapr(fib, 0.3, 0.7, strength * 0.8, strength * 1.15), em.inputs["Strength"])
    g.out(em.outputs[0])
    return m


def mat_paper(name, glow=0.0):
    """Washi: warm white, fibrous, light passing through. glow > 0: lit from inside (emission)."""
    m = new_mat(name)
    g = G(m)
    o = g.coords()["Object"]
    fib = g.noise(o, 90.0, 4, 0.7)
    col = g.mix(g.mapr(fib, 0.3, 0.7, 0.0, 0.25), (0.78, 0.74, 0.64), (0.6, 0.55, 0.45))
    sh = g.bsdf(color=col, rough=0.85, normal=g.bump(fib, 0.1, 0.002))
    tr = g.n("ShaderNodeBsdfTranslucent", {"Color": (0.8, 0.62, 0.42)}).outputs[0]
    mix = g.n("ShaderNodeMixShader", {0: 0.35})
    g.link(sh, mix.inputs[1])
    g.link(tr, mix.inputs[2])
    if glow > 0:
        add = g.n("ShaderNodeAddShader")
        g.link(mix.outputs[0], add.inputs[0])
        g.link(g.n("ShaderNodeEmission", {"Color": LAMP_COLOR, "Strength": glow}).outputs[0], add.inputs[1])
        g.out(add.outputs[0])
    else:
        g.out(mix.outputs[0])
    return m


def mat_straw(name):
    m = new_mat(name)
    g = G(m)
    uv = g.xyz(g.coords()["UV"])
    st = g.noise(g.comb(g.math("MULTIPLY", uv[0], 6.0), g.math("MULTIPLY", uv[1], 60.0), 0.0), 1.0, 3, 0.6)
    col = g.mix(st, (0.42, 0.34, 0.16), (0.62, 0.52, 0.28))
    g.out(g.bsdf(color=col, rough=0.75, normal=g.bump(st, 0.5, 0.004)))
    return m


def mat_water(name):
    m = new_mat(name)
    g = G(m)
    rip = g.noise(g.coords()["Object"], 9.0, 3, 0.5)
    g.out(g.bsdf(color=(0.01, 0.015, 0.012), rough=0.03, normal=g.bump(rip, 0.05, 0.004), spec=1.0))
    return m


def mat_air(name, density, noise_scale=0.08, depth=None, aniso=0.72):
    """Thin forest air: shafts where the sun breaks through, dust in the light.
    depth = (origin, direction, ramp_m, ground_z): the air thickens with distance along `direction`
    from `origin` over ramp_m and pools low (thinning with height above ground_z), so trees behind
    the stalls fade layer by layer instead of under one flat wash."""
    m = new_mat(name)
    g = G(m)
    pos = g.n("ShaderNodeNewGeometry").outputs["Position"]
    n = g.noise(pos, noise_scale, 3, 0.55)
    dens = g.math("MULTIPLY", g.mapr(n, 0.3, 0.75, 0.35, 1.4), density)
    if depth is not None:
        o, d, ramp, gz = depth
        dist = g.vmath("DOT_PRODUCT", g.vmath("SUBTRACT", pos, tuple(o)), tuple(d))
        far = g.mapr(dist, 0.0, ramp, 0.08, 1.7, "SMOOTHSTEP")
        low = g.mapr(g.math("SUBTRACT", g.xyz(pos)[2], gz), -2.0, 20.0, 1.5, 0.2)
        clump = g.mapr(g.noise(pos, noise_scale * 0.35, 2, 0.5), 0.35, 0.65, 0.6, 1.25)
        dens = g.math("MULTIPLY", g.math("MULTIPLY", dens, far), g.math("MULTIPLY", low, clump))
    dens = g.math("MULTIPLY", dens, 1.0)
    dens.node.name = "fade"                    # the journey fades the air in and out (1 = the stills)
    vol = g.n("ShaderNodeVolumePrincipled", {"Color": (1.0, 0.97, 0.92), "Anisotropy": aniso})
    g.link(dens, vol.inputs["Density"])
    g.out(volume=vol.outputs[0])
    return m


def air_box(coll, name, lo, hi, density, **kw):
    me = bpy.data.meshes.new(name)
    bm = box_bm(hi.x - lo.x, hi.y - lo.y, hi.z - lo.z)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    coll.objects.link(ob)
    ob.location = (lo + hi) / 2
    me.materials.append(mat_air(name, density, **kw))
    return ob


def tamamono_mesh(mat):
    """A pruned evergreen ball (tamamono): a squashed, lumpy icosphere ~1.4 m across."""
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=4, radius=0.7)
    for v in bm.verts:
        n = mnoise.fractal(v.co * 2.2, 0.6, 2.0, 3)
        v.co = Vector((v.co.x, v.co.y, v.co.z * 0.72 + 0.42)) + v.co.normalized() * n * 0.09
    for f in bm.faces:
        f.smooth = True
    me = bpy.data.meshes.new("tamamono")
    bm.to_mesh(me)
    bm.free()
    me.materials.append(mat)
    return me


def mat_shrub(name):
    """Clipped evergreen: leaf cells (voronoi) in the relief and the tone, dark hollows, a little
    translucency so the sun glows through the outer leaves."""
    m = new_mat(name)
    g = G(m)
    o = g.coords()["Object"]
    vor = g.n("ShaderNodeTexVoronoi", {"Scale": 38.0})
    g.link(o, vor.inputs["Vector"])
    cell = vor.outputs["Distance"]
    leaf_tone = vor.outputs["Color"]
    base = g.mix(g.mapr(g.noise(o, 3.0, 3, 0.5), 0.3, 0.7), (0.04, 0.09, 0.015), (0.09, 0.16, 0.03))
    col = g.mix(0.35, base, leaf_tone, "OVERLAY")
    aon = ao(g, 0.15)
    col = g.mix(g.math("MULTIPLY", g.math("SUBTRACT", 1.0, aon), 1.2), col, (0.004, 0.008, 0.002))
    nor = g.bump(g.math("SUBTRACT", 1.0, cell), 0.9, 0.02)
    sh = g.bsdf(color=col, rough=0.55, normal=nor, sss=0.15, sss_radius=(0.05, 0.1, 0.02))
    g.out(sh)
    return m


def mat_moss(name):
    m = new_mat(name)
    g = G(m)
    o = g.coords()["Object"]
    vec = g.vmath("SCALE", o, scale=0.6)
    _, rough, nor, disp = pbr(g, "mossy_rock", vec, 1.5)
    tone = g.noise(o, 3.0, 4, 0.6)
    col = g.mix(g.mapr(tone, 0.3, 0.7), (0.03, 0.06, 0.012), (0.09, 0.14, 0.025))
    col = g.mix(g.mapr(g.noise(o, 70.0, 3, 0.6), 0.3, 0.7, 0.0, 0.4), col, (0.015, 0.03, 0.006))
    nor = g.bump(g.noise(o, 40.0, 6, 0.7), 0.5, 0.01, nor)
    g.out(g.bsdf(color=col, rough=0.95, normal=nor))
    return m


# ---------------------------------------------------------------- world and light
SUN_EL, SUN_AZ = 20.0, 228.0  # golden hour: low, from the SW, side-light for the north-looking shots
                               # (azimuth clockwise from +Y, north)
SUN_COLOR = (1.0, 0.6, 0.32)  # ~3200 K


def setup_world(sc):
    w = bpy.data.worlds.new("day")
    sc.world = w
    nt = w.node_tree
    for n in list(nt.nodes):
        if n.type != "OUTPUT_WORLD":
            nt.nodes.remove(n)
    out = next(n for n in nt.nodes if n.type == "OUTPUT_WORLD")
    sky = nt.nodes.new("ShaderNodeTexSky")
    sky.sky_type = "MULTIPLE_SCATTERING"
    sky.sun_disc = False
    sky.sun_elevation = radians(SUN_EL)
    sky.sun_rotation = radians(SUN_AZ)
    sky.altitude = 300.0
    sky.aerosol_density = 1.6
    bg = nt.nodes.new("ShaderNodeBackground")
    bg.inputs["Strength"].default_value = float(A.get("sky", "0.32"))
    nt.links.new(sky.outputs[0], bg.inputs[0])
    nt.links.new(bg.outputs[0], out.inputs["Surface"])
    d = Vector((sin(radians(SUN_AZ)) * cos(radians(SUN_EL)), cos(radians(SUN_AZ)) * cos(radians(SUN_EL)),
                sin(radians(SUN_EL))))
    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    sc.collection.objects.link(sun)
    sun.data.energy = float(A.get("sun", "9.0"))
    sun.data.angle = radians(0.7)
    sun.data.color = SUN_COLOR
    sun.rotation_euler = Vector((0, 0, 1)).rotation_difference(d).to_euler()
    c = sc.cycles
    c.max_bounces = 6
    c.diffuse_bounces = 2
    c.glossy_bounces = 2
    c.transmission_bounces = 4
    c.volume_bounces = 1
    c.transparent_max_bounces = 12
    c.caustics_reflective = c.caustics_refractive = False
    c.sample_clamp_indirect = 6.0
    c.blur_glossy = 0.6
    c.use_adaptive_sampling = True
    c.adaptive_threshold = 0.04
    c.use_denoising = True
    try:  # Fast GI: indirect light past the 2nd bounce becomes sky-tinted AO (cheap, keeps contact darkening)
        c.use_fast_gi = True
        c.fast_gi_method = "REPLACE"
        c.ao_bounces_render = 2
        sc.world.light_settings.distance = 6.0
        sc.world.light_settings.ao_factor = 1.0
    except Exception as ex:
        print("fast gi:", ex)
    try:
        c.denoiser = "OPENIMAGEDENOISE"
        pass                          # the denoise device is chosen in use_gpu()
    except Exception as ex:
        print("denoiser:", ex)
    sc.render.use_persistent_data = False
    sc.view_settings.view_transform = "AgX"
    try:
        sc.view_settings.look = "AgX - Medium High Contrast"
    except Exception as ex:
        print("look:", ex)
    sc.view_settings.exposure = float(A.get("exposure", "0.5"))
    sc.render.image_settings.file_format = "PNG"
    sc.render.image_settings.color_mode = "RGB"
    sc.render.image_settings.color_depth = "8"


# ---------------------------------------------------------------- shots
def look(cam, loc, target):
    cam.location = loc
    cam.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()


def shots():
    """name -> (location, target, lens landscape (horizontal fit), lens portrait (vertical fit),
    visible volumes, samples at 1440 (390 gets 1.5x), exposure)."""
    L, T = P.L, P.TOP
    out = {}
    # 01: the foot, the sunlit first gate, the stairs climbing into dappled forest
    loc = P.point(-0.9, 1.55, 0.2)
    tgt = P.point(14.0, 3.1, 0.0)
    out["01-foot"] = (loc, tgt, 22.0, 24.0, ["air_path"], 64, 0.0)
    # 02: mid-climb inside the tunnel
    s0, n, z0 = P.flights[5]
    sc_ = s0 + 5 * T_TREAD + 0.2
    loc = P.point(sc_, z0 + 6 * R_RISE + 1.55, -0.1)
    s1 = sc_ + 10.0
    tgt = P.point(s1, float(P.zr(s1)) + 1.35, 0.0)
    out["02-climb"] = (loc, tgt, 18.0, 19.0, ["air_path"], 64, 0.5)
    # 03: above the cloud sea, looking toward the low sun
    cl = bpy.data.objects.get("cloud_sea")
    ct = cl["cloud_top"] if cl else T + 175.0
    loc = P.point(L * 0.6, ct + 30.0, -10.0)
    el, az = SHOT_SUN["03"]
    yaw = radians(az + 22.0)       # the low sun ahead, to the left: gold edges facing it, silver rims
    tgt = loc + Vector((sin(yaw), cos(yaw), -0.05)) * 100.0
    out["03-clouds"] = (loc, tgt, 26.0, 22.0, ["cloud_sea"], 20, -1.6)
    # 04: the plaza, high 3/4 and close, the dark stall at the head (the hand-off)
    loc, tgt = cam04("land")                                  # ~26 deg down: fronts, noren, roofs in profile
    out["04-plaza"] = (loc, tgt, CAM04_LENS[0], CAM04_LENS[1], ["air_plaza", "air_back"], 64, 0.0)
    return out


VOLUMES = ("cloud_sea", "air_path", "air_plaza", "air_back")
SHOT_SKY = {"03": 0.13}
SHOT_SUN = {"03": (8.0, 250.0)}      # elevation, azimuth: lower and ahead for the cloud sea
SHOT_PORTRAIT_CAM = {"04": lambda: cam04("port")}   # shots whose portrait frame has its own camera
SHOT_DOF = {}                        # f-stop per shot; the plaza hand-off frame is sharp (real time has no DOF)


SIZES = {"390": (390, 844), "1440": (1440, 900)}


# ---------------------------------------------------------------- the journey (spec §8g, Task 4c)
# One continuous camera from the foot of the torii path to the plaza hand-off, as a function of
# t in [0, 1], in six beats of equal weight. Each channel (position, yaw, pitch, roll, lens,
# exposure) is a monotone cubic (PCHIP) through keys: C1-continuous, no overshoot, so the camera
# never stops dead at a beat and never swings past a key. The on-path part samples the stair line
# itself (the tunnel curves in an S, a free spline would cut through the pillars).
JOURNEY = dict(frames=int(A.get("frames", "192")),
               fmts={"phone": dict(size=(585, 1266), cam="port"), "desktop": dict(size=(2160, 1350), cam="land")})


def pchip(xs, ys):
    """Fritsch-Carlson monotone cubic through (xs, ys); returns f(x)."""
    xs, ys = np.asarray(xs, float), np.asarray(ys, float)
    h = np.diff(xs)
    d = np.diff(ys) / h
    m = np.zeros_like(ys)
    for k in range(1, len(xs) - 1):
        if d[k - 1] * d[k] > 0:
            w1, w2 = 2 * h[k] + h[k - 1], h[k] + 2 * h[k - 1]
            m[k] = (w1 + w2) / (w1 / d[k - 1] + w2 / d[k])
    m[0], m[-1] = d[0], d[-1]

    def f(x):
        k = int(np.clip(np.searchsorted(xs, x) - 1, 0, len(xs) - 2))
        u = (x - xs[k]) / h[k]
        h00, h10 = (1 + 2 * u) * (1 - u) ** 2, u * (1 - u) ** 2
        h01, h11 = u * u * (3 - 2 * u), u * u * (u - 1)
        return h00 * ys[k] + h10 * h[k] * m[k] + h01 * ys[k + 1] + h11 * h[k] * m[k + 1]
    return f


def yaw_pitch(loc, tgt):
    d = (Vector(tgt) - Vector(loc)).normalized()
    return math.atan2(d.x, d.y), math.asin(max(-1.0, min(1.0, d.z)))


def journey_keys(fmt):
    """[(t, pos, yaw, pitch, roll, lens)] for one format, Blender world coordinates."""
    T, L = P.TOP, P.L
    portrait = fmt == "phone"
    keys = []
    # beat 1 starts on the poster: shot 01, the foot at the first torii
    loc, tgt = P.point(-0.9, 1.55, 0.2), P.point(14.0, 3.1, 0.0)
    keys.append((0.0, loc, *yaw_pitch(loc, tgt), 0.0, 24.0 if portrait else 22.0))
    # beats 1-3 on the stair line: through the first torii, up the tunnel, the climb
    s0, n, z0 = P.flights[5]
    s_mid = s0 + 5 * T_TREAD + 0.2                     # shot 02
    s_of = pchip([0.0, 1 / 6, 2 / 6, 3 / 6], [-0.9, GATE_S + 6.5, s_mid, L - 1.6])
    lens_on = pchip([0.0, 2 / 6, 3 / 6], [24.0, 19.0, 21.0] if portrait else [22.0, 18.0, 20.0])
    for k in range(1, 25):
        t = 0.5 * k / 24
        sc = float(s_of(t))
        loc = P.point(sc, float(P.zr(sc)) + 1.55, 0.0)
        tgt = P.point(sc + 12.0, float(P.zr(sc + 12.0)) + 1.4, 0.0)
        keys.append((t, loc, *yaw_pitch(loc, tgt), 0.0, float(lens_on(t))))
    # beat 4: up off the top landing, out above the tree line, rising into and above the sea
    et = P.end_theta
    sun_yaw = radians(SHOT_SUN["03"][1] + 22.0)
    sun_yaw -= 2 * pi * round((sun_yaw - et) / (2 * pi))   # the short way round
    col = P.point(L - 1.8, 0.0, 0.0)
    cb, ct = T + 95.0, T + 175.0

    def at(dx, dy, z):
        return Vector((col.x + dx, col.y + dy, z))
    keys += [(0.53, at(0, 0.5, T + 6.0), et, radians(16), 0.0, 22.0 if portrait else 21.0),
             (0.59, at(-3, -2, T + 60.0), et + 0.35 * (sun_yaw - et), radians(14), 0.0, 22.0 if portrait else 23.0),
             (4 / 6, at(-10, -6, ct + 30.0), sun_yaw, radians(-3), 0.0, 22.0 if portrait else 26.0)]
    # beat 5: the slow descent through the clouds, turning back toward the plaza, a whisper of roll
    hl, ht = cam04("port" if portrait else "land")
    hy, hp = yaw_pitch(hl, ht)
    keys += [(0.72, at(-7, -4, ct - 15.0), sun_yaw + 0.45 * (hy - sun_yaw), radians(-22), radians(2.0), 23.0 if portrait else 26.0),
             (0.78, at(-4, -3, T + 105.0), sun_yaw + 0.85 * (hy - sun_yaw), radians(-38), radians(-1.2), 23.0 if portrait else 26.0),
             (5 / 6, Vector((hl.x, hl.y, T + 55.0)) - Vector((sin(hy), cos(hy), 0.0)) * 4.0,
              hy, radians(-40), 0.0, 23.0 if portrait else 26.0)]
    # beat 6: the plaza from above, settling onto the hand-off camera
    keys += [(0.92, Vector((hl.x, hl.y, T + 26.0)), hy, hp - radians(5), 0.0, 23.0 if portrait else 26.0),
             (1.0, hl, hy, hp, 0.0, 23.0 if portrait else 26.0)]
    return keys


def journey_light(t):
    """Sun (elevation, azimuth), sky strength, exposure, cloud-light weight and the volume fades."""
    w = float(smooth(t, 0.55, 0.63)) * (1.0 - float(smooth(t, 0.76, 0.84)))
    el = SUN_EL + (SHOT_SUN["03"][0] - SUN_EL) * w
    az = SUN_AZ + (SHOT_SUN["03"][1] - SUN_AZ) * w
    ev = float(pchip([0.0, 1 / 6, 2 / 6, 3 / 6, 0.59, 4 / 6, 0.76, 0.86, 1.0],
                     [0.0, 0.25, 0.5, 0.3, -0.7, -1.6, -1.4, -0.2, 0.0])(t))
    return dict(el=el, az=az, w=w, sky=0.32 + (SHOT_SKY["03"] - 0.32) * w, ev=ev,
                cloud=float(smooth(t, 0.52, 0.58)) * (1.0 - float(smooth(t, 0.82, 0.88))),
                air_path=1.0 - float(smooth(t, 0.5, 0.56)),
                air_plaza=float(smooth(t, 0.84, 0.92)), air_back=float(smooth(t, 0.84, 0.92)))


def journey_t(f, n):
    """Frame -> t: uniform in the middle, a gentle ease out of the poster and into the hand-off."""
    u = f / (n - 1)
    a, b = 0.03, 0.08                                   # the share of the scroll spent easing
    g = lambda x: (np.clip(x / a, 0, 1) ** 2 * a / 2 if x < a else a / 2 + (min(x, 1 - b) - a)
                   + ((x - (1 - b)) - (x - (1 - b)) ** 2 / (2 * b) if x > 1 - b else 0.0))
    return float(g(u) / g(1.0))


def journey_poses(fmt):
    keys = journey_keys(fmt)
    ts = [k[0] for k in keys]
    ch = [pchip(ts, [k[1][i] for k in keys]) for i in range(3)]
    yaws = np.unwrap([k[2] for k in keys])
    fy, fp, fr, fl = (pchip(ts, yaws), pchip(ts, [k[3] for k in keys]), pchip(ts, [k[4] for k in keys]),
                      pchip(ts, [k[5] for k in keys]))
    n = JOURNEY["frames"]
    hl, ht = cam04("port" if fmt == "phone" else "land")
    out = []
    for f in range(n):
        t = journey_t(f, n)
        if f == n - 1:                                  # exactly the hand-off camera
            loc, rot, lens = hl.copy(), (Vector(ht) - Vector(hl)).to_track_quat("-Z", "Y").to_matrix(), keys[-1][5]
        else:
            loc = Vector((float(ch[0](t)), float(ch[1](t)), float(ch[2](t))))
            yw, pt = float(fy(t)), float(fp(t))
            d = Vector((sin(yw) * cos(pt), cos(yw) * cos(pt), sin(pt)))
            rot = d.to_track_quat("-Z", "Y").to_matrix() @ Matrix.Rotation(float(fr(t)), 3, "Z")
            lens = float(fl(t))
        out.append(dict(f=f, t=t, loc=loc, rot=rot, lens=lens, light=journey_light(t)))
    return out


def journey_fov(fmt, lens):
    """three.js vertical fov (degrees): landscape fits the lens horizontally on 36 mm, portrait
    vertically on 24 mm (Blender's sensor_height), as the stills."""
    W, H = JOURNEY["fmts"][fmt]["size"]
    tv = 12.0 / lens if fmt == "phone" else 18.0 / lens * H / W
    return math.degrees(2 * math.atan(tv))


def three_pose(loc, rot):
    """Blender world (Z up) -> three.js (Y up), relative to the real-time plaza's origin."""
    o = Vector((P.C.x, P.C.y, P.TOP))
    v = loc - o
    C = Matrix(((1, 0, 0), (0, 0, 1), (0, -1, 0)))
    q = (C @ rot).to_quaternion()
    return [round(v.x, 5), round(v.z, 5), round(-v.y, 5)], [round(q.x, 7), round(q.y, 7), round(q.z, 7), round(q.w, 7)]


def journey():
    """--mode journey: write the per-frame cameras for both formats (cameras.<fmt>.json)."""
    jout = A.get("jout", os.path.join(REPO, "public", "film", "journey"))
    os.makedirs(jout, exist_ok=True)
    for fmt in JOURNEY["fmts"]:
        frames = []
        for pz in journey_poses(fmt):
            pos, q = three_pose(pz["loc"], pz["rot"])
            frames.append(dict(position=pos, quaternion=q, fov=round(journey_fov(fmt, pz["lens"]), 4)))
        W, H = JOURNEY["fmts"][fmt]["size"]
        json.dump(dict(version=1, width=W, height=H, count=len(frames), frames=frames),
                  open(os.path.join(jout, f"cameras.{fmt}.json"), "w"), separators=(",", ":"))
        print(f"JOURNEY {fmt}: {len(frames)} cameras, hand-off {frames[-1]}")


def journey_render():
    """--mode jrender fmt=phone|desktop start=0 end=N pct=50 samples=12 out=<dir>: frames as PNG
    (NNNN.png), resumable (existing frames skipped). One process per chunk (the OCIO crash)."""
    fmt = A.get("fmt", "phone")
    out_dir = A["out"]
    os.makedirs(out_dir, exist_ok=True)
    bpy.ops.wm.open_mainfile(filepath=BLEND)
    sc = bpy.context.scene
    use_gpu(sc)
    sc.render.use_persistent_data = True          # one sync per chunk (the Windows tower)
    cam = bpy.data.objects.get("cam") or bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    if cam.name not in sc.collection.objects:
        sc.collection.objects.link(cam)
    sc.camera = cam
    cam.data.sensor_width, cam.data.sensor_height = 36.0, 24.0
    cam.data.clip_start, cam.data.clip_end = 0.05, 30000.0
    cam.data.dof.use_dof = False
    portrait = fmt == "phone"
    cam.data.sensor_fit = "VERTICAL" if portrait else "HORIZONTAL"
    W, H = JOURNEY["fmts"][fmt]["size"]
    sc.render.resolution_x, sc.render.resolution_y = W, H
    sc.render.resolution_percentage = int(A.get("pct", "100"))
    sc.cycles.samples = int(A.get("samples", "64"))
    split_sun_for_clouds(sc)
    sky = next(n for n in sc.world.node_tree.nodes if n.type == "TEX_SKY")
    bg = next(n for n in sc.world.node_tree.nodes if n.type == "BACKGROUND")
    suns = [bpy.data.objects["sun"], bpy.data.objects["sun_clouds"]]
    fades = {vn: bpy.data.objects[vn].data.materials[0].node_tree.nodes.get("fade") for vn in VOLUMES
             if vn in bpy.data.objects}
    poses = journey_poses(fmt)
    f0, f1 = int(A.get("start", "0")), int(A.get("end", str(len(poses))))
    times = []
    for pz in poses[f0:f1]:
        path = os.path.join(out_dir, f"{pz['f']:04d}.png")
        if os.path.exists(path) and A.get("force", "0") != "1":
            continue
        cam.matrix_world = Matrix.Translation(pz["loc"]) @ pz["rot"].to_4x4()
        cam.data.lens = pz["lens"]
        lt = pz["light"]
        d = Vector((sin(radians(lt["az"])) * cos(radians(lt["el"])), cos(radians(lt["az"])) * cos(radians(lt["el"])),
                    sin(radians(lt["el"]))))
        for sun in suns:
            sun.rotation_euler = Vector((0, 0, 1)).rotation_difference(d).to_euler()
        sky.sun_elevation, sky.sun_rotation = radians(lt["el"]), radians(lt["az"])
        sky.sun_disc = lt["w"] > 0.001
        sky.sun_intensity = 0.25 * lt["w"]
        bg.inputs["Strength"].default_value = lt["sky"]
        sc.view_settings.exposure = lt["ev"]
        vis = dict(cloud_sea=lt["cloud"], air_path=lt["air_path"], air_plaza=lt["air_plaza"], air_back=lt["air_back"])
        for vn, node in fades.items():
            v = vis.get(vn, 0.0)
            bpy.data.objects[vn].hide_render = v < 0.002
            if node is not None:
                node.inputs[1].default_value = max(v, 0.0)
        sc.cycles.volume_bounces = 2 if lt["cloud"] > 0.002 else 1
        sc.render.filepath = path
        t = time.time()
        bpy.ops.render.render(write_still=True)
        times.append(time.time() - t)
        print(f"JFRAME {fmt} {pz['f']:04d} t={pz['t']:.3f} {times[-1]:.1f}s")
    if times:
        print(f"JCHUNK {fmt} {f0}-{f1}: {len(times)} frames, mean {sum(times) / len(times):.1f}s")


def split_sun_for_clouds(sc):
    """Light linking, so the cloud sea never changes how the ground is lit: the scene sun lights and
    shadows everything but the sea; a twin sun lights the sea alone (its self-shadowing intact).
    The sea is invisible to the ground's diffuse and glossy rays, so it occludes no sky light."""
    cl = bpy.data.objects.get("cloud_sea")
    if cl is None or "sun_clouds" in bpy.data.objects:
        return
    sun = bpy.data.objects["sun"]
    rest = bpy.data.collections.new("lit_not_clouds")
    for c in bpy.data.collections:
        if c.name in ("path", "torii", "forest", "plaza", "far"):
            rest.children.link(c)
    for o in sc.collection.all_objects:
        if o.type == "MESH" and o.name != "cloud_sea" and not any(c.name in ("path", "torii", "forest", "plaza", "far")
                                                                  for c in o.users_collection):
            rest.objects.link(o)
    only = bpy.data.collections.new("lit_clouds")
    only.objects.link(cl)
    sun.light_linking.receiver_collection = rest
    sun.light_linking.blocker_collection = rest
    twin = bpy.data.objects.new("sun_clouds", sun.data)
    sc.collection.objects.link(twin)
    twin.matrix_world = sun.matrix_world
    twin.light_linking.receiver_collection = only
    cl.visible_diffuse = cl.visible_glossy = cl.visible_transmission = False


def render():
    if not os.path.exists(BLEND):
        build()
    bpy.ops.wm.open_mainfile(filepath=BLEND)
    sc = bpy.context.scene
    use_gpu(sc)
    # one shot per process is safest: Blender 5.3 crashed (heap fault in OCIO) on the
    # shot after the cloud volume in one long session, so no persistent data
    sc.render.use_persistent_data = False
    os.makedirs(STILLS, exist_ok=True)
    cam = bpy.data.objects.get("cam") or bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    if cam.name not in sc.collection.objects:
        sc.collection.objects.link(cam)
    sc.camera = cam
    cam.data.sensor_width = 36.0
    cam.data.clip_start = 0.05
    cam.data.clip_end = 30000.0
    if "sky" in A:   # render-time light overrides for look tests
        bg = next(n for n in sc.world.node_tree.nodes if n.type == "BACKGROUND")
        bg.inputs["Strength"].default_value = float(A["sky"])
    if "sun" in A:
        bpy.data.objects["sun"].data.energy = float(A["sun"])
    want = A.get("shots", "01,02,03,04").split(",")
    sizes = A.get("sizes", "390,1440").split(",")
    pct = int(A.get("pct", "100"))
    times = {}
    SH = shots()
    for name, (loc, tgt, lens_l, lens_p, vols, spp, ev) in SH.items():
        if name[:2] not in want:
            continue
        look(cam, loc, tgt)
        for vn in VOLUMES:
            ob = bpy.data.objects.get(vn)
            if ob:
                ob.hide_render = vn not in vols
        clouds = "cloud_sea" in vols
        if name[:2] in SHOT_SUN:
            el, az = SHOT_SUN[name[:2]]
            d = Vector((sin(radians(az)) * cos(radians(el)), cos(radians(az)) * cos(radians(el)), sin(radians(el))))
            bpy.data.objects["sun"].rotation_euler = Vector((0, 0, 1)).rotation_difference(d).to_euler()
            sky = next(n for n in sc.world.node_tree.nodes if n.type == "TEX_SKY")
            sky.sun_elevation, sky.sun_rotation = radians(el), radians(az)
            sky.sun_disc = True          # the disc itself, glowing low over the sea
            sky.sun_intensity = 0.25
        cam.data.dof.use_dof = name[:2] in SHOT_DOF
        if cam.data.dof.use_dof:
            cam.data.dof.focus_distance = (Vector(tgt) - Vector(loc)).length
            cam.data.dof.aperture_fstop = SHOT_DOF[name[:2]]
        if "sky" not in A:   # above the sea the sun must out-shine the sky fill, or the gold washes out
            bg = next(n for n in sc.world.node_tree.nodes if n.type == "BACKGROUND")
            bg.inputs["Strength"].default_value = SHOT_SKY.get(name[:2], 0.32)
        sc.cycles.volume_bounces = 2 if clouds else 1
        sc.view_settings.exposure = float(A.get("exposure", ev))
        for size in sizes:
            w, h = SIZES[size]
            sc.render.resolution_x, sc.render.resolution_y = w, h
            sc.render.resolution_percentage = pct
            portrait = h > w
            look(cam, *(SHOT_PORTRAIT_CAM[name[:2]]() if portrait and name[:2] in SHOT_PORTRAIT_CAM else (loc, tgt)))
            cam.data.sensor_fit = "VERTICAL" if portrait else "HORIZONTAL"
            cam.data.lens = lens_p if portrait else lens_l
            sc.cycles.samples = int(A.get("samples", "0")) or (int(spp * 1.5) if portrait else spp)
            sc.render.filepath = os.path.join(STILLS, f"{name}.{size}.png")
            t = time.time()
            bpy.ops.render.render(write_still=True)
            times[f"{name}.{size}"] = round(time.time() - t, 1)
            print(f"RENDERED {name}.{size} in {times[f'{name}.{size}']}s")
    tp = os.path.join(STILLS, "render-times.json")
    old = json.load(open(tp)) if os.path.exists(tp) else {}
    if pct == 100:
        old.update(times)
        json.dump(old, open(tp, "w"), indent=1)
    print("TIMES", json.dumps(times))
    if A.get("sheet", "1") == "1":
        contact_sheet()


def contact_sheet():
    """All stills on one PNG: landscape row (half size) over the portrait row (full size)."""
    names = ["01-foot", "02-climb", "03-clouds", "04-plaza"]
    land, port = [], []
    for n in names:
        for size, bucket in (("1440", land), ("390", port)):
            p = os.path.join(STILLS, f"{n}.{size}.png")
            if not os.path.exists(p):
                bucket.append(None)
                continue
            im = bpy.data.images.load(p)
            w, h = im.size
            a = np.array(im.pixels[:], dtype=np.float32).reshape(h, w, 4)
            bpy.data.images.remove(im)
            if size == "1440":
                a = a[: h // 2 * 2, : w // 2 * 2].reshape(h // 2, 2, w // 2, 2, 4).mean((1, 3))
            bucket.append(a)
    gap = 12
    cw, chl = 720, 450
    cwp, chp = 390, 844
    W = 4 * cw + 5 * gap
    H = chl + chp + 3 * gap
    sheet = np.ones((H, W, 4), dtype=np.float32)
    sheet[..., :3] = 0.08
    for i in range(4):
        x = gap + i * (cw + gap)
        if land[i] is not None and land[i].shape[:2] == (chl, cw):
            sheet[chp + 2 * gap: chp + 2 * gap + chl, x:x + cw] = land[i]
        if port[i] is not None and port[i].shape[:2] == (chp, cwp):
            xp = x + (cw - cwp) // 2
            sheet[gap:gap + chp, xp:xp + cwp] = port[i]
    out = bpy.data.images.new("contact", W, H, alpha=False)
    out.pixels.foreach_set(sheet.ravel())
    out.filepath_raw = os.path.join(STILLS, "contact-sheet.png")
    out.file_format = "PNG"
    out.save()
    print("contact sheet:", out.filepath_raw)


MAN = None
if __name__ != "__main__":
    pass  # imported as a library (art/blender/plaza_rt.py)
elif MODE == "fetch":
    fetch()
elif MODE == "build":
    build()
elif MODE == "render":
    render()
elif MODE == "sheet":
    contact_sheet()
elif MODE == "journey":
    journey()
elif MODE == "jrender":
    journey_render()
else:
    raise SystemExit(f"unknown --mode {MODE}")
