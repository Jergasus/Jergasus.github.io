import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { webs } from '@/content/webs';

/**
 * The page's stylesheet goes inside its HTML (no request may hold the first paint back), so it is kept small:
 * comments out, and the whitespace that carries no meaning. Strings and url()s are left as they are.
 */
export function minifyCss(css: string): string {
  const kept: string[] = [];
  const out = css
    // One pass, left to right, so whichever starts first wins: a comment goes (a quote inside it is just text), and a
    // string or url() is set aside untouched (a comment marker inside it is just text).
    .replace(/\/\*[\s\S]*?\*\/|url\((?:"[^"]*"|'[^']*'|[^)]*)\)|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/g, (m) =>
      m.startsWith('/*') ? '' : `\u0000${kept.push(m) - 1}\u0000`,
    )
    .replace(/\s+/g, ' ')
    .replace(/\s*([{};,])\s*/g, '$1')
    // a declaration's colon (a property, then a value up to ; or }), never a selector's (`.a :hover{`)
    .replace(/([{;][-\w]+)\s+:(?=[^{}]*[;}])/g, '$1:')
    .replace(/:\s+/g, ':')
    .replace(/;}/g, '}')
    .trim();
  return out.replace(/\u0000(\d+)\u0000/g, (_, i: string) => kept[Number(i)]);
}

const hoja = (nombre: string) => readFileSync(join(process.cwd(), 'src/features/caida', nombre), 'utf8');
/** The picture of each web in the plain page. A background, so no other visit asks for it. */
const fotos = () => webs.map((w, i) => `html:not(.js) .nombres li:nth-child(${i + 1}) { --foto: url(/caida/webs/${w.id}-ancho.avif); }`).join('\n');
/** The page's: the approved one, and the page that shows when nothing can move it (llana.css). Server only. */
export const caidaCss = () => minifyCss(hoja('caida.css') + hoja('llana.css') + fotos());
