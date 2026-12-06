'use client';

import { useId, useState, type MouseEvent } from 'react';
import { EnvelopeSimpleIcon, WhatsappLogoIcon } from '@phosphor-icons/react/ssr';
import { mailtoHref, whatsappHref } from '@/content/contact';
import { buildProjectMessage, DETAILS_MAX, type BusinessKind, type NeedKind } from './brief';

const BUSINESSES: BusinessKind[] = ['hospitality', 'beauty', 'shop', 'other'];
const NEEDS: { kind: NeedKind; key: string }[] = [
  { kind: 'new-site', key: 'newSite' },
  { kind: 'redesign', key: 'redesign' },
  { kind: 'bookings', key: 'bookings' },
  { kind: 'menu', key: 'menu' },
  { kind: 'other', key: 'other' },
];

const CHOICE =
  'flex min-h-11 cursor-pointer items-center gap-3 rounded-md px-3 py-2 text-[1.0625rem] leading-snug shadow-[inset_0_0_0_1.5px_color-mix(in_oklab,var(--ink)_28%,transparent)] transition-[background-color,box-shadow] duration-150 has-[:checked]:bg-ink has-[:checked]:text-paper has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ink';
const FIELD =
  'mt-1 block w-full rounded-md bg-white/55 px-3 py-2.5 text-base text-ink shadow-[inset_0_0_0_1.5px_color-mix(in_oklab,var(--ink)_28%,transparent)] focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-ink';

/** The form's copy (messages `contact.form`), handed down by the server: no i18n runtime on the client. */
export interface FormMessages {
  [key: string]: string | FormMessages;
}

/** A message by its dotted key, its `{name}` placeholders filled. */
function format(messages: FormMessages, key: string, values?: Record<string, string>): string {
  let node: string | FormMessages | undefined = messages;
  for (const part of key.split('.')) node = typeof node === 'object' ? node[part] : undefined;
  if (typeof node !== 'string') return key;
  return values ? node.replace(/\{(\w+)\}/g, (all, name: string) => values[name] ?? all) : node;
}

/**
 * The contact form: a few answers become a prefilled WhatsApp (or email)
 * message. Both send actions are real links; without a need they are
 * aria-disabled and a polite live region says why.
 */
export function ContactForm({ messages }: { messages: FormMessages }) {
  const t = (key: string, values?: Record<string, string>) => format(messages, key, values);
  const [business, setBusiness] = useState<BusinessKind | null>(null);
  const [needs, setNeeds] = useState<NeedKind[]>([]);
  const [name, setName] = useState('');
  const [details, setDetails] = useState('');
  const uid = useId();

  // buildProjectMessage asks for full keys; the form holds this subtree.
  const translate = (key: string, values?: Record<string, string>) => t(key.replace(/^contact\.form\./, ''), values);

  const ready = needs.length > 0;
  // No business chosen reads as "other" in the message.
  const message = buildProjectMessage(
    { business: business ?? 'other', needs: NEEDS.map((n) => n.kind).filter((k) => needs.includes(k)), name, details },
    translate,
  );
  const block = (event: MouseEvent) => {
    if (!ready) event.preventDefault();
  };
  const toggleNeed = (kind: NeedKind, on: boolean) =>
    setNeeds((current) => (on ? [...current, kind] : current.filter((k) => k !== kind)));

  return (
    <form
      onSubmit={(event) => event.preventDefault()}
      className="relative w-full rounded-[20px] bg-paper p-5 text-left text-ink shadow-[0_30px_70px_-34px_rgb(0_0_0/0.9)] [--focus:var(--ink)] sm:p-8"
    >
      <fieldset>
        <legend className="mb-2 font-display text-[1.375rem] leading-tight font-bold">{t('step1')}</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {BUSINESSES.map((kind) => (
            <label key={kind} className={CHOICE}>
              <input
                type="radio"
                name={`${uid}-business`}
                value={kind}
                checked={business === kind}
                onChange={() => setBusiness(kind)}
                className="size-5 shrink-0 accent-ink"
              />
              {t(`business.${kind}`)}
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset className="mt-6">
        <legend className="mb-2 font-display text-[1.375rem] leading-tight font-bold">{t('step2')}</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {NEEDS.map(({ kind, key }) => (
            <label key={kind} className={CHOICE}>
              <input
                type="checkbox"
                value={kind}
                checked={needs.includes(kind)}
                onChange={(event) => toggleNeed(kind, event.target.checked)}
                className="size-5 shrink-0 accent-ink"
              />
              {t(`needs.${key}`)}
            </label>
          ))}
        </div>
      </fieldset>

      <div className="mt-6 grid gap-4">
        <label className="block text-[1.0625rem] font-bold">
          {t('nameLabel')}
          <input
            type="text"
            autoComplete="name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            className={`${FIELD} font-normal`}
          />
        </label>
        <label className="block text-[1.0625rem] font-bold">
          {t('detailsLabel')}
          <textarea
            rows={3}
            maxLength={DETAILS_MAX}
            value={details}
            onChange={(event) => setDetails(event.target.value)}
            className={`${FIELD} resize-y font-normal`}
          />
        </label>
      </div>

      <div className="mt-6">
        <p className="mb-2 font-display text-[1.375rem] leading-tight font-bold">{t('channelTitle')}</p>
        {/* Side by side when the form has room for both; stacked in a narrow column (a tablet's two-column contact). */}
        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
          <a
            className="btn btn-wa flex-1 sm:basis-[13rem] aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
            href={whatsappHref(message)}
            aria-disabled={!ready}
            onClick={block}
          >
            <WhatsappLogoIcon aria-hidden="true" size={22} weight="bold" />
            {t('send.whatsapp')}
          </a>
          <a
            className="btn btn-ink flex-1 sm:basis-[13rem] aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
            href={mailtoHref(t('emailSubject'), message)}
            aria-disabled={!ready}
            onClick={block}
          >
            <EnvelopeSimpleIcon aria-hidden="true" size={20} weight="bold" />
            {t('send.email')}
          </a>
        </div>
        <p aria-live="polite" className="mt-3 min-h-[1.5em] text-[0.9375rem] font-bold text-ink-soft">
          {ready ? '' : t('hint')}
        </p>
      </div>
    </form>
  );
}
