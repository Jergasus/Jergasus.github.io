import { getTranslations } from 'next-intl/server';
import { DRESSINGS } from '@/content/dressings';
import type { SectionId } from '@/content/showcase';
import type { Locale } from '@/i18n/routing';
import { StagePicture } from './StagePicture';

/**
 * The shop as a still: a Blender render of the real kit standing in for the 3D
 * stage while it is not running (`html[data-stage="static"|"failed"]`; the
 * picture mounts only then, see StagePicture). It sits where the shop will
 * stand and melts into the section's colour at the edges (globals.css). The
 * alt text says what the render shows, in the page's language, with the
 * neutral sign's own text where it reads in the render.
 */
export async function StageStill({ id, locale, priority = false }: { id: SectionId; locale: Locale; priority?: boolean }) {
  const t = await getTranslations({ locale, namespace: 'home.stillAlt' });
  const alt = t(id as 'hero', { sign: DRESSINGS.neutral.sign.text[locale] });
  return <StagePicture id={id} alt={alt} locale={locale} priority={priority} />;
}
