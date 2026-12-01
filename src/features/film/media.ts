import { getProject, type ProjectSlug } from '@/content/projects';
import { SHOTS, type ShotData, type ShotSlug } from '@/content/shots';
import { SHOT_LAYOUT, type Layout } from './timeline';

/** A featured case's film media for one layout: the shot the build slices, its pieces, and the clip it comes alive as. */
export interface CaseMedia {
  image: string;
  slices: ShotData['slices'];
  size: { width: number; height: number };
  clip: string;
}

/** A portrait phone builds from the 390 px shot and plays the 390 clip; a desktop, the 1440 ones (spec §8d). */
export function filmMedia(slug: ProjectSlug, layout: Layout): CaseMedia {
  const film = getProject(slug)?.film;
  if (!film || !(slug in SHOTS)) throw new Error(`${slug} is not a featured case`);
  const data = SHOTS[slug as ShotSlug][SHOT_LAYOUT[layout]];
  const media = film[layout];
  if (media.shot !== data.image) throw new Error(`${slug}: the project and its shot data disagree`);
  return { image: data.image, slices: data.slices, size: { width: data.width, height: data.height }, clip: media.clip };
}
