"""Style mock-ups for a stylised, real-time look (owner, 2026-12-02): style frames, not production.

The SAME scene as the torii path and the plaza (build_torii.py), rendered with EEVEE into a few
layers, then painted in post (numpy, inside Blender) into four looks:
  1 sumi-e ink        2 ink + colour accents        3 ukiyo-e woodblock        4 ink + watercolour

Headless, on the render tower only:

    Blender -b --python art/blender/style_mockups.py -- --mode layers shot=A size=1440
    Blender -b --python art/blender/style_mockups.py -- --mode paint

Layers per shot (raw/<shot>.<size>.<layer>.png|exr):
  beauty     EEVEE, the scene's own materials and light, sky transparent (alpha = sky)
  lines      Freestyle brush strokes only (a holdout override hides the surfaces); silhouettes in
             black, interior creases in pure blue so the painter can tell them apart. Only the
             built things carry lines (path stairs, torii, stalls, lanterns, fence, pond edge);
             trees, ferns, moss, terrain and leaves are left to the washes
  depth      distance from the camera, everything (EXR)
  linedepth  distance from the camera, only what carries lines (EXR): a line is hidden where
             something nearer (a fern, a tree) stands in front of it
  mask       an id per object for the colour accents: 1 torii, 2 noren and sign, 3 koi, 4 lamp glow, 5 pond
"""

import math
import os
import sys
import time
from math import radians

import bpy
import numpy as np
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build_torii as BT  # noqa: E402

A = BT.A
MODE = BT.MODE
OUT = A.get("out", os.path.join(BT.REPO, ".playwright-mcp", "style-mockups"))
RAW = os.path.join(OUT, "raw")
SIZES = {"1440": (1440, 900), "390": (390, 844)}
SOFT = ("terrain", "leaves", "ring_shrubs", "tamamono", "fern", "bed_fern", "pot_fern", "garden_fern",
        "pond_fern", "moss_beds", "garden_moss", "camphor", "camphor_moss", "pond_water", "plaza_small_tree",
        "bed_rock", "garden_rock", "pond_rock", "lily_pads", "chozu_water", "shimenawa", "ring_tree",
        "fence", "leaves")   # the fence's pickets would ink into a solid band from the plaza camera


def base(name):
    return name.rsplit(".", 1)[0] if name[-4:-3] == "." and name[-3:].isdigit() else name


def shot_cam(shot, size):
    W, H = SIZES[size]
    portrait = H > W
    if shot == "A":     # the foot of the path, the first torii centred
        loc, tgt = BT.P.point(-3.4, 1.6, 0.0), BT.P.point(BT.GATE_S, 3.0, 0.0)
        return loc, tgt, (24.0 if portrait else 25.0), portrait
    loc, tgt = BT.cam04("port" if portrait else "land")
    return loc, tgt, BT.CAM04_LENS[1 if portrait else 0], portrait


def emit_override(name, socket_fn):
    m = bpy.data.materials.new(name)
    g = BT.G(m)
    em = g.n("ShaderNodeEmission", {"Strength": 1.0})
    g.link(socket_fn(g), em.inputs["Color"])
    g.out(em.outputs[0])
    return m


def layers():
    shot, size = A.get("shot", "A"), A.get("size", "1440")
    W, H = SIZES[size]
    os.makedirs(RAW, exist_ok=True)
    bpy.ops.wm.open_mainfile(filepath=BT.BLEND)
    sc = bpy.context.scene
    for eng in ("BLENDER_EEVEE_NEXT", "BLENDER_EEVEE"):
        try:
            sc.render.engine = eng
            break
        except TypeError:
            continue
    print("ENGINE", sc.render.engine)
    sc.eevee.taa_render_samples = int(A.get("samples", "48"))
    sc.render.film_transparent = True
    sc.render.resolution_x, sc.render.resolution_y, sc.render.resolution_percentage = W, H, 100
    for vn in BT.VOLUMES:
        ob = bpy.data.objects.get(vn)
        if ob:
            ob.hide_render = True
    sky = next((n for n in sc.world.node_tree.nodes if n.type == "TEX_SKY"), None)
    if sky is not None and A.get("nishita", "1") == "1":
        try:                                    # EEVEE may not evaluate the multiple-scattering model
            sky.sky_type = "NISHITA"
            sky.sun_disc = False
        except Exception as ex:
            print("sky:", ex)
    # the camera
    loc, tgt, lens, portrait = shot_cam(shot, size)
    cam = bpy.data.objects.get("cam") or bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    if cam.name not in sc.collection.objects:
        sc.collection.objects.link(cam)
    sc.camera = cam
    BT.look(cam, loc, tgt)
    cam.data.sensor_width, cam.data.sensor_height = 36.0, 24.0
    cam.data.sensor_fit = "VERTICAL" if portrait else "HORIZONTAL"
    cam.data.lens = lens
    cam.data.clip_start, cam.data.clip_end = 0.05, 30000.0
    cam.data.dof.use_dof = False
    # soft things (no lines) move to their own collection
    soft = bpy.data.collections.new("soft")
    sc.collection.children.link(soft)
    for o in list(bpy.data.objects):
        if o.type == "MESH" and (base(o.name) in SOFT) and any(c.name in ("path", "plaza") for c in o.users_collection):
            for c in list(o.users_collection):
                c.objects.unlink(o)
            soft.objects.link(o)
    # the accent ids
    for o in bpy.data.objects:
        b = base(o.name)
        iid = 0
        if any(c.name == "torii" for c in o.users_collection):
            iid = 1
        elif b.endswith("_noren") or b.endswith("_sign"):
            iid = 2
        elif b == "koi":
            iid = 3
        elif b in ("lantern_glow", "chochin"):
            iid = 4
        elif b == "pond_basin":
            iid = 5
        if b == "pond_water":                   # painted, not rendered: the koi show through
            o.hide_render = True
        o["ink_id"] = float(iid)
    # the view layers
    vl0 = sc.view_layers[0]
    vl0.name = "beauty"
    names = ["beauty", "depth", "linedepth", "lines", "mask"]
    for n in names[1:]:
        if n not in sc.view_layers:
            sc.view_layers.new(n)
    dist = emit_override("ov_dist", lambda g: g.n("ShaderNodeCameraData").outputs["View Distance"])
    ids = emit_override("ov_id", lambda g: g.n("ShaderNodeAttribute", attribute_name="ink_id",
                                                attribute_type="OBJECT").outputs["Fac"])
    hold = bpy.data.materials.new("ov_hold")
    g = BT.G(hold)
    g.out(g.n("ShaderNodeHoldout").outputs[0])
    for vl in sc.view_layers:
        vl.use_freestyle = vl.name == "lines"
        vl.material_override = {"depth": dist, "linedepth": dist, "mask": ids, "lines": hold}.get(vl.name)
        for lc in vl.layer_collection.children:
            lc.exclude = vl.name in ("linedepth", "lines") and lc.name in ("forest", "far", "sky", "soft")
    # Freestyle: a brush, ink pooling at both ends, a calligraphic nib, a hand's tremor
    sc.render.use_freestyle = True
    sc.render.line_thickness_mode = "ABSOLUTE"
    k = math.sqrt(W * H / (1440 * 900))
    fs = sc.view_layers["lines"].freestyle_settings
    fs.mode = "EDITOR"
    fs.use_culling = True
    fs.crease_angle = radians(float(A.get("crease", "128")))
    while len(fs.linesets):
        fs.linesets.remove(fs.linesets[0])
    for name, color, th, edges in (("contour", (0.0, 0.0, 0.0), 3.4 * k, ("silhouette", "border", "external_contour")),
                                   ("detail", (0.0, 0.0, 1.0), 1.3 * k, ("crease",))):
        ls = fs.linesets.new(name)
        ls.select_by_visibility = True
        ls.visibility = "VISIBLE"
        ls.select_by_edge_types = True
        for e in ("silhouette", "border", "crease", "external_contour", "contour", "material_boundary"):
            if hasattr(ls, f"select_{e}"):
                setattr(ls, f"select_{e}", e in edges)
        st = bpy.data.linestyles.new(f"brush_{name}")
        ls.linestyle = st
        st.color = color
        st.thickness = th
        st.thickness_position = "CENTER"
        st.use_chaining = True
        st.chaining = "PLAIN"
        st.use_same_object = True
        st.caps = "BUTT"                        # ROUND caps crashed on a NaN thickness (degenerate strokes)
        # short strokes (single roof tiles, slats) would ink a roof solid black: keep the long ones
        st.use_length_min, st.length_min = True, (16.0 if name == "contour" else 10.0) * k
        m = st.thickness_modifiers.new("pool", "ALONG_STROKE")
        m.mapping = "CURVE"
        pts = m.curve.curves[0].points
        pts[0].location, pts[1].location = (0.0, 1.0), (1.0, 0.9)
        for x, y in ((0.1, 0.5), (0.45, 0.68), (0.85, 0.48)):
            pts.new(x, y)
        m.curve.update()
        m.value_min, m.value_max, m.blend = 0.35, 1.45, "MULTIPLY"
        c = st.thickness_modifiers.new("nib", "CALLIGRAPHY")
        c.orientation, c.thickness_min, c.thickness_max, c.influence = 55.0, 0.45 * th, 1.5 * th, 0.55
        dc = st.thickness_modifiers.new("depth", "DISTANCE_FROM_CAMERA")   # far strokes thin to a hair
        dc.range_min, dc.range_max, dc.value_min, dc.value_max = 9.0, 42.0, 1.0, 0.22
        dc.mapping, dc.blend = "LINEAR", "MULTIPLY"
        nz = st.thickness_modifiers.new("press", "NOISE")
        nz.amplitude, nz.period, nz.blend = 0.45 * th, 26.0, "ADD"
        w = st.geometry_modifiers.new("tremor", "PERLIN_NOISE_1D")
        w.frequency, w.amplitude, w.octaves = 5.0, 0.9 * k, 2
        bs = st.geometry_modifiers.new("overshoot", "BACKBONE_STRETCHER")
        bs.backbone_length = 3.0 * k
    # render each layer alone
    stem = os.path.join(RAW, f"{shot}.{size}")
    times = {}
    for n in [x for x in names if x in A.get("only", ",".join(names)).split(",")]:
        for vl in sc.view_layers:
            vl.use = vl.name == n
        data = n in ("depth", "linedepth", "mask")
        st_ = sc.render.image_settings
        if data:
            st_.file_format, st_.color_mode, st_.color_depth = "OPEN_EXR", "RGBA", "32"
        else:
            st_.file_format, st_.color_mode, st_.color_depth = "PNG", "RGBA", "8"
        sc.view_settings.view_transform = "Standard" if n == "lines" else "AgX"
        try:
            sc.view_settings.look = "AgX - Medium High Contrast" if n == "beauty" else "None"
        except Exception:
            pass
        sc.view_settings.exposure = 0.0
        sc.render.filepath = f"{stem}.{n}.{'exr' if data else 'png'}"
        t = time.time()
        bpy.ops.render.render(write_still=True)
        times[n] = round(time.time() - t, 1)
        print(f"LAYER {shot}.{size}.{n} {times[n]}s")
    print("TIMES", times)


# ---------------------------------------------------------------- the painter (numpy)
def load(path, data=False):
    im = bpy.data.images.load(path)
    if data:
        im.colorspace_settings.name = "Non-Color"
    w, h = im.size
    a = np.array(im.pixels[:], dtype=np.float32).reshape(h, w, 4)[::-1].copy()   # row 0 = top
    bpy.data.images.remove(im)
    return a


def save(path, rgb):
    h, w = rgb.shape[:2]
    a = np.ones((h, w, 4), dtype=np.float32)
    a[..., :3] = np.clip(rgb, 0, 1)
    im = bpy.data.images.new(os.path.basename(path), w, h, alpha=False)
    im.pixels.foreach_set(a[::-1].ravel())
    im.filepath_raw = path
    im.file_format = "PNG"
    im.save()
    bpy.data.images.remove(im)


def box(a, r):
    """Box blur, radius r (px), along both axes (cumulative sums)."""
    r = int(max(1, round(r)))
    out = a
    for ax in (0, 1):
        pad = [(0, 0)] * a.ndim
        pad[ax] = (r + 1, r)
        c = np.cumsum(np.pad(out, pad, mode="edge"), axis=ax, dtype=np.float64)
        n = out.shape[ax]
        hi = np.take(c, np.arange(2 * r + 1, 2 * r + 1 + n), axis=ax)
        lo = np.take(c, np.arange(0, n), axis=ax)
        out = ((hi - lo) / (2 * r + 1)).astype(np.float32)
    return out


def blur(a, r):
    for _ in range(3):
        a = box(a, max(1, r / 1.7))
    return a


def shift(a, dx, dy):
    return np.roll(np.roll(a, int(dy), axis=0), int(dx), axis=1)


def upsample(g, h, w):
    gh, gw = g.shape
    y = np.linspace(0, gh - 1.001, h)
    x = np.linspace(0, gw - 1.001, w)
    y0, x0 = y.astype(int), x.astype(int)
    fy, fx = (y - y0)[:, None], (x - x0)[None, :]
    fy, fx = fy * fy * (3 - 2 * fy), fx * fx * (3 - 2 * fx)
    a = g[y0][:, x0] * (1 - fx) + g[y0][:, x0 + 1] * fx
    b = g[y0 + 1][:, x0] * (1 - fx) + g[y0 + 1][:, x0 + 1] * fx
    return (a * (1 - fy) + b * fy).astype(np.float32)


def fbm(h, w, scale, octaves=4, seed=0, aspect=(1.0, 1.0)):
    rng = np.random.default_rng(seed)
    out = np.zeros((h, w), np.float32)
    amp, tot = 1.0, 0.0
    for o in range(octaves):
        sy = max(2, int(h / (scale * aspect[0]) * 2 ** o) + 2)
        sx = max(2, int(w / (scale * aspect[1]) * 2 ** o) + 2)
        out += amp * upsample(rng.random((sy, sx), dtype=np.float32), h, w)
        tot += amp
        amp *= 0.5
    return out / tot


def smoothstep(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


def grad(a):
    gy, gx = np.gradient(a)
    return np.sqrt(gx * gx + gy * gy)


def washi(h, w, seed=1, base=(0.95, 0.915, 0.83)):
    """Warm washi: mottled, with kozo fibres and a fine tooth."""
    rng = np.random.default_rng(seed)
    mott = 0.965 + 0.05 * fbm(h, w, 220, 4, seed)
    tooth = 1.0 + 0.022 * (rng.random((h, w), dtype=np.float32) - 0.5) + 0.03 * (fbm(h, w, 6, 2, seed + 1) - 0.5)
    fib = np.zeros((h, w), np.float32)
    for _ in range(int(h * w / 600)):          # short curved fibres
        x, y = rng.uniform(0, w), rng.uniform(0, h)
        ang, L, curl = rng.uniform(0, math.pi), rng.uniform(6, 40), rng.uniform(-0.06, 0.06)
        s = rng.choice((-1.0, 1.0)) * rng.uniform(0.02, 0.06)
        for k in range(int(L)):
            ang += curl
            x += math.cos(ang)
            y += math.sin(ang)
            if 0 <= x < w and 0 <= y < h:
                fib[int(y), int(x)] += s
    fib = blur(fib, 0.6)
    p = np.stack([base[i] * mott * tooth * (1 + fib) for i in range(3)], -1)
    return np.clip(p, 0, 1)


def splatter(h, w, seed, spots):
    """Ink drops and spray: [(x, y, r)] in px, with satellite droplets and ragged edges."""
    rng = np.random.default_rng(seed)
    d = np.zeros((h, w), np.float32)
    yy, xx = np.mgrid[0:h, 0:w]
    rag = fbm(h, w, 5, 2, seed + 7)
    for (cx, cy, r) in spots:
        r0 = r * (0.8 + 0.4 * rag)
        d = np.maximum(d, smoothstep(r0 + 1.0, r0 - 0.6, np.hypot(xx - cx, yy - cy)))
        for _ in range(int(14 + r * 2)):
            a = rng.uniform(0, 2 * math.pi)
            dist = r * rng.uniform(1.3, 5.0)
            rr = max(0.6, r * rng.uniform(0.05, 0.22))
            sx, sy = cx + math.cos(a) * dist, cy + math.sin(a) * dist
            y0, y1 = int(max(0, sy - rr - 2)), int(min(h, sy + rr + 3))
            x0, x1 = int(max(0, sx - rr - 2)), int(min(w, sx + rr + 3))
            if y1 > y0 and x1 > x0:
                dd = np.hypot(xx[y0:y1, x0:x1] - sx, yy[y0:y1, x0:x1] - sy)
                d[y0:y1, x0:x1] = np.maximum(d[y0:y1, x0:x1], smoothstep(rr + 0.8, rr - 0.4, dd))
    return d


class Shot:
    def __init__(self, shot, size):
        stem = os.path.join(RAW, f"{shot}.{size}")
        self.shot, self.size = shot, size
        self.beauty = load(f"{stem}.beauty.png")
        self.lines = load(f"{stem}.lines.png")
        self.depth = load(f"{stem}.depth.exr", True)[..., 0]
        self.ldepth = load(f"{stem}.linedepth.exr", True)[..., 0]
        self.mask = np.round(load(f"{stem}.mask.exr", True)[..., 0]).astype(int)
        h, w = self.depth.shape
        self.h, self.w = h, w
        self.k = math.sqrt(w * h / (1440 * 900))
        sky = self.beauty[..., 3] < 0.5
        self.sky = blur(sky.astype(np.float32), 1.0)
        self.depth = np.where(self.depth > 0.0, self.depth, 1e4)
        self.ldepth = np.where(self.ldepth > 0.0, self.ldepth, 1e4)
        rgb = self.beauty[..., :3]
        self.rgb = rgb
        self.Y = 0.2126 * rgb[..., 0] + 0.7152 * rgb[..., 1] + 0.0722 * rgb[..., 2]
        # lines: hidden where something nearer stands in front (3 x 3 minima on both depths)
        def mn(a):
            out = a.copy()
            for dy in (-1, 0, 1):
                for dx in (-1, 0, 1):
                    out = np.minimum(out, shift(a, dx, dy))
            return out
        dall, dline = mn(self.depth), mn(self.ldepth)
        vis = (dall + 0.25 + 0.01 * dline >= dline).astype(np.float32)
        a = self.lines[..., 3] * vis
        detail = (self.lines[..., 2] > 0.5) & (self.lines[..., 0] < 0.5)
        self.L = a * (~detail)               # silhouettes
        self.Ld = a * detail                 # creases
        self.soft = (dall + 0.3 < dline).astype(np.float32)   # trees, ferns, moss: wash only
        self.far = smoothstep(14.0 if shot == "A" else 30.0, 70.0 if shot == "A" else 110.0, self.depth)
        self.seed = (1 if shot == "A" else 2) * 10 + (0 if size == "1440" else 5)

    def tone(self):
        """Ink density from the beauty's light: a few organic wash levels that bleed."""
        h, w, k = self.h, self.w, self.k
        Y = blur(self.Y, 2.2 * k) * (1 - self.soft) + blur(self.Y, 7.0 * k) * self.soft   # masses, not texture
        D0 = smoothstep(0.12, 0.95, (1 - Y) ** 1.25)
        n = fbm(h, w, 40 * k, 3, self.seed)
        x = D0 * 4 + (n - 0.5) * 0.7
        Dp = (np.floor(x) + smoothstep(0.35, 0.65, x - np.floor(x))) / 4
        Dp = np.clip(0.35 * D0 + 0.65 * Dp, 0, 1)
        wet = blur(Dp, 1.6 * k)
        wet = wet * (1 - self.soft) + blur(Dp, 4.0 * k) * self.soft        # trees: wetter, looser
        edge = grad(blur(wet, 3 * k)) * 9.0 / max(k, 0.4)                     # pigment pools at the wet edge
        D = np.clip(wet + 0.35 * np.clip(edge, 0, 0.6), 0, 1)
        D *= 1 - 0.45 * self.soft                                            # trees are a light wash: leave paper
        lac = blur((self.mask == 1).astype(np.float32), 0.8 * k)             # the lacquer reads as a mid wash
        D = D * (1 - lac) + (0.3 + 0.45 * D0) * lac
        pond = blur((self.mask == 5).astype(np.float32), 1.5 * k)             # still water: a deep, even wash
        D = D * (1 - pond) + (0.5 + 0.15 * fbm(h, w, 25 * k, 2, 61)) * pond
        D *= 1 - 0.85 * self.far                                             # distance dissolves into mist
        mist = 0.05 + 0.12 * fbm(h, w, 260 * k, 3, self.seed + 3)            # a pale wash in the sky
        D = D * (1 - self.sky) + mist * self.sky
        D *= 0.88 + 0.24 * fbm(h, w, 2.5, 2, self.seed + 4)                  # granulation
        return np.clip(D, 0, 1)

    def strokes(self, dry=True):
        h, w, k = self.h, self.w, self.k
        L, Ld = self.L, self.Ld * 0.6
        if dry:   # dry brush: long strokes break up on the paper's tooth
            streak = np.maximum(fbm(h, w, 3 * k, 2, self.seed + 5, (1.0, 6.0)), fbm(h, w, 3 * k, 2, self.seed + 6, (6.0, 1.0)))
            L = L * (0.45 + 0.55 * smoothstep(0.32, 0.62, streak))
            L = np.maximum(L, smoothstep(0.85, 1.0, self.lines[..., 3]) * self.L * 0.9)   # cores stay solid
        L = L * (1 - 0.55 * self.far)
        Ld = Ld * (1 - 0.7 * self.far)
        bleed = blur(self.L, 1.4 * k) * 0.35                                  # wet edges
        return np.clip(np.maximum(L, Ld) + bleed * (1 - L), 0, 1)


INK = np.array((0.075, 0.068, 0.062), np.float32)


def sumi(S, accents=False, reveal=None):
    h, w, k = S.h, S.w, S.k
    paper = washi(h, w, S.seed)
    D = S.tone()
    Ls = S.strokes()
    spots = ([(w * 0.9, h * 0.86, 7 * k), (w * 0.94, h * 0.9, 3 * k), (w * 0.07, h * 0.12, 4 * k)]
             if S.shot == "A" else [(w * 0.92, h * 0.1, 5 * k), (w * 0.06, h * 0.9, 6 * k)])
    sp = splatter(h, w, S.seed + 9, spots)
    if reveal is not None:
        lines_on, wash_on, front = reveal
        D *= wash_on
        Ls *= lines_on
        D = np.clip(D + front, 0, 1)
        sp *= 0
    wash = (paper * (1 - D[..., None]) + INK * D[..., None] * (0.9 + 0.1 * paper))
    # cool the mid washes a touch, as diluted ink does on washi
    wash = wash * (1 - 0.06 * (D * (1 - D))[..., None] * np.array((1.0, 0.4, -0.6), np.float32))
    C = wash
    if accents:
        C = accent(S, C, D, reveal)
    ink = np.clip(Ls + sp, 0, 1)[..., None]
    C = C * (1 - ink) + INK * ink
    if accents and reveal is None:
        C = seal(C, S)
    return C


def accent(S, C, D, reveal):
    h, w, k = S.h, S.w, S.k
    on = 1.0 if reveal is None else reveal[1]
    m = lambda i: blur((S.mask == i).astype(np.float32), 0.7 * k) * on
    # vermilion torii: a flat lacquer red, shaded by the ink tone, the paper showing through a little
    V = np.array((0.80, 0.24, 0.14), np.float32)
    shade = (1 - 0.55 * smoothstep(0.2, 0.95, 1 - S.Y))[..., None]
    torii = np.clip(V * shade * (0.9 + 0.1 * C / np.maximum(C.max(), 1e-3)), 0, 1)
    C = C * (1 - m(1)[..., None]) + torii * m(1)[..., None]
    # noren and koi in their own colours (the names stay readable)
    for i, sat in ((2, 1.15), (3, 1.25)):
        col = S.rgb
        g = col.mean(-1, keepdims=True)
        col = np.clip(g + (col - g) * sat, 0, 1) * 0.95 + 0.04
        C = C * (1 - m(i)[..., None]) + col * m(i)[..., None]
    # warm lantern glow: the lit paper, and a soft halo bleeding into the washi
    g = (S.mask == 4).astype(np.float32) * smoothstep(0.45, 0.9, S.Y) * on
    halo = np.clip(blur(g, 9 * k) * 2.2 + blur(g, 2.5 * k), 0, 1)[..., None]
    warm = np.array((1.0, 0.7, 0.35), np.float32)
    C = C * (1 - 0.55 * halo) + warm * 0.55 * halo
    return C


def seal(C, S):
    """A small red seal, bottom right: a carved torii pictogram (no text)."""
    h, w, k = S.h, S.w, S.k
    s = int(46 * k)
    x0, y0 = int(w - s - 34 * k), int(h - s - 30 * k)
    yy, xx = np.mgrid[0:s, 0:s] / max(s, 1)
    rag = fbm(s, s, 3, 2, 77)
    body = (np.minimum.reduce([xx, yy, 1 - xx, 1 - yy]) > 0.03 + 0.02 * rag).astype(np.float32)
    carve = np.zeros((s, s), np.float32)
    carve[(yy > 0.18) & (yy < 0.27) & (xx > 0.16) & (xx < 0.84)] = 1          # kasagi
    carve[(yy > 0.34) & (yy < 0.40) & (xx > 0.24) & (xx < 0.76)] = 1          # nuki
    carve[(yy > 0.18) & (yy < 0.84) & (np.abs(xx - 0.33) < 0.045)] = 1        # pillars
    carve[(yy > 0.18) & (yy < 0.84) & (np.abs(xx - 0.67) < 0.045)] = 1
    ink = body * (1 - carve) * (0.82 + 0.18 * (rag > 0.35))
    red = np.array((0.74, 0.12, 0.08), np.float32)
    patch = C[y0:y0 + s, x0:x0 + s]
    C[y0:y0 + s, x0:x0 + s] = patch * (1 - ink[..., None] * 0.92) + red * ink[..., None] * 0.92
    return C


PALETTE = np.array([(0.12, 0.16, 0.30), (0.22, 0.33, 0.52), (0.55, 0.64, 0.76),      # indigo
                    (0.76, 0.24, 0.15), (0.55, 0.16, 0.12),                          # vermilion
                    (0.79, 0.58, 0.25), (0.88, 0.77, 0.55),                          # ochre
                    (0.48, 0.56, 0.42), (0.30, 0.38, 0.29),                          # sage
                    (0.93, 0.88, 0.76), (0.15, 0.13, 0.12),                          # paper, sumi
                    (0.66, 0.63, 0.57), (0.42, 0.41, 0.39)], np.float32)             # diluted sumi greys


def ukiyoe(S):
    h, w, k = S.h, S.w, S.k
    paper = washi(h, w, S.seed, (0.94, 0.89, 0.77))
    src = blur(S.rgb, 1.5 * k) * (1 - S.soft[..., None]) + blur(S.rgb, 9 * k) * S.soft[..., None]
    # contrast toward woodblock values, then nearest palette entry, then a mode filter for flat fields
    g = src.mean(-1, keepdims=True)
    src = np.clip(g + (src - g) * 1.35, 0, 1)
    src = src * (1 - 0.35 * S.far[..., None]) + np.array((0.55, 0.64, 0.76), np.float32) * 0.35 * S.far[..., None]   # aerial indigo
    d = ((src[:, :, None, :] - PALETTE[None, None]) ** 2 * np.array((0.9, 1.2, 0.7))).sum(-1)
    d[..., 4] += 0.02
    d[..., 10] += 0.03
    lab = np.argmin(d, -1)
    r_ = 2.5 * k
    onehot = np.stack([blur((lab == i).astype(np.float32), r_) * (1 - S.soft) + blur((lab == i).astype(np.float32), 6 * r_) * S.soft
                       for i in range(len(PALETTE))], -1)
    lab = np.argmax(onehot, -1)
    C = PALETTE[lab]
    # the woods: flat bands by distance (near dark sage .. far misty indigo), two tones each
    t = np.clip((S.depth - 6.0) / 70.0, 0, 1) + 0.12 * (fbm(h, w, 50 * k, 2, 31) - 0.5)
    band = np.clip(np.floor(t * 3), 0, 2).astype(int)
    tone = blur(S.Y, 5 * k) > 0.42 + 0.06 * (fbm(h, w, 30 * k, 2, 32) - 0.5)
    WOOD = np.array([[(0.20, 0.27, 0.21), (0.40, 0.49, 0.36)], [(0.31, 0.40, 0.34), (0.55, 0.62, 0.49)],
                     [(0.36, 0.45, 0.58), (0.60, 0.68, 0.78)]], np.float32)
    wood = WOOD[band, tone.astype(int)]
    soft = blur(S.soft, 1.5 * k)[..., None]
    C = C * (1 - soft) + wood * soft
    # the pond: indigo water, a lighter band where it reflects the sky
    pond = blur((S.mask == 5).astype(np.float32), 0.8 * k)[..., None]
    water = np.where((blur(S.Y, 3 * k) > 0.38)[..., None], PALETTE[1], PALETTE[0])
    C = C * (1 - pond) + water * pond
    # the torii: vermilion, darker where shaded
    tor = blur((S.mask == 1).astype(np.float32), 0.7 * k)[..., None]
    ver = np.where((blur(S.Y, 2 * k) > 0.45)[..., None], PALETTE[3], PALETTE[4])
    C = C * (1 - tor) + ver * tor
    # the sky: indigo bokashi, dark at the top, fading to the paper at the horizon
    yy = (np.arange(h, dtype=np.float32) / h)[:, None]
    t = smoothstep(0.0, 0.55, yy)
    skyc = (PALETTE[1][None, None] * (1 - t[..., None]) + PALETTE[9][None, None] * t[..., None])
    skyc = skyc * (0.97 + 0.03 * fbm(h, w, 90 * k, 2, 5)[..., None])
    C = C * (1 - S.sky[..., None]) + skyc * S.sky[..., None]
    # wood grain from the block, the paper's texture, a hair of misregistration
    grain = fbm(h, w, 4 * k, 3, 21, (1.0, 14.0))
    C = shift(C, int(1 * k + 0.5), 0) * (0.94 + 0.1 * grain[..., None])
    C = C * (paper / 0.9)
    # firm key-block outlines
    L = smoothstep(0.25, 0.45, S.L)
    L = np.maximum(L, box(L, 0.6 * k) > 0.25).astype(np.float32) if k > 0.7 else L
    Ld = smoothstep(0.35, 0.6, S.Ld) * 0.85
    key = np.array((0.11, 0.10, 0.11), np.float32)
    C = C * (1 - np.clip(L + Ld, 0, 1)[..., None]) + key * np.clip(L + Ld, 0, 1)[..., None]
    return np.clip(C, 0, 1)


def watercolour(S):
    h, w, k = S.h, S.w, S.k
    paper = washi(h, w, S.seed, (0.97, 0.95, 0.90))
    W = S.rgb
    g = W.mean(-1, keepdims=True)
    W = np.clip(g + (W - g) * 0.85, 0, 1)
    W = 1 - (1 - W) * 0.9                                # transparent washes: lighter than the light
    skyw = np.stack([0.80 + 0.06 * fbm(h, w, 160 * k, 3, 8), 0.87 + 0.04 * fbm(h, w, 160 * k, 3, 9),
                     np.full((h, w), 0.95, np.float32)], -1)
    W = W * (1 - S.sky[..., None]) + skyw * S.sky[..., None]
    Dw = 1 - W
    Dw = blur(Dw, 3.0 * k) * (1 - S.soft[..., None]) + blur(Dw, 9.0 * k) * S.soft[..., None]
    Dw = shift(Dw, int(6 * k), int(-4 * k))              # off-register
    Dw = np.maximum(Dw, blur(Dw, 7 * k) * 0.85)          # the wash bleeds past the lines
    lum = Dw.mean(-1)
    edge = np.clip(grad(blur(lum, 4 * k)) * 10 / max(k, 0.4), 0, 0.5)
    Dw = Dw * (1 + 1.1 * edge[..., None])                # darker where the puddle dried
    Dw *= (1 - 0.18 * smoothstep(0.7, 0.8, fbm(h, w, 70 * k, 3, 12)))[..., None]   # a few blooms
    Dw *= (0.85 + 0.3 * fbm(h, w, 2.2, 2, 13))[..., None]                            # granulation
    Dw *= (1 - 0.7 * S.far - 0.25 * S.soft)[..., None]
    C = paper * (1 - np.clip(Dw, 0, 1))
    Ls = S.strokes() * (0.9 - 0.25 * S.far)
    Ls = np.clip(Ls ** 1.2, 0, 1)[..., None]
    sepia = np.array((0.16, 0.12, 0.10), np.float32)
    return np.clip(C * (1 - Ls) + sepia * Ls, 0, 1)


def drawing(S):
    """Shot A, style 2, mid-scroll: the world painting itself in from the near steps upward."""
    h, w, k = S.h, S.w, S.k
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    yn, xn = yy / h, xx / w
    n = fbm(h, w, 60 * k, 4, 41)
    F = 0.62 * (1 - yn) + 0.18 * np.abs(xn - 0.5) + 0.32 * n          # paints from the bottom middle up
    thr = 0.56
    lines_on = smoothstep(thr + 0.02, thr - 0.02, F)
    wash_on = smoothstep(thr - 0.07, thr - 0.13, F)
    front = 0.22 * smoothstep(thr - 0.05, thr - 0.08, F) * smoothstep(thr - 0.16, thr - 0.08, F)   # the wet front
    C = sumi(S, accents=True, reveal=(lines_on, wash_on, front))
    # a few drips where the brush lifted
    sp = splatter(h, w, 99, [(w * 0.62, h * 0.47, 3.5 * k), (w * 0.33, h * 0.58, 2.5 * k)])
    sp *= smoothstep(thr + 0.06, thr - 0.04, F)
    return C * (1 - sp[..., None]) + INK * sp[..., None]


def paint():
    os.makedirs(OUT, exist_ok=True)
    t0 = time.time()
    jobs = [("A", "1440"), ("B", "1440"), ("B", "390")]
    for shot, size in jobs:
        if not os.path.exists(os.path.join(RAW, f"{shot}.{size}.beauty.png")):
            continue
        S = Shot(shot, size)
        styles = {"1": lambda: sumi(S), "2": lambda: sumi(S, accents=True), "3": lambda: ukiyoe(S),
                  "4": lambda: watercolour(S)}
        want = ["2"] if size == "390" else list(styles)
        for st in want:
            t = time.time()
            save(os.path.join(OUT, f"{st}-{shot}.{size}.png"), styles[st]())
            print(f"PAINTED {st}-{shot}.{size} in {time.time() - t:.1f}s")
        if shot == "A" and size == "1440":
            save(os.path.join(OUT, "2-A-drawing.1440.png"), drawing(S))
            print("PAINTED 2-A-drawing.1440")
    print(f"paint total {time.time() - t0:.0f}s")


if MODE == "layers":
    layers()
elif MODE == "paint":
    paint()
else:
    raise SystemExit(f"unknown --mode {MODE}")
