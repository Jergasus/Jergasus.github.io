import { getTranslations } from 'next-intl/server';
import { WhatsappLogoIcon } from '@phosphor-icons/react/ssr';
import { whatsappHref } from '@/content/contact';
import type { Locale } from '@/i18n/routing';

/** Contact is always one tap away (spec §2): a WhatsApp pill in the dock. */
export async function WhatsAppPill({ locale }: { locale: Locale }) {
  const [t, tContact] = await Promise.all([
    getTranslations({ locale, namespace: 'street' }),
    getTranslations({ locale, namespace: 'contact' }),
  ]);
  return (
    <a
      data-whatsapp-pill
      href={whatsappHref(tContact('whatsappMessage'))}
      className="btn btn-torii size-12 min-h-12 px-0 md:size-auto md:px-5"
    >
      <WhatsappLogoIcon aria-hidden="true" size={24} weight="bold" />
      <span className="sr-only md:not-sr-only">{t('whatsappCta')}</span>
    </a>
  );
}
