import { Color, Group, Vector3 } from 'three';
import { FEATURED } from '@/content/story';
import { dressingOf } from '@/content/dressings';
import type { Locale } from '@/i18n/routing';
import type { ShopKit } from '@/features/stage/scene/kit';
import { NEXT_SHOP_X, STREET } from '../street';
import { WINDOW, type FilmFrame, type Layout } from '../timeline';
import type { Shot } from './Build';
import { NIGHT_AMBIENT, createShopfront, type Shopfront } from './Night';
import { createPaper, type Paper } from './Paper';
import { PAVEMENT, createStreet, type Street, type StreetKit } from './Street';

/*
 * Beat 5, out one window and into the next (spec §6): everything the camera
 * meets after it leaves the first site's blueprint. The first featured shop
 * (the night shop, now dressed as the client it was all along), the night
 * street (the street kit, lazy), the second featured shop with its window to
 * dive through, and past that glass its paper space, where the next site
 * unfolds (Paper.ts). The featured shops are dressed from their project data
 * (FEATURED, story.ts). All of it follows the frame.
 */

/** The street's night light at its full strength: a cool dusk, so the walls read and the lit windows carry it. */
const STREET_AMBIENT = new Color(0.1, 0.11, 0.2);
/** The two featured shops are lit, their walls a touch brighter than the neighbours'. */
const SHOP_AMBIENT = new Color(0.13, 0.13, 0.22);
const tmp = new Color();

export interface NextWorld {
  group: Group;
  paper: Paper;
  street: Street | null;
  setStreet(kit: StreetKit, fog: Color): void;
  setShot(layout: Layout, shot: Shot): void;
  /** The next page folded blank while its shot loads (a deep link straight to beat 5). */
  setBlank(layout: Layout, slices: Shot['slices']): void;
  update(frame: FilmFrame, time: number, camera: { position: Vector3 }, lite: boolean, disarm: number): void;
  /** Shows everything once, so the renderer can compile it before the camera gets there. */
  showAll(on: boolean): void;
  dispose(): void;
}

export function createNext(kit: ShopKit, locale: Locale): NextWorld {
  const group = new Group();
  group.name = 'next';
  // The featured cases' dressings come with their data (dressings.ts; Task 4 makes every client a shop).
  // A featured case without its dressing yet gets a plain, unsigned shop: never a crash, never another's sign.
  const shopFor = (slug: string | undefined) => {
    const dressing = slug ? dressingOf(slug) : null;
    return createShopfront(kit, dressing ?? 'neutral', locale, 0.85, PAVEMENT, dressing !== null);
  };
  const first = shopFor(FEATURED[0]);
  const second = shopFor(FEATURED[1]);
  second.group.position.x = NEXT_SHOP_X;
  const shops: Shopfront[] = [first, second];
  const outside = new Group();
  outside.add(first.group, second.group);
  outside.visible = false;
  const paper = createPaper();
  group.add(outside, paper.group);
  /** Where the lit windows throw their light on the road: x, z and strength. */
  const pools: [Vector3, Vector3] = [new Vector3(WINDOW.x, 0.6, 1), new Vector3(NEXT_SHOP_X + WINDOW.x, 0.6, 1)];

  const api: NextWorld = {
    group,
    paper,
    street: null,
    setStreet(streetKit, fog) {
      if (api.street) return;
      api.street = createStreet(streetKit, STREET, fog);
      outside.add(api.street.group);
    },
    setShot(layout, shot) {
      paper.setShot(layout, shot);
    },
    setBlank(layout, slices) {
      paper.setBlank(layout, slices);
    },
    update(f, time, camera, lite, disarm) {
      const on = f.street > 0;
      outside.visible = on;
      if (on) {
        for (const shop of shops) {
          tmp.lerpColors(NIGHT_AMBIENT, SHOP_AMBIENT, f.street);
          for (const m of shop.walls) m.userData.ambient.value.copy(tmp);
          shop.paint.userData.ambient.value.copy(tmp).multiplyScalar(2.2);
          shop.light(1);
          shop.glass.uniforms.uTime.value = time;
        }
        // The first window still glows as we come out through it; the next one draws us in.
        first.glass.uniforms.uGlow.value = f.exitGlass;
        first.glass.uniforms.uSheen.value = -0.5;
        first.halo.uniforms.uStrength.value = 0.28;
        second.glass.uniforms.uGlow.value = f.nextGlass;
        second.glass.uniforms.uSheen.value = f.nextSheen;
        second.halo.uniforms.uStrength.value = f.nextHalo;
        api.street?.update(f.street, STREET_AMBIENT, camera, lite, pools);
      }
      paper.update(f, disarm, time);
    },
    showAll(on) {
      outside.visible = on;
      paper.showAll(on);
    },
    dispose() {
      for (const shop of shops) shop.dispose();
      api.street?.dispose();
      paper.dispose();
    },
  };
  return api;
}
