import { getTranslations } from 'next-intl/server';
import { WhatsappLogoIcon } from '@phosphor-icons/react/ssr';
import { whatsappHref } from '@/content/contact';
import type { Locale } from '@/i18n/routing';

/** Contact is always one tap away (spec §2): a WhatsApp pill in the dock. */
export async function WhatsAppPill({ locale }: { locale: Locale }) {
  const [t, tContact] = await Promise.all([
    getTranslations({ locale, namespace: 'home' }),
    getTranslations({ locale, namespace: 'contact' }),
  ]);
  return (
    <a
      data-whatsapp-pill
      href={whatsappHref(tContact('whatsappMessage'))}
      className="btn btn-wa size-12 min-h-12 px-0"
    >
      <WhatsappLogoIcon aria-hidden="true" size={26} weight="bold" />
      <span className="sr-only">{t('whatsappCta')}</span>
    </a>
  );
}
