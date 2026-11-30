"""Matsuri street kit: every mesh the 3D street uses, built from code.

Run in Blender 5.x (built on 5.3):

    blender --background --python art/blender/build_street.py

or, inside a running Blender:

    p = "/abs/path/art/blender/build_street.py"
    exec(compile(open(p).read(), p, "exec"), {"__file__": p, "__name__": "__main__"})

It works in its own scene, `matsuri_kit`, and only ever deletes the collections
it made (`kit`, `kit_preview`), so other scenes in the open file are left alone.
Running it builds the kit and writes `art/blender/out/street.raw.glb`.
`scripts/optimize-street.mjs` turns that into `public/street/street.glb`.

Conventions (Blender axes; the glTF exporter turns Z-up into Y-up and keeps X):
- 1 unit = 1 m. Every kit object sits at the world origin with an identity
  transform, so scene code can use each node's geometry as is.
- Everything faces +X. A stall's counter front is at x = 0, its body runs to -X.
- Colours are vertex colours in the `Col` attribute (linear RGBA), no textures.
- Vertex colour ALPHA IS A MOTION WEIGHT, NOT OPACITY: 0 = rigid, 1 = moves most.
  people: height, 0 at the feet to 1 at the top of the head.
  noren_panel, prop_closed_shutter, omikuji_paper: 0 at the hang line, 1 at the hem.
  prop_masks: 0 at each peg, 1 at each chin (the board is 0).
  goldfish: 0 at the head, 1 at the tail tip.
  Everything else is 0.
- `yatai_base` carries empties (`anchor_*`) giving stall-local attach points.
"""

import math
import os

import bmesh
import bpy
from mathutils import Matrix, Vector

SCENE = "matsuri_kit"
KIT = "kit"
PREVIEW = "kit_preview"
HERE = os.path.dirname(os.path.abspath(globals().get("__file__", bpy.data.filepath or ".")))
RAW_GLB = os.path.join(HERE, "out", "street.raw.glb")

# --------------------------------------------------------------------------
# Palette (sRGB hex; written to the mesh as linear floats)
# --------------------------------------------------------------------------
PAL = {
    "wood_light": "#c99863",
    "wood": "#a26a3c",
    "wood_dark": "#6b4227",
    "wood_deep": "#4a2d1c",
    "counter": "#b98250",
    "paper": "#f2e7cc",
    "white": "#ffffff",
    "red": "#c23a2e",
    "red_dark": "#8e2a24",
    "vermilion": "#d9502a",
    "ink": "#221d22",
    "indigo": "#2f3b62",
    "indigo_light": "#4a5a8a",
    "teal": "#4c7a72",
    "mustard": "#d9a53f",
    "rose": "#c9787a",
    "cream": "#efe3c6",
    "skin": "#eac3a0",
    "hair": "#2a2024",
    "hair_brown": "#4a3328",
    "earth": "#8a6a4e",
    "earth_dark": "#82634a",
    "earth_light": "#917055",
    "stone": "#9a958b",
    "stone_dark": "#837e75",
    "stone_light": "#aaa59a",
    "roof": "#3b3e48",
    "roof_dark": "#2c2e36",
    "straw": "#d8bf7a",
    "gold": "#e0b04a",
    "water": "#5aa0bf",
    "tub": "#3f74b0",
    "orange": "#ec6a2a",
    "pastry": "#c9873e",
    "pastry_dark": "#8c5428",
    "custard": "#f0cf7a",
    "green": "#5f8a4a",
    "bamboo": "#9c9a5a",
    "bronze": "#5d5148",
    "ash": "#b9b2a6",
    "ember": "#ff7a2a",
}


def lin(hex_str):
    h = hex_str.lstrip("#")
    out = []
    for i in (0, 2, 4):
        c = int(h[i : i + 2], 16) / 255.0
        out.append(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4)
    return tuple(out)


COL = {k: lin(v) for k, v in PAL.items()}


def shade(name, f):
    """A palette colour scaled in linear space (f < 1 darker)."""
    r, g, b = COL[name]
    return (min(1.0, r * f), min(1.0, g * f), min(1.0, b * f))


def hash2(i, j):
    v = math.sin(i * 12.9898 + j * 78.233) * 43758.5453
    return v - math.floor(v)


# --------------------------------------------------------------------------
# Matrices
# --------------------------------------------------------------------------
def T(x=0.0, y=0.0, z=0.0):
    return Matrix.Translation((x, y, z))


def R(axis, deg):
    return Matrix.Rotation(math.radians(deg), 4, axis)


def S(x, y=None, z=None):
    y = x if y is None else y
    z = x if z is None else z
    return Matrix.Diagonal((x, y, z, 1.0))


# --------------------------------------------------------------------------
# Primitive builders: each returns a fresh closed bmesh around its own origin
# --------------------------------------------------------------------------
def box(sx, sy, sz, bevel=0.0):
    """Box centred on the origin. `bevel` chamfers every edge (one segment)."""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co = Vector((v.co.x * sx, v.co.y * sy, v.co.z * sz))
    if bevel > 0:
        bevel = min(bevel, sx * 0.45, sy * 0.45, sz * 0.45)
        bmesh.ops.bevel(
            bm,
            geom=list(bm.verts) + list(bm.edges),
            offset=bevel,
            offset_type="OFFSET",
            segments=1,
            profile=0.5,
            affect="EDGES",
            clamp_overlap=True,
        )
    return bm


def span_box(x0, x1, y0, y1, z0, z1, bevel=0.0):
    """Box from min/max corners (returned with a matrix to place it)."""
    bm = box(abs(x1 - x0), abs(y1 - y0), abs(z1 - z0), bevel)
    return bm, T((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2)


def cyl(r1, r2, h, seg=8):
    """Cylinder/cone standing on z = 0, axis +Z."""
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=seg, radius1=r1, radius2=r2, depth=h, matrix=T(0, 0, h / 2))
    return bm


def sphere(r, u=10, v=6):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=u, v_segments=v, radius=r)
    return bm


def lathe(profile, seg=12, sx=1.0, sy=1.0, cap_bottom=True, cap_top=True, phase=0.0):
    """Revolve [(radius, z), ...] (bottom to top) around +Z. Ellipse via sx/sy."""
    bm = bmesh.new()
    rings = []
    for r, z in profile:
        ring = []
        for i in range(seg):
            a = 2 * math.pi * (i + phase) / seg
            ring.append(bm.verts.new((math.cos(a) * r * sx, math.sin(a) * r * sy, z)))
        rings.append(ring)
    for k in range(len(rings) - 1):
        a, b = rings[k], rings[k + 1]
        for i in range(seg):
            j = (i + 1) % seg
            bm.faces.new((a[i], a[j], b[j], b[i]))
    if cap_bottom:
        bm.faces.new(list(reversed(rings[0])))
    if cap_top:
        bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm


def poly_prism(points_yz, thickness):
    """Extrude a polygon drawn in the YZ plane by `thickness` along X (centred)."""
    bm = bmesh.new()
    front = [bm.verts.new((thickness / 2, y, z)) for y, z in points_yz]
    back = [bm.verts.new((-thickness / 2, y, z)) for y, z in points_yz]
    n = len(points_yz)
    bm.faces.new(front)
    bm.faces.new(list(reversed(back)))
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((front[i], back[i], back[j], front[j]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm


def sheet(P, nu, nv, thickness, back=Vector((-1, 0, 0)), uv=False):
    """A closed thin slab from a parametric surface P(u, v), u, v in [0, 1].

    The front face points along -back (towards +X by default). Front UVs are
    (u, v); u runs along +Y as seen from +X and v runs bottom (0) to top (1)."""
    bm = bmesh.new()
    uvl = bm.loops.layers.uv.new("UVMap") if uv else None
    off = back.normalized() * thickness
    F = [[bm.verts.new(P(i / nu, j / nv)) for j in range(nv + 1)] for i in range(nu + 1)]
    B = [[bm.verts.new(P(i / nu, j / nv) + off) for j in range(nv + 1)] for i in range(nu + 1)]
    for i in range(nu):
        for j in range(nv):
            f = bm.faces.new((F[i][j], F[i + 1][j], F[i + 1][j + 1], F[i][j + 1]))
            if uvl:
                for loop, (a, b) in zip(f.loops, ((i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1))):
                    loop[uvl].uv = (a / nu, b / nv)
            bm.faces.new((B[i][j + 1], B[i + 1][j + 1], B[i + 1][j], B[i][j]))
    edge = []
    edge += [(F[i][0], F[i + 1][0], B[i + 1][0], B[i][0]) for i in range(nu)]
    edge += [(F[i + 1][nv], F[i][nv], B[i][nv], B[i + 1][nv]) for i in range(nu)]
    edge += [(F[0][j + 1], F[0][j], B[0][j], B[0][j + 1]) for j in range(nv)]
    edge += [(F[nu][j], F[nu][j + 1], B[nu][j + 1], B[nu][j]) for j in range(nv)]
    for quad in edge:
        bm.faces.new(quad)
    # Make the front face point along -back.
    bm.faces.ensure_lookup_table()
    probe = bm.faces[0]
    probe.normal_update()
    if probe.normal.dot(-back) < 0:
        for f in bm.faces:
            f.normal_flip()
    return bm


def fold_curve(n, width, amp, wavelength, phase=0.0):
    """Points across a hanging cloth with folds, integrated from the tangent
    angle (cloth skill, rule 1) so the folds stay even.
    Returns [(y, x_offset)] centred on y = 0, spanning exactly `width`."""
    pts = [(0.0, 0.0)]
    ds = width / n
    y = x = 0.0
    for i in range(n):
        s = (i + 0.5) * ds
        th = 2 * math.pi * s / wavelength + phase
        a = amp * (math.sin(th) + 0.16 * math.sin(2 * th + 0.8))
        y += ds * math.cos(a)
        x += ds * math.sin(a)
        pts.append((y, x))
    # Folds take up width; stretch the chord back to `width` so the cloth still
    # spans its opening (a toon kit cares more about coverage than arc length).
    k = width / pts[-1][0]
    return [(py * k - width / 2, px) for py, px in pts]


# --------------------------------------------------------------------------
# A mesh under construction
# --------------------------------------------------------------------------
class Part:
    """One kit mesh: a bmesh with a linear RGBA corner colour layer `Col`."""

    def __init__(self, name, uv=False):
        self.name = name
        self.bm = bmesh.new()
        self.col = self.bm.loops.layers.float_color.new("Col")
        self.uv = self.bm.loops.layers.uv.new("UVMap") if uv else None

    def add(self, src, color, matrix=None, smooth=False, alpha=0.0):
        """Copy `src` in. `color` is an RGB tuple or f(face_centre) -> RGB;
        `alpha` is a float or f(vertex_position) -> float."""
        if isinstance(src, tuple):  # (bm, matrix) from span_box
            src, m0 = src
            matrix = m0 if matrix is None else matrix @ m0
        matrix = matrix or Matrix()
        flip = matrix.determinant() < 0
        src_uv = src.loops.layers.uv.active
        vmap = {v: self.bm.verts.new(matrix @ v.co) for v in src.verts}
        for f in src.faces:
            loops = list(f.loops)
            if flip:
                loops.reverse()
            try:
                nf = self.bm.faces.new([vmap[l.vert] for l in loops])
            except ValueError:
                continue
            nf.smooth = smooth
            centre = matrix @ f.calc_center_median()
            rgb = color(centre) if callable(color) else color
            for ls, ld in zip(loops, nf.loops):
                a = alpha(ld.vert.co) if callable(alpha) else alpha
                ld[self.col] = (rgb[0], rgb[1], rgb[2], max(0.0, min(1.0, a)))
                if self.uv is not None and src_uv is not None:
                    ld[self.uv].uv = ls[src_uv].uv
        src.free()
        return self

    def set_alpha(self, fn):
        for f in self.bm.faces:
            for l in f.loops:
                c = l[self.col]
                l[self.col] = (c[0], c[1], c[2], max(0.0, min(1.0, fn(l.vert.co))))

    def build(self, collection, material):
        mesh = bpy.data.meshes.new(self.name)
        self.bm.normal_update()
        self.bm.to_mesh(mesh)
        self.bm.free()
        attr = mesh.color_attributes.get("Col")
        mesh.color_attributes.active_color = attr
        mesh.color_attributes.render_color_index = mesh.color_attributes.find("Col")
        mesh.materials.append(material)
        obj = bpy.data.objects.new(self.name, mesh)
        collection.objects.link(obj)
        return obj


# --------------------------------------------------------------------------
# Scene + material
# --------------------------------------------------------------------------
def kit_scene():
    """The scene to build in. Interactive: a `matsuri_kit` scene shown in the
    first window. Background (`blender -b`): the throwaway session's own scene.

    The kit scene must be the context scene when exporting; a temp_override
    that pairs one scene with another scene's view layer crashes Blender 5.3
    in depsgraph evaluation."""
    wm = bpy.context.window_manager
    if wm.windows:
        scene = bpy.data.scenes.get(SCENE) or bpy.data.scenes.new(SCENE)
        wm.windows[0].scene = scene
    else:
        # Headless run: start from an empty session so nothing else is exported.
        bpy.ops.wm.read_homefile(use_empty=True)
        scene = bpy.context.scene
        scene.name = SCENE
    for name in (KIT, PREVIEW):
        coll = bpy.data.collections.get(name)
        if coll is None:
            continue
        for obj in list(coll.all_objects):
            data = obj.data
            bpy.data.objects.remove(obj, do_unlink=True)
            if data is not None and data.users == 0 and isinstance(data, bpy.types.Mesh):
                bpy.data.meshes.remove(data)
        for child in list(coll.children):
            bpy.data.collections.remove(child)
        bpy.data.collections.remove(coll)
    for lamp in [l for l in bpy.data.lights if l.users == 0]:
        bpy.data.lights.remove(lamp)
    kit = bpy.data.collections.new(KIT)
    scene.collection.children.link(kit)
    return scene, kit


def kit_material():
    """Viewport/preview toon look: vertex colour x object tint x stepped light.

    Not exported (the GLB has no materials); the web scene brings its own."""
    mat = bpy.data.materials.get("kit_toon") or bpy.data.materials.new("kit_toon")
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    vc = nt.nodes.new("ShaderNodeVertexColor")
    vc.layer_name = "Col"
    info = nt.nodes.new("ShaderNodeObjectInfo")
    diff = nt.nodes.new("ShaderNodeBsdfDiffuse")
    to_rgb = nt.nodes.new("ShaderNodeShaderToRGB")
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.interpolation = "CONSTANT"
    els = ramp.color_ramp.elements
    els[0].position, els[0].color = 0.0, (0.34, 0.36, 0.5, 1)
    els[1].position, els[1].color = 0.06, (0.72, 0.68, 0.7, 1)
    hi = els.new(0.3)
    hi.color = (1.05, 0.98, 0.9, 1)
    tint = nt.nodes.new("ShaderNodeVectorMath")
    tint.operation = "MULTIPLY"
    lit = nt.nodes.new("ShaderNodeVectorMath")
    lit.operation = "MULTIPLY"
    glow = nt.nodes.new("ShaderNodeVectorMath")
    glow.operation = "SCALE"
    add = nt.nodes.new("ShaderNodeVectorMath")
    add.operation = "ADD"
    emit = nt.nodes.new("ShaderNodeEmission")
    L = nt.links.new
    L(diff.outputs[0], to_rgb.inputs[0])
    L(to_rgb.outputs["Color"], ramp.inputs["Fac"])
    L(vc.outputs["Color"], tint.inputs[0])
    L(info.outputs["Color"], tint.inputs[1])
    L(tint.outputs[0], lit.inputs[0])
    L(ramp.outputs["Color"], lit.inputs[1])
    L(tint.outputs[0], glow.inputs[0])
    L(info.outputs["Alpha"], glow.inputs["Scale"])
    L(lit.outputs[0], add.inputs[0])
    L(glow.outputs[0], add.inputs[1])
    L(add.outputs[0], emit.inputs["Color"])
    L(emit.outputs[0], out.inputs["Surface"])
    return mat


# --------------------------------------------------------------------------
# Stall
# --------------------------------------------------------------------------
STALL_HALF = 1.42  # post centres along Y
NOREN_Y = (-1.0, -0.335, 0.335, 1.0)
NOREN_W, NOREN_L = 0.62, 0.58
BEAM_Z = 2.44  # noren hang line
COUNTER_TOP = 1.0
CANOPY_FRONT = (0.5, 2.66)  # x, z of the canopy's front edge
CANOPY_BACK = (-2.05, 3.1)
ANCHORS = {
    "anchor_screen": (-0.4, 0.42, COUNTER_TOP),
    "anchor_prop": (-0.36, -0.78, COUNTER_TOP),
    "anchor_noren_0": (0.1, NOREN_Y[0], BEAM_Z),
    "anchor_noren_1": (0.1, NOREN_Y[1], BEAM_Z),
    "anchor_noren_2": (0.1, NOREN_Y[2], BEAM_Z),
    "anchor_noren_3": (0.1, NOREN_Y[3], BEAM_Z),
    "anchor_shutter": (0.16, 0.0, BEAM_Z),
    "anchor_lantern_0": (0.42, -1.52, 2.5),
    "anchor_lantern_1": (0.42, 1.52, 2.5),
    "anchor_sign": (-0.2, 0.0, 3.2),
}


def canopy_z(x):
    (x0, z0), (x1, z1) = CANOPY_FRONT, CANOPY_BACK
    return z0 + (x - x0) * (z1 - z0) / (x1 - x0)


def build_yatai():
    p = Part("yatai_base")
    wl, w, wd, wdeep = COL["wood_light"], COL["wood"], COL["wood_dark"], COL["wood_deep"]
    # Base frame (a cart chassis) and floor.
    p.add(span_box(-1.86, 0.06, -1.5, 1.5, 0.0, 0.1, 0.02), wdeep)
    # Counter body, front slats and top board.
    p.add(span_box(-0.72, -0.02, -1.36, 1.36, 0.1, 0.92, 0.015), w)
    for i in range(9):
        y = -1.24 + i * 0.31
        p.add(span_box(-0.03, 0.01, y - 0.11, y + 0.11, 0.14, 0.88, 0.012), wl if i % 2 == 0 else COL["counter"])
    p.add(span_box(-0.78, 0.09, -1.5, 1.5, 0.92, COUNTER_TOP, 0.02), COL["counter"])
    # Posts.
    for y in (-STALL_HALF, STALL_HALF):
        p.add(span_box(-0.07, 0.03, y - 0.05, y + 0.05, 0.1, canopy_z(-0.02) - 0.02, 0.012), wd)
        p.add(span_box(-1.84, -1.74, y - 0.05, y + 0.05, 0.1, canopy_z(-1.79) - 0.02, 0.012), wd)
        # Side rails and lower side panels.
        p.add(span_box(-1.8, -0.02, y - 0.035, y + 0.035, 2.44, 2.52, 0.01), wd)
        p.add(span_box(-1.78, -0.72, y - 0.025, y + 0.025, 0.1, 0.95, 0.01), w)
        # Rafter under the canopy.
        rafter, m = span_box(0, 2.45, -0.04, 0.04, -0.045, 0.045, 0.01)
        ang = math.degrees(math.atan2(CANOPY_BACK[1] - CANOPY_FRONT[1], CANOPY_FRONT[0] - CANOPY_BACK[0]))
        p.add(rafter, wd, T(CANOPY_BACK[0] + 0.02, y, CANOPY_BACK[1] - 0.06) @ R("Y", ang) @ m)
    # Back wall in planks.
    planks = 8
    for i in range(planks):
        y0 = -STALL_HALF + i * (2 * STALL_HALF / planks)
        y1 = y0 + 2 * STALL_HALF / planks
        p.add(span_box(-1.83, -1.78, y0 + 0.004, y1 - 0.004, 0.1, 2.6, 0.006), wd if i % 2 else shade("wood_dark", 1.18))
    # Back shelf with a few jars and boxes.
    p.add(span_box(-1.78, -1.5, -1.3, 1.3, 1.5, 1.54, 0.01), w)
    for y, h, col in ((-1.0, 0.2, "cream"), (-0.75, 0.15, "indigo_light"), (0.55, 0.22, "cream"), (0.85, 0.16, "teal")):
        p.add(cyl(0.065, 0.06, h, 8), COL[col], T(-1.64, y, 1.54))
    p.add(span_box(-1.72, -1.56, -0.2, 0.15, 1.54, 1.68, 0.01), COL["wood_light"])
    # Front beam the noren hang from.
    p.add(span_box(-0.05, 0.08, -1.5, 1.5, BEAM_Z, BEAM_Z + 0.1, 0.015), wd)
    # Striped canopy: one bevelled slat per stripe, tilted to the roof slope.
    stripes = 8
    width = 3.3
    run = math.hypot(CANOPY_FRONT[0] - CANOPY_BACK[0], CANOPY_FRONT[1] - CANOPY_BACK[1])
    ang = math.degrees(math.atan2(CANOPY_BACK[1] - CANOPY_FRONT[1], CANOPY_FRONT[0] - CANOPY_BACK[0]))
    mid = T((CANOPY_FRONT[0] + CANOPY_BACK[0]) / 2, 0, (CANOPY_FRONT[1] + CANOPY_BACK[1]) / 2 + 0.03)
    for i in range(stripes):
        y0 = -width / 2 + i * width / stripes
        col = COL["red"] if i % 2 == 0 else COL["cream"]
        p.add(box(run + 0.04, width / stripes - 0.004, 0.06, 0.012), col, mid @ R("Y", ang) @ T(0, y0 + width / stripes / 2, 0))
        # Scalloped valance under the front edge.
        sw = width / stripes
        pts = [(y0 + 0.002, 0.0)]
        for k in range(7):
            t = k / 6
            a = math.pi * t
            pts.append((y0 + 0.002 + (sw - 0.004) * t, -0.15 - 0.07 * math.sin(a)))
        pts.append((y0 + sw - 0.002, 0.0))
        p.add(poly_prism(pts, 0.018), col, T(CANOPY_FRONT[0] + 0.01, 0, CANOPY_FRONT[1] + 0.02))
    # Ridge cap at the back edge.
    p.add(span_box(CANOPY_BACK[0] - 0.05, CANOPY_BACK[0] + 0.12, -1.67, 1.67, CANOPY_BACK[1] - 0.02, CANOPY_BACK[1] + 0.1, 0.02), wdeep)
    # Signboard on the roof: a wooden frame with a blank cream face.
    sx, sz = ANCHORS["anchor_sign"][0], ANCHORS["anchor_sign"][2]
    p.add(span_box(sx - 0.07, sx - 0.01, -0.5, 0.5, sz - 0.26, sz + 0.26, 0.015), wdeep)
    p.add(span_box(sx - 0.02, sx, -0.43, 0.43, sz - 0.2, sz + 0.2, 0.004), COL["paper"])
    for y in (-0.36, 0.36):
        p.add(span_box(sx - 0.06, sx - 0.02, y - 0.025, y + 0.025, canopy_z(sx) - 0.05, sz - 0.24), wdeep)
    obj = p.build(KIT_COLL, MAT)
    for name, loc in ANCHORS.items():
        e = bpy.data.objects.new(name, None)
        e.empty_display_type = "PLAIN_AXES"
        e.empty_display_size = 0.15
        e.location = loc
        e.parent = obj
        KIT_COLL.objects.link(e)
    return obj


def build_noren():
    p = Part("noren_panel", uv=True)
    curve = fold_curve(10, NOREN_W, 0.32, NOREN_W / 1.5, 0.6)

    def P(u, v):
        y, dx = curve[round(u * 10)]
        return Vector((dx * (0.35 + 0.65 * (1 - v)), y, -NOREN_L * (1 - v)))

    p.add(sheet(P, 10, 6, 0.012, uv=True), COL["white"], alpha=lambda co: -co.z / NOREN_L)
    # Sleeve the panel hangs by, and a heavier bottom hem.
    p.add(span_box(-0.03, 0.03, -NOREN_W / 2, NOREN_W / 2, -0.07, 0.0, 0.012), COL["white"], alpha=0.0)
    obj = p.build(KIT_COLL, MAT)
    return obj


def build_screen():
    p = Part("screen_slot", uv=True)
    bm = bmesh.new()
    uvl = bm.loops.layers.uv.new("UVMap")
    vs = [bm.verts.new(c) for c in ((0, -0.5, 0), (0, 0.5, 0), (0, 0.5, 0.6), (0, -0.5, 0.6))]
    f = bm.faces.new(vs)
    for loop, uv in zip(f.loops, ((0, 0), (1, 0), (1, 1), (0, 1))):
        loop[uvl].uv = uv
    # White, so a video map multiplied by vertex colour shows unchanged.
    p.add(bm, COL["white"])
    return p.build(KIT_COLL, MAT)


# --------------------------------------------------------------------------
# Stall props (origin at their base centre, on the counter)
# --------------------------------------------------------------------------
def build_sweets():
    p = Part("prop_sweets")
    p.add(span_box(-0.26, 0.26, -0.36, 0.36, 0.0, 0.08, 0.015), COL["wood"])
    p.add(span_box(-0.26, -0.02, -0.36, 0.36, 0.08, 0.2, 0.015), COL["wood"])
    p.add(span_box(-0.24, 0.24, -0.34, 0.34, 0.08, 0.085), COL["paper"])
    p.add(span_box(-0.24, -0.04, -0.34, 0.34, 0.2, 0.205), COL["paper"])
    # Back board with a little roof, like a sweets display case.
    p.add(span_box(-0.29, -0.25, -0.38, 0.38, 0.0, 0.48, 0.012), COL["wood_dark"])
    p.add(span_box(-0.33, -0.12, -0.42, 0.42, 0.48, 0.52, 0.012), COL["red"])

    def pastry(x, y, z, fill):
        prof = [(0.054, 0.0), (0.062, 0.014), (0.062, 0.036), (0.054, 0.05)]
        p.add(lathe(prof, 10, cap_bottom=True, cap_top=True), COL["pastry"], T(x, y, z), smooth=True)
        p.add(cyl(0.038, 0.034, 0.007, 10), fill, T(x, y, z + 0.049), smooth=True)

    for i, y in enumerate((-0.24, -0.08, 0.08, 0.24)):
        pastry(0.13, y, 0.085, COL["pastry_dark"] if i % 2 else COL["custard"])
        pastry(-0.13, y * 0.875, 0.205, COL["custard"] if i % 2 else COL["pastry_dark"])
    # A stack of paper bags.
    p.add(span_box(0.02, 0.2, 0.26, 0.36, 0.085, 0.11, 0.005), COL["cream"])
    return p.build(KIT_COLL, MAT)


def build_games():
    p = Part("prop_games")
    ty = -0.12
    rim = [(0.26, 0.0), (0.3, 0.16), (0.32, 0.17), (0.32, 0.18), (0.29, 0.18), (0.27, 0.03)]
    p.add(lathe(rim, 18, cap_bottom=True, cap_top=False), COL["tub"], T(0, ty, 0), smooth=False)
    p.add(cyl(0.285, 0.285, 0.005, 18), COL["water"], T(0, ty, 0.125))
    # Paper scoop (poi) resting on the rim.
    p.add(cyl(0.04, 0.04, 0.008, 8), COL["paper"], T(0.2, ty + 0.2, 0.175) @ R("Y", 8))
    p.add(span_box(0.24, 0.36, -0.006, 0.006, -0.004, 0.004), COL["red"], T(0, ty + 0.2, 0.177))
    # Prize shelf: three steps of small wrapped prizes.
    sy = 0.46
    for k in range(3):
        x0 = 0.18 - k * 0.12
        p.add(span_box(x0 - 0.12, x0, sy - 0.13, sy + 0.13, 0.0, 0.1 + k * 0.12, 0.01), COL["wood_light"])
        for j, col in enumerate(("rose", "mustard", "indigo_light", "teal")[k : k + 2]):
            yy = sy - 0.05 + j * 0.1
            if (k + j) % 2:
                p.add(sphere(0.035, 8, 5), COL[col], T(x0 - 0.06, yy, 0.1 + k * 0.12 + 0.035), smooth=True)
            else:
                p.add(box(0.06, 0.06, 0.07, 0.008), COL[col], T(x0 - 0.06, yy, 0.1 + k * 0.12 + 0.035))
    return p.build(KIT_COLL, MAT)


OMIKUJI_STRINGS = (0.42, 0.72)


def build_omikuji():
    p = Part("prop_omikuji")
    for y in (-0.46, 0.46):
        p.add(span_box(-0.03, 0.03, y - 0.03, y + 0.03, 0.0, 0.86, 0.01), COL["wood"])
        p.add(span_box(-0.12, 0.12, y - 0.04, y + 0.04, 0.0, 0.04, 0.01), COL["wood_dark"])
    p.add(span_box(-0.04, 0.04, -0.54, 0.54, 0.86, 0.91, 0.012), COL["wood_dark"])
    for z in OMIKUJI_STRINGS:
        p.add(cyl(0.006, 0.006, 0.92, 6), COL["red"], T(0, -0.46, z) @ R("X", -90))
    # Hexagonal omikuji box.
    p.add(cyl(0.07, 0.07, 0.24, 6), COL["wood_light"], T(0.17, 0.3, 0.0))
    p.add(cyl(0.072, 0.072, 0.03, 6), COL["red"], T(0.17, 0.3, 0.19))
    return p.build(KIT_COLL, MAT)


def build_ball_target():
    p = Part("prop_ball")
    # Easel legs.
    for y in (-0.4, 0.4):
        p.add(span_box(-0.24, -0.18, y - 0.025, y + 0.025, 0.0, 0.92, 0.008), COL["wood_dark"])
    p.add(span_box(-0.2, -0.16, -0.46, 0.46, 0.1, 0.9, 0.015), COL["wood"])
    # Concentric target rings facing +X.
    rings = ((0.36, "red"), (0.28, "cream"), (0.2, "red"), (0.12, "cream"), (0.05, "red"))
    for k, (r, col) in enumerate(rings):
        p.add(cyl(r, r, 0.012, 20), COL[col], T(-0.16 + k * 0.004, 0, 0.5) @ R("Y", 90))
    # Two spare balls at its foot.
    _BALL_CENTRES[:] = [Vector((0.1, y, 0.07)) for y in (-0.2, 0.05)]
    for y in (-0.2, 0.05):
        p.add(ball_mesh(0.07), volley_colour, T(0.1, y, 0.07), smooth=True)
    return p.build(KIT_COLL, MAT)


MASKS = (
    # y, z (peg), kind, colour
    (-0.36, 0.78, "fox", "white"),
    (0.0, 0.78, "round", "red"),
    (0.36, 0.78, "cat", "mustard"),
    (-0.36, 0.43, "round", "indigo_light"),
    (0.0, 0.43, "fox", "white"),
    (0.36, 0.43, "round", "teal"),
)


def build_masks():
    p = Part("prop_masks")
    p.add(span_box(-0.24, -0.2, -0.56, 0.56, 0.05, 0.92, 0.012), COL["wood_light"])
    p.add(span_box(-0.26, -0.2, -0.6, 0.6, 0.88, 0.95, 0.012), COL["wood_dark"])
    for y in (-0.52, 0.52):
        p.add(span_box(-0.3, -0.16, y - 0.035, y + 0.035, 0.0, 0.92, 0.01), COL["wood_dark"])
    for y, z, kind, col in MASKS:
        top = z
        h = 0.26

        def weight(co, top=top, h=h):
            return (top - co.z) / h

        cz = z - 0.13
        p.add(cyl(0.008, 0.008, 0.05, 6), COL["wood_deep"], T(-0.2, y, top - 0.012) @ R("Y", 90), alpha=0.0)
        face = sphere(0.1, 10, 6)
        for v in face.verts:
            v.co.x = max(v.co.x, -0.0) * 0.45
        p.add(face, COL[col], T(-0.19, y, cz) @ S(1, 1, 1.15), smooth=True, alpha=weight)
        if kind in ("fox", "cat"):
            ear_col = COL["red"] if kind == "fox" else shade(col, 0.7)
            for s in (-1, 1):
                ear = cyl(0.04 if kind == "fox" else 0.045, 0.0, 0.08 if kind == "fox" else 0.06, 4)
                p.add(ear, ear_col, T(-0.17, y + s * 0.06, cz + 0.08) @ R("X", -s * 20) @ S(0.5, 1, 1), alpha=weight)
        if kind == "fox":
            p.add(cyl(0.035, 0.0, 0.08, 5), COL[col], T(-0.16, y, cz - 0.03) @ R("Y", 90), alpha=weight)
            for s in (-1, 1):
                p.add(box(0.01, 0.05, 0.012), COL["red"], T(-0.145, y + s * 0.045, cz + 0.01) @ R("X", s * 25), alpha=weight)
        else:
            for s in (-1, 1):
                p.add(sphere(0.016, 6, 4), shade(col, 0.5), T(-0.15, y + s * 0.035, cz + 0.015), smooth=True, alpha=weight)
    return p.build(KIT_COLL, MAT)


SHUTTER_W, SHUTTER_L = 3.08, 2.38


def build_shutter():
    p = Part("prop_closed_shutter", uv=True)
    n = 28
    curve = fold_curve(n, SHUTTER_W, 0.75, 0.5, 0.3)

    def colour(c):
        return COL["cream"] if -0.42 < c.z < -0.24 else COL["indigo"]

    def P(u, v):
        y, dx = curve[round(u * n)]
        return Vector((dx * (0.5 + 0.5 * (1 - v)), y, -SHUTTER_L * (1 - v)))

    p.add(sheet(P, n, 12, 0.014, uv=True), colour, alpha=lambda co: -co.z / SHUTTER_L)
    # Side curtains wrap back along the stall so it reads closed from the street angle.
    depth = 2.0
    side = fold_curve(10, depth, 0.6, 0.5, 1.1)
    for sgn in (-1, 1):

        def Q(u, v, sgn=sgn):
            x, dy = side[round(u * 10)]
            return Vector((-(x + depth / 2), sgn * (SHUTTER_W / 2 + 0.03 + abs(dy) * 0.6), -SHUTTER_L * (1 - v)))

        p.add(sheet(Q, 10, 6, 0.014, back=Vector((0, -sgn, 0))), colour, alpha=lambda co: -co.z / SHUTTER_L)
    # Rod at the top and a weighted hem roll at the bottom.
    p.add(cyl(0.035, 0.035, SHUTTER_W + 0.2, 8), COL["bamboo"], T(0, -SHUTTER_W / 2 - 0.1, 0.02) @ R("X", -90), smooth=True)
    p.add(cyl(0.02, 0.02, SHUTTER_W, 6), shade("indigo", 0.75), T(0.01, -SHUTTER_W / 2, -SHUTTER_L) @ R("X", -90), smooth=True, alpha=1.0)
    return p.build(KIT_COLL, MAT)


# --------------------------------------------------------------------------
# Street pieces
# --------------------------------------------------------------------------
def build_torii():
    p = Part("torii")
    verm, ink = COL["vermilion"], COL["ink"]
    for y in (-2.1, 2.1):
        p.add(cyl(0.2, 0.17, 4.45, 12), verm, T(0, y, 0), smooth=True)
        p.add(cyl(0.24, 0.23, 0.45, 12), ink, T(0, y, 0), smooth=True)
    # Nuki (tie beam) through the pillars.
    p.add(span_box(-0.1, 0.1, -2.6, 2.6, 3.55, 3.79, 0.03), verm)
    # Gakuzuka (central strut).
    p.add(span_box(-0.09, 0.09, -0.16, 0.16, 3.79, 4.35, 0.02), verm)
    # Shimaki (lower lintel).
    p.add(span_box(-0.17, 0.17, -2.95, 2.95, 4.35, 4.6, 0.03), verm)
    # Kasagi (top lintel) with upturned ends: one slab per segment.
    segs = 14
    L = 6.8
    for i in range(segs):
        y0 = -L / 2 + i * L / segs
        y1 = y0 + L / segs
        lift = lambda y: 0.28 * (abs(y) / (L / 2)) ** 2.4
        ym = (y0 + y1) / 2
        ang = math.degrees(math.atan2(lift(y1) - lift(y0), y1 - y0))
        bm = box(0.48, (y1 - y0) / math.cos(math.radians(ang)) + 0.01, 0.2, 0.03)
        p.add(bm, ink, T(0, ym, 4.72 + lift(ym)) @ R("X", ang))
        bm = box(0.4, (y1 - y0) / math.cos(math.radians(ang)) + 0.01, 0.1, 0.02)
        p.add(bm, verm, T(0, ym, 4.6 + lift(ym)) @ R("X", ang))
    return p.build(KIT_COLL, MAT)


def build_shrine():
    p = Part("shrine")
    wd, w, wl = COL["wood_dark"], COL["wood"], COL["wood_light"]
    # Stone plinth, origin at the centre of its footprint.
    p.add(span_box(-2.3, 2.3, -2.4, 2.4, 0.0, 0.3, 0.04), COL["stone"])
    # Raised floor on short posts.
    for x in (-1.6, 0.0, 1.0):
        for y in (-1.8, 0.0, 1.8):
            p.add(span_box(x - 0.07, x + 0.07, y - 0.07, y + 0.07, 0.3, 0.85, 0.01), wd)
    p.add(span_box(-1.75, 1.25, -1.95, 1.95, 0.85, 0.97, 0.02), w)
    # Steps up the front (+X).
    for k in range(5):
        x0 = 1.25 + (4 - k) * 0.2
        p.add(span_box(1.25, x0 + 0.2, -0.85, 0.85, 0.3 + k * 0.134 - 0.13, 0.3 + (k + 1) * 0.134, 0.012), wl)
    for y in (-0.9, 0.9):
        p.add(span_box(1.2, 2.3, y - 0.05, y + 0.05, 0.3, 0.97, 0.01), wd)
    # Hall walls: cream panels between dark posts.
    p.add(span_box(-1.55, 0.95, -1.7, 1.7, 0.97, 2.6), COL["paper"])
    for x in (-1.55, 0.95):
        for y in (-1.7, -0.55, 0.55, 1.7):
            p.add(span_box(x - 0.07, x + 0.07, y - 0.07, y + 0.07, 0.97, 2.75, 0.012), wd)
    for x0, x1 in ((-1.62, 1.02),):
        for z in (0.97, 2.5):
            p.add(span_box(x0, x1, -1.77, 1.77, z, z + 0.1, 0.012), wd)
    # Front doors: lattice of dark bars over the cream wall.
    for y in (-0.9, -0.3, 0.3, 0.9):
        p.add(span_box(0.95, 0.99, y - 0.02, y + 0.02, 1.07, 2.5), wd)
    for z in (1.5, 2.0):
        p.add(span_box(0.95, 0.99, -1.1, 1.1, z - 0.02, z + 0.02), wd)
    # Veranda posts carrying the long front roof.
    for y in (-1.25, 1.25):
        p.add(span_box(2.0, 2.12, y - 0.06, y + 0.06, 0.3, 2.45, 0.012), wd)
    p.add(span_box(1.98, 2.14, -1.45, 1.45, 2.38, 2.5, 0.012), wd)
    # Nagare roof: short back slope, long front slope over the steps.
    ridge_x, ridge_z = -0.35, 3.75
    for (x_end, z_end) in ((2.65, 2.4), (-2.25, 2.9)):
        run = math.hypot(x_end - ridge_x, z_end - ridge_z)
        ang = math.degrees(math.atan2(ridge_z - z_end, x_end - ridge_x))
        mx, mz = (x_end + ridge_x) / 2, (z_end + ridge_z) / 2
        p.add(box(run + 0.1, 4.5, 0.14, 0.04), COL["roof"], T(mx, 0, mz) @ R("Y", ang))
        p.add(box(run + 0.1, 4.52, 0.05, 0.02), COL["wood_dark"], T(mx, 0, mz - 0.08) @ R("Y", ang))
    # Gable ends.
    for y in (-1.72, 1.72):
        pts = [(-1.6, 2.6), (1.0, 2.6), (ridge_x, ridge_z - 0.1)]
        bm = poly_prism([(x, z) for x, z in pts], 0.06)
        p.add(bm, wd, T(0, y, 0) @ R("Z", -90))
    # Ridge, crossed chigi and katsuogi logs.
    p.add(span_box(ridge_x - 0.14, ridge_x + 0.14, -2.3, 2.3, ridge_z - 0.02, ridge_z + 0.16, 0.03), COL["roof_dark"])
    for y in (-2.15, 2.15):
        for s in (-1, 1):
            p.add(box(0.08, 0.05, 0.75, 0.01), COL["roof_dark"], T(ridge_x + s * 0.14, y, ridge_z + 0.3) @ R("Y", s * 28))
    for y in (-1.1, 0.0, 1.1):
        p.add(cyl(0.07, 0.07, 0.5, 8), COL["gold"], T(ridge_x - 0.25, y, ridge_z + 0.24) @ R("Y", 90), smooth=True)
    # Shimenawa rope with shide papers across the front beam.
    for i in range(8):
        y0 = -1.3 + i * 2.6 / 8
        y1 = y0 + 2.6 / 8
        sag = lambda y: 0.12 * (1 - (y / 1.3) ** 2)
        ym = (y0 + y1) / 2
        ang = math.degrees(math.atan2(-(sag(y1) - sag(y0)), y1 - y0))
        p.add(cyl(0.075, 0.075, 2.6 / 8 + 0.02, 8), COL["straw"], T(2.24, y0 - 0.01, 2.28 - sag(y0)) @ R("X", ang) @ R("X", -90), smooth=True)
    zig = [(0.0, 0.0), (0.05, 0.0), (0.05, -0.08), (0.08, -0.08), (0.08, -0.18), (0.03, -0.18), (0.03, -0.1), (0.0, -0.1)]
    for y in (-0.7, 0.0, 0.7):
        top = 2.22 - 0.12 * (1 - (y / 1.3) ** 2)
        p.add(poly_prism([(y + a - 0.04, top + b) for a, b in zig], 0.01), COL["white"], T(2.32, 0, 0))
    # Offering box and bell rope.
    p.add(span_box(1.05, 1.5, -0.45, 0.45, 0.97, 1.42, 0.02), wd)
    for k in range(5):
        y = -0.32 + k * 0.16
        p.add(span_box(1.1, 1.45, y - 0.025, y + 0.025, 1.42, 1.45), wl)
    p.add(sphere(0.12, 10, 6), COL["gold"], T(1.85, 0, 2.18), smooth=True)
    for k in range(10):
        p.add(cyl(0.03, 0.03, 0.12, 6), COL["red"] if k % 2 else COL["white"], T(1.85, 0, 0.88 + k * 0.12), smooth=True)
    return p.build(KIT_COLL, MAT)


def build_lantern():
    p = Part("lantern")
    # Hook and wire loop: the origin is the hanging point.
    p.add(cyl(0.008, 0.008, 0.035, 6), COL["ink"], T(0, 0, -0.035))
    p.add(cyl(0.085, 0.09, 0.04, 14), COL["ink"], T(0, 0, -0.075), smooth=True)
    body = []
    n = 13
    top, bot = -0.075, -0.41
    for k in range(n + 1):
        t = k / n
        z = bot + (top - bot) * t
        r = 0.085 + 0.065 * math.sin(math.pi * t) ** 0.7
        r *= 1.0 if k % 2 == 0 else 0.975
        body.append((r, z))
    step = (top - bot) / n

    def ribs(c):
        return shade("paper", 0.88) if int((c.z - bot) / step) % 2 else COL["paper"]

    p.add(lathe(body, 16, cap_bottom=False, cap_top=False), ribs, smooth=True)
    p.add(cyl(0.09, 0.085, 0.04, 14), COL["ink"], T(0, 0, -0.45), smooth=True)
    return p.build(KIT_COLL, MAT)


def build_ground():
    p = Part("ground_tile")
    n = 8
    bm = bmesh.new()
    bmesh.ops.create_grid(bm, x_segments=n, y_segments=n, size=2.0)
    # Jitter the inner vertices so the colour patches read as packed earth,
    # not a checkerboard; the border stays straight so tiles meet cleanly.
    for v in bm.verts:
        if abs(abs(v.co.x) - 2) > 1e-4 and abs(abs(v.co.y) - 2) > 1e-4:
            v.co.x += (hash2(v.co.x * 7.1, v.co.y * 3.3) - 0.5) * 0.3
            v.co.y += (hash2(v.co.y * 5.7, v.co.x * 9.1) - 0.5) * 0.3
    bmesh.ops.triangulate(bm, faces=bm.faces, quad_method="SHORT_EDGE")

    def mottle(c):
        h = hash2(c.x * 3.7 + 0.3, c.y * 2.9 + 0.7)
        return COL["earth_dark"] if h < 0.18 else (COL["earth_light"] if h > 0.85 else COL["earth"])

    p.add(bm, mottle)
    # Kerb stones along the -X edge (the stall side when placed like a stall).
    y = -2.0
    k = 0
    while y < 2.0 - 1e-6:
        length = min(0.38 + 0.3 * hash2(k, 3), 2.0 - y)
        col = ("stone", "stone_dark", "stone_light")[k % 3]
        p.add(span_box(-2.0, -1.66, y + 0.012, y + length - 0.012, -0.04, 0.06, 0.025), COL[col])
        y += length
        k += 1
    return p.build(KIT_COLL, MAT)


def build_bg_stall():
    p = Part("bg_stall_silhouette")
    p.add(span_box(-1.4, 0.0, -1.35, 1.35, 0.0, 1.0), COL["wood_deep"])
    for y in (-1.3, 1.3):
        p.add(span_box(-0.06, 0.0, y - 0.05, y + 0.05, 1.0, 2.4), COL["wood_deep"])
    bm = poly_prism([(0.45, 2.4), (-1.6, 2.85), (-1.6, 2.95), (0.45, 2.5)], 2.9)
    p.add(bm, COL["red_dark"], R("Z", -90))
    p.add(span_box(0.0, 0.02, -1.25, 1.25, 1.9, 2.4), shade("indigo", 1.2))
    return p.build(KIT_COLL, MAT)


# --------------------------------------------------------------------------
# Life props
# --------------------------------------------------------------------------
PEOPLE = {
    # name: height, robe, obi, hair, style, extra
    "person_a": (1.62, "indigo", "mustard", "hair", "bun", None),
    "person_b": (1.74, "teal", "wood_deep", "hair", "short", None),
    "person_c": (1.16, "rose", "cream", "hair_brown", "bun", "fan"),
    "person_d": (1.6, "cream", "red", "hair_brown", "long", "purse"),
}


def build_person(name):
    H, robe, obi, hair, style, extra = PEOPLE[name]
    p = Part(name)
    kid = H < 1.3
    s = H / 1.66 * (1.06 if kid else 1.0)  # body scale
    hs = 1.2 if kid else 1.0  # head scale
    head_r = 0.112 * hs * (H / 1.66 if not kid else 0.82)
    skin = COL["skin"]
    rc = COL[robe]
    # Geta and feet.
    for y in (-0.07, 0.07):
        p.add(span_box(-0.08 * s, 0.11 * s, y * s - 0.04 * s, y * s + 0.04 * s, 0.0, 0.03 * s), COL["wood_light"])
        p.add(span_box(-0.04 * s, 0.1 * s, y * s - 0.03 * s, y * s + 0.03 * s, 0.03 * s, 0.065 * s), skin)
    # Robe: an A-line yukata, elliptical (wider across the shoulders).
    shoulder = 1.38 * s
    prof = [(0.13, 0.05), (0.14, 0.3), (0.152, 0.6), (0.165, 0.86), (0.15, 1.0), (0.165, 1.2), (0.17, 1.32), (0.125, 1.39), (0.06, 1.43)]
    prof = [(r * s, z * s) for r, z in prof]
    p.add(lathe(prof, 12, sx=0.8, sy=1.12), rc, smooth=True)
    # Obi and its bow at the back (-X).
    p.add(lathe([(0.158 * s, 0.94 * s), (0.162 * s, 1.0 * s), (0.163 * s, 1.08 * s)], 12, sx=0.84, sy=1.14), COL[obi], smooth=True)
    if style == "short":
        p.add(box(0.05 * s, 0.14 * s, 0.07 * s, 0.01), COL[obi], T(-0.14 * s, 0, 1.0 * s))
    else:
        for y in (-1, 1):
            p.add(box(0.06 * s, 0.13 * s, 0.11 * s, 0.015), COL[obi], T(-0.15 * s, y * 0.075 * s, 1.03 * s) @ R("X", y * 12))
        p.add(box(0.07 * s, 0.06 * s, 0.07 * s, 0.01), shade(obi, 0.8), T(-0.16 * s, 0, 1.03 * s))
    # Crossed collar (left over right) in a pale under-layer.
    for sgn, depth in ((1, 0.0), (-1, 0.004)):
        p.add(box(0.01, 0.022 * s, 0.17 * s), shade(robe, 0.55), T(0.134 * s + depth, sgn * 0.035 * s, 1.31 * s) @ R("X", -sgn * 22))
    # Wide sleeves hanging from the shoulders.
    for y in (-1, 1):
        p.add(box(0.22 * s, 0.075 * s, 0.34 * s, 0.025 * s), shade(robe, 0.9), T(0.0, y * 0.215 * s, 1.15 * s) @ R("X", y * 6))
        p.add(sphere(0.034 * s, 6, 4), skin, T(0.06 * s, y * 0.2 * s, 0.93 * s), smooth=True)
    # Neck, head, hair.
    p.add(cyl(0.042 * s, 0.04 * s, 0.12 * s, 8), skin, T(0, 0, shoulder))
    head_z = shoulder + 0.1 * s + head_r * 0.95
    p.add(sphere(head_r, 10, 7), skin, T(0.0, 0, head_z) @ S(1, 0.92, 1.05), smooth=True)
    cap = sphere(head_r * 1.08, 10, 7)
    face = [v for v in cap.verts if v.co.x > 0.25 * head_r and v.co.z < 0.35 * head_r]
    bmesh.ops.delete(cap, geom=face, context="VERTS")
    p.add(cap, COL[hair], T(-0.008, 0, head_z + 0.006) @ S(1, 0.93, 1.05), smooth=True)
    if style == "bun":
        p.add(sphere(head_r * 0.48, 8, 6), COL[hair], T(-head_r * 0.75, 0, head_z + head_r * 0.75), smooth=True)
        p.add(cyl(0.006, 0.006, 0.14 * hs, 5), COL["red"], T(-head_r * 0.78, -0.07 * hs, head_z + head_r * 0.8) @ R("X", -90))
    elif style == "long":
        p.add(box(0.05 * s, head_r * 1.7, 0.28 * s, 0.02), COL[hair], T(-head_r * 0.85, 0, head_z - 0.12 * s))
    # Hand props.
    if extra == "fan":
        p.add(cyl(0.075, 0.075, 0.01, 10), COL["paper"], T(0.12 * s, 0.25 * s, 1.1 * s) @ R("Y", 90), smooth=False)
        p.add(cyl(0.008, 0.008, 0.16 * s, 5), COL["wood_light"], T(0.07 * s, 0.22 * s, 0.93 * s) @ R("Y", 35))
    elif extra == "purse":
        p.add(sphere(0.06, 8, 5), COL["indigo_light"], T(0.09 * s, -0.22 * s, 0.84 * s) @ S(1, 1, 1.2), smooth=True)
    top = max(v.co.z for v in p.bm.verts)
    p.set_alpha(lambda co: co.z / top)
    return p.build(KIT_COLL, MAT)


def build_goldfish():
    p = Part("goldfish")
    L = 0.035
    tail = 0.075

    def w(co):
        return (L - co.x) / (L + tail)

    body = sphere(1.0, 8, 6)
    p.add(body, COL["orange"], S(L, 0.012, 0.017), smooth=True, alpha=w)
    fin = poly_prism([(0.0, 0.0), (-tail * 0.75, -0.022), (-tail * 0.55, 0.0), (-tail * 0.75, 0.022)], 0.003)
    p.add(fin, shade("orange", 1.15), T(-L + tail * 0.25, 0, 0) @ R("Z", -90), alpha=w)
    return p.build(KIT_COLL, MAT)


def build_omikuji_paper():
    p = Part("omikuji_paper")
    L = 0.12
    W = 0.022

    def P(u, v):
        z = -L * (1 - v)
        folds = 0.006 * math.sin((1 - v) * math.pi * 3)
        return Vector((folds, (u - 0.5) * W, z))

    p.add(sheet(P, 1, 6, 0.0015), COL["paper"], alpha=lambda co: -co.z / L)
    # The knot around the string.
    p.add(box(0.01, W * 1.25, 0.018, 0.002), shade("paper", 0.9), T(0, 0, -0.004), alpha=0.0)
    return p.build(KIT_COLL, MAT)


def ball_mesh(r):
    return sphere(r, 12, 8)


def volley_colour(c):
    # Panels by dominant axis read as a volleyball from any side.
    return (COL["mustard"], COL["indigo_light"], COL["cream"])[hash_axis(c)]


_BALL_CENTRES = []


def hash_axis(c):
    # Relative to the nearest registered ball centre, else the origin.
    centre = min(_BALL_CENTRES, key=lambda o: (c - o).length) if _BALL_CENTRES else Vector()
    d = c - centre
    ax = max(range(3), key=lambda i: abs(d[i]))
    return ax


def build_ball():
    p = Part("ball")
    _BALL_CENTRES[:] = [Vector()]
    p.add(ball_mesh(0.1), volley_colour, smooth=True)
    return p.build(KIT_COLL, MAT)


def build_incense():
    p = Part("incense")
    p.add(cyl(0.16, 0.13, 0.08, 6), COL["stone_dark"])
    p.add(cyl(0.1, 0.1, 0.4, 6), COL["stone"], T(0, 0, 0.08))
    bowl = [(0.12, 0.48), (0.2, 0.52), (0.22, 0.62), (0.2, 0.63)]
    p.add(lathe(bowl, 12), COL["bronze"], smooth=True)
    p.add(cyl(0.195, 0.195, 0.01, 12), COL["ash"], T(0, 0, 0.6))
    for i, (x, y, tilt) in enumerate(((0.0, 0.0, 0), (0.05, 0.04, 8), (-0.04, 0.05, -10))):
        m = T(x, y, 0.6) @ R("X", tilt)
        p.add(box(0.007, 0.007, 0.2), COL["green"], m @ T(0, 0, 0.1))
        p.add(box(0.009, 0.009, 0.015), COL["ember"], m @ T(0, 0, 0.2))
    return p.build(KIT_COLL, MAT)


# --------------------------------------------------------------------------
# Build, preview, export
# --------------------------------------------------------------------------
KIT_COLL = None
MAT = None


def build_kit():
    global KIT_COLL, MAT
    scene, KIT_COLL = kit_scene()
    MAT = kit_material()
    _BALL_CENTRES.clear()
    builders = [
        build_yatai, build_noren, build_screen,
        build_sweets, build_games, build_omikuji, build_ball_target, build_masks, build_shutter,
        build_torii, build_shrine, build_lantern, build_ground, build_bg_stall,
        lambda: build_person("person_a"), lambda: build_person("person_b"),
        lambda: build_person("person_c"), lambda: build_person("person_d"),
        build_goldfish, build_omikuji_paper, build_ball, build_incense,
    ]
    objs = [b() for b in builders]
    return scene, objs


def triangle_report():
    rows = []
    coll = bpy.data.collections[KIT]
    for o in coll.objects:
        if o.type != "MESH":
            continue
        tris = sum(len(p.vertices) - 2 for p in o.data.polygons)
        rows.append((o.name, tris))
    return rows


def export_raw(path=RAW_GLB):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    scene = bpy.data.scenes[SCENE]
    kit = bpy.data.collections[KIT]
    prev = bpy.data.collections.get(PREVIEW)
    layer = scene.view_layers[0]
    if prev is not None:
        layer.layer_collection.children[PREVIEW].exclude = True
    layer.layer_collection.children[KIT].exclude = False
    for o in scene.objects:
        o.select_set(False)
    for o in kit.objects:
        o.hide_set(False)
        o.select_set(True)
    wm = bpy.context.window_manager
    override = {"window": wm.windows[0], "scene": scene} if wm.windows else {}
    with bpy.context.temp_override(**override):
        bpy.ops.export_scene.gltf(
            filepath=path,
            export_format="GLB",
            use_selection=True,
            use_active_scene=True,
            export_apply=True,
            export_materials="NONE",
            export_vertex_color="ACTIVE",
            export_all_vertex_colors=False,
            export_texcoords=True,
            export_normals=True,
            export_cameras=False,
            export_lights=False,
            export_animations=False,
            export_yup=True,
            export_extras=False,
        )
    return path


def remove_preview():
    coll = bpy.data.collections.get(PREVIEW)
    if coll is None:
        return
    for obj in list(coll.all_objects):
        data = obj.data
        bpy.data.objects.remove(obj, do_unlink=True)
        if isinstance(data, bpy.types.Mesh) and data.users == 0:
            bpy.data.meshes.remove(data)
        elif isinstance(data, (bpy.types.Light, bpy.types.Camera)) and data.users == 0:
            (bpy.data.lights if isinstance(data, bpy.types.Light) else bpy.data.cameras).remove(data)
    bpy.data.collections.remove(coll)


def build_preview():
    """Temporary review staging (never exported): a short street with three
    stalls a side, lanterns on wires, people, a torii and the shrine, lit for
    night, with a low camera at eye height. Kit meshes are shared, not copied."""
    remove_preview()
    scene = bpy.data.scenes[SCENE]
    prev = bpy.data.collections.new(PREVIEW)
    scene.collection.children.link(prev)
    scene.view_layers[0].layer_collection.children[KIT].exclude = True

    def inst(name, loc, rot=0.0, tint=(1, 1, 1), glow=0.0, label=None):
        o = bpy.data.objects[name].copy()
        o.name = label or f"pv_{name}"
        o.location = loc
        o.rotation_euler = (0, 0, math.radians(rot))
        o.color = (*tint, glow)
        prev.objects.link(o)
        return o

    def at(stall, local):
        return stall.matrix_world @ Vector(local)

    # Ground.
    for y in range(-4, 32, 4):
        inst("ground_tile", (-1, y, 0), 0)
        inst("ground_tile", (1, y, 0), 180)
        inst("ground_tile", (-5, y, 0), 0)
        inst("ground_tile", (5, y, 0), 180)
    stalls = [
        # side, slot, noren tint, prop, screen
        ("L", 0, "indigo", "prop_sweets", True),
        ("R", 0, "teal", "prop_games", True),
        ("L", 1, "red", "prop_omikuji", True),
        ("R", 1, "mustard", "prop_ball", True),
        ("L", 2, "rose", "prop_masks", False),
        ("R", 2, None, "prop_closed_shutter", False),
    ]
    for side, slot, noren, prop, screen in stalls:
        x, rot = (-3.0, 0.0) if side == "L" else (3.0, 180.0)
        y = 6 + slot * 4.6 + (2.3 if side == "R" else 0.0)
        st = inst("yatai_base", (x, y, 0), rot, label=f"pv_stall_{prop}")
        bpy.context.view_layer.update()
        a = {k: Vector(v) for k, v in ANCHORS.items()}
        if prop == "prop_closed_shutter":
            inst(prop, at(st, a["anchor_shutter"]), rot)
        else:
            inst(prop, at(st, a["anchor_prop"] if screen else a["anchor_screen"] + Vector((0, -0.3, 0))), rot)
            for i in range(4):
                inst("noren_panel", at(st, a[f"anchor_noren_{i}"]), rot, tint=COL[noren])
        if screen:
            inst("screen_slot", at(st, a["anchor_screen"]), rot, tint=(0.55, 0.75, 1.0), glow=2.5)
        for i in range(2):
            inst("lantern", at(st, a[f"anchor_lantern_{i}"]), rot, tint=COL["red"] if i else (1, 1, 1), glow=2.2)
        light = bpy.data.lights.new(f"pv_light_{prop}", "POINT")
        light.energy, light.color, light.shadow_soft_size = 120, (1.0, 0.62, 0.32), 0.4
        lo = bpy.data.objects.new(light.name, light)
        lo.location = at(st, (0.9, 0, 2.2))
        prev.objects.link(lo)
        if prop == "prop_games":
            # Goldfish swim in the tub: centre (0, -0.12), water at 0.125 above the prop origin.
            for k, (dx, dy, r) in enumerate(((0.08, -0.05, 30), (-0.1, 0.06, 200), (0.02, 0.14, 120), (-0.05, -0.15, 300))):
                inst("goldfish", at(st, a["anchor_prop"] + Vector((dx, -0.12 + dy, 0.105))), rot + r, label=f"pv_goldfish_{k}")
        if prop == "prop_omikuji":
            for k in range(9):
                zz = OMIKUJI_STRINGS[k % 2]
                yy = -0.4 + k * 0.1
                inst("omikuji_paper", at(st, a["anchor_prop"] + Vector((0.0, yy, zz))), rot + (k * 37) % 40 - 20, label=f"pv_paper_{k}")
        if prop == "prop_ball":
            inst("ball", at(st, (1.1, 0.2, 1.7)), rot)
    # Lantern wires along both sides of the street.
    for x in (-2.15, 2.15):
        bm = cyl(0.008, 0.008, 22, 4)
        wire = Part(f"pv_wire_{x}")
        wire.add(bm, COL["ink"], T(x, 2, 3.45) @ R("X", -90))
        wire.build(prev, MAT)
        for k in range(18):
            y = 2.6 + k * 1.15
            red = k % 3 != 1
            inst("lantern", (x, y, 3.45), 0, tint=COL["red"] if red else (1, 1, 1), glow=2.2, label=f"pv_wire_lantern_{x}_{k}")
    # People strolling, clear of the centreline.
    crowd = [
        ("person_a", (-1.7, 5.2), 80), ("person_c", (-1.55, 5.75), 95), ("person_b", (1.9, 9.0), -100),
        ("person_d", (-1.9, 12.4), 10), ("person_b", (2.0, 13.6), 200), ("person_a", (1.6, 17.0), 260),
        ("person_d", (-1.5, 18.2), 175), ("person_c", (1.2, 4.6), 160),
    ]
    for k, (name, (x, y), r) in enumerate(crowd):
        inst(name, (x, y, 0), r, label=f"pv_{name}_{k}")
    # Background stalls behind the street stalls, the torii and the shrine.
    for k in range(4):
        inst("bg_stall_silhouette", (-7.0, 4 + k * 4.5, 0), 0, label=f"pv_bg_L{k}")
        inst("bg_stall_silhouette", (7.0, 6 + k * 4.5, 0), 180, label=f"pv_bg_R{k}")
    inst("torii", (0, 21.5, 0), -90)
    inst("shrine", (0, 27.5, 0), -90)
    inst("incense", (0, 24.2, 0), -90)
    for x in (-2.6, 2.6):
        inst("lantern", (x, 21.5, 3.9), 0, tint=(1, 1, 1), glow=2.5, label=f"pv_torii_lantern_{x}")
    # Night: indigo world, a cool moon and warm stall light.
    world = bpy.data.worlds.get("pv_night") or bpy.data.worlds.new("pv_night")
    world.use_nodes = True
    bg = next(n for n in world.node_tree.nodes if n.type == "BACKGROUND")
    bg.inputs[0].default_value = (0.018, 0.022, 0.07, 1)
    bg.inputs[1].default_value = 1.0
    scene.world = world
    moon = bpy.data.lights.new("pv_moon", "SUN")
    moon.energy, moon.color = 0.6, (0.6, 0.7, 1.0)
    mo = bpy.data.objects.new("pv_moon", moon)
    mo.rotation_euler = (math.radians(50), 0, math.radians(200))
    prev.objects.link(mo)
    for y in (22.5, 26.0):
        light = bpy.data.lights.new(f"pv_light_shrine_{y}", "POINT")
        light.energy, light.color = 200, (1.0, 0.65, 0.35)
        lo = bpy.data.objects.new(light.name, light)
        lo.location = (0, y, 3.0)
        prev.objects.link(lo)
    # Showcase row (y = -40) for close-ups of single pieces.
    show = [
        "yatai_base", "noren_panel", "screen_slot", "prop_sweets", "prop_games", "prop_omikuji",
        "prop_ball", "prop_masks", "prop_closed_shutter", "lantern", "person_a", "person_b",
        "person_c", "person_d", "goldfish", "omikuji_paper", "ball", "incense", "bg_stall_silhouette",
        "ground_tile", "torii", "shrine",
    ]
    x = 0.0
    for name in show:
        o = inst(name, (x, -40, 0), 0, label=f"show_{name}")
        x += max(2.0, o.dimensions.y + 1.5)
    light = bpy.data.lights.new("pv_show_key", "SUN")
    light.energy, light.color = 2.0, (1.0, 0.85, 0.7)
    lo = bpy.data.objects.new("pv_show_key", light)
    lo.rotation_euler = (math.radians(55), 0, math.radians(70))
    lo.hide_render = True  # switch on only for showcase close-ups
    prev.objects.link(lo)
    cam_data = bpy.data.cameras.new("pv_camera")
    cam_data.lens = 22
    cam = bpy.data.objects.new("pv_camera", cam_data)
    cam.location = (0, -1.5, 1.6)
    cam.rotation_euler = (math.radians(86), 0, 0)
    prev.objects.link(cam)
    scene.camera = cam
    scene.render.resolution_x, scene.render.resolution_y = 1280, 720
    for engine in ("BLENDER_EEVEE", "BLENDER_EEVEE_NEXT"):
        try:
            scene.render.engine = engine
            break
        except TypeError:
            continue
    try:
        scene.view_settings.view_transform = "Standard"
    except TypeError:
        pass
    scene.render.use_freestyle = True
    scene.render.line_thickness_mode = "ABSOLUTE"
    scene.render.line_thickness = 1.1
    return prev


def main():
    remove_preview()
    build_kit()
    path = export_raw()
    total = sum(t for _, t in triangle_report())
    print(f"exported {path} ({total} tris)")


if __name__ == "__main__":
    main()
