import type { CSSProperties } from 'react';
import { getTranslations } from 'next-intl/server';
import { getProject } from '@/content/projects';
import { PRODUCTS, type Backdrop } from '@/content/showcase';
import { localizedPath } from '@/i18n/localized-path';
import { projectMessageKey } from '@/i18n/project-message-key';
import type { Locale } from '@/i18n/routing';
import { hi } from './rich';

const rise = (i: number) => ({ '--i': i }) as CSSProperties;

/** His own products, compact: a shot, the name, one line, a link to the case page. HTML only. */
export async function ProductsStrip({ locale, backdrop }: { locale: Locale; backdrop: Backdrop }) {
  const [t, tProjects, tWork] = await Promise.all([
    getTranslations({ locale, namespace: 'showcase.products' }),
    getTranslations({ locale, namespace: 'projects' }),
    getTranslations({ locale, namespace: 'work' }),
  ]);
  return (
    <section
      id="products"
      data-stage-stop="products"
      data-backdrop={backdrop}
      aria-labelledby="products-heading"
      className="stop stop--products"
    >
      <h2 id="products-heading" tabIndex={-1} className="statement max-w-[16ch]" data-rise style={rise(0)}>
        {t.rich('statement', { hi })}
      </h2>
      <ul className="products">
        {PRODUCTS.map((slug, i) => {
          const project = getProject(slug);
          if (!project) throw new Error(`No project "${slug}"`);
          return (
            <li key={slug} data-product={slug} data-rise style={rise(i + 1)}>
              <a className="product" href={localizedPath(`/work/${slug}/`, locale)}>
                {project.preview && (
                  <picture className="product__shot">
                    <source type="image/avif" srcSet={project.preview.avif} />
                    <img src={project.preview.webp} alt="" width={1600} height={1000} loading="lazy" decoding="async" />
                  </picture>
                )}
                <span className="product__text">
                  <span className="product__name">{project.name}</span>
                  <span className="product__line">{tProjects(`${projectMessageKey[slug]}.oneLiner`)}</span>
                  {project.status !== 'live' && (
                    <span className="product__status">{tWork(`status.${project.status}`)}</span>
                  )}
                </span>
              </a>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
