import type { AbstractIntlMessages } from 'next-intl';

/**
 * The message namespaces client components may translate (useTranslations in
 * a 'use client' file). Everything else is rendered on the server, so the
 * root layouts hand NextIntlClientProvider just these, instead of every page
 * shipping all the copy of every page (all three case studies included) in
 * its RSC payload. A task that adds a client component reading another
 * namespace adds it here in the same commit; client-messages.test.ts fails
 * otherwise. Prefer server-rendered children over new client namespaces.
 */
export const CLIENT_NAMESPACES = ['switcher', 'contact.form'] as const;

/**
 * An entry may be a dotted path ('contact.form'): only that subtree is sent,
 * nested under its parents, so the rest of its parent stays on the server.
 */
export function clientMessages(messages: Record<string, unknown>): AbstractIntlMessages {
  const picked: Record<string, unknown> = {};
  for (const namespace of CLIENT_NAMESPACES) {
    const path = namespace.split('.');
    const leaf = path.pop()!;
    let source: unknown = messages;
    let target = picked;
    for (const key of path) {
      source = (source as Record<string, unknown> | undefined)?.[key];
      target = (target[key] ??= {}) as Record<string, unknown>;
    }
    target[leaf] = (source as Record<string, unknown> | undefined)?.[leaf];
  }
  return picked as AbstractIntlMessages;
}
