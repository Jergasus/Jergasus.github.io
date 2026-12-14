"""The street kit: anonymous shop variants and a pavement tile that line the
night street around the featured shops (spec §6 beat 5, §8b, §8c). Built from
code, baked to ONE lightmap, exported like the shop kit (SHOP_CONTRACT.md) to
public/street/street.glb + lightmap-0.webp. Its contract: STREET_CONTRACT.md.

Headless only (Blender 5.3):

    Blender -b --python art/blender/build_street.py -- [build] [key=value ...]
    npm run street        # meshopt + webp -> public/street/

Options: samples=512 ao_samples=128 size=1024 denoise=1 sun=2.2 world=0.8
bake=0 (geometry only, keeps the last K).

Every variant is ONE mesh (one draw call). Its COLOR_0 is not a colour: R holds
the part's SLOT (slot / 15) and G a per-window seed, so the scene dresses each
shop from data with a palette uniform (src/features/film/scene/Street.ts).
Signs are blank: each variant also has a `<id>_sign` face (UV0 0-1) the code
textures from data when a client has one, and leaves off otherwise.

Conventions as the shop kit: built in Blender axes (Z up, facade at y = 0
facing -Y), exported +OY so each node's origin is its own kerb-front-centre
floor; in three.js it faces +Z, the facade at z = -1.36 like the kit's. Each
variant is baked apart from the others under a sun and a sky (light that does
not depend on where the variant stands), so Task 4 can place any variant
anywhere, any number of times.
"""

import json
import math
import os
import sys
import time
from math import radians

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
A = dict(a.split("=", 1) for a in argv if "=" in a)

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "out", "street")
RAW_GLB = os.path.join(OUT, "street.raw.glb")
LIGHTMAP_PNG = os.path.join(OUT, "lightmap-0.png")
LIGHTMAP_FILE = "lightmap-0.webp"
META_JSON = os.path.join(OUT, "street.meta.json")

PLINTH_FRONT = -1.36  # the kerb's front face, as the shop kit
OY = -PLINTH_FRONT
Z0 = 0.14  # the pavement's top: buildings stand on it
SLAT = 0.072

# Part slots (COLOR_0.r = slot / 15). Street.ts SLOTS mirrors this table.
SLOT = dict(facade=0, trim=1, awning_a=2, awning_b=3, door=4, shop_window=5, shutter=6, sign=7, window=8,
            pavement=10, kerb=11)

# The variants: width (m, a multiple of the 1.2 m pavement tile), height, depth.
VARIANTS = {
    "a": dict(w=3.6, h=5.8, d=3.0),   # two storeys: shop window + door, striped awning, two windows above
    "b": dict(w=4.8, h=3.9, d=3.4),   # one wide storey, closed for the night: both shutters down
    "c": dict(w=3.6, h=6.6, d=3.0),   # narrow and tall: a door, a small window, a balcony, a stepped top
    "d": dict(w=2.4, h=3.3, d=2.6),   # a small kiosk-like shop: one window, a short awning
}
TILE = 1.2  # the pavement tile's length (m)
SPACING = 2.5  # gap between variants while baking (they never shade each other)


def nodes_on(idblock):
    """Older Blenders need use_nodes; 5.x always has a node tree (and may refuse the flag)."""
    try:
        idblock.use_nodes = True
    except Exception as ex:
        print("WARN use_nodes:", ex)
    return idblock.node_tree


# ---------------------------------------------------------------- scene
def fresh_scene(name):
    assert bpy.app.background, "build_street.py must run headless (blender -b)"
    bpy.ops.wm.read_homefile(use_empty=True)
    old = bpy.context.scene
    sc = bpy.data.scenes.new(name)
    if bpy.context.window:
        bpy.context.window.scene = sc
    if old is not None and old != sc:
        bpy.data.scenes.remove(old)
    return sc


scene = fresh_scene("street_kit")
COL = scene.collection


def select_only(objs, active=None):
    for o in scene.objects:
        o.select_set(False)
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = active or (objs[0] if objs else None)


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


CUTTERS = []


def rbox(name, b, bevel=0.025, seg=2, cuts=()):
    """Rounded box; cuts = [bounds] exact boolean differences (bevel first, as the shop kit)."""
    ob = new_obj(name, box_mesh(name, b))
    if bevel:
        bv = ob.modifiers.new("bevel", "BEVEL")
        bv.width = bevel
        bv.segments = seg
        bv.limit_method = "ANGLE"
        bv.angle_limit = radians(35)
    for i, cb in enumerate(cuts):
        c = new_obj(f"{name}_cut{i}", box_mesh(f"{name}_cut{i}", cb))
        c.hide_render = True
        CUTTERS.append(c)
        mod = ob.modifiers.new(f"cut{i}", "BOOLEAN")
        mod.object = c
        mod.operation = "DIFFERENCE"
        mod.solver = "EXACT"
    return ob


def plane_xz(name, x0, x1, z0, z1, y):
    """Upright quad facing -Y with 0-1 UVs (u across, v up)."""
    me = bpy.data.meshes.new(name)
    me.from_pydata([(x0, y, z0), (x1, y, z0), (x1, y, z1), (x0, y, z1)], [], [(0, 1, 2, 3)])
    uvl = me.uv_layers.new(name="UVMap")
    for li, uv in enumerate([(0, 0), (1, 0), (1, 1), (0, 1)]):
        uvl.data[li].uv = uv
    return new_obj(name, me)


def realize(objs):
    select_only(objs)
    bpy.ops.object.convert(target="MESH")
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)


def paint(ob, slot, seed=0.0):
    """COLOR_0: R = the slot, G = a seed (windows), as linear floats (exported as is)."""
    me = ob.data
    attr = me.color_attributes.get("Col") or me.color_attributes.new("Col", "FLOAT_COLOR", "CORNER")
    attr.data.foreach_set("color", [slot / 15.0, seed, 0.0, 1.0] * len(me.loops))


def ensure_uv0(ob):
    me = ob.data
    if not me.uv_layers:
        lay = me.uv_layers.new(name="UVMap")
        lay.data.foreach_set("uv", [0.0] * (2 * len(me.loops)))
    me.uv_layers[0].name = "UVMap"
    while len(me.uv_layers) > 1:
        me.uv_layers.remove(me.uv_layers[1])


def join(name, objs):
    mat = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    for o in objs:
        o.data.materials.clear()
        o.data.materials.append(mat)
        ensure_uv0(o)
    select_only(objs)
    if len(objs) > 1:
        bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active
    ob.name = name
    ob.data.name = name
    return ob


def drop_bottom(ob, z):
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    dead = [f for f in bm.faces if f.normal.z < -0.99 and abs(f.calc_center_median().z - z) < 0.02]
    bmesh.ops.delete(bm, geom=dead, context="FACES")
    bm.to_mesh(ob.data)
    bm.free()


def drop_backs(ob, y=1.0):
    """The backs of the buildings face away from every camera (the street is seen from the front and above)."""
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    dead = [f for f in bm.faces if f.normal.y > 0.99 and f.calc_center_median().y > y]
    bmesh.ops.delete(bm, geom=dead, context="FACES")
    bm.to_mesh(ob.data)
    bm.free()


# ---------------------------------------------------------------- piece kit (one variant at x offset ox)
class Shop:
    def __init__(self, vid, ox):
        self.vid, self.ox = vid, ox
        self.pieces = []  # (obj, slot, seed)
        self.face = None
        self.n = 0

    def add(self, ob, slot, seed=0.0):
        self.pieces.append((ob, slot, seed))
        return ob

    def nm(self, s):
        self.n += 1
        return f"{self.vid}_{s}{self.n}"

    def X(self, x):
        return self.ox + x

    def body(self, w, h, d, openings):
        """The building: a rounded block standing on the pavement, its openings cut 0.16 deep."""
        cuts = [(self.X(x0), self.X(x1), -0.3, 0.16, z0, z1) for x0, x1, z0, z1 in openings]
        ob = rbox(self.nm("body"), (self.X(-w / 2), self.X(w / 2), 0.0, d, Z0, h), bevel=0.03, seg=2, cuts=cuts)
        return self.add(ob, SLOT["facade"])

    def frame(self, x0, x1, z0, z1, t=0.06):
        """A trim ring standing proud of an opening."""
        ob = rbox(self.nm("frame"), (self.X(x0 - t), self.X(x1 + t), -0.06, 0.02, z0 - (t if z0 > Z0 + 0.01 else 0), z1 + t),
                  bevel=0.012, seg=2, cuts=[(self.X(x0), self.X(x1), -0.2, 0.2, z0 - 0.2 if z0 <= Z0 + 0.01 else z0, z1)])
        return self.add(ob, SLOT["trim"])

    def glass(self, x0, x1, z0, z1, slot, seed=0.0):
        return self.add(plane_xz(self.nm("glass"), self.X(x0), self.X(x1), z0, z1, 0.13), slot, seed)

    def window(self, x0, x1, z0, z1, seed, sill=True):
        self.frame(x0, x1, z0, z1, 0.05)
        self.glass(x0, x1, z0, z1, SLOT["window"], seed)
        if sill:
            self.add(rbox(self.nm("sill"), (self.X(x0 - 0.1), self.X(x1 + 0.1), -0.14, 0.04, z0 - 0.08, z0), bevel=0.015),
                     SLOT["trim"])
        # a mullion and a transom: the window reads as a window, not a hole
        xm = (x0 + x1) / 2
        self.add(rbox(self.nm("mull"), (self.X(xm - 0.025), self.X(xm + 0.025), 0.06, 0.12, z0, z1), bevel=0),
                 SLOT["trim"])
        zt = z0 + 0.72 * (z1 - z0)
        self.add(rbox(self.nm("tran"), (self.X(x0), self.X(x1), 0.06, 0.12, zt - 0.02, zt + 0.02), bevel=0),
                 SLOT["trim"])

    def door(self, x0, x1, z1, glass=True):
        self.frame(x0, x1, Z0, z1, 0.05)
        if not glass:
            self.add(rbox(self.nm("door"), (self.X(x0 + 0.03), self.X(x1 - 0.03), 0.08, 0.14, Z0, z1 - 0.03), bevel=0.012),
                     SLOT["door"])
            return
        self.add(rbox(self.nm("door"), (self.X(x0 + 0.03), self.X(x1 - 0.03), 0.08, 0.14, Z0, z1 - 0.03), bevel=0.012,
                      cuts=[(self.X(x0 + 0.14), self.X(x1 - 0.14), 0.0, 0.2, Z0 + 1.05, z1 - 0.18)]), SLOT["door"])
        self.glass(x0 + 0.14, x1 - 0.14, Z0 + 1.05, z1 - 0.18, SLOT["shop_window"], 0.5)
        self.add(rbox(self.nm("handle"), (self.X(x0 + 0.1), self.X(x0 + 0.14), 0.0, 0.08, 1.0, 1.3), bevel=0.012),
                 SLOT["trim"])

    def shop_window(self, x0, x1, z0, z1, seed=0.2, glass=True):
        self.frame(x0, x1, z0, z1, 0.06)
        if glass:  # a shutter fully down hides it: no pane behind it
            self.glass(x0, x1, z0, z1, SLOT["shop_window"], seed)
        self.add(rbox(self.nm("sill"), (self.X(x0 - 0.1), self.X(x1 + 0.1), -0.16, 0.04, z0 - 0.09, z0), bevel=0.02),
                 SLOT["trim"])

    def shutter(self, x0, x1, z0, z1):
        """A roller shutter fully down over an opening, with its box above."""
        bm = bmesh.new()
        z = z1
        while z - SLAT > z0 - 1e-4:
            bmesh.ops.create_cube(bm, size=1.0, matrix=Matrix.LocRotScale(
                Vector((self.X((x0 + x1) / 2), -0.1, z - SLAT / 2)), None, Vector((x1 - x0 + 0.04, 0.035, SLAT - 0.008))))
            z -= SLAT
        me = bpy.data.meshes.new(self.nm("slats"))
        bm.to_mesh(me)
        bm.free()
        self.add(new_obj(me.name, me), SLOT["shutter"])
        self.add(rbox(self.nm("sbox"), (self.X(x0 - 0.06), self.X(x1 + 0.06), -0.2, 0.02, z1, z1 + 0.2), bevel=0.05,
                      seg=3), SLOT["trim"])

    def sign(self, x0, x1, z0, z1):
        """A blank board; its face (`<id>_sign`) is textured from data when the shop has a client."""
        self.add(rbox(self.nm("board"), (self.X(x0), self.X(x1), -0.12, 0.0, z0, z1), bevel=0.025, seg=3), SLOT["sign"])
        self.face = plane_xz(f"street_{self.vid}_sign", self.X(x0 + 0.05), self.X(x1 - 0.05), z0 + 0.03, z1 - 0.03, -0.124)

    def awning(self, x0, x1, top, out=0.8, drop=0.3, stripes=7, plain=False):
        L = math.hypot(out, drop)
        ang = math.atan2(drop, out)
        sw = (x1 - x0) / stripes
        for i in range(stripes):
            slot = SLOT["awning_a"] if plain or i % 2 == 0 else SLOT["awning_b"]
            xa = x0 + i * sw
            ob = rbox(self.nm("aw"), (self.X(xa), self.X(xa + sw), -L / 2, L / 2, -0.02, 0.02), bevel=0.01)
            ob.rotation_euler = (ang, 0, 0)
            ob.location = (0, -out / 2, top - drop / 2)
            self.add(ob, slot)
            self.add(rbox(self.nm("val"), (self.X(xa), self.X(xa + sw), -out - 0.03, -out, top - drop - 0.14,
                                           top - drop + 0.005), bevel=0.008), slot)
        for xx in (x0 + 0.03, x1 - 0.03):
            arm = rbox(self.nm("arm"), (self.X(xx - 0.012), self.X(xx + 0.012), -L / 2, L / 2, -0.012, 0.012), bevel=0)
            arm.rotation_euler = (ang, 0, 0)
            arm.location = (0, -out / 2, top - drop / 2 - 0.1)
            self.add(arm, SLOT["trim"])

    def trims(self, w, h, d, band=True, door=None):
        """Pilasters at both edges, a cornice and a base band (around the door)."""
        for sx in (-1, 1):
            x0, x1 = (-w / 2, -w / 2 + 0.18) if sx < 0 else (w / 2 - 0.18, w / 2)
            self.add(rbox(self.nm("pil"), (self.X(x0), self.X(x1), -0.08, 0.02, Z0, h - 0.02), bevel=0.025), SLOT["trim"])
        self.add(rbox(self.nm("cornice"), (self.X(-w / 2 - 0.08), self.X(w / 2 + 0.08), -0.16, d + 0.08, h, h + 0.15),
                      bevel=0.04, seg=3), SLOT["trim"])
        if band:
            spans = [(-w / 2 + 0.18, w / 2 - 0.18)]
            if door:
                spans = [(-w / 2 + 0.18, door[0] - 0.06), (door[1] + 0.06, w / 2 - 0.18)]
            for a, b in spans:
                if b - a > 0.05:
                    self.add(rbox(self.nm("band"), (self.X(a), self.X(b), -0.05, 0.02, Z0, 0.36), bevel=0.02), SLOT["trim"])


def variant_a(s, w, h, d):
    win, door = (-1.45, 0.35, 0.62, 2.38), (0.68, 1.48, 2.38)
    up = [(-1.3, -0.45, 3.45, 4.85), (0.45, 1.3, 3.45, 4.85)]
    s.body(w, h, d, [win, (door[0], door[1], Z0 - 0.2, door[2])] + up)
    s.trims(w, h, d, door=door)
    s.shop_window(*win)
    s.door(*door)
    for i, u in enumerate(up):
        s.window(*u, seed=0.15 + 0.4 * i)
    s.sign(-1.55, 1.55, 2.55, 2.9)
    s.awning(win[0] - 0.12, win[1] + 0.12, 2.5, out=0.75, stripes=7)
    s.add(rbox(s.nm("floorband"), (s.X(-w / 2), s.X(w / 2), -0.06, 0.02, 3.05, 3.17), bevel=0.02), SLOT["trim"])


def variant_b(s, w, h, d):
    win, door = (-2.05, 0.95, 0.5, 2.45), (1.25, 2.05, 2.45)
    s.body(w, h, d, [win, (door[0], door[1], Z0 - 0.2, door[2])])
    s.trims(w, h, d, door=door)
    s.shop_window(*win, glass=False)
    s.door(*door, glass=False)
    s.shutter(win[0] - 0.02, win[1] + 0.02, win[2], win[3])
    s.shutter(door[0] - 0.02, door[1] + 0.02, Z0, door[2])
    s.sign(-2.05, 2.05, 2.95, 3.45)


def variant_c(s, w, h, d):
    door, win = (-1.25, -0.45, 2.4), (0.05, 1.3, 0.75, 2.3)
    up = (-0.7, 0.7, 3.4, 5.3)
    s.body(w, h, d, [(door[0], door[1], Z0 - 0.2, door[2]), win, up])
    s.trims(w, h, d, door=door)
    s.door(*door)
    s.shop_window(*win, seed=0.35)
    s.window(*up, seed=0.62, sill=False)
    # a balcony: slab, posts and a rail
    s.add(rbox(s.nm("balc"), (s.X(-1.0), s.X(1.0), -0.55, 0.02, 3.3, 3.4), bevel=0.02), SLOT["trim"])
    for i in range(9):
        x = -0.95 + i * (1.9 / 8)
        s.add(rbox(s.nm("post"), (s.X(x - 0.015), s.X(x + 0.015), -0.52, -0.49, 3.4, 4.25), bevel=0), SLOT["trim"])
    s.add(rbox(s.nm("rail"), (s.X(-1.0), s.X(1.0), -0.55, -0.46, 4.25, 4.31), bevel=0.012), SLOT["trim"])
    s.sign(-1.35, 1.35, 2.58, 2.9)
    s.awning(door[0] - 0.1, door[1] + 0.1, 2.52, out=0.5, drop=0.22, stripes=3, plain=True)
    # a stepped top over the cornice
    s.add(rbox(s.nm("step"), (s.X(-1.1), s.X(1.1), -0.1, d - 0.3, h + 0.15, h + 0.55), bevel=0.03), SLOT["facade"])
    s.add(rbox(s.nm("stepcap"), (s.X(-1.16), s.X(1.16), -0.14, d - 0.26, h + 0.55, h + 0.64), bevel=0.025), SLOT["trim"])


def variant_d(s, w, h, d):
    win = (-1.0, 0.15, 0.6, 2.3)
    door = (0.35, 0.98, 2.3)
    s.body(w, h, d, [win, (door[0], door[1], Z0 - 0.2, door[2])])
    s.trims(w, h, d, door=door)
    s.shop_window(*win, seed=0.9)
    s.door(*door)
    s.sign(-1.05, 1.05, 2.55, 2.88)
    s.awning(-1.12, 1.12, 2.48, out=0.65, stripes=5)


BUILDERS = {"a": variant_a, "b": variant_b, "c": variant_c, "d": variant_d}


def pavement(ox):
    """One 1.2 m tile: the slab (its front joint bevelled) and the kerb, as the shop's plinth."""
    pave = rbox("pave", (ox - TILE / 2, ox + TILE / 2, -1.25, 0.4, 0.0, Z0), bevel=0.02, seg=2)
    kerb = rbox("kerb", (ox - TILE / 2, ox + TILE / 2, PLINTH_FRONT, -1.08, 0.0, 0.09), bevel=0.02, seg=2)
    return [(pave, SLOT["pavement"], 0.0), (kerb, SLOT["kerb"], 0.0)]


def assemble():
    """{node name: (object, origin x)} for every exported node, built side by side for the bake."""
    nodes = {}
    ox = 0.0
    for vid, spec in VARIANTS.items():
        ox += spec["w"] / 2
        s = Shop(vid, ox)
        BUILDERS[vid](s, spec["w"], spec["h"], spec["d"])
        objs = [o for o, _, _ in s.pieces]
        realize(objs + ([s.face] if s.face else []))
        for o, slot, seed in s.pieces:
            paint(o, slot, seed)
        body = join(f"street_{vid}", objs)
        drop_bottom(body, Z0)
        drop_backs(body)
        body["width"] = spec["w"]
        body["height"] = spec["h"]
        nodes[body.name] = (body, ox)
        if s.face:
            paint(s.face, SLOT["sign"])
            s.face.data.materials.append(bpy.data.materials.new(s.face.name))
            nodes[s.face.name] = (s.face, ox)
        ox += spec["w"] / 2 + SPACING
    ox += TILE / 2
    pieces = pavement(ox)
    realize([o for o, _, _ in pieces])
    for o, slot, seed in pieces:
        paint(o, slot, seed)
    tile = join("street_pavement", [o for o, _, _ in pieces])
    drop_bottom(tile, 0.0)
    tile["width"] = TILE
    nodes[tile.name] = (tile, ox)
    for c in CUTTERS:
        bpy.data.objects.remove(c, do_unlink=True)
    CUTTERS.clear()
    return nodes


# ---------------------------------------------------------------- lightmap UVs
def lightmap_uvs(objs, size):
    for o in objs:
        lm = o.data.uv_layers.get("Lightmap") or o.data.uv_layers.new(name="Lightmap")
        o.data.uv_layers.active = lm
    select_only(objs)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=radians(66), island_margin=0.0, area_weight=0.0, correct_aspect=True,
                             scale_to_bounds=False)
    bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.average_islands_scale()
    bpy.ops.object.mode_set(mode="OBJECT")
    # Glass is not baked (Street.ts): its islands only need a token size.
    for o in objs:
        me = o.data
        col = me.color_attributes.get("Col")
        if not col:
            continue
        cols = np.empty(4 * len(me.loops), dtype=np.float32)
        col.data.foreach_get("color", cols)
        slots = np.rint(cols[0::4] * 15)
        lay = me.uv_layers["Lightmap"]
        uv = np.empty(2 * len(me.loops), dtype=np.float32)
        lay.data.foreach_get("uv", uv)
        uv = uv.reshape(-1, 2)
        glass = np.isin(slots, [SLOT["shop_window"], SLOT["window"]])
        uv[glass] *= 0.05
        lay.data.foreach_set("uv", uv.ravel())
    select_only(objs)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.pack_islands(rotate=True, scale=True, margin_method="FRACTION", margin=float(A.get("margin", 0.004)))
    bpy.ops.object.mode_set(mode="OBJECT")
    area3d = uvarea = 0.0
    for o in objs:
        lay = o.data.uv_layers["Lightmap"].data
        for p in o.data.polygons:
            idx = list(p.loop_indices)
            u0 = lay[idx[0]].uv
            for i in range(1, len(idx) - 1):
                u1, u2 = lay[idx[i]].uv, lay[idx[i + 1]].uv
                uvarea += abs((u1.x - u0.x) * (u2.y - u0.y) - (u2.x - u0.x) * (u1.y - u0.y)) / 2
            area3d += p.area
    tpm = math.sqrt(uvarea * size * size / max(area3d, 1e-9))
    print(f"LIGHTMAP UV: {uvarea * 100:.1f}% of the atlas, {tpm:.0f} texels/m ({1000 / tpm:.1f} mm/texel)")


# ---------------------------------------------------------------- bake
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


def denoise(rgb, size):
    """OIDN through the compositor (the shop kit's recipe)."""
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


def bake(objs, signs, size):
    """White clay under a sun and a sky: diffuse (direct + indirect) x AO into one atlas."""
    for o in signs:
        o.visible_shadow = o.visible_diffuse = o.visible_glossy = False
    clay = bpy.data.materials.new("bake_clay")
    nt = nodes_on(clay)
    bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Base Color"].default_value = (0.6, 0.6, 0.6, 1)
    bsdf.inputs["Roughness"].default_value = 0.6
    tex = nt.nodes.new("ShaderNodeTexImage")
    nt.nodes.active = tex
    saved = {}
    for o in objs:
        saved[o.name] = list(o.data.materials)
        o.data.materials.clear()
        o.data.materials.append(clay)

    # a ground for bounce, under everything (not exported)
    floor = new_obj("floor", bpy.data.meshes.new("floor"))
    floor.data.from_pydata([(-20, -30, 0), (60, -30, 0), (60, 30, 0), (-20, 30, 0)], [], [(0, 1, 2, 3)])
    fm = bpy.data.materials.new("floor")
    next(n for n in nodes_on(fm).nodes if n.type == "BSDF_PRINCIPLED").inputs["Base Color"].default_value = (
        0.3, 0.3, 0.3, 1)
    floor.data.materials.append(fm)

    # A sun from the front left, high (the shop kit's key direction), soft; a sky for the fill.
    sd = bpy.data.lights.new("sun", "SUN")
    sd.energy = float(A.get("sun", 2.2))
    sd.angle = radians(8)
    sun = bpy.data.objects.new("sun", sd)
    COL.objects.link(sun)
    sun.rotation_euler = (Vector((0, 0, 0)) - Vector((-2.0, -5.0, 5.5))).to_track_quat("-Z", "Y").to_euler()
    w = bpy.data.worlds.new("sky")
    scene.world = w
    bg = next(n for n in nodes_on(w).nodes if n.type == "BACKGROUND")
    bg.inputs["Color"].default_value = (1, 1, 1, 1)
    bg.inputs["Strength"].default_value = float(A.get("world", 0.8))
    w.light_settings.distance = float(A.get("ao_dist", 0.8))

    use_gpu(scene)
    scene.cycles.use_denoising = False

    def bake_pass(kind, samples, **kw):
        img = bpy.data.images.new("lm_" + kind.lower(), size, size, alpha=True, float_buffer=True)
        img.generated_color = (0, 0, 0, 0)
        img.colorspace_settings.name = "Non-Color"
        tex.image = img
        scene.cycles.samples = samples
        select_only(objs)
        t0 = time.time()
        bpy.ops.object.bake(type=kind, margin=6, use_clear=True, **kw)
        print(f"BAKED {kind} {size}^2 x {samples} spp in {time.time() - t0:.0f}s")
        buf = np.empty(size * size * 4, dtype=np.float32)
        img.pixels.foreach_get(buf)
        return buf.reshape(size, size, 4)

    diffuse = bake_pass("DIFFUSE", int(A.get("samples", 512)), pass_filter={"DIRECT", "INDIRECT"})
    ao = bake_pass("AO", int(A.get("ao_samples", 128)))
    lm = diffuse[..., :3] * np.clip(ao[..., :1], 0, 1) ** 1.4
    covered = diffuse[..., 3] > 0.5
    if A.get("denoise", "1") != "0":
        lm = denoise(lm, size)
    lum = lm[covered].mean(axis=1)
    K = float(np.percentile(lum, 99.5)) if lum.size else 1.0
    enc = np.clip(lm / K, 0, 1)
    enc = np.where(enc <= 0.0031308, enc * 12.92, 1.055 * np.power(enc, 1 / 2.4) - 0.055)
    out = np.ones((size, size, 4), dtype=np.float32)
    out[..., :3] = enc
    png = bpy.data.images.new("lightmap", size, size, alpha=False, float_buffer=False)
    png.colorspace_settings.name = "Non-Color"
    png.pixels.foreach_set(out.ravel())
    png.filepath_raw = LIGHTMAP_PNG
    png.file_format = "PNG"
    png.save()
    print(f"LIGHTMAP -> {LIGHTMAP_PNG}  K={K:.4f}  coverage={covered.mean() * 100:.1f}%")
    for o in objs:
        o.data.materials.clear()
        for m in saved[o.name]:
            o.data.materials.append(m)
    bpy.data.objects.remove(floor, do_unlink=True)
    return K


def export(nodes, K):
    for name, (o, ox) in nodes.items():
        o.data.transform(Matrix.Translation((-ox, OY, 0)))
        o["lightmap"] = LIGHTMAP_FILE
        if o.data.uv_layers.get("Lightmap"):
            o.data.uv_layers.active = o.data.uv_layers["UVMap"]
            o.data.uv_layers["UVMap"].active_render = True
    scene["lightmapIntensity"] = K
    scene["lightmap"] = LIGHTMAP_FILE
    scene["slots"] = json.dumps(SLOT)
    select_only([o for o, _ in nodes.values()])
    bpy.ops.export_scene.gltf(
        filepath=RAW_GLB, export_format="GLB", use_selection=True, export_yup=True, export_apply=False,
        export_texcoords=True, export_normals=True, export_materials="EXPORT", export_extras=True,
        export_vertex_color="ACTIVE", export_all_vertex_colors=False, export_cameras=False, export_lights=False,
        export_image_format="NONE")
    with open(META_JSON, "w") as fh:
        json.dump({"lightmap": LIGHTMAP_FILE, "lightmapIntensity": K}, fh, indent=2)
    print(f"EXPORTED {RAW_GLB}")


def report(nodes):
    total = 0
    for name, (o, _) in nodes.items():
        o.data.calc_loop_triangles()
        t = len(o.data.loop_triangles)
        total += t
        print(f"  {name:22s} {t:6d} tris")
    print(f"TRIS total {total}")


if __name__ == "__main__":
    t0 = time.time()
    os.makedirs(OUT, exist_ok=True)
    size = int(A.get("size", 1024))
    nodes = assemble()
    report(nodes)
    objs = [o for o, _ in nodes.values()]
    lightmap_uvs(objs, size)
    if A.get("bake", "1") != "0":
        K = bake(objs, [o for n, (o, _) in nodes.items() if n.endswith("_sign")], size)
    else:
        with open(META_JSON) as fh:
            K = float(json.load(fh)["lightmapIntensity"])
    export(nodes, K)
    print(f"BUILD done in {time.time() - t0:.0f}s")
