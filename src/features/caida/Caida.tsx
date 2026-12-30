import { Fragment } from 'react';
import { getTranslations } from 'next-intl/server';
import { about, personJsonLd } from '@/content/about';
import { contact, mailtoRest, whatsappRest } from '@/content/contact';
import { contactAddresses } from '@/content/private-contact';
import { SITE_URL } from '@/content/site';
import { addressOf, webs } from '@/content/webs';
import { ContactButton } from '@/features/contact/ContactPress';
import { HOME, type Locale, routing } from '@/i18n/routing';
import { motor } from './manifiesto';

const LANGUAGES: Record<Locale, string> = { es: 'Castellano', ca: 'Català', en: 'English' };
const fuera = { target: '_blank', rel: 'noopener' } as const;
/** A picture that nobody asks for until it is needed: the engine puts its address (motor/pagina.ts, `trae`). */
const Foto = ({ ancho, movil, telefono, ...resto }: { ancho: string; movil: string; telefono?: string; className?: string; 'data-obra'?: string }) => (
  <picture>
    {telefono && <source media="(max-aspect-ratio: 4/5) and (max-width: 599.9px)" data-srcset={telefono} />}
    <source media="(max-aspect-ratio: 4/5)" data-srcset={movil} />
    <img alt="" data-src={ancho} {...resto} />
  </picture>
);

/**
 * «La caída» (owner, 2026-12-27): the whole site is this page, the same in the three languages. All of it is static HTML
 * rendered here; the engine (motor/, a module of its own) only measures, draws and moves it.
 */
export async function Caida({ locale }: { locale: Locale }) {
  const t = await getTranslations({ locale });
  const to = contactAddresses();
  const stops = [['inicio', t('title.name')], ['quien-soy', t('about.title')], ...webs.map((w) => [w.id, w.name]), ['contacto', t('contact.menu')]];
  return (
    <>
      <div className="escenario">
        <canvas id="mundo" aria-hidden="true" />
        <div className="sala">
          <div className="escena">
            <Foto className="fondo" ancho="/caida/img/arbol.avif" movil="/caida/img/arbol-movil.avif" />
            <div className="terraza">
              {/* eslint-disable-next-line @next/next/no-img-element -- as above */}
              <img data-src="/caida/img/terraza.webp" alt="" />
              <Foto className="yo" ancho="/caida/img/yo.avif" movil="/caida/img/yo-movil.avif" />
            </div>
          </div>
          <div className="velo" />
          <main>
            <div className="titulo" data-parada="titulo">
              <div className="nombre">
                <h1 tabIndex={-1} aria-label="Jesús García">
                  <span className="letras">Jes</span><span className="til u"><b className="letras">ú</b><i className="petalo" aria-hidden="true" /></span><span className="letras">s Garc</span><span className="til i"><b className="letras">í</b><i className="petalo" aria-hidden="true" /></span><span className="letras">a</span>
                </h1>
              </div>
              <p className="frase">{t('title.phrase')}</p>
              <nav aria-label={t('nav.sections')}>
                <a className="aqui" href="#quien-soy">{t('about.title')}</a>
                <a href="#mis-webs">{t('webs.title')}</a>
                <a href="#contacto">{t('contact.menu')}</a>
              </nav>
            </div>
            <nav className="idiomas" aria-label={t('nav.language')}>
              {routing.locales.map((l) => (
                <a key={l} href={HOME[l]} lang={l} hrefLang={l} aria-current={l === locale ? 'page' : undefined}>
                  {l.toUpperCase()}<span className="solo-voz"> {LANGUAGES[l]}</span>
                </a>
              ))}
            </nav>
            <div className="pista" aria-hidden="true"><i /><span className="rueda">{t('title.scroll')}</span><span className="dedo">{t('title.swipe')}</span></div>
            <section className="lugar" data-parada="quien-soy">
              <h2 tabIndex={-1}>{t('about.title')}</h2>
              <dl className="datos caja">
                {about[locale].facts.map((f) => (
                  <Fragment key={f.label}>
                    <dt>{f.label}</dt>
                    <dd><b>{f.title}</b>{f.lines.map((l) => <Fragment key={l}><span>{l}</span>{' '}</Fragment>)}</dd>
                  </Fragment>
                ))}
              </dl>
            </section>
            <section aria-labelledby="t-webs">
              <h2 className="solo-voz" id="t-webs">{t('webs.title')}</h2>
              <div className="marco">
                {webs.map((w) => <Foto key={w.id} data-obra={w.id} ancho={`/caida/webs/${w.id}-ancho.avif`} movil={`/caida/webs/${w.id}-movil.avif`} telefono={`/caida/webs/${w.id}-telefono.avif`} />)}
              </div>
              <ul className="nombres">
                {webs.map((w) => (
                  <li key={w.id}>
                    <a href={`#${w.id}`} aria-label={w.name}><span className="entero">{w.name}</span><span className="corto">{w.short}</span></a>
                    <article className="obra">
                      <div className="caja">
                        <h3 tabIndex={-1}>{w.name}</h3>
                        <p className="linea">{t(`webs.${w.id}`)}</p>
                        <p className="que">{t(`webs.${w.relation}`)}</p>
                      </div>
                      <a className="ver" href={addressOf(w, locale)} {...fuera}>{t('webs.visit')}<span className="solo-voz"> {t('webs.visitOf', { name: w.name })}</span></a>
                    </article>
                  </li>
                ))}
              </ul>
            </section>
            <section className="lugar" data-parada="contacto">
              <h2 tabIndex={-1}>{t('contact.title')}</h2>
              <p>{t('contact.text')}</p>
              <ContactButton className="ver principal" to={to.whatsapp} rest={whatsappRest(t('contact.message'))}>WhatsApp</ContactButton>
              <ul className="vias">
                <li><ContactButton to={to.email} rest={mailtoRest(t('contact.emailSubject'), t('contact.message'))}>{t('contact.email')}</ContactButton></li>
                <li><a href={contact.linkedin} {...fuera}>LinkedIn</a></li>
                <li><a href={contact.github} {...fuera}>GitHub</a></li>
                <li><a href={contact.instagram} {...fuera}>Instagram</a></li>
              </ul>
              <a className="enlace" href="#inicio">{t('contact.back')}</a>
            </section>
          </main>
          <nav className="cuenta" aria-label={t('nav.stops')}>
            {stops.map(([id, name]) => <a key={id} href={`#${id}`}><i /><span>{name}</span></a>)}
          </nav>
          <p className="solo-voz voz" role="status" data-dice={t.raw('nav.live') as string} />
        </div>
        <div id="destello" aria-hidden="true"><i /></div>
      </div>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(personJsonLd(locale, SITE_URL + HOME[locale])).replace(/</g, '\\u003c') }} />
      {/* eslint-disable-next-line @next/next/no-sync-scripts -- a module script is deferred: it runs once the page is parsed */}
      <script type="module" src={motor()} />
    </>
  );
}
