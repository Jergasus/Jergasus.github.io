import { AdditiveBlending, Color, Group, Mesh, PlaneGeometry, ShaderMaterial, Vector3 } from 'three';
import { dressingOf } from '@/content/dressings';
import { FEATURED } from '@/content/story';
import type { Locale } from '@/i18n/routing';
import type { ShopKit } from '@/features/stage/scene/kit';
import { slotPoint, type HubSlot } from '../hub';
import { STALL_WINDOW } from '../shopTimeline';
import type { FilmFrame } from '../timeline';
import { COLORSPACE, WARM_LINEAR } from './common';
import { createHubVenue, type HubVenue } from './Hub';
import { NIGHT_AMBIENT, createShopfront } from './Night';
import { PAVEMENT, type StreetKit } from './Street';

/*
 * Act 2, outside the site's window (spec §8f/§8g): everything the camera
 * meets once it comes back out through the glass. The lead shop (featured[0],
 * the night shop dressed as the client it was all along, the shop kit) and
 * the hub's venue around it (Hub.ts, lazy: the street kit), all lit as the
 * camera comes out and dimmed back as it returns. It follows the frame; the
 * hover and the flicker are interaction state the scene hands it.
 *
 * A stall's story (shopTimeline.ts) dives through its window: the lead's own
 * glass turns to light for it (as the night shop's did), and any other
 * stall's window gets a pane of warm light over it, as strong as the frame's
 * glass on the way in (and its exit glow on the way out), so the camera always
 * passes through light.
 */

/** A window turned to light: warm, hotter at its middle, soft at its edges. */
const paneMaterial = () =>
  new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    // Over the window it stands behind (its glass is opaque): the camera reaches the glass, never this.
    depthTest: false,
    blending: AdditiveBlending,
    toneMapped: false,
    uniforms: { uStrength: { value: 0 }, uWarm: { value: WARM_LINEAR.clone() } },
    vertexShader: /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform float uStrength; uniform vec3 uWarm; varying vec2 vUv;
      void main(){
        vec2 c = abs(vUv - 0.5) * 2.0;
        float edge = 1.0 - smoothstep(0.86, 1.0, max(c.x, c.y));
        float core = 0.75 + 0.25 * exp(-dot(c, c) * 1.5);
        gl_FragColor = vec4(uWarm * core * edge * uStrength * 1.15, 1.0);
        ${COLORSPACE}
      }`,
  });

/** The outside's night light at its full strength: a cool dusk, so the walls read and the lit windows carry it. */
const OUTSIDE_AMBIENT = new Color(0.1, 0.11, 0.2);
/** The lead shop is lit, its walls a touch brighter than the stalls'. */
const LEAD_AMBIENT = new Color(0.13, 0.13, 0.22);
const tmp = new Color();

export interface Outside {
  group: Group;
  venue: HubVenue | null;
  setVenue(kit: StreetKit, slots: readonly HubSlot[], fog: Color): void;
  /** `target`: the stall whose story plays (its window takes the frame's glass), null on the film. */
  update(frame: FilmFrame, time: number, camera: { position: Vector3 }, lite: boolean, hover: number, flicker: number, target?: HubSlot | null): void;
  /** Shows everything once, so the renderer can compile it before the camera gets there. */
  showAll(on: boolean): void;
  dispose(): void;
}

export function createOutside(kit: ShopKit, locale: Locale): Outside {
  const group = new Group();
  group.name = 'outside';
  // A featured case without its dressing yet gets a plain, unsigned shop: never a crash, never another's sign.
  const dressing = FEATURED[0] ? dressingOf(FEATURED[0]) : null;
  const lead = createShopfront(kit, dressing ?? 'neutral', locale, 0.85, PAVEMENT, dressing !== null);
  group.add(lead.group);
  group.visible = false;
  const pane = new Mesh(new PlaneGeometry(1, 1), paneMaterial());
  pane.name = 'stall-pane';
  pane.renderOrder = 10;
  pane.visible = false;
  group.add(pane);
  let paneFor: HubSlot | null = null;
  const at: [number, number, number] = [0, 0, 0];
  /**
   * Puts the pane over a stall's window (its slot's frame), a little behind the glass: the camera goes
   * right up to the glass, and the pane must still be ahead of it there (past the near plane) to fill the view.
   */
  const placePane = (slot: HubSlot) => {
    const w = STALL_WINDOW[slot.variant] ?? STALL_WINDOW.a!;
    slotPoint(slot, w.x, w.y, w.z - 0.2, at);
    pane.position.set(at[0], at[1], at[2]);
    pane.rotation.set(0, slot.rotY, 0);
    pane.scale.set(w.w, w.h, 1);
    paneFor = slot;
  };

  const api: Outside = {
    group,
    venue: null,
    setVenue(streetKit, slots, fog) {
      if (api.venue) return;
      api.venue = createHubVenue(streetKit, slots, locale, fog);
      group.add(api.venue.group);
    },
    update(f, time, camera, lite, hover, flicker, target = null) {
      const on = f.street > 0;
      group.visible = on;
      if (!on) return;
      // A story's stall: the lead turns its own glass to light, any other gets the pane.
      const story = f.shop && target ? target : null;
      const intoLead = story?.kind === 'lead';
      const light = Math.max(f.glass, f.exitGlass);
      if (story && !intoLead && paneFor !== story) placePane(story);
      (pane.material as ShaderMaterial).uniforms.uStrength.value = story && !intoLead ? light : 0;
      pane.visible = story !== null && !intoLead && light > 0.001;
      tmp.lerpColors(NIGHT_AMBIENT, LEAD_AMBIENT, f.street);
      // The lead brightens like any stall under a hover (its index is 0: the first you can choose).
      const lift = hover === 0 ? 1.6 : 1;
      for (const m of lead.walls) m.userData.ambient.value.copy(tmp).multiplyScalar(lift);
      lead.paint.userData.ambient.value.copy(tmp).multiplyScalar(2.2 * lift);
      lead.light(1);
      lead.glass.uniforms.uTime.value = time;
      // The window still glows as the camera comes out through it (and, in its story, turns to light on the way in).
      lead.glass.uniforms.uGlow.value = intoLead ? light : f.exitGlass;
      lead.glass.uniforms.uSheen.value = intoLead ? f.sheen : -0.5;
      lead.halo.uniforms.uStrength.value = intoLead ? f.halo : 0.28;
      api.venue?.update({ light: f.street, ambient: OUTSIDE_AMBIENT, camera, lite, hover, flicker });
    },
    showAll(on) {
      group.visible = on;
      pane.visible = on;
    },
    dispose() {
      pane.geometry.dispose();
      (pane.material as ShaderMaterial).dispose();
      lead.dispose();
      api.venue?.dispose();
    },
  };
  return api;
}
