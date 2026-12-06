import type { ReactNode } from 'react';
import { getTranslations } from 'next-intl/server';
import { EnvelopeSimpleIcon, GithubLogoIcon, InstagramLogoIcon, LinkedinLogoIcon, WhatsappLogoIcon } from '@phosphor-icons/react/ssr';
import { contact, mailtoHref, whatsappHref } from '@/content/contact';
import type { Locale } from '@/i18n/routing';
import { status } from '@/lib/status';

/*
 * Who I am and every way to reach me, one markup for every place that shows them (the footer, the koi pond's
 * underwater view): the bio (messages `about.bio`), what I am building now (`status.currentlyBuilding`) and the
 * channels (`content/contact.ts`). The data has one source each; so does the markup.
 */

export type ChannelKind = 'email' | 'whatsapp' | 'instagram' | 'github' | 'linkedin';

/** The bio, as written in the messages. */
export async function Bio({ locale, className }: { locale: Locale; className?: string }) {
  const t = await getTranslations({ locale, namespace: 'about' });
  return <p className={className}>{t('bio')}</p>;
}

/** What I am building now (nothing when the status has nothing). */
export async function Building({ locale }: { locale: Locale }) {
  const t = await getTranslations({ locale, namespace: 'footer' });
  const building = status.currentlyBuilding[locale].trim();
  if (!building) return null;
  return (
    <p className="border-l-2 border-glow pl-4">
      <span className="block font-mono text-[0.75rem] tracking-[0.14em] text-paper-soft uppercase">{t('building')}</span>
      <span>{building}</span>
    </p>
  );
}

/** The channels asked for, in that order, as a list (the caller names its navigation). */
export async function Channels({ locale, kinds }: { locale: Locale; kinds: readonly ChannelKind[] }) {
  const [tContact, tWorks] = await Promise.all([
    getTranslations({ locale, namespace: 'contact' }),
    getTranslations({ locale, namespace: 'works' }),
  ]);
  const newTab = tWorks('newTab');
  const external = { target: '_blank', rel: 'noopener noreferrer' } as const;
  const all: Record<ChannelKind, ReactNode> = {
    email: (
      <Channel href={mailtoHref()} icon={<EnvelopeSimpleIcon aria-hidden="true" size={20} />}>
        {contact.email}
      </Channel>
    ),
    whatsapp: (
      <Channel href={whatsappHref(tContact('whatsappMessage'))} icon={<WhatsappLogoIcon aria-hidden="true" size={20} />}>
        {contact.whatsappDisplay}
      </Channel>
    ),
    instagram: (
      <Channel href={contact.instagram} icon={<InstagramLogoIcon aria-hidden="true" size={20} />} newTab={newTab} {...external}>
        {contact.instagramHandle}
      </Channel>
    ),
    github: (
      <Channel href={contact.github} icon={<GithubLogoIcon aria-hidden="true" size={20} />} newTab={newTab} {...external}>
        GitHub
      </Channel>
    ),
    linkedin: (
      <Channel href={contact.linkedin} icon={<LinkedinLogoIcon aria-hidden="true" size={20} />} newTab={newTab} {...external}>
        LinkedIn
      </Channel>
    ),
  };
  return (
    <ul className="grid gap-1">
      {kinds.map((k) => (
        <li key={k}>{all[k]}</li>
      ))}
    </ul>
  );
}

function Channel({ href, icon, children, target, rel, newTab }: { href: string; icon: ReactNode; children: ReactNode; target?: '_blank'; rel?: string; newTab?: string }) {
  return (
    <a href={href} target={target} rel={rel} className="group flex min-h-11 w-fit items-center gap-3 text-[1.0625rem] no-underline">
      <span className="text-glow">{icon}</span>
      <span className="underline decoration-paper/30 underline-offset-[0.25em] group-hover:decoration-paper">{children}</span>
      {target === '_blank' && newTab && <span className="sr-only"> ({newTab})</span>}
    </a>
  );
}
