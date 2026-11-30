'use client';

import { useEffect, useState } from 'react';
import type { SectionId } from '@/content/showcase';

export interface IndexItem {
  id: SectionId;
  label: string;
}

/** True when the element's box overlaps the viewport right now. */
function onScreen(element: Element): boolean {
  const box = element.getBoundingClientRect();
  return box.bottom > 0 && box.top < window.innerHeight;
}

/**
 * The slim index of the page (spec §8.2): one dot per section, the current
 * one drawn longer. Plain in-page links, so the browser scrolls and
 * HeadingFocus moves the focus to the section's heading. It also watches the
 * sections for the one CSS-only reveal: a section's copy rises once as it
 * enters (globals.css, `[data-rise]`), never under reduced motion.
 */
export function SectionIndex({ items, label }: { items: IndexItem[]; label: string }) {
  const [current, setCurrent] = useState<SectionId>(items[0].id);

  useEffect(() => {
    const sections = items
      .map(({ id }) => document.getElementById(id))
      .filter((node): node is HTMLElement => node !== null);

    // The section that crosses a line 40% down the view is the current one.
    const line = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) setCurrent(() => entry.target.id as SectionId);
        }
      },
      { rootMargin: '-40% 0px -59% 0px' },
    );
    sections.forEach((section) => line.observe(section));

    // Reveal: what is already on screen is marked at once, so nothing that
    // was painted disappears; the rest rises as it comes in.
    const html = document.documentElement;
    const reveal = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          entry.target.setAttribute('data-inview', '');
          reveal.unobserve(entry.target);
        }
      },
      { rootMargin: '0px 0px -12% 0px' },
    );
    const motion = window.matchMedia('(prefers-reduced-motion: no-preference)').matches;
    if (motion) {
      for (const section of sections) {
        if (onScreen(section)) section.setAttribute('data-inview', '');
        else reveal.observe(section);
      }
      html.dataset.reveal = '';
    }

    return () => {
      line.disconnect();
      reveal.disconnect();
      delete html.dataset.reveal;
    };
  }, [items]);

  return (
    <nav data-section-index aria-label={label} className="section-index pointer-events-auto">
      <ol className="glass">
        {items.map(({ id, label: name }) => (
          <li key={id}>
            <a href={`#${id}`} aria-current={id === current ? 'true' : undefined}>
              <span className="section-index__label">{name}</span>
            </a>
          </li>
        ))}
      </ol>
    </nav>
  );
}
