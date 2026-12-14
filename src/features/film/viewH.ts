import { FILM_HEIGHT_VH } from '@/content/story';

/**
 * One large-viewport height (1 lvh) in px: what the film's progress is read against (Task 6d fix round 1, I1). The
 * film is FILM_HEIGHT_VH lvh tall (globals.css), so this is its height over that. A phone's URL bar showing or hiding
 * changes `innerHeight` mid-scroll, never this: reading progress against `innerHeight` turned the bar's slide into a
 * "resize" and a scroll jump that cancelled an iPhone's momentum. On a desktop the two are equal. Without the film
 * (the calm page), `innerHeight`.
 */
export function viewH(): number {
  const stage = document.documentElement.dataset.stage;
  const film = stage === 'static' || stage === 'failed' ? null : document.querySelector<HTMLElement>('[data-film]');
  const h = film?.getBoundingClientRect().height ?? 0;
  return h > 0 ? h / FILM_HEIGHT_VH : window.innerHeight;
}
