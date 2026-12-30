/**
 * out/404.html: what GitHub Pages serves for any address that does not exist. There is only one for the whole site, so
 * it carries the three languages and shows the one of the address (/ca/…, /en/…); Spanish, without JavaScript.
 * One document of its own (experimental.globalNotFound in next.config.ts): the two root layouts leave no other.
 */
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { minifyCss } from '@/features/caida/css';
import { NEGRO } from '@/features/caida/tema';
import { HOME, routing } from '@/i18n/routing';

export { viewport } from '@/features/caida/Documento';
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations({ locale: 'es' });
  return { title: `${t('notFound.title')} · Jesús García`, description: t('notFound.text') };
}

const CSS = minifyCss(`
@font-face { font-family: Italiana; src: url(/caida/fuentes/italiana-latin-400-normal.woff2); }
@font-face { font-family: Jost; font-weight: 400; src: url(/caida/fuentes/jost-latin-400-normal.woff2); }
@font-face { font-family: Jost; font-weight: 500; src: url(/caida/fuentes/jost-latin-500-normal.woff2); }
* { box-sizing: border-box; margin: 0; }
html { background: ${NEGRO} url(/caida/img/arbol-movil.avif) 50% 0 / auto 78svh no-repeat; }
body { color: #efe6d4; font: 400 1.125rem/1.5 Jost, sans-serif; }
main { display: none; min-height: 100svh; padding: 0 clamp(28px, 5.2vw, 110px) clamp(36px, 8svh, 90px); align-content: end; background: linear-gradient(transparent 20%, ${NEGRO} 74%); }
html:not([data-l]) main[lang=es], html[data-l=ca] main[lang=ca], html[data-l=en] main[lang=en] { display: grid; }
h1 { font: 400 clamp(2.6rem, 6vw, 6rem)/1.02 Italiana, serif; text-wrap: balance; }
p { max-width: 26rem; margin: 1rem 0 1.4rem; }
a { display: inline-flex; align-items: center; justify-self: start; min-height: 50px; padding: 0 1.6rem; background: #d8ae60; color: #1a1108; font: 500 1.05rem/1 Jost, sans-serif; text-decoration: none; }
a:focus-visible { outline: 2px solid #ffe9b8; outline-offset: 4px; }
`);
const IDIOMA = `(function(m){if(m){document.documentElement.dataset.l=document.documentElement.lang=m[1]}})(/^\\/(ca|en)(\\/|$)/.exec(location.pathname))`;

export default async function GlobalNotFound() {
  const textos = await Promise.all(routing.locales.map(async (locale) => ({ locale, t: await getTranslations({ locale }) })));
  return (
    <html lang="es" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: IDIOMA }} />
        <style dangerouslySetInnerHTML={{ __html: CSS }} />
      </head>
      <body>
        {textos.map(({ locale, t }) => (
          <main key={locale} lang={locale}>
            <h1>{t('notFound.title')}</h1>
            <p>{t('notFound.text')}</p>
            <a href={HOME[locale]}>{t('notFound.back')}</a>
          </main>
        ))}
      </body>
    </html>
  );
}
