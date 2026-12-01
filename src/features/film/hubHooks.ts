import { HUB, pickable } from './hub';
import { filmState } from './state';

/*
 * What choosing a slot on the plaza does (spec §8f/§8g). Stubs for now, the
 * one place a tap, a click and the keyboard list all call: Task 5 builds the
 * shop stories behind `onEnterShop`, Task 5b the light-up finale behind
 * `onLightUp`.
 */

/** A lit stall was chosen: its story (Task 5). */
export function onEnterShop(slug: string): void {
  filmState.hub.entered = slug;
}

/** The dark stall was chosen: your business lights up (Task 5b). */
export function onLightUp(): void {
  filmState.finale = 'requested';
}

/** Chooses the pickable slot at `index` (the dark one lights up, any other is entered). */
export function chooseSlot(index: number): void {
  const slot = pickable(HUB)[index];
  if (!slot) return;
  if (slot.kind === 'dark') onLightUp();
  else if (slot.slug) onEnterShop(slot.slug);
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
