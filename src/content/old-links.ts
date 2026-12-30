import { webs } from './webs';

/**
 * The addresses the site had before it was one page, and where each of them leads now. scripts/old-links.ts writes a
 * small page at every one, so a link someone kept still arrives.
 */
const PREFIX = { es: '', ca: '/ca', en: '/en' } as const;
const LIST = { es: '/trabajos/', ca: '/ca/treballs/', en: '/en/work/' } as const;
const CASES = ['le-tigre-cakes', 'los-3-toboganes', 'questday', 'sakurai', 'rally-voley'];

export function oldLinks(shown: readonly string[] = webs.map((w) => w.id)): Record<string, string> {
  const out: Record<string, string> = { '/galeria/': '/' };
  for (const l of ['es', 'ca', 'en'] as const) {
    const home = `${PREFIX[l]}/`;
    out[LIST[l]] = `${home}#mis-webs`;
    // a web that no longer has a stop leads to the first of them
    for (const c of CASES) out[`${PREFIX[l]}/work/${c}/`] = `${home}#${shown.includes(c) ? c : 'mis-webs'}`;
  }
  return out;
}

/** The page at an old address: it leads on by itself, with or without JavaScript, and has a link just in case. */
export function redirectPage(to: string, site: string, noindex: boolean): string {
  const lang = /^\/(ca|en)\//.exec(to)?.[1] ?? 'es';
  const text = { es: 'Esta página ha cambiado de dirección.', ca: 'Aquesta pàgina ha canviat d’adreça.', en: 'This page has a new address.' }[lang as 'es'];
  return `<!DOCTYPE html><html lang="${lang}"><head><meta charset="utf-8"><title>Jesús García</title>${noindex ? '<meta name="robots" content="noindex, nofollow">' : ''}<link rel="canonical" href="${site}${to.replace(/#.*/, '')}"><meta http-equiv="refresh" content="0; url=${to}"><meta name="viewport" content="width=device-width"><script>location.replace(${JSON.stringify(to)})</script><style>html{background:#0b0908}body{margin:3rem;font:1.1rem/1.5 sans-serif}body,a{color:#efe6d4}</style></head><body><main><h1 style="font-size:1.1rem">${text}</h1><a href="${to}">Jesús García</a></main></body></html>\n`;
}
