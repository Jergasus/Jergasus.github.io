'use client';

import { useEffect } from 'react';

/** The heading of a street stop: every section's h1/h2 carries tabIndex -1. */
function stopHeading(hash: string): HTMLElement | null {
  const id = decodeURIComponent(hash.replace(/^#/, ''));
  if (!id) return null;
  const stop = document.querySelector(`[data-street-stop="${CSS.escape(id)}"]`);
  return stop?.querySelector<HTMLElement>('h1[tabindex="-1"], h2[tabindex="-1"]') ?? null;
}

/**
 * On a deep link and after an in-page jump (the stall index, "back to the
 * entrance"), focus follows the scroll to the stop's heading, so a keyboard
 * visitor's next Tab continues from there (Review Focus 5). The browser does
 * the scrolling; the focus never scrolls on its own.
 */
export function HeadingFocus() {
  useEffect(() => {
    const focus = () => stopHeading(window.location.hash)?.focus({ preventScroll: true });
    const onClick = (event: MouseEvent) => {
      const link = (event.target as Element | null)?.closest?.('a[href^="#"]');
      // Same hash again fires no hashchange: focus it here.
      if (link && link.getAttribute('href') === window.location.hash) focus();
    };
    // A deep link (/#sakurai): the browser already scrolled there on load.
    focus();
    window.addEventListener('hashchange', focus);
    document.addEventListener('click', onClick);
    return () => {
      window.removeEventListener('hashchange', focus);
      document.removeEventListener('click', onClick);
    };
  }, []);
  return null;
}
