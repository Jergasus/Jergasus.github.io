"""El escaparate — headless Blender mockup renders.
Usage: blender -b --factory-startup --python shop.py -- beat=1 w=1600 h=1000 out=/path/esc-1.png
"""
import bpy, bmesh, math, sys, time
from math import radians
from mathutils import Vector

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
A = dict(a.split("=", 1) for a in argv)
BEAT = int(A.get("beat", 1))
W, H = int(A.get("w", 1600)), int(A.get("h", 1000))
OUT = A.get("out", f"/tmp/esc-{BEAT}.png")
PCT = int(A.get("pct", 100))
SAMPLES = int(A.get("samples", 96))
PORTRAIT = H > W
CONTENT = "/Users/jergasus/WEB/Jergasus.github.io/.superpowers/brainstorm/66425-1796079229/content/"
SCRATCH = "/private/tmp/claude-501/-Users-jergasus-WEB-Jergasus-github-io/178e32e2-851e-403b-af0e-52a6949ccd6a/scratchpad/escaparate/"
FONT_ROUND = "/System/Library/Fonts/Supplemental/Arial Rounded Bold.ttf"
FONT_SERIF = "/System/Library/Fonts/Supplemental/Georgia Bold.ttf"

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
COL = scene.collection


def srgb(h, a=1.0):
    h = h.lstrip("#")
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return (*[(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4) for x in c], a)


# ---------------------------------------------------------------- materials
def _principled(m):
    try:
        m.use_nodes = True
    except Exception:
        pass
    return next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")


def set_in(b, name, val):
    try:
        b.inputs[name].default_value = val
    except Exception:
        pass


_MATS = {}


def clay(hexc, rough=0.58, spec=0.32, coat=0.0, key=None):
    key = key or f"clay{hexc}{rough}{coat}"
    if key in _MATS:
        return _MATS[key]
    m = bpy.data.materials.new(key)
    b = _principled(m)
    set_in(b, "Base Color", srgb(hexc))
    set_in(b, "Roughness", rough)
    set_in(b, "Specular IOR Level", spec)
    if coat:
        set_in(b, "Coat Weight", coat)
        set_in(b, "Coat Roughness", 0.25)
    _MATS[key] = m
    return m


def emit(hexc, strength, base="#000000"):
    key = f"emit{hexc}{strength}{base}"
    if key in _MATS:
        return _MATS[key]
    m = bpy.data.materials.new(key)
    b = _principled(m)
    set_in(b, "Base Color", srgb(base))
    set_in(b, "Emission Color", srgb(hexc))
    set_in(b, "Emission Strength", strength)
    set_in(b, "Roughness", 0.35)
    _MATS[key] = m
    return m


def screen_mat(path, strength):
    m = bpy.data.materials.new("screen")
    b = _principled(m)
    nt = m.node_tree
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = bpy.data.images.load(path)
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
        except Exception:
            pass
    return m


# ---------------------------------------------------------------- geometry
LAYER = {}  # layer name -> empty
PARTS = []


def link(ob, layer=None, parent=None):
    COL.objects.link(ob)
    par = parent or (LAYER.get(layer) if layer else None)
    if par is not None:
        ob.parent = par
        ob.matrix_parent_inverse = par.matrix_world.inverted()
    PARTS.append(ob)
    return ob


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


def finish(ob, bevel, seg, smooth=True):
    if bevel:
        bv = ob.modifiers.new("bevel", "BEVEL")
        bv.width = bevel
        bv.segments = seg
        bv.limit_method = "ANGLE"
        bv.angle_limit = radians(35)
        try:
            bv.harden_normals = True
        except Exception:
            pass
    if smooth:
        ob.data.shade_smooth()


def rbox(name, b, mat, bevel=0.03, seg=3, cuts=(), layer=None, parent=None):
    """Rounded box; cuts = [(bounds, material_or_None)] boolean differences."""
    ob = link(bpy.data.objects.new(name, box_mesh(name, b)), layer, parent)
    ob.data.materials.append(mat)
    if cuts and bevel:
        finish(ob, bevel, seg, smooth=False)
        bevel = 0
    for i, (cb, cm) in enumerate(cuts):
        cme = box_mesh(f"{name}_cut{i}", cb)
        if cm:
            cme.materials.append(cm)
        c = link(bpy.data.objects.new(f"{name}_cut{i}", cme), layer, parent)
        c.hide_render = True
        c.display_type = "WIRE"
        mod = ob.modifiers.new(f"cut{i}", "BOOLEAN")
        mod.object = c
        mod.operation = "DIFFERENCE"
        mod.solver = "EXACT"
        try:
            mod.material_mode = "TRANSFER"
        except Exception:
            pass
    finish(ob, bevel, seg, smooth=not cuts)
    return ob


def plane(name, x0, x1, z0, z1, y, mat, uv=(0, 1, 0, 1), layer=None, parent=None):
    me = bpy.data.meshes.new(name)
    verts = [(x0, y, z0), (x1, y, z0), (x1, y, z1), (x0, y, z1)]
    me.from_pydata(verts, [], [(0, 1, 2, 3)])
    u0, u1, v0, v1 = uv
    uvl = me.uv_layers.new()
    for li, (u, v) in enumerate([(u0, v0), (u1, v0), (u1, v1), (u0, v1)]):
        uvl.data[li].uv = (u, v)
    me.materials.append(mat)
    return link(bpy.data.objects.new(name, me), layer, parent)


def sphere(name, c, r, mat, layer=None):
    me = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=32, v_segments=16, radius=r)
    bm.to_mesh(me)
    bm.free()
    me.shade_smooth()
    me.materials.append(mat)
    ob = link(bpy.data.objects.new(name, me), layer)
    ob.location = c
    return ob


def cyl(name, c, r, depth, mat, layer=None, seg=24):
    me = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=seg, radius1=r, radius2=r, depth=depth)
    bm.to_mesh(me)
    bm.free()
    me.materials.append(mat)
    ob = link(bpy.data.objects.new(name, me), layer)
    ob.location = c
    finish(ob, min(r * 0.3, 0.01), 2)
    return ob


def text(name, s, font, width, center, mat, extrude=0.02, bevel=0.006, fill="BOTH", layer=None, max_h=None):
    cu = bpy.data.curves.new(name, "FONT")
    cu.body = s
    cu.font = bpy.data.fonts.load(font)
    cu.size = 1.0
    cu.extrude = extrude
    cu.bevel_depth = bevel
    cu.bevel_resolution = 3
    cu.align_x = "CENTER"
    cu.align_y = "CENTER"
    try:
        cu.fill_mode = fill
    except Exception:
        pass
    ob = link(bpy.data.objects.new(name, cu), layer)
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
    ob = bpy.data.objects.new("cyclo", me)
    COL.objects.link(ob)
    return ob


# ---------------------------------------------------------------- beat config
NEUTRAL = dict(facade="#e9e5de", trim="#ddd8cf", detail="#cfc9bf", door="#d8d2c8", interior="#efe0c8",
               wood="#d2b08a", stripe_a="#e9e5de", stripe_b="#d6d0c6", board="#e3ded5", pave="#d9d4cb")
B = {
    1: dict(bg="#121b30", pal=dict(NEUTRAL, facade="#c9ccd3", trim="#bcc0c9", detail="#b2b6c0", door="#bfc3cb",
                                   stripe_a="#c9ccd3", stripe_b="#b4b8c2", board="#c4c7cf", pave="#aab0bc"),
            shutter=(1.0, 1.0), interior=0, sign="TU NEGOCIO", sign_lit=0, screen=None, door=0, look="night"),
    2: dict(bg="#1f2944", pal=dict(NEUTRAL, facade="#d4d4d6", trim="#c7c7ca", detail="#bdbdc1", door="#cbcacc",
                                   stripe_a="#d4d4d6", stripe_b="#bfbfc4", board="#cfcfd2", pave="#b9bcc5"),
            shutter=(0.5, 0.0), interior=1, sign="TU NEGOCIO", sign_lit=1, screen=None, door=0, look="dusk"),
    3: dict(bg="#3a1434", pal=dict(facade="#26222b", trim="#312c37", detail="#1b181f", door="#1b181f",
                                   interior="#2b2230", wood="#3a3040", stripe_a="#f2559f", stripe_b="#18161b",
                                   board="#151318", pave="#5b2a52"),
            shutter=(0, 0), interior=0, sign="LE TIGRE", sign_style="neon", screen="letigre.png", door=0,
            look="plum"),
    4: dict(bg="#c46a48", pal=dict(facade="#f1e8d6", trim="#e6dac3", detail="#561019", door="#5c121c",
                                   interior="#f0e3cc", wood="#c99a6a", stripe_a="#5c121c", stripe_b="#f1e8d6",
                                   board="#f6efe2", pave="#e09574"),
            shutter=(0, 0), interior=0, sign="LOS TRES TOBOGANES", sign_style="serif", screen="toboganes.png",
            door=0, look="terracotta"),
    5: dict(bg="#e7e5e1", pal=dict(NEUTRAL, facade="#f2f0ec", trim="#e8e5e0", detail="#d9d5ce", door="#e3dfd8",
                                   stripe_a="#f2f0ec", stripe_b="#e07a55", board="#efece7", pave="#c9d6f2"),
            shutter=(0, 0), interior=0, sign="TU NEGOCIO", sign_lit=1, screen="letigre.png", door=0,
            look="xray", exploded=True),
    6: dict(bg="#161d30", pal=dict(NEUTRAL, facade="#cfd0d5", trim="#c3c5cb", detail="#b6b9c0", door="#c6c8ce",
                                   stripe_a="#cfd0d5", stripe_b="#b9bcc4", board="#c9cbd1", pave="#a9afbc"),
            shutter=(0, 0), interior=2, sign="TU NEGOCIO", sign_lit=1, screen=None, door=1, look="night_open"),
}
C = B[BEAT]
P = C["pal"]
EXPLODED = C.get("exploded", False)

# layer empties (exploded view moves them apart)
for ln in ("plan", "fabric", "light"):
    e = bpy.data.objects.new(ln, None)
    COL.objects.link(e)
    LAYER[ln] = e

M = dict(
    facade=clay(P["facade"]), trim=clay(P["trim"]), detail=clay(P["detail"], rough=0.45),
    door=clay(P["door"], rough=0.5), interior=clay(P["interior"], rough=0.8), wood=clay(P["wood"]),
    sa=clay(P["stripe_a"], rough=0.7), sb=clay(P["stripe_b"], rough=0.7), board=clay(P["board"], rough=0.5),
    pave=clay(P["pave"], rough=0.75), metal=clay("#8c8f96", rough=0.35, spec=0.6),
)

# ---------------------------------------------------------------- the shop
X0, X1, Y0, Y1, Z0, ZT = -2.0, 2.0, 0.0, 1.8, 0.14, 3.3
WIN = (-1.72, 0.42, 0.80, 2.30)  # x0 x1 z0 z1
DOOR = (0.72, 1.62, 0.18, 2.30)

# pavement plinth + kerb
rbox("pave", (-2.5, 2.5, -1.25, 2.05, 0.0, Z0), M["pave"], bevel=0.045, seg=4, layer="plan")
rbox("kerb", (-2.56, 2.56, -1.36, -1.08, 0.0, 0.09), clay(P["pave"], rough=0.8, key="kerb") if False else M["pave"],
     bevel=0.035, seg=3, layer="plan")

if not EXPLODED or True:
    body_layer = "fabric"
    rbox("body", (X0, X1, Y0, Y1, Z0, ZT), M["facade"], bevel=0.035, seg=3, layer=body_layer, cuts=[
        ((-1.86, 1.86, 0.2, 1.64, 0.24, 3.04), M["interior"]),
        ((WIN[0], WIN[1], -0.2, 0.4, WIN[2], WIN[3]), M["trim"]),
        ((DOOR[0], DOOR[1], -0.2, 0.4, DOOR[2], DOOR[3]), M["trim"]),
    ])
    # pilasters, base band, cornice
    for sx in (-1, 1):
        rbox(f"pil{sx}", (sx * 2.1 if sx < 0 else 1.86, -1.86 if sx < 0 else 2.1, -0.1, 0.05, Z0, ZT - 0.02),
             M["trim"], bevel=0.03, seg=3, layer="fabric")
    rbox("baseband", (-2.04, 2.04, -0.05, 1.84, Z0, 0.32), M["trim"], bevel=0.025, seg=3, layer="fabric",
         cuts=[((DOOR[0], DOOR[1], -0.2, 0.4, DOOR[2], 0.5), M["trim"])])
    rbox("cornice", (-2.2, 2.2, -0.2, 1.95, ZT, ZT + 0.16), M["trim"], bevel=0.05, seg=4, layer="fabric")
    rbox("cornice2", (-2.12, 2.12, -0.12, 1.88, ZT - 0.1, ZT), M["facade"], bevel=0.03, seg=3, layer="fabric")
    rbox("sill", (WIN[0] - 0.08, WIN[1] + 0.08, -0.14, 0.06, WIN[2] - 0.09, WIN[2] + 0.0), M["trim"],
         bevel=0.025, seg=3, layer="fabric")
    # window frame ring
    rbox("winframe", (WIN[0], WIN[1], 0.04, 0.12, WIN[2], WIN[3]), M["detail"], bevel=0.012, seg=2, layer="fabric",
         cuts=[((WIN[0] + 0.06, WIN[1] - 0.06, -0.1, 0.3, WIN[2] + 0.06, WIN[3] - 0.06), M["detail"])])
    # door frame
    rbox("doorframe", (DOOR[0], DOOR[1], 0.04, 0.12, DOOR[2], DOOR[3]), M["detail"], bevel=0.012, seg=2,
         layer="fabric", cuts=[((DOOR[0] + 0.05, DOOR[1] - 0.05, -0.1, 0.3, DOOR[2] - 0.1, DOOR[3] - 0.05),
                                M["detail"])])
    rbox("threshold", (DOOR[0] - 0.04, DOOR[1] + 0.04, -0.16, 0.12, Z0, DOOR[2]), M["trim"], bevel=0.02,
         seg=3, layer="fabric")

# door on a hinge
hinge = bpy.data.objects.new("hinge", None)
COL.objects.link(hinge)
hinge.location = (DOOR[1] - 0.05, 0.08, 0)
hinge.parent = LAYER["fabric"]
bpy.context.view_layer.update()
dx0, dx1, dz0, dz1 = DOOR[0] + 0.05, DOOR[1] - 0.05, DOOR[2] + 0.01, DOOR[3] - 0.05
door = rbox("door", (dx0, dx1, 0.05, 0.11, dz0, dz1), M["door"], bevel=0.015, seg=3, parent=hinge,
            cuts=[((dx0 + 0.14, dx1 - 0.14, -0.1, 0.3, 1.25, dz1 - 0.16), M["door"])])
gl = glass_mat()
dg = plane("doorglass", dx0 + 0.14, dx1 - 0.14, 1.25, dz1 - 0.16, 0.08, gl, parent=hinge)
dg.visible_shadow = False
for zz in (1.05,):
    h = rbox("handle", (dx0 + 0.07, dx0 + 0.11, -0.06, 0.05, zz, zz + 0.3), M["metal"], bevel=0.015, seg=3,
             parent=hinge)
if C["door"]:
    hinge.rotation_euler = (0, 0, radians(78))

# awning over the window
AW_X0, AW_X1 = WIN[0] - 0.14, WIN[1] + 0.14
AW_TOP, AW_DROP, AW_OUT = 2.76, 0.30, 0.9
L = math.hypot(AW_OUT, AW_DROP)
ang = math.atan2(AW_DROP, AW_OUT)
n_str = 11
sw = (AW_X1 - AW_X0) / n_str
for i in range(n_str):
    m = M["sa"] if i % 2 == 0 else M["sb"]
    x0 = AW_X0 + i * sw
    ob = rbox(f"aw{i}", (x0, x0 + sw, -L / 2, L / 2, -0.02, 0.02), m, bevel=0.012, seg=2, layer="fabric")
    # rotate around its own centre: move mesh to origin and place object
    ob.data.transform(__import__("mathutils").Matrix.Translation((0, 0, 0)))
    ob.rotation_euler = (ang, 0, 0)
    ob.location = (0, -AW_OUT / 2, AW_TOP - AW_DROP / 2)
    # valance
    rbox(f"val{i}", (x0, x0 + sw, -AW_OUT - 0.03, -AW_OUT + 0.0, AW_TOP - AW_DROP - 0.15, AW_TOP - AW_DROP + 0.005),
         m, bevel=0.01, seg=2, layer="fabric")
# awning side arms
for xx in (AW_X0 + 0.02, AW_X1 - 0.02):
    arm = cyl(f"arm{xx}", (xx, -AW_OUT / 2, AW_TOP - AW_DROP / 2 - 0.12), 0.012, L * 0.98, M["metal"],
              layer="fabric")
    arm.rotation_euler = (radians(90) + ang, 0, 0)

# shutter housings + slats
for nm, (sx0, sx1, sz0, sz1), frac in (("w", WIN, C["shutter"][0]), ("d", DOOR, C["shutter"][1])):
    if nm == "d":
        rbox("housing_d", (sx0 - 0.05, sx1 + 0.05, -0.16, 0.02, sz1, sz1 + 0.2), M["trim"], bevel=0.06, seg=5,
             layer="fabric")
    if frac <= 0:
        continue
    top = sz1
    bottom = sz1 - (sz1 - sz0) * frac
    bm = bmesh.new()
    sh = 0.072
    z = top
    while z - sh > bottom - 1e-4:
        bmesh.ops.create_cube(bm, size=1.0, matrix=__import__("mathutils").Matrix.LocRotScale(
            Vector(((sx0 + sx1) / 2, -0.05, z - sh / 2)), None, Vector((sx1 - sx0 - 0.02, 0.035, sh - 0.006))))
        z -= sh
    me = bpy.data.meshes.new("slats" + nm)
    bm.to_mesh(me)
    bm.free()
    me.materials.append(M["board"])
    so = link(bpy.data.objects.new("slats" + nm, me), "fabric")
    finish(so, 0.014, 2)
    rbox("bar" + nm, (sx0 + 0.0, sx1 - 0.0, -0.09, -0.01, z - 0.06, z + 0.005), M["detail"], bevel=0.02, seg=3,
         layer="fabric")
    # guides
    for gx in (sx0 - 0.03, sx1 + 0.03):
        rbox("guide" + nm + str(gx), (gx - 0.03, gx + 0.03, -0.09, 0.0, sz0, sz1), M["detail"], bevel=0.012,
             seg=2, layer="fabric")

# sign board + lettering
SB = (-1.78, 1.78, -0.12, 0.0, 2.84, 3.14)
rbox("signboard", SB, M["board"], bevel=0.03, seg=4, layer="light" if EXPLODED else "fabric")
style = C.get("sign_style", "clay")
sy = SB[2] - 0.005
if style == "neon":
    neon = emit("#ff3fb8", 10.0, base="#ff6fc8")
    text("sign", C["sign"], FONT_ROUND, 2.2, (0, sy - 0.03, (SB[4] + SB[5]) / 2), neon, extrude=0.0,
         bevel=0.011, fill="NONE", layer="light", max_h=0.22)
    # neon tint light on facade
    ld = bpy.data.lights.new("neonglow", "AREA")
    ld.energy = 120
    ld.color = srgb("#ff4fbf")[:3]
    ld.size = 2.4
    lo = bpy.data.objects.new("neonglow", ld)
    COL.objects.link(lo)
    lo.location = (0, -0.5, 3.0)
    lo.rotation_euler = (radians(-80), 0, 0)
elif style == "serif":
    text("sign", C["sign"], FONT_SERIF, 3.2, (0, sy - 0.0, (SB[4] + SB[5]) / 2 - 0.005), M["detail"],
         extrude=0.018, bevel=0.003, layer="light", max_h=0.2)
else:
    lit = C.get("sign_lit", 0)
    m = emit("#ffd08f", 7.0, base="#fff1dc") if lit else clay(P["detail"], rough=0.5, key="signclay")
    text("sign", C["sign"], FONT_ROUND, 2.3, (0, sy, (SB[4] + SB[5]) / 2), m, extrude=0.02, bevel=0.004,
         layer="light", max_h=0.2)

# window: screen or glass + interior
ix0, ix1, iz0, iz1 = WIN[0] + 0.06, WIN[1] - 0.06, WIN[2] + 0.06, WIN[3] - 0.06
if C["screen"]:
    img_ar = 1.6 if "letigre" in C["screen"] else 1.6
    win_ar = (ix1 - ix0) / (iz1 - iz0)
    cw = win_ar / img_ar
    uv = (0.5 - cw / 2, 0.5 + cw / 2, 0.0, 1.0)
    strength = 2.2 if "letigre" in C["screen"] else 1.0
    plane("screen", ix0, ix1, iz0, iz1, 0.09, screen_mat(SCRATCH + C["screen"] if "letigre" in C["screen"]
                                                         else CONTENT + C["screen"], strength), uv=uv,
          layer="light")
else:
    g = plane("winglass", ix0, ix1, iz0, iz1, 0.085, gl, layer="fabric")
    g.visible_shadow = False

if not C["screen"] or EXPLODED:
    pass
# interior props (visible through glass / door)
lamp_on = C["interior"] > 0 or EXPLODED
lampm = emit("#ffc27a", 14.0 if C["interior"] else 9.0, base="#fff0dc") if lamp_on else clay("#e7dccb", key="lampoff")
if not C["screen"]:
    rbox("counter", (-1.45, 0.05, 0.95, 1.35, 0.24, 1.12), M["wood"], bevel=0.03, seg=3, layer="fabric")
    rbox("countertop", (-1.5, 0.1, 0.9, 1.4, 1.12, 1.17), M["trim"], bevel=0.015, seg=2, layer="fabric")
    for zz in (1.62, 2.04):
        rbox(f"shelf{zz}", (-1.7, 0.35, 1.44, 1.64, zz, zz + 0.04), M["wood"], bevel=0.012, seg=2, layer="fabric")
    jar_cols = ["#d97757", "#e9c46a", "#7aa6a1", "#f0e6d6", "#c45a6a", "#9db48a"]
    k = 0
    for zz in (1.66, 2.08):
        for xx in [-1.55 + 0.27 * i for i in range(8)]:
            hgt = 0.14 + 0.07 * ((k * 7) % 3)
            cyl(f"jar{k}", (xx, 1.54, zz + hgt / 2), 0.07, hgt, clay(jar_cols[k % 6], rough=0.45), layer="fabric")
            k += 1
for i, xx in enumerate((-1.15, -0.3)):
    if not C["screen"] or EXPLODED:
        cyl(f"cord{i}", (xx, 0.9, 2.83), 0.006, 0.42, M["metal"], layer="light")
        sphere(f"lamp{i}", (xx, 0.9, 2.56), 0.12, lampm, layer="light")

# ---------------------------------------------------------------- exploded: blueprint shell
if EXPLODED:
    blue = clay("#3c6ee0", rough=0.4, key="blue")
    r = 0.022

    def frame_box(nm, b):
        x0, x1, y0, y1, z0, z1 = b
        for (a0, a1, b0, b1, c0, c1) in [
            (x0, x1, y0 - r, y0 + r, z0 - r, z0 + r), (x0, x1, y1 - r, y1 + r, z0 - r, z0 + r),
            (x0, x1, y0 - r, y0 + r, z1 - r, z1 + r), (x0, x1, y1 - r, y1 + r, z1 - r, z1 + r),
            (x0 - r, x0 + r, y0, y1, z0 - r, z0 + r), (x1 - r, x1 + r, y0, y1, z0 - r, z0 + r),
            (x0 - r, x0 + r, y0, y1, z1 - r, z1 + r), (x1 - r, x1 + r, y0, y1, z1 - r, z1 + r),
            (x0 - r, x0 + r, y0 - r, y0 + r, z0, z1), (x1 - r, x1 + r, y0 - r, y0 + r, z0, z1),
            (x0 - r, x0 + r, y1 - r, y1 + r, z0, z1), (x1 - r, x1 + r, y1 - r, y1 + r, z0, z1)]:
            rbox(nm, (a0 - r if a1 - a0 > 2 * r + 1e-3 else a0, a1 + r if a1 - a0 > 2 * r + 1e-3 else a1,
                      b0, b1, c0, c1), blue, bevel=0.01, seg=2, layer="plan")

    def frame_rect(nm, x0, x1, z0, z1, y):
        for (a0, a1, c0, c1) in [(x0 - r, x1 + r, z0 - r, z0 + r), (x0 - r, x1 + r, z1 - r, z1 + r),
                                 (x0 - r, x0 + r, z0, z1), (x1 - r, x1 + r, z0, z1)]:
            rbox(nm, (a0, a1, y - r, y + r, c0, c1), blue, bevel=0.01, seg=2, layer="plan")

    frame_box("wb", (X0, X1, Y0, Y1, Z0, ZT + 0.16))
    frame_rect("ww", WIN[0], WIN[1], WIN[2], WIN[3], Y0)
    frame_rect("wd", DOOR[0], DOOR[1], Z0, DOOR[3], Y0)
    frame_rect("ws", SB[0], SB[1], SB[4], SB[5], Y0)
    for gx in [X0 + i * 0.5 for i in range(1, 8)]:
        rbox("grid", (gx - 0.008, gx + 0.008, -1.25, 2.05, Z0, Z0 + 0.006), blue, bevel=0, layer="plan")
    LAYER["plan"].location = (-2.3, 3.2, -0.2)
    LAYER["light"].location = (2.4, -3.0, 0.45)
    # hide the solid pavement in the plan layer? keep it as a blue base
    # the fabric layer keeps body; lights layer floats in front

# ---------------------------------------------------------------- backdrop, world, lights
cyclorama(C["bg"], -0.9 if EXPLODED else 0.0)
world = bpy.data.worlds.new("w")
scene.world = world
try:
    world.use_nodes = True
except Exception:
    pass
bg = next(n for n in world.node_tree.nodes if n.type == "BACKGROUND")
bg.inputs["Color"].default_value = srgb(C["bg"])


def area(name, loc, target, power, size, color="#ffffff", size_y=None, shape="RECTANGLE"):
    ld = bpy.data.lights.new(name, "AREA")
    ld.energy = power
    ld.color = srgb(color)[:3]
    ld.shape = shape
    ld.size = size
    ld.size_y = size_y or size
    try:
        ld.use_shadow_jitter = True
    except Exception:
        pass
    ob = bpy.data.objects.new(name, ld)
    COL.objects.link(ob)
    ob.location = loc
    d = Vector(target) - Vector(loc)
    ob.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()
    return ob


def spot(name, loc, target, power, angle, blend, color, radius=0.2):
    ld = bpy.data.lights.new(name, "SPOT")
    ld.energy = power
    ld.color = srgb(color)[:3]
    ld.spot_size = radians(angle)
    ld.spot_blend = blend
    ld.shadow_soft_size = radius
    try:
        ld.use_shadow_jitter = True
    except Exception:
        pass
    ob = bpy.data.objects.new(name, ld)
    COL.objects.link(ob)
    ob.location = loc
    ob.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    return ob


look = C["look"]
wstr = 0.35
if look == "night":
    wstr = 0.55
    area("moon", (6, 4, 9), (0, 0, 1.5), 900, 6, "#7f97ff")
    area("fill", (-8, -10, 4), (0, 0, 1.5), 260, 8, "#9fb2ff")
    spot("pool", (-3.0, -6.5, 7.5), (-0.55, -0.2, 1.2), 9000, 24, 1.0, "#ffb25e", radius=0.6)
elif look == "dusk":
    wstr = 0.6
    area("key", (-7, -9, 8), (0, 0, 1.4), 1400, 7, "#c9d2ff")
    area("rim", (7, 5, 7), (0, 0, 1.6), 900, 5, "#8aa0ff")
    area("inside", (-0.6, 0.95, 2.98), (-0.6, 0.95, 0), 520, 2.6, "#ffad5c", size_y=0.9)
    spot("pool", (-3.0, -6.5, 7.5), (-0.4, -0.2, 1.2), 3500, 30, 1.0, "#ffb25e", radius=0.8)
elif look == "plum":
    wstr = 0.5
    area("key", (-7, -8, 7), (0, 0, 1.4), 3200, 6, "#fff4f8")
    area("fill", (8, -7, 3), (0, 0, 1.4), 700, 8, "#ffb3dc")
    area("rim", (5, 6, 7), (0, 0, 2.0), 2200, 4, "#ff6ec4")
elif look == "terracotta":
    wstr = 0.45
    area("key", (-7, -7, 8), (0, 0, 1.3), 5200, 3.5, "#fff1df")
    area("fill", (8, -8, 3), (0, 0, 1.4), 900, 9, "#ffd9c4")
    area("rim", (5, 6, 7), (0, 0, 2.0), 1600, 4, "#ffe2c7")
elif look == "xray":
    wstr = 0.75
    area("key", (-8, -6, 9), (0, 0, 1.4), 4200, 7, "#ffffff")
    area("fill", (8, -8, 3), (0, 0, 1.4), 1100, 9, "#f2f4ff")
    area("rim", (5, 8, 7), (0, 0, 2.0), 1400, 5, "#ffffff")
elif look == "night_open":
    wstr = 0.5
    area("moon", (6, 4, 9), (0, 0, 1.5), 700, 6, "#7f97ff")
    area("fill", (-8, -10, 4), (0, 0, 1.5), 300, 8, "#9fb2ff")
    area("inside", (-0.4, 0.95, 2.98), (-0.4, 0.95, 0), 900, 3.0, "#ffa552", size_y=1.0)
    spot("spill", (1.17, 1.4, 2.0), (0.8, -2.2, 0.0), 9000, 70, 0.5, "#ffa552", radius=0.3)
    area("doorglow", (1.17, 0.6, 1.3), (1.17, -2, 1.0), 180, 0.8, "#ffb466", size_y=2.0)
bg.inputs["Strength"].default_value = wstr
GLOW = {"night": (2600, "#4a6cff"), "dusk": (3000, "#6f86ff"), "plum": (2600, "#ff5fb8"),
        "terracotta": (2400, "#ffd2b0"), "xray": (1500, "#ffffff"), "night_open": (2000, "#5a74ff")}[look]
area("bgglow", (0.6, 8.0, 9.0), (0.6, 20.0, 1.0), GLOW[0] * 2.2, 14, GLOW[1], shape="DISK")

# ---------------------------------------------------------------- camera
cam_d = bpy.data.cameras.new("cam")
cam = bpy.data.objects.new("cam", cam_d)
COL.objects.link(cam)
scene.camera = cam
cam_d.lens = 80
cam_d.sensor_width = 36
cam_d.sensor_fit = "AUTO"
cam_d.clip_end = 300


def place_cam(target, az, el, dist, sx=0.0, sy=0.0, lens=80):
    t = Vector(target)
    a, e = radians(az), radians(el)
    pos = t + dist * Vector((-math.sin(a) * math.cos(e), -math.cos(a) * math.cos(e), math.sin(e)))
    cam.location = pos
    cam.rotation_euler = (t - pos).to_track_quat("-Z", "Y").to_euler()
    cam_d.shift_x, cam_d.shift_y, cam_d.lens = sx, sy, lens


if EXPLODED:
    if PORTRAIT:
        place_cam((0.0, 0.0, 1.5), 40, 12, 58, 0.0, 0.05)
    else:
        place_cam((0.1, 0.0, 1.6), 40, 11, 38, 0.03, 0.075)
else:
    if PORTRAIT:
        place_cam((0.15, 0.0, 1.55), 30, 6, 27, -0.04, 0.13)
    else:
        sx = {1: -0.21, 2: -0.21, 3: -0.21, 4: -0.21, 6: -0.21}[BEAT]
        place_cam((0.15, 0.0, 1.6), 30, 6, 25.5, sx, -0.02)

# ---------------------------------------------------------------- render settings
r = scene.render
try:
    r.engine = "BLENDER_EEVEE"
except TypeError as e:
    print("engine", e)
r.resolution_x, r.resolution_y, r.resolution_percentage = W, H, PCT
r.film_transparent = False
r.image_settings.file_format = "PNG"
r.image_settings.color_mode = "RGB"
r.image_settings.compression = 30
r.filepath = OUT
ee = scene.eevee
ee.taa_render_samples = SAMPLES
for attr, val in (("use_raytracing", True), ("use_fast_gi", True), ("fast_gi_method", "GLOBAL_ILLUMINATION"),
                  ("fast_gi_quality", 0.6), ("fast_gi_distance", 2.0), ("use_shadows", True),
                  ("shadow_ray_count", 3), ("shadow_step_count", 12), ("ray_tracing_method", "SCREEN")):
    try:
        setattr(ee, attr, val)
    except Exception as ex:
        print("eevee attr", attr, ex)
try:
    ee.ray_tracing_options.resolution_scale = "1"
except Exception:
    pass
vs = scene.view_settings
try:
    vs.view_transform = "AgX"
    vs.look = {"night": "AgX - Medium High Contrast", "night_open": "AgX - Medium High Contrast",
               "dusk": "AgX - Medium High Contrast", "plum": "AgX - Punchy",
               "terracotta": "AgX - Medium High Contrast", "xray": "AgX - Base Contrast"}[look]
except Exception as ex:
    print("view", ex)
vs.exposure = float(A.get("exp", {"night": 0.0, "night_open": 0.0, "dusk": 0.0, "plum": 0.0,
                                   "terracotta": 0.0, "xray": 0.0}[look]))

# compositor bloom
try:
    ng = bpy.data.node_groups.new("comp", "CompositorNodeTree")
    ng.interface.new_socket("Image", in_out="OUTPUT", socket_type="NodeSocketColor")
    rl = ng.nodes.new("CompositorNodeRLayers")
    gl_n = ng.nodes.new("CompositorNodeGlare")
    out = ng.nodes.new("NodeGroupOutput")
    gl_n.inputs["Type"].default_value = "Bloom"
    gl_n.inputs["Threshold"].default_value = 1.0
    gl_n.inputs["Strength"].default_value = 0.55
    gl_n.inputs["Size"].default_value = 0.6
    ng.links.new(rl.outputs["Image"], gl_n.inputs["Image"])
    ng.links.new(gl_n.outputs["Image"], out.inputs[0])
    scene.compositing_node_group = ng
    r.use_compositing = True
except Exception as ex:
    print("comp", ex)

if A.get("dbg"):
    dg_ = bpy.context.evaluated_depsgraph_get()
    for nm in ("door", "doorglass", "hinge", "doorframe"):
        o = bpy.data.objects[nm]
        oe = o.evaluated_get(dg_)
        print("DBG", nm, tuple(round(v, 3) for v in o.matrix_world.translation),
              [tuple(round(c, 2) for c in (o.matrix_world @ Vector(b))) for b in (oe.bound_box[0], oe.bound_box[6])],
              len(oe.data.vertices) if o.type == "MESH" else "")
    place_cam((1.17, 0, 1.3), 0, 0, 9, 0, 0, 80)
    for nm in A.get("hide", "").split(","):
        if nm and nm in bpy.data.objects:
            bpy.data.objects[nm].hide_render = True
t0 = time.time()
bpy.ops.render.render(write_still=True)
print(f"RENDERED beat={BEAT} {W}x{H}@{PCT}% in {time.time() - t0:.1f}s -> {OUT}")
