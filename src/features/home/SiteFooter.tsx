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
import { worksPath } from '@/i18n/localized-path';
import { status } from '@/lib/status';
import { LanguageSwitcher } from './LanguageSwitcher';

/** Who runs the studio, every way to reach him, and what he is building now. */
export async function SiteFooter({ locale }: { locale: Locale }) {
  const [t, tAbout, tContact] = await Promise.all([
    getTranslations({ locale, namespace: 'footer' }),
    getTranslations({ locale, namespace: 'about' }),
    getTranslations({ locale, namespace: 'contact' }),
  ]);
  const external = { target: '_blank', rel: 'noopener noreferrer' } as const;
  const building = status.currentlyBuilding[locale].trim();

  return (
    <footer data-site-footer className="relative bg-[#0e0a15] px-[var(--gutter)] pt-16 pb-[calc(var(--dock-h)+3rem)] text-paper">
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
              className="w-24 rounded-[14px]"
            />
          </picture>
          <div>
            <p className="font-display text-[1.75rem] leading-none font-extrabold tracking-[-0.03em]">{SITE_NAME}</p>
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
            <p className="border-l-2 border-glow pl-4">
              <span className="block font-mono text-[0.75rem] tracking-[0.14em] text-paper-soft uppercase">{t('building')}</span>
              <span>{building}</span>
            </p>
          )}
        </div>
      </div>
      <p className="mx-auto mt-12 flex max-w-[72rem] flex-wrap gap-x-6 gap-y-2">
        <a className="link-quiet text-paper-soft underline" href={worksPath(locale)}>
          {t('work')}
        </a>
        <a className="link-quiet text-paper-soft underline" href="#inicio">
          {t('back')}
        </a>
      </p>
      <div className="mx-auto mt-6 max-w-[72rem]">
        <LanguageSwitcher currentLocale={locale} embedded />
      </div>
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
        className="group flex min-h-11 w-fit items-center gap-3 text-[1.0625rem] no-underline"
      >
        <span className="text-glow">{icon}</span>
        <span className="underline decoration-paper/30 underline-offset-[0.25em] group-hover:decoration-paper">{children}</span>
      </a>
    </li>
  );
}
