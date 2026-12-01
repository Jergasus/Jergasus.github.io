"""El escaparate shop kit: every mesh of public/shop/shop.glb, built from code,
plus its baked lightmap. Grown from `shop_mockup.py` (same silhouette and bevels).

Headless only (Blender 5.3):

    Blender -b --python art/blender/build_shop.py -- [mode] [key=value ...]

Modes:
    build   (default; alias `build+bake+export`) builds the kit, bakes the
            lightmap and writes art/blender/out/shop.raw.glb +
            art/blender/out/lightmap-0.png (~4.5 min on an M4 GPU).
            Options: samples=512 ao_samples=256 size=2048 denoise=1, the
            light rig (key key_pos key_size fill world inside ao_dist ao_pow
            clay), packing (angle margin) and bake=0 (skip the bake, for
            geometry iteration).
            Then run `npm run shop` (scripts/optimize-shop.mjs).
    render  beat=N w= h= out= [pct= samples= exp= sign= font= dressings=]  the
            approved mockup look (Eevee, coloured lights, bloom) re-rendered on
            the kit: the static tier's stills. `sign=` is the neutral sign's text
            (per locale), `font=` the display .ttf, `dressings=` the JSON of
            src/content/dressings.ts. scripts/render-stills.ts drives it.
    check   beat=1|3 w= h= out=  the realtime-equivalent preview: dressing
            colour x baked lightmap as flat emission, no lights. It reads the
            last build's raw GLB and lightmap.

Every run starts from read_homefile(use_empty=True) in its own scene, so it is
idempotent and never touches a user's open file.

Conventions. Built in Blender axes like the mockup (Z up, the facade at y = 0
facing -Y, the camera side). On export every part moves +OY so the plinth's
front-centre floor is the origin; the glTF exporter turns Z-up into Y-up, so in
three.js the shop faces +Z. Parts have identity transforms except the pivots:
`door` (hinge axis), `shutter_window` and `shutter_door` (roll top, slats hang
to -Y). The contract lives in art/blender/SHOP_CONTRACT.md.
"""

import inspect
import json
import math
import os
import struct
import sys
import time
from math import radians

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

# ---------------------------------------------------------------- args, paths
argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
MODE = next((a for a in argv if "=" not in a), "build")
MODE = "build" if MODE == "build+bake+export" else MODE
A = dict(a.split("=", 1) for a in argv if "=" in a)

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))
OUT = os.path.join(HERE, "out")
RAW_GLB = os.path.join(OUT, "shop.raw.glb")
LIGHTMAP_PNG = os.path.join(OUT, "lightmap-0.png")
LIGHTMAP_FILE = "lightmap-0.webp"  # what public/shop ships (scripts/optimize-shop.mjs)
META_JSON = os.path.join(OUT, "shop.meta.json")
SCREENS = os.path.join(REPO, "public/stage/screens")  # the clip posters: the same images the live window shows
SCREEN_IMG = os.path.join(SCREENS, "le-tigre-cakes.webp")
SCREEN_TOBOGANES = os.path.join(SCREENS, "los-3-toboganes.webp")
SHOP_GLB = os.path.join(REPO, "public/shop/shop.glb")  # the shipped kit: where K lives on a fresh checkout
# The page's display face (Schibsted Grotesk 800) as a .ttf: `font=` (scripts/render-stills.ts converts the woff2).
FONT_ROUND = A.get("font") or "/System/Library/Fonts/Supplemental/Arial Rounded Bold.ttf"
FONT_SERIF = "/System/Library/Fonts/Supplemental/Georgia Bold.ttf"

# ---------------------------------------------------------------- dimensions (mockup axes, metres)
X0, X1, Y0, Y1, Z0, ZT = -2.0, 2.0, 0.0, 1.8, 0.14, 3.3
# Window: the mockup's width, sill raised from 0.80 so the glass is exactly 5:3 (2.02 x 1.212 m).
WIN = (-1.72, 0.42, 0.968, 2.30)  # x0 x1 z0 z1
DOOR = (0.72, 1.62, 0.18, 2.30)
SB = (-1.78, 1.78, -0.12, 0.0, 2.84, 3.14)  # sign board x0 x1 y0 y1 z0 z1
GLASS = (WIN[0] + 0.06, WIN[1] - 0.06, WIN[2] + 0.06, WIN[3] - 0.06)
AW_X0, AW_X1 = WIN[0] - 0.14, WIN[1] + 0.14
AW_TOP, AW_DROP, AW_OUT = 2.76, 0.30, 0.9
AW_STRIPES = 11
PLINTH_FRONT = -1.36  # the kerb's front face
OY = -PLINTH_FRONT  # export shift: plinth front-centre floor -> origin
DOOR_HINGE = Vector((DOOR[1] - 0.05, 0.08, 0.0))
SHUTTER_Y = -0.05
SLAT = 0.072
DOOR_OPEN_DEG = 78.0

PART_NAMES = [
    "plinth", "shell", "facade", "pilasters", "cornice", "window_frame", "window_screen", "door",
    "door_frame", "awning", "sign_board", "sign_face", "shutter_window", "shutter_door", "interior",
    "layer_blueprint", "layer_lights",
]
UNLIT = {"layer_blueprint"}  # no lightmap
# Lightmap texel weight per part (1 = the shared density). Glow cards only need a token island.
UV_WEIGHT = {"layer_lights": 0.12, "window_screen": 0.5, "interior": 0.75}


def warn(ex):
    """Log an optional-API failure (enum or property missing in this Blender) and go on."""
    print(f"WARN line {inspect.stack()[1].lineno}: {type(ex).__name__}: {ex}")


def need(path, what):
    """Fail with a clear message when a tracked input is missing."""
    if not os.path.exists(path):
        raise SystemExit(f"build_shop.py: missing {what}: {path}")
    return path


def srgb(h, a=1.0):
    h = h.lstrip("#")
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return (*[(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4) for x in c], a)


# ---------------------------------------------------------------- scene
def fresh_scene(name):
    # read_homefile wipes the open file: never let this run inside a live session.
    assert bpy.app.background, "build_shop.py must run headless (blender -b)"
    bpy.ops.wm.read_homefile(use_empty=True)
    old = bpy.context.scene
    sc = bpy.data.scenes.new(name)
    if bpy.context.window:
        bpy.context.window.scene = sc
    if old is not None and old != sc:
        bpy.data.scenes.remove(old)
    return sc


scene = fresh_scene({"build": "shop_kit", "render": "shop_render", "check": "shop_check"}.get(MODE, "shop_kit"))
COL = scene.collection


def select_only(objs, active=None):
    for o in scene.objects:
        o.select_set(False)
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = active or (objs[0] if objs else None)


# ---------------------------------------------------------------- piece builders
_MARK = {}


def mark(name):
    """Marker material: only used to tell boolean faces apart before parts are joined."""
    if name not in _MARK:
        _MARK[name] = bpy.data.materials.new("mark_" + name)
    return _MARK[name]


def box_mesh(name, b):
    x0, x1, y0, y1, z0, z1 = b
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co = Vector(((x0 + x1) / 2 + v.co.x * (x1 - x0), (y0 + y1) / 2 + v.co.y * (y1 - y0),
                       (z0 + z1) / 2 + v.co.z * (z1 - z0)))
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    return me


def new_obj(name, me):
    ob = bpy.data.objects.new(name, me)
    COL.objects.link(ob)
    return ob


def finish(ob, bevel, seg, smooth=True):
    if bevel:
        bv = ob.modifiers.new("bevel", "BEVEL")
        bv.width = bevel
        bv.segments = seg
        bv.limit_method = "ANGLE"
        bv.angle_limit = radians(35)
        try:
            bv.harden_normals = True
        except Exception as ex:
            warn(ex)
    if smooth:
        ob.data.shade_smooth()


CUTTERS = []


def rbox(name, b, bevel=0.03, seg=3, cuts=(), mat=None):
    """Rounded box; cuts = [(bounds, marker_or_None)] exact boolean differences."""
    ob = new_obj(name, box_mesh(name, b))
    ob.data.materials.append(mat or mark("out"))
    if cuts and bevel:
        finish(ob, bevel, seg, smooth=False)
        bevel = 0
    for i, (cb, cm) in enumerate(cuts):
        cme = box_mesh(f"{name}_cut{i}", cb)
        cme.materials.append(cm or mark("out"))
        c = new_obj(f"{name}_cut{i}", cme)
        c.hide_render = True
        c.display_type = "WIRE"
        CUTTERS.append(c)
        mod = ob.modifiers.new(f"cut{i}", "BOOLEAN")
        mod.object = c
        mod.operation = "DIFFERENCE"
        mod.solver = "EXACT"
        try:
            mod.material_mode = "TRANSFER"
        except Exception as ex:
            warn(ex)
    finish(ob, bevel, seg, smooth=not cuts)
    return ob


def plain_box(name, b):
    ob = new_obj(name, box_mesh(name, b))
    ob.data.materials.append(mark("out"))
    return ob


def quad(name, verts, uvs):
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], [(0, 1, 2, 3)])
    uvl = me.uv_layers.new(name="UVMap")
    for li, uv in enumerate(uvs):
        uvl.data[li].uv = uv
    me.materials.append(mark("out"))
    return new_obj(name, me)


def plane_xz(name, x0, x1, z0, z1, y):
    """Upright quad facing -Y (the camera side) with 0-1 UVs."""
    return quad(name, [(x0, y, z0), (x1, y, z0), (x1, y, z1), (x0, y, z1)], [(0, 0), (1, 0), (1, 1), (0, 1)])


def sphere(name, c, r, seg=24):
    me = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=seg // 2, radius=r)
    bm.to_mesh(me)
    bm.free()
    me.shade_smooth()
    me.materials.append(mark("out"))
    ob = new_obj(name, me)
    ob.location = c
    return ob


def cyl(name, c, r, depth, seg=20, bevel=True):
    me = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=seg, radius1=r, radius2=r, depth=depth)
    bm.to_mesh(me)
    bm.free()
    me.materials.append(mark("out"))
    ob = new_obj(name, me)
    ob.location = c
    if bevel:
        finish(ob, min(r * 0.3, 0.01), 2)
    else:
        me.shade_smooth()
    return ob


def tube(name, a, b, r=0.016, seg=6):
    """Thin straight tube from a to b (blueprint lines: GL lines have no width in three.js)."""
    a, b = Vector(a), Vector(b)
    d = b - a
    ob = cyl(name, (a + b) / 2, r, d.length, seg=seg, bevel=False)
    ob.rotation_euler = d.to_track_quat("Z", "Y").to_euler()
    return ob


def shutter_slats(name, x0, x1, top, bottom):
    bm = bmesh.new()
    z = top
    while z - SLAT > bottom - 1e-4:
        bmesh.ops.create_cube(bm, size=1.0, matrix=Matrix.LocRotScale(
            Vector(((x0 + x1) / 2, SHUTTER_Y, z - SLAT / 2)), None, Vector((x1 - x0 - 0.02, 0.035, SLAT - 0.006))))
        z -= SLAT
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    me.materials.append(mark("out"))
    ob = new_obj(name, me)
    finish(ob, 0.014, 2)
    return ob, z


# ---------------------------------------------------------------- the kit
INTERIOR_COL = {
    "cavity": "#efe0c8", "wood": "#d2b08a", "top": "#ddd8cf", "metal": "#8c8f96",
}
JAR_COLS = ["#d97757", "#e9c46a", "#7aa6a1", "#f0e6d6", "#c45a6a", "#9db48a"]


def build_pieces():
    """Every piece in mockup axes, grouped by part: {part: [(obj, colour_hex_or_None)]}."""
    P = {n: [] for n in PART_NAMES}

    def add(part, ob, col=None):
        P[part].append((ob, col))
        return ob

    # plinth: pavement slab + kerb
    add("plinth", rbox("pave", (-2.5, 2.5, -1.25, 2.05, 0.0, Z0), bevel=0.045, seg=4))
    add("plinth", rbox("kerb", (-2.56, 2.56, PLINTH_FRONT, -1.08, 0.0, 0.09), bevel=0.035, seg=3))

    # body: one rounded box with the cavity, window and door cut out; split into
    # facade / shell / interior after the booleans are applied (see assemble()).
    P["body"] = [(rbox("body", (X0, X1, Y0, Y1, Z0, ZT), bevel=0.035, seg=3, cuts=[
        ((-1.86, 1.86, 0.2, 1.64, 0.24, 3.04), mark("cav")),
        ((WIN[0], WIN[1], -0.2, 0.4, WIN[2], WIN[3]), mark("rev")),
        ((DOOR[0], DOOR[1], -0.2, 0.4, DOOR[2], DOOR[3]), mark("rev")),
    ]), None)]

    # trim: pilasters, base band, sill, threshold
    for sx in (-1, 1):
        add("pilasters", rbox(f"pil{sx}", (-2.1 if sx < 0 else 1.86, -1.86 if sx < 0 else 2.1, -0.1, 0.05, Z0,
                                           ZT - 0.02), bevel=0.03, seg=3))
    add("pilasters", rbox("baseband", (-2.04, 2.04, -0.05, 1.84, Z0, 0.32), bevel=0.025, seg=3,
                          cuts=[((DOOR[0], DOOR[1], -0.2, 0.4, DOOR[2], 0.5), None)]))
    add("pilasters", rbox("sill", (WIN[0] - 0.08, WIN[1] + 0.08, -0.14, 0.06, WIN[2] - 0.09, WIN[2]),
                          bevel=0.025, seg=3))
    add("pilasters", rbox("threshold", (DOOR[0] - 0.04, DOOR[1] + 0.04, -0.16, 0.12, Z0, DOOR[2]), bevel=0.02,
                          seg=3))
    # cornice (trim) and the frieze under it (facade colour, so it joins the shell)
    add("cornice", rbox("cornice", (-2.2, 2.2, -0.2, 1.95, ZT, ZT + 0.16), bevel=0.05, seg=4))
    add("shell", rbox("cornice2", (-2.12, 2.12, -0.12, 1.88, ZT - 0.1, ZT), bevel=0.03, seg=3))

    # window frame ring, shutter guides and awning arms (detail colour)
    add("window_frame", rbox("winframe", (WIN[0], WIN[1], 0.04, 0.12, WIN[2], WIN[3]), bevel=0.012, seg=2,
                             cuts=[((GLASS[0], GLASS[1], -0.1, 0.3, GLASS[2], GLASS[3]), None)]))
    for gx in (WIN[0] - 0.03, WIN[1] + 0.03):
        add("window_frame", rbox(f"guide_w{gx}", (gx - 0.03, gx + 0.03, -0.09, 0.0, WIN[2], WIN[3]), bevel=0.012,
                                 seg=2))
    L = math.hypot(AW_OUT, AW_DROP)
    ang = math.atan2(AW_DROP, AW_OUT)
    for xx in (AW_X0 + 0.02, AW_X1 - 0.02):
        arm = add("window_frame", cyl(f"arm{xx}", (xx, -AW_OUT / 2, AW_TOP - AW_DROP / 2 - 0.12), 0.012, L * 0.98,
                                      seg=12))
        arm.rotation_euler = (radians(90) + ang, 0, 0)

    # door frame ring, door shutter guides and housing
    add("door_frame", rbox("doorframe", (DOOR[0], DOOR[1], 0.04, 0.12, DOOR[2], DOOR[3]), bevel=0.012, seg=2,
                           cuts=[((DOOR[0] + 0.05, DOOR[1] - 0.05, -0.1, 0.3, DOOR[2] - 0.1, DOOR[3] - 0.05),
                                  None)]))
    for gx in (DOOR[0] - 0.03, DOOR[1] + 0.03):
        add("door_frame", rbox(f"guide_d{gx}", (gx - 0.03, gx + 0.03, -0.09, 0.0, DOOR[2], DOOR[3]), bevel=0.012,
                               seg=2))
    add("door_frame", rbox("housing_d", (DOOR[0] - 0.05, DOOR[1] + 0.05, -0.16, 0.02, DOOR[3], DOOR[3] + 0.2),
                           bevel=0.06, seg=5))

    # door leaf (hinged at DOOR_HINGE): glazed panel as an inset slab, handle
    dx0, dx1, dz0, dz1 = DOOR[0] + 0.05, DOOR[1] - 0.05, DOOR[2] + 0.01, DOOR[3] - 0.05
    add("door", rbox("door", (dx0, dx1, 0.05, 0.11, dz0, dz1), bevel=0.015, seg=3,
                     cuts=[((dx0 + 0.14, dx1 - 0.14, -0.1, 0.3, 1.25, dz1 - 0.16), None)]))
    add("door", plain_box("doorglass", (dx0 + 0.14, dx1 - 0.14, 0.075, 0.085, 1.25, dz1 - 0.16)))
    add("door", rbox("handle", (dx0 + 0.07, dx0 + 0.11, -0.06, 0.05, 1.05, 1.35), bevel=0.015, seg=3))

    # awning: 11 rounded stripes and their valance (UV0.u runs 0-1 across the width)
    sw = (AW_X1 - AW_X0) / AW_STRIPES
    for i in range(AW_STRIPES):
        x0 = AW_X0 + i * sw
        ob = add("awning", rbox(f"aw{i}", (x0, x0 + sw, -L / 2, L / 2, -0.02, 0.02), bevel=0.012, seg=2))
        ob.rotation_euler = (ang, 0, 0)
        ob.location = (0, -AW_OUT / 2, AW_TOP - AW_DROP / 2)
        add("awning", rbox(f"val{i}", (x0, x0 + sw, -AW_OUT - 0.03, -AW_OUT, AW_TOP - AW_DROP - 0.15,
                                       AW_TOP - AW_DROP + 0.005), bevel=0.01, seg=2))

    # shutters, modelled fully down (their rest pose); bottom bar rides with the slats
    for part, (sx0, sx1, sz0, sz1) in (("shutter_window", WIN), ("shutter_door", DOOR)):
        slats, z = shutter_slats(part + "_slats", sx0, sx1, sz1, sz0)
        add(part, slats)
        add(part, rbox(part + "_bar", (sx0, sx1, -0.09, -0.01, z - 0.06, z + 0.005), bevel=0.02, seg=3))

    # sign board and the face the code paints with a CanvasTexture
    add("sign_board", rbox("signboard", SB, bevel=0.03, seg=4))
    add("sign_face", plane_xz("signface", SB[0] + 0.06, SB[1] - 0.06, SB[4] + 0.03, SB[5] - 0.03, SB[2] - 0.004))

    # window screen: the 5:3 glass, UV 0-1 for the clip
    add("window_screen", plane_xz("screen", GLASS[0], GLASS[1], GLASS[2], GLASS[3], 0.085))

    # interior: counter, shelves, jars, lamp cords (vertex colours = neutral albedo)
    add("interior", rbox("counter", (-1.45, 0.05, 0.95, 1.35, 0.24, 1.12), bevel=0.03, seg=3), "wood")
    add("interior", rbox("countertop", (-1.5, 0.1, 0.9, 1.4, 1.12, 1.17), bevel=0.015, seg=2), "top")
    for zz in (1.62, 2.04):
        add("interior", rbox(f"shelf{zz}", (-1.7, 0.35, 1.44, 1.64, zz, zz + 0.04), bevel=0.012, seg=2), "wood")
    k = 0
    for zz in (1.66, 2.08):
        for xx in [-1.55 + 0.27 * i for i in range(8)]:
            hgt = 0.14 + 0.07 * ((k * 7) % 3)
            add("interior", cyl(f"jar{k}", (xx, 1.54, zz + hgt / 2), 0.07, hgt, seg=16), JAR_COLS[k % 6])
            k += 1
    lamp_x = (-1.15, -0.3)
    for i, xx in enumerate(lamp_x):
        add("interior", cyl(f"cord{i}", (xx, 0.9, 2.83), 0.006, 0.42, seg=8, bevel=False), "metal")

    # layer_lights: pendant lamps, the sign glow card, the door light spill.
    # UV0 is a shared glow coordinate: a radial falloff centred on (0.5, 0.5).
    for i, xx in enumerate(lamp_x):
        lamp = add("layer_lights", sphere(f"lamp{i}", (xx, 0.9, 2.56), 0.12, seg=20))
        lamp.data.uv_layers.new(name="UVMap")
        lamp.data.uv_layers[0].data.foreach_set("uv", [0.5] * (2 * len(lamp.data.loops)))
    add("layer_lights", plane_xz("signglow", SB[0] - 0.35, SB[1] + 0.35, SB[4] - 0.3, SB[5] + 0.3, SB[2] - 0.06))
    zs = Z0 + 0.004
    sx0, sx1 = DOOR[0] - 0.35, DOOR[1] + 0.35
    # v = 0.5 at the door line, 1 at the plinth front: the glow fades out from the door.
    add("layer_lights", quad("spill", [(sx0, -1.2, zs), (sx1, -1.2, zs), (sx1, 0.0, zs), (sx0, 0.0, zs)],
                             [(0, 1), (1, 1), (1, 0.5), (0, 0.5)]))

    # layer_blueprint: the exploded view's plan, thin tubes in place
    r = 0.016
    zb0, zb1 = Z0, ZT + 0.16

    def frame_box(nm, x0, x1, y0, y1, z0, z1):
        for y in (y0, y1):
            for z in (z0, z1):
                add("layer_blueprint", tube(nm, (x0 - r, y, z), (x1 + r, y, z), r))
        for x in (x0, x1):
            for z in (z0, z1):
                add("layer_blueprint", tube(nm, (x, y0, z), (x, y1, z), r))
            for y in (y0, y1):
                add("layer_blueprint", tube(nm, (x, y, z0), (x, y, z1), r))

    def frame_rect(nm, x0, x1, z0, z1, y):
        for z in (z0, z1):
            add("layer_blueprint", tube(nm, (x0 - r, y, z), (x1 + r, y, z), r))
        for x in (x0, x1):
            add("layer_blueprint", tube(nm, (x, y, z0), (x, y, z1), r))

    frame_box("bp_box", X0, X1, Y0, Y1, zb0, zb1)
    frame_rect("bp_win", WIN[0], WIN[1], WIN[2], WIN[3], Y0)
    frame_rect("bp_door", DOOR[0], DOOR[1], Z0, DOOR[3], Y0)
    frame_rect("bp_sign", SB[0], SB[1], SB[4], SB[5], Y0)
    for gx in [X0 + i * 0.5 for i in range(1, 8)]:
        add("layer_blueprint", tube("bp_grid", (gx, -1.25, Z0 + 0.008), (gx, 2.05, Z0 + 0.008), 0.008))
    return P


def realize(objs):
    """Apply modifiers and transforms: plain meshes in world space."""
    select_only(objs)
    bpy.ops.object.convert(target="MESH")
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)


def split_faces(src, name, keep):
    """Copy of `src` keeping only the faces where keep(face, marker_name) holds."""
    ob = src.copy()
    ob.data = src.data.copy()
    ob.name = name
    COL.objects.link(ob)
    names = [s.material.name if s.material else "" for s in src.material_slots]
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    dead = [f for f in bm.faces if not keep(f, names[f.material_index].removeprefix("mark_"))]
    bmesh.ops.delete(bm, geom=dead, context="FACES")
    bm.to_mesh(ob.data)
    bm.free()
    return ob


def drop_faces(ob, normal, axis, value):
    """Delete faces facing `normal` whose centre sits on `axis` = value: faces
    buried under other parts are never seen and only waste lightmap texels."""
    n = Vector(normal)
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    dead = [f for f in bm.faces if f.normal.dot(n) > 0.99 and abs(f.calc_center_median()[axis] - value) < 0.02]
    bmesh.ops.delete(bm, geom=dead, context="FACES")
    bm.to_mesh(ob.data)
    bm.free()


def set_color(ob, hexc):
    me = ob.data
    attr = me.color_attributes.get("Col") or me.color_attributes.new("Col", "FLOAT_COLOR", "CORNER")
    attr.data.foreach_set("color", list(srgb(hexc)) * len(me.loops))


def ensure_uv0(ob):
    me = ob.data
    if not me.uv_layers:
        lay = me.uv_layers.new(name="UVMap")
        lay.data.foreach_set("uv", [0.0] * (2 * len(me.loops)))
    me.uv_layers[0].name = "UVMap"
    while len(me.uv_layers) > 1:
        me.uv_layers.remove(me.uv_layers[1])


def join(name, objs, mat):
    for o in objs:
        o.data.materials.clear()
        o.data.materials.append(mat)
        o.data.polygons.foreach_set("material_index", [0] * len(o.data.polygons))
        ensure_uv0(o)
    select_only(objs)
    if len(objs) > 1:
        bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active
    ob.name = name
    ob.data.name = name
    return ob


def set_pivot(ob, p):
    p = Vector(p)
    ob.data.transform(Matrix.Translation(-p))
    ob.location = p


def assemble():
    """Build every part: {name: object}, in mockup axes, pivots set."""
    pieces = build_pieces()
    everything = [o for lst in pieces.values() for o, _ in lst]
    realize(everything)
    for c in CUTTERS:
        bpy.data.objects.remove(c, do_unlink=True)
    CUTTERS.clear()

    body = pieces.pop("body")[0][0]
    front = 0.2 + 1e-3
    facade = split_faces(body, "facade_part", lambda f, m: m != "cav" and f.calc_center_median().y < front)
    shell = split_faces(body, "shell_part", lambda f, m: m != "cav" and f.calc_center_median().y >= front)
    cavity = split_faces(body, "cavity_part", lambda f, m: m == "cav")
    bpy.data.objects.remove(body, do_unlink=True)
    drop_faces(shell, (0, 0, -1), 2, Z0)  # sits on the plinth
    drop_faces(shell, (0, 0, 1), 2, ZT)  # under the cornice
    drop_faces(cavity, (0, 1, 0), 1, 0.2)  # back of the front wall, seen from nowhere
    pieces["facade"].append((facade, None))
    pieces["shell"].append((shell, None))
    pieces["interior"].insert(0, (cavity, "cavity"))
    for o, _ in pieces["plinth"]:
        drop_faces(o, (0, 0, -1), 2, 0.0)

    for o, col in pieces["interior"]:
        set_color(o, INTERIOR_COL.get(col, col))

    parts = {}
    for name in PART_NAMES:
        mat = bpy.data.materials.get(name) or bpy.data.materials.new(name)
        parts[name] = join(name, [o for o, _ in pieces[name]], mat)

    # awning stripe UVs: u across the width, v down the slope
    aw = parts["awning"].data
    co = [aw.vertices[li.vertex_index].co for li in aw.loops]
    zs = [c.z for c in co]
    zmin, zmax = min(zs), max(zs)
    uv = []
    for c in co:
        uv += [(c.x - AW_X0) / (AW_X1 - AW_X0), (zmax - c.z) / (zmax - zmin)]
    aw.uv_layers[0].data.foreach_set("uv", [min(1.0, max(0.0, v)) for v in uv])

    set_pivot(parts["door"], DOOR_HINGE)
    set_pivot(parts["shutter_window"], ((WIN[0] + WIN[1]) / 2, SHUTTER_Y, WIN[3]))
    set_pivot(parts["shutter_door"], ((DOOR[0] + DOOR[1]) / 2, SHUTTER_Y, DOOR[3]))
    return parts


# ---------------------------------------------------------------- lightmap UVs
def lightmap_uvs(objs):
    for o in objs:
        lm = o.data.uv_layers.get("Lightmap") or o.data.uv_layers.new(name="Lightmap")
        o.data.uv_layers.active = lm
    select_only(objs)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=radians(float(A.get("angle", 66))), island_margin=0.0, area_weight=0.0, correct_aspect=True,
                             scale_to_bounds=False)
    bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.average_islands_scale()
    bpy.ops.object.mode_set(mode="OBJECT")
    for o in objs:
        w = UV_WEIGHT.get(o.name, 1.0)
        if w != 1.0:
            lay = o.data.uv_layers["Lightmap"]
            buf = np.zeros(2 * len(o.data.loops), dtype=np.float32)
            lay.data.foreach_get("uv", buf)
            lay.data.foreach_set("uv", buf * w)
    select_only(objs)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.pack_islands(rotate=True, scale=True, margin_method="FRACTION", margin=float(A.get("margin", 0.0025)))
    bpy.ops.object.mode_set(mode="OBJECT")
    # density report (texels per metre at the atlas size)
    size = int(A.get("size", 2048))
    area3d = uvarea = 0.0
    for o in objs:
        me = o.data
        lay = me.uv_layers["Lightmap"].data
        w = UV_WEIGHT.get(o.name, 1.0)
        print(f"  {o.name:16s} {sum(p.area for p in me.polygons):6.2f} m2  weight {w}")
        for p in me.polygons:
            a = 0.0
            idx = list(p.loop_indices)
            u0 = lay[idx[0]].uv
            for i in range(1, len(idx) - 1):
                u1, u2 = lay[idx[i]].uv, lay[idx[i + 1]].uv
                a += abs((u1.x - u0.x) * (u2.y - u0.y) - (u2.x - u0.x) * (u1.y - u0.y)) / 2
            uvarea += a
            area3d += p.area * w * w
    tpm = math.sqrt(uvarea * size * size / max(area3d, 1e-9))
    print(f"LIGHTMAP UV: {uvarea * 100:.1f}% of the atlas, {tpm:.0f} texels/m ({1000 / tpm:.1f} mm/texel)")
    return tpm, uvarea


# ---------------------------------------------------------------- bake
def area_light(name, loc, target, power, size, color="#ffffff", size_y=None, shape="RECTANGLE"):
    ld = bpy.data.lights.new(name, "AREA")
    ld.energy = power
    ld.color = srgb(color)[:3]
    ld.shape = shape
    ld.size = size
    ld.size_y = size_y or size
    ob = bpy.data.objects.new(name, ld)
    COL.objects.link(ob)
    ob.location = loc
    ob.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    return ob


def use_gpu(sc):
    sc.render.engine = "CYCLES"
    try:
        prefs = bpy.context.preferences.addons["cycles"].preferences
        prefs.compute_device_type = "METAL"
        prefs.get_devices()
        for d in prefs.devices:
            d.use = d.type == "METAL"
        sc.cycles.device = "GPU"
    except Exception as ex:
        print("GPU unavailable, baking on CPU:", ex)


def neutral_world(strength):
    w = bpy.data.worlds.new("neutral")
    scene.world = w
    try:
        w.use_nodes = True
    except Exception as ex:
        warn(ex)
    bg = next(n for n in w.node_tree.nodes if n.type == "BACKGROUND")
    bg.inputs["Color"].default_value = (1, 1, 1, 1)
    bg.inputs["Strength"].default_value = strength
    return w


def denoise(rgb, size):
    """OIDN through the compositor on the linear float atlas (islands are dilated, so
    the filter never sees a hard island edge)."""
    src = bpy.data.images.new("lm_noisy", size, size, alpha=True, float_buffer=True)
    src.colorspace_settings.name = "Non-Color"
    px = np.ones((size, size, 4), dtype=np.float32)
    px[..., :3] = rgb
    src.pixels.foreach_set(px.ravel())
    ng = bpy.data.node_groups.new("lm_denoise", "CompositorNodeTree")
    ng.interface.new_socket("Image", in_out="OUTPUT", socket_type="NodeSocketColor")
    im = ng.nodes.new("CompositorNodeImage")
    im.image = src
    dn = ng.nodes.new("CompositorNodeDenoise")
    out = ng.nodes.new("NodeGroupOutput")
    ng.links.new(im.outputs["Image"], dn.inputs["Image"])
    ng.links.new(dn.outputs["Image"], out.inputs[0])
    r = scene.render
    saved = (r.engine, r.resolution_x, r.resolution_y, r.resolution_percentage, r.filepath)
    scene.compositing_node_group = ng
    r.use_compositing = True
    r.engine = "BLENDER_WORKBENCH"
    r.resolution_x = r.resolution_y = size
    r.resolution_percentage = 100
    r.image_settings.file_format = "OPEN_EXR"
    r.image_settings.color_depth = "32"
    r.filepath = os.path.join(OUT, "lightmap-denoised.exr")
    bpy.ops.render.render(write_still=True)
    res = bpy.data.images.load(r.filepath)
    res.colorspace_settings.name = "Non-Color"
    buf = np.empty(size * size * 4, dtype=np.float32)
    res.pixels.foreach_get(buf)
    r.engine, r.resolution_x, r.resolution_y, r.resolution_percentage, r.filepath = saved
    r.use_compositing = False
    scene.compositing_node_group = None
    return buf.reshape(size, size, 4)[..., :3]


def bake(parts):
    """White clay, neutral white light: diffuse (direct + indirect) x AO into one atlas."""
    size = int(A.get("size", 2048))
    lit = [o for n, o in parts.items() if n not in UNLIT]
    parts["layer_blueprint"].hide_render = True
    # Moving parts and glow cards are baked in their rest pose but cast nothing:
    # their occlusion would be wrong in every other state.
    for n in ("door", "shutter_window", "shutter_door", "window_screen", "layer_lights"):
        o = parts[n]
        o.visible_shadow = o.visible_diffuse = o.visible_glossy = False

    clay = bpy.data.materials.new("bake_clay")
    try:
        clay.use_nodes = True
    except Exception as ex:
        warn(ex)
    nt = clay.node_tree
    bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    a = float(A.get("clay", 0.6))
    bsdf.inputs["Base Color"].default_value = (a, a, a, 1)
    bsdf.inputs["Roughness"].default_value = 0.6
    tex = nt.nodes.new("ShaderNodeTexImage")
    nt.nodes.active = tex
    saved = {}
    for o in lit:
        saved[o.name] = o.data.materials[0]
        o.data.materials[0] = clay

    # ground for bounce and contact shading (not exported)
    floor = new_obj("floor", bpy.data.meshes.new("floor"))
    floor.data.from_pydata([(-15, -15, 0), (15, -15, 0), (15, 15, 0), (-15, 15, 0)], [], [(0, 1, 2, 3)])
    fm = bpy.data.materials.new("floor")
    try:
        fm.use_nodes = True
    except Exception as ex:
        warn(ex)
    next(n for n in fm.node_tree.nodes if n.type == "BSDF_PRINCIPLED").inputs["Base Color"].default_value = (
        0.35, 0.35, 0.35, 1)
    floor.data.materials.append(fm)

    # the mockup's key / fill / rim family, all neutral white. The key sits close
    # (front-left, above the awning) like the mockup's light pool: its falloff
    # darkens the facade toward the bottom-right and its small size gives the
    # cornice, sign, awning and sill readable shadows. Fill and sky stay low so
    # the side walls turn away; clay 0.6 keeps bounce from flattening it all.
    key_power = float(A.get("key", 1500))
    key_pos = tuple(float(v) for v in A.get("key_pos", "-2,-5,5.5").split(","))
    area_light("key", key_pos, (0, 0, 1.4), key_power, float(A.get("key_size", 2.5)))
    area_light("fill", (8, -8, 3), (0, 0, 1.4), float(A.get("fill", 250)), 9)
    area_light("rim", (5, 6, 7), (0, 0, 2.0), 1600, 4)
    # a white ceiling light inside the shop, linked to the interior only, so the
    # room reads when the shop opens without baking a pool onto the pavement
    inside = area_light("inside", (-0.4, 0.95, 2.98), (-0.4, 0.95, 0), float(A.get("inside", 420)), 3.0,
                        size_y=1.0)
    rx = bpy.data.collections.new("inside_receivers")
    rx.objects.link(parts["interior"])
    inside.light_linking.receiver_collection = rx
    neutral_world(float(A.get("world", 0.12)))
    scene.world.light_settings.distance = float(A.get("ao_dist", 0.8))

    use_gpu(scene)
    scene.cycles.use_denoising = False
    bk = scene.render.bake
    bk.target = "IMAGE_TEXTURES"
    bk.margin = 8
    bk.margin_type = "EXTEND"
    bk.use_clear = True

    def bake_pass(kind, samples, **kw):
        img = bpy.data.images.new("lm_" + kind.lower(), size, size, alpha=True, float_buffer=True)
        img.generated_color = (0, 0, 0, 0)
        img.colorspace_settings.name = "Non-Color"
        tex.image = img
        scene.cycles.samples = samples
        select_only(lit)
        t0 = time.time()
        bpy.ops.object.bake(type=kind, margin=8, use_clear=True, **kw)
        print(f"BAKED {kind} {size}^2 x {samples} spp in {time.time() - t0:.0f}s")
        buf = np.empty(size * size * 4, dtype=np.float32)
        img.pixels.foreach_get(buf)
        return buf.reshape(size, size, 4)

    diffuse = bake_pass("DIFFUSE", int(A.get("samples", 512)), pass_filter={"DIRECT", "INDIRECT"})
    ao = bake_pass("AO", int(A.get("ao_samples", 256)))

    # combine: lighting x AO^p; normalise so the brightest lit clay sits near 1
    light = diffuse[..., :3]
    occl = np.clip(ao[..., :1], 0, 1) ** float(A.get("ao_pow", 1.4))
    lm = light * occl
    covered = diffuse[..., 3] > 0.5
    if A.get("denoise", "1") != "0":
        before = lm[covered].mean()
        lm = denoise(lm, size)
        print(f"DENOISED mean {before:.4f} -> {lm[covered].mean():.4f}")
    lum = lm[covered].mean(axis=1)
    K = float(np.percentile(lum, 99.5)) if lum.size else 1.0
    enc = np.clip(lm / K, 0, 1)
    enc = np.where(enc <= 0.0031308, enc * 12.92, 1.055 * np.power(enc, 1 / 2.4) - 0.055)  # sRGB encode
    out = np.ones((size, size, 4), dtype=np.float32)
    out[..., :3] = enc
    png = bpy.data.images.new("lightmap", size, size, alpha=False, float_buffer=False)
    png.colorspace_settings.name = "Non-Color"
    png.pixels.foreach_set(out.ravel())
    png.filepath_raw = LIGHTMAP_PNG
    png.file_format = "PNG"
    png.save()
    print(f"LIGHTMAP -> {LIGHTMAP_PNG}  K={K:.4f}  coverage={covered.mean() * 100:.1f}%")

    for o in lit:
        o.data.materials[0] = saved[o.name]
    for n in ("door", "shutter_window", "shutter_door", "window_screen", "layer_lights"):
        o = parts[n]
        o.visible_shadow = o.visible_diffuse = o.visible_glossy = True
    parts["layer_blueprint"].hide_render = False
    return K


def export(parts, K):
    os.makedirs(OUT, exist_ok=True)
    objs = list(parts.values())
    for name, o in parts.items():
        if o.parent is None and o.location.length == 0:
            o.data.transform(Matrix.Translation((0, OY, 0)))
        else:
            o.location.y += OY
        if name not in UNLIT:
            o["lightmap"] = LIGHTMAP_FILE
        if name == "awning":
            o["stripes"] = AW_STRIPES
        # placeholder material named after the part, no textures
        mat = bpy.data.materials.get(name)
        try:
            mat.use_nodes = True
        except Exception as ex:
            warn(ex)
        o.data.materials.clear()
        o.data.materials.append(mat)
        if o.data.uv_layers.get("Lightmap"):
            o.data.uv_layers.active = o.data.uv_layers["UVMap"]
            o.data.uv_layers["UVMap"].active_render = True
    scene["lightmapIntensity"] = K
    scene["lightmap"] = LIGHTMAP_FILE
    select_only(objs)
    bpy.ops.export_scene.gltf(
        filepath=RAW_GLB, export_format="GLB", use_selection=True, export_yup=True, export_apply=False,
        export_texcoords=True, export_normals=True, export_materials="EXPORT", export_extras=True,
        export_vertex_color="ACTIVE", export_all_vertex_colors=False, export_cameras=False, export_lights=False,
        export_image_format="NONE")
    with open(META_JSON, "w") as fh:
        json.dump({"lightmap": LIGHTMAP_FILE, "lightmapIntensity": K}, fh, indent=2)
    print(f"EXPORTED {RAW_GLB}")


def last_k():
    """The last bake's lightmap scale: the meta file, else the shipped kit's scene extras (a fresh
    checkout has no art/blender/out). Never a silent default: K = 1 would mis-scale the exported kit."""
    if os.path.exists(META_JSON):
        with open(META_JSON) as fh:
            return float(json.load(fh)["lightmapIntensity"])
    if os.path.exists(SHOP_GLB):
        with open(SHOP_GLB, "rb") as fh:
            _magic, _ver, _len = struct.unpack("<4sII", fh.read(12))
            n, kind = struct.unpack("<I4s", fh.read(8))
            assert kind == b"JSON", "shop.glb: first chunk is not JSON"
            gltf = json.loads(fh.read(n))
        for sc in gltf.get("scenes", []):
            if "lightmapIntensity" in sc.get("extras", {}):
                return float(sc["extras"]["lightmapIntensity"])
    raise SystemExit("build_shop.py: no K: pass k=, bake, or keep public/shop/shop.glb (scene extras lightmapIntensity)")


def report_tris(parts):
    dg = bpy.context.evaluated_depsgraph_get()
    total = 0
    for n, o in parts.items():
        me = o.evaluated_get(dg).data
        me.calc_loop_triangles()
        t = len(me.loop_triangles)
        total += t
        print(f"  {n:16s} {t:6d} tris")
    print(f"TRIS total {total}")


# ---------------------------------------------------------------- shared: camera, looks
def make_camera():
    cam_d = bpy.data.cameras.new("cam")
    cam = bpy.data.objects.new("cam", cam_d)
    COL.objects.link(cam)
    scene.camera = cam
    cam_d.sensor_width = 36
    cam_d.sensor_fit = "AUTO"
    cam_d.clip_end = 300
    return cam


def place_cam(cam, target, az, el, dist, sx=0.0, sy=0.0, lens=80):
    t = Vector(target)
    a, e = radians(az), radians(el)
    pos = t + dist * Vector((-math.sin(a) * math.cos(e), -math.cos(a) * math.cos(e), math.sin(e)))
    cam.location = pos
    cam.rotation_euler = (t - pos).to_track_quat("-Z", "Y").to_euler()
    cam.data.shift_x, cam.data.shift_y, cam.data.lens = sx, sy, lens


def mockup_camera(cam, beat, w, h, dy=0.0):
    exploded = beat == 5
    if exploded:
        if h > w:
            place_cam(cam, (0.0, dy, 1.5), 40, 12, 58, 0.0, 0.05)
        else:
            place_cam(cam, (0.1, dy, 1.6), 40, 11, 38, 0.03, 0.075)
    elif h > w:
        place_cam(cam, (0.15, dy, 1.55), 30, 6, 27, -0.04, 0.13)
    else:
        place_cam(cam, (0.15, dy, 1.6), 30, 6, 25.5, -0.21, -0.02)


# ---------------------------------------------------------------- render mode (mockup look on the kit)
NEUTRAL = dict(facade="#e9e5de", trim="#ddd8cf", detail="#cfc9bf", door="#d8d2c8", interior="#efe0c8",
               wood="#d2b08a", stripe_a="#e9e5de", stripe_b="#d6d0c6", board="#e3ded5", pave="#d9d4cb")
BEATS = {
    1: dict(bg="#121b30", pal=dict(NEUTRAL, facade="#c9ccd3", trim="#bcc0c9", detail="#b2b6c0", door="#bfc3cb",
                                   stripe_a="#c9ccd3", stripe_b="#b4b8c2", board="#c4c7cf", pave="#aab0bc"),
            shutter=(1.0, 1.0), interior=0, sign="TU NEGOCIO", sign_lit=0, screen=None, door=0, look="night"),
    2: dict(bg="#1f2944", pal=dict(NEUTRAL, facade="#d4d4d6", trim="#c7c7ca", detail="#bdbdc1", door="#cbcacc",
                                   stripe_a="#d4d4d6", stripe_b="#bfbfc4", board="#cfcfd2", pave="#b9bcc5"),
            shutter=(0.5, 0.0), interior=1, sign="TU NEGOCIO", sign_lit=1, screen=None, door=0, look="dusk"),
    3: dict(bg="#3a1434", pal=dict(facade="#26222b", trim="#312c37", detail="#1b181f", door="#1b181f",
                                   interior="#2b2230", wood="#3a3040", stripe_a="#f2559f", stripe_b="#18161b",
                                   board="#151318", pave="#5b2a52"),
            shutter=(0, 0), interior=0, sign="LE TIGRE", sign_style="neon", screen=SCREEN_IMG, door=0,
            look="plum"),
    4: dict(bg="#c46a48", pal=dict(facade="#f1e8d6", trim="#e6dac3", detail="#561019", door="#5c121c",
                                   interior="#f0e3cc", wood="#c99a6a", stripe_a="#5c121c", stripe_b="#f1e8d6",
                                   board="#f6efe2", pave="#e09574"),
            shutter=(0, 0), interior=0, sign="LOS TRES TOBOGANES", sign_style="serif",
            screen=SCREEN_TOBOGANES, door=0, look="terracotta"),
    5: dict(bg="#e7e5e1", pal=dict(NEUTRAL, facade="#f2f0ec", trim="#e8e5e0", detail="#d9d5ce", door="#e3dfd8",
                                   stripe_a="#f2f0ec", stripe_b="#e07a55", board="#efece7", pave="#c9d6f2"),
            shutter=(0, 0), interior=0, sign="TU NEGOCIO", sign_lit=1, screen=SCREEN_IMG, door=0,
            look="xray", exploded=True),
    6: dict(bg="#161d30", pal=dict(NEUTRAL, facade="#cfd0d5", trim="#c3c5cb", detail="#b6b9c0", door="#c6c8ce",
                                   stripe_a="#cfd0d5", stripe_b="#b9bcc4", board="#c9cbd1", pave="#a9afbc"),
            shutter=(0, 0), interior=2, sign="TU NEGOCIO", sign_lit=1, screen=None, door=1, look="night_open"),
}
PLAN_OFFSET = Vector((-2.3, 3.2, -0.2))
LIGHT_OFFSET = Vector((2.4, -3.0, 0.45))


def _principled(m):
    try:
        m.use_nodes = True
    except Exception as ex:
        warn(ex)
    return next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")


def set_in(b, name, val):
    try:
        b.inputs[name].default_value = val
    except Exception as ex:
        warn(ex)


def clay(hexc, rough=0.58, spec=0.32, key=None):
    m = bpy.data.materials.new(key or f"clay{hexc}")
    b = _principled(m)
    set_in(b, "Base Color", srgb(hexc))
    set_in(b, "Roughness", rough)
    set_in(b, "Specular IOR Level", spec)
    return m


def emit(hexc, strength, base="#000000"):
    m = bpy.data.materials.new(f"emit{hexc}")
    b = _principled(m)
    set_in(b, "Base Color", srgb(base))
    set_in(b, "Emission Color", srgb(hexc))
    set_in(b, "Emission Strength", strength)
    set_in(b, "Roughness", 0.35)
    return m


def image_mat(path, strength):
    m = bpy.data.materials.new("screen")
    b = _principled(m)
    nt = m.node_tree
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = bpy.data.images.load(need(path, "screen image"))
    tex.interpolation = "Cubic"
    nt.links.new(tex.outputs["Color"], b.inputs["Base Color"])
    nt.links.new(tex.outputs["Color"], b.inputs["Emission Color"])
    set_in(b, "Emission Strength", strength)
    set_in(b, "Roughness", 0.12)
    set_in(b, "Specular IOR Level", 0.6)
    return m


def glass_mat(tint="#dfe8f2", alpha=0.10):
    m = bpy.data.materials.new("glass")
    b = _principled(m)
    set_in(b, "Base Color", srgb(tint))
    set_in(b, "Roughness", 0.04)
    set_in(b, "Alpha", alpha)
    set_in(b, "Specular IOR Level", 0.9)
    for attr, val in (("surface_render_method", "BLENDED"), ("use_transparent_shadow", True)):
        try:
            setattr(m, attr, val)
        except Exception as ex:
            warn(ex)
    return m


def stripe_mat(a, b, rough=0.7):
    """Awning stripes from UV0.u (AW_STRIPES alternating bands), as the code does with a texture."""
    m = bpy.data.materials.new("stripes")
    bs = _principled(m)
    nt = m.node_tree
    uvn = nt.nodes.new("ShaderNodeUVMap")
    uvn.uv_map = "UVMap"
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    mul = nt.nodes.new("ShaderNodeMath")
    mul.operation = "MULTIPLY"
    mul.inputs[1].default_value = AW_STRIPES
    fl = nt.nodes.new("ShaderNodeMath")
    fl.operation = "FLOOR"
    md = nt.nodes.new("ShaderNodeMath")
    md.operation = "MODULO"
    md.inputs[1].default_value = 2.0
    mix = nt.nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    mix.inputs["A"].default_value = srgb(a)
    mix.inputs["B"].default_value = srgb(b)
    nt.links.new(uvn.outputs["UV"], sep.inputs[0])
    nt.links.new(sep.outputs["X"], mul.inputs[0])
    nt.links.new(mul.outputs[0], fl.inputs[0])
    nt.links.new(fl.outputs[0], md.inputs[0])
    nt.links.new(md.outputs[0], mix.inputs["Factor"])
    nt.links.new(mix.outputs["Result"], bs.inputs["Base Color"])
    set_in(bs, "Roughness", rough)
    return m


def vcol_mat(rough=0.8):
    m = bpy.data.materials.new("interior")
    b = _principled(m)
    nt = m.node_tree
    at = nt.nodes.new("ShaderNodeAttribute")
    at.attribute_name = "Col"
    nt.links.new(at.outputs["Color"], b.inputs["Base Color"])
    set_in(b, "Roughness", rough)
    return m


def assign(ob, mat):
    ob.data.materials.clear()
    ob.data.materials.append(mat)


def keep_lamps_only(ob):
    """Render mode: drop the glow cards from layer_lights (the renders glow with real lights)."""
    me = ob.data
    bm = bmesh.new()
    bm.from_mesh(me)
    lay = bm.loops.layers.uv[0]
    dead = [f for f in bm.faces if any(abs(l[lay].uv.x - 0.5) > 1e-4 or abs(l[lay].uv.y - 0.5) > 1e-4
                                       for l in f.loops)]
    bmesh.ops.delete(bm, geom=dead, context="FACES")
    bm.to_mesh(me)
    bm.free()


def sign_text(s, font, width, center, mat, extrude=0.02, bevel=0.006, fill="BOTH", max_h=None):
    cu = bpy.data.curves.new("signtext", "FONT")
    cu.body = s
    cu.font = bpy.data.fonts.load(need(font, "sign font"))
    cu.size = 1.0
    cu.extrude = extrude
    cu.bevel_depth = bevel
    cu.bevel_resolution = 3
    cu.align_x = "CENTER"
    cu.align_y = "CENTER"
    try:
        cu.fill_mode = fill
    except Exception as ex:
        warn(ex)
    ob = new_obj("signtext", cu)
    ob.data.materials.append(mat)
    ob.rotation_euler = (radians(90), 0, 0)
    ob.location = center
    bpy.context.view_layer.update()
    k = width / max(ob.dimensions.x, 1e-4)
    if max_h and ob.dimensions.y * k > max_h:
        k = max_h / ob.dimensions.y
    ob.scale = (k, k, k)
    return ob


def cyclorama(hexc, z0=0.0):
    R, yc = 10.0, 16.0
    prof = [(-60.0, 0.0), (yc - 6, 0.0)]
    for i in range(0, 25):
        t = (math.pi / 2) * i / 24
        prof.append((yc + R * math.sin(t), R - R * math.cos(t)))
    prof.append((yc + R, 60.0))
    verts, faces = [], []
    for x in (-80.0, 80.0):
        for y, z in prof:
            verts.append((x, y, z + z0))
    n = len(prof)
    for i in range(n - 1):
        faces.append((i, i + 1, n + i + 1, n + i))
    me = bpy.data.meshes.new("cyclo")
    me.from_pydata(verts, [], faces)
    me.shade_smooth()
    me.materials.append(clay(hexc, rough=0.9, spec=0.15, key="cyclo"))
    return new_obj("cyclo", me)


def spot(name, loc, target, power, angle, blend, color, radius=0.2):
    ld = bpy.data.lights.new(name, "SPOT")
    ld.energy = power
    ld.color = srgb(color)[:3]
    ld.spot_size = radians(angle)
    ld.spot_blend = blend
    ld.shadow_soft_size = radius
    ob = bpy.data.objects.new(name, ld)
    COL.objects.link(ob)
    ob.location = loc
    ob.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    return ob


def render_mode():
    beat = int(A.get("beat", 1))
    W, H = int(A.get("w", 1600)), int(A.get("h", 1000))
    out = A.get("out", os.path.join(OUT, f"esc-{beat}.png"))
    C = dict(BEATS[beat])
    P = C["pal"]
    # The page's own dressing colours (src/content/dressings.ts, exported by scripts/render-stills.ts), so the
    # stills and the live shop agree; the renders keep their own lighting and night tints elsewhere.
    dress = json.load(open(A["dressings"])) if A.get("dressings") else {}
    dk = {3: "le-tigre-cakes", 4: "los-3-toboganes"}.get(beat)
    D = dress.get(dk)
    if D:
        P = dict(P, facade=D["facade"], trim=D["trim"], door=D.get("door", D["trim"]),
                 stripe_a=D["awning"][0], stripe_b=D["awning"][1])
    elif beat == 5 and "neutral" in dress:
        P = dict(P, stripe_a=dress["neutral"]["awning"][0], stripe_b=dress["neutral"]["awning"][1])
    C["sign"] = A.get("sign", C["sign"])  # the neutral sign per locale (spec 8.1b)
    exploded = C.get("exploded", False)
    parts = assemble()

    M = dict(facade=clay(P["facade"]), trim=clay(P["trim"]), detail=clay(P["detail"], rough=0.45),
             door=clay(P["door"], rough=0.5), board=clay(P["board"], rough=0.5), pave=clay(P["pave"], rough=0.75))
    for n, m in (("plinth", "pave"), ("shell", "facade"), ("facade", "facade"), ("pilasters", "trim"),
                 ("cornice", "trim"), ("window_frame", "detail"), ("door_frame", "detail"), ("door", "door"),
                 ("sign_board", "board"), ("shutter_window", "board"), ("shutter_door", "board")):
        assign(parts[n], M[m])
    assign(parts["awning"], stripe_mat(P["stripe_a"], P["stripe_b"]))
    assign(parts["interior"], vcol_mat())
    assign(parts["layer_blueprint"], clay("#3c6ee0", rough=0.4, key="blue"))
    parts["layer_blueprint"].hide_render = not exploded
    parts["sign_face"].hide_render = True

    for part, frac in (("shutter_window", C["shutter"][0]), ("shutter_door", C["shutter"][1])):
        parts[part].scale.z = max(frac, 1e-3)
        parts[part].hide_render = frac <= 0
    if C["door"]:
        parts["door"].rotation_euler = (0, 0, radians(DOOR_OPEN_DEG))

    if C["screen"]:
        assign(parts["window_screen"], image_mat(C["screen"], 2.2 if "tigre" in C["screen"] else 1.0))
    else:
        assign(parts["window_screen"], glass_mat())
        parts["window_screen"].visible_shadow = False
    parts["interior"].hide_render = bool(C["screen"]) and not exploded

    lamp_on = C["interior"] > 0 or exploded
    keep_lamps_only(parts["layer_lights"])
    assign(parts["layer_lights"], emit("#ffc27a", 14.0 if C["interior"] else 9.0, base="#fff0dc") if lamp_on
           else clay("#e7dccb", key="lampoff"))
    parts["layer_lights"].hide_render = bool(C["screen"]) and not exploded

    sy = SB[2] - 0.005
    mid = (SB[4] + SB[5]) / 2
    style = C.get("sign_style", "clay")
    texts = []
    if style == "neon":
        neon, core = (D["sign"]["glow"], D["sign"]["color"]) if D else ("#ff3fb8", "#ff6fc8")
        texts.append(sign_text(C["sign"], FONT_ROUND, 2.2, (0, sy - 0.03, mid), emit(neon, 10.0, base=core),
                               extrude=0.0, bevel=0.011, fill="NONE", max_h=0.22))
        ld = bpy.data.lights.new("neonglow", "AREA")
        ld.energy = 120
        ld.color = srgb("#ff4fbf")[:3]
        ld.size = 2.4
        lo = bpy.data.objects.new("neonglow", ld)
        COL.objects.link(lo)
        lo.location = (0, -0.5, 3.0)
        lo.rotation_euler = (radians(-80), 0, 0)
    elif style == "serif":
        ink = clay(D["sign"]["color"], rough=0.5, key="signink") if D else M["detail"]
        texts.append(sign_text(C["sign"], FONT_SERIF, 3.2, (0, sy, mid - 0.005), ink, extrude=0.018,
                               bevel=0.003, max_h=0.2))
    else:
        m = emit("#ffd08f", 7.0, base="#fff1dc") if C.get("sign_lit") else clay(P["detail"], rough=0.5, key="sc")
        texts.append(sign_text(C["sign"], FONT_ROUND, 2.3, (0, sy, mid), m, extrude=0.02, bevel=0.004, max_h=0.2))

    if exploded:
        for n in ("plinth", "layer_blueprint"):
            parts[n].location += PLAN_OFFSET
        for ob in [parts[n] for n in ("sign_board", "window_screen", "layer_lights")] + texts:
            ob.location += LIGHT_OFFSET

    cyclorama(C["bg"], -0.9 if exploded else 0.0)
    world = bpy.data.worlds.new("w")
    scene.world = world
    try:
        world.use_nodes = True
    except Exception as ex:
        warn(ex)
    bg = next(n for n in world.node_tree.nodes if n.type == "BACKGROUND")
    bg.inputs["Color"].default_value = srgb(C["bg"])

    look = C["look"]
    wstr = 0.35
    if look == "night":
        wstr = 0.55
        area_light("moon", (6, 4, 9), (0, 0, 1.5), 900, 6, "#7f97ff")
        area_light("fill", (-8, -10, 4), (0, 0, 1.5), 260, 8, "#9fb2ff")
        spot("pool", (-3.0, -6.5, 7.5), (-0.4, -0.2, 1.75), 10500, 30, 1.0, "#ffb25e", radius=0.6)
    elif look == "dusk":
        wstr = 0.6
        area_light("key", (-7, -9, 8), (0, 0, 1.4), 1400, 7, "#c9d2ff")
        area_light("rim", (7, 5, 7), (0, 0, 1.6), 900, 5, "#8aa0ff")
        area_light("inside", (-0.6, 0.95, 2.98), (-0.6, 0.95, 0), 520, 2.6, "#ffad5c", size_y=0.9)
        spot("pool", (-3.0, -6.5, 7.5), (-0.4, -0.2, 1.2), 3500, 30, 1.0, "#ffb25e", radius=0.8)
    elif look == "plum":
        wstr = 0.5
        area_light("key", (-7, -8, 7), (0, 0, 1.4), 3200, 6, "#fff4f8")
        area_light("fill", (8, -7, 3), (0, 0, 1.4), 700, 8, "#ffb3dc")
        area_light("rim", (5, 6, 7), (0, 0, 2.0), 2200, 4, "#ff6ec4")
    elif look == "terracotta":
        wstr = 0.45
        area_light("key", (-7, -7, 8), (0, 0, 1.3), 5200, 3.5, "#fff1df")
        area_light("fill", (8, -8, 3), (0, 0, 1.4), 900, 9, "#ffd9c4")
        area_light("rim", (5, 6, 7), (0, 0, 2.0), 1600, 4, "#ffe2c7")
    elif look == "xray":
        wstr = 0.75
        area_light("key", (-8, -6, 9), (0, 0, 1.4), 4200, 7, "#ffffff")
        area_light("fill", (8, -8, 3), (0, 0, 1.4), 1100, 9, "#f2f4ff")
        area_light("rim", (5, 8, 7), (0, 0, 2.0), 1400, 5, "#ffffff")
    elif look == "night_open":
        wstr = 0.5
        area_light("moon", (6, 4, 9), (0, 0, 1.5), 700, 6, "#7f97ff")
        area_light("fill", (-8, -10, 4), (0, 0, 1.5), 300, 8, "#9fb2ff")
        area_light("inside", (-0.4, 0.95, 2.98), (-0.4, 0.95, 0), 900, 3.0, "#ffa552", size_y=1.0)
        spot("spill", (1.17, 1.4, 2.0), (0.8, -2.2, 0.0), 9000, 70, 0.5, "#ffa552", radius=0.3)
        area_light("doorglow", (1.17, 0.6, 1.3), (1.17, -2, 1.0), 180, 0.8, "#ffb466", size_y=2.0)
    bg.inputs["Strength"].default_value = wstr
    glow = {"night": (2600, "#4a6cff"), "dusk": (3000, "#6f86ff"), "plum": (2600, "#ff5fb8"),
            "terracotta": (2400, "#ffd2b0"), "xray": (1500, "#ffffff"), "night_open": (2000, "#5a74ff")}[look]
    area_light("bgglow", (0.6, 8.0, 9.0), (0.6, 20.0, 1.0), glow[0] * 2.2, 14, glow[1], shape="DISK")

    cam = make_camera()
    mockup_camera(cam, beat, W, H)

    r = scene.render
    try:
        r.engine = "BLENDER_EEVEE"
    except TypeError as e:
        print("engine", e)
    r.resolution_x, r.resolution_y, r.resolution_percentage = W, H, int(A.get("pct", 100))
    r.film_transparent = False
    r.image_settings.file_format = "PNG"
    r.image_settings.color_mode = "RGB"
    r.filepath = out
    ee = scene.eevee
    ee.taa_render_samples = int(A.get("samples", 96))
    for attr, val in (("use_raytracing", True), ("use_fast_gi", True), ("fast_gi_method", "GLOBAL_ILLUMINATION"),
                      ("fast_gi_quality", 0.6), ("fast_gi_distance", 2.0), ("use_shadows", True),
                      ("shadow_ray_count", 3), ("shadow_step_count", 12), ("ray_tracing_method", "SCREEN")):
        try:
            setattr(ee, attr, val)
        except Exception as ex:
            print("eevee attr", attr, ex)
    vs = scene.view_settings
    try:
        vs.view_transform = "AgX"
        vs.look = {"plum": "AgX - Punchy", "xray": "AgX - Base Contrast"}.get(look, "AgX - Medium High Contrast")
    except Exception as ex:
        print("view", ex)
    vs.exposure = float(A.get("exp", 0.0))
    bloom(r)
    t0 = time.time()
    bpy.ops.render.render(write_still=True)
    print(f"RENDERED beat={beat} {W}x{H} in {time.time() - t0:.1f}s -> {out}")


def bloom(r, strength=0.55):
    try:
        ng = bpy.data.node_groups.new("comp", "CompositorNodeTree")
        ng.interface.new_socket("Image", in_out="OUTPUT", socket_type="NodeSocketColor")
        rl = ng.nodes.new("CompositorNodeRLayers")
        gl_n = ng.nodes.new("CompositorNodeGlare")
        out = ng.nodes.new("NodeGroupOutput")
        gl_n.inputs["Type"].default_value = "Bloom"
        gl_n.inputs["Threshold"].default_value = 1.0
        gl_n.inputs["Strength"].default_value = strength
        gl_n.inputs["Size"].default_value = 0.6
        ng.links.new(rl.outputs["Image"], gl_n.inputs["Image"])
        ng.links.new(gl_n.outputs["Image"], out.inputs[0])
        scene.compositing_node_group = ng
        r.use_compositing = True
    except Exception as ex:
        print("comp", ex)


# ---------------------------------------------------------------- check mode (realtime-equivalent)
# Dressing colours from src/content/dressings.ts; parts it does not name take trim.
CHECKS = {
    1: dict(name="hero", facade="#cd9e73", trim="#e6c4aa", awning=("#e6c4aa", "#b9763f"), sign="#8b5d3b",
            window="#2a2230", shutter=0, lights=0, screen=None, neon=None, text="TU NEGOCIO"),
    3: dict(name="letigre", facade="#17101c", trim="#21172a", awning=("#ff2ec4", "#0e0a12"), sign="#ffe3f7",
            window="#08050b", shutter=1, lights=1, screen=SCREEN_IMG, neon="#ff2ec4", text="LE TIGRE"),
}


def baked_mat(name, albedo_node_fn, K, lm_img, uv1):
    """Flat emission = albedo x lightmap (UV2) x K: what an unlit three.js material shows."""
    m = bpy.data.materials.new("chk_" + name)
    try:
        m.use_nodes = True
    except Exception as ex:
        warn(ex)
    nt = m.node_tree
    for n in list(nt.nodes):
        nt.nodes.remove(n)
    outn = nt.nodes.new("ShaderNodeOutputMaterial")
    em = nt.nodes.new("ShaderNodeEmission")
    uvn = nt.nodes.new("ShaderNodeUVMap")
    uvn.uv_map = uv1
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = lm_img
    tex.interpolation = "Linear"
    nt.links.new(uvn.outputs["UV"], tex.inputs["Vector"])
    mul = nt.nodes.new("ShaderNodeMix")
    mul.data_type = "RGBA"
    mul.blend_type = "MULTIPLY"
    mul.inputs["Factor"].default_value = 1.0
    nt.links.new(tex.outputs["Color"], mul.inputs["B"])
    albedo_node_fn(nt, mul.inputs["A"])
    nt.links.new(mul.outputs["Result"], em.inputs["Color"])
    em.inputs["Strength"].default_value = K
    nt.links.new(em.outputs[0], outn.inputs["Surface"])
    return m


def flat_emit(name, hexc_or_img, strength=1.0):
    m = bpy.data.materials.new("chk_" + name)
    try:
        m.use_nodes = True
    except Exception as ex:
        warn(ex)
    nt = m.node_tree
    for n in list(nt.nodes):
        nt.nodes.remove(n)
    outn = nt.nodes.new("ShaderNodeOutputMaterial")
    em = nt.nodes.new("ShaderNodeEmission")
    if isinstance(hexc_or_img, str) and hexc_or_img.startswith("#"):
        em.inputs["Color"].default_value = srgb(hexc_or_img)
    else:
        uvn = nt.nodes.new("ShaderNodeUVMap")
        uvn.uv_map = "UVMap"
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.image = bpy.data.images.load(need(hexc_or_img, "screen image"))
        nt.links.new(uvn.outputs["UV"], tex.inputs["Vector"])
        nt.links.new(tex.outputs["Color"], em.inputs["Color"])
    em.inputs["Strength"].default_value = strength
    nt.links.new(em.outputs[0], outn.inputs["Surface"])
    return m


def check_mode():
    beat = int(A.get("beat", 1))
    D = CHECKS[beat]
    W, H = int(A.get("w", 1600)), int(A.get("h", 1000))
    out = A.get("out", os.path.join(REPO, ".playwright-mcp/esc-task5", f"check-{D['name']}.png"))
    for path in (RAW_GLB, LIGHTMAP_PNG, META_JSON):
        need(path, "build output (run the build mode first)")
    with open(META_JSON) as fh:
        K = float(A.get("k", json.load(fh)["lightmapIntensity"]))
    bpy.ops.import_scene.gltf(filepath=RAW_GLB)
    parts = {o.name: o for o in scene.objects if o.type == "MESH"}
    lm = bpy.data.images.load(LIGHTMAP_PNG)
    lm.colorspace_settings.name = "sRGB"  # stored sRGB-encoded; sampled back to linear

    def const(hexc):
        def fn(nt, sock):
            sock.default_value = srgb(hexc)
        return fn

    def stripes(a, b):
        def fn(nt, sock):
            uvn = nt.nodes.new("ShaderNodeUVMap")
            uvn.uv_map = "UVMap"
            sep = nt.nodes.new("ShaderNodeSeparateXYZ")
            mul = nt.nodes.new("ShaderNodeMath")
            mul.operation = "MULTIPLY"
            mul.inputs[1].default_value = AW_STRIPES
            fl = nt.nodes.new("ShaderNodeMath")
            fl.operation = "FLOOR"
            md = nt.nodes.new("ShaderNodeMath")
            md.operation = "MODULO"
            md.inputs[1].default_value = 2.0
            mix = nt.nodes.new("ShaderNodeMix")
            mix.data_type = "RGBA"
            mix.inputs["A"].default_value = srgb(a)
            mix.inputs["B"].default_value = srgb(b)
            nt.links.new(uvn.outputs["UV"], sep.inputs[0])
            nt.links.new(sep.outputs["X"], mul.inputs[0])
            nt.links.new(mul.outputs[0], fl.inputs[0])
            nt.links.new(fl.outputs[0], md.inputs[0])
            nt.links.new(md.outputs[0], mix.inputs["Factor"])
            nt.links.new(mix.outputs["Result"], sock)
        return fn

    def vcol(nt, sock):
        at = nt.nodes.new("ShaderNodeAttribute")
        at.attribute_name = parts["interior"].data.color_attributes[0].name  # COLOR_0 after import
        nt.links.new(at.outputs["Color"], sock)

    albedo = {"plinth": D["trim"], "shell": D["facade"], "facade": D["facade"], "pilasters": D["trim"],
              "cornice": D["trim"], "window_frame": D["trim"], "door_frame": D["trim"], "door": D["trim"],
              "sign_board": D["trim"], "sign_face": D["trim"], "shutter_window": D["trim"],
              "shutter_door": D["trim"], "window_screen": D["window"]}
    for name, ob in parts.items():
        if name in ("layer_blueprint",):
            ob.hide_render = True
            continue
        if name == "layer_lights":
            ob.hide_render = True  # the glow cards are additive in code; nothing glows in the check but the sign
            continue
        uv1 = ob.data.uv_layers[1].name
        if name == "awning":
            fn = stripes(*D["awning"])
        elif name == "interior":
            fn = vcol
        else:
            fn = const(albedo[name])
        mat = baked_mat(name, fn, K, lm, uv1)
        if name == "window_screen" and D["screen"]:
            mat = flat_emit(name, D["screen"], 1.0)
        assign(ob, mat)
    if D["shutter"]:
        for n in ("shutter_window", "shutter_door"):
            parts[n].scale.z = 0.05  # glTF scale.y (rolled up) is Blender Z after import
    parts["interior"].hide_render = bool(D["screen"])

    # sign text stands in for the CanvasTexture: flat colour (lit sign glows)
    sy = SB[2] - 0.006 + OY
    mid = (SB[4] + SB[5]) / 2
    if D["neon"]:
        sign_text(D["text"], FONT_ROUND, 2.2, (0, sy - 0.02, mid), flat_emit("neon", D["sign"], 6.0), extrude=0.0,
                  bevel=0.011, fill="NONE", max_h=0.22)
    else:
        sign_text(D["text"], FONT_ROUND, 2.3, (0, sy, mid), flat_emit("signc", D["sign"], 0.75 * K * 0.6),
                  extrude=0.0, bevel=0.0, max_h=0.2)

    cam = make_camera()
    mockup_camera(cam, beat, W, H, dy=OY)
    world = bpy.data.worlds.new("w")
    scene.world = world
    r = scene.render
    try:
        r.engine = "BLENDER_EEVEE"
    except TypeError as e:
        print("engine", e)
    r.resolution_x, r.resolution_y = W, H
    r.film_transparent = True
    r.image_settings.file_format = "PNG"
    r.image_settings.color_mode = "RGBA"
    r.filepath = out
    scene.eevee.taa_render_samples = 32
    scene.view_settings.view_transform = "AgX"
    try:
        scene.view_settings.look = A.get("look", "None")
    except Exception as ex:
        warn(ex)
    os.makedirs(os.path.dirname(out), exist_ok=True)
    bpy.ops.render.render(write_still=True)
    # the page's CSS colour block behind the transparent canvas (display space, like the browser)
    img = bpy.data.images.load(out)
    img.colorspace_settings.name = "Non-Color"
    px = np.empty(W * H * 4, dtype=np.float32)
    img.pixels.foreach_get(px)
    px = px.reshape(-1, 4)
    bgc = np.array([int(BEATS[beat]["bg"][i:i + 2], 16) / 255 for i in (1, 3, 5)], dtype=np.float32)
    px[:, :3] = px[:, :3] * px[:, 3:4] + bgc * (1 - px[:, 3:4])
    px[:, 3] = 1
    img.pixels.foreach_set(px.ravel())
    img.save()
    print(f"CHECK beat={beat} K={K:.3f} -> {out}")


# ---------------------------------------------------------------- main
if MODE == "build":
    t0 = time.time()
    parts = assemble()
    report_tris(parts)
    lightmap_uvs([o for n, o in parts.items() if n not in UNLIT])
    if A.get("bake", "1") != "0":
        K = bake(parts)
    else:  # geometry iteration: keep the last bake's scale (the lightmap PNG is left as is)
        K = float(A["k"]) if "k" in A else last_k()
    export(parts, K)
    print(f"BUILD done in {time.time() - t0:.0f}s")
elif MODE == "render":
    render_mode()
elif MODE == "check":
    check_mode()
else:
    raise SystemExit(f"unknown mode {MODE!r}: use build | render | check")
