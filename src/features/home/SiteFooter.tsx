import type { ReactNode } from 'react';
import { getTranslations } from 'next-intl/server';
import {
  EnvelopeSimpleIcon,
  GithubLogoIcon,
  InstagramLogoIcon,
  LinkedinLogoIcon,
  WhatsappLogoIcon,
} from '@phosphor-icons/react/ssr';
import { SITE_NAME } from '@/content/site';
import { contact, mailtoHref, whatsappHref } from '@/content/contact';
import type { Locale } from '@/i18n/routing';
import { status } from '@/lib/status';

/** Who runs the street, every way to reach him, and what he is building now. */
export async function SiteFooter({ locale }: { locale: Locale }) {
  const [t, tAbout, tContact] = await Promise.all([
    getTranslations({ locale, namespace: 'footer' }),
    getTranslations({ locale, namespace: 'about' }),
    getTranslations({ locale, namespace: 'contact' }),
  ]);
  const external = { target: '_blank', rel: 'noopener noreferrer' } as const;
  const building = status.currentlyBuilding[locale].trim();

  return (
    <footer className="relative border-t border-paper/10 bg-night/80 px-4 pt-14 pb-[calc(var(--dock-h)+3rem)] md:px-[7vw]">
      <div className="mx-auto grid max-w-[72rem] gap-12 md:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] md:gap-16">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-start">
          <picture className="shrink-0">
            <source type="image/avif" srcSet="/about/jesus-garcia.avif" />
            <img
              src="/about/jesus-garcia.webp"
              alt={tAbout('photoAlt')}
              width={800}
              height={1000}
              loading="lazy"
              decoding="async"
              className="w-24 rounded-[6px] shadow-[0_0_0_4px_var(--paper),0_0_40px_-6px_var(--lantern)]"
            />
          </picture>
          <div>
            <p className="font-display text-[1.75rem] leading-none font-extrabold text-paper">{SITE_NAME}</p>
            <p className="mt-3 max-w-[58ch] text-paper-soft">{tAbout('bio')}</p>
          </div>
        </div>

        <div className="grid gap-8">
          <nav aria-label={t('channels')}>
            <ul className="grid gap-1">
              <Channel href={mailtoHref()} icon={<EnvelopeSimpleIcon aria-hidden="true" size={20} />}>
                {contact.email}
              </Channel>
              <Channel
                href={whatsappHref(tContact('whatsappMessage'))}
                icon={<WhatsappLogoIcon aria-hidden="true" size={20} />}
              >
                {contact.whatsappDisplay}
              </Channel>
              <Channel href={contact.instagram} icon={<InstagramLogoIcon aria-hidden="true" size={20} />} {...external}>
                {contact.instagramHandle}
              </Channel>
              <Channel href={contact.github} icon={<GithubLogoIcon aria-hidden="true" size={20} />} {...external}>
                GitHub
              </Channel>
              <Channel href={contact.linkedin} icon={<LinkedinLogoIcon aria-hidden="true" size={20} />} {...external}>
                LinkedIn
              </Channel>
            </ul>
          </nav>
          {building && (
            <p className="border-l-2 border-lantern pl-4">
              <span className="block font-display text-[0.9375rem] font-semibold text-lantern">{t('building')}</span>
              <span className="text-paper">{building}</span>
            </p>
          )}
        </div>
      </div>
      <p className="mx-auto mt-12 max-w-[72rem]">
        <a className="link-quiet text-paper-soft underline" href="#entrance">
          {t('back')}
        </a>
      </p>
    </footer>
  );
}

function Channel({
  href,
  icon,
  children,
  target,
  rel,
}: {
  href: string;
  icon: ReactNode;
  children: ReactNode;
  target?: '_blank';
  rel?: string;
}) {
  return (
    <li>
      <a
        href={href}
        target={target}
        rel={rel}
        className="link-quiet flex min-h-11 w-fit items-center gap-3 text-[1.0625rem] text-paper no-underline"
      >
        <span className="text-lantern">{icon}</span>
        <span className="underline decoration-paper/30 underline-offset-[0.25em]">{children}</span>
      </a>
    </li>
  );
}
