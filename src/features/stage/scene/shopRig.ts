import {
  Color,
  DataTexture,
  Group,
  LinearFilter,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  RGBAFormat,
  SRGBColorSpace,
  Vector3,
  type BufferGeometry,
  type Material,
} from 'three';
import { SECTION_ORDER, type Backdrop, type Dressing, type SectionId } from '@/content/showcase';
import { handoff, type StageFrame } from '../director';
import { bakedMaterial, type BakedMaterial } from './bakedMaterial';
import { radialMaterial, type RadialMaterial } from './glowMaterial';
import type { ShopKit } from './kit';
import { emptyPalette, lerpPalette, palettes, type Palette } from './palette';

/*
 * The live shop, built once per mount from the kit (public/shop/README.md) and
 * moved by the director's frame. Imperative three.js, outside React: the scene
 * components own a rig through a ref and write to it every frame.
 *
 * Hierarchy (the pose moves `root`; `inner` puts the footprint centre at the origin so the shop turns about it):
 *   root ─ inner ─ body   shell, facade, trim, awning, door, shutters, interior
 *                ├ plan   plinth + blueprint (explode: back-left)
 *                ├ front  sign, window glass, light cards (explode: forward-right)
 *                └ shadow a soft contact shadow under the plinth
 */

/** The shop is 3.41 m deep with its front at z = 0: its footprint centre. */
const CENTRE_Z = 3.41 / 2;
/** README "Explode": build_shop.py's offsets, Blender (x, y, z) → three (x, z, −y). */
export const PLAN_OFFSET = new Vector3(-2.3, -0.2, -3.2);
export const FRONT_OFFSET = new Vector3(2.4, 0.45, 3.0);
/** README pivots: the door swings out toward the camera, up to 78°; a raised shutter keeps 5% (its roll). */
const DOOR_OPEN = (78 * Math.PI) / 180;
const SHUTTER_ROLL = 0.95;

type BakedPart =
  | 'plinth'
  | 'shell'
  | 'facade'
  | 'pilasters'
  | 'cornice'
  | 'window_frame'
  | 'door'
  | 'door_frame'
  | 'awning'
  | 'sign_board'
  | 'shutter_window'
  | 'shutter_door'
  | 'interior';

const BODY: readonly BakedPart[] = [
  'shell',
  'facade',
  'pilasters',
  'cornice',
  'window_frame',
  'door',
  'door_frame',
  'awning',
  'shutter_window',
  'shutter_door',
  'interior',
];

/** Which palette colour tints each baked part (README "Suggested tint"). */
const TINT: Record<Exclude<BakedPart, 'awning' | 'interior'>, keyof Palette> = {
  plinth: 'plinth',
  shell: 'facade',
  facade: 'facade',
  sign_board: 'facade',
  pilasters: 'trim',
  cornice: 'trim',
  window_frame: 'trim',
  door: 'door',
  door_frame: 'trim',
  shutter_window: 'trim',
  shutter_door: 'trim',
};

/** The baked parts tinted from the palette, listed once (no per-frame key list). */
const TINTED = Object.keys(TINT) as (keyof typeof TINT)[];

/*
 * The light on the clay. Night (the hero, lights 0) is a very dim, cool
 * multiplier of the bake: the facade nearly disappears into the navy and the
 * cursor light makes the scene (esc-1). With the lights on it is the bake as
 * is. The room behind the window has its own warm light that comes on with
 * `lights`.
 */
const NIGHT = new Color(0.011, 0.017, 0.045);
const DAY = new Color(1, 1, 1);
/**
 * The time of day by beat, on top of `lights`: the opening is dusk (esc-2),
 * the contact beat night again (esc-6), so the walls dim and cool and the
 * lit sign, the room and the open door carry the light. Others are day.
 */
const MOOD: Partial<Record<SectionId, Color>> = {
  opening: new Color(0.28, 0.31, 0.5),
  // The terracotta block bounces a warm pink onto the cream clay (esc-4).
  'los-3-toboganes': new Color(1, 0.9, 0.84),
  contact: new Color(0.12, 0.13, 0.24),
};
const ROOM_OFF = new Color(0.05, 0.05, 0.08);
const ROOM_ON = new Color(1.2, 1.02, 0.82);
/** The window glass: nearly clear over the lit room; dark and opaque where a site plays (Task 7 puts the clip there). */
const GLASS = { clear: 0.14, screen: 1 } as const;
const BLUEPRINT = '#7f9fe8';
/** The lit floor, additive over the section colour: a cool moonlit band at night, a soft warm one lit. */
const FLOOR_NIGHT = new Color(0.05, 0.08, 0.2);
const FLOOR_LIT = new Color(0.16, 0.14, 0.13);
const STRIPES = 11;
const STRIPE_PX = 8;

export interface ShopRig {
  kit: ShopKit;
  root: Group;
  inner: Group;
  body: Group;
  plan: Group;
  front: Group;
  /** The baked parts' meshes, by kit node name. */
  parts: Record<BakedPart, Mesh<BufferGeometry, BakedMaterial>>;
  /** The window glass (Task 7 plays the clip on it). */
  window: Mesh<BufferGeometry, MeshBasicMaterial>;
  blueprint: Mesh<BufferGeometry, MeshBasicMaterial>;
  shadow: Mesh<PlaneGeometry, RadialMaterial>;
  /** The lit floor band the shop stands in (the renders' studio floor), additive. */
  floor: Mesh<PlaneGeometry, RadialMaterial>;
  /** The current baked-light multipliers: body, room, and the sign board's (shared with the sign paint). */
  ambient: { body: Color; room: Color; sign: Color };
  /** The colours on screen this frame. */
  palette: Palette;
  palettes: Record<Dressing, Palette>;
  /** Local (inner) z of the facade's front plane, for the cursor light. */
  facadeZ: number;
  dispose: () => void;
}

function stripeTexture(): DataTexture {
  const data = new Uint8Array(STRIPES * STRIPE_PX * 4);
  const texture = new DataTexture(data, STRIPES * STRIPE_PX, 1, RGBAFormat);
  texture.colorSpace = SRGBColorSpace;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

const rgb = { r: 0, g: 0, b: 0 };
/** Paints the awning stripes (README: stripe i is floor(u × 11); even = awning[0], odd = awning[1]). Only when they changed. */
function paintStripes(texture: DataTexture, a: Color, b: Color, last: { a: number; b: number }): void {
  const ha = a.getHex();
  const hb = b.getHex();
  if (ha === last.a && hb === last.b) return;
  last.a = ha;
  last.b = hb;
  const data = texture.image.data as Uint8Array;
  for (let i = 0; i < STRIPES * STRIPE_PX; i++) {
    (Math.floor(i / STRIPE_PX) % 2 === 0 ? a : b).getRGB(rgb, SRGBColorSpace);
    data[i * 4] = Math.round(rgb.r * 255);
    data[i * 4 + 1] = Math.round(rgb.g * 255);
    data[i * 4 + 2] = Math.round(rgb.b * 255);
    data[i * 4 + 3] = 255;
  }
  texture.needsUpdate = true;
}

export function createShopRig(kit: ShopKit, backdrops: Record<Backdrop, string>): ShopRig {
  const node = (name: string) => {
    const mesh = kit.nodes.get(name);
    if (!mesh) throw new Error(`shop.glb has no node "${name}"`);
    return mesh;
  };
  const materials: Material[] = [];
  const own = <M extends Material>(m: M) => (materials.push(m), m);

  const root = new Group();
  root.name = 'shop';
  const inner = new Group();
  inner.position.z = CENTRE_Z;
  const body = new Group();
  const plan = new Group();
  const front = new Group();
  inner.add(body, plan, front);
  root.add(inner);

  const stripes = stripeTexture();
  const parts = {} as ShopRig['parts'];
  const make = (name: BakedPart): Mesh<BufferGeometry, BakedMaterial> => {
    const source = node(name);
    const material = own(bakedMaterial('#ffffff', kit.lightMap, kit.k));
    if (name === 'awning') material.map = stripes;
    if (name === 'interior') material.vertexColors = true;
    const mesh = new Mesh(source.geometry, material);
    mesh.name = name;
    // Pivots (door, shutters) carry their node translation; every other node is identity.
    mesh.position.copy(source.position);
    mesh.quaternion.copy(source.quaternion);
    return mesh;
  };
  for (const name of BODY) body.add((parts[name] = make(name)));
  plan.add((parts.plinth = make('plinth')));
  front.add((parts.sign_board = make('sign_board')));

  const glass = own(new MeshBasicMaterial({ color: '#000000', transparent: true, opacity: GLASS.clear, depthWrite: false }));
  const pane = new Mesh(node('window_screen').geometry, glass);
  pane.name = 'window_screen';
  front.add(pane);

  const blueprint = new Mesh(
    node('layer_blueprint').geometry,
    own(new MeshBasicMaterial({ color: BLUEPRINT, transparent: true, opacity: 0, toneMapped: false })),
  );
  blueprint.name = 'layer_blueprint';
  plan.add(blueprint);

  // The lit floor: a broad, flat pool of light on the ground around and behind the shop. Seen from 6°
  // up it reads as the bright floor band of the renders, and it moves and scales with the shop.
  const floor = new Mesh(new PlaneGeometry(24, 12), own(radialMaterial()));
  floor.name = 'floor-light';
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(0, -0.02, -1.5);
  floor.renderOrder = -2;
  inner.add(floor);

  // A soft dark patch under the plinth so the shop sits on the colour block (esc-3, esc-4).
  const shadow = new Mesh(new PlaneGeometry(7.2, 5.2), own(radialMaterial(true)));
  shadow.name = 'contact-shadow';
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.set(0.2, -0.01, 0.25);
  shadow.renderOrder = -1;
  inner.add(shadow);

  const facade = node('facade');
  facade.geometry.computeBoundingBox();

  return {
    kit,
    root,
    inner,
    body,
    plan,
    front,
    parts,
    window: pane,
    blueprint,
    shadow,
    floor,
    ambient: { body: new Color(1, 1, 1), room: new Color(1, 1, 1), sign: new Color(1, 1, 1) },
    palette: emptyPalette(),
    palettes: palettes(backdrops),
    facadeZ: facade.geometry.boundingBox!.max.z,
    dispose: () => {
      for (const m of materials) m.dispose();
      stripes.dispose();
      shadow.geometry.dispose();
      floor.geometry.dispose();
      // The kit's geometry and lightmap are shared with later mounts: never disposed here.
    },
  };
}

const stripesShown = new WeakMap<ShopRig, { a: number; b: number }>();
const smooth = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));

/** Poses, opens, explodes and colours the shop for a frame. No allocation. */
export function applyFrame(rig: ShopRig, f: StageFrame, glass: { opacity: number }): void {
  const { pose } = f;
  rig.root.position.set(pose.position[0], pose.position[1], pose.position[2]);
  rig.root.rotation.y = pose.rotationY;
  rig.root.scale.setScalar(Math.max(pose.scale, 1e-4));
  rig.root.visible = pose.scale > 1e-3;
  if (!rig.root.visible) return;

  const { parts } = rig;
  const up = 1 - SHUTTER_ROLL * f.shutter;
  parts.shutter_window.scale.y = up;
  parts.shutter_door.scale.y = up;
  parts.door.rotation.y = f.door * DOOR_OPEN;
  rig.plan.position.copy(PLAN_OFFSET).multiplyScalar(f.explode);
  rig.front.position.copy(FRONT_OFFSET).multiplyScalar(f.explode);
  rig.blueprint.material.opacity = smooth(f.explode / 0.35);
  parts.plinth.material.userData.lift.value = 0.85 * smooth(f.explode / 0.5);
  // The door's inner face was inside the bake's dark: an open door gets an even light (the room's).
  parts.door.material.userData.lift.value = 0.6 * smooth(f.door / 0.4);
  // So was the frieze behind the sign board, bared when the board floats away.
  parts.facade.material.userData.lift.value = 0.45 * smooth(f.explode / 0.5);
  rig.blueprint.visible = f.explode > 0.002;

  const p = lerpPalette(
    rig.palette,
    rig.palettes[f.dressing],
    rig.palettes[f.dressingTo],
    f.dressingTo === f.dressing ? 0 : f.dressingMix,
  );
  rig.ambient.body.lerpColors(NIGHT, DAY, f.lights).multiply(mood(f));
  rig.ambient.room.lerpColors(ROOM_OFF, ROOM_ON, f.lights);
  for (const name of TINTED) {
    const m = parts[name].material;
    m.color.copy(p[TINT[name]]);
    m.userData.ambient.value.copy(rig.ambient.body);
  }
  parts.awning.material.userData.ambient.value.copy(rig.ambient.body);
  parts.interior.material.userData.ambient.value.copy(rig.ambient.room);
  let last = stripesShown.get(rig);
  if (!last) stripesShown.set(rig, (last = { a: -1, b: -1 }));
  paintStripes(parts.awning.material.map as DataTexture, p.awningA, p.awningB, last);

  rig.window.material.color.copy(p.window);
  rig.window.material.opacity = glass.opacity;

  // The contact shadow, clearly there (esc-3, esc-4); it thins as the plinth floats away in the explode.
  rig.shadow.material.uniforms.uOpacity.value = 0.72 * (1 - 0.6 * f.explode);
  // The floor light: faint and cool at night, warmer and brighter with the lights on.
  rig.floor.material.uniforms.uColor.value.lerpColors(FLOOR_NIGHT, FLOOR_LIT, f.lights);

  // The floating sign board of the explode reads as a lit sign on a greyer board.
  rig.ambient.sign.copy(rig.ambient.body).multiplyScalar(Math.max(0.22, 1 - 1.1 * f.explode));
  parts.sign_board.material.userData.ambient.value.copy(rig.ambient.sign);
}

/** The glass's target opacity for a frame: clear over the room, opaque where a site plays and as the floating screen of the explode. */
export const glassTarget = (f: StageFrame) => (f.screen ? GLASS.screen : GLASS.clear + (GLASS.screen - GLASS.clear) * smooth(f.explode / 0.5));

const moodColor = new Color();
/** The time-of-day multiplier for the frame's section, blended into the next one's like the backdrop. */
function mood(f: StageFrame): Color {
  const i = SECTION_ORDER.indexOf(f.section);
  const here = MOOD[f.section] ?? DAY;
  const next = MOOD[SECTION_ORDER[Math.min(i + 1, SECTION_ORDER.length - 1)]] ?? DAY;
  return moodColor.lerpColors(here, next, handoff(f.progress));
}
