'use client';

import type { CaseSlug } from '@/content/showcase';
import { openInspect } from './inspectStore';

/**
 * "Ver de cerca" on a project card: the keyboard and assistive-tech way into
 * the same inspect a click on the shop window opens (spec §8.2). The focus comes
 * back here when the dialog closes. A quiet text action like "Leer el caso",
 * so the phone card keeps to its ~40% of the view; the small screen glyph
 * says it opens something rather than leaving the page.
 */
export function InspectButton({ id, label, name }: { id: CaseSlug; label: string; name: string }) {
  return (
    <button
      type="button"
      className="link-quiet inline-flex min-h-11 cursor-pointer items-center gap-2 font-text text-[1.0625rem] font-bold text-ink underline md:min-h-6"
      onClick={(event) => openInspect(id, event.currentTarget)}
    >
      <svg aria-hidden="true" viewBox="0 0 20 16" className="h-[0.9em] w-auto flex-none" fill="none" stroke="currentColor" strokeWidth="1.8">
        <rect x="1.5" y="1.5" width="17" height="10.5" rx="1.5" />
        <path d="M7 14.5h6" strokeLinecap="round" />
      </svg>
      {label}
      <span className="sr-only"> {name}</span>
    </button>
  );
}
