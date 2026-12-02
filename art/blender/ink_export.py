"""Export the torii path and the plaza for the real-time ink spike (art/realtime/ink/).

    Blender -b art/blender/out/torii/torii.blend --python art/blender/ink_export.py -- [out=<dir>]

Writes to art/realtime/ink/data/ (git-ignored except data.json, see the spike report):
  world.glb   merged, decimated meshes, no materials: terrain (a coarse remesh of the hill near
              the walk and the plaza), stairs, plaza (paving, walls, sando, lanterns, fence, pond
              edge, props), stalls (bodies), noren (with an atlas UV), glow (lit lantern papers)
  torii.glb   the tunnel variant and the big first gate, split vermilion / black (two primitives)
  noren.png   the five noren in their own dye with their names, one band each
  data.json   instances (torii, trees), the camphor, the pond outline, brush polylines (torii
              beams and pillars, stair nosings, stall eaves and ridges, the fence rail), cameras
Three.js coordinates throughout: Y up, (x, y, z) = Blender (x, z, -y), no offset.
"""

import json
import math
import os
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build_torii as BT  # noqa: E402

A = BT.A
OUT = A.get("out", os.path.join(BT.REPO, "art", "realtime", "ink", "data"))
P = BT.P


def Y(v):
    return [round(float(v[0]), 3), round(float(v[2]), 3), round(float(-v[1]), 3)]


def base(name):
    return name.rsplit(".", 1)[0] if name[-4:-3] == "." and name[-3:].isdigit() else name


def merged(name, objs, ratio=1.0, keep_uv=False):
    """One new object: the evaluated meshes of objs in world space, joined, optionally decimated."""
    dg = bpy.context.evaluated_depsgraph_get()
    bm = bmesh.new()
    for o in objs:
        me = bpy.data.meshes.new_from_object(o.evaluated_get(dg))
        me.transform(o.matrix_world)
        if not keep_uv:
            while me.uv_layers:
                me.uv_layers.remove(me.uv_layers[0])
        bm.from_mesh(me)
        bpy.data.meshes.remove(me)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    me.materials.clear()
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    if ratio < 1.0:
        m = ob.modifiers.new("dec", "DECIMATE")
        m.ratio = ratio
    return ob


def tris(o):
    dg = bpy.context.evaluated_depsgraph_get()
    me = o.evaluated_get(dg).to_mesh()
    me.calc_loop_triangles()
    n = len(me.loop_triangles)
    o.evaluated_get(dg).to_mesh_clear()
    return n


def export(path, objs, materials=False):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", use_selection=True, export_apply=True,
                              export_texcoords=True, export_normals=True,
                              export_materials="EXPORT" if materials else "NONE", export_image_format="NONE",
                              export_yup=True, export_extras=False, export_cameras=False, export_lights=False)


def terrain_mesh():
    """A 2.5 m remesh of the hill around the walk (s < 80 m) and the plaza."""
    T = P.TOP
    step = 2.5
    xs = np.concatenate([P.x, [P.C.x - 60, P.C.x + 60]])
    ys = np.concatenate([P.y, [P.C.y - 60, P.C.y + 60]])
    x0, x1, y0, y1 = xs.min() - 50, xs.max() + 50, -40.0, ys.max() + 30
    nx, ny = int((x1 - x0) / step) + 1, int((y1 - y0) / step) + 1
    gx, gy = np.meshgrid(np.linspace(x0, x1, nx), np.linspace(y0, y1, ny))
    Z = BT.ground_height(gx.ravel(), gy.ravel()).reshape(gx.shape)
    verts = np.stack([gx.ravel(), gy.ravel(), Z.ravel() - 0.05], 1)
    idx = np.arange(nx * ny).reshape(ny, nx)
    faces = np.stack([idx[:-1, :-1].ravel(), idx[:-1, 1:].ravel(), idx[1:, 1:].ravel(), idx[1:, :-1].ravel()], 1)
    me = bpy.data.meshes.new("terrain_ink")
    me.from_pydata(verts.tolist(), [], faces.tolist())
    me.polygons.foreach_set("use_smooth", [True] * len(faces))
    me.update()
    ob = bpy.data.objects.new("terrain", me)
    bpy.context.scene.collection.objects.link(ob)
    return ob


def noren(projects):
    """The five noren into one object, the 'bake'-style band UVs into noren.png (dye + ink names)."""
    objs = sorted([o for o in bpy.data.objects if o.type == "MESH" and base(o.name).endswith("_noren")],
                  key=lambda o: o.name)
    W, band, gap = 1024, 280, 12
    H = 2048
    img = np.zeros((H, W, 4), np.float32)
    img[..., 3] = 1
    dg = bpy.context.evaluated_depsgraph_get()
    bm = bmesh.new()
    for i, o in enumerate(objs):
        k = int(base(o.name).split("_")[1])
        pj = projects[k]
        dye = np.array([int(pj["dye"][j:j + 2], 16) / 255 for j in (1, 3, 5)], np.float32)
        ink = np.array([int(pj["ink"][j:j + 2], 16) / 255 for j in (1, 3, 5)], np.float32)
        mim = bpy.data.images.load(os.path.join(BT.MASKS, f"noren_{k}.png"))
        mw, mh = mim.size
        m = np.array(mim.pixels[:], np.float32).reshape(mh, mw, 4)[..., 0]
        bpy.data.images.remove(mim)
        ys = np.linspace(0, mh - 1, band).astype(int)
        xs = np.linspace(0, mw - 1, W).astype(int)
        mm = m[ys][:, xs]
        y0 = gap + i * (band + gap)
        img[y0:y0 + band, :, :3] = dye * (1 - mm[..., None]) + ink * mm[..., None]
        me = bpy.data.meshes.new_from_object(o.evaluated_get(dg))
        me.transform(o.matrix_world)
        uv = me.uv_layers[0].data
        for l in uv:
            u, v = l.uv
            l.uv = (u, (y0 + min(max(v, 0.0), 1.0) * band) / H)
        while len(me.uv_layers) > 1:
            me.uv_layers.remove(me.uv_layers[1])
        bm.from_mesh(me)
        bpy.data.meshes.remove(me)
    me = bpy.data.meshes.new("noren")
    bm.to_mesh(me)
    bm.free()
    me.materials.clear()
    # a stand-in material that reads the UV: the glTF exporter only writes UV sets a material uses
    nm = bpy.data.materials.new("noren_atlas")
    g = BT.G(nm)
    tx = g.n("ShaderNodeTexImage")
    g.link(g.n("ShaderNodeUVMap", uv_map=me.uv_layers[0].name).outputs["UV"], tx.inputs["Vector"])
    g.out(g.bsdf(color=tx.outputs["Color"]))
    me.materials.append(nm)
    ob = bpy.data.objects.new("noren", me)
    bpy.context.scene.collection.objects.link(ob)
    dm = ob.modifiers.new("dec", "DECIMATE")      # the folds survive at a quarter of the faces
    dm.ratio = float(A.get("noren", "0.25"))
    im = bpy.data.images.new("noren_atlas", W, H, alpha=False)
    im.pixels.foreach_set(img.ravel())
    im.filepath_raw = os.path.join(OUT, "noren.png")
    im.file_format = "PNG"
    im.save()
    return ob


def lines_torii(o, out):
    """Brush polylines for one torii instance: kasagi (with its sori), nuki and both pillars."""
    bb = [Vector(c) for c in o.bound_box]
    x0, x1 = min(v.x for v in bb), max(v.x for v in bb)
    top = max(v.z for v in bb)
    M = o.matrix_world
    half = (x1 - x0) / 2 - 0.5 if o.data.name != "torii_gate" else 1.72
    out.append(dict(k="kasagi", w=1.0, p=[Y(M @ Vector(p)) for p in
                    ((x0, 0, top - 0.04), (x0 * 0.5, 0, top - 0.12), (0, 0, top - 0.14), (x1 * 0.5, 0, top - 0.12), (x1, 0, top - 0.04))]))
    zn = top * 0.74
    out.append(dict(k="nuki", w=0.6, p=[Y(M @ Vector(p)) for p in ((-half - 0.28, 0, zn), (half + 0.28, 0, zn))]))
    for sx in (-1, 1):
        out.append(dict(k="pillar", w=0.75, p=[Y(M @ Vector(p)) for p in ((sx * half, 0, 0.05), (sx * half * 0.985, 0, zn + 0.3))]))


def main():
    os.makedirs(OUT, exist_ok=True)
    sc = bpy.context.scene
    projects = BT.read_projects()
    T = P.TOP
    # ---------------------------------------------------------------- meshes
    objs = {o.name: o for o in bpy.data.objects}
    plaza_parts = ("plaza_paving", "plaza_wall", "sando", "slot_pads", "pond_edge", "stepping_stones", "benches",
                   "garden_benches", "chozubachi", "bamboo", "crates", "baskets", "stand_signs", "pot", "lanterns",
                   "plaza_lanterns", "slot_lanterns", "fence", "camphor_kerb", "bench_cloth", "pond_basin",
                   "lantern_court", "camphor_moss", "garden_moss", "moss_beds")
    plaza = [o for o in bpy.data.objects if o.type == "MESH" and base(o.name) in plaza_parts]
    stalls = [o for o in bpy.data.objects if o.type == "MESH" and base(o.name).startswith("stall_")
              and not base(o.name).endswith(("_noren", "_sign"))]
    glow = [o for o in bpy.data.objects if o.type == "MESH" and base(o.name) in ("lantern_glow", "chochin")]
    made = [terrain_mesh(),
            merged("stairs", [objs["stairs"]], float(A.get("stairs", "0.35"))),
            merged("plaza", plaza, float(A.get("plaza", "0.3"))),
            merged("stalls", stalls, float(A.get("stalls", "0.22"))),
            merged("glow", glow, 0.5),
            noren(projects)]
    export(os.path.join(OUT, "world.glb"), made, materials=True)
    stats = {o.name: tris(o) for o in made}
    # torii: the variant used in the short climb and the big gate (vermilion and black primitives)
    tv = objs["torii_a"]
    gate = objs["torii_gate"]
    cv = bpy.data.objects.new("torii_v", tv.data)
    cg = bpy.data.objects.new("torii_gate_m", gate.data)
    for c in (cv, cg):
        sc.collection.objects.link(c)
    export(os.path.join(OUT, "torii.glb"), [cv, cg], materials=True)
    # ---------------------------------------------------------------- instances and lines
    lines = []
    tor = []
    for o in bpy.data.objects:
        if o.type != "MESH" or not any(c.name == "torii" for c in o.users_collection) or o.location.z < -100:
            continue
        loc = o.matrix_world.translation
        if o.data.name != "torii_gate":
            # the short climb only: the tunnel's first ~70 m
            sd = np.hypot(P.x - loc.x, P.y - loc.y)
            s = float(P.ss[np.argmin(sd)])
            if s > 70:
                continue
        q = (Matrix(((1, 0, 0), (0, 0, 1), (0, -1, 0))) @ o.matrix_world.to_3x3()).to_quaternion()
        sca = o.matrix_world.to_scale()
        tor.append(dict(gate=o.data.name == "torii_gate", p=Y(loc), q=[round(q.x, 6), round(q.y, 6), round(q.z, 6), round(q.w, 6)],
                        s=[round(sca.x, 4), round(sca.z, 4), round(sca.y, 4)]))
        lines_torii(o, lines)
    # stair nosings
    for (s0, n, z0) in P.flights:
        for i in range(n):
            sf = s0 + i * BT.T_TREAD
            top = z0 + (i + 1) * BT.R_RISE
            lines.append(dict(k="step", w=0.5, p=[Y(P.point(sf - 0.01, top + 0.005, -BT.WALK)), Y(P.point(sf - 0.01, top + 0.005, BT.WALK))]))
    # stall eaves, verges and ridges
    for sl in BT.plaza_slots(projects):
        if sl["project"] is None:
            continue
        fr = P.plaza_frame(sl["a"], sl["b"], sl["yaw"], T)
        W, D, zb = 3.6, 2.4, 2.52
        rise = 0.82 + 0.1 * D / 2.4
        zr = zb + 0.19 + rise
        over = BT.STALL_OVER
        ye, ze, wr = D / 2 + over, zb + 0.19 - over * rise / (D / 2), W + 0.95
        P_ = lambda x, y, z: Y(fr @ Vector((x, y, z)))
        lines.append(dict(k="ridge", w=1.0, p=[P_(-wr / 2 - 0.05, 0, zr + 0.2), P_(wr / 2 + 0.05, 0, zr + 0.2)]))
        for sy in (-1, 1):
            lines.append(dict(k="eave", w=0.9, p=[P_(-wr / 2, sy * ye, ze), P_(0, sy * ye, ze - 0.04), P_(wr / 2, sy * ye, ze)]))
        for sx in (-1, 1):
            lines.append(dict(k="verge", w=0.7, p=[P_(sx * wr / 2, -ye, ze), P_(sx * wr / 2, 0, zr + 0.12), P_(sx * wr / 2, ye, ze)]))
    # the fence rail, all round but the entrance
    hw, hd, zf = BT.PW / 2 + 0.3, BT.PD / 2 + 0.3, T + 0.05 + BT.FENCE_H
    rail = [(-BT.ENTRANCE_HALF, -hd), (-hw, -hd), (-hw, hd), (hw, hd), (hw, -hd), (BT.ENTRANCE_HALF, -hd)]
    lines.append(dict(k="fence", w=0.55, p=[Y(P.plaza(a, b, zf)) for a, b in rail]))
    # trees near the walk and the plaza
    trees = []
    for o in bpy.data.objects:
        b = base(o.name)
        if o.type != "MESH" or b not in ("fir", "broadleaf", "dapple", "understorey", "plaza_small_tree", "ring_tree"):
            continue
        loc = o.matrix_world.translation
        dpath = np.hypot(P.x - loc.x, P.y - loc.y)
        s = float(P.ss[np.argmin(dpath)])
        near_walk = dpath.min() < 38 and s < 85
        near_plaza = (Vector((loc.x, loc.y, 0)) - Vector((P.C.x, P.C.y, 0))).length < 60
        if not (near_walk or near_plaza):
            continue
        d = o.dimensions
        trees.append([*Y(loc), round(d.z, 2), round(max(d.x, d.y) / 2, 2), 0 if b == "fir" else 1])
    cam = objs.get("camphor")
    camphor = dict(p=Y(cam.matrix_world.translation), h=round(cam.dimensions.z, 2), r=round(max(cam.dimensions.x, cam.dimensions.y) / 2, 2)) if cam else None
    pond = dict(c=Y(P.plaza(0, BT.POND_B, T + BT.POND_SURF)), outline=[Y(P.plaza(a, b, T + BT.POND_SURF)) for a, b in BT.pond_ring(64, -0.04)])
    # cameras (three.js lookAt pairs) and the scene's sun
    cams = {}
    for name, (loc, tgt) in {"foot": (P.point(-3.4, 1.6, 0.0), P.point(BT.GATE_S, 3.0, 0.0)),
                             "climb": (P.point(19.0, float(P.zr(19.0)) + 1.55, 0.0), P.point(31.0, float(P.zr(31.0)) + 1.5, 0.0)),
                             "land": BT.cam04("land"), "port": BT.cam04("port")}.items():
        cams[name] = dict(p=Y(loc), t=Y(tgt))
    cams["foot"]["hfov"], cams["foot"]["vfov"] = math.degrees(2 * math.atan(18 / 25)), math.degrees(2 * math.atan(12 / 24))
    cams["land"]["hfov"] = math.degrees(2 * math.atan(18 / BT.CAM04_LENS[0]))
    cams["port"]["vfov"] = math.degrees(2 * math.atan(12 / BT.CAM04_LENS[1]))
    el, az = math.radians(BT.SUN_EL), math.radians(BT.SUN_AZ)
    sun = Y((math.sin(az) * math.cos(el), math.cos(az) * math.cos(el), math.sin(el)))
    data = dict(version=1, top=round(T, 3), plazaCentre=Y(P.plaza(0, 0, T)), torii=tor, trees=trees, camphor=camphor,
                pond=pond, lines=lines, cameras=cams, sun=sun,
                noren=[dict(name=p["name"], dye=p["dye"], ink=p["ink"]) for p in projects], stats=stats)
    json.dump(data, open(os.path.join(OUT, "data.json"), "w"), separators=(",", ":"))
    print("INK", json.dumps(dict(stats=stats, torii=len(tor), trees=len(trees), lines=len(lines))))


main()
