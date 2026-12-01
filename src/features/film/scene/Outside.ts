import { Color, Group, Vector3 } from 'three';
import { dressingOf } from '@/content/dressings';
import { FEATURED } from '@/content/story';
import type { Locale } from '@/i18n/routing';
import type { ShopKit } from '@/features/stage/scene/kit';
import type { HubSlot } from '../hub';
import type { FilmFrame } from '../timeline';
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
 */

/** The outside's night light at its full strength: a cool dusk, so the walls read and the lit windows carry it. */
const OUTSIDE_AMBIENT = new Color(0.1, 0.11, 0.2);
/** The lead shop is lit, its walls a touch brighter than the stalls'. */
const LEAD_AMBIENT = new Color(0.13, 0.13, 0.22);
const tmp = new Color();

export interface Outside {
  group: Group;
  venue: HubVenue | null;
  setVenue(kit: StreetKit, slots: readonly HubSlot[], fog: Color): void;
  update(frame: FilmFrame, time: number, camera: { position: Vector3 }, lite: boolean, hover: number, flicker: number): void;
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

  const api: Outside = {
    group,
    venue: null,
    setVenue(streetKit, slots, fog) {
      if (api.venue) return;
      api.venue = createHubVenue(streetKit, slots, locale, fog);
      group.add(api.venue.group);
    },
    update(f, time, camera, lite, hover, flicker) {
      const on = f.street > 0;
      group.visible = on;
      if (!on) return;
      tmp.lerpColors(NIGHT_AMBIENT, LEAD_AMBIENT, f.street);
      // The lead brightens like any stall under a hover (its index is 0: the first you can choose).
      const lift = hover === 0 ? 1.6 : 1;
      for (const m of lead.walls) m.userData.ambient.value.copy(tmp).multiplyScalar(lift);
      lead.paint.userData.ambient.value.copy(tmp).multiplyScalar(2.2 * lift);
      lead.light(1);
      lead.glass.uniforms.uTime.value = time;
      // The window still glows as the camera comes out through it.
      lead.glass.uniforms.uGlow.value = f.exitGlass;
      lead.glass.uniforms.uSheen.value = -0.5;
      lead.halo.uniforms.uStrength.value = 0.28;
      api.venue?.update({ light: f.street, ambient: OUTSIDE_AMBIENT, camera, lite, hover, flicker });
    },
    showAll(on) {
      group.visible = on;
    },
    dispose() {
      lead.dispose();
      api.venue?.dispose();
    },
  };
  return api;
}
