/**
 * Serve a static export over HTTP/2 like the published site, so the browser measures the same transfers.
 * The certificate is self-signed. Run `tsx scripts/serve-h2.ts out [port]` and use the URL it prints.
 */
import { execFileSync } from 'node:child_process';
import { constants, mkdtempSync, readFileSync, realpathSync, rmSync, statSync } from 'node:fs';
import { open, realpath, type FileHandle } from 'node:fs/promises';
import { createSecureServer, type Http2SecureServer, type IncomingHttpHeaders, type ServerHttp2Stream } from 'node:http2';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { brotliCompress, gzip } from 'node:zlib';

type Certificate = { key: string | Buffer; cert: string | Buffer };

export function certificado(): Certificate {
  const dir = mkdtempSync(join(tmpdir(), 'h2-'));
  try {
    execFileSync('openssl', [
      'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=localhost',
      '-addext', 'subjectAltName=DNS:localhost,IP:127.0.0.1,IP:::1', '-keyout', 'key.pem', '-out', 'cert.pem',
    ], { cwd: dir, stdio: 'pipe' });
    return { key: readFileSync(join(dir, 'key.pem')), cert: readFileSync(join(dir, 'cert.pem')) };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const types: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8', '.svg': 'image/svg+xml',
  '.avif': 'image/avif', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.mp4': 'video/mp4', '.glb': 'model/gltf-binary',
};

const compress = { br: promisify(brotliCompress), gzip: promisify(gzip) };

function encoding(header = '') {
  const weights = new Map<string, number>();
  for (const part of header.toLowerCase().split(',')) {
    const [name, q = '1'] = part.trim().split(/\s*;\s*q\s*=\s*/);
    weights.set(name, Number(q) || 0);
  }
  const weight = (name: string) => weights.get(name) ?? weights.get('*') ?? 0;
  const br = weight('br'), gz = weight('gzip');
  if (br > 0 && br >= gz) return 'br';
  if (gz > 0) return 'gzip';
}

/** Ignore malformed and multiple ranges. Only a valid range outside the file gets a 416. */
function range(header: string, size: number) {
  const match = /^bytes=(\d*)-(\d*)$/i.exec(header);
  if (!match || (!match[1] && !match[2])) return;
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
  const end = match[1] && match[2] ? Number(match[2]) : size - 1;
  if (match[1] && match[2] && end < start) return;
  if (start >= size) return 'unsatisfiable';
  return { start, end: Math.min(end, size - 1) };
}

function compressionCache() {
  const cache = new Map<string, { version: string; body: Promise<Buffer> }>();
  return (file: FileHandle, path: string, version: string, coding: keyof typeof compress) => {
    const id = `${coding}:${path}`;
    const entry = cache.get(id);
    if (entry?.version === version) return entry.body;

    // Share the work even when several streams ask before the first compression finishes.
    const body = file.readFile().then(compress[coding]);
    cache.set(id, { version, body });
    body.catch(() => {
      if (cache.get(id)?.body === body) cache.delete(id);
    });
    return body;
  };
}

// Exported files need no symlinks. Check the index and the error page just like any other file.
async function lookup(path: string) {
  if (await realpath(path) !== path) return;
  return open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
}

export function crearServidor({ raiz, key, cert }: Certificate & { raiz: string }): Http2SecureServer {
  const root = realpathSync.native(raiz);
  const notFound = join(root, '404.html');
  const compressed = compressionCache();
  const server = createSecureServer({ key, cert });

  async function serve(stream: ServerHttp2Stream, headers: IncomingHttpHeaders) {
    const method = headers[':method'];
    const empty = (status: number, extra = {}) => stream.respond({ ':status': status, ...extra }, { endStream: true });
    if (method !== 'GET' && method !== 'HEAD') return empty(405, { allow: 'GET, HEAD' });

    const target = headers[':path'] ?? '';
    const [raw] = target.split('?', 1);
    let path: string;
    try {
      path = decodeURIComponent(raw);
    } catch {
      return empty(400);
    }
    if (!path.startsWith('/') || path.startsWith('//') || path.includes('\\') || path.includes('\0') || path.split('/').includes('..')) return empty(400);

    const slash = raw.endsWith('/');
    const name = join(root, path, slash ? 'index.html' : '');
    const requested = await lookup(name).catch(() => undefined);
    const selected = requested ? name : notFound;
    await using file = requested ?? await lookup(notFound);
    if (stream.destroyed || stream.closed) return;
    // A rebuild can replace a parent folder between resolving the path and opening the file.
    if (!file || await realpath(selected) !== selected) return empty(404);
    const stat = await file.stat({ bigint: true });
    if (requested && !slash && stat.isDirectory()) return empty(308, { location: raw + '/' + target.slice(raw.length) });
    if (!stat.isFile()) return empty(404);

    const type = types[extname(selected).toLowerCase()] ?? 'application/octet-stream';
    const text = type.includes('charset') || type === 'image/svg+xml';
    const response = { ':status': requested ? 200 : 404, 'content-type': type, ...(text && { vary: 'accept-encoding' }) };
    const size = Number(stat.size);
    const bytes = requested && range(headers.range ?? '', size);
    if (bytes === 'unsatisfiable') return empty(416, { 'content-range': `bytes */${size}` });

    // Range offsets refer to the original bytes, even if the browser also accepts compression.
    const coding = text && !bytes && encoding(headers['accept-encoding']);
    if (coding) {
      const version = `${stat.ino}:${stat.ctimeNs}:${stat.mtimeNs}:${size}`;
      const body = await compressed(file, selected, version, coding);
      stream.respond({ ...response, 'content-encoding': coding, 'content-length': body.length });
      if (method !== 'HEAD') stream.end(body);
      return;
    }

    const { start, end } = bytes ?? { start: 0, end: size - 1 };
    stream.respond({
      ...response, 'accept-ranges': 'bytes', 'content-length': end - start + 1,
      ...(bytes && { ':status': 206, 'content-range': `bytes ${start}-${end}/${size}` }),
    });
    if (method !== 'HEAD') await pipeline(file.createReadStream(bytes), stream);
  }

  server.on('stream', (stream, headers) => {
    stream.on('error', () => stream.destroy());
    serve(stream, headers).catch(() => {
      // The browser can cancel a download, or a rebuild can remove a file while we open it.
      if (stream.closed || stream.destroyed) return;
      if (stream.headersSent) stream.destroy();
      else stream.respond({ ':status': 404 }, { endStream: true });
    });
  });
  return server;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [, , raiz, port = '4173'] = process.argv;
  if (!raiz || !statSync(raiz, { throwIfNoEntry: false })?.isDirectory() || !/^\d+$/.test(port) || Number(port) > 65535) {
    console.error('usage: tsx scripts/serve-h2.ts <folder> [port]');
    process.exit(1);
  }
  const server = crearServidor({ raiz, ...certificado() });
  server.listen(Number(port), 'localhost', () => {
    const address = server.address();
    if (address && typeof address !== 'string') console.log(`https://localhost:${address.port}/`);
  });
  process.once('SIGTERM', () => process.exit(0));
}
