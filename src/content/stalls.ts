import type { ProjectSlug } from './projects';

export type StallId = 'le-tigre-cakes' | 'questday' | 'sakurai' | 'rally-voley' | 'yokaido' | 'tu-negocio';
export type StopId = 'entrance' | StallId | 'shrine';
export type StallTheme = 'sweets' | 'games' | 'omikuji' | 'ball' | 'masks' | 'closed';

export interface Stall {
  id: StallId;
  numeral: '一' | '二' | '三' | '四' | '五' | null;
  project: ProjectSlug | null;
  side: 'left' | 'right';
  theme: StallTheme;
  screen: 'video' | 'still' | 'none';
}

/** The street's stalls in walking order. The last one is the empty stall: yours. */
export const stalls: readonly Stall[] = [
  { id: 'le-tigre-cakes', numeral: '一', project: 'le-tigre-cakes', side: 'left', theme: 'sweets', screen: 'video' },
  { id: 'questday', numeral: '二', project: 'questday', side: 'right', theme: 'games', screen: 'video' },
  { id: 'sakurai', numeral: '三', project: 'sakurai', side: 'left', theme: 'omikuji', screen: 'video' },
  { id: 'rally-voley', numeral: '四', project: 'rally-voley', side: 'right', theme: 'ball', screen: 'still' },
  { id: 'yokaido', numeral: '五', project: 'yokaido', side: 'left', theme: 'masks', screen: 'none' },
  { id: 'tu-negocio', numeral: null, project: null, side: 'right', theme: 'closed', screen: 'none' },
];

export const STOP_ORDER: readonly StopId[] = ['entrance', ...stalls.map((s) => s.id), 'shrine'];
