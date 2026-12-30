import type { ComponentProps } from 'react';

/*
 * A contact button carries its address scrambled (content/scramble.ts) in `data-contact`, and what follows it (the
 * message) in `data-contact-rest`. One listener for the whole site puts them together at the press and follows a link
 * that is never in the page; WhatsApp opens apart, so the page is still there. Inline, so it works from the first paint, before React and without it.
 */
export const CONTACT_SCRIPT = `addEventListener('click',function(e){var b=e.target.closest&&e.target.closest('[data-contact]');if(!b||b.getAttribute('aria-disabled')==='true')return;var s=atob(b.getAttribute('data-contact')),u='';for(var i=0;i<s.length;i++)u+=String.fromCharCode(s.charCodeAt(i)^(i*13+91&127));var a=document.createElement('a');a.href=u+(b.getAttribute('data-contact-rest')||'');a.rel='noopener';if(!u.indexOf('https:'))a.target='_blank';a.click()})`;

/** In every layout's <head>. */
export function ContactPress() {
  return <script dangerouslySetInnerHTML={{ __html: CONTACT_SCRIPT }} />;
}

/** A button that opens WhatsApp or the mail at the press. `to`: its scrambled address (content/private-contact.ts). */
export function ContactButton({ to, rest, ...props }: { to: string; rest?: string } & ComponentProps<'button'>) {
  return <button type="button" data-contact={to} data-contact-rest={rest} {...props} />;
}
