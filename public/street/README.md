# public/street

`street.glb` is the street kit, built by `art/blender/build_street.py` (its module
docstring is the full contract) and compressed by `npm run street`
(`scripts/optimize-street.mjs`). `src/features/street/assets.test.ts` guards it.

## Format

- glTF binary, `EXT_meshopt_compression` + `KHR_mesh_quantization` (int8 normals,
  uint8 colours, uint16 UVs, float32 positions). No Draco, no textures, no
  materials: the web scene brings its own.
- Decode with the bundled `three/examples/jsm/libs/meshopt_decoder.module.js`
  (`GLTFLoader.setMeshoptDecoder`). Never a CDN decoder.
- Load it through `loadKit()` in `src/features/street/scene/kit.ts`, which caches
  it and prepares every geometry (see "In three.js" below).

## Axes and units

- 1 unit = 1 m, three.js axes: +y up. The street (layout.ts) runs down -z.
- Every mesh node has an identity transform: use `node.geometry` as is and place
  it yourself.
- Every kit piece **faces +X**. A stall's counter front is at x = 0 and its body
  runs to -X. `stallPlacement()` turns it toward the street (rotation 0 on the
  left, π on the right). The torii and the shrine turn by -π/2 to face +z.

## Nodes

| Node | What it is |
|---|---|
| `yatai_base` | The stall: cart, counter, posts, striped canopy, roof sign. Has the `anchor_*` children below. |
| `noren_panel` | One curtain panel, white (tint it in code), hangs down 0.58 m from its origin. |
| `screen_slot` | 1.0 × 0.6 m plane facing +X with 0–1 UVs, standing on its bottom edge. |
| `prop_sweets`, `prop_games`, `prop_omikuji`, `prop_ball`, `prop_masks` | Counter props, origin at their base centre. |
| `prop_closed_shutter` | The lowered curtain of the empty stall, hangs from `anchor_shutter`. |
| `torii`, `shrine` | The end of the street. |
| `lantern` | A chōchin hanging ~0.45 m below its origin (the hook). |
| `ground_tile` | 4 × 4 m of packed earth, centred, with a kerb along its -X edge. |
| `bg_stall_silhouette` | Low-detail stall for the second row. |
| `person_a` … `person_d` | Festival-goers, feet at y = 0. |
| `goldfish`, `omikuji_paper`, `ball`, `incense` | Life props (Task 10). |

`yatai_base` anchors (stall-local): `anchor_screen`, `anchor_prop` (both on the
1.0 m counter top), `anchor_noren_0..3` (the hang line), `anchor_shutter`,
`anchor_lantern_0..1` (canopy corners; 0 is the white lantern, 1 the red one) and
`anchor_sign` (the roof sign's paper face).

## Vertex colour alpha is a MOTION WEIGHT, not opacity

Colours are vertex colours (`COLOR_0`, linear RGBA). The **alpha channel is a
motion weight**: 0 = rigid, 1 = moves most.

- People: height, 0 at the feet to 1 at the top of the head.
- `noren_panel`, `prop_closed_shutter`, `omikuji_paper`: 0 at the hang line, 1 at the hem.
- `prop_masks`: 0 at each peg, 1 at each chin (the board is 0).
- `goldfish`: 0 at the head, 1 at the tail tip.
- Everything else: 0.

No material may ever read it as transparency.

## In three.js (after `loadKit()`)

`splitMotion()` moves that alpha out of the colour, so each kit geometry has:

- `color`: RGB only (`itemSize` 3). Materials with `vertexColors: true` see no alpha.
- `motion`: float, the weight above. Wind and idle shaders read this attribute.
- `outlineNormal`: smoothed normals for the inverted-hull ink outline (the kit is
  flat-shaded, so the hull cannot use `normal`). `withOutline()` in
  `scene/outline.ts` uses it.
