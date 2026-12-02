"""The real-time plaza prototype's assets (spec §8g, two-layer plaza), from the SAME scene as the
Cycles hand-off frame (build_torii.py, shot 04). Headless only, one process per mode:

    Blender -b --python art/blender/plaza_rt.py -- --mode plate [layouts=desktop,mobile dpr=1 samples=0]
    Blender -b --python art/blender/plaza_rt.py -- --mode bake  [size=4096 samples=48]

Outputs go to art/realtime/plaza/build/ (git-ignored):

- plate: layer 1. A Cycles render of everything that is NOT a stall, from the hand-off camera with
  overscan (so the pan has picture to move into). The stalls stay in the scene for shadows, bounce
  and contact darkening; they are only invisible to camera rays, so the plate shows the paving and
  the forest behind them. Next to it, a depth grid (ray distances from the same camera, uint16 log)
  that the page turns into the proxy mesh the plate is projected onto: a small pan keeps parallax.
  plate.<layout>.png, depth.<layout>.bin and camera.json.
- bake: layer 2. The stalls (bodies, noren, the sign, the chochin) get one shared UV atlas and a
  Cycles COMBINED bake (same sun, same sky, same scene; glossy seen from the hand-off camera), saved
  through the same AgX view as the stills, so a texel is the pixel Cycles would show. Then a GLB of
  those meshes (positions + the atlas UV only), recentred on the plaza.
"""

import json
import math
import os
import struct
import sys
import time
from math import radians

import bpy
import numpy as np
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build_torii as BT  # noqa: E402  (its dispatch only runs as __main__)

A = BT.A
MODE = BT.MODE
OUT = os.path.join(BT.REPO, "art", "realtime", "plaza", "build")
LAYOUTS = {  # the hand-off frame (CSS px), lens per fit, overscan (tan-extent factor x, y), grid cell (px)
    "desktop": dict(size=(1440, 900), fit="HORIZONTAL", lens=BT.CAM04_LENS[0], over=(1.5, 1.15), cell=6),
    "mobile": dict(size=(390, 844), fit="VERTICAL", lens=BT.CAM04_LENS[1], over=(1.35, 1.1), cell=5),
}
DMIN, DMAX = 0.5, 6000.0       # depth encoding range (m), log scale over uint16
STALL_PREFIX = ("stall_",)
STALL_EXTRA = ("chochin",)     # hung from the stalls' eaves: they belong to layer 2


def is_stall(ob):
    return ob.type == "MESH" and (ob.name.startswith(STALL_PREFIX) or ob.name in STALL_EXTRA)


def to_yup(v):
    """Blender (x, y, z), Z up -> three.js / glTF (x, z, -y), Y up."""
    return [float(v[0]), float(v[2]), float(-v[1])]


def origin():
    """The prototype's world origin: the plaza centre on the paving (keeps float32 precise)."""
    return Vector((BT.P.C.x, BT.P.C.y, BT.P.TOP))


def open_scene(layout="desktop"):
    bpy.ops.wm.open_mainfile(filepath=BT.BLEND)
    sc = bpy.context.scene
    BT.use_gpu(sc)
    sc.render.use_persistent_data = False
    cam = bpy.data.objects.get("cam") or bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    if cam.name not in sc.collection.objects:
        sc.collection.objects.link(cam)
    sc.camera = cam
    cam.data.sensor_width = 36.0
    cam.data.clip_start = 0.05
    cam.data.clip_end = 30000.0
    cam.data.dof.use_dof = False
    loc, tgt = BT.cam04("port" if layout == "mobile" else "land")
    BT.look(cam, loc, tgt)
    sc.view_settings.exposure = 0.0                     # shot 04's exposure (BT.shots)
    bg = next(n for n in sc.world.node_tree.nodes if n.type == "BACKGROUND")
    bg.inputs["Strength"].default_value = 0.32
    for vn in BT.VOLUMES:                                 # shot 04's air only
        ob = bpy.data.objects.get(vn)
        if ob:
            ob.hide_render = vn not in ("air_plaza", "air_back")
    sc.cycles.volume_bounces = 1
    return sc, cam


def half_sensor(lay):
    """Blender fits the lens to sensor_width (36 mm) horizontally but to sensor_height (24 mm,
    left at its default) vertically: the portrait frames use the height."""
    return 18.0 if lay["fit"] == "HORIZONTAL" else 12.0


def tan_extents(lay):
    """tan(half fov) of the hand-off frame, horizontal and vertical."""
    w, h = lay["size"]
    t = half_sensor(lay) / lay["lens"]
    return (t, t * h / w) if lay["fit"] == "HORIZONTAL" else (t * w / h, t)


# ---------------------------------------------------------------- layer 1: plates + depth
def plate():
    sc, cam = open_scene()
    os.makedirs(OUT, exist_ok=True)
    stalls = [o for o in bpy.data.objects if is_stall(o)]
    for o in stalls:
        o.visible_camera = False                          # shadows, bounce, AO stay
    dpr = float(A.get("dpr", "1"))
    meta = json.load(open(os.path.join(OUT, "camera.json"))) if os.path.exists(os.path.join(OUT, "camera.json")) else {}
    o = origin()
    meta.update(origin_blender=list(o), right=to_yup(BT.P.right), slots=slot_table(),
                depth=dict(min=DMIN, max=DMAX, encoding="uint16 log, row 0 = top"), layouts=meta.get("layouts", {}))
    for k in ("position", "target", "up"):
        meta.pop(k, None)
    want = A.get("layouts", "desktop,mobile").split(",")
    times = {}
    for name in want:
        lay = LAYOUTS[name]
        BT.look(cam, *BT.cam04("port" if name == "mobile" else "land"))
        rot = cam.rotation_euler.to_matrix()              # not matrix_world: it can be stale here
        fwd = (rot @ Vector((0, 0, -1))).normalized()
        up = (rot @ Vector((0, 1, 0))).normalized()
        pose = dict(position=to_yup(cam.location - o), target=to_yup(cam.location - o + fwd * 10.0), up=to_yup(up))
        w, h = lay["size"]
        ox, oy = lay["over"]
        tx, ty = tan_extents(lay)
        pw, ph = round(w * ox * dpr), round(h * oy * dpr)
        sc.render.resolution_x, sc.render.resolution_y = pw, ph
        sc.render.resolution_percentage = int(A.get("pct", "100"))
        cam.data.sensor_fit = lay["fit"]
        cam.data.lens = lay["lens"] / (ox if lay["fit"] == "HORIZONTAL" else oy)
        portrait = h > w
        sc.cycles.samples = int(A.get("samples", "0")) or (96 if portrait else 64)
        sc.render.filepath = os.path.join(OUT, f"plate.{name}.png")
        t = time.time()
        if A.get("render", "1") == "1":
            bpy.ops.render.render(write_still=True)
        times[name] = round(time.time() - t, 1)
        print(f"PLATE {name} {pw}x{ph} in {times[name]}s")
        # the depth grid, by ray casts against the same scene minus the stalls and the air
        nx = round(w * ox / lay["cell"]) + 1
        ny = round(h * oy / lay["cell"]) + 1
        t = time.time()
        d, gext = depth_grid(sc, cam, lay, tx * ox, ty * oy, nx, ny)
        q = np.round((np.log(np.clip(d, DMIN, DMAX)) - math.log(DMIN)) / (math.log(DMAX) - math.log(DMIN)) * 65535)
        q.astype("<u2").tofile(os.path.join(OUT, f"depth.{name}.bin"))
        print(f"DEPTH {name} {nx}x{ny} in {time.time() - t:.1f}s  min {d.min():.2f} max {d.max():.0f}")
        meta["layouts"][name] = dict(size=[w, h], tan=[tx, ty], over=[ox, oy], grid=[nx, ny], grid_tan=list(gext),
                                     plate=[pw, ph], dpr=dpr, fit=lay["fit"], lens=lay["lens"],
                                     fov=math.degrees(2 * math.atan(ty)), **pose)
    json.dump(meta, open(os.path.join(OUT, "camera.json"), "w"), indent=1)
    print("TIMES", json.dumps(times))


def slot_table():
    """The plaza's slots for the page (and the app): wing, arc angle, position (Y-up, plaza origin),
    yaw and who stands there (a projects.ts slug, or null for an empty plot)."""
    projects = BT.read_projects()
    out = []
    for sl in BT.plaza_slots(projects):
        p = BT.P.plaza(sl["a"], sl["b"]) - origin()
        out.append(dict(wing=sl["wing"], k=sl["k"], deg=round(sl["deg"], 2), position=to_yup(p),
                        yaw=round(sl["yaw"] - math.degrees(BT.P.end_theta), 3),
                        slug=projects[sl["project"]]["slug"] if sl["project"] is not None else None))
    return out


def depth_grid(sc, cam, lay, TX, TY, nx, ny):
    """Distance along each camera ray (m) on an nx x ny grid whose outer rows and columns sit
    exactly on the overscanned frustum's edges. Rendered by Cycles in one sample (scene.ray_cast
    over ~30k objects costs ~12 ms a ray): every surface emits its own camera-ray length, the
    stalls stay invisible to the camera, the air volumes are off, the sky is 0 (-> DMAX)."""
    keep = dict(res=(sc.render.resolution_x, sc.render.resolution_y), lens=cam.data.lens,
                fit=cam.data.sensor_fit, samples=sc.cycles.samples, fw=sc.cycles.filter_width,
                fmt=(sc.render.image_settings.file_format, sc.render.image_settings.color_depth,
                     sc.render.image_settings.color_mode), path=sc.render.filepath,
                den=sc.cycles.use_denoising, ada=sc.cycles.use_adaptive_sampling)
    bg = next(n for n in sc.world.node_tree.nodes if n.type == "BACKGROUND")
    sky = bg.inputs["Strength"].default_value
    vols = {v: bpy.data.objects[v].hide_render for v in BT.VOLUMES if v in bpy.data.objects}
    m = bpy.data.materials.new("ray_length")
    g = BT.G(m)
    em = g.n("ShaderNodeEmission", {"Strength": 1.0})
    g.link(g.n("ShaderNodeLightPath").outputs["Ray Length"], em.inputs["Color"])
    g.out(em.outputs[0])
    vl = sc.view_layers[0]
    vl.material_override = m
    for v in vols:
        bpy.data.objects[v].hide_render = True
    bg.inputs["Strength"].default_value = 0.0
    # pixel centres on the grid points: widen the frustum by n/(n-1) on the fit axis
    sc.render.resolution_x, sc.render.resolution_y = nx, ny
    sc.render.resolution_percentage = 100
    cam.data.sensor_fit = lay["fit"]
    t = TX * nx / (nx - 1) if lay["fit"] == "HORIZONTAL" else TY * ny / (ny - 1)
    cam.data.lens = half_sensor(lay) / t
    gx, gy = ((t * (nx - 1) / nx, t * ny / nx * (ny - 1) / ny) if lay["fit"] == "HORIZONTAL"
              else (t * nx / ny * (nx - 1) / nx, t * (ny - 1) / ny))
    sc.cycles.samples = 1
    sc.cycles.filter_width = 0.01
    sc.cycles.use_denoising = False
    sc.cycles.use_adaptive_sampling = False
    st = sc.render.image_settings
    st.file_format, st.color_depth, st.color_mode = "OPEN_EXR", "32", "RGB"
    path = os.path.join(OUT, "_depth.exr")
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)
    img = bpy.data.images.load(path)
    img.colorspace_settings.name = "Non-Color"
    px = np.array(img.pixels[:], dtype=np.float64).reshape(ny, nx, 4)[::-1, :, 0]   # row 0 = top
    bpy.data.images.remove(img)
    os.remove(path)
    d = np.where(px > 0.01, px, DMAX)
    # restore
    vl.material_override = None
    for v, h in vols.items():
        bpy.data.objects[v].hide_render = h
    bg.inputs["Strength"].default_value = sky
    sc.render.resolution_x, sc.render.resolution_y = keep["res"]
    cam.data.lens, cam.data.sensor_fit = keep["lens"], keep["fit"]
    sc.cycles.samples, sc.cycles.filter_width = keep["samples"], keep["fw"]
    sc.cycles.use_denoising, sc.cycles.use_adaptive_sampling = keep["den"], keep["ada"]
    st.file_format, st.color_depth, st.color_mode = keep["fmt"]
    sc.render.filepath = keep["path"]
    return d, (gx, gy)


# ---------------------------------------------------------------- layer 2: stall bake + GLB
def bake():
    sc, cam = open_scene()
    cam.data.sensor_fit = "HORIZONTAL"
    cam.data.lens = LAYOUTS["desktop"]["lens"]
    os.makedirs(OUT, exist_ok=True)
    size = int(A.get("size", "4096"))
    stalls = [o for o in bpy.data.objects if is_stall(o)]
    print("stalls:", [o.name for o in stalls])
    # the noren: one sheet (no thickness, so front and back never share texels), facing out
    for o in stalls:
        for m in list(o.modifiers):
            if m.type == "SOLIDIFY":
                o.modifiers.remove(m)
        if o.name.endswith("_noren"):
            out_dir = o.matrix_world.to_3x3() @ Vector((0, -1, 0))
            me = o.data
            n = sum((o.matrix_world.to_3x3() @ p.normal).dot(out_dir) for p in me.polygons)
            if n < 0:
                me.flip_normals()
    # the bodies and the chochin share one atlas (smart project, uniform texel density); the noren
    # and the sign keep their own 0..1 layout, stacked in bands of a "sheet" at a far higher density
    # so the lettering stays crisp. The materials keep evaluating "UVMap".
    sheet_objs = [o for o in stalls if o.name.endswith(("_noren", "_sign"))]
    atlas_objs = [o for o in stalls if o not in sheet_objs]
    for o in stalls:
        uvl = o.data.uv_layers
        if "bake" not in uvl:
            uvl.new(name="bake")
        uvl["UVMap"].active_render = True
        uvl.active = uvl["bake"]
    sheet_w = int(A.get("sheet", "1024"))
    sheet_h = sheet_bands(sheet_objs, sheet_w)
    bpy.ops.object.select_all(action="DESELECT")
    for o in atlas_objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = atlas_objs[0]
    t = time.time()
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=radians(60), island_margin=float(A.get("margin", "0.0015")),
                             area_weight=0.0, correct_aspect=True, scale_to_bounds=False)
    bpy.ops.object.mode_set(mode="OBJECT")
    print(f"UV in {time.time() - t:.1f}s")
    # the bake targets: the atlas in every body material, the sheet in the noren and sign ones
    img = bpy.data.images.new("stall_atlas", size, size, alpha=False, float_buffer=True)
    sheet = bpy.data.images.new("stall_sheet", sheet_w, sheet_h, alpha=False, float_buffer=True)
    for objs, target in ((atlas_objs, img), (sheet_objs, sheet)):
        for m in {m for o in objs for m in o.data.materials if m}:
            node = m.node_tree.nodes.new("ShaderNodeTexImage")
            node.image = target
            m.node_tree.nodes.active = node
    bpy.ops.object.select_all(action="DESELECT")
    for o in stalls:
        o.select_set(True)
    bpy.context.view_layer.objects.active = stalls[0]
    # air behind the stalls plays no part; the plaza air stays (it thins the sun on its way in)
    for vn in BT.VOLUMES:
        ob = bpy.data.objects.get(vn)
        if ob:
            ob.hide_render = vn != "air_plaza" or A.get("bake_air", "1") != "1"
    sc.cycles.samples = int(A.get("samples", "48"))
    bk = sc.render.bake
    bk.view_from = "ACTIVE_CAMERA"                         # glossy as the hand-off camera sees it
    bk.margin = 12
    bk.margin_type = "EXTEND"
    bk.use_clear = True
    bk.target = "IMAGE_TEXTURES"
    if A.get("bake", "1") != "1":                         # smart_project is deterministic: re-export only
        export_glb(stalls)
        return
    t = time.time()
    bpy.ops.object.bake(type="COMBINED", uv_layer="bake", margin=12, use_clear=True)
    tb = time.time() - t
    print(f"BAKED {size}px {sc.cycles.samples}spp in {tb:.0f}s")
    sc.render.image_settings.file_format = "PNG"
    sc.render.image_settings.color_mode = "RGB"
    sc.render.image_settings.color_depth = "8"
    path = os.path.join(OUT, f"atlas.{size}.png")
    img.save_render(path, scene=sc)                        # through AgX + look + exposure, like the stills
    sheet.save_render(os.path.join(OUT, f"sheet.{sheet_w}.png"), scene=sc)
    print("atlas:", path)
    export_glb(stalls)
    meta_p = os.path.join(OUT, "camera.json")
    meta = json.load(open(meta_p)) if os.path.exists(meta_p) else {}
    g = list(bpy.context.scene.get("lantern_glows", []))
    meta["glows"] = [to_yup(Vector(g[i:i + 3]) - origin()) for i in range(0, len(g), 3)]
    meta["bake"] = dict(size=size, sheet=[sheet_w, sheet_h], samples=sc.cycles.samples, seconds=round(tb),
                        objects=[o.name for o in stalls],
                        projects={o.name: o.get("project") for o in stalls if o.get("project")})
    json.dump(meta, open(meta_p, "w"), indent=1)


def sheet_bands(objs, width):
    """Lay the noren and the sign out as horizontal bands of one sheet (width px, height returned),
    each at its true aspect, writing the "bake" UV from "UVMap". The sign is a box: only its front
    keeps the lettering band; its other faces go to a thin strip at the top so they never overwrite it."""
    gap = 12
    bands = []
    for o in sorted(objs, key=lambda o: o.name):
        if o.name.endswith("_noren"):
            w_m, h_m = 3.6 - 0.16, BT.NOREN_DROP                      # build_noren: Wn = W - 0.16
        else:
            w_m, h_m = 2.4, 0.46                                        # build_stall's sign
        bands.append((o, max(8, round(width * h_m / w_m))))
    H = sum(h for _, h in bands) + gap * (len(bands) + 1) + 8
    H = 1 << (H - 1).bit_length()                                       # power of two for mips
    y = gap
    for o, h in bands:
        me = o.data
        src, dst = me.uv_layers["UVMap"].data, me.uv_layers["bake"].data
        front = None
        if o.name.endswith("_sign"):
            front = {p.index for p in me.polygons if p.normal.y < -0.5}
        for p in me.polygons:
            for li in p.loop_indices:
                u, v = src[li].uv
                if front is not None and p.index not in front:
                    dst[li].uv = (min(max(u, 0.0), 1.0) * 0.01, (H - 4 + min(max(v, 0.0), 1.0) * 2) / H)
                else:
                    dst[li].uv = (u, (y + v * h) / H)
        y += h + gap
    print(f"SHEET {width}x{H}: " + ", ".join(f"{o.name} {h}px" for o, h in bands))
    return H


def export_glb(stalls):
    """Copies of the stalls with modifiers applied, recentred on the plaza, only the atlas UV."""
    dg = bpy.context.evaluated_depsgraph_get()
    coll = bpy.data.collections.new("rt_export")
    bpy.context.scene.collection.children.link(coll)
    shift = Matrix.Translation(-origin())
    # one stand-in material that reads the atlas through the "bake" UV: the glTF exporter only
    # writes the UV sets a material uses (the image itself is not embedded; the page loads it)
    am = bpy.data.materials.new("atlas")
    g = BT.G(am)
    tex = g.n("ShaderNodeTexImage", image=bpy.data.images.get("stall_atlas"))
    g.link(g.n("ShaderNodeUVMap", uv_map="bake").outputs["UV"], tex.inputs["Vector"])
    g.out(g.bsdf(color=tex.outputs["Color"]))
    copies = []
    tris = 0
    for o in stalls:
        me = bpy.data.meshes.new_from_object(o.evaluated_get(dg))
        for uv in list(me.uv_layers):
            if uv.name != "bake":
                me.uv_layers.remove(uv)
        me.materials.clear()
        me.materials.append(am)
        keep = {"position", "bake"} | {uv.name for uv in me.uv_layers}
        for name in [a.name for a in me.attributes
                     if not a.name.startswith(".") and a.name not in keep]:
            try:
                me.attributes.remove(me.attributes[name])
            except Exception:
                pass
        c = bpy.data.objects.new(o.name, me) if o.name not in bpy.data.objects else bpy.data.objects.new(o.name + "_rt", me)
        me.transform(shift @ o.matrix_world)       # vertices in plaza space: identity nodes, tight quantisation
        if o.get("project"):
            c["project"] = o["project"]
        coll.objects.link(c)
        copies.append(c)
        me.calc_loop_triangles()
        tris += len(me.loop_triangles)
    bpy.ops.object.select_all(action="DESELECT")
    for c in copies:
        c.select_set(True)
    bpy.context.view_layer.objects.active = copies[0]
    path = os.path.join(OUT, "stalls.raw.glb")
    bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", use_selection=True, export_apply=True,
                              export_texcoords=True, export_normals=False, export_materials="EXPORT",
                              export_image_format="NONE",
                              export_yup=True, export_extras=True, export_cameras=False, export_lights=False)
    print(f"GLB {path} {os.path.getsize(path) / 1e6:.2f} MB, {tris} triangles")


if MODE == "plate":
    plate()
elif MODE == "bake":
    bake()
else:
    raise SystemExit(f"unknown --mode {MODE}")
