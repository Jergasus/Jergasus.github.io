'use client';

import { useEffect } from 'react';

/** The heading of a stage stop: every section's h1/h2 carries tabIndex -1. */
function stopHeading(hash: string): HTMLElement | null {
  const id = decodeURIComponent(hash.replace(/^#/, ''));
  if (!id) return null;
  const stop = document.querySelector(`[data-stage-stop="${CSS.escape(id)}"]`);
  return stop?.querySelector<HTMLElement>('h1[tabindex="-1"], h2[tabindex="-1"]') ?? null;
}

/**
 * On a deep link and after an in-page jump (the section index, "back to the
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
    // A deep link (/#sakurai): the browser is already scrolling there, but
    // with `scroll-behavior: smooth` it glides down from the top, and the 3D
    // camera would walk in from the entrance with it (Review Focus 1). Land at
    // once instead. Only on a fresh navigation: a reload or a Back keeps the
    // scroll position the browser restored.
    const [navigation] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
    if (window.location.hash && navigation?.type === 'navigate') {
      const id = decodeURIComponent(window.location.hash.slice(1));
      document.getElementById(id)?.scrollIntoView({ behavior: 'instant', block: 'start' });
    }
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
