import { ArrowLeftIcon } from '@phosphor-icons/react/ssr';
import { getProject, type ProjectSlug } from '@/content/projects';
import { contact } from '@/content/contact';
import { localizedPath, worksPath } from '@/i18n/localized-path';
import type { Locale } from '@/i18n/routing';

/*
 * The frame every case page shares, in the home's ink language (Task 7): a paper tag with a vermilion brush stroke
 * for the way back, and at the end a washi band under a sumi brush rule, holding the neighbours and signed with the
 * red seal. The five pages are rooms of the same house: whatever world a page lives in, its door and its corridor
 * are the home's.
 */

/** The way back: a paper tag, top left, the label over a vermilion brush stroke (the plaza's woken-stall tag). */
export function FrameBack({ href, label }: { href: string; label: string }) {
  return (
    <a data-frame="back" className="case-back frame-back" href={href}>
      <ArrowLeftIcon aria-hidden="true" size={18} weight="bold" />
      <span className="frame-back__label">{label}</span>
    </a>
  );
}

type FootLabels = { previous: string; next: string; indexKicker: string; work: string; projectNav: string };

/** The way on: the previous and next case and every project, on washi under a brush rule, signed with the seal. */
export function FrameFoot({ slug, locale, order, labels }: { slug: ProjectSlug; locale: Locale; order: readonly ProjectSlug[]; labels: FootLabels }) {
  const at = order.indexOf(slug);
  const neighbours = [
    { slug: order[(at + order.length - 1) % order.length], label: labels.previous },
    { slug: order[(at + 1) % order.length], label: labels.next },
  ].filter((n) => n.slug !== slug);
  return (
    <footer data-frame="foot" className="frame-foot">
      <span data-brush-rule className="frame-foot__rule" aria-hidden="true" />
      <div className="frame-foot__inner">
        <nav className="case-more frame-foot__nav" aria-label={labels.projectNav}>
          {neighbours.map(({ slug: other, label }) => {
            const project = getProject(other);
            if (!project) return null;
            return (
              <a key={other} href={localizedPath(`/work/${other}/`, locale)} className="case-more__link">
                <span className="frame-foot__kicker">{label}</span>
                <span className="case-more__name">{project.name}</span>
              </a>
            );
          })}
          {/* The way home is named once, at the top; "all projects" is one place everywhere: the work list, with one name,
              its own (Task 6d item 12, fix round 1); the card's kicker is decoration, out of the link's name */}
          <a href={worksPath(locale)} className="case-more__link">
            <span className="frame-foot__kicker" aria-hidden="true">
              {labels.indexKicker}
            </span>
            <span className="case-more__name">{labels.work}</span>
          </a>
        </nav>
        <InkSeal />
      </div>
    </footer>
  );
}

/**
 * The work list's end (Task 6d, item 5): the same washi band under the brush rule, signed with the seal, holding the
 * way back to the plaza and a way to talk (the address, a plain mailto).
 */
export function WorksFoot({ locale, labels }: { locale: Locale; labels: { home: string; plaza: string; talk: string; nav: string } }) {
  return (
    <footer data-frame="foot" className="frame-foot">
      <span data-brush-rule className="frame-foot__rule" aria-hidden="true" />
      <div className="frame-foot__inner">
        <nav className="case-more frame-foot__nav" aria-label={labels.nav}>
          <a href={`${localizedPath('/', locale)}#plaza`} className="case-more__link">
            <span className="frame-foot__kicker">{labels.home}</span>
            <span className="case-more__name">{labels.plaza}</span>
          </a>
          <a href={`mailto:${contact.email}`} className="case-more__link">
            <span className="frame-foot__kicker">{labels.talk}</span>
            <span className="case-more__name frame-foot__address">{contact.email}</span>
          </a>
        </nav>
        <InkSeal />
      </div>
    </footer>
  );
}

/**
 * The red seal that signs the film's opening scroll (film/ink/textures.ts `seal`): an irregular vermilion square
 * with a torii carved out of it. Decoration only.
 */
export function InkSeal() {
  return (
    <svg data-seal className="frame-seal" viewBox="0 0 40 40" width="40" height="40" aria-hidden="true" focusable="false">
      <path
        fillRule="evenodd"
        fill="currentColor"
        d="M1.2 1.6 13 .9l14 .6 11.6-.4.5 12.3-.4 13.4.3 12.1-12.6.4-13.5-.5L.8 39.1l.5-12.6L.9 13.3ZM6.4 8v3.6h27.2V8ZM9.6 14.4v2.4h20.8v-2.4ZM12 11.6v2.8h3.2v-2.8Zm12.8 0v2.8H28v-2.8ZM12 16.8v16h3.2v-16Zm12.8 0v16H28v-16Z"
      />
    </svg>
  );
}
