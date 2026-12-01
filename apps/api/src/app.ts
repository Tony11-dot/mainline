import { registerRoutes } from './routes/index';
import Fastify, { type FastifyInstance } from 'fastify';
import fastifyStatic from '@fastify/static';
import fastifyCors from '@fastify/cors';
import fastifyCookie from '@fastify/cookie';
import fastifyCompress from '@fastify/compress';
import fastifyRateLimit from '@fastify/rate-limit';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ZodError } from 'zod';
import { env, MissingConfigError } from './env';
import { getDb } from './db/client';
import { contentSecurityPolicy } from './lib/csp';

const NATIVE_ORIGINS = [
  'capacitor://localhost',
  'mainline://localhost', // iOS: capacitor.config ios.scheme
  'https://localhost',
  'http://localhost',
  'tauri://localhost',
  'http://tauri.localhost',
  'https://tauri.localhost',
];

function webDistDir(): string | undefined {
  if (env.WEB_DIST) return env.WEB_DIST;
  const here = path.dirname(fileURLToPath(import.meta.url));
  return [path.resolve(here, '../../web/dist'), path.resolve(here, '../web/dist')].find((p) => existsSync(p));
}

/**
 * Share previews (Open Graph) need absolute URLs. The page keeps them root-relative so the dev server,
 * the preview and the native builds stay self-contained; the API, which knows the public origin, fills them in.
 */
export function absoluteSocialMeta(html: string, publicUrl: string): string {
  const base = publicUrl.replace(/\/$/, '');
  return html.replace(/(property="og:(?:image|url)" content=")\//g, `$1${base}/`);
}

export async function buildApp(opts: { logger?: boolean } = {}): Promise<FastifyInstance> {
  const app = Fastify({
    logger: opts.logger ?? env.NODE_ENV !== 'test',
    // Railway is exactly one proxy hop: `true` would trust a client-written left-most X-Forwarded-For
    // and let anyone pick their own rate-limit key.
    // (Fastify's typings lack the number form, `trustProxy: 1`; this is what it means: trust the first hop only.)
    trustProxy: (_address, hop) => hop < 1,
    bodyLimit: 5 * 1024 * 1024,
  });

  const allowed = new Set([env.PUBLIC_URL, ...NATIVE_ORIGINS, ...env.EXTRA_CORS_ORIGINS.split(',').filter(Boolean)]);
  await app.register(fastifyCors, {
    origin: (origin, cb) => cb(null, !origin || allowed.has(origin) || env.NODE_ENV !== 'production'),
    credentials: true,
    methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE'],
  });
  await app.register(fastifyCookie);
  await app.register(fastifyCompress, { global: true, encodings: ['br', 'gzip'] });
  // Opt-in per route: see lib/rateLimit.ts.
  await app.register(fastifyRateLimit, { global: false });

  const dist = webDistDir();
  const indexHtml = dist ? absoluteSocialMeta(readFileSync(path.join(dist, 'index.html'), 'utf8'), env.PUBLIC_URL) : undefined;
  const csp = contentSecurityPolicy(indexHtml);

  // Cross-origin isolation → SharedArrayBuffer → multi-threaded Stockfish on the web.
  app.addHook('onSend', async (req, reply) => {
    reply.header('Cross-Origin-Opener-Policy', 'same-origin');
    reply.header('Cross-Origin-Embedder-Policy', 'require-corp');
    reply.header('Cross-Origin-Resource-Policy', req.url.startsWith('/api/') ? 'cross-origin' : 'same-origin');
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('Referrer-Policy', 'strict-origin-when-cross-origin');
    // Own scripts only (no injected or inline ones), no framing, no plugins, no <base> hijacking: see lib/csp.ts.
    reply.header('Content-Security-Policy', csp);
    reply.header('X-Frame-Options', 'DENY');
    reply.header('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
    if (env.PUBLIC_URL.startsWith('https://')) reply.header('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  });

  app.setErrorHandler((err, _req, reply) => {
    if (err instanceof ZodError) {
      return reply.status(400).send({ error: 'bad_request', message: err.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') });
    }
    if (err instanceof MissingConfigError) {
      return reply.status(503).send({ error: 'not_configured', message: err.message });
    }
    const status = (err as { statusCode?: number }).statusCode ?? 500;
    if (status >= 500) app.log.error(err);
    // An unexpected failure can carry database or library text: log it, tell the client nothing about it.
    if (status === 500) return reply.status(500).send({ error: 'internal_error', message: 'Something went wrong on our side. Try again in a moment.' });
    const retry = (err as { retryAfterSec?: number }).retryAfterSec;
    if (retry) reply.header('Retry-After', String(retry));
    return reply.status(status).send({ error: (err as Error).name, message: (err as Error).message });
  });

  app.get('/api/health', async () => {
    let db: 'ok' | 'down' | 'not_configured' = 'not_configured';
    const d = getDb();
    if (d) {
      try {
        await d.execute('select 1');
        db = 'ok';
      } catch {
        db = 'down';
      }
    }
    return { ok: true, version: process.env.npm_package_version ?? '0.1.0', db };
  });

  await registerRoutes(app);

  if (dist && indexHtml) {
    await app.register(fastifyStatic, {
      root: dist,
      wildcard: false,
      // `/` must reach the catch-all below, which serves index.html with absolute share-preview URLs.
      index: false,
      setHeaders(res, filePath) {
        if (/[.-][A-Za-z0-9_-]{8,}\.(js|css|wasm|woff2|png|svg|webp|mp3)$/.test(filePath) || filePath.includes('/assets/')) {
          res.header('Cache-Control', 'public, max-age=31536000, immutable');
        } else if (filePath.endsWith('sw.js') || filePath.endsWith('.html') || filePath.endsWith('.webmanifest')) {
          res.header('Cache-Control', 'no-cache');
        }
      },
    });
    app.get('/*', async (req, reply) => {
      const url = req.url.split('?')[0] ?? '/';
      if (url.startsWith('/api/')) return reply.status(404).send({ error: 'not_found' });
      const file = path.join(dist, decodeURIComponent(url));
      if (file.startsWith(dist) && url !== '/' && existsSync(file)) return reply.sendFile(url.slice(1));
      return reply.header('Cache-Control', 'no-cache').type('text/html').send(indexHtml);
    });
  } else {
    app.get('/', async () => ({ ok: true, note: 'web build not found; run `pnpm --filter @mainline/web build`' }));
  }

  return app;
}
