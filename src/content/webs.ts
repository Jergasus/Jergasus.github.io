/**
 * The webs the page shows, one stop each, in this order: the only list to edit. Their texts are in messages/*.json, their
 * pictures and videos in public/caida/webs/ (`<id>-ancho` and `<id>-movil`, .avif and .mp4).
 */
export type WebId = 'le-tigre-cakes' | 'sakurai' | 'jv-tournaments' | 'questday';

export interface Web {
  id: WebId;
  name: string;
  /** Its name in the row of names of a phone. */
  short: string;
  /** What it is to him: a design for a business that did not commission it, or his own product. The page says which. */
  relation: 'proposal' | 'own';
  /** `withdrawn` takes it out of the page, and nothing else has to change: for a business that asks for it. */
  permission: 'not-needed' | 'pending' | 'granted' | 'withdrawn';
  url: string;
  /** Its page in Spanish, when its root is in another language. */
  urlEs?: string;
}

export const allWebs: readonly Web[] = [
  { id: 'le-tigre-cakes', name: 'Le Tigre Cakes', short: 'Le Tigre', relation: 'proposal', permission: 'pending', url: 'https://le-tigre-cakes.vercel.app' },
  { id: 'sakurai', name: 'SakurAI', short: 'SakurAI', relation: 'own', permission: 'not-needed', url: 'https://www.getsakurai.com', urlEs: 'https://www.getsakurai.com/es/' },
  // its worker address until it has a domain of its own (owner, 2026-12-21; e2e/privacidad.spec.ts lets this one through)
  { id: 'jv-tournaments', name: 'JV Tournaments', short: 'JV', relation: 'own', permission: 'not-needed', url: 'https://jv-tournaments.questday.workers.dev' },
  { id: 'questday', name: 'QuestDay', short: 'QuestDay', relation: 'own', permission: 'not-needed', url: 'https://playquestday.com' },
];

export const listed = (webs: readonly Web[]): Web[] => webs.filter((w) => w.permission !== 'withdrawn');
export const webs: readonly Web[] = listed(allWebs);
export const addressOf = (w: Web, locale: string) => (locale === 'es' ? (w.urlEs ?? w.url) : w.url);
