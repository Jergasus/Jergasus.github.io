import { HUB, pickable } from './hub';
import { enterShop } from './shopStore';
import { storyOf } from './shopTimeline';
import { filmState } from './state';

/*
 * What choosing a slot on the plaza does (spec §8f/§8g), the one place a tap,
 * a click and the keyboard list all call: a stall with a story steps into it
 * (shopStore.ts); the dark stall lights up (a stub: Task 5b builds the finale
 * behind `onLightUp`); a stall without a story yet (a product: no film media)
 * opens what its link opens without the film, its case page.
 */

/** The dark stall was chosen: your business lights up (Task 5b). */
export function onLightUp(): void {
  filmState.finale = 'requested';
}

/** Chooses the pickable slot at `index`; `from` (the list's button) gets the focus back on return. */
export function chooseSlot(index: number, from: HTMLElement | null = null): void {
  const slot = pickable(HUB)[index];
  if (!slot) return;
  if (slot.kind === 'dark') {
    onLightUp();
    return;
  }
  if (slot.slug && storyOf(slot.slug)) {
    enterShop(slot.slug, { from });
    return;
  }
  const link = document.querySelector<HTMLAnchorElement>(`a[data-hub-slot="${index}"]`);
  if (link?.href) window.location.assign(link.href);
}

/**
 * The plaza's list is links in the HTML (a case page or the live site, and
 * WhatsApp for your business), so it works with no JavaScript and on the
 * calm page. While the film plays they act as buttons that call the hooks.
 */
export function enhanceHubLinks(on: boolean): void {
  for (const el of document.querySelectorAll<HTMLElement>('[data-hub-slot]')) {
    if (on) el.setAttribute('role', 'button');
    else el.removeAttribute('role');
  }
}
