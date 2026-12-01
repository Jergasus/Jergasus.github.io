export type BusinessKind = 'hospitality' | 'beauty' | 'shop' | 'other';
export type NeedKind = 'new-site' | 'redesign' | 'bookings' | 'menu' | 'other';

export interface ProjectBrief {
  business: BusinessKind;
  needs: NeedKind[];
  name: string;
  details: string;
}

/** Details beyond this length are trimmed and suffixed with "…". */
export const DETAILS_MAX = 500;

// ---------------------------------------------------------------------------
// NeedKind → camelCase key (matches JSON key in contact.form.needs.<key>)
// ---------------------------------------------------------------------------

const NEED_KIND_KEY: Record<NeedKind, string> = {
  'new-site': 'newSite',
  redesign: 'redesign',
  bookings: 'bookings',
  menu: 'menu',
  other: 'other',
};

// ---------------------------------------------------------------------------
// buildProjectMessage
// ---------------------------------------------------------------------------

/**
 * Builds a WhatsApp/email message string from a project brief.
 * Returns message keys only via the translator `t`; components supply the
 * actual translations. Lines are joined with "\n".
 *
 * Keys used:
 *   contact.form.message.greeting
 *   contact.form.message.business  { business }
 *   contact.form.message.needs     { needs }
 *   contact.form.message.name      { name }
 *   contact.form.message.details   { details }
 *   contact.form.business.<kind>
 *   contact.form.needs.<kind>  (camelCase, e.g. newSite)
 */
export function buildProjectMessage(
  brief: ProjectBrief,
  t: (key: string, values?: Record<string, string>) => string,
): string {
  const businessLabel = t(`contact.form.business.${brief.business}`);
  const needLabels = brief.needs.map((n) => t(`contact.form.needs.${NEED_KIND_KEY[n]}`));

  const lines: string[] = [
    t('contact.form.message.greeting'),
    t('contact.form.message.business', { business: businessLabel }),
    t('contact.form.message.needs', { needs: needLabels.join(', ') }),
  ];

  if (brief.name.trim()) {
    lines.push(t('contact.form.message.name', { name: brief.name }));
  }

  if (brief.details.trim()) {
    const raw = brief.details;
    const trimmed = raw.length > DETAILS_MAX ? raw.slice(0, DETAILS_MAX) + '…' : raw;
    lines.push(t('contact.form.message.details', { details: trimmed }));
  }

  return lines.join('\n');
}
