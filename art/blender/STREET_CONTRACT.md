# Street kit (`street.glb` + `lightmap-0.webp`)

Built by `art/blender/build_street.py` (Blender 5.3, headless) and compressed by
`npm run street` (`scripts/optimize-shop.mjs`). `src/features/film/assets.test.ts`
guards this contract. Budgets: GLB ≤ 350 KB, lightmap ≤ 150 KB.

```bash
/Applications/Blender.app/Contents/MacOS/Blender -b --python art/blender/build_street.py   # build + bake + export (under a minute on an M4 GPU)
npm run street                                                                              # -> public/street/
```

## Space

As the shop kit: metres, three.js axes, the shop faces **+Z**. Every node's
origin is its own kerb-front-centre floor, so its facade stands at z = -1.36
(the shop kit's line) and it can be placed anywhere along x, any number of
times. Identity transforms, one mesh and one primitive per node (one draw call).

## Nodes

| Node | What |
|---|---|
| `street_a` | two storeys: shop window, door, striped awning, two windows above (3.6 m) |
| `street_b` | one wide storey, closed: both roller shutters down (4.8 m) |
| `street_c` | narrow and tall: door, small window, balcony, stepped top (3.6 m) |
| `street_d` | a small kiosk-like shop with a short awning (2.4 m) |
| `street_<id>_sign` | the sign's blank face (UV0 0–1, u across, v up), for a `CanvasTexture` from a client's data; left off when a shop has no client |
| `street_pavement` | a 1.2 m pavement tile (slab + kerb), instanced under the variants |

`extras.width` / `extras.height` give each variant's size; `src/features/film/street.ts`
`VARIANT_WIDTH` must match (tested).

## Dressing by slot

`COLOR_0` is not a colour. **R = slot / 15** names the part, **G** is a seed
(per window). One shader dresses any variant from data
(`src/features/film/scene/Street.ts`, `slotPalette`):

| Slot | Part | | Slot | Part |
|---|---|---|---|---|
| 0 | facade | | 6 | shutter |
| 1 | trim (pilasters, cornice, frames, sills) | | 7 | sign board |
| 2, 3 | awning stripes A / B | | 8 | upper windows (lit by seed) |
| 4 | door | | 10 | pavement |
| 5 | shop window glass | | 11 | kerb |

## Lightmap

One 1024² atlas for every node, sampled with **TEXCOORD_1**; same encoding as
the shop kit (`irradiance / K`, sRGB-encoded, `flipY = false`, `channel = 1`).
`K` is `scene.extras.lightmapIntensity`; lit colour = albedo × texel × K.
Baked under a sun and a sky (light that does not depend on position), each
variant apart from the others, so a variant reads the same wherever it stands.
