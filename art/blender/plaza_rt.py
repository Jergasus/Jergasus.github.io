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
    for o in bpy.data.objects:
        if o.type == "MESH" and base(o.name) in MOVING:
            o.visible_camera = False                      # the page draws the water and the koi
            if base(o.name) == "koi":
                o.hide_render = True                      # nor their shadows: they swim
    dpr = float(A.get("dpr", "1"))
    meta = json.load(open(os.path.join(OUT, "camera.json"))) if os.path.exists(os.path.join(OUT, "camera.json")) else {}
    o = origin()
    meta.update(pond=pond_meta(),
                origin_blender=list(o), right=to_yup(BT.P.right), slots=slot_table(),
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


def pond_meta():
    """The pond for the page: centre (Y-up, plaza origin), outline (96 points on the water line),
    surface and floor depths, and the outline's polar formula (so a shader can test inside)."""
    if BT.CENTRE != "koi":
        return None
    o = origin()
    c = BT.P.plaza(0.0, BT.POND_B, BT.P.TOP)
    pts = [to_yup(BT.P.plaza(a, b, BT.P.TOP + BT.POND_SURF) - o) for a, b in BT.pond_ring(96, -0.04)]
    return dict(centre=to_yup(c - o), ra=BT.POND_RA, rb=BT.POND_RB, surf=BT.POND_SURF, floor=BT.POND_FLOOR,
                outline=[[round(v, 3) for v in p] for p in pts],
                harmonics=[[2, 0.09, 1.1], [3, 0.06, 2.4], [5, 0.03, 0.3]])


def pondenv():
    """The pond's reflection: a small cube map rendered by Cycles from the water's centre (water,
    koi and lily pads hidden), six 90-degree faces in a 3 x 2 atlas, with each face's axes in
    camera.json so the page samples it without any cube-map orientation convention."""
    sc, cam = env_scene()
    for o in bpy.data.objects:
        if o.type == "MESH" and base(o.name) in MOVING + ("lily_pads",):
            o.hide_render = True
    for vn in BT.VOLUMES:
        ob = bpy.data.objects.get(vn)
        if ob:
            ob.hide_render = vn not in ("air_plaza", "air_back")
    o = origin()
    c = BT.P.plaza(0.0, BT.POND_B, BT.P.TOP + BT.POND_SURF + 0.02)
    res = int(A.get("env_res", "256"))
    cam.data.type, cam.data.sensor_fit, cam.data.lens = "PERSP", "HORIZONTAL", 18.0
    cam.data.clip_start, cam.data.clip_end = 0.05, 30000.0
    sc.render.resolution_x = sc.render.resolution_y = res
    sc.render.resolution_percentage = 100
    sc.cycles.samples = int(A.get("samples", "48"))
    axes = [Vector((1, 0, 0)), Vector((-1, 0, 0)), Vector((0, 1, 0)), Vector((0, -1, 0)), Vector((0, 0, 1)), Vector((0, 0, -1))]
    faces, tiles = [], []
    for k, d in enumerate(axes):
        BT.look(cam, c, c + d)                        # any roll: each face's axes go to camera.json
        bpy.context.view_layer.update()
        rot = cam.rotation_euler.to_matrix()
        right = rot @ Vector((1, 0, 0))
        upv = rot @ Vector((0, 1, 0))
        path = os.path.join(OUT, f"_env.{k}.png")
        sc.render.filepath = path
        bpy.ops.render.render(write_still=True)
        im = bpy.data.images.load(path)
        tiles.append(np.array(im.pixels[:], dtype=np.float32).reshape(res, res, 4))
        bpy.data.images.remove(im)
        os.remove(path)
        faces.append(dict(dir=to_yup(d), right=to_yup(right), up=to_yup(upv), tile=[k % 3, k // 3]))
        print(f"ENV face {k}")
    atlas = np.zeros((2 * res, 3 * res, 4), dtype=np.float32)
    for k, t in enumerate(tiles):                         # pixels rows run bottom-up: tile row 0 = top in the image
        tx, ty = k % 3, k // 3
        atlas[(1 - ty) * res:(2 - ty) * res, tx * res:(tx + 1) * res] = t
    img = bpy.data.images.new("pondenv", 3 * res, 2 * res, alpha=False)
    img.pixels.foreach_set(atlas.ravel())
    img.filepath_raw = os.path.join(OUT, "pondenv.png")
    img.file_format = "PNG"
    img.save()
    write_meta(pondenv=dict(res=res, faces=faces, centre=to_yup(c - o)))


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
def prepare_bake():
    """Everything the bakes share (and must repeat exactly: smart_project is deterministic)."""
    sc, cam = open_scene()
    cam.data.sensor_fit = "HORIZONTAL"
    cam.data.lens = LAYOUTS["desktop"]["lens"]
    os.makedirs(OUT, exist_ok=True)
    size = int(A.get("size", "3072"))
    psize = int(A.get("props_size", "2048"))
    stalls = [o for o in bpy.data.objects if is_stall(o)]
    props = [o for o in bpy.data.objects if is_prop(o) and base(o.name) != "ring_shrubs" and len(o.data.polygons)]
    ring = [o for o in bpy.data.objects if o.type == "MESH" and base(o.name) == "ring_shrubs"]
    pond = [o for o in bpy.data.objects if o.type == "MESH" and base(o.name) in POND_PARTS]
    for o in bpy.data.objects:
        if o.type == "MESH" and base(o.name) == "koi":
            o.hide_render = True                           # they swim: no baked koi shadows
    rsize = int(A.get("ring_size", "2048"))
    print("stalls:", len(stalls), "props:", len(props), "ring:", len(ring))
    dg = bpy.context.evaluated_depsgraph_get()
    # the noren keep their 4 mm cloth (as in the stills): apply the solidify; only the front shell
    # gets the lettering band (sheet_bands), so translucency and saturation match the stills
    for o in stalls:
        if any(m.type == "SOLIDIFY" for m in o.modifiers):
            me = bpy.data.meshes.new_from_object(o.evaluated_get(dg))
            for m in list(o.modifiers):
                o.modifiers.remove(m)
            o.data = me
    # props: single-user meshes (instances share one) and their own material copies (a material can
    # target one image per bake, and the stalls use the same cedar and granite)
    copies = {}
    for o in props + ring + pond:
        if o.data.users > 1:
            o.data = o.data.copy()
        for slot in o.material_slots:
            m = slot.material
            if m is not None:
                copies.setdefault(m.name, m.copy())
                slot.link = "OBJECT"
                slot.material = copies[m.name]
    sheet_objs = [o for o in stalls if o.name.endswith(("_noren", "_sign"))]
    atlas_objs = [o for o in stalls if o not in sheet_objs]
    for o in stalls + props + ring + pond:
        uvl = o.data.uv_layers
        if "UVMap" not in uvl:
            uvl.new(name="UVMap")
        if "bake" not in uvl:
            uvl.new(name="bake")
        uvl["UVMap"].active_render = True
        uvl.active = uvl["bake"]
    sheet_w = int(A.get("sheet", "1024"))
    sheet_h = sheet_bands(sheet_objs, sheet_w)
    t = time.time()
    for group in [g_ for g_ in (atlas_objs, props, ring, pond) if g_]:
        bpy.ops.object.select_all(action="DESELECT")
        for o in group:
            o.select_set(True)
        bpy.context.view_layer.objects.active = group[0]
        bpy.ops.object.mode_set(mode="EDIT")
        bpy.ops.mesh.select_all(action="SELECT")
        bpy.ops.uv.smart_project(angle_limit=radians(60), island_margin=float(A.get("margin", "0.0015")),
                                 area_weight=0.0, correct_aspect=True, scale_to_bounds=False)
        bpy.ops.object.mode_set(mode="OBJECT")
    print(f"UV in {time.time() - t:.1f}s")
    return dict(sc=sc, cam=cam, size=size, psize=psize, stalls=stalls, props=props, sheet_objs=sheet_objs,
                atlas_objs=atlas_objs, sheet_w=sheet_w, sheet_h=sheet_h, ring=ring, rsize=rsize, pond=pond)


def bake():
    """Layer 2 and the props: COMBINED bakes (direct, indirect, emission; glossy seen from the
    hand-off camera) into three targets - the stall atlas, the lettering sheet (noren + sign) and
    the props atlas - then an albedo bake of the same UVs, OpenImageDenoise (RT filter, albedo
    guided) on each, and the save through the stills' AgX view. Then the two GLBs."""
    S = prepare_bake()
    sc, cam, size, psize = S["sc"], S["cam"], S["size"], S["psize"]
    stalls, props, sheet_objs, atlas_objs = S["stalls"], S["props"], S["sheet_objs"], S["atlas_objs"]
    sheet_w, sheet_h = S["sheet_w"], S["sheet_h"]
    ring, rsize = S["ring"], S["rsize"]
    pond = S["pond"]
    pnsize = int(A.get("pond_size", "1024"))
    targets = {"atlas": (atlas_objs, size, size), "sheet": (sheet_objs, sheet_w, sheet_h),
               "props": (props, psize, psize)}
    if pond:                                       # the pond floor and lily pads, under the real-time water
        targets["pond"] = (pond, pnsize, pnsize)
    if ring:                                       # the enclosure's shrub ring: its own atlas (seen from afar)
        targets["ring"] = (ring, rsize, rsize)
    if A.get("only"):                              # e.g. only=pond: re-bake one target, keep the others
        targets = {k: v for k, v in targets.items() if k in A["only"].split(",")}
    imgs, nodes = {}, {}
    for key, (objs, w, h) in targets.items():
        imgs[key] = bpy.data.images.new(f"rt_{key}", w, h, alpha=False, float_buffer=True)
        for m in {s.material for o in objs for s in o.material_slots if s.material}:   # what each object renders with
            node = m.node_tree.nodes.new("ShaderNodeTexImage")
            node.image = imgs[key]
            m.node_tree.nodes.active = node
            nodes[m.name] = (node, key)
    for vn in BT.VOLUMES:            # the plaza air would double the cost; ~5% of sun attenuation lost
        ob = bpy.data.objects.get(vn)
        if ob:
            ob.hide_render = vn != "air_plaza" or A.get("bake_air", "0") != "1"
    bk = sc.render.bake
    bk.view_from = "ACTIVE_CAMERA"                         # glossy as the hand-off camera sees it
    bk.margin, bk.margin_type, bk.use_clear, bk.target = 12, "EXTEND", True, "IMAGE_TEXTURES"
    if A.get("bake", "1") != "1":                         # smart_project is deterministic: re-export only
        export_glb(stalls, "stalls", "rt_atlas")
        export_glb(props, "props", "rt_props")
        if ring:
            export_glb(ring, "ring", "rt_ring")
        if pond:
            export_glb(pond, "pond", "rt_pond")
        return
    bpy.ops.object.select_all(action="DESELECT")
    chosen = [o for objs, _, _ in targets.values() for o in objs]
    for o in chosen:
        o.select_set(True)
    bpy.context.view_layer.objects.active = chosen[0]
    sc.cycles.samples = int(A.get("samples", "40"))
    t = time.time()
    bpy.ops.object.bake(type="COMBINED", uv_layer="bake", margin=12, use_clear=True)
    tb = time.time() - t
    print(f"BAKED combined {sc.cycles.samples}spp in {tb:.0f}s")
    for key, img in imgs.items():
        write_pfm(img, os.path.join(OUT, f"_{key}.color.pfm"))
    # the albedo of the same texels guides the denoiser (keeps grain, tiles and lettering crisp)
    albs = {key: bpy.data.images.new(f"rt_{key}_alb", img.size[0], img.size[1], alpha=False, float_buffer=True)
            for key, img in imgs.items()}
    for node, key in nodes.values():
        node.image = albs[key]
    sc.cycles.samples = int(A.get("samples_alb", "8"))
    t = time.time()
    bpy.ops.object.bake(type="DIFFUSE", pass_filter={"COLOR"}, uv_layer="bake", margin=12, use_clear=True)
    print(f"BAKED albedo in {time.time() - t:.0f}s")
    sc.render.image_settings.file_format = "PNG"
    sc.render.image_settings.color_mode = "RGB"
    sc.render.image_settings.color_depth = "8"
    names = {"atlas": f"atlas.{size}.png", "sheet": f"sheet.{sheet_w}.png", "props": f"props.{psize}.png",
             "ring": f"ring.{rsize}.png", "pond": f"pond.{pnsize}.png"}
    for key in imgs:
        write_pfm(albs[key], os.path.join(OUT, f"_{key}.alb.pfm"))
    finish(sc, names)
    export_glb(stalls, "stalls", "rt_atlas")
    export_glb(props, "props", "rt_props")
    if ring:
        export_glb(ring, "ring", "rt_ring")
    if pond:
        export_glb(pond, "pond", "rt_pond")
    write_meta(bake=dict(size=size, sheet=[sheet_w, sheet_h], props=psize, ring=rsize if ring else None,
                         pond=pnsize if pond else None, samples=int(A.get("samples", "40")),
                         seconds=round(tb), objects=[o.name for o in stalls], props_objects=[o.name for o in props],
                         projects={o.name: o.get("project") for o in stalls if o.get("project")}),
               glows=[to_yup(Vector(g[i:i + 3]) - origin())
                      for g in [list(bpy.context.scene.get("lantern_glows", []))] for i in range(0, len(g), 3)])


def reproject():
    """The glossy fix: bakes see glossy from a fixed direction and come out undenoised-darker on the
    kawara; the hand-off frame is the truth. Render the plaza (stalls visible) from the desktop
    hand-off camera at 2x, bake every texel's world position, and wherever a texel of the stalls
    or props is visible in that frame (depth test, no silhouettes) take its colour from the frame.
    Texels it cannot see keep the bake. Overwrites atlas/sheet/props PNGs (originals -> *.bake.png)."""
    S = prepare_bake()                                     # (hides the koi too)
    sc, cam = S["sc"], S["cam"]
    loc, tgt = BT.cam04("land")
    BT.look(cam, loc, tgt)
    W, H = int(A.get("rp_w", "2880")), int(A.get("rp_h", "1800"))
    sc.render.resolution_x, sc.render.resolution_y, sc.render.resolution_percentage = W, H, 100
    cam.data.sensor_fit, cam.data.lens = "HORIZONTAL", LAYOUTS["desktop"]["lens"]
    tan_h = 18.0 / cam.data.lens
    tan_v = tan_h * H / W
    sc.cycles.samples = int(A.get("rp_samples", "48"))
    sc.cycles.use_denoising = True
    sc.render.image_settings.file_format, sc.render.image_settings.color_mode = "PNG", "RGB"
    sc.render.image_settings.color_depth = "8"
    beauty_p = os.path.join(OUT, "_rp_beauty.png")
    sc.render.filepath = beauty_p
    t = time.time()
    bpy.ops.render.render(write_still=True)
    print(f"RP beauty {W}x{H} in {time.time() - t:.0f}s")
    lay = dict(fit="HORIZONTAL")
    depth, _ = depth_grid(sc, cam, lay, tan_h * (W - 1) / W, tan_v * (H - 1) / H, W, H)   # pixel centres
    depth = depth[::-1]                                     # back to bottom-up rows, like pixels
    im = bpy.data.images.load(beauty_p)
    im.colorspace_settings.name = "Non-Color"
    beauty = np.array(im.pixels[:], dtype=np.float32).reshape(H, W, 4)
    bpy.data.images.remove(im)
    dmin = depth.copy()
    dmax = depth.copy()
    for dy in (-1, 0, 1):
        for dx in (-1, 0, 1):
            r = np.roll(depth, (dy, dx), (0, 1))
            dmin, dmax = np.minimum(dmin, r), np.maximum(dmax, r)
    flat = dmax / np.maximum(dmin, 1e-3) < 1.04            # no silhouette within a pixel
    # texel positions: EMIT bake of Geometry > Position into float images, one per target
    targets = {"atlas": (S["atlas_objs"], S["size"], S["size"]), "sheet": (S["sheet_objs"], S["sheet_w"], S["sheet_h"]),
               "props": (S["props"], S["psize"], S["psize"])}
    if S["ring"]:
        targets["ring"] = (S["ring"], S["rsize"], S["rsize"])
    pos = {}
    for key, (objs, w, h) in targets.items():
        pos[key] = bpy.data.images.new(f"rp_{key}", w, h, alpha=False, float_buffer=True)
        for m in {sl.material for o in objs for sl in o.material_slots if sl.material}:
            nt = m.node_tree
            geo = nt.nodes.new("ShaderNodeNewGeometry")
            em = nt.nodes.new("ShaderNodeEmission")
            nt.links.new(geo.outputs["Position"], em.inputs["Color"])
            for out in [n for n in nt.nodes if n.type == "OUTPUT_MATERIAL"]:
                nt.links.new(em.outputs[0], out.inputs["Surface"])
            node = nt.nodes.new("ShaderNodeTexImage")
            node.image = pos[key]
            nt.nodes.active = node
    bpy.ops.object.select_all(action="DESELECT")
    for o in S["stalls"] + S["props"] + S["ring"]:
        o.select_set(True)
    bpy.context.view_layer.objects.active = S["stalls"][0]
    sc.cycles.samples = 1
    bk = sc.render.bake
    bk.margin, bk.use_clear, bk.target = 0, True, "IMAGE_TEXTURES"
    t = time.time()
    bpy.ops.object.bake(type="EMIT", uv_layer="bake", margin=0, use_clear=True)
    print(f"RP positions in {time.time() - t:.0f}s")
    R = np.array(cam.rotation_euler.to_matrix())
    L = np.array(loc)
    names = {"atlas": f"atlas.{S['size']}.png", "sheet": f"sheet.{S['sheet_w']}.png", "props": f"props.{S['psize']}.png",
             "ring": f"ring.{S['rsize']}.png"}
    for key, img in pos.items():
        w, h = img.size
        P = np.array(img.pixels[:], dtype=np.float32).reshape(h, w, 4)[..., :3].reshape(-1, 3)
        has = np.abs(P).sum(1) > 1e-6
        rel = P - L
        c = rel @ R                                          # camera space (R columns = camera axes)
        z = -c[:, 2]
        ok = has & (z > 0.1)
        xn = np.where(ok, c[:, 0] / np.maximum(z, 1e-3) / tan_h, 9)
        yn = np.where(ok, c[:, 1] / np.maximum(z, 1e-3) / tan_v, 9)
        px = np.round((xn + 1) * 0.5 * W - 0.5).astype(np.int64)
        py = np.round((yn + 1) * 0.5 * H - 0.5).astype(np.int64)
        ok &= (px >= 1) & (px < W - 1) & (py >= 1) & (py < H - 1)
        pxc, pyc = np.clip(px, 0, W - 1), np.clip(py, 0, H - 1)
        dist = np.linalg.norm(rel, axis=1)
        ok &= dist <= depth[pyc, pxc] * 1.006 + 0.015      # nothing in front of it
        ok &= flat[pyc, pxc]
        src = os.path.join(OUT, names[key])
        keep = os.path.join(OUT, names[key].replace(".png", ".bake.png"))
        if not os.path.exists(keep):
            os.replace(src, keep)
        tex = bpy.data.images.load(keep)
        tex.colorspace_settings.name = "Non-Color"
        T = np.array(tex.pixels[:], dtype=np.float32).reshape(-1, 4)
        T[ok, :3] = beauty[pyc[ok], pxc[ok], :3]
        out = bpy.data.images.new(f"rp_out_{key}", w, h, alpha=False)
        out.colorspace_settings.name = "Non-Color"
        out.pixels.foreach_set(T.ravel())
        out.filepath_raw = src
        out.file_format = "PNG"
        out.save()
        print(f"RP {key}: {ok.sum()} of {has.sum()} texels from the frame ({100 * ok.sum() / max(has.sum(), 1):.0f}%)")
    os.remove(beauty_p)


def finish(sc=None, names=None):
    """Denoise the baked PFMs (OIDN CLI, RT filter, albedo guided, CPU) and save each through the
    stills' AgX view. Without `oidnDenoise` on the PATH (the Windows tower) the PFMs stay in
    build/ and `--mode finish` completes the job where it is installed (the Mac): no rendering."""
    import shutil
    import subprocess
    if sc is None:
        sc, _ = open_scene()
        meta = json.load(open(os.path.join(OUT, "camera.json")))["bake"]
        names = {"atlas": f"atlas.{meta['size']}.png", "sheet": f"sheet.{meta['sheet'][0]}.png",
                 "props": f"props.{meta['props']}.png"}
        if meta.get("ring"):
            names["ring"] = f"ring.{meta['ring']}.png"
        if meta.get("pond"):
            names["pond"] = f"pond.{meta['pond']}.png"
    sc.render.image_settings.file_format = "PNG"
    sc.render.image_settings.color_mode = "RGB"
    sc.render.image_settings.color_depth = "8"
    oidn = shutil.which("oidnDenoise")
    if oidn is None and A.get("denoise", "1") == "1":
        print("DENOISE_PENDING: oidnDenoise not found; run --mode finish where it is")
        return
    for key, name in names.items():
        c, a_, o_ = (os.path.join(OUT, f"_{key}.{x}.pfm") for x in ("color", "alb", "out"))
        if not os.path.exists(c):
            continue
        t = time.time()
        src = c
        if A.get("denoise", "1") == "1":
            subprocess.run([oidn, "-d", "cpu", "-f", "RT", "--hdr", c, "--alb", a_, "-o", o_, "-q", "high"],
                           check=True, capture_output=True)
            src = o_
            print(f"DENOISED {key} in {time.time() - t:.0f}s")
        px = read_pfm(src)
        h, w = px.shape[:2]
        img = bpy.data.images.new(f"fin_{key}", w, h, alpha=False, float_buffer=True)
        img.pixels.foreach_set(px.ravel())
        img.save_render(os.path.join(OUT, name), scene=sc)          # through AgX + look, like the stills
        for f in (c, a_, o_):
            if os.path.exists(f):
                os.remove(f)
        print(f"SAVED {name}")


def write_pfm(img, path):
    w, h = img.size
    a = np.array(img.pixels[:], dtype=np.float32).reshape(h, w, 4)[:, :, :3]
    with open(path, "wb") as f:
        f.write(f"PF\n{w} {h}\n-1.0\n".encode())
        f.write(np.ascontiguousarray(a).astype("<f4").tobytes())


def read_pfm(path):
    """-> RGBA float32 (h, w, 4), rows bottom to top like Blender's pixels."""
    with open(path, "rb") as f:
        assert f.readline().strip() == b"PF"
        w, h = map(int, f.readline().split())
        scale = float(f.readline())
        a = np.frombuffer(f.read(), dtype="<f4" if scale < 0 else ">f4").reshape(h, w, 3)
    return np.concatenate([a, np.ones((h, w, 1), dtype=np.float32)], axis=2)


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
        # the sign is a box and the noren a 4 mm shell: only faces looking out of the front (-Y,
        # stall-local) carry the band; the rest go to a thin strip at the top
        front = {p.index for p in me.polygons if p.normal.y < (-0.5 if o.name.endswith("_sign") else -0.25)}
        for p in me.polygons:
            for li in p.loop_indices:
                u, v = src[li].uv
                if p.index not in front:
                    dst[li].uv = (min(max(u, 0.0), 1.0) * 0.01, (H - 4 + min(max(v, 0.0), 1.0) * 2) / H)
                else:
                    dst[li].uv = (u, (y + v * h) / H)
        y += h + gap
    print(f"SHEET {width}x{H}: " + ", ".join(f"{o.name} {h}px" for o, h in bands))
    return H


def export_glb(stalls, name="stalls", image="rt_atlas"):
    """Copies of the objects with modifiers applied, recentred on the plaza, only the atlas UV."""
    dg = bpy.context.evaluated_depsgraph_get()
    coll = bpy.data.collections.new(f"rt_export_{name}")
    bpy.context.scene.collection.children.link(coll)
    shift = Matrix.Translation(-origin())
    # one stand-in material that reads the atlas through the "bake" UV: the glTF exporter only
    # writes the UV sets a material uses (the image itself is not embedded; the page loads it)
    am = bpy.data.materials.new(f"rt_{name}")
    g = BT.G(am)
    tex = g.n("ShaderNodeTexImage", image=bpy.data.images.get(image))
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
        for attr in [a.name for a in me.attributes
                     if not a.name.startswith(".") and a.name not in keep]:
            try:
                me.attributes.remove(me.attributes[attr])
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
    path = os.path.join(OUT, f"{name}.raw.glb")
    bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", use_selection=True, export_apply=True,
                              export_texcoords=True, export_normals=False, export_materials="EXPORT",
                              export_image_format="NONE",
                              export_yup=True, export_extras=True, export_cameras=False, export_lights=False)
    print(f"GLB {path} {os.path.getsize(path) / 1e6:.2f} MB, {tris} triangles")

# ---------------------------------------------------------------- the 3D environment (the pan)
# A projected plate only holds near the camera that made it. Across the hub's pan range the plaza
# needs real depth, so the environment is layered by distance from the plaza centre:
#   ground  - two top-down orthographic Cycles renders (the plaza at high density, a ring of forest
#             floor out to NEAR_R) draped on the paving plane and a terrain height field;
#   trees   - every tree within NEAR_R (and the plaza's ferns, and the sacred camphor) as camera-facing
#             impostor cards: 8 azimuths of each model rendered by Cycles with the scene's sun and sky;
#   far     - beyond NEAR_R: 8 perspective "far views" from above the plaza centre with depth grids
#             (the plate machinery, 360 degrees), so hills and outer forest keep their parallax;
#   props   - lanterns, benches, basin, crates... baked like the stalls (bake mode).
NEAR_R = float(A.get("near_r", "110"))   # 46 m left the 46-110 m forest in the far views: it smeared at the pans
TREE_KINDS = ("fir", "broadleaf", "dapple", "understorey", "plaza_small_tree", "camphor", "ring_tree")
PLAZA_FERNS = ("bed_fern", "fern", "pot_fern", "garden_fern", "pond_fern")
POND_PARTS = ("pond_basin", "lily_pads")   # baked into their own atlas (under the real-time water)
MOVING = ("koi", "pond_water")             # real-time only: never in a plate, a bake or the ground
PROPS = ("plaza_lanterns", "wing_lanterns", "slot_lanterns", "lantern_glow", "benches", "garden_benches",
         "bench_cloth", "chozubachi", "chozu_water", "bamboo", "crates", "baskets", "stand_signs", "pot",
         "tamamono", "dark_platform", "wing_walls", "fence", "ring_shrubs",
         "pond_edge", "stepping_stones", "pond_rock", "bed_rock", "garden_rock")
FAR_H = 13.4               # far views: height above the paving (the hand-off camera's)


def base(name):
    return name.rsplit(".", 1)[0] if name[-4:-3] == "." and name[-3:].isdigit() else name


def hdist(ob):
    d = ob.matrix_world.translation - origin()
    return math.hypot(d.x, d.y)


def in_plaza(ob):
    return any(c.name == "plaza" for c in ob.users_collection)


def is_prop(ob):
    return ob.type == "MESH" and in_plaza(ob) and base(ob.name) in PROPS


def is_impostor(ob):
    if ob.type != "MESH":
        return False
    b = base(ob.name)
    if b in TREE_KINDS:
        return hdist(ob) < NEAR_R
    return in_plaza(ob) and b in PLAZA_FERNS


def plaza_axes():
    return BT.P.right.copy(), BT.P.fwd.copy()


def set_camera_visibility(pred):
    """visible_camera = pred(ob) for every mesh; returns the previous values to restore."""
    keep = {}
    for ob in bpy.data.objects:
        if ob.type == "MESH":
            keep[ob.name] = ob.visible_camera
            ob.visible_camera = bool(pred(ob))
    return keep


def env_scene():
    sc, cam = open_scene()
    sc.render.use_persistent_data = True          # many renders of one scene: sync once
    sc.cycles.use_denoising = True
    sc.cycles.denoising_use_gpu = False           # OIDN on Metal crashed (MPSGraph) on size changes
    os.makedirs(OUT, exist_ok=True)
    return sc, cam


def ground():
    """Top-down orthographic renders of the ground (paving, moss, kerbs, leaves, forest floor, ferns
    outside the plaza) with everything standing up hidden from the camera but still casting shadows."""
    sc, cam = env_scene()
    for vn in BT.VOLUMES:
        ob = bpy.data.objects.get(vn)
        if ob:
            ob.hide_render = True                   # straight-down rays would bake haze into the floor
    for ob in bpy.data.objects:
        if ob.type == "MESH" and base(ob.name) == "koi":
            ob.hide_render = True
    standing = lambda ob: is_stall(ob) or is_prop(ob) or is_impostor(ob) or base(ob.name) in TREE_KINDS \
        or base(ob.name) in MOVING \
        or base(ob.name) in ("shimenawa", "lanterns", "wall_cut")
    set_camera_visibility(lambda ob: not standing(ob))
    o = origin()
    right, fwd = plaza_axes()
    cam.data.type = "ORTHO"
    cam.location = o + Vector((0, 0, 150.0))
    cam.rotation_euler = (0.0, 0.0, -BT.P.end_theta)   # image right = plaza right, image up = plaza fwd
    cam.data.clip_start, cam.data.clip_end = 1.0, 400.0
    sc.cycles.samples = int(A.get("samples", "32"))
    meta = {}
    for name, extent, res in (("plaza", 32.0, int(A.get("res_plaza", "3072"))),
                              ("ring", 2 * NEAR_R + 2, int(A.get("res_ring", "2048")))):
        cam.data.ortho_scale = extent
        sc.render.resolution_x = sc.render.resolution_y = res
        sc.render.resolution_percentage = 100
        sc.render.filepath = os.path.join(OUT, f"ground.{name}.png")
        t = time.time()
        bpy.ops.render.render(write_still=True)
        fill_holes(sc.render.filepath)
        if name == "plaza":
            fill_camphor_bed(sc.render.filepath, extent)
        print(f"GROUND {name} {res}px {extent} m in {time.time() - t:.0f}s")
        meta[name] = dict(extent=extent, res=res)
    # the ring's height field (plaza-local grid, metres above the paving), uint16 = (h + 20) * 1000
    n = int(A.get("ring_grid", "93"))
    half = NEAR_R + 1
    a = np.linspace(-half, half, n)
    A2, B2 = np.meshgrid(a, a)                      # rows along fwd (b), columns along right (a)
    X = o.x + right.x * A2 + fwd.x * B2
    Y = o.y + right.y * A2 + fwd.y * B2
    Z = BT.ground_height(X.ravel(), Y.ravel()).reshape(X.shape) - BT.P.TOP
    inside = (np.abs(A2) <= BT.PW / 2 + 0.6) & (np.abs(B2) <= BT.PD / 2 + 0.6)
    Z = np.where(inside, 0.0, Z)                       # the paving is flat at the plaza
    np.round((np.clip(Z, -20, 45) + 20) * 1000).astype("<u2").tofile(os.path.join(OUT, "ground.ring.bin"))
    meta["ring"].update(grid=n, half=half)
    write_meta(env=dict(ground=meta, right=to_yup(right), fwd=to_yup(fwd), near_r=NEAR_R))


def fill_holes(path, thresh=0.006):   # byte-image pixels are sRGB-encoded: 8-bit 0 or 1 only
    """Ground renders: a point under a hidden standing mesh (the camphor's earth mound, a trunk) sits
    inside it, so it gets no light at all and renders pure black. Fill those holes from the colour
    around them (bleed), so the moss bed reads whole under the camphor card."""
    im = bpy.data.images.load(path)
    w, h = im.size
    a = np.array(im.pixels[:], dtype=np.float32).reshape(h, w, 4)
    hole = a[..., :3].max(axis=2) < thresh
    if hole.any():
        a[..., 3] = np.where(hole, 0.0, 1.0)
        a = bleed(a, passes=400)
        rgb = a[..., :3]
        for _ in range(40):                    # relax the fill (bleed alone leaves straight streaks)
            avg = (np.roll(rgb, 1, 0) + np.roll(rgb, -1, 0) + np.roll(rgb, 1, 1) + np.roll(rgb, -1, 1)) / 4
            rgb[hole] = avg[hole]
        a[..., :3] = rgb
        a[..., 3] = 1.0
        im.pixels.foreach_set(a.ravel())
        im.save()
    print(f"HOLES {os.path.basename(path)}: {int(hole.sum())} px filled")
    bpy.data.images.remove(im)


def fill_camphor_bed(path, extent=32.0):
    """The camphor stands on the axis in its moss bed; the model's earth mound (hidden in the top-down
    render) leaves the ground inside it dark, not black, so fill_holes misses it. Inside the bed,
    replace every dark pixel by the moss of the bed's own ring at the same angle (a polar remap),
    so the bed reads whole and textured under the camphor card."""
    if BT.CENTRE not in ("koi", "lantern"):
        return
    im = bpy.data.images.load(path)
    w, h = im.size
    a = np.array(im.pixels[:], dtype=np.float32).reshape(h, w, 4)
    ppm = w / extent
    cx, cy = w / 2, h / 2 + 10.4 * ppm                    # rows run bottom-up: plaza b goes up
    yy, xx = np.mgrid[0:h, 0:w]
    dx, dy = xx - cx, yy - cy
    d = np.hypot(dx, dy)
    inner = d < 1.02 * ppm                               # the mound's footprint (and a margin)
    th = np.arctan2(dy[inner], dx[inner])
    r = 1.1 * ppm + (d[inner] % (0.17 * ppm))            # the moss band between the mound and the kerb
    sx = np.clip(np.round(cx + r * np.cos(th)).astype(int), 0, w - 1)
    sy = np.clip(np.round(cy + r * np.sin(th)).astype(int), 0, h - 1)
    k = np.clip((1.02 * ppm - d[inner]) / (0.12 * ppm), 0.0, 1.0)[:, None]   # soft edge
    a[inner, :3] = a[inner, :3] * (1 - k) + a[sy, sx, :3] * 0.8 * k           # a little shade
    hole = inner
    im.pixels.foreach_set(a.ravel())
    im.save()
    bpy.data.images.remove(im)
    print(f"CAMPHOR BED: {int(hole.sum())} px filled")


def far():
    """Eight perspective views (45 degrees each) from above the plaza centre, everything within
    NEAR_R hidden from the camera, each with a depth grid: the 360-degree far layer. All colour
    views first, then all depth grids under one material override (each switch re-syncs the scene)."""
    sc, cam = env_scene()
    keep_far = ("terrain", "stairs", "outer_hills", "ranges")
    near = lambda ob: in_plaza(ob) or (hdist(ob) < NEAR_R and base(ob.name) not in keep_far
                                       and not any(c.name == "torii" for c in ob.users_collection))
    set_camera_visibility(lambda ob: not near(ob))
    o = origin()
    right, fwd = plaza_axes()
    c = o + Vector((0, 0, FAR_H))
    half_h, half_v, pitch = radians(22.5 + 0.4), radians(33.0), radians(-28.0)  # +5 .. -61 degrees
    res_w = int(A.get("far_w", "1024"))
    res_h = round(res_w * math.tan(half_v) / math.tan(half_h))
    cell = int(A.get("far_cell", "8"))
    nx, ny = res_w // cell + 1, res_h // cell + 1
    cam.data.type = "PERSP"
    cam.data.sensor_fit = "HORIZONTAL"
    cam.data.clip_start, cam.data.clip_end = 0.5, 30000.0
    sc.cycles.samples = int(A.get("samples", "32"))
    sc.render.resolution_percentage = 100

    def aim(k):
        yaw = radians(45.0 * k)                     # from the plaza's fwd, clockwise toward right
        d = (fwd * math.cos(yaw) + right * math.sin(yaw)) * math.cos(pitch) + Vector((0, 0, math.sin(pitch)))
        BT.look(cam, c, c + d)

    views = []
    for k in range(8):
        aim(k)
        cam.data.lens = 18.0 / math.tan(half_h)
        sc.render.resolution_x, sc.render.resolution_y = res_w, res_h
        sc.render.filepath = os.path.join(OUT, f"far.{k}.png")
        t = time.time()
        if A.get("far_color", "1") == "1":            # far_color=0: depth grids only (own process)
            bpy.ops.render.render(write_still=True)
        rot = cam.rotation_euler.to_matrix()
        views.append(dict(k=k, position=to_yup(c - o), target=to_yup(c - o + (rot @ Vector((0, 0, -1))) * 10.0),
                          up=to_yup(rot @ Vector((0, 1, 0))), tan=[math.tan(half_h), math.tan(half_v)],
                          grid=[nx, ny], size=[res_w, res_h]))
        print(f"FAR {k} {res_w}x{res_h} in {time.time() - t:.0f}s")
    if A.get("far_depth", "1") != "1":                # Blender 5.3 crashed (exit 133) switching from the
        write_meta(far=dict(views=views, near_r=NEAR_R))   # full colour views to the override in one run
        return
    sc.render.use_persistent_data = False
    # depth grids: pixel centres on the grid points (frustum widened by n/(n-1)), ray length emitted
    m = bpy.data.materials.new("ray_length")
    g = BT.G(m)
    em = g.n("ShaderNodeEmission", {"Strength": 1.0})
    g.link(g.n("ShaderNodeLightPath").outputs["Ray Length"], em.inputs["Color"])
    g.out(em.outputs[0])
    sc.view_layers[0].material_override = m
    for vn in BT.VOLUMES:
        ob = bpy.data.objects.get(vn)
        if ob:
            ob.hide_render = True
    next(n for n in sc.world.node_tree.nodes if n.type == "BACKGROUND").inputs["Strength"].default_value = 0.0
    sc.cycles.samples, sc.cycles.filter_width = 1, 0.01
    sc.cycles.use_denoising = sc.cycles.use_adaptive_sampling = False
    st = sc.render.image_settings
    st.file_format, st.color_depth, st.color_mode = "OPEN_EXR", "32", "RGB"
    t_ = math.tan(half_h) * nx / (nx - 1)
    for v in views:
        aim(v["k"])
        cam.data.lens = 18.0 / t_
        sc.render.resolution_x, sc.render.resolution_y = nx, ny
        path = os.path.join(OUT, "_depth.exr")
        sc.render.filepath = path
        bpy.ops.render.render(write_still=True)
        img = bpy.data.images.load(path)
        img.colorspace_settings.name = "Non-Color"
        px = np.array(img.pixels[:], dtype=np.float64).reshape(ny, nx, 4)[::-1, :, 0]
        bpy.data.images.remove(img)
        os.remove(path)
        dgrid = np.where(px > 0.01, px, DMAX)
        q = np.round((np.log(np.clip(dgrid, DMIN, DMAX)) - math.log(DMIN)) / (math.log(DMAX) - math.log(DMIN)) * 65535)
        q.astype("<u2").tofile(os.path.join(OUT, f"far.{v['k']}.bin"))
        v["grid_tan"] = [t_ * (nx - 1) / nx, t_ * ny / nx * (ny - 1) / ny]
        print(f"FAR depth {v['k']} min {dgrid.min():.1f}")
    write_meta(far=dict(views=views, near_r=NEAR_R))


def impostors():
    """Impostor cards: for each distinct model among the near trees and the plaza ferns, 8 ortho
    views at 30 degrees down, lit by the scene's sun and sky, alpha on. The sacred camphor is
    rendered in place (with its shimenawa) since it is one of a kind. Plus the instance table."""
    sc, cam = env_scene()
    for vn in BT.VOLUMES:
        ob = bpy.data.objects.get(vn)
        if ob:
            ob.hide_render = True
    sc.render.film_transparent = True
    sc.render.image_settings.color_mode = "RGBA"
    o = origin()
    sun = bpy.data.objects["sun"]
    sun_dir = (sun.rotation_euler.to_matrix() @ Vector((0, 0, 1))).normalized()
    inst = [ob for ob in bpy.data.objects if is_impostor(ob)]
    print("impostor instances:", len(inst))
    # one type per mesh, except the camphor (in place)
    types = {}
    for ob in inst:
        key = "camphor" if base(ob.name) == "camphor" else ob.data.name
        types.setdefault(key, []).append(ob)
    # sun visibility per instance (direct-light tint for the isolated renders)
    dg = bpy.context.evaluated_depsgraph_get()
    vis = {}
    for ob in inst:
        if base(ob.name) == "camphor":
            vis[ob.name] = 1.0
            continue
        bb = [ob.matrix_world @ Vector(c) for c in ob.bound_box]
        ctr = sum(bb, Vector()) / 8
        r = max((v - ctr).length for v in bb)
        hits = 0
        for f in (-0.35, 0.1, 0.45):              # three heights through the crown
            p = ctr + Vector((0, 0, f * r)) + sun_dir * r * 1.05
            hit, *_ = sc.ray_cast(dg, p, sun_dir, distance=400.0)
            hits += hit
        vis[ob.name] = 1.0 - hits / 3.0
    camphor_parts = {"camphor", "shimenawa"}
    out_types, rows = [], []
    cam.data.type = "ORTHO"
    for ti, (key, obs) in enumerate(sorted(types.items())):
        if key == "camphor":
            src = obs[0]
            show = lambda ob: base(ob.name) in camphor_parts
            mw = src.matrix_world.copy()
            local = [Vector(c) for c in src.bound_box]
            centre_w = mw @ (sum(local, Vector()) / 8)
            rad = max((mw @ v - centre_w).length for v in local) * 1.02
            res = int(A.get("imp_camphor", "1024"))
            tmp = None
        else:
            me = obs[0].data
            tmp = bpy.data.objects.new("_imp", me)
            bpy.context.scene.collection.objects.link(tmp)
            tmp.location = o + Vector((0, 0, 90.0))
            tmp.rotation_euler = (0, 0, 0)
            tmp.scale = (1, 1, 1)
            show = lambda ob, t=tmp: ob == t
            bpy.context.view_layer.update()
            centre_l = sum((Vector(c) for c in tmp.bound_box), Vector()) / 8
            centre_w = tmp.matrix_world @ centre_l
            rad = max((Vector(c) - centre_l).length for c in tmp.bound_box) * 1.02
            res = int(A.get("imp_tree", "384")) if base(obs[0].name) in TREE_KINDS else int(A.get("imp_fern", "192"))
        set_camera_visibility(show)
        if tmp is not None:
            tmp.visible_camera = True
        cam.data.ortho_scale = 2 * rad
        cam.data.clip_start, cam.data.clip_end = 0.1, 4 * rad + 200
        sc.render.resolution_x = sc.render.resolution_y = res
        sc.render.resolution_percentage = 100
        sc.cycles.samples = int(A.get("samples_imp", "48"))
        files = []
        for k in range(8):
            az = radians(45.0 * k)                  # world azimuth from +Y (north), clockwise
            d = Vector((math.sin(az) * math.cos(radians(30)), math.cos(az) * math.cos(radians(30)), math.sin(radians(30))))
            BT.look(cam, centre_w + d * (2 * rad + 50), centre_w)
            f = f"imp.{ti}.{k}.png"
            sc.render.filepath = os.path.join(OUT, f)
            bpy.ops.render.render(write_still=True)
            files.append(f)
        # the 8 views side by side in one strip (numpy over the saved PNGs)
        strip = None
        for k, f in enumerate(files):
            im = bpy.data.images.load(os.path.join(OUT, f))
            a = np.array(im.pixels[:], dtype=np.float32).reshape(res, res, 4)
            bpy.data.images.remove(im)
            os.remove(os.path.join(OUT, f))
            strip = a if strip is None else np.concatenate([strip, a], axis=1)
        strip = bleed(strip)
        img = bpy.data.images.new(f"imp{ti}", 8 * res, res, alpha=True)
        img.pixels.foreach_set(strip.ravel())
        img.filepath_raw = os.path.join(OUT, f"imp.{ti}.png")
        img.file_format = "PNG"
        img.save()
        # instances: card centre (base + scaled centre offset), card size, sun visibility
        items = []
        for ob in obs:
            if key == "camphor":
                cw, size = centre_w, 2 * rad
            else:
                s_ = ob.scale.x
                cw = ob.matrix_world.translation + centre_l * s_
                size = 2 * rad * s_
            items.append([*[round(v, 3) for v in to_yup(cw - o)], round(size, 3), round(vis[ob.name], 2)])
        out_types.append(dict(key=key, kind=base(obs[0].name), res=res, file=f"imp.{ti}.png", instances=items))
        print(f"IMPOSTOR {ti} {key} x{len(obs)} {res}px r={rad:.2f}")
        if tmp is not None:
            bpy.data.objects.remove(tmp)
    write_meta(impostors=dict(types=out_types, elevation=30.0, sun=to_yup(sun_dir)))


def bleed(a, passes=24):
    """Spread the colour of opaque texels into the transparent ones (alpha unchanged), so mipmaps
    and filtering never pull in the transparent background's white: thin trunks stayed white."""
    rgb, al = a[..., :3].copy(), a[..., 3]
    known = al > 0.02
    rgb[~known] = 0.0
    for _ in range(passes):
        if known.all():
            break
        acc = np.zeros_like(rgb)
        cnt = np.zeros(al.shape, dtype=np.float32)
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            k = np.roll(known, (dy, dx), (0, 1))
            acc += np.roll(rgb, (dy, dx), (0, 1)) * k[..., None]
            cnt += k
        grow = (~known) & (cnt > 0)
        rgb[grow] = acc[grow] / cnt[grow][:, None]
        known = known | grow
    rgb[~known] = rgb[known].mean(axis=0) if known.any() else 0.0
    return np.concatenate([rgb, al[..., None]], axis=2)


def write_meta(**kw):
    p = os.path.join(OUT, "camera.json")
    meta = json.load(open(p)) if os.path.exists(p) else {}
    meta.update(kw)
    json.dump(meta, open(p, "w"), indent=1)



if MODE == "plate":
    plate()
elif MODE == "bake":
    bake()
elif MODE == "ground":
    ground()
elif MODE == "far":
    far()
elif MODE == "impostors":
    impostors()
elif MODE == "reproject":
    reproject()
elif MODE == "finish":
    finish()
elif MODE == "pondenv":
    pondenv()
elif MODE == "holes":                       # re-run the ground hole fill on existing renders
    for n in ("plaza", "ring"):
        fill_holes(os.path.join(OUT, f"ground.{n}.png"))
    fill_camphor_bed(os.path.join(OUT, "ground.plaza.png"))
else:
    raise SystemExit(f"unknown --mode {MODE}")
