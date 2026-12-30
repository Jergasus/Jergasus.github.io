import { createReadStream, existsSync, statSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { extname, join } from 'node:path';

/*
 * The built site over a slow line, for any browser (only Chromium can slow its own network): `kbs` shared by every
 * request, some latency, nothing kept in the cache, and ranges, as GitHub Pages does.
 */
const TIPOS: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.mp4': 'video/mp4', '.avif': 'image/avif', '.webp': 'image/webp', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.json': 'application/json' };

export async function redLenta({ kbs, ms }: { kbs: number; ms: number }) {
  let libre = 0;
  const espera = (t: number) => new Promise((r) => setTimeout(r, t));
  const servidor = http.createServer(async (q, r) => {
    let f = join(process.cwd(), 'out', decodeURIComponent(new URL(q.url!, 'http://x').pathname));
    if (f.endsWith('/')) f += 'index.html';
    let roto = false;
    r.on('close', () => (roto = true));
    await espera(ms);
    if (!existsSync(f)) {
      r.writeHead(404).end();
      return;
    }
    const total = statSync(f).size, m = /bytes=(\d+)-(\d*)/.exec(q.headers.range ?? ''), a = m ? Number(m[1]) : 0, b = m?.[2] ? Math.min(Number(m[2]), total - 1) : total - 1;
    r.writeHead(m ? 206 : 200, { 'content-type': TIPOS[extname(f)] ?? 'application/octet-stream', 'content-length': b - a + 1, 'cache-control': 'no-store', 'accept-ranges': 'bytes', ...(m && { 'content-range': `bytes ${a}-${b}/${total}` }) });
    for await (const c of createReadStream(f, { start: a, end: b, highWaterMark: 4096 }) as AsyncIterable<Buffer>) {
      if (roto) return;
      const ahora = performance.now();
      libre = Math.max(libre, ahora) + c.length / kbs;
      await espera(libre - ahora);
      if (!r.write(c)) await new Promise<void>((x) => { r.once('drain', x); r.once('close', x); });
    }
    r.end();
  });
  await new Promise<void>((ya) => servidor.listen(0, '127.0.0.1', ya));
  return {
    url: `http://localhost:${(servidor.address() as AddressInfo).port}`,
    cerrar: () => {
      servidor.closeAllConnections();
      servidor.close();
    },
  };
}
