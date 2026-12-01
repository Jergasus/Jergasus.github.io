# Shop kit (`shop.glb` + `lightmap-0.webp`)

Built by `art/blender/build_shop.py` (Blender 5.3, headless) and compressed by
`npm run shop` (`scripts/optimize-shop.mjs`). `src/features/stage/assets.test.ts`
guards this contract.

```bash
/Applications/Blender.app/Contents/MacOS/Blender -b --python art/blender/build_shop.py   # build + bake + export
npm run shop                                                                              # -> public/shop/
```

## Space

- Metres, three.js axes. The origin is the plinth's front-centre floor; the shop
  faces **+Z** (toward the camera) and stands on y = 0. It is 5.12 m wide, 3.41 m
  deep (z from -3.41 to 0) and 3.48 m tall.
- Every node is a direct child of the scene with an **identity transform**,
  except the three pivots below. Each node is one mesh with one primitive, so
  one draw call (17 in total).
- Decode with `MeshoptDecoder` (EXT_meshopt_compression + KHR_mesh_quantization).

## Nodes

| Node | What | Suggested tint (`DressingSpec`) |
|---|---|---|
| `plinth` | pavement slab + kerb | — |
| `shell` | side, back and frieze of the body | `facade` |
| `facade` | front wall with the window and door reveals | `facade` |
| `pilasters` | trim: pilasters, base band, window sill, threshold | `trim` |
| `cornice` | cornice slab | `trim` |
| `window_frame` | window frame ring, shutter guides, awning arms | `trim` |
| `window_screen` | the glass, a 2.02 × 1.212 m (**5:3**) plane facing +Z; UV0 0–1 for the clip | `window` / video |
| `door` | leaf, glazed inset, handle | `trim` |
| `door_frame` | door frame ring, shutter guides, shutter housing | `trim` |
| `awning` | 11 rounded stripes + valance; UV0.u runs 0–1 across the width (stripe *i* is `floor(u * 11)`), `extras.stripes = 11` | `awning[0]` / `awning[1]` |
| `sign_board` | the board | — |
| `sign_face` | 3.44 × 0.24 m plane (≈ 14.3:1) just in front of the board; UV0 0–1 for the sign `CanvasTexture` | `sign` |
| `shutter_window` | window roller shutter (slats + bottom bar) | — |
| `shutter_door` | door roller shutter | — |
| `interior` | room walls, counter, shelves, jars, lamp cords; `COLOR_0` holds their neutral albedo | multiply as is |
| `layer_blueprint` | exploded-view plan: 6-sided tubes (r 16 mm) tracing body, window, door, sign and floor grid, in place. **No UV2** (unlit; colour it light blue) | — |
| `layer_lights` | two pendant lamps, a sign glow card and a door light-spill plane. UV0 is a shared glow coordinate: a radial falloff centred on (0.5, 0.5) works for all of them (lamps sit at the centre, the card spans 0–1, the spill starts at the door at v = 0.5 and fades to the plinth edge at v = 1) | additive emissive |

### Pivots (the only nodes with a translation)

- `door`: origin on the hinge axis (right edge of the leaf); the leaf runs from
  the origin toward −X. Open = `rotation.y` from 0 to about **+78°** (swings out
  toward the camera).
- `shutter_window`, `shutter_door`: origin at the roll top; the slats hang down
  (−Y) in the rest pose. `shutter` 0 → 1 (down → up) = `scale.y` 1 → ~0.05.

### Explode

Layers are modelled in place. The approved render (esc-5) moves `plinth` +
`layer_blueprint` back-left and `sign_board`, `sign_face`, `window_screen`,
`layer_lights` forward-right; `build_shop.py render beat=5` has the offsets
(Blender axes: plan (−2.3, 3.2, −0.2), lights (2.4, −3.0, 0.45) → three.js
(x, z, −y)).

## Lightmap

- `lightmap-0.webp`, 2048², one atlas for every node except `layer_blueprint`,
  sampled with **TEXCOORD_1** (`uv1` in three.js). Each node names it in
  `extras.lightmap`.
- Baked in Cycles on a white-clay copy under neutral white light (key, fill,
  rim, sky, a ground for bounce): diffuse direct + indirect × AO. No colour, no
  emissives, so dressing colours multiply in code. A white ceiling light inside
  the shop reaches the interior only (light linking).
- Moving parts are baked in their rest pose (shutters down, door shut, layers
  in place) and cast nothing in the bake, so the room and facade read the same
  in every state.
- Texture settings: `flipY = false`, `channel = 1`,
  `colorSpace = SRGBColorSpace` (stored sRGB-encoded for dark precision),
  mipmaps on.
- Scale: the texture stores `irradiance / K`, clamped to 1. `K` is
  `scene.extras.lightmapIntensity` (the GLTF `scene.userData.lightmapIntensity`).
  Lit colour = albedo × texel × K. With `MeshBasicMaterial`, whose light map
  term is divided by π, set `lightMapIntensity = K * Math.PI`.
- Check frames (`build_shop.py check beat=1|3`) preview albedo × lightmap × K
  under AgX.
