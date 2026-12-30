import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { connect, type ClientHttp2Session, type Http2SecureServer, type IncomingHttpHeaders } from 'node:http2';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { brotliDecompressSync, gunzipSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { certificado, crearServidor } from './serve-h2';

/*
 * The local HTTP/2 server the page is measured on (scripts/medir-galeria.ts): it answers as the published site does
 * (compressed text, folders by their index.html, the 404 page), so what is measured is what a visitor downloads.
 */
const HTML = `<!doctype html><title>x</title>${'<p>hola, señal</p>'.repeat(200)}`;
const VIDEO = Buffer.from(Array.from({ length: 1000 }, (_, i) => i % 256));

let base: string, raiz: string, servidor: Http2SecureServer, cliente: ClientHttp2Session;

beforeAll(async () => {
  base = mkdtempSync(join(tmpdir(), 'h2-'));
  raiz = join(base, 'out');
  mkdirSync(join(raiz, 'galeria', 'obras'), { recursive: true });
  mkdirSync(join(raiz, 'vacia'));
  mkdirSync(join(base, 'out-privado'));
  writeFileSync(join(base, 'secreto.txt'), 'secreto');
  writeFileSync(join(base, 'out-privado', 'secreto.txt'), 'secreto');
  writeFileSync(join(raiz, 'index.html'), '<!doctype html><title>home</title>');
  writeFileSync(join(raiz, '404.html'), '<!doctype html><title>not found</title>');
  writeFileSync(join(raiz, 'galeria', 'index.html'), HTML);
  writeFileSync(join(raiz, 'galeria', 'obras', 'tigre.mp4'), VIDEO);
  writeFileSync(join(raiz, 'galeria', 'obras', 'con espacio.txt'), 'espacio');
  for (const f of ['a.css', 'a.js', 'a.json', 'a.svg', 'a.avif', 'a.webp', 'a.png', 'a.jpg', 'a.woff2', 'a.txt', 'a.xml', 'a.raro']) writeFileSync(join(raiz, f), 'x'.repeat(2000));
  servidor = crearServidor({ raiz, ...certificado() });
  await new Promise<void>((ok) => servidor.listen(0, '127.0.0.1', ok));
  cliente = connect(`https://127.0.0.1:${(servidor.address() as AddressInfo).port}`, { rejectUnauthorized: false });
});
afterAll(async () => {
  await new Promise<void>((ok) => cliente.close(() => ok()));
  await new Promise<void>((ok) => servidor.close(() => ok()));
  rmSync(base, { recursive: true, force: true });
});

const pedir = (path: string, headers: IncomingHttpHeaders = {}, method = 'GET') =>
  new Promise<{ status: number; headers: IncomingHttpHeaders; cuerpo: Buffer }>((ok, mal) => {
    const r = cliente.request({ ':path': path, ':method': method, ...headers });
    const trozos: Buffer[] = [];
    let h: IncomingHttpHeaders = {};
    r.on('response', (x) => (h = x));
    r.on('data', (d: Buffer) => trozos.push(d));
    r.on('end', () => ok({ status: Number(h[':status']), headers: h, cuerpo: Buffer.concat(trozos) }));
    r.on('error', mal);
    r.end();
  });

describe('files and folders', () => {
  it('a folder with its slash gives its index.html', async () => {
    const r = await pedir('/galeria/');
    expect(r.status).toBe(200);
    expect(r.cuerpo.toString()).toBe(HTML);
    expect((await pedir('/')).cuerpo.toString()).toContain('home');
  });
  it('a folder without its slash redirects to it, keeping the query', async () => {
    const r = await pedir('/galeria?topes=0');
    expect(r.status).toBe(308);
    expect(r.headers.location).toBe('/galeria/?topes=0');
  });
  it('ignores the query and decodes the path', async () => {
    expect((await pedir('/galeria/?x=1')).status).toBe(200);
    expect((await pedir('/galeria/obras/con%20espacio.txt')).cuerpo.toString()).toBe('espacio');
  });
  it('what is not there gives 404 with the 404 page', async () => {
    for (const path of ['/nada', '/nada/', '/vacia/', '/galeria/obras/nada.mp4', '/a.css/']) {
      const r = await pedir(path);
      expect(r.status, path).toBe(404);
      expect(r.headers['content-type'], path).toBe('text/html; charset=utf-8');
      expect(r.cuerpo.toString(), path).toContain('not found');
    }
  });
  it('never leaves its folder', async () => {
    for (const path of ['/../secreto.txt', '/%2e%2e/secreto.txt', '/%2e%2e%2fsecreto.txt', '/galeria/..%2f..%2fsecreto.txt', '/../out-privado/secreto.txt', '/..%2fout-privado%2fsecreto.txt']) {
      const r = await pedir(path);
      expect([400, 404], path).toContain(r.status);
      expect(r.cuerpo.toString(), path).not.toBe('secreto');
    }
  });
  it('a path that cannot be decoded gives 400, and the server goes on', async () => {
    expect((await pedir('/%E0%A4%A')).status).toBe(400);
    expect((await pedir('/%00')).status).toBe(400);
    expect((await pedir('/')).status).toBe(200);
  });
  it('only GET and HEAD', async () => {
    const r = await pedir('/galeria/', {}, 'POST');
    expect(r.status).toBe(405);
    expect(r.headers.allow).toBe('GET, HEAD');
  });
  it('each type by its extension', async () => {
    const tipos: Record<string, string> = {
      'a.css': 'text/css; charset=utf-8',
      'a.js': 'text/javascript; charset=utf-8',
      'a.json': 'application/json; charset=utf-8',
      'a.svg': 'image/svg+xml',
      'a.avif': 'image/avif',
      'a.webp': 'image/webp',
      'a.png': 'image/png',
      'a.jpg': 'image/jpeg',
      'a.woff2': 'font/woff2',
      'a.txt': 'text/plain; charset=utf-8',
      'a.xml': 'application/xml; charset=utf-8',
      'a.raro': 'application/octet-stream',
    };
    for (const [f, tipo] of Object.entries(tipos)) expect((await pedir(`/${f}`)).headers['content-type'], f).toBe(tipo);
    expect((await pedir('/galeria/obras/tigre.mp4')).headers['content-type']).toBe('video/mp4');
    expect((await pedir('/galeria/')).headers['content-type']).toBe('text/html; charset=utf-8');
  });
});

describe('compression', () => {
  it('text goes in brotli, or in gzip, by what is accepted', async () => {
    const br = await pedir('/galeria/', { 'accept-encoding': 'gzip, deflate, br, zstd' });
    expect(br.headers['content-encoding']).toBe('br');
    expect(brotliDecompressSync(br.cuerpo).toString()).toBe(HTML);
    const gz = await pedir('/galeria/', { 'accept-encoding': 'gzip' });
    expect(gz.headers['content-encoding']).toBe('gzip');
    expect(gunzipSync(gz.cuerpo).toString()).toBe(HTML);
    const no = await pedir('/galeria/', { 'accept-encoding': 'br;q=0, gzip;q=0' });
    expect(no.headers['content-encoding']).toBeUndefined();
    expect(no.cuerpo.toString()).toBe(HTML);
    for (const r of [br, gz, no]) {
      expect(r.headers.vary).toBe('accept-encoding');
      expect(Number(r.headers['content-length'])).toBe(r.cuerpo.length);
    }
  });
  it('images, fonts and video go as they are', async () => {
    for (const f of ['a.avif', 'a.webp', 'a.png', 'a.jpg', 'a.woff2', 'galeria/obras/tigre.mp4']) {
      const r = await pedir(`/${f}`, { 'accept-encoding': 'br' });
      expect(r.headers['content-encoding'], f).toBeUndefined();
      expect(Number(r.headers['content-length']), f).toBe(r.cuerpo.length);
    }
  });
  it('the 404 page is compressed too', async () => {
    const r = await pedir('/nada', { 'accept-encoding': 'br' });
    expect(r.headers['content-encoding']).toBe('br');
    expect(brotliDecompressSync(r.cuerpo).toString()).toContain('not found');
  });
  it('HEAD has the same headers and no body', async () => {
    const get = await pedir('/galeria/', { 'accept-encoding': 'br' }), head = await pedir('/galeria/', { 'accept-encoding': 'br' }, 'HEAD');
    expect(head.status).toBe(200);
    expect(head.cuerpo.length).toBe(0);
    for (const h of ['content-type', 'content-encoding', 'content-length', 'vary']) expect(head.headers[h], h).toBe(get.headers[h]);
  });
});

describe('ranges (Safari asks for every video with them)', () => {
  const MP4 = '/galeria/obras/tigre.mp4';
  it('says it takes them', async () => {
    expect((await pedir(MP4)).headers['accept-ranges']).toBe('bytes');
  });
  it.each([
    ['bytes=0-1', 0, 1],
    ['bytes=100-199', 100, 199],
    ['bytes=990-', 990, 999],
    ['bytes=990-5000', 990, 999],
    ['bytes=-10', 990, 999],
    ['bytes=-5000', 0, 999],
  ])('%s', async (range, a, b) => {
    const r = await pedir(MP4, { range });
    expect(r.status).toBe(206);
    expect(r.headers['content-range']).toBe(`bytes ${a}-${b}/1000`);
    expect(Number(r.headers['content-length'])).toBe(b - a + 1);
    expect(r.cuerpo.equals(VIDEO.subarray(a, b + 1))).toBe(true);
  });
  it.each(['bytes=1000-', 'bytes=5000-6000', 'bytes=-0'])('%s is out of the file: 416', async (range) => {
    const r = await pedir(MP4, { range });
    expect(r.status).toBe(416);
    expect(r.headers['content-range']).toBe('bytes */1000');
  });
  it.each(['bytes=5-2', 'bytes=a-b', 'items=0-1', 'bytes=-', 'bytes=0-1,4-5'])('%s is not one it takes: the whole file', async (range) => {
    const r = await pedir(MP4, { range });
    expect(r.status).toBe(200);
    expect(r.cuerpo.equals(VIDEO)).toBe(true);
  });
});

it('many at once over one connection, each with its own body', async () => {
  const r = await Promise.all(Array.from({ length: 60 }, (_, i) => pedir(i % 2 ? '/galeria/' : '/galeria/obras/tigre.mp4')));
  r.forEach((x, i) => expect(x.cuerpo.equals(i % 2 ? Buffer.from(HTML) : VIDEO), `${i}`).toBe(true));
});

it('a visitor who leaves in the middle of a download does not stop the server', async () => {
  const r = cliente.request({ ':path': '/galeria/obras/tigre.mp4' });
  r.on('error', () => {});
  r.close(8); // CANCEL
  await new Promise((ok) => r.on('close', ok));
  expect((await pedir('/')).status).toBe(200);
});

it('the certificate leaves nothing behind in the temporary folder', () => {
  const antes = execFileSync('ls', [tmpdir()]).toString();
  const { key, cert } = certificado();
  expect(String(key)).toContain('PRIVATE KEY');
  expect(String(cert)).toContain('BEGIN CERTIFICATE');
  expect(execFileSync('ls', [tmpdir()]).toString().split('\n').filter((f) => !antes.includes(f) && /cert|h2/i.test(f))).toEqual([]);
});

describe('from the command line', () => {
  it('serves the folder on the port and says where; SIGTERM ends it', async () => {
    const p = spawn(process.execPath, ['--import', 'tsx', 'scripts/serve-h2.ts', raiz, '0'], { stdio: ['ignore', 'pipe', 'inherit'] });
    const url = await new Promise<string>((ok) => p.stdout.once('data', (d: Buffer) => ok(d.toString().trim())));
    expect(url).toMatch(/^https:\/\/localhost:\d+\/$/);
    const c = connect(url, { rejectUnauthorized: false });
    const status = await new Promise((ok) => {
      const r = c.request({ ':path': '/galeria/' });
      r.on('response', (h) => ok(h[':status']));
      r.resume();
      r.end();
    });
    expect(status).toBe(200);
    c.close();
    p.kill('SIGTERM');
    expect(await new Promise((ok) => p.on('exit', (code) => ok(code)))).toBe(0);
  }, 15_000);
  it('without a folder that exists it says how to use it and ends with 1', () => {
    expect(existsSync(join(base, 'no-esta'))).toBe(false);
    expect(() => execFileSync(process.execPath, ['--import', 'tsx', 'scripts/serve-h2.ts', join(base, 'no-esta'), '0'], { stdio: 'pipe' })).toThrow(/usage/);
  }, 15_000);
});
